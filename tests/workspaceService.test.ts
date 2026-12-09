import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { S3 } from '@aws-sdk/client-s3'
import { createWorkspaceService } from '../server/workspace-service.ts'
import { createLocalWorkspaceObjects } from '../server/workspace-store.ts'
import { workspaceSpacesFromEnvironment } from '../server/workspace-spaces.ts'
import sharp from 'sharp'
import { createFloorPlanTracer } from '../server/floor-plan-trace.ts'
import { requestFloorPlanTrace, requestKitchenLayout } from '../src/assistant/assistantClient.ts'
import { createOpenAiKitchenPlanner, createOpenAiKitchenReviewer } from '../server/openai-kitchen-layout.ts'
import { kitchenAiEndpoint, kitchenAiInputBytes, kitchenAiRequestIssue, type KitchenAiRequest } from '../src/assistant/kitchenAi.ts'

const origin = 'http://editor.example.test'
const password = 'correct horse battery staple'
const project = JSON.stringify({ floors: [{ id: 'ground', walls: [] }] })
const material = JSON.stringify({ id: 'local-material-test', manufacturer: 'My materials',
  category: 'wall-covering', productName: 'Private brick', pbr: { baseColor: '#a53c25', roughness: .7 } })

test('Spaces uses private objects and namespaces every key by workspace', async context => {
  assert.equal(workspaceSpacesFromEnvironment({}), undefined)
  assert.throws(() => workspaceSpacesFromEnvironment({ WORKSPACE_SPACES_BUCKET: 'private-houses' }))
  const objects = workspaceSpacesFromEnvironment({
    WORKSPACE_SPACES_BUCKET: 'private-houses', WORKSPACE_SPACES_REGION: 'lon1',
    WORKSPACE_SPACES_KEY: 'test-key', WORKSPACE_SPACES_SECRET: 'test-secret',
  })!
  const owner = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', file = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
  const location = { Bucket: 'private-houses', Key: `workspaces/${owner}/${file}` }
  const contents = Buffer.from(project)
  const put = context.mock.method(S3.prototype, 'putObject', async () => ({}))
  const get = context.mock.method(S3.prototype, 'getObject', async () => ({ Body: { transformToByteArray: async () => contents } }))
  const remove = context.mock.method(S3.prototype, 'deleteObject', async () => ({}))
  await objects.put(owner, file, contents)
  assert.deepEqual(put.mock.calls[0].arguments[0], { ...location, ACL: 'private', Body: contents, ContentType: 'application/octet-stream' })
  assert.deepEqual(await objects.get(owner, file), contents)
  await objects.delete(owner, file)
  assert.deepEqual(get.mock.calls[0].arguments[0], location)
  assert.deepEqual(remove.mock.calls[0].arguments[0], location)
  await assert.rejects(objects.get('another/account', file), /Invalid internal object key/)
  assert.equal(get.mock.callCount(), 1)
})

test('the workspace asks OpenAI to choose an editor-validated kitchen option', async () => {
  const input: KitchenAiRequest = {
    brief: 'Keep the worktop running under the window.', style: 'Willow',
    room: { name: 'Kitchen', outline: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }] },
    zones: [{ minX: 0, minY: 0, maxX: 4, maxY: .65 }],
    windows: [{ start: { x: 1, y: 0 }, end: { x: 2.2, y: 0 }, sill: 1.05 }],
    choices: [1, 2].map(id => ({ id, shape: id === 2 ? 'u-shaped' : 'straight', underWindow: id === 2,
      ...(id === 2 && { aisleMm: 1200 }),
      cabinets: [{ type: 'Double-door base', widthMm: 600, back: { x: id, y: 0 }, heading: 0 }] })),
  }
  const result = { choice: 2, message: 'The second run keeps the worktop below the window.',
    usage: { inputTokens: 512, outputTokens: 54 } }
  let choice = result.choice
  const provider = createOpenAiKitchenPlanner({ apiKey: 'test-key', model: 'test-model' }, async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses')
    const request = JSON.parse(String(init?.body))
    assert.equal(request.store, false)
    assert.equal(request.model, 'test-model')
    assert.equal(request.text.format.strict, true)
    assert.deepEqual(request.text.format.schema.properties.choice.anyOf[0].enum, [1, 2])
    assert.deepEqual(JSON.parse(request.input), input)
    return Response.json({ status: 'completed', usage: { input_tokens: 512, output_tokens: 54 }, output: [{ type: 'message', content: [
      { type: 'output_text', text: JSON.stringify({ choice, message: result.message }) },
    ] }] })
  })
  const f = await fixture({ kitchenPlanner: provider })
  try {
    const submit = (data: unknown) => f.api('/assistant/kitchen', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    assert.equal((await submit({ ...input, choices: [] })).status, 400)
    const response = await submit(input)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), result)
    choice = 3
    assert.equal((await submit(input)).status, 502)
  } finally { await f.cleanup() }
})

