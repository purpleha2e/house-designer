import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from 'react'
import './ObjectBuilder.css'

export const CatalogueBuilderContext = createContext(false)

export function BuilderSaveActions({ editing, saveLabel, disabled, onSave }: {
  editing: boolean
  saveLabel: string
  disabled: boolean
  onSave: (place: boolean) => void
}) {
  const catalogue = useContext(CatalogueBuilderContext)
  const primarySave = editing || catalogue
  const save = <button type="button" disabled={disabled} className={primarySave ? 'primary' : undefined}
    data-default-save={primarySave || undefined} onClick={() => onSave(false)}>{catalogue && !editing ? 'Save to catalogue' : saveLabel}</button>
  const place = <button type="button" disabled={disabled} className={primarySave ? undefined : 'primary'}
    onClick={() => onSave(true)}>Save and place</button>
  return primarySave ? <>{place}{save}</> : <>{save}{place}</>
}

export function BuilderDialog({ title, onClose, expanded, busy, children }: {
  title: string
  onClose: () => void
  expanded?: boolean
  busy?: boolean
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    element?.querySelector<HTMLButtonElement>('[data-default-save]:enabled')?.focus()
  }, [])

  return <dialog ref={dialog} className={`object-builder${expanded ? ' object-builder-expanded' : ''}`}
    aria-labelledby={titleId} onCancel={event => {
      event.preventDefault()
      if (!busy) onClose()
    }} onKeyDown={event => event.stopPropagation()}>
    <header className="object-builder-header">
      <h2 id={titleId}>{title}</h2>
      <button type="button" aria-label={`Close ${title.toLowerCase()}`} disabled={busy} onClick={onClose}>×</button>
    </header>
    {children}
  </dialog>
}
