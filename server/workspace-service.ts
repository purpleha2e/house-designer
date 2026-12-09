import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createWorkspaceStore, localCatalogueAdminEmail, WorkspaceError, type PrivateAsset, type WorkspaceStore, type WorkspaceUser } from './workspace-store.ts'
import { workspaceSpacesFromEnvironment } from './workspace-spaces.ts'
import { validateLocalMaterial } from '../src/materials/localMaterials.ts'
import { createOpenAiAssistant, validAssistantInput, type ServerAssistantProvider } from './design-assistant.ts'
import { parseAgentRequest } from './design-agent-input.ts'
import { agentSettingsFromEnvironment, streamDesignAgent, type AgentSettings } from './design-agent-service.ts'
import { createFloorPlanTracer, validatedAssistantJpeg, type FloorPlanTracer } from './floor-plan-trace.ts'
import { floorPlanTraceTiming, isFloorPlanReference } from '../src/assistant/floorPlanTrace.ts'
import { createOpenAiKitchenPlanner, createOpenAiKitchenReviewer, type KitchenAiPlanner, type KitchenAiReviewer } from './openai-kitchen-layout.ts'
import { kitchenAiEndpoint, kitchenAiInputBytes, kitchenReviewEndpoint, kitchenReviewImageSize, kitchenReviewInputBytes,
  kitchenAiRequestIssue, validKitchenAiRequest, validKitchenReviewRequest } from '../src/assistant/kitchenAi.ts'

const prefix = '/api/workspace'
const cookieName = 'hd_workspace_session'
const defaultOrigins = [5173, 4173, 5180].flatMap(port => ['localhost', '127.0.0.1']
  .flatMap(host => [`http://${host}:${port}`, `https://${host}:${port}`]))
const cookieToken = (request: IncomingMessage) => request.headers.cookie?.split(';')
  .map(value => value.trim()).find(value => value.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1) ?? ''
const json = (response: ServerResponse, status: number, value: unknown) => {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(value))
}

async function body(request: IncomingMessage, limit: number): Promise<Buffer> {
  const length = request.headers['content-length']
  if (length && (!/^\d+$/.test(length) || Number(length) > limit)) {
    request.resume(); throw new WorkspaceError(413, 'This file is too large for an upload.')
  }
  return new Promise((resolveBody, reject) => {
    let size = 0, exceeded = false
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (exceeded) return
      if (size > limit) {
        exceeded = true; chunks.length = 0
        reject(new WorkspaceError(413, 'This file is too large for an upload.'))
      } else chunks.push(chunk)
    })
    request.on('end', () => { if (!exceeded) resolveBody(Buffer.concat(chunks)) })
    request.on('error', reject)
    request.on('aborted', () => reject(new WorkspaceError(400, 'The upload was interrupted.')))
  })
}

function parseJson(contents: Buffer): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(contents.toString('utf8'))
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  } catch { /* Return a readable API error below. */ }
  throw new WorkspaceError(400, 'Choose a valid JSON file.')
}

function validateUpload(url: URL, contents: Buffer) {
  const name = url.searchParams.get('name')?.trim() ?? ''
  if (!name || name.length > 160 || name.includes('/') || name.includes('\\') ||
    [...name].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
    throw new WorkspaceError(400, 'Choose a filename of up to 160 characters without directory names.')
  }
  const kind = url.searchParams.get('kind') as PrivateAsset['kind']
  if (kind === 'material') {
    try { validateLocalMaterial(parseJson(contents)) }
    catch (error) { throw new WorkspaceError(400, error instanceof Error ? error.message : 'Choose a valid material file.') }
  } else if (kind === 'project') {
    const project = parseJson(contents)
    if (!Array.isArray(project.floors) || !project.floors.length || !project.floors.every(floor =>
      floor && typeof floor.id === 'string' && Array.isArray(floor.walls))) throw new WorkspaceError(400, 'Choose a saved Habreno project.')
  } else if (kind === 'object') {
    if (contents.length < 20 || contents.readUInt32LE(0) !== 0x46546c67 || contents.readUInt32LE(4) !== 2 ||
      contents.readUInt32LE(8) !== contents.length) throw new WorkspaceError(400, 'Choose a GLB version 2 object file.')
  } else throw new WorkspaceError(400, 'Choose a material, object or project file.')
  return { name, kind, contentType: kind === 'object' ? 'model/gltf-binary' : 'application/json', contents }
}