test('the kitchen client sends one bounded request even with many fitted choices', async t => {
  const input: KitchenAiRequest = {
    brief: 'Fit a straight kitchen under the window.', room: { name: 'Kitchen',
      outline: [{ x: 0, y: 0 }, { x: 18, y: 0 }, { x: 18, y: 4 }, { x: 0, y: 4 }] },
    style: 'Willow', windows: [], zones: [],
    choices: Array.from({ length: 12 }, (_, index) => ({
      id: index + 1, shape: 'straight', underWindow: true,
      cabinets: Array.from({ length: 60 }, (_, index) => ({
        type: 'Double-door wall cabinet', widthMm: 300, back: { x: index * .3, y: 0 }, heading: 0,
      })),
    })),
  }
  let requests = 0
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests++
    assert.equal(url, kitchenAiEndpoint)
    assert.ok(Buffer.byteLength(String(init.body)) <= kitchenAiInputBytes)
    const { choices } = JSON.parse(String(init.body)) as KitchenAiRequest
    assert.ok(choices.length >= 1 && choices.length < input.choices.length)
    return Response.json({ choice: choices.at(-1)?.id, message: 'A continuous cabinet run.' })
  })
  const result = await requestKitchenLayout(input, new AbortController().signal)
  assert.equal(requests, 1)
  assert.ok(result.choice)
})

test('measured kitchen requests accept a detailed room within the byte budget', () => {
  const outline = Array.from({ length: 192 }, (_, index) => {
    const angle = index * 2 * Math.PI / 192
    return { x: Math.round(4000 * Math.cos(angle)) / 1000, y: Math.round(4000 * Math.sin(angle)) / 1000 }
  })
  const input: KitchenAiRequest = { brief: 'Run cabinets along both walls.', style: 'Willow', room: { name: 'Kitchen', outline },
    zones: [], windows: [], choices: [], walls: [{ id: 1, start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, freeMm: [[20, 3980]] }],
    requirements: { shape: 'auto', tall: true, uppers: true, underWindow: false, twoWalls: true } }
  assert.ok(Buffer.byteLength(JSON.stringify(input)) < kitchenAiInputBytes)
  assert.equal(kitchenAiRequestIssue(input), undefined)
  assert.match(kitchenAiRequestIssue({ ...input, walls: [{ ...input.walls![0], freeMm: [[-20, 3980]] }] }) ?? '', /usable wall lengths/)
})

test('kitchen visual review accepts one small JPEG and returns its separate OpenAI usage', async () => {
  let calls = 0
  const reviewer = createOpenAiKitchenReviewer({ apiKey: 'test-key', model: 'gpt-6.2-sol' }, async (url, init) => {
    calls++
    assert.equal(url, 'https://api.openai.com/v1/responses')
    const request = JSON.parse(String(init?.body))
    assert.equal(request.store, false)
    const [text, image] = request.input[0].content
    assert.deepEqual(JSON.parse(text.text), { brief: 'Keep the window clear.', layout: 'Straight kitchen' })
    assert.equal(image.type, 'input_image')
    assert.equal(image.detail, 'low')
    const { width, height, format } = await sharp(Buffer.from(image.image_url.split(',')[1], 'base64')).metadata()
    assert.deepEqual([width, height, format], [512, 384, 'jpeg'])
    return Response.json({ status: 'completed', usage: { input_tokens: 417, output_tokens: 34 }, output: [{ type: 'message', content: [
      { type: 'output_text', text: JSON.stringify({ message: 'The cabinets leave the window clear.' }) },
    ] }] })
  })
  const f = await fixture({ kitchenReviewer: reviewer })
  try {
    const image = async (width: number) => 'data:image/jpeg;base64,' + (await sharp({ create: {
      width, height: 384, channels: 3, background: '#476755',
    } }).jpeg().toBuffer()).toString('base64')
    const submit = (image: string) => f.api('/assistant/kitchen/review', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image, brief: 'Keep the window clear.', layout: 'Straight kitchen' }) })
    assert.equal((await submit(await image(513))).status, 400)
    assert.equal((await submit('data:image/jpeg;base64,eA==')).status, 400)
    const response = await submit(await image(512))
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { message: 'The cabinets leave the window clear.', usage: { inputTokens: 417, outputTokens: 34 } })
    assert.equal(calls, 1)
  } finally { await f.cleanup() }
})

