import type { SurfaceMaterialProduct } from '../types'
import { defaultStoneLedge, type StoneLedge } from '../windowDesign'
import { MaterialChoice } from './MaterialChoice'

const dimensions = [
  ['thickness', 'Ledge thickness (mm)', 1],
  ['projection', 'Projection beyond outside wall (mm)', 1],
  ['left', 'Extension past left jamb (mm)', 0],
  ['right', 'Extension past right jamb (mm)', 0],
] as const

export function StoneLedgeFields({ ledge, materials, onChange }: {
  ledge?: StoneLedge; materials: SurfaceMaterialProduct[]; onChange: (ledge?: StoneLedge) => void
}) {
  return <>
    <label className="window-builder-checkbox"><input type="checkbox" checked={!!ledge}
      onChange={event => onChange(event.target.checked ? { ...defaultStoneLedge } : undefined)} />Use stone sill</label>
    {ledge && <>
      {dimensions.map(([key, label, min]) => <label key={key}>{label}<input type="number" min={min} step="1"
        key={ledge[key]} defaultValue={Math.round(ledge[key] * 1000)}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
        onBlur={event => {
          const value = event.currentTarget.valueAsNumber
          if (!Number.isFinite(value) || value < min) event.currentTarget.value = String(Math.round(ledge[key] * 1000))
          else if (value / 1000 !== ledge[key]) onChange({ ...ledge, [key]: value / 1000 })
        }} /></label>)}
      <MaterialChoice label="Stone ledge" value={ledge.materialId ?? ''} materials={materials.filter(m => !m.videoClip)}
        original={{ label: 'Flat colour', color: ledge.color }} scaleOnly textureTransform={ledge}
        onTextureChange={(_, textureScale) => onChange({ ...ledge, textureScale })}
        onChange={id => onChange({ ...ledge, materialId: id || undefined })} />
      {!ledge.materialId && <label>Ledge colour<input type="color" value={ledge.color}
        onChange={event => onChange({ ...ledge, color: event.target.value })} /></label>}
    </>}
  </>
}
