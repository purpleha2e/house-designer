import { useEffect, useState, useSyncExternalStore } from 'react'
import { PortalRequestError, portalRequest, readPortalToken, setPortalToken, subscribePortalToken, type PortalSession } from '../assetPortalClient'

export function usePortalSession() {
  const token = useSyncExternalStore(subscribePortalToken, readPortalToken)
  const [checked, setChecked] = useState<{ token: string; session: PortalSession | null } | null>(null)

  useEffect(() => {
    if (!token) return
    let active = true
    void portalRequest<Omit<PortalSession, 'token'>>('/api/portal/session', { token }).then(session => {
      if (!active) return
      if (session.user.role === 'admin') setChecked({ token, session: { ...session, token } })
      else if (readPortalToken() === token) setPortalToken(null)
    }).catch(error => {
      if (!active) return
      setChecked({ token, session: null })
      if (error instanceof PortalRequestError && error.status === 401 && readPortalToken() === token) setPortalToken(null)
    })
    return () => { active = false }
  }, [token])

  return {
    session: checked?.token === token ? checked.session : null,
    checking: !!token && checked?.token !== token,
  }
}