test('floor plan tracing validates the image and sends it in a single structured request', async () => {
  const trace = { walls: [{ start: { x: .1, y: .1 }, end: { x: .9, y: .1 }, kind: 'external' }],
    openings: [{ wallIndex: 0, kind: 'door', doorLeaves: 2, start: .2, end: .4 }],
    labels: [{ point: { x: .55, y: .65 }, name: 'Lounge' }] }
  const modelTrace = { walls: [[100, 100, 900, 100, 1]],
    openings: [[0, 200, 400, 2]], labels: [{ x: 550, y: 650, name: 'Lounge' }] }
  let calls = 0
  const provider = createFloorPlanTracer('test-key', 'gpt-6.2-sol', async (url, init) => {
    calls++
    assert.equal(url, 'https://api.openai.com/v1/responses')
    const request = JSON.parse(String(init?.body))
    assert.equal(request.model, 'gpt-6.2-sol')
    assert.equal(request.store, false)
    assert.equal(request.reasoning.effort, 'low')
    assert.equal(request.text.format.strict, true)
    assert.deepEqual(request.text.format.schema.properties.openings.items.items, { type: 'integer' })
    assert.equal(request.input.length, 1)
    const image = request.input[0].content.find((item: { type: string }) => item.type === 'input_image')
    assert.match(image.image_url, /^data:image\/jpeg;base64,/)
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(modelTrace) }] }] })
  })
  const f = await fixture({ floorPlanTracer: provider })
  try {
    const bytes = await sharp({ create: { width: 400, height: 300, channels: 3, background: '#fff' } }).jpeg().toBuffer()
    const submit = (image: string, accept = 'application/json') => f.api('/assistant/floor-plan', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: accept }, body: JSON.stringify({ image }) })
    assert.equal((await submit('data:image/jpeg;base64,abc=')).status, 400)
    assert.equal(calls, 0)
    const response = await submit(`data:image/jpeg;base64,${bytes.toString('base64')}`)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), trace)
    assert.equal(calls, 1)
    const stream = await submit(`data:image/jpeg;base64,${bytes.toString('base64')}`, 'application/x-ndjson')
    assert.match(stream.headers.get('content-type') ?? '', /application\/x-ndjson/)
    const events = (await stream.text()).trim().split('\n').map(line => JSON.parse(line))
    assert.deepEqual(events, [{ type: 'heartbeat' }, { type: 'result', trace }])
    assert.equal(calls, 2)
  } finally { await f.cleanup() }
})

test('floor plan imports use a separate lower-cost model by default and accept an explicit override', async t => {
  const realFetch = globalThis.fetch
  const models: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    if (url !== 'https://api.openai.com/v1/responses') return realFetch(url, init)
    models.push(JSON.parse(String(init?.body)).model)
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [
      { type: 'output_text', text: '{"walls":[],"openings":[],"labels":[]}' },
    ] }] })
  })
  const bytes = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#fff' } }).jpeg().toBuffer()
  const body = JSON.stringify({ image: `data:image/jpeg;base64,${bytes.toString('base64')}` })
  for (const floorPlanModel of [undefined, 'gpt-6-luna']) {
    const f = await fixture({ agent: { credentials: { apiKey: 'test-key', model: 'gpt-6.2-sol' } }, floorPlanModel })
    try {
      const response = await f.api('/assistant/floor-plan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
      assert.equal(response.status, 200)
      assert.deepEqual(await response.json(), { walls: [], openings: [], labels: [] })
    } finally { await f.cleanup() }
  }
  assert.deepEqual(models, ['gpt-6.1-terra', 'gpt-6-luna'])
})

