import { useState } from 'react'
import { createKitchenUnitDesign, getKitchenUnitSize, kitchenDoorStyles, kitchenHandleFinishes, kitchenHandleStyles,
  kitchenUnitDefinition } from '../kitchenUnitDesign'
import { createKitchenUnitFromTemplate, getKitchenAppearance, kitchenAppearancesMatch, kitchenTemplateGroups,
  kitchenUnitTemplates, readKitchenStyles, type KitchenAppearance, type KitchenStyle, type KitchenTemplateGroup,
  type KitchenUnitTemplate } from '../kitchenUnitTemplates'
import type { ModelDefinition } from '../models/modelLibrary'
import type { SurfaceMaterialProduct } from '../types'
import { KitchenUnitPreviewCanvas } from './KitchenUnitBuilder'
import { MaterialChoice } from './MaterialChoice'
import { BuilderDialog } from './ObjectBuilder'
import './KitchenDesigner.css'

const finishFields = [
  { colour: 'frontColor', material: 'frontMaterialId', label: 'Front panel' },
  { colour: 'cabinetColor', label: 'Cabinet' },
  { colour: 'plinthColor', material: 'plinthMaterialId', label: 'Plinth' },
  { colour: 'worktopColor', material: 'worktopMaterialId', label: 'Worktop' },
] as const

function newStyle(): KitchenStyle {
  return { id: crypto.randomUUID(), name: 'My kitchen', appearance: getKitchenAppearance(createKitchenUnitDesign()) }
}

