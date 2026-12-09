export type Workspace = { id: string; quotaBytes: number; usedBytes: number }
export type WorkspaceSession = {
  user: { id: string; email: string; name: string } | null
  workspace: Workspace | null
  mode: 'local-development'
  storage?: 'device' | 'spaces'
  maxUploadBytes: number
}
export type WorkspaceAsset = {
  id: string; name: string; kind: 'material' | 'object' | 'project'; bytes: number
  contentType: string; createdAt: number; visibility: 'private'; sha256: string
}
const endpoint = '/api/workspace'
export const workspaceEnabled = import.meta.env.VITE_STATIC_EDITOR !== '1' || import.meta.env.VITE_HOSTED_WORKSPACE === '1'

export class WorkspaceRequestError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function workspaceFetch(path: string, options: RequestInit = {}) {
  try {
    return await fetch(`${endpoint}${path}`, { ...options, credentials: 'same-origin',
      headers: { 'X-House-Designer-Client': 'editor', ...options.headers } })
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw Error('The account service is unavailable. You can keep working locally.', { cause: error })
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await workspaceFetch(path, options)
  const value = await response.json().catch(() => null)
  if (!response.ok || !value) {
    throw new WorkspaceRequestError(value?.error ?? 'The account service is unavailable. You can keep working locally.', response.status)
  }
  return value as T
}

export const workspaceClient = {
  session: (signal?: AbortSignal) => request<WorkspaceSession>('/session', { signal }),
  authenticate: (action: 'register' | 'login', credentials: { email: string; password: string; name?: string }, signal?: AbortSignal) =>
    request<WorkspaceSession>(`/auth/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials), signal }),
  logout: (signal?: AbortSignal) => request<{ ok: boolean }>('/auth/logout', { method: 'POST', signal }),
  list: (signal?: AbortSignal) => request<{ assets: WorkspaceAsset[]; workspace: Workspace }>('/assets', { signal }),
  async readProject(id: string, signal?: AbortSignal) {
    const path = `/assets/${encodeURIComponent(id)}`
    const response = await workspaceFetch(path, { signal })
    if (!response.ok) {
      const body = await response.json().catch(() => null)
      throw Error(body?.error ?? 'Could not open this design.')
    }
    return response.text()
  },
  upload: (file: File, kind: WorkspaceAsset['kind'], signal?: AbortSignal) => request<{ asset: WorkspaceAsset; workspace: Workspace }>(
    `/assets?${new URLSearchParams({ name: file.name, kind })}`, { method: 'POST', body: file, signal }),
  remove: (id: string, signal?: AbortSignal) => request<{ ok: boolean; workspace: Workspace }>(`/assets/${encodeURIComponent(id)}`, { method: 'DELETE', signal }),
  replaceProject: (id: string, file: File, expectedHash?: string) => request<{ asset: WorkspaceAsset; workspace: Workspace }>(
    `/assets/${encodeURIComponent(id)}?${new URLSearchParams({ name: file.name, kind: 'project' })}`,
    { method: 'PUT', body: file, headers: expectedHash ? { 'If-Match': `"${expectedHash}"` } : undefined }),
  downloadUrl: (id: string) => `${endpoint}/assets/${encodeURIComponent(id)}`,
}

export function formatWorkspaceBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} bytes`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const designCreatedAt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export const formatWorkspaceDesignDate = (timestamp: number) => designCreatedAt.format(timestamp)