test('upper-floor tracing carries calibrated reference walls and matched corners through the editor and service', async t => {
  const reference = { walls: [[-3, 4, 7, 4, 1] as [number, number, number, number, 1]], imageWidthMetres: 12, imageHeightMetres: 10 }
  const boundary = { basis: 'lower-boundary' as const, walls: reference.walls }
  let calls = 0
  const provider = createFloorPlanTracer('test-key', 'test-model', async (_url, init) => {
    calls++
    const request = JSON.parse(String(init?.body))
    assert.ok(request.text.format.schema.required.includes('cornerMatches'))
    assert.ok(request.input[0].content[0].text.includes(JSON.stringify(calls === 1 ? reference : boundary)))
    if (calls === 2) assert.match(request.input[0].content[0].text, /full image dimensions in metres are unknown/)
    const trace = { walls: [[100, 300, 933, 300, 1]], openings: [], labels: [], cornerMatches: [[0, 0], [1, 1]] }
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(trace) }] }] })
  })
  const f = await fixture({ floorPlanTracer: provider })
  const realFetch = globalThis.fetch
  const mock = t.mock.method(globalThis, 'fetch', (url: string, init?: RequestInit) =>
    url === '/api/workspace/assistant/floor-plan' ? f.api('/assistant/floor-plan', init) : realFetch(url, init))
  try {
    const bytes = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#fff' } }).jpeg().toBuffer()
    const image = `data:image/jpeg;base64,${bytes.toString('base64')}`
    const trace = await requestFloorPlanTrace(image, new AbortController().signal, reference)
    assert.deepEqual(trace.cornerMatches, [[0, 0], [1, 1]])
    assert.deepEqual(await requestFloorPlanTrace(image, new AbortController().signal, boundary), trace)
    await assert.rejects(requestFloorPlanTrace(image, new AbortController().signal, { ...reference, imageWidthMetres: -4 }), /Invalid lower-floor reference/)
    assert.equal(calls, 2)
  } finally { mock.mock.restore(); await f.cleanup() }
})

test('floor plan streaming forwards provider timeouts and honours cancellation while reading the provider body', async t => {
  const bodyRead = Promise.withResolvers<void>()
  const tracer = createFloorPlanTracer('test-key', 'test-model', async () =>
    new Response(new ReadableStream({ pull() { bodyRead.resolve() } }, { highWaterMark: 0 })))
  const controller = new AbortController()
  const stalled = tracer('data:image/jpeg;base64,YQ==', controller.signal)
  await bodyRead.promise
  controller.abort(new DOMException('Cancelled', 'AbortError'))
  await assert.rejects(stalled, { name: 'AbortError' })

  const f = await fixture({ floorPlanTracer: async () => { throw new DOMException('Timed out', 'TimeoutError') } })
  try {
    const bytes = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#fff' } }).jpeg().toBuffer()
    const image = `data:image/jpeg;base64,${bytes.toString('base64')}`
    const original = globalThis.fetch
    const request = t.mock.method(globalThis, 'fetch', original)
    request.mock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/workspace/assistant/floor-plan') return f.api('/assistant/floor-plan', init)
      return original(url, init)
    })
    try {
      await assert.rejects(requestFloorPlanTrace(image, new AbortController().signal), /OpenAI reached the floor plan tracing time limit/)
    } finally { request.mock.restore() }
  } finally { await f.cleanup() }
})

test('saving a cloud design overwrites its stable ID without duplicate storage and preserves ownership', async () => {
  const f = await fixture({ quotaBytes: Buffer.byteLength(project) + 20 })
  try {
    const { cookie } = await f.register()
    const { asset } = await (await f.upload(cookie)).json()
    const updated = JSON.stringify({ floors: [{ id: 'upper', walls: [] }] })
    const path = `/assets/${asset.id}?${new URLSearchParams({ name: 'saved.house.json', kind: 'project' })}`
    const headers = { 'If-Match': `"${asset.sha256}"` }
    const response = await f.api(path, { method: 'PUT', body: updated, headers }, cookie)
    assert.equal(response.status, 200)
    assert.equal((await response.json()).asset.id, asset.id)
    assert.equal(await (await f.api(`/assets/${asset.id}`, {}, cookie)).text(), updated)
    assert.equal((await f.api(path, { method: 'PUT', body: project, headers }, cookie)).status, 412)
    assert.equal(await (await f.api(`/assets/${asset.id}`, {}, cookie)).text(), updated, 'a stale overwrite leaves the newer design intact')
    const list = await (await f.api('/assets', {}, cookie)).json()
    assert.equal(list.assets.length, 1)
    assert.equal(list.workspace.usedBytes, Buffer.byteLength(updated))
    const other = await f.register('other@example.test')
    assert.equal((await f.api(path, { method: 'PUT', body: project }, other.cookie)).status, 404)
    const tooLarge = JSON.stringify({ floors: [{ id: 'upper', walls: [] }], extra: 'x'.repeat(1000) })
    assert.equal((await f.api(path, { method: 'PUT', body: tooLarge }, cookie)).status, 413)
    assert.equal(await (await f.api(`/assets/${asset.id}`, {}, cookie)).text(), updated, 'a failed save keeps the previous design')
    await f.restart()
    assert.equal(await (await f.api(`/assets/${asset.id}`, {}, cookie)).text(), updated)
    assert.equal((await f.api(`/assets/${asset.id}`, { method: 'DELETE' }, cookie)).status, 200)
    assert.equal((await (await f.api('/assets', {}, cookie)).json()).workspace.usedBytes, 0)
  } finally { await f.cleanup() }
})

