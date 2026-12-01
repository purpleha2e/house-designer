import { ObjectPreviewLighting } from './ObjectPreviewLighting'
import { useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { createGarageDoorDesign, doorDefinition, garageDoorDimensions, validateDoorDesign, type DoorDesign, type GarageDoorOptions } from '../doorDesign.ts'
import type { ModelDefinition } from '../models/modelLibrary.ts'
import { BuilderDialog } from './ObjectBuilder'
import { DoorMesh } from './DoorMesh'

const mm = (value: number) => Math.round(value * 1000)
const fields = [...garageDoorDimensions, { key: 'jambWidth', label: 'Surround width', min: .035, max: .15 }] as const

function GarageDoorPreview({ design }: { design: DoorDesign }) {
  const aspect = useThree(state => state.size.width / Math.max(1, state.size.height))
  const scale = Math.min(.86 / design.height, .84 * aspect / design.width)
  return <group scale={scale}><group position={[0, -design.height / 2, 0]}>
    <DoorMesh design={design} wallThickness={.3} />
  </group></group>
}

export function GarageDoorBuilder({ definition, onClose, onSave }: {
  definition: ModelDefinition | null
  onClose: () => void
  onSave: (definition: ModelDefinition, place: boolean) => Promise<void>
}) {
  const [design, setDesign] = useState(() => definition?.doorDesign?.garage ? definition.doorDesign : createGarageDoorDesign())
  const [name, setName] = useState(definition?.name ?? 'Sectional garage door')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const validation = validateDoorDesign(design)
  const garage = design.garage!
  const update = (changes: Partial<DoorDesign>) => { setError(''); setDesign(current => ({ ...current, ...changes })) }
  const updateGarage = (changes: Partial<GarageDoorOptions>) => update({ garage: { ...garage, ...changes } })

  async function save(place: boolean) {
    if (busy || validation || !name.trim()) return
    setBusy(true)
    setError('')
    try { await onSave(doorDefinition(definition?.id ?? `custom-garage-door-${crypto.randomUUID()}`, name, design), place) }
    catch (reason) {
      setBusy(false)
      setError(reason instanceof Error ? reason.message : 'Could not save the garage door.')
    }
  }

  return <BuilderDialog title={definition ? 'Edit garage door' : 'Build a garage door'} onClose={onClose} expanded busy={busy}>
    <div className="object-builder-body">
      <fieldset className="object-builder-settings" disabled={busy}>
        <label>Garage door name <input value={name} maxLength={80} onChange={event => setName(event.target.value)} /></label>
        <div className="door-width-options" role="group" aria-label="Garage door sizes">
          <button type="button" onClick={() => update({ width: 2.4, height: 2.1 })}>Single · 2400 × 2100 mm</button>
          <button type="button" onClick={() => update({ width: 4.8, height: 2.1 })}>Double · 4800 × 2100 mm</button>
        </div>
        <div className="object-builder-fields">
          {fields.map(({ key, label, min, max }) => <label key={key}>{label} (mm)
            <input type="number" min={mm(min)} max={mm(max)} step="1" value={mm(design[key])}
              onChange={event => update({ [key]: Number(event.target.value) / 1000 })} />
          </label>)}
          <label>Sections <input type="number" min="3" max="8" value={garage.sections}
            onChange={event => updateGarage({ sections: Number(event.target.value) })} /></label>
          <label>Panel style <select value={garage.style} onChange={event => updateGarage({ style: event.target.value as GarageDoorOptions['style'] })}>
            <option value="smooth">Smooth sectional</option><option value="ribbed">Ribbed sectional</option>
          </select></label>
          <label>Finish colour <input type="color" value={garage.finish} onChange={event => updateGarage({ finish: event.target.value })} /></label>
        </div>
      </fieldset>
      <div className="object-builder-preview door-builder-preview">
        <div className="object-builder-viewport" aria-label="Garage door 3D preview">
          <Canvas shadows camera={{ position: [.32, .17, 1.43], fov: 42 }} frameloop="demand">
            <color attach="background" args={['#edf2f5']} />
            <ObjectPreviewLighting />
            {!validation && <GarageDoorPreview design={design} />}
            <OrbitControls makeDefault enablePan={false} />
          </Canvas>
        </div>
        <p>Wall cutout {mm(design.width)} × {mm(design.height)} mm</p>
      </div>
    </div>
    <footer className="object-builder-footer">
      <div role="status">{error || validation || (busy ? 'Saving garage door…' : '')}</div>
      <button type="button" disabled={busy || !!validation || !name.trim()} onClick={() => void save(false)}>
        {definition ? 'Save changes' : 'Save to My objects'}
      </button>
      <button type="button" className="object-builder-primary" disabled={busy || !!validation || !name.trim()}
        onClick={() => void save(true)}>Save &amp; place</button>
    </footer>
  </BuilderDialog>
}
