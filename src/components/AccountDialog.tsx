import { useEffect, useRef, useState, type FormEvent } from 'react'
import { workspaceClient, formatWorkspaceBytes, formatWorkspaceDesignDate, type WorkspaceAsset, type WorkspaceSession } from '../workspace/workspaceClient'
import './AccountDialog.css'

export function AccountDialog({ onClose, onSignedIn, onOpenProject, onSessionChange, onOpenFromDevice }: {
  onClose: () => void
  onSignedIn?: () => void
  onOpenProject?: (project: WorkspaceAsset) => void
  onSessionChange?: (signedIn: boolean) => void
  onOpenFromDevice?: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const controller = useRef<AbortController | null>(null)
  const [session, setSession] = useState<WorkspaceSession | null>(null)
  const [action, setAction] = useState<'login' | 'register'>('login')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [message, setMessage] = useState('')
  const sessionChanged = useRef(onSessionChange)
  useEffect(() => { sessionChanged.current = onSessionChange }, [onSessionChange])

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const element = dialog.current, pending = new AbortController()
    controller.current = pending
    element?.showModal()
    void workspaceClient.session(pending.signal).then(next => {
      if (!pending.signal.aborted) { setSession(next); sessionChanged.current?.(!!next.user) }
    }).catch(error => {
      if (!pending.signal.aborted) { setUnavailable(true); setMessage(error instanceof Error ? error.message : 'Could not load your account.') }
    }).finally(() => { if (!pending.signal.aborted) setLoading(false) })
    return () => { pending.abort(); element?.close(); if (previous?.isConnected) previous.focus() }
  }, [])

  const run = async (operation: (signal: AbortSignal) => Promise<void>) => {
    const signal = controller.current?.signal
    if (busy || !signal || signal.aborted) return
    setBusy(true); setMessage('')
    try { await operation(signal) }
    catch (error) { if (!signal.aborted) setMessage(error instanceof Error ? error.message : 'The request failed. Please try again.') }
    finally { if (!signal.aborted) setBusy(false) }
  }
  const authenticate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    void run(async signal => {
      const next = await workspaceClient.authenticate(action, { name: String(fields.get('name') ?? ''),
        email: String(fields.get('email') ?? ''), password: String(fields.get('password') ?? '') }, signal)
      setSession(next)
      onSessionChange?.(!!next.user)
      if (next.user) onSignedIn?.()
    })
  }
  return <dialog ref={dialog} className="account-dialog" aria-label={onOpenFromDevice ? 'Open design' : 'Account and private workspace'}
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
    <header><div><span className="account-eyebrow">HABRENO</span><h1>{onOpenFromDevice ? 'Open design' : 'Account & workspace'}</h1></div>
      <button type="button" aria-label="Close account" disabled={busy} onClick={onClose}>Close</button></header>
    {session?.mode === 'local-development' && <p className="account-development">{session.storage === 'spaces'
      ? 'Development accounts are stored on this computer. Private files are stored in DigitalOcean Spaces.'
      : 'Local development service. Accounts and files are stored on this computer.'}</p>}
    {loading ? <p role="status">Connecting to your workspace…</p> : unavailable ? <div>
      <p role="alert">{message}</p><p>You can continue creating and saving houses without signing in.</p>
      <button type="button" disabled={busy} onClick={() => void run(async signal => {
        const next = await workspaceClient.session(signal)
        setSession(next); onSessionChange?.(!!next.user); setUnavailable(false)
      })}>Try again</button>
    </div> : session?.user && session.workspace ? <>
      <section className="account-summary"><div><h2>{session.user.name}</h2><p>{session.user.email}</p></div>
        <button type="button" disabled={busy} onClick={() => void run(async signal => {
          await workspaceClient.logout(signal); setSession(current => current ? { ...current, user: null, workspace: null } : null)
          onSessionChange?.(false)
          setAction('login'); setMessage('Signed out.')
        })}>Sign out</button></section>
      <section className="account-storage" aria-label="Workspace storage">
        <h2>Private storage</h2>
        <p>{formatWorkspaceBytes(session.workspace.usedBytes)} used of {formatWorkspaceBytes(session.workspace.quotaBytes)}</p>
        <progress value={session.workspace.usedBytes} max={session.workspace.quotaBytes} aria-label="Storage used" />
      </section>
      <WorkspaceDesigns key={session.user.id} onOpenProject={onOpenProject} openPicker={!!onOpenFromDevice} />
      <p role="status" className="account-message">{message}</p>
    </> : <>
      <div className="account-tabs" aria-label="Account action">
        <button type="button" disabled={busy} aria-pressed={action === 'login'} onClick={() => { setAction('login'); setMessage('') }}>Sign in</button>
        <button type="button" disabled={busy} aria-pressed={action === 'register'} onClick={() => { setAction('register'); setMessage('') }}>Create account</button>
      </div>
      <form key={action} className="account-form" onSubmit={authenticate}>
        {action === 'register' && <label>Name<input name="name" autoComplete="name" required minLength={2} maxLength={80} disabled={busy} /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} disabled={busy} /></label>
        <label>Password<input name="password" type="password" autoComplete={action === 'register' ? 'new-password' : 'current-password'}
          required minLength={action === 'register' ? 12 : undefined} maxLength={128} disabled={busy} /></label>
        {action === 'register' && <small>Use at least 12 characters.</small>}
        <button className="account-primary" disabled={busy}>{busy ? 'Please wait…' : action === 'register' ? 'Create private workspace' : 'Sign in'}</button>
        <p role="status" className="account-message">{message}</p>
      </form>
      <p>{onOpenFromDevice ? 'Sign in to open a design saved to your workspace.' : 'You can create and save houses locally without an account.'}</p>
    </>}
    {onOpenFromDevice && <button type="button" disabled={busy} onClick={() => {
      dialog.current?.close()
      onOpenFromDevice()
    }}>Open from device...</button>}
  </dialog>
}

function WorkspaceDesigns({ onOpenProject, openPicker }: {
  onOpenProject?: (project: WorkspaceAsset) => void
  openPicker: boolean
}) {
  const [projects, setProjects] = useState<WorkspaceAsset[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    void workspaceClient.list(controller.signal).then(({ assets }) => {
      if (!controller.signal.aborted) setProjects(assets.filter(asset => asset.kind === 'project'))
    }).catch(error => {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Could not load your designs.')
    })
    return () => controller.abort()
  }, [])
  return <section aria-label="My designs">
    <h2>My designs</h2>
    {error ? <p role="alert">{error}</p> : !projects ? <p role="status">Loading designs…</p> :
      projects.length === 0 ? <p>Saved designs will appear here.</p> :
      <ul className="workspace-designs">{projects.map(project => {
        const name = project.name.replace(/\.json$/i, '')
        const date = new Date(project.createdAt)
        const created = formatWorkspaceDesignDate(project.createdAt)
        return <li key={project.id}>
          <div className="workspace-design-title">
            <strong>{name}</strong>
            <small>Created <time dateTime={date.toISOString()}>{created}</time></small>
          </div>
          {onOpenProject && <button type="button" aria-label={`${openPicker ? 'Open' : 'Edit'} ${name}, created ${created}`}
            onClick={() => onOpenProject(project)}>{openPicker ? 'Open' : 'Edit'}</button>}
          <a href={`?view=${encodeURIComponent(project.id)}`} target={onOpenProject ? '_blank' : undefined}
            rel={onOpenProject ? 'noopener' : undefined} aria-label={`View ${name} in 3D / VR, created ${created}`}>View in 3D / VR</a>
        </li>
      })}</ul>}
  </section>
}