test('concurrent saves cannot create two projects with the same name in a workspace', async () => {
  const f = await fixture()
  try {
    const { cookie } = await f.register()
    const results = await Promise.all([
      f.upload(cookie, project, 'project', 'Springfield.json'),
      f.upload(cookie, project, 'project', 'springfield.JSON'),
    ])
    assert.deepEqual(results.map(response => response.status).sort(), [201, 409])
    const response = await f.api('/assets', {}, cookie)
    const { assets, workspace } = await response.json()
    assert.equal(assets.length, 1)
    assert.equal(workspace.usedBytes, Buffer.byteLength(project))
    const other = await f.register('another@example.test')
    assert.equal((await f.upload(other.cookie, project, 'project', 'Springfield.json')).status, 201)
  } finally { await f.cleanup() }
})

async function fixture(options: Partial<Parameters<typeof createWorkspaceService>[0]> = {}) {
  const parent = resolve(tmpdir()), directory = await mkdtemp(join(parent, 'house-workspace-test-'))
  let service: Awaited<ReturnType<typeof createWorkspaceService>>
  let base = ''
  const stop = async () => {
    if (!service) return
    service.server.closeIdleConnections()
    await new Promise<void>((resolveClose, reject) => service.server.close(error => error ? reject(error) : resolveClose()))
    service.store.close()
  }
  const start = async () => {
    service = await createWorkspaceService({ directory, allowedOrigins: [origin], ...options })
    await new Promise<void>((resolveListen, reject) => {
      service.server.once('error', reject); service.server.listen(0, '127.0.0.1', resolveListen)
    })
    const address = service.server.address()
    if (!address || typeof address === 'string') throw Error('Missing test server address')
    base = `http://127.0.0.1:${address.port}/api/workspace`
  }
  await start()
  return {
    directory, service: () => service,
    async api(path: string, init: RequestInit = {}, cookie = '') {
      return fetch(`${base}${path}`, { ...init,
        headers: { Origin: origin, 'X-House-Designer-Client': 'editor', ...(cookie ? { Cookie: cookie } : {}), ...init.headers } })
    },
    async register(email = 'alice@example.test') {
      const response = await this.api('/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Alice Example', email, password }) })
      assert.equal(response.status, 201)
      return { cookie: response.headers.get('set-cookie')!.split(';')[0], value: await response.json(), response }
    },
    async upload(cookie: string, contents = project, kind = 'project', name = 'private.house.json') {
      return this.api(`/assets?${new URLSearchParams({ name, kind })}`, { method: 'POST', body: contents }, cookie)
    },
    async restart() { await stop(); await start() },
    async cleanup() {
      await stop()
      assert.equal(dirname(resolve(directory)), parent)
      assert.ok(directory.startsWith(join(parent, 'house-workspace-test-')))
      await rm(directory, { recursive: true, force: true })
    },
  }
}

test('the design agent streams a complete response when Node reports watched worker imports', async () => {
  const f = await fixture()
  const previous = process.env.WATCH_REPORT_DEPENDENCIES
  process.env.WATCH_REPORT_DEPENDENCIES = '1'
  try {
    const corners = [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 11 }, { x: 0, y: 11 }]
    const floor = { id: 'ground', name: 'Ground floor', elevation: 0, roomHeight: 2.45, slabThickness: 0.25,
      models: [], rooms: [], walls: corners.map((start, index) => ({ id: `wall-${index}`, kind: 'external',
        start, end: corners[(index + 1) % corners.length], thickness: 0.3, height: 2.45 })) }
    const response = await f.api('/assistant/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'demo', prompt: 'Design three bedrooms and a bathroom here.', history: [], previous: null, source: {
        projectId: 'watch-test', revision: 'one', partitionThickness: 0.15, floors: [floor], models: [],
        selection: { floorId: floor.id, wallIds: [], modelIds: [], roomSignature: null, roofId: null },
      } }) })
    assert.equal(response.status, 200)
    const events = (await response.text()).trim().split('\n').map(line => JSON.parse(line))
    assert.equal(events[0]?.type, 'phase')
    assert.ok(events.slice(0, -1).every(event => event.type === 'phase'))
    assert.equal(events.at(-1)?.type, 'result')
  } finally {
    if (previous === undefined) delete process.env.WATCH_REPORT_DEPENDENCIES
    else process.env.WATCH_REPORT_DEPENDENCIES = previous
    await f.cleanup()
  }
})

