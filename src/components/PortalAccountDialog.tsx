import { useEffect, useRef, useState, type FormEvent } from 'react'
import { portalRequest, setPortalToken, type PortalSession } from '../assetPortalClient'
import './AccountDialog.css'

export function PortalAccountDialog({ session, checking, onClose, onSignedIn }: {
  session: PortalSession | null
  checking: boolean
  onClose: () => void
  onSignedIn: (session: PortalSession) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const title = session ? 'Catalogue account' : 'Catalogue admin sign-in'

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const element = dialog.current
    element?.showModal()
    return () => { element?.close(); if (previous?.isConnected) previous.focus() }
  }, [])

  const authenticate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const fields = new FormData(event.currentTarget)
    const email = String(fields.get('email') ?? '')
    const password = String(fields.get('password') ?? '')
    setBusy(true)
    setError('')
    setStatus('')
    try {
      const next = await portalRequest<PortalSession>('/api/portal/login', {
        method: 'POST', body: JSON.stringify({ email, password }),
      })
      if (next.user.role !== 'admin') throw new Error('A catalogue administrator account is required.')
      setPortalToken(next.token)
      onSignedIn(next)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The request failed. Please try again.')
    } finally { setBusy(false) }
  }

  return <dialog ref={dialog} className="account-dialog portal-account-dialog" aria-label={title}
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <header>
      <h1>{title}</h1>
      <button type="button" disabled={busy} onClick={onClose}>Close</button>
    </header>
    {checking ? <p role="status">Checking your catalogue session…</p> : session ? <>
      <p>{session.user.email} · Administrator</p>
      <button type="button" onClick={() => { setPortalToken(null); setStatus('Signed out.') }}>Sign out</button>
    </> : <>
      <p>Sign in to manage the public material and object catalogues.</p>
      <form className="account-form" onSubmit={event => void authenticate(event)}>
        <label>Email<input name="email" type="email" autoComplete="username" required disabled={busy} /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password"
          required disabled={busy} /></label>
        <button className="account-primary" type="submit" disabled={busy}>{busy ? 'Please wait…' : 'Sign in'}</button>
      </form>
      {error && <p className="portal-account-error" role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
    </>}
  </dialog>
}