export function KitchenDesigner({ materials, projectStyles, sourceUnits, drawingZones, zoneCount, canDrawZones,
  onDrawZones, onClose, onSaveStyle, onAddUnit }: {
  materials: SurfaceMaterialProduct[]
  projectStyles: KitchenStyle[]
  sourceUnits: ModelDefinition[]
  drawingZones: boolean
  zoneCount: number
  canDrawZones: boolean
  onDrawZones: () => void
  onClose: () => void
  onSaveStyle: (style: KitchenStyle) => { saved: KitchenStyle; updatedCount: number }
  onAddUnit: (definition: ModelDefinition) => void
}) {
  const [styles, setStyles] = useState(() => readKitchenStyles())
  const choices = [...styles, ...projectStyles.filter(style => !styles.some(item => item.id === style.id))]
  const [draft, setDraft] = useState(() => choices[0] ?? newStyle())
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [template, setTemplate] = useState(kitchenUnitTemplates[0])
  const [width, setWidth] = useState(template.defaultWidth)
  const { appearance } = draft
  const design = createKitchenUnitFromTemplate(template, width, { ...draft, name: draft.name.trim() || 'My kitchen' })
  const size = getKitchenUnitSize(design)
  const saved = styles.find(style => style.id === draft.id)
  const chosen = choices.find(style => style.id === draft.id)
  const dirty = !saved || draft.name.trim() !== saved.name || !kitchenAppearancesMatch(appearance, saved.appearance)
  const validName = !!draft.name.trim() && draft.name.trim().length <= 60

  function changeAppearance(changes: Partial<KitchenAppearance>) {
    setDraft(style => ({ ...style, appearance: { ...style.appearance, ...changes } }))
    setStatus('')
    setError('')
  }

  function chooseStyle(style: KitchenStyle) {
    setDraft(style)
    setStatus('')
    setError('')
  }

  function chooseTemplate(next: KitchenUnitTemplate) {
    setTemplate(next)
    setWidth(current => next.widths.includes(current) ? current : next.defaultWidth)
  }

  function commitStyle() {
    const result = onSaveStyle(draft)
    setStyles(current => [result.saved, ...current.filter(style => style.id !== result.saved.id)])
    setDraft(result.saved)
    return result
  }

  function saveStyle() {
    try {
      const { saved, updatedCount } = commitStyle()
      setError('')
      setStatus(updatedCount > 0
        ? `Saved ${saved.name} and updated ${updatedCount} matching ${updatedCount === 1 ? 'unit' : 'units'} in this house.`
        : `Saved ${saved.name}.`)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save the kitchen style.') }
  }

  function addUnit() {
    try {
      const style = dirty ? commitStyle().saved : draft
      const unit = createKitchenUnitFromTemplate(template, width, style)
      onAddUnit(kitchenUnitDefinition(`custom-kitchen-unit-${crypto.randomUUID()}`,
        `${style.name} · ${width} mm ${template.label}`, unit))
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not add the kitchen unit.') }
  }

  if (drawingZones) return null
  return <BuilderDialog title="Kitchen designer" expanded onClose={onClose}>
    <div className="object-builder-body kitchen-designer-body">
      <div className="object-builder-settings">
        <div className="kitchen-style-heading">
          <h3>Kitchen style</h3>
          <button type="button" onClick={() => chooseStyle(newStyle())}>New style</button>
        </div>
        {choices.length > 0 && <label>Saved style
          <select value={chosen?.id ?? ''} onChange={event => {
            const style = choices.find(item => item.id === event.target.value)
            if (style) chooseStyle(style)
          }}>
            {!chosen && <option value="" disabled>New style</option>}
            {choices.map(style => <option value={style.id} key={style.id}>{style.name}</option>)}
          </select>
        </label>}
        <label>Style name<input maxLength={60} value={draft.name} onChange={event => {
          setDraft(style => ({ ...style, name: event.target.value }))
          setStatus('')
          setError('')
        }} /></label>
        {sourceUnits.length > 0 && <label>Copy from a unit
          <select value="" onChange={event => {
            const source = sourceUnits.find(unit => unit.id === event.target.value)?.kitchenUnitDesign
            if (source) changeAppearance(getKitchenAppearance(source))
          }}>
            <option value="" disabled>Choose an existing unit</option>
            {sourceUnits.map(unit => <option value={unit.id} key={unit.id}>{unit.name}</option>)}
          </select>
        </label>}
        <div className="object-builder-fields">
          <label>Panel style<select value={appearance.doorStyle} onChange={event => changeAppearance({ doorStyle: event.target.value as KitchenAppearance['doorStyle'] })}>
            {Object.entries(kitchenDoorStyles).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
          </select></label>
          <label>Handles<select value={appearance.handleStyle} onChange={event => changeAppearance({ handleStyle: event.target.value as KitchenAppearance['handleStyle'] })}>
            {Object.entries(kitchenHandleStyles).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
          </select></label>
          <label>Handle finish<select value={appearance.handleFinish ?? 'bronze'} disabled={appearance.handleStyle === 'none'}
            onChange={event => changeAppearance({ handleFinish: event.target.value as KitchenAppearance['handleFinish'] })}>
            {Object.entries(kitchenHandleFinishes).map(([id, finish]) => <option value={id} key={id}>{finish.label}</option>)}
          </select></label>
        </div>
        <div className="object-builder-fields">
          {finishFields.map(field => <label key={field.colour}>{field.label} colour
            <input type="color" value={appearance[field.colour]} disabled={'material' in field && !!appearance[field.material]}
              onChange={event => changeAppearance({ [field.colour]: event.target.value })} />
          </label>)}
        </div>
        {finishFields.map(field => 'material' in field && <div className="object-builder-material" key={field.material}>
          <span>{field.label} material</span>
          <MaterialChoice label={field.label} value={appearance[field.material] ?? ''} materials={materials}
            original={{ color: appearance[field.colour], label: `${field.label} colour` }}
            onChange={id => changeAppearance({ [field.material]: id || undefined })} />
        </div>)}
      </div>
      <div className="kitchen-designer-catalogue">
        <div className="kitchen-designer-options kitchen-zone-tools">
          <div className="kitchen-style-heading">
            <h3>Cabinet zones</h3>
            <button type="button" disabled={!canDrawZones} onClick={onDrawZones}>
              {zoneCount ? 'Edit cabinet zones' : 'Draw cabinet zones'}
            </button>
          </div>
          <p>{zoneCount ? `${zoneCount} ${zoneCount === 1 ? 'box' : 'boxes'} on this floor.`
            : canDrawZones ? 'Mark where the AI Design Assistant can put cabinets.' : 'Draw walls on this floor to mark out a kitchen.'}</p>
        </div>
        <div className="kitchen-designer-options">
          <h3>Cabinets</h3>
          <div className="kitchen-template-groups" role="group" aria-label="Cabinet families">
            {Object.entries(kitchenTemplateGroups).map(([group, label]) => <button type="button" key={group}
              aria-pressed={template.group === group}
              onClick={() => chooseTemplate(kitchenUnitTemplates.find(item => item.group === group as KitchenTemplateGroup)!)}>{label}</button>)}
          </div>
          <div className="object-builder-fields">
            <label>Unit<select value={template.id} onChange={event => {
              const next = kitchenUnitTemplates.find(item => item.id === event.target.value)
              if (next) chooseTemplate(next)
            }}>
              {kitchenUnitTemplates.filter(item => item.group === template.group)
                .map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
            </select></label>
            <label>Width<select value={width} onChange={event => setWidth(Number(event.target.value))}>
              {template.widths.map(value => <option value={value} key={value}>{value} mm</option>)}
            </select></label>
          </div>
        </div>
        <div className="object-builder-preview kitchen-designer-preview">
          <KitchenUnitPreviewCanvas design={design} materials={materials} />
          <p>{[size.width, size.depth, size.height].map(value => Math.round(value * 1000)).join(' × ')} mm (W × D × H)</p>
        </div>
      </div>
    </div>
    <footer className="object-builder-footer kitchen-designer-footer">
      <div role="status" data-error={error ? true : undefined}>{error || status}</div>
      <button type="button" disabled={!validName || !dirty} onClick={saveStyle}>Save style</button>
      <button type="button" className="primary" disabled={!validName}
        onClick={addUnit}>{template.unitType === 'wall' ? 'Place on wall' : 'Add to scene'}</button>
    </footer>
  </BuilderDialog>
}