test('registration creates a persistent private workspace and an HttpOnly server session', async () => {
  const f = await fixture()
  try {
    assert.equal((await (await f.api('/session')).json()).user, null)
    assert.equal((await f.api('/assets')).status, 401)
    const { cookie, value, response } = await f.register(' Alice@Example.test ')
    assert.equal(value.user.email, 'alice@example.test')
    assert.equal(value.workspace.usedBytes, 0)
    assert.equal(value.workspace.quotaBytes, 100 * 1024 * 1024)
    assert.match(response.headers.get('set-cookie')!, /HttpOnly; SameSite=Strict/)
    assert.equal(value.token, undefined)
    assert.equal(value.user.password_hash, undefined)
    const upload = await f.upload(cookie)
    assert.equal(upload.status, 201)
    const { asset } = await upload.json()
    await f.restart()
    const persisted = await (await f.api('/session', {}, cookie)).json()
    assert.deepEqual(persisted.user, value.user)
    assert.equal(persisted.workspace.usedBytes, Buffer.byteLength(project))
    const download = await f.api(`/assets/${asset.id}`, {}, cookie)
    assert.equal(await download.text(), project)
    assert.match(download.headers.get('content-disposition')!, /^attachment;/)
    const db = await readFile(join(f.directory, 'workspace.sqlite'))
    assert.equal(db.includes(Buffer.from(password)), false)
    assert.equal(db.includes(Buffer.from(cookie.split('=')[1])), false)
  } finally { await f.cleanup() }
})

test('the local catalogue account can reopen a private workspace on the same computer', async () => {
  const email = 'admin@housedesigner.local'
  const localOrigin = 'http://localhost:4173'
  const cataloguePassword = 'test catalogue password'
  let verified = 0
  const f = await fixture({ allowedOrigins: [origin, localOrigin], verifyCatalogueAdmin: async supplied => {
    verified++
    return supplied === cataloguePassword ? { id: 'catalogue-admin', email, name: 'Catalogue administrator' } : null
  } })
  const login = (password: string, loopbackOrigin = localOrigin, localProxy = true) =>
    f.api('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }),
      headers: { Origin: loopbackOrigin, ...(localProxy && { 'X-Habreno-Loopback': '1' }) } })
  try {
    assert.equal((await login(cataloguePassword, origin)).status, 401)
    assert.equal((await login(cataloguePassword, localOrigin, false)).status, 401)
    assert.equal(verified, 0)
    assert.equal((await login('wrong password')).status, 401)
    const first = await login(cataloguePassword)
    assert.equal(first.status, 200)
    const session = await first.json()
    assert.equal(session.user.email, email)
    assert.match(first.headers.get('set-cookie')!, /HttpOnly/)
    const cookie = first.headers.get('set-cookie')!.split(';')[0]
    assert.equal((await f.upload(cookie)).status, 201)
    await f.restart()
    const second = await login(cataloguePassword)
    assert.equal(second.status, 200)
    assert.equal((await second.json()).workspace.id, session.workspace.id)
    assert.equal((await f.api('/assets', {}, second.headers.get('set-cookie')!.split(';')[0]).then(response => response.json())).assets.length, 1)
  } finally { await f.cleanup() }
})

test('a matching catalogue email cannot take over a password-based workspace', async () => {
  const email = 'admin@housedesigner.local'
  const localOrigin = 'http://localhost:4173'
  const f = await fixture({ allowedOrigins: [origin, localOrigin],
    verifyCatalogueAdmin: async () => ({ id: 'catalogue-admin', email, name: 'Catalogue administrator' }) })
  try {
    const registered = await f.register(email)
    const signIn = (suppliedPassword: string) => f.api('/auth/login', {
      method: 'POST', body: JSON.stringify({ email, password: suppliedPassword }),
      headers: { Origin: localOrigin, 'X-Habreno-Loopback': '1' },
    })
    assert.equal((await signIn('catalogue password')).status, 401)
    assert.equal((await (await signIn(password)).json()).workspace.id, registered.value.workspace.id)
  } finally { await f.cleanup() }
})

