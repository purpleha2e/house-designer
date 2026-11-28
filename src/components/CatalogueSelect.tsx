import { useState } from 'react'
import { normalizeMaterialLabel } from '../materials/materialCatalogueMetadata'

// Catalogue labels are trimmed, so a space can represent an optional blank value.
const noSelection = ' '

export function CatalogueSelect({ label, options, value, onChange, disabled, emptyLabel, name, maxLength }: {
  label: string
  options: string[]
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  emptyLabel?: string
  name?: string
  maxLength?: number
}) {
  const [adding, setAdding] = useState(false)
  const current = normalizeMaterialLabel(value)
  const existing = options.find(option => option.toLowerCase() === current.toLowerCase())
  const showInput = adding || (!current && !emptyLabel)
  const selected = showInput ? '' : existing ?? (current || noSelection)
  return <>
    <label>{label}<select name={showInput ? undefined : name} disabled={disabled} value={selected} onChange={event => {
      const selection = event.currentTarget.value
      setAdding(selection === '')
      onChange(selection.trim())
    }}>
      {emptyLabel && <option value={noSelection}>{emptyLabel}</option>}
      {!showInput && current && !existing && <option value={current}>{current}</option>}
      {options.map(option => <option key={option} value={option}>{option}</option>)}
      <option value="">Add new {label.toLowerCase()}…</option>
    </select></label>
    {showInput && <label>New {label.toLowerCase()}<input name={name} autoFocus={adding} required maxLength={maxLength} disabled={disabled}
      pattern={name ? '.*\\S.*' : undefined} value={value} onChange={event => onChange(event.currentTarget.value)} /></label>}
  </>
}
