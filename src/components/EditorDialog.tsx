import { useId, useLayoutEffect, useRef, useState } from 'react'
import './EditorDialog.css'

export interface EditorDialogOptions {
  title: string
  message: string
  acceptLabel: string
  cancelLabel?: string
  discardLabel?: string
  destructive?: boolean
  input?: { label: string; initialValue: string }
  choice?: { label: string; options: { value: string; label: string }[] }
}

export type EditorDecision = { action: 'accept'; value: string } | { action: 'cancel' | 'discard' }

export function EditorDialog({ title, message, acceptLabel, cancelLabel, discardLabel, destructive, input, choice, onDecision }:
  EditorDialogOptions & { onDecision: (decision: EditorDecision) => void }) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const safeButton = useRef<HTMLButtonElement>(null)
  const [value, setValue] = useState(input?.initialValue ?? '')

  useLayoutEffect(() => {
    const element = dialog.current
    const previous = document.activeElement
    element?.showModal()
    if (field.current) {
      field.current.focus()
      field.current.select()
    } else {
      safeButton.current?.focus()
    }
    return () => {
      element?.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])

  const needsValue = !!(input || choice)
  return <dialog ref={dialog} className="editor-dialog" role={needsValue ? 'dialog' : 'alertdialog'}
    aria-labelledby={id + '-title'} aria-describedby={id + '-message'}
    onCancel={event => { event.preventDefault(); onDecision({ action: 'cancel' }) }}
    onKeyDown={event => {
      event.stopPropagation()
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') event.preventDefault()
    }}>
    <form onSubmit={event => {
      event.preventDefault()
      if (!needsValue || value.trim()) onDecision({ action: 'accept', value: value.trim() })
    }}>
      <h2 id={id + '-title'}>{title}</h2>
      <p id={id + '-message'}>{message}</p>
      {input && <label>{input.label}
        <input ref={field} value={value} onChange={event => setValue(event.target.value)} required />
      </label>}
      {choice && <label>{choice.label}
        <select value={value} onChange={event => setValue(event.target.value)} required>
          <option value="" disabled>Choose a design</option>
          {choice.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>}
      <div className="editor-dialog-actions">
        {cancelLabel && <button ref={safeButton} type="button" onClick={() => onDecision({ action: 'cancel' })}>{cancelLabel}</button>}
        {discardLabel && <button type="button" className="dialog-discard" onClick={() => onDecision({ action: 'discard' })}>{discardLabel}</button>}
        <button ref={cancelLabel ? undefined : safeButton} type="submit" className={destructive ? 'dialog-danger' : 'dialog-primary'}
          disabled={needsValue && !value.trim()}>{acceptLabel}</button>
      </div>
    </form>
  </dialog>
}