test('private material and object bytes are inaccessible to other accounts even with a known asset ID', async () => {
  const f = await fixture()
  try {
    const alice = await f.register(), bob = await f.register('bob@example.test')
    const response = await f.upload(alice.cookie, material, 'material', 'private.material.json')
    assert.equal(response.status, 201)
    const { asset } = await response.json()
    assert.equal(asset.visibility, 'private')
    assert.deepEqual((await (await f.api('/assets', {}, bob.cookie)).json()).assets, [])
    assert.equal((await f.api(`/assets/${asset.id}`, {}, bob.cookie)).status, 404)
    assert.equal((await f.api(`/assets/${asset.id}`, { method: 'DELETE' }, bob.cookie)).status, 404)
    assert.equal((await f.api(`/assets/${asset.id}`)).status, 401)
    assert.equal((await f.api(`/assets/${asset.id}`, {}, alice.cookie)).status, 200)
    const glb = Buffer.alloc(20)
    glb.writeUInt32LE(0x46546c67, 0); glb.writeUInt32LE(2, 4); glb.writeUInt32LE(20, 8)
    const objectUpload = await f.api('/assets?name=object.glb&kind=object', { method: 'POST', body: glb }, alice.cookie)
    assert.equal(objectUpload.status, 201)
    const object = (await objectUpload.json()).asset
    assert.deepEqual(Buffer.from(await (await f.api(`/assets/${object.id}`, {}, alice.cookie)).arrayBuffer()), glb)
    await f.api(`/assets/${asset.id}`, { method: 'DELETE' }, alice.cookie)
    const listing = await (await f.api('/assets', {}, alice.cookie)).json()
    assert.equal(listing.assets.length, 1)
    assert.equal(listing.workspace.usedBytes, glb.byteLength)
  } finally { await f.cleanup() }
})

