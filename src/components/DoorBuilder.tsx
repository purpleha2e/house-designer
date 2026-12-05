import { ObjectPreviewLighting } from './ObjectPreviewLighting'
import { useContext, useRef, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { createDoorDesign, DEFAULT_DOOR_GROOVE_COLOR, DOOR_CASING_WIDTH, doorDefinition, doorDimensionFields, doorFrameProfiles, doorRenderMaterialRegions,
  doorPanelDetails, doorPresetPanels, doorStyles, doorTextureScale, getDoorHandleHeight, getDoorHandleHeightBounds, getDoorMaterialIds, getDoorOpeningSize,
  doorTypes, doorTypePreset, doorPanelShapes, exteriorPanelLayouts, exteriorDoorPanels, fitDoorPanelsToStableSplit, getDoorWidthRange, getDoorPanelTextureValue, spaceDoorPanels, validateDoorDesign,
  DOOR_GLAZING_MAX_PANES_PER_AXIS, doorHandleStyles, isDoorGlassPanel, isDoorKnob, isPatioDoorDesign, type DoorHandleStyle,
  type DoorType, type DoorFitting, type DoorDesign, type DoorFrameProfile, type DoorPanel, type DoorPanelDetail } from '../doorDesign'
import { kitchenHandleFinishes } from '../kitchenUnitDesign'
import type { ModelDefinition } from '../models/modelLibrary'
import type { MaterialTextureTransform, SurfaceMaterialProduct } from '../types'
import { normalizeTextureRotation } from '../modelMaterialOverrides'
import { BuilderDialog, BuilderSaveActions, CatalogueBuilderContext } from './ObjectBuilder'
import { localMaterialPrefix } from '../materials/localMaterials'
import { MaterialChoice } from './MaterialChoice'
import { DoorMesh } from './DoorMesh'
import { ParametricModelMaterials } from './ThreeDView'
import { StudioPreviewEnvironment } from './StudioPreviewEnvironment'

const widths = [610, 686, 762, 838]
const mm = (value: number) => Math.round(value * 1000)
const panelFields = [{ key: 'left', label: 'From left', axis: 'width' }, { key: 'bottom', label: 'From bottom', axis: 'height' },
  { key: 'width', label: 'Panel width', axis: 'width' }, { key: 'height', label: 'Panel height', axis: 'height' }] as const
const textureSections = [{ key: 'leafTexture', label: 'Main leaf' }, { key: 'panelTexture', label: 'All panels' }] as const
const singlePaneGrid = { columns: 1, rows: 1 }
const paneCounts = Array.from({ length: DOOR_GLAZING_MAX_PANES_PER_AXIS }, (_, index) => index + 1)

function DoorPreview({ design, wall, open, materials }: { design: DoorDesign; wall: number; open: boolean; materials: SurfaceMaterialProduct[] }) {
  const { width, height } = getDoorOpeningSize(design)
  const casing = isPatioDoorDesign(design) ? 0 : DOOR_CASING_WIDTH
  const aspect = useThree(state => state.size.width / Math.max(1, state.size.height))
  const scale = Math.min(.86 / (height + casing), .84 * aspect / (width + casing * 2))
  return <group scale={scale}><group position={[0, -(height + casing) / 2, 0]}>
    <DoorMesh design={design} wallThickness={wall} castsShadow angles={open ? design.type === 'bifold' || design.type === 'sliding' ? [90,0] : design.stableSplit !== undefined ? [0,75] : [52,28] : [0, 0]}>
      {root => <ParametricModelMaterials root={root} regions={doorRenderMaterialRegions}
        materials={getDoorMaterialIds(design)} products={materials} />}
    </DoorMesh>
  </group></group>
}

function FittingFields({ label, fitting, width, materials, original, onChange }: {
  label: string; fitting: DoorFitting; width: number; materials: SurfaceMaterialProduct[]
  original: { label: string; color: string }; onChange: (value: DoorFitting) => void
}) {
  return <>
    <div className="object-builder-fields">
      <label>Centre from left (mm)<input type="number" value={mm(fitting.center * width)}
        onChange={e => onChange({ ...fitting, center: Number(e.target.value) / 1000 / width })} /></label>
      <label>Centre above floor (mm)<input type="number" value={mm(fitting.height)}
        onChange={e => onChange({ ...fitting, height: Number(e.target.value) / 1000 })} /></label>
    </div>
    <span>{label} material</span>
    <MaterialChoice label={label} value={fitting.materialId ?? ''} materials={materials} original={original}
      onChange={id => onChange({ ...fitting, materialId: id || undefined })} />
  </>
}

export function DoorBuilder({ definition, materials, onClose, onSave }: {
  definition: ModelDefinition | null; materials: SurfaceMaterialProduct[]; onClose: () => void
  onSave: (definition: ModelDefinition, place: boolean) => Promise<void>
}) {
  const [design, setDesign] = useState<DoorDesign>(() => {
    const saved = definition?.doorDesign
    if (!saved) return createDoorDesign()
    if (saved.type) return saved
    if (definition?.wallMount === 'patio-door') return { ...saved, type: saved.leafCount === 2 ? 'french' : 'patio' }
    return definition?.wallMount === 'exterior-door' ? { ...saved, type: 'front' } : saved
  })
  const type = design.type ?? 'interior'
  const drafts = useRef<Partial<Record<DoorType, DoorDesign>>>({})
  const beforeStable = useRef<{ panels: DoorPanel[]; fittedPanels: DoorPanel[]; leafCount: DoorDesign['leafCount'] } | null>(null)
  const widthRange = getDoorWidthRange(design)
  const [name, setName] = useState(definition?.name ?? 'Light oak door')
  const [wall, setWall] = useState(.1)
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const validation = validateDoorDesign(design)
  const [lastValidDesign, setLastValidDesign] = useState<DoorDesign | null>(null)
  if (!validation && lastValidDesign !== design) setLastValidDesign(design)
  const previewDesign = validation ? lastValidDesign : design
  const opening = previewDesign ? getDoorOpeningSize(previewDesign) : null
  const panel = design.panels[selected]
  const frameFinish = getDoorMaterialIds(design).hd_frame
  const hardwareMaterials = materials.filter(material => !material.videoClip)
  const hardwareFinish = kitchenHandleFinishes[design.handleFinish]
  const inCatalogue = useContext(CatalogueBuilderContext)
  const copiesPersonalPaint = inCatalogue && Object.values(getDoorMaterialIds(design)).some(id => id.startsWith(localMaterialPrefix))
  const handleHeightBounds = getDoorHandleHeightBounds(design)

  function update(changes: Partial<DoorDesign>) {
    setDesign(current => ({ ...current, ...changes }))
    setError('')
  }

  function toggleStable(checked: boolean) {
    if (checked) {
      const split = Math.round(design.height * 500) / 1000
      const panels = fitDoorPanelsToStableSplit(design.panels, design.height, split)
      beforeStable.current = { panels: design.panels, fittedPanels: panels, leafCount: design.leafCount }
      update({ stableSplit: split, leafCount: 1, panels })
      return
    }
    const previous = beforeStable.current
    beforeStable.current = null
    update({
      stableSplit: undefined,
      leafCount: previous?.leafCount ?? design.leafCount,
      panels: previous?.fittedPanels === design.panels ? previous.panels : design.panels,
    })
  }

  function addPanel() {
    if (type !== 'interior') {
      const newPanel = { left: .1, bottom: .1, width: .20, height: .12 }
      // Look for a spare space first, preserving custom positions.
      for (let row = 0; row < 17; row++) for (let col = 0; col < 15; col++) {
        const part = { ...newPanel, left: .03 + col * .05, bottom: .03 + row * .05 }
        const panels = [...design.panels, part]
        if (!validateDoorDesign({ ...design, panels })) {
          update({ panels }); setSelected(panels.length - 1); return
        }
      }
      setError('Make room for a new panel by resizing or moving an existing one.')
      return
    }
    const panels = [...design.panels, doorPresetPanels(design.style)[0]]
    update({ panels: spaceDoorPanels(design, panels) })
    setSelected(panels.length - 1)
  }

  function updatePanel(changes: Partial<DoorPanel>) {
    update({ panels: design.panels.map((part, index) => index === selected ? { ...part, ...changes } : part) })
  }

  async function save(place: boolean) {
    if (validation || !name.trim()) return
    setBusy(true)
    setError('')
    const mount = definition?.wallMount === 'window' ? undefined : definition?.wallMount
    try { await onSave(doorDefinition(definition?.id ?? `custom-door-${crypto.randomUUID()}`, name, design, mount), place) }
    catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save the door.')
      setBusy(false)
    }
  }

  return <BuilderDialog title={definition ? 'Edit door' : 'Build a door'} onClose={onClose} expanded busy={busy}>
    <div className="object-builder-body">
      <fieldset className="object-builder-settings" disabled={busy}>
        <label>Door name<input value={name} maxLength={80} onChange={event => setName(event.target.value)} /></label>
        <label>Door type<select value={type} onChange={event => {
          const next = event.target.value as DoorType
          drafts.current[type] = design
          setDesign(drafts.current[next] ?? { ...doorTypePreset(next), oakMaterialId: design.oakMaterialId,
            frameMaterialId: design.frameMaterialId, handleFinish: design.handleFinish, handleMaterialId: design.handleMaterialId })
          if (name === 'Light oak door' || Object.values(doorTypes).some(label => name === label + ' door')) setName(doorTypes[next] + ' door')
          setSelected(0); setOpen(false); setError('')
        }}>{Object.entries(doorTypes).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <div className="object-builder-fields">
          <label>Style<select value={design.style} onChange={event => {
            const style = event.target.value as DoorDesign['style']
            update(type === 'interior' ? { style, panels: doorPresetPanels(style) } : { style }); setSelected(0)
          }}>{Object.entries(doorStyles).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          {design.style === 'raised' && <label>Panel detail<select value={design.panelDetail ?? 'simple'}
            onChange={event => update({ panelDetail: event.target.value as DoorPanelDetail })}>
            {Object.entries(doorPanelDetails).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>}
          {type === 'bifold' ? <label>Folding panels<select value={design.foldPanels ?? 4}
            onChange={e => update({ foldPanels: Number(e.target.value) })}>{[2,3,4,5,6].map(n => <option key={n}>{n}</option>)}</select></label> :
          type !== 'french' && type !== 'sliding' && design.stableSplit === undefined && <label>Leaves<select value={design.leafCount} onChange={event => update({ leafCount: event.target.value === '2' ? 2 : 1 })}>
            <option value={1}>Single</option><option value={2}>Double</option>
          </select></label>}
          {type !== 'sliding' && <label>Swing direction<select value={design.swing} onChange={event => update({ swing: event.target.value as DoorDesign['swing'] })}>
            <option value="front">Toward front</option><option value="back">Toward back</option>
          </select></label>}
          {(design.leafCount === 1 || type === 'sliding') && <label>{type === 'bifold' || type === 'sliding' ? 'Stacking side' : 'Hinge side (front view)'}<select value={design.handing} onChange={event => update({ handing: event.target.value as DoorDesign['handing'] })}>
            <option value="left">Left</option><option value="right">Right</option>
          </select></label>}
        </div>
        <label>Leaf width <output>{mm(design.width)} mm</output>
          <input type="range" aria-label="Leaf width" min={mm(widthRange.min)} max={mm(widthRange.max)} step={1} value={mm(design.width)}
            onChange={event => update({ width: Number(event.target.value) / 1000 })} />
        </label>
        <div className="door-width-options" role="group" aria-label="Standard leaf widths">
          {(type === 'interior' ? widths : [700,800,900,1000]).map(width => <button type="button" key={width} aria-pressed={mm(design.width) === width}
            onClick={() => update({ width: width / 1000 })}>{width} mm</button>)}
        </div>
        {type === 'back' && <div className="object-builder-material">
          <label className="door-toggle"><input type="checkbox" checked={design.stableSplit !== undefined}
            onChange={e => toggleStable(e.target.checked)} /> Stable door</label>
          {design.stableSplit !== undefined && <label>Split above leaf bottom (mm)<input type="number" value={mm(design.stableSplit)}
            onChange={e => update({ stableSplit: Number(e.target.value)/1000 })} /></label>}
        </div>}
        {(type === 'front' || type === 'back') && <div className="object-builder-material">
          <label className="door-toggle"><input type="checkbox" checked={!!design.letterbox}
            onChange={e => update({ letterbox: e.target.checked ? { center:.5, height:.95 } : undefined })} /> Letterbox</label>
          {design.letterbox && <FittingFields label="Letterbox" fitting={design.letterbox} width={design.width}
            materials={hardwareMaterials} original={hardwareFinish} onChange={letterbox => update({ letterbox })} />}
          <label>Door knocker<select value={design.knocker?.style ?? 'none'} onChange={e => update({
            knocker: e.target.value === 'none' ? undefined : { center:.5, height:type === 'front' ? 1.28 : 1, ...design.knocker, style:e.target.value as 'ring' | 'urn' } })}>
            <option value="none">None</option><option value="ring">Ring</option><option value="urn">Urn</option></select></label>
          {design.knocker && <FittingFields label="Knocker" fitting={design.knocker} width={design.width} materials={hardwareMaterials} original={hardwareFinish}
            onChange={position => update({ knocker:{ ...design.knocker!, ...position } })} />}
        </div>}
        <div className="object-builder-fields">
          {doorDimensionFields.filter(field => field.key !== 'width').map(({ key, label, min, max }) => <label key={key}>
            {key === 'frameProjection' && isPatioDoorDesign(design) ? 'Frame detail depth per side' : label} (mm)
            <input type="number" min={mm(min)} max={mm(max)} value={mm(design[key])} step={1}
              onChange={event => update({ [key]: Number(event.target.value) / 1000 })} />
          </label>)}
          <label>Preview wall thickness<select value={wall} onChange={event => setWall(Number(event.target.value))}>
            <option value={.1}>100 mm</option><option value={.15}>150 mm</option><option value={.3}>300 mm</option>
          </select></label>
          <label>Frame profile<select value={design.frameProfile ?? 'plain'} onChange={event => update({ frameProfile: event.target.value as DoorFrameProfile })}>
            {Object.entries(doorFrameProfiles).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          {type !== 'sliding' && <label>{design.stableSplit === undefined ? 'Handle style' : 'Lower handle style'}
            <select value={design.handleStyle ?? 'lever'} onChange={event => {
              const handleStyle = event.target.value as DoorHandleStyle
              const { min, max } = getDoorHandleHeightBounds({ ...design, handleStyle })
              const height = getDoorHandleHeight(design)
              update({ handleStyle, ...(height < min || height > max ? { handleHeight: Math.min(max, Math.max(min, height)) } : {}) })
            }}>
              {Object.entries(doorHandleStyles).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>}
          {design.stableSplit !== undefined && <label>Upper handle style
            <select value={design.upperHandleStyle ?? ''} onChange={event =>
              update({ upperHandleStyle: event.target.value ? event.target.value as DoorHandleStyle : undefined })}>
              <option value="">Match lower handle</option>
              {Object.entries(doorHandleStyles).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>}
          <label>Handle finish<select value={design.handleFinish} onChange={event => update({ handleFinish: event.target.value as DoorDesign['handleFinish'] })}>
            {Object.entries(kitchenHandleFinishes).map(([id, finish]) => <option key={id} value={id}>{finish.label}</option>)}
          </select></label>
          <label>Handle height from floor (mm)<input type="number" min={mm(handleHeightBounds.min)} max={mm(handleHeightBounds.max)}
            step={1} value={mm(getDoorHandleHeight(design))} onChange={event => update({ handleHeight: Number(event.target.value) / 1000 })} /></label>
          {type !== 'sliding' && (isDoorKnob(design.handleStyle) ||
            (design.stableSplit !== undefined && isDoorKnob(design.upperHandleStyle))) && <label>Knob position
            <select value={design.handlePosition ?? 'latch'} onChange={event =>
              update({ handlePosition: event.target.value === 'centre' ? 'centre' : 'latch' })}>
              <option value="latch">Latch side</option><option value="centre">Centre of leaf</option>
            </select>
          </label>}
        </div>
        <div className="object-builder-material"><span>Handle and backplate material</span>
          <MaterialChoice label="Handle" value={design.handleMaterialId ?? ''} materials={hardwareMaterials}
            original={hardwareFinish} onChange={id => update({ handleMaterialId: id || undefined })} />
        </div>
        <div className="object-builder-material"><span>Door finish</span>
          <MaterialChoice label="Oak" value={design.oakMaterialId ?? ''} materials={materials}
            original={{ label: 'Natural oak grain', color: '#c99e68' }} onChange={id => update({ oakMaterialId: id || undefined })} />
        </div>
        {design.style !== 'raised' && <label>Plank groove colour
          <input type="color" value={design.grooveColor ?? DEFAULT_DOOR_GROOVE_COLOR} onChange={event => update({ grooveColor: event.target.value })} />
        </label>}
        <div className="object-builder-material"><span>Frame finish</span>
          <MaterialChoice label="Frame" value={design.frameMaterialId ?? ''} materials={materials}
            original={{ label: design.frameMaterialId === null ? 'Natural oak grain' : 'Match leaf finish', color: '#c99e68',
              materialId: design.frameMaterialId === null ? undefined : design.oakMaterialId }}
            onChange={id => update({ frameMaterialId: id || undefined })} />
          {frameFinish &&
            <button type="button" onClick={() => update({ frameMaterialId: null })}>Use natural oak for frame</button>}
        </div>
        {textureSections.map(({ key, label }) => {
          const scale = key === 'leafTexture' ? design.leafTexture?.textureScale ?? 1 : getDoorPanelTextureValue(design, 'textureScale')
          const rotation = key === 'leafTexture' ? design.leafTexture?.textureRotation ?? 0 : getDoorPanelTextureValue(design, 'textureRotation')
          const updateTexture = (changes: MaterialTextureTransform) => update({ [key]: { ...design[key], ...changes } })
          return <div key={key} className="object-builder-material" role="group" aria-label={`${label} texture`}>
            <span>{label} texture</span>
            <div className="object-builder-fields">
              <label>Scale (×)<input aria-label={`${label} texture scale`} type="number" min={doorTextureScale.min} max={doorTextureScale.max}
                step={.1} value={scale ?? ''} placeholder={scale === undefined ? 'Mixed' : undefined} onChange={event => {
                  if (Number.isFinite(event.target.valueAsNumber)) updateTexture({ textureScale: event.target.valueAsNumber })
                }} /></label>
              <label>Orientation (°)<input aria-label={`${label} texture orientation`} type="number" step={1}
                value={rotation ?? ''} placeholder={rotation === undefined ? 'Mixed' : undefined} onChange={event => {
                  if (Number.isFinite(event.target.valueAsNumber)) updateTexture({ textureRotation: event.target.valueAsNumber })
                }} onBlur={() => {
                  const value = design[key]?.textureRotation
                  if (value !== undefined && normalizeTextureRotation(value) !== value) updateTexture({ textureRotation: normalizeTextureRotation(value) })
                }} /></label>
            </div>
          </div>
        })}
        <div className="door-panel-editor">
          {type !== 'interior' && <label>Panel layout preset<select value="" onChange={e => {
            const panels = exteriorDoorPanels(e.target.value as keyof typeof exteriorPanelLayouts)
            update({ panels: design.stableSplit === undefined ? panels : fitDoorPanelsToStableSplit(panels, design.height, design.stableSplit) })
            setSelected(0)
          }}>
            <option value="" disabled>Choose a layout</option>
            {Object.entries(exteriorPanelLayouts).map(([id,label]) =>
              <option key={id} value={id}>{id === 'full' && design.stableSplit !== undefined ? 'Large glazed panel' : label}</option>)}
          </select></label>}
          <div className="door-panel-toolbar"><strong>Panels per leaf</strong>
            <button type="button" disabled={design.panels.length >= 16} onClick={addPanel}>Add panel</button>
          </div>
          <div className="door-panel-controls">
            <div className="door-panel-diagram" aria-label="Leaf panel layout">
              {design.panels.map((part, index) => {
                const glazed = isDoorGlassPanel(part)
                const { columns, rows } = glazed ? part.glazingGrid ?? singlePaneGrid : singlePaneGrid
                return <button type="button" key={index} aria-label={`Panel ${index + 1}`}
                  aria-pressed={index === selected} onClick={() => setSelected(index)} style={{
                    ...(glazed && { background: '#b9dbe6', borderRadius: part.shape === 'oval' ? '50%' : part.shape === 'arch' ? '50% 50% 0 0' : 0 }),
                    left: `${part.left * 100}%`, bottom: `${part.bottom * 100}%`, width: `${part.width * 100}%`, height: `${part.height * 100}%` }}>
                  {Array.from({ length: columns - 1 }, (_, bar) => <span aria-hidden="true" key={`column-${bar}`}
                    className="door-panel-divider-vertical" style={{ left: `${100 * (bar + 1) / columns}%` }} />)}
                  {Array.from({ length: rows - 1 }, (_, bar) => <span aria-hidden="true" key={`row-${bar}`}
                    className="door-panel-divider-horizontal" style={{ top: `${100 * (bar + 1) / rows}%` }} />)}
                </button>
              })}
            </div>
            {panel && <div className="door-panel-fields">
              <label>Selected panel<select value={selected} onChange={event => setSelected(Number(event.target.value))}>
                {design.panels.map((_, index) => <option key={index} value={index}>Panel {index + 1}</option>)}
              </select></label>
              {type !== 'interior' && <label>Panel shape<select value={panel.shape ?? 'solid'}
                onChange={e => updatePanel({ shape: e.target.value as DoorPanel['shape'] })}>
                {Object.entries(doorPanelShapes).map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>}
              {isDoorGlassPanel(panel) && <div className="object-builder-fields">
                {(['columns', 'rows'] as const).map(axis => <label key={axis}>Glass {axis}
                  <select value={panel.glazingGrid?.[axis] ?? 1} onChange={e =>
                    updatePanel({ glazingGrid: { ...(panel.glazingGrid ?? singlePaneGrid), [axis]: Number(e.target.value) } })}>
                    {paneCounts.map(count => <option key={count}>{count}</option>)}
                  </select>
                </label>)}
              </div>}
              <div className="object-builder-fields">
                {panelFields.map(({ key, label, axis }) => <label key={key}>{label} (mm)
                  <input type="number" min={0} max={mm(design[axis])} value={mm(panel[key] * design[axis])}
                    onChange={event => {
                      const value = Number(event.target.value) / 1000 / design[axis]
                      updatePanel({ [key]: value })
                    }} />
                </label>)}
              </div>
              <button type="button" onClick={() => {
                const panels = design.panels.filter((_, index) => index !== selected)
                update({ panels: type === 'interior' ? spaceDoorPanels(design, panels) : panels }); setSelected(Math.max(0, Math.min(selected, panels.length - 1)))
              }}>Remove panel</button>
            </div>}
          </div>
        </div>
      </fieldset>
      <div className="object-builder-preview door-builder-preview">
        <div className="object-builder-viewport" aria-label="Door 3D preview">
          <Canvas shadows camera={{ position: [.32, .17, 1.43], fov: 42 }} frameloop="demand">
            <color attach="background" args={['#edf2f5']} />
            <ObjectPreviewLighting />
            <StudioPreviewEnvironment>{previewDesign && <DoorPreview design={previewDesign} wall={wall} open={open} materials={materials} />}</StudioPreviewEnvironment>
            <OrbitControls makeDefault enablePan={false} />
          </Canvas>
        </div>
        <div className="door-preview-controls">
          <button type="button" aria-pressed={open} onClick={() => setOpen(current => !current)}>{open ? 'Preview closed' : 'Preview open'}</button>
          {opening && <p>{validation ? 'Last valid preview' : `Wall cutout ${mm(opening.width)} × ${mm(opening.height)} mm`}</p>}
        </div>
      </div>
    </div>
    <footer className="object-builder-footer">
      <div role="status">{error || validation || (busy ? 'Saving door…' : copiesPersonalPaint ? 'Saving this catalogue door includes a public copy of its selected personal finishes.' : '')}</div>
      <BuilderSaveActions editing={!!definition} saveLabel={definition ? 'Save' : 'Save to My openings'}
        disabled={busy || !!validation || !name.trim()} onSave={save} />
    </footer>
  </BuilderDialog>
}
