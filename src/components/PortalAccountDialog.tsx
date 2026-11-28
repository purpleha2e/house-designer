import { useEffect, useRef, useState, type FormEvent } from 'react'
import { portalRequest, setPortalToken, type PortalSession } from '../assetPortalClient'
import './AccountDialog.css'

export function PortalAccountDialog({ session, checking, onClose, onSignedIn }: {
  session: PortalSession | null
  checking: boolean
  onClose: () => void
  onSignedIn: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [registering, setRegistering] = useState(false)
  const [registrationEmail, setRegistrationEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const title = session ? 'Catalogue account' : registering ? 'Create manufacturer account' : 'Sign in'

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
      if (registering) {
        await portalRequest('/api/portal/signup', {
          method: 'POST', body: JSON.stringify({ name: fields.get('name'), email, password }),
        })
        setRegistrationEmail(email)
        setRegistering(false)
        setStatus('Manufacturer account created. You can now sign in.')
      } else {
        const next = await portalRequest<PortalSession>('/api/portal/login', {
          method: 'POST', body: JSON.stringify({ email, password }),
        })
        setPortalToken(next.token)
        onSignedIn()
      }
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
      <p>{session.user.email} · {session.user.role === 'admin' ? 'Administrator' : 'Manufacturer'}</p>
      <button type="button" onClick={() => { setPortalToken(null); setStatus('Signed out.') }}>Sign out</button>
    </> : <>
      {!registering && <p>Use your catalogue administrator or manufacturer account.</p>}
      <form key={registering ? 'register' : 'login'} className="account-form" onSubmit={event => void authenticate(event)}>
        {registering && <label>Manufacturer<input name="name" autoComplete="organization" required disabled={busy} /></label>}
        <label>Email<input name="email" type="email" autoComplete="username" defaultValue={registrationEmail} required disabled={busy} /></label>
        <label>Password<input name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'}
          required disabled={busy} /></label>
        <button className="account-primary" type="submit" disabled={busy}>{busy ? 'Please wait…' : registering ? 'Create account' : 'Sign in'}</button>
      </form>
      {error && <p className="portal-account-error" role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      <div className="portal-account-actions">
        <button type="button" disabled={busy} onClick={() => { setRegistering(!registering); setError(''); setStatus('') }}>
          {registering ? 'Back to sign in' : 'Create manufacturer account'}
        </button>
      </div>
    </>}
  </dialog>
}