test('session expiry, failed credentials, duplicate registration and logout are enforced on the service', async () => {
  let time = Date.now()
  const f = await fixture({ now: () => time, sessionMilliseconds: 1000 })
  try {
    const alice = await f.register()
    assert.equal((await f.api('/auth/register', { method: 'POST', body: JSON.stringify({ email: 'alice@example.test', name: 'Again', password }) })).status, 409)
    time += 1001
    assert.equal((await f.api('/assets', {}, alice.cookie)).status, 401)
    const wrong = await f.api('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'alice@example.test', password: 'wrong password' }) })
    const missing = await f.api('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'missing@example.test', password }) })
    assert.equal(wrong.status, 401); assert.deepEqual(await wrong.json(), await missing.json())
    const login = await f.api('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'ALICE@example.test', password }) })
    assert.equal(login.status, 200)
    const cookie = login.headers.get('set-cookie')!.split(';')[0]
    assert.equal((await f.api('/assets', {}, cookie)).status, 200)
    const logout = await f.api('/auth/logout', { method: 'POST' }, cookie)
    assert.match(logout.headers.get('set-cookie')!, /Max-Age=0/)
    assert.equal((await f.api('/assets', {}, cookie)).status, 401)
  } finally { await f.cleanup() }
})

test('concurrent uploads cannot overrun a workspace allowance and deletion releases its usage', async () => {
  const f = await fixture({ quotaBytes: Buffer.byteLength(project) + 1 })
  try {
    const { cookie } = await f.register()
    const responses = await Promise.all([
      f.upload(cookie, project, 'project', 'first.json'),
      f.upload(cookie, project, 'project', 'second.json'),
    ])
    assert.deepEqual(responses.map(response => response.status).sort(), [201, 413])
    const listing = await (await f.api('/assets', {}, cookie)).json()
    assert.equal(listing.assets.length, 1)
    assert.equal(listing.workspace.usedBytes, Buffer.byteLength(project))
    await f.api(`/assets/${listing.assets[0].id}`, { method: 'DELETE' }, cookie)
    assert.equal((await f.upload(cookie)).status, 201)
  } finally { await f.cleanup() }
})

test('the current Colin house fits the default limits and downloads byte for byte', async () => {
  const f = await fixture()
  try {
    const { cookie } = await f.register()
    const contents = await readFile(new URL('../colin_house_v2.json', import.meta.url))
    const response = await f.api('/assets?name=colin.house.json&kind=project', { method: 'POST', body: contents }, cookie)
    assert.equal(response.status, 201)
    const { asset } = await response.json()
    assert.equal(asset.bytes, contents.length)
    const downloaded = await f.api(`/assets/${asset.id}`, {}, cookie)
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), contents)
  } finally { await f.cleanup() }
})

test('failed object writes release reservations and are never listed as saved files', async () => {
  const f = await fixture({ objects: { put: async () => { throw Error('Injected storage failure') },
    get: async () => new Uint8Array(), delete: async () => {} } })
  try {
    const { cookie } = await f.register()
    const response = await f.upload(cookie)
    assert.equal(response.status, 500)
    assert.equal((await response.text()).includes('Injected'), false)
    const listing = await (await f.api('/assets', {}, cookie)).json()
    assert.deepEqual(listing.assets, [])
    assert.equal(listing.workspace.usedBytes, 0)
  } finally { await f.cleanup() }
})

test('bad origins, forged browser mutations, invalid files, directory names and oversized uploads are rejected', async () => {
  const f = await fixture({ maxUploadBytes: 1024 })
  try {
    const { cookie } = await f.register()
    assert.equal((await f.api('/auth/logout', { method: 'POST', headers: { Origin: 'https://untrusted.example' } }, cookie)).status, 403)
    assert.equal((await f.api('/auth/logout', { method: 'POST', headers: { 'X-House-Designer-Client': '' } }, cookie)).status, 403)
    assert.equal((await f.upload(cookie, material, 'project')).status, 400)
    assert.equal((await f.upload(cookie, project, 'material')).status, 400)
    assert.equal((await f.upload(cookie, 'not a GLB', 'object', 'wrong.glb')).status, 400)
    assert.equal((await f.upload(cookie, project, 'project', '../escape.json')).status, 400)
    assert.equal((await f.upload(cookie, 'x'.repeat(1025))).status, 413)
    assert.equal((await f.upload(cookie, project)).status, 201)
  } finally { await f.cleanup() }
})

test('an interrupted storage operation is cleaned up on restart', async () => {
  // Exercise recovery against real files and database reservations without
  // leaving the HTTP request hanging or terminating the test process.
  const f = await fixture()
  try {
    const { cookie } = await f.register()
    const result = await f.upload(cookie)
    const { asset } = await result.json()
    const objects = createLocalWorkspaceObjects(join(f.directory, 'objects'))
    const workspace = (await (await f.api('/session', {}, cookie)).json()).workspace
    assert.equal(Buffer.from(await objects.get(workspace.id, asset.id)).toString(), project)
    // Simulate a process ending after writing bytes but before marking ready.
    const db = new DatabaseSync(join(f.directory, 'workspace.sqlite'))
    try { db.prepare("UPDATE assets SET state='pending' WHERE id=?").run(asset.id) } finally { db.close() }
    await f.restart()
    const login = await f.api('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'alice@example.test', password }) })
    const restored = await (await f.api('/assets', {}, login.headers.get('set-cookie')!.split(';')[0])).json()
    assert.equal(restored.assets.length, 0)
    assert.equal(restored.workspace.usedBytes, 0)
    await assert.rejects(objects.get(workspace.id, asset.id), { code: 'ENOENT' })
  } finally { await f.cleanup() }
})

test('authentication rate limits survive forwarding-header spoofing and reset after their window', async () => {
  let time = Date.now()
  const f = await fixture({ now: () => time })
  try {
    for (let index = 0; index < 20; index++) {
      const response = await f.api('/auth/register', { method: 'POST', body: '{}', headers: { 'X-Forwarded-For': `192.0.2.${index}` } })
      assert.equal(response.status, 400)
    }
    const blocked = await f.api('/auth/register', { method: 'POST', body: '{}' })
    assert.equal(blocked.status, 429)
    assert.ok(Number(blocked.headers.get('retry-after')) > 0)
    time += 15 * 60 * 1000 + 1
    await f.register()
  } finally { await f.cleanup() }
})

test('a failed cleanup keeps its bytes reserved until recovery succeeds', async () => {
  let failCleanup = true
  let backing: ReturnType<typeof createLocalWorkspaceObjects>
  const f = await fixture({ objects: {
    put: async (workspaceId, assetId, contents) => {
      await backing.put(workspaceId, assetId, contents)
      throw Error('Write acknowledgement failed')
    },
    get: (workspaceId, assetId) => backing.get(workspaceId, assetId),
    delete: async (workspaceId, assetId) => {
      if (failCleanup) throw Error('Storage temporarily unavailable')
      await backing.delete(workspaceId, assetId)
    },
  } })
  try {
    backing = createLocalWorkspaceObjects(join(f.directory, 'objects'))
    const { cookie, value } = await f.register()
    await assert.rejects(f.service().store.upload(value.user.id, {
      name: 'pending.house.json', kind: 'project', contentType: 'application/json', contents: Buffer.from(project),
    }))
    const pending = await (await f.api('/assets', {}, cookie)).json()
    assert.deepEqual(pending.assets, [])
    assert.equal(pending.workspace.usedBytes, Buffer.byteLength(project))
    failCleanup = false
    await f.restart()
    const recovered = await (await f.api('/assets', {}, cookie)).json()
    assert.equal(recovered.workspace.usedBytes, 0)
  } finally { await f.cleanup() }
})
