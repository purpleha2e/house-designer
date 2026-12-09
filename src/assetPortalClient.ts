export type PortalSession = {
  manufacturer: { id: string; name: string; slug: string } | null
  token: string
  user: { email: string; id: string; name: string; role: 'admin' | 'manufacturer' }
}

export const portalTokenStorageKey = 'houseDesignerAssetPortalToken'
const portalTokenChanged = 'house-designer:portal-token-changed'

export function readPortalToken() {
  return localStorage.getItem(portalTokenStorageKey)
}

export function setPortalToken(token: string | null) {
  if (token) localStorage.setItem(portalTokenStorageKey, token)
  else localStorage.removeItem(portalTokenStorageKey)
  window.dispatchEvent(new Event(portalTokenChanged))
}

export function subscribePortalToken(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === portalTokenStorageKey || event.key === null) listener()
  }
  window.addEventListener(portalTokenChanged, listener)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(portalTokenChanged, listener)
    window.removeEventListener('storage', onStorage)
  }
}

export class PortalRequestError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'PortalRequestError'
    this.status = status
  }
}

export async function portalRequest<T>(path: string, { body, method = 'GET', token }: {
  body?: BodyInit; method?: string; token?: string | null
} = {}) {
  const headers = new Headers()
  if (token) headers.set('authorization', `Bearer ${token}`)
  if (body && !(body instanceof FormData)) headers.set('content-type', 'application/json')
  let response: Response
  try {
    response = await fetch(path, { body, headers, method })
  } catch {
    const message = method === 'POST' && path === '/api/portal/materials/publish'
      ? 'The upload did not receive a response from the asset portal. Check the destination folder before retrying.'
      : 'Could not connect to the asset portal.'
    throw new PortalRequestError(message, 0)
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401 && token) {
      // A delayed rejection for an old login must not clear a newer one.
      if (readPortalToken() === token) setPortalToken(null)
      throw new PortalRequestError('Your catalogue session has ended. Sign in again to continue.', 401)
    }
    if (response.status === 404 && path === '/api/portal/models/publish') {
      throw new PortalRequestError('Restart the asset portal to publish from the Object Browser.', response.status)
    }
    if (response.status === 404 && path === '/api/portal/catalogue-folders') {
      throw new PortalRequestError('Restart the asset portal to create folders in the public catalogue.', response.status)
    }
    if (response.status === 404 && (path === '/api/portal/material-catalogue' || path === '/api/portal/materials/publish' ||
      (method === 'PATCH' && path.startsWith('/api/portal/materials/') && (data.error === 'Not found' || !data.error)))) {
      throw new PortalRequestError('The material browser needs the current asset portal. Restart the asset portal, then choose Catalogue admin sign-in from the project menu.', response.status)
    }
    throw new PortalRequestError(data.error ?? 'Asset portal request failed', response.status)
  }
  return data as T
}
