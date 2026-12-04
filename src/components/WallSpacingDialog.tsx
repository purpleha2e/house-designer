import { useMeasurementUnits } from '../editorSettings'
import { useEffect, useRef, useState } from 'react'

export function WallSpacingDialog({ currentGap, onApply, onClose }: {
  currentGap: number
  onApply: (gap: number) => string | undefined
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const units = useMeasurementUnits()
  const initialGap = Number(units.length(currentGap).toFixed(6))
  const [value, setValue] = useState(initialGap > 0 ? String(initialGap) : '')
  const [error, setError] = useState<string>()

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  return (
    <dialog ref={dialog} className="wall-spacing-dialog" aria-labelledby="wall-spacing-title"
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => { event.preventDefault(); onClose() }}>
      <h2 id="wall-spacing-title">Space walls</h2>
      <p>The first wall you selected stays in place. The second moves, and connected walls adjust to stay joined.</p>
      <form onSubmit={event => {
        event.preventDefault()
        const gap = Number(value)
        if (!Number.isFinite(gap) || gap <= 0) {
          setError('Enter a distance greater than zero.')
          return
        }
        const message = onApply(units.metres(gap))
        if (message) setError(message)
        else onClose()
      }}>
        <label>
          Clear distance between wall faces ({units.symbol})
          <input autoFocus type="number" inputMode="decimal" step="any" value={value}
            aria-invalid={error ? true : undefined} aria-describedby={error ? 'wall-spacing-error' : undefined}
            onFocus={event => event.target.select()}
            onChange={event => { setValue(event.target.value); setError(undefined) }} />
        </label>
        {error && <p id="wall-spacing-error" className="wall-spacing-error" role="alert">{error}</p>}
        <div className="wall-spacing-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit">Apply</button>
        </div>
      </form>
    </dialog>
  )
}
