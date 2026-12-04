import { useEffect, useState, useSyncExternalStore } from 'react'
import { portalRequest, readPortalToken, setPortalToken, subscribePortalToken, type PortalSession } from '../assetPortalClient'

export function usePortalSession(accountOpen: boolean) {
  const token = useSyncExternalStore(subscribePortalToken, readPortalToken)
  const [checked, setChecked] = useState<{ token: string; accountOpen: boolean; session: PortalSession | null } | null>(null)

  useEffect(() => {
    if (!token) return
    let active = true
    void portalRequest<Omit<PortalSession, 'token'>>('/api/portal/session', { token }).then(session => {
      if (!active) return
      if (session.user.role === 'admin') setChecked({ token, accountOpen, session: { ...session, token } })
      else if (readPortalToken() === token) setPortalToken(null)
    }).catch(() => {
      if (!active) return
      setChecked({ token, accountOpen, session: null })
    })
    return () => { active = false }
  }, [token, accountOpen])

  return {
    session: checked?.token === token ? checked.session : null,
    checking: !!token && (checked?.token !== token || (accountOpen && !checked.accountOpen)),
  }
}