/** Loopback-only development service. Hosted sign-in will use a managed
 * identity provider; local development accounts are never production users. */
export async function createWorkspaceService({ directory, quotaBytes, maxUploadBytes = 100 * 1024 * 1024,
  allowedOrigins = defaultOrigins, now = Date.now, sessionMilliseconds, objects, storage = 'device', store: suppliedStore, assistant, agent = {}, floorPlanModel, floorPlanTracer, kitchenPlanner, kitchenReviewer,
  verifyCatalogueAdmin,
}: Parameters<typeof createWorkspaceStore>[0] & { maxUploadBytes?: number; allowedOrigins?: string[]; storage?: 'device' | 'spaces'; store?: WorkspaceStore; assistant?: ServerAssistantProvider; agent?: AgentSettings; floorPlanModel?: string; floorPlanTracer?: FloorPlanTracer; kitchenPlanner?: KitchenAiPlanner; kitchenReviewer?: KitchenAiReviewer; verifyCatalogueAdmin?: (password: string) => Promise<WorkspaceUser | null> }) {
  if (!Number.isSafeInteger(maxUploadBytes) || maxUploadBytes <= 0 || maxUploadBytes > 250 * 1024 * 1024) throw Error('Invalid upload limit')
  const store = suppliedStore ?? await createWorkspaceStore({ directory, quotaBytes, now, sessionMilliseconds, objects })
  const attempts = new Map<string, { count: number; reset: number }>()
  let assistantRequests = 0
  const traceFloorPlan = floorPlanTracer ?? (agent.credentials && createFloorPlanTracer(agent.credentials.apiKey, floorPlanModel))
  const designKitchen = kitchenPlanner ?? (agent.credentials && createOpenAiKitchenPlanner(agent.credentials))
  const reviewKitchen = kitchenReviewer ?? (agent.credentials && createOpenAiKitchenReviewer(agent.credentials))
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    try {
      const url = new URL(request.url ?? '/', 'http://localhost')
      const path = url.pathname.replace(/\/$/, ''), method = request.method
      if (!path.startsWith(prefix)) throw new WorkspaceError(404, 'This endpoint was not found.')
      if (request.headers.origin && !allowedOrigins.includes(request.headers.origin)) throw new WorkspaceError(403, 'This editor origin is not allowed.')
      if (!['GET', 'HEAD'].includes(method ?? '') && request.headers['x-house-designer-client'] !== 'editor') {
        throw new WorkspaceError(403, 'Use the editor to make this request.')
      }
      if (method === 'GET' && path === `${prefix}/health`) {
        json(response, 200, { ok: true, mode: 'local-development' }); return
      }
      if (method === 'POST' && (path === kitchenAiEndpoint || path === kitchenReviewEndpoint)) {
        const review = path === kitchenReviewEndpoint
        if (!request.headers.origin || !allowedOrigins.includes(request.headers.origin) ||
            !request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
          throw new WorkspaceError(403, 'Use the editor to make a kitchen request.')
        }
        if (!(review ? reviewKitchen : designKitchen)) throw new WorkspaceError(503, 'Connect OpenAI in the workspace server to use kitchen AI.')
        const input = parseJson(await body(request, review ? kitchenReviewInputBytes : kitchenAiInputBytes))
        if (assistantRequests >= 2) throw new WorkspaceError(429, 'The assistant is busy. Try again shortly.')
        assistantRequests++
        const controller = new AbortController()
        const disconnect = () => controller.abort()
        response.once('close', disconnect)
        try {
          let result
          if (review) {
            if (!validKitchenReviewRequest(input)) throw new WorkspaceError(400, 'The kitchen review needs one JPEG and a short brief.')
            const image = await validatedAssistantJpeg(input, kitchenReviewImageSize)
            if (!image) throw new WorkspaceError(400, 'Use a kitchen JPEG of up to 512 pixels per side.')
            controller.signal.throwIfAborted()
            result = await reviewKitchen!({ ...input, image }, controller.signal)
          } else {
            if (!validKitchenAiRequest(input)) throw new WorkspaceError(400, kitchenAiRequestIssue(input)!)
            result = await designKitchen!(input, controller.signal)
          }
          if (!controller.signal.aborted) json(response, 200, result)
        } catch (error) {
          if (error instanceof WorkspaceError) throw error
          if (!controller.signal.aborted) throw new WorkspaceError(502, error instanceof Error && error.name === 'TimeoutError'
            ? 'OpenAI took too long to respond. Try again.'
            : error instanceof Error && error.name !== 'SyntaxError' ? error.message : 'OpenAI did not return a usable kitchen response.')
        } finally {
          response.removeListener('close', disconnect)
          assistantRequests--
        }
        return
      }
      if (method === 'POST' && path === `${prefix}/assistant/floor-plan`) {
        if (!request.headers.origin || !allowedOrigins.includes(request.headers.origin) ||
            !request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
          throw new WorkspaceError(403, 'Use the editor to import a floor plan.')
        }
        if (!traceFloorPlan) throw new WorkspaceError(503, 'Connect Live AI to trace a floor plan.')
        if (assistantRequests >= 2) throw new WorkspaceError(429, 'The assistant is busy. Try again shortly.')
        assistantRequests++
        const controller = new AbortController()
        const disconnect = () => controller.abort()
        response.once('close', disconnect)
        let heartbeat: ReturnType<typeof setInterval> | undefined
        try {
          const input = parseJson(await body(request, 3_025_000))
          const reference = input.reference
          if (reference !== undefined && !isFloorPlanReference(reference)) throw new WorkspaceError(400, 'Invalid lower-floor reference.')
          const image = await validatedAssistantJpeg(input)
          if (!image) throw new WorkspaceError(400, 'Choose a valid floor plan image.')
          if (controller.signal.aborted) return
          if (request.headers.accept?.includes('application/x-ndjson')) {
            response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' })
            response.write('{"type":"heartbeat"}\n')
            heartbeat = setInterval(() => {
              if (!response.destroyed && !response.writableNeedDrain) response.write('{"type":"heartbeat"}\n')
            }, floorPlanTraceTiming.heartbeat)
          }
          const trace = await traceFloorPlan(image, controller.signal, reference)
          if (controller.signal.aborted) return
          if (response.headersSent) response.end(`${JSON.stringify({ type: 'result', trace })}\n`)
          else json(response, 200, trace)
        } catch (error) {
          if (controller.signal.aborted) return
          const timedOut = error instanceof Error && error.name === 'TimeoutError'
          const message = timedOut ? 'OpenAI reached the floor plan tracing time limit. Try tracing the plan again.' :
            error instanceof Error && error.name !== 'SyntaxError' ? error.message : 'The live assistant could not trace this plan.'
          if (response.headersSent) response.end(`${JSON.stringify({ type: 'error', message })}\n`)
          else if (error instanceof WorkspaceError) throw error
          else throw new WorkspaceError(timedOut ? 504 : 502, message)
        } finally {
          clearInterval(heartbeat)
          response.removeListener('close', disconnect)
          assistantRequests--
        }
        return
      }
      if (path === `${prefix}/assistant/agent`) {
        if (method === 'GET') { json(response, 200, { demo: true, live: !!agent.credentials }); return }
        if (method !== 'POST') throw new WorkspaceError(404, 'The design agent endpoint was not found.')
        if (!request.headers.origin || !allowedOrigins.includes(request.headers.origin) ||
            !request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
          throw new WorkspaceError(403, 'Use the local editor to access the design agent.')
        }
        const input = parseAgentRequest(parseJson(await body(request, 390_000)))
        if (!input) throw new WorkspaceError(400, 'This design request or its architectural context exceeded the supported dimensions or format.')
        if (input.mode === 'live' && !agent.credentials) throw new WorkspaceError(503, 'Live AI is unavailable. Configure a model and a server API key or choose the local demonstration.')
        if (assistantRequests >= 2) throw new WorkspaceError(429, 'The assistant is busy. Try again shortly.')
        assistantRequests++
        try { await streamDesignAgent(response, input, agent) }
        finally { assistantRequests-- }
        return
      }
      if (path === `${prefix}/assistant`) {
        if (method === 'GET') { json(response, 200, { available: !!assistant }); return }
        if (method !== 'POST' || !assistant) throw new WorkspaceError(404, 'The live assistant is not configured.')
        if (!request.headers.origin || !allowedOrigins.includes(request.headers.origin) ||
            !request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
          throw new WorkspaceError(403, 'Use the local editor to access the live assistant.')
        }
        const input = parseJson(await body(request, 24_000))
        if (!validAssistantInput(input)) throw new WorkspaceError(400, 'The assistant request exceeded its supported context or format.')
        if (assistantRequests >= 2) throw new WorkspaceError(429, 'The live assistant is busy. Try again in a moment.')
        assistantRequests++
        try { json(response, 200, await assistant.interpret(input)) }
        catch (error) { throw new WorkspaceError(502, error instanceof Error ? error.message : 'The live assistant is unavailable.') }
        finally { assistantRequests-- }
        return
      }
      const token = cookieToken(request)
      if (method === 'POST' && [prefix + '/auth/register', prefix + '/auth/login'].includes(path)) {
        const address = request.socket.remoteAddress ?? 'unknown'
        // Only trust the socket address, never a caller-supplied forwarding header.
        for (const [key, entry] of attempts) if (entry.reset <= now()) attempts.delete(key)
        const entry = attempts.get(address) ?? { count: 0, reset: now() + 15 * 60 * 1000 }
        attempts.set(address, entry)
        if (++entry.count > 20) {
          response.setHeader('Retry-After', String(Math.max(1, Math.ceil((entry.reset - now()) / 1000))))
          throw new WorkspaceError(429, 'Too many sign-in attempts. Try again later.')
        }
        const input = parseJson(await body(request, 8192))
        const registering = path.endsWith('/register')
        const catalogueLogin = verifyCatalogueAdmin && storage === 'device' && !registering &&
          request.headers['x-habreno-loopback'] === '1' && request.headers.origin && defaultOrigins.includes(request.headers.origin) &&
          typeof input.email === 'string' && input.email.trim().toLowerCase() === localCatalogueAdminEmail &&
          typeof input.password === 'string' && input.password.length <= 128
        const session = registering ? await store.register(input) : await store.login(input).catch(async error => {
          if (catalogueLogin && error instanceof WorkspaceError && error.status === 401) {
            const account = await verifyCatalogueAdmin(input.password as string)
            if (account) return store.loginCatalogueAdmin(account)
          }
          throw error
        })
        // A new login replaces this browser's previous session.
        if (token) store.logout(token)
        const secure = allowedOrigins.every(origin => origin.startsWith('https:')) ? '; Secure' : ''
        response.setHeader('Set-Cookie', `${cookieName}=${session.token}; Path=${prefix}; HttpOnly; SameSite=Strict; Max-Age=${Math.floor((session.expiresAt - now()) / 1000)}${secure}`)
        json(response, registering ? 201 : 200,
          { user: session.user, workspace: store.workspace(session.user.id), mode: 'local-development', storage, maxUploadBytes })
        return
      }
      if (method === 'POST' && path === `${prefix}/auth/logout`) {
        store.logout(token)
        response.setHeader('Set-Cookie', `${cookieName}=; Path=${prefix}; HttpOnly; SameSite=Strict; Max-Age=0`)
        json(response, 200, { ok: true }); return
      }
      const user = store.session(token)
      if (method === 'GET' && path === `${prefix}/session`) {
        json(response, 200, { user, workspace: user ? store.workspace(user.id) : null, mode: 'local-development', storage, maxUploadBytes }); return
      }
      if (!user) throw new WorkspaceError(401, 'Sign in to use your private workspace.')
      if (method === 'GET' && path === `${prefix}/assets`) {
        json(response, 200, { assets: store.list(user.id), workspace: store.workspace(user.id) }); return
      }
      if (method === 'POST' && path === `${prefix}/assets`) {
        const asset = await store.upload(user.id, validateUpload(url, await body(request, maxUploadBytes)))
        json(response, 201, { asset, workspace: store.workspace(user.id) }); return
      }
      const assetMatch = path.match(/^\/api\/workspace\/assets\/([a-f0-9-]{36})$/)
      if (assetMatch && method === 'PUT') {
        const expected = request.headers['if-match']
        if (expected !== undefined && (typeof expected !== 'string' || !/^"[a-f0-9]{64}"$/.test(expected))) {
          throw new WorkspaceError(400, 'The design version is invalid. Open the design and try again.')
        }
        const asset = await store.replaceProject(user.id, assetMatch[1], validateUpload(url, await body(request, maxUploadBytes)), expected?.slice(1, -1))
        json(response, 200, { asset, workspace: store.workspace(user.id) }); return
      }
      if (assetMatch && method === 'GET') {
        const { asset, contents } = await store.download(user.id, assetMatch[1])
        response.writeHead(200, { 'Content-Type': asset.contentType, 'Content-Length': contents.byteLength,
          'Content-Disposition': `attachment; filename="download${asset.kind === 'object' ? '.glb' : '.json'}"; filename*=UTF-8''${encodeURIComponent(asset.name).replace(/'/g, '%27')}` })
        response.end(contents); return
      }
      if (assetMatch && method === 'DELETE') {
        await store.remove(user.id, assetMatch[1])
        json(response, 200, { ok: true, workspace: store.workspace(user.id) }); return
      }
      throw new WorkspaceError(404, 'This endpoint was not found.')
    } catch (error) {
      if (error instanceof WorkspaceError) json(response, error.status, { error: error.message })
      else { console.error('Workspace request failed:', error); json(response, 500, { error: 'The workspace request failed. Please try again.' }) }
    }
  })
  server.requestTimeout = 120_000
  server.headersTimeout = 15_000
  return { server, store }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.env.NODE_ENV === 'production') throw Error('This local account service cannot be used for production sign-in. Configure the hosted identity and storage service first.')
  const port = Number(process.env.WORKSPACE_PORT ?? 5175)
  const objects = workspaceSpacesFromEnvironment(process.env)
  const directory = resolve(process.env.WORKSPACE_DATA_DIR ?? (objects ? '.workspace-spaces-data' : '.workspace-data'))
  const portalPort = Number(process.env.ASSET_PORTAL_PORT ?? 5174)
  // A development portal's built-in credential must never grant access to
  // production or to private project files stored remotely.
  const verifyCatalogueAdmin = objects ? undefined : async (password: string) => {
    const result = await fetch(`http://localhost:${portalPort}/api/portal/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: localCatalogueAdminEmail, password }),
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
    }).catch(() => null)
    if (!result?.ok) return null
    const { user } = await result.json().catch(() => ({}))
    if (user?.role !== 'admin' || user.email !== localCatalogueAdminEmail ||
        typeof user.id !== 'string' || !user.id || typeof user.name !== 'string') return null
    return { id: user.id, email: user.email, name: user.name }
  }
  const service = await createWorkspaceService({
    directory,
    objects,
    storage: objects ? 'spaces' : 'device',
    verifyCatalogueAdmin,
    quotaBytes: Number(process.env.WORKSPACE_QUOTA_BYTES ?? 100 * 1024 * 1024),
    maxUploadBytes: Number(process.env.WORKSPACE_MAX_UPLOAD_BYTES ?? 100 * 1024 * 1024),
    allowedOrigins: process.env.WORKSPACE_ALLOWED_ORIGINS?.split(',').map(origin => origin.trim()).filter(Boolean),
    assistant: process.env.OPENAI_API_KEY && process.env.HOUSE_DESIGNER_OPENAI_MODEL
      ? createOpenAiAssistant(process.env.OPENAI_API_KEY, process.env.HOUSE_DESIGNER_OPENAI_MODEL) : undefined,
    agent: agentSettingsFromEnvironment(process.env),
    floorPlanModel: process.env.HOUSE_DESIGNER_FLOOR_PLAN_MODEL?.trim() || undefined,
  })
  service.server.listen(port, '127.0.0.1', () => console.log(
    `Local account/workspace service: http://127.0.0.1:${port}\nAccounts and metadata: ${directory}\nPrivate files: ${objects ? 'DigitalOcean Spaces' : 'local disk'}`,
  ))
  service.server.once('error', error => { console.error(error.message); service.store.close(); process.exitCode = 1 })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => {
    service.server.close(() => { service.store.close() }); service.server.closeIdleConnections()
  })
}
