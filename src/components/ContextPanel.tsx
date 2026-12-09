import { useEditorSettings, useMeasurementUnits } from '../editorSettings'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { LocalLightControl } from '../localLightControl'
import type {
  FloorLevel,
  PlacedModel,
  Room,
  SelectableSurface,
  SurfaceMaterialAssignment,
  SurfaceMaterialProduct,
  Wall,
} from '../types'
import { modelLibrary, modelsById, type ModelDefinition } from '../models/modelLibrary'
import { isLightSwitch } from '../models/lightSwitch'
import { prepareDormerInteriors } from '../dormerInterior'
import { createDormerStructuralAssembly } from '../dormerPlacement'
import { DORMER_INTERIOR_MATERIAL_REGION, getDormerWallAssignment } from '../dormerMaterials'
import type { DetectedRoom } from '../wallTopology'
import { getSurfaceMaterialLabel, surfaceMaterialsById } from '../materials/materialCatalog'
import { defaultFloorFinishId } from '../materials/defaultFloorFinishes'
import { MAX_WALL_HEIGHT_METERS } from '../wallGeometry'
import { roofSurfaceTargetsMatch } from '../roofMaterialAssignments'
import { updateModelTransformField } from '../modelTransformFields'
import { MaterialChoice } from './MaterialChoice'
import { StoneLedgeFields } from './StoneLedgeFields'
import { getModelMaterialTextureTransform } from '../modelMaterialOverrides'
import { canMountObjectOnWall, fitWallMountedObject, getWallMountedObjectPlacement, isWallMountedDecoration, resolveWallCabinetPlacement } from '../modelPlacement'
import { getStairFinish, stairParts } from '../stairDesign'
import { getStairSlabProfile } from '../stairSlabOpenings'
import { getKitchenHandleFinish, kitchenHandleFinishes } from '../kitchenUnitDesign'
import { doorControls, DOOR_MAX_ANGLE, normalizeDoorAngles } from '../doorDesign'

type ContextPanelProps = {
  lightControl?: LocalLightControl
  transformControls?: ReactNode
  activeFloor: FloorLevel
  floors: FloorLevel[]
  canVaultRoom: boolean
  selectedModel: {
    definition: ModelDefinition
    model: PlacedModel
  } | null
  selectedRoom: {
    detectedRoom: DetectedRoom
    metadata: Room
  } | null
  selectedSurface: SelectableSurface | null
  selectedWall: Wall | undefined
  surfaceAssignments: SurfaceMaterialAssignment[]
  surfaceMaterials: SurfaceMaterialProduct[]
  onClose?: () => void
  onDeleteModel: (modelId: string) => void
  onAddDormerWindow: (dormerId: string, modelId: string) => void
  onSelectDormerWindow: (modelId: string) => void
  onRenameRoom: (roomSignature: string, name: string) => void
  onUpdateRoomCeilingMode: (roomSignature: string, mode: 'horizontal' | 'open') => void
  onUpdateModel: (modelId: string, updates: Partial<PlacedModel>) => void
  onUpdateWall: (wallId: string, updates: Partial<Pick<Wall, 'allowRoofClipHeight' | 'height' | 'thickness'>>) => void
}

const MIN_WALL_HEIGHT = 0.05
const MIN_WALL_THICKNESS = 0.05
const MAX_WALL_THICKNESS = 1

function getWallLength(wall: Wall) {
  return Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y)
}



function surfaceSideMatches(
  assignment: SurfaceMaterialAssignment,
  side: -1 | 1,
) {
  return (
    (assignment.target.type === 'wall-face' ||
      assignment.target.type === 'wall-surface-fragment') &&
    (assignment.target.side === 'both' || assignment.target.side === side)
  )
}

function getSelectedSurfaceAssignment(
  selectedSurface: SelectableSurface,
  surfaceAssignments: SurfaceMaterialAssignment[],
) {
  if (selectedSurface.type === 'room-floor') {
    return surfaceAssignments.findLast(
      (assignment) =>
        assignment.target.type === 'room-floor' &&
        assignment.target.floorId === selectedSurface.floorId &&
        assignment.target.roomSignature === selectedSurface.roomSignature,
    )
  }

  if (selectedSurface.type === 'ceiling') {
    return surfaceAssignments.findLast(
      (assignment) =>
        assignment.target.type === 'ceiling' &&
        assignment.target.floorId === selectedSurface.floorId &&
        assignment.target.roomSignature === selectedSurface.roomSignature,
    )
  }

  if (selectedSurface.type === 'floor-slab-edge') {
    return surfaceAssignments.findLast(
      (assignment) =>
        assignment.target.type === 'floor-slab-edge' &&
        assignment.target.floorId === selectedSurface.floorId,
    )
  }

  if (selectedSurface.type === 'portal-floor') {
    return surfaceAssignments.findLast(
      (assignment) =>
        assignment.target.type === 'portal-floor' &&
        assignment.target.floorId === selectedSurface.floorId &&
        assignment.target.wallId === selectedSurface.wallId &&
        assignment.target.openingId === selectedSurface.openingId,
    )
  }

  if (selectedSurface.type === 'roof') {
    return surfaceAssignments.findLast(
      (assignment) =>
        assignment.target.type === 'roof' &&
        roofSurfaceTargetsMatch(assignment.target, selectedSurface),
    )
  }

  if (selectedSurface.type === 'wall-surface-fragment') {
    const fragmentAssignment = surfaceAssignments.findLast(
      (assignment) =>
        assignment.target.type === 'wall-surface-fragment' &&
        assignment.target.wallId === selectedSurface.wallId &&
        assignment.target.fragmentId === selectedSurface.fragmentId &&
        surfaceSideMatches(assignment, selectedSurface.side),
    )

    if (fragmentAssignment) {
      return fragmentAssignment
    }
  }

  return surfaceAssignments.findLast(
    (assignment) =>
      assignment.target.type === 'wall-face' &&
      assignment.target.wallId === selectedSurface.wallId &&
      surfaceSideMatches(assignment, selectedSurface.side),
  )
}

function getSurfaceTypeLabel(selectedSurface: SelectableSurface) {
  switch (selectedSurface.type) {
    case 'room-floor':
      return 'Room floor'
    case 'ceiling':
      return 'Ceiling'
    case 'floor-slab-edge':
      return 'Ceiling slab edge'
    case 'portal-floor':
      return 'Doorway floor'
    case 'roof':
      if (selectedSurface.part === 'gable-interior') return 'Inside gable wall'
      return selectedSurface.part === 'underside' ? 'Roof underside' :
        selectedSurface.part === 'gable' ? 'Roof gable' : 'Roof'
    case 'wall-surface-fragment':
      return 'Wall section'
    case 'wall-face':
      return 'Wall face'
  }
}

function getDefaultSurfaceMaterialLabel(
  selectedSurface: SelectableSurface,
  selectedWall: Wall | undefined,
) {
  if (
    selectedSurface.type === 'wall-face' ||
    selectedSurface.type === 'wall-surface-fragment'
  ) {
    return selectedWall?.kind === 'external'
      ? 'Default external wall'
      : 'Default internal wall'
  }

  return `Default ${getSurfaceTypeLabel(selectedSurface).toLowerCase()}`
}

function LightEnabledInput({ model, control, onUpdate }: {
  model: PlacedModel; control?: LocalLightControl; onUpdate: ContextPanelProps['onUpdateModel']
}) {
  const subscribe = useCallback((notify: () => void) => control?.subscribe(model.id, notify) ?? (() => {}), [control, model.id])
  const enabled = useSyncExternalStore(subscribe, () => control?.getEnabled(model.id) ?? model.lightEnabled !== false)
  return <input type="checkbox" aria-label="Light enabled" checked={enabled}
    onChange={event => onUpdate(model.id, { lightEnabled: event.currentTarget.checked })} />
}

function StairCoverDistance({ length, coverage, onChange }: {
  length: number; coverage: number; onChange: (coverage: number) => void
}) {
  const units = useMeasurementUnits()
  const [draft, setDraft] = useState<{ text: string; coverage: number } | null>(null)
  const formatted = units.inputValue(length * coverage / 100)
  return <input id="stair-cover-distance" type="number" min={0} step={0.001}
    max={units.length(length)} disabled={!length}
    value={draft?.coverage === coverage ? draft.text : formatted}
    title="Distance from the foot of the opening to the top edge of the cover"
    onChange={event => {
      const input = event.currentTarget
      const distance = units.metres(input.valueAsNumber)
      const next = Number.isFinite(distance) && length > 0
        ? Math.max(0, Math.min(1, distance / length)) * 100 : coverage
      setDraft({ text: input.value, coverage: next })
      if (next !== coverage) onChange(next)
    }}
    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
    onBlur={() => setDraft(null)} />
}

export function ContextPanel({
  lightControl,
  transformControls,
  activeFloor,
  floors,
  canVaultRoom,
  selectedModel,
  selectedRoom,
  selectedSurface,
  selectedWall,
  surfaceAssignments,
  surfaceMaterials,
  onClose,
  onDeleteModel,
  onAddDormerWindow,
  onSelectDormerWindow,
  onRenameRoom,
  onUpdateRoomCeilingMode,
  onUpdateModel,
  onUpdateWall,
}: ContextPanelProps) {
  const editorSettings = useEditorSettings()
  const units = useMeasurementUnits()
  const [wallThicknessDraft, setWallThicknessDraft] = useState<string | null>(
    null,
  )
  const [wallHeightDraft, setWallHeightDraft] = useState<string | null>(null)
  const [dormerWidthDraft, setDormerWidthDraft] = useState<string | null>(null)
  const [dormerHeightDraft, setDormerHeightDraft] = useState<string | null>(null)
  const [dormerWindowChoice, setDormerWindowChoice] = useState('')
  const selectedModelIsLight = Boolean(selectedModel?.definition.isLight)
  const selectedModelIsSpotlight = selectedModel?.definition.lightKind === 'spot'
  const selectedModelIsDoor = Boolean(
    selectedModel &&
      (selectedModel.definition.wallMount === 'exterior-door' ||
        selectedModel.definition.wallMount === 'interior-door' ||
        selectedModel.definition.wallMount === 'patio-door' ||
        selectedModel.definition.objectType === 'exterior-door' ||
        selectedModel.definition.objectType === 'interior-door' ||
        selectedModel.definition.objectType === 'patio-door'),
  )
  const selectedModelIsStairs =
    selectedModel?.definition.objectType === 'stairs'
  const stairCoverLength = useMemo(() => {
    if (!selectedModel || !selectedModelIsStairs) return 0
    const floor = floors.find(level => level.models.some(model => model.id === selectedModel.model.id)) ?? activeFloor
    const upper = floors.filter(level => level.elevation > floor.elevation).sort((a, b) => a.elevation - b.elevation)[0]
    return getStairSlabProfile(floor, upper ?? null, [{ ...floor, models: [selectedModel.model] }], modelsById, 0, true).length
  }, [floors, activeFloor, selectedModel, selectedModelIsStairs])
  const stairCoverage = selectedModel?.model.stairFloorCoverage ?? 0
  const selectedModelIsDormer = selectedModel?.definition.roofMount === 'dormer'
  const selectedModelIsDormerWindow = Boolean(selectedModel?.model.dormerAttachment)
  const selectedModelIsWindow = selectedModel?.definition.wallMount === 'window' && !selectedModel.model.bayWindow
  const attachedDormerWindow = selectedModelIsDormer && selectedModel
    ? floors.flatMap(floor => floor.models).find(model => model.dormerAttachment?.dormerId === selectedModel.model.id) : undefined
  const dormerAssembly = selectedModelIsDormer && selectedModel ? createDormerStructuralAssembly({
    windowOpenings: selectedModel.model.dormerWindowOpenings,
    definition: selectedModel.definition, ownerId: selectedModel.model.id,
    hostRoof: floors.flatMap(floor => floor.roofs ?? []).find(roof => roof.id === selectedModel.model.roofAttachment?.roofId),
    windowDefinition: modelsById.get(selectedModel.model.dormerWindowModelId ?? '') ?? modelLibrary.find(model => model.wallMount === 'window'),
    width: selectedModel.model.dormerWidth, height: selectedModel.model.dormerHeight,
    depthScale: selectedModel.model.depthScale,
  }) : undefined
  const dormerWidth = dormerAssembly && selectedModel ? Math.abs(dormerAssembly.walls[0].start.x) * 2 *
    selectedModel.model.scale * (selectedModel.model.widthScale ?? 1) : 0
  const dormerHeight = dormerAssembly && selectedModel ? dormerAssembly.wallHeight * selectedModel.model.scale : 0
  useEffect(() => {
    setDormerWidthDraft(null)
    setDormerHeightDraft(null)
  }, [selectedModel?.model.id])
  const commitDormerDimension = (axis: 'width' | 'height') => {
    if (!selectedModel || !dormerAssembly) return
    const draft = axis === 'width' ? dormerWidthDraft : dormerHeightDraft
    const value = draft === null ? NaN : units.metres(Number(draft))
    if (Number.isFinite(value) && value > 0) {
      const scale = selectedModel.model.scale * (axis === 'width' ? selectedModel.model.widthScale ?? 1 : 1)
      const dimension = Math.max(0.5, Math.min(10, value / scale))
      onUpdateModel(selectedModel.model.id, axis === 'width' ? { dormerWidth: dimension } : { dormerHeight: dimension })
    }
    if (axis === 'width') setDormerWidthDraft(null)
    else setDormerHeightDraft(null)
  }
  const dormerContacts = useMemo(() => selectedModelIsDormer
    ? prepareDormerInteriors(floors, modelsById).wallContacts.get(selectedModel!.model.id) ?? [] : [],
  [floors, selectedModel, selectedModelIsDormer])
  const dormerWallAssignment = selectedModelIsDormer && selectedModel
    ? getDormerWallAssignment(surfaceAssignments, selectedModel.model, dormerContacts) : undefined
  const dormerWallMaterial = surfaceMaterials.find(material => material.id === dormerWallAssignment?.materialId)
  const dormerWindowModels = modelLibrary.filter(
    (definition) => definition.wallMount === 'window',
  )
  const selectedSurfaceAssignment = selectedSurface
    ? getSelectedSurfaceAssignment(selectedSurface, surfaceAssignments)
    : undefined
  const selectedFloor = selectedSurface?.type === 'room-floor' || selectedSurface?.type === 'portal-floor'
    ? floors.find(floor => floor.id === selectedSurface.floorId) : undefined
  const selectedMaterialId = selectedSurfaceAssignment?.materialId ??
    (selectedFloor && defaultFloorFinishId(selectedFloor.elevation, editorSettings))
  const selectedSurfaceMaterial = selectedMaterialId
    ? surfaceMaterials.find(material => material.id === selectedMaterialId) ?? surfaceMaterialsById.get(selectedMaterialId)
    : undefined
  const selectedSurfaceMaterialLabel = selectedSurface
    ? selectedSurfaceMaterial
      ? getSurfaceMaterialLabel(selectedSurfaceMaterial)
      : getDefaultSurfaceMaterialLabel(selectedSurface, selectedWall)
    : null
  const selectedSurfaceColor =
    selectedSurfaceAssignment?.customColor ??
    selectedSurfaceMaterial?.pbr.baseColor
  const wallThicknessInputValue =
    wallThicknessDraft ?? units.inputValue(selectedWall?.thickness ?? 0)
  const wallHeightInputValue =
    wallHeightDraft ?? units.inputValue(selectedWall?.height ?? 0)
  const ceilingRoomSignature = selectedSurface?.type === 'ceiling' ||
    selectedSurface?.type === 'room-floor'
    ? selectedSurface.roomSignature
    : !selectedSurface ? selectedRoom?.metadata.signature : undefined
  const ceilingRoom = activeFloor.rooms.find(room => room.signature === ceilingRoomSignature)

  useEffect(() => {
    setWallThicknessDraft(null)
    setWallHeightDraft(null)
  }, [selectedWall?.id])

  const commitWallThickness = () => {
    if (!selectedWall || wallThicknessDraft === null) {
      return
    }

    const parsedValue = units.metres(Number.parseFloat(wallThicknessDraft))

    if (!Number.isFinite(parsedValue)) {
      setWallThicknessDraft(null)
      return
    }

    const thickness = Math.min(
      MAX_WALL_THICKNESS,
      Math.max(MIN_WALL_THICKNESS, parsedValue),
    )

    setWallThicknessDraft(null)
    if (Math.abs(thickness - selectedWall.thickness) > 0.000001) {
      onUpdateWall(selectedWall.id, { thickness })
    }
  }

  const commitWallHeight = () => {
    if (!selectedWall || wallHeightDraft === null) {
      return
    }

    const parsedValue = units.metres(Number.parseFloat(wallHeightDraft))

    if (!Number.isFinite(parsedValue)) {
      setWallHeightDraft(null)
      return
    }

    const height = Math.min(
      MAX_WALL_HEIGHT_METERS,
      Math.max(MIN_WALL_HEIGHT, parsedValue),
    )

    setWallHeightDraft(null)
    if (Math.abs(height - selectedWall.height) > 0.000001) {
      onUpdateWall(selectedWall.id, { height })
    }
  }

  const updateModelMaterialOverride = (regionId: string, materialId: string) => {
    if (!selectedModel) {
      return
    }

    const materialOverrides = {
      ...(selectedModel.model.materialOverrides ?? {}),
    }

    if (materialId) {
      materialOverrides[regionId] = materialId
    } else {
      delete materialOverrides[regionId]
    }

    const updates: Partial<PlacedModel> = {
      materialOverrides:
        Object.keys(materialOverrides).length > 0
          ? materialOverrides
          : undefined,
    }
    if (!materialId && Object.hasOwn(selectedModel.model.materialTextureTransforms ?? {}, regionId)) {
      const transforms = { ...selectedModel.model.materialTextureTransforms }
      delete transforms[regionId]
      updates.materialTextureTransforms = Object.keys(transforms).length ? transforms : undefined
    }
    onUpdateModel(selectedModel.model.id, updates)
  }

  const renderModelMaterial = (regionId: string, label: string, original?: Parameters<typeof MaterialChoice>[0]['original']) => {
    if (!selectedModel) return null
    const { model } = selectedModel
    const transform = getModelMaterialTextureTransform(model.materialTextureTransforms, regionId)
    return <MaterialChoice key={`${model.id}:${regionId}`} label={label} value={model.materialOverrides?.[regionId] ?? ''}
      materials={regionId === 'hd_image' ? surfaceMaterials : surfaceMaterials.filter(material => !material.videoClip)}
      original={original} textureTransform={transform}
      onChange={id => updateModelMaterialOverride(regionId, id)}
      onTextureChange={(field, value) => onUpdateModel(model.id, {
        materialTextureTransforms: { ...model.materialTextureTransforms, [regionId]: { ...transform, [field]: value } },
      })} />
  }

  const objectAttachment = selectedModel && isWallMountedDecoration(selectedModel.definition, selectedModel.model)
    ? selectedModel.model.wallAttachment : undefined
  const objectWall = objectAttachment && activeFloor.walls.find(wall => wall.id === objectAttachment.wallId)
  const mountedObject = selectedModel && objectWall && objectAttachment ?
    fitWallMountedObject(selectedModel.definition, objectWall, objectAttachment, selectedModel.model, activeFloor.walls) : null
  const canMountSelectedObject = selectedModel && !mountedObject && canMountObjectOnWall(selectedModel.definition)
  const nearestWallMount = canMountSelectedObject && selectedModel
    ? getWallMountedObjectPlacement(selectedModel.definition, activeFloor.walls, selectedModel.model.position,
      { ...selectedModel.model, height: objectAttachment ? selectedModel.model.height : undefined }, Infinity) : null

  return (
    <aside className="context-panel" aria-label="Properties">
      <div className="context-panel-header">
        <div>
          <h2>Properties</h2>
          <p>
            {selectedSurface
              ? `${activeFloor.name} - ${getSurfaceTypeLabel(selectedSurface)}`
              : selectedWall
              ? `${activeFloor.name} - wall ${selectedWall.id.slice(0, 8)}`
              : selectedModel
                ? `${activeFloor.name} - ${selectedModel.definition.name}`
                : selectedRoom
                  ? `${activeFloor.name} - ${selectedRoom.metadata.name}`
                  : 'Select an item to view its properties.'}
          </p>
        </div>
        {onClose && <button type="button" className="context-panel-close" onClick={onClose}
          aria-label="Close properties" title="Close properties">×</button>}
      </div>

      <dl>
        {ceilingRoom && canVaultRoom ? (
          <div className="context-field">
            <dt>Ceiling</dt>
            <dd>
              <select
                aria-label="Room ceiling"
                value={ceilingRoom.ceilingMode ?? activeFloor.ceilingMode ?? 'horizontal'}
                onChange={(event) => onUpdateRoomCeilingMode(
                  ceilingRoom.signature,
                  event.target.value as 'horizontal' | 'open',
                )}
              >
                <option value="horizontal">Horizontal</option>
                <option value="open">Vaulted</option>
              </select>
            </dd>
          </div>
        ) : null}
        {selectedSurface ? (
          <>
            <div>
              <dt>Surface</dt>
              <dd>{getSurfaceTypeLabel(selectedSurface)}</dd>
            </div>
            <div>
              <dt>Material</dt>
              <dd className="context-material-value">
                {selectedSurfaceColor ? (
                  <span
                    className="context-colour-swatch"
                    style={{ backgroundColor: selectedSurfaceColor }}
                  />
                ) : null}
                <span>{selectedSurfaceMaterialLabel}</span>
              </dd>
            </div>
            {selectedSurfaceMaterial ? (
              <>
                <div>
                  <dt>Manufacturer</dt>
                  <dd>{selectedSurfaceMaterial.manufacturer}</dd>
                </div>
                <div>
                  <dt>Finish</dt>
                  <dd>
                    {selectedSurfaceMaterial.finish ??
                      selectedSurfaceMaterial.materialType ??
                      selectedSurfaceMaterial.category}
                  </dd>
                </div>
              </>
            ) : null}
            <div>
              <dt>Scale</dt>
              <dd>{(selectedSurfaceAssignment?.textureScale ?? 1).toFixed(2)}x</dd>
            </div>
            <div>
              <dt>Orientation</dt>
              <dd>{selectedSurfaceAssignment?.textureRotation ?? 0} deg</dd>
            </div>
            {selectedSurfaceAssignment?.coverageHeight !== undefined ? (
              <div>
                <dt>Coverage</dt>
                <dd>{units.formatLength(selectedSurfaceAssignment.coverageHeight)}</dd>
              </div>
            ) : null}
            {selectedSurfaceMaterial?.pbr.realWorldWidthMeters ||
            selectedSurfaceMaterial?.pbr.realWorldHeightMeters ? (
              <div>
                <dt>Texture size</dt>
                <dd>
                  {[selectedSurfaceMaterial.pbr.realWorldWidthMeters, selectedSurfaceMaterial.pbr.realWorldHeightMeters]
                    .map(size => size === undefined ? '-' : units.length(size).toFixed(2)).join(' × ')} {units.symbol}
                </dd>
              </div>
            ) : null}
          </>
        ) : null}
        {!selectedSurface ? (
          <>
        {selectedRoom ? (
          <div className="context-field">
            <dt>Room name</dt>
            <dd>
              <input
                value={selectedRoom.metadata.name}
                onChange={(event) =>
                  onRenameRoom(selectedRoom.metadata.signature, event.target.value)
                }
              />
            </dd>
          </div>
        ) : null}
        {selectedModel?.definition.objectType === 'stairs' &&
          <><div className="context-field">
            <dt><label htmlFor="stair-floor-coverage">Floor cover above stairs</label></dt>
            <dd>
              <input id="stair-floor-coverage" type="range" min={0} max={100} step={1}
                value={selectedModel.model.stairFloorCoverage ?? 0}
                onChange={event => onUpdateModel(selectedModel.model.id, { stairFloorCoverage: event.currentTarget.valueAsNumber })} />
              <output htmlFor="stair-floor-coverage">{Number(stairCoverage.toFixed(2))}%</output>
            </dd>
          </div>
          <div className="context-field">
            <dt><label htmlFor="stair-cover-distance">Cover distance ({units.symbol})</label></dt>
            <dd><StairCoverDistance key={`${selectedModel.model.id}:${units.symbol}`} length={stairCoverLength} coverage={stairCoverage}
              onChange={value => onUpdateModel(selectedModel.model.id, { stairFloorCoverage: value })} /></dd>
          </div></>}
        {selectedModel && ((selectedModelIsWindow && !selectedModel.definition.windowDesign) ||
          (selectedModelIsDormer && selectedModel.model.dormerWindowOpenings === undefined && !attachedDormerWindow)) &&
          <div className="context-field context-model-material"><dt>Stone ledge</dt><dd className="context-stone-ledge">
            <StoneLedgeFields ledge={selectedModel.model.stoneLedge} materials={surfaceMaterials}
              onChange={stoneLedge => onUpdateModel(selectedModel.model.id, { stoneLedge })} />
          </dd></div>}
        {selectedModel?.definition.materialRegions?.map(region => {
          const part = stairParts.find(part => region.id === `stairs_${part}`)
          const kitchen = selectedModel.definition.kitchenUnitDesign
          const door = selectedModel.definition.doorDesign
          const kitchenFinishes: Record<string, { materialId?: string; color: string; label: string }> | undefined = kitchen && {
            hd_fronts: { materialId: kitchen.frontMaterialId, color: kitchen.frontColor, label: 'Front panel colour' },
            hd_plinth: { materialId: kitchen.plinthMaterialId, color: kitchen.plinthColor, label: 'Plinth colour' },
            hd_worktop: { materialId: kitchen.worktopMaterialId, color: kitchen.worktopColor, label: 'Worktop colour' },
            hd_handles: getKitchenHandleFinish(kitchen),
          }
          const original = part && selectedModel.definition.stairDesign
            ? getStairFinish(selectedModel.definition.stairDesign, part)
            : kitchenFinishes?.[region.id] ?? (door && region.id === 'hd_oak' ? { materialId: door.oakMaterialId, color: '#c99e68', label: 'Natural oak grain' }
                  : door && region.id === 'hd_frame' ? { materialId: door.frameMaterialId === undefined
                    ? selectedModel.model.materialOverrides?.hd_oak ?? door.oakMaterialId : door.frameMaterialId ?? undefined,
                  color: '#c99e68', label: door.frameMaterialId === undefined ? 'Match leaf finish' : 'Natural oak grain' }
                  : door && region.id === 'hd_handle' ? { ...kitchenHandleFinishes[door.handleFinish], materialId: door.handleMaterialId }
                  : door && (region.id === 'hd_letterbox' || region.id === 'hd_knocker') ? { ...kitchenHandleFinishes[door.handleFinish],
                    materialId: (region.id === 'hd_letterbox' ? door.letterbox : door.knocker)?.materialId ??
                      selectedModel.model.materialOverrides?.hd_door_fittings ?? selectedModel.model.materialOverrides?.hd_handle } : undefined)
          return <div className="context-field context-model-material" key={`${selectedModel.model.id}:${region.id}`}>
            <dt>{region.label}</dt>
            <dd>{renderModelMaterial(region.id, region.label, original)}</dd>
          </div>
        })}
        {transformControls && <div className="context-transform"><dt>Transform</dt><dd>{transformControls}</dd></div>}
        {selectedModel?.definition.doorDesign && doorControls(selectedModel.definition.doorDesign).map((part, index) => {
          const sliding = part === 'sliding door'
          const label = sliding ? 'Opening' : part === 'folding doors' ? 'Fold angle' : part[0].toUpperCase() + part.slice(1) + ' angle'
          const limit = sliding ? 100 : part === 'folding doors' ? 90 : DOOR_MAX_ANGLE
          const id = selectedModel.model.id
          const factor = sliding ? .9 : 1
          const angle = Math.min(limit, Math.round(normalizeDoorAngles(selectedModel.model.doorLeafAngles)[index] / factor))
          return <div className="context-field" key={label}>
            <dt>{label}</dt>
            <dd><input key={`${id}:${angle}`} aria-label={label} type="number" min={0} max={limit} step={1} defaultValue={angle}
              onBlur={event => {
                const angles = normalizeDoorAngles(selectedModel.model.doorLeafAngles)
                if (Number.isFinite(event.currentTarget.valueAsNumber)) {
                  angles[index] = factor * Math.max(0, Math.min(limit, event.currentTarget.valueAsNumber))
                }
                const value = Math.round(angles[index] / factor)
                event.currentTarget.value = String(value)
                if (value !== angle) onUpdateModel(id, { doorLeafAngles: angles })
              }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} /><span>{sliding ? '%' : '°'}</span></dd>
          </div>
        })}
        {canMountSelectedObject && selectedModel && <div className="context-actions">
          <dt>Placement</dt>
          <dd>{nearestWallMount
            ? <button type="button" onClick={() => onUpdateModel(selectedModel.model.id, nearestWallMount)}>Mount on nearest wall</button>
            : 'No wall large enough for this object'}</dd>
        </div>}
        {selectedModel && objectWall && objectAttachment && mountedObject && <div className="context-field">
          <dt>Height above floor</dt>
          <dd><input key={`${selectedModel.model.id}:${mountedObject.height}:${units.symbol}`} aria-label="Height above floor" type="number" min="0" step="0.01"
            defaultValue={units.inputValue(mountedObject.height)} onBlur={event => {
              const height = units.metres(event.currentTarget.valueAsNumber)
              const candidate = Number.isFinite(height) ? fitWallMountedObject(selectedModel.definition, objectWall, objectAttachment,
                { ...selectedModel.model, height }, activeFloor.walls)
                : null
              const next = resolveWallCabinetPlacement(selectedModel.definition, activeFloor, modelsById, candidate, selectedModel.model,
                { from: mountedObject })
              event.currentTarget.value = units.inputValue(next ? next.height : mountedObject.height)
              if (next && Math.abs(next.height - mountedObject.height) >= 0.001) onUpdateModel(selectedModel.model.id, next)
            }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} /><span>{units.symbol}</span></dd>
        </div>}
        <div>
          <dt>Floor elev.</dt>
          <dd>{units.formatLength(activeFloor.elevation)}</dd>
        </div>
        <div>
          <dt>Room height</dt>
          <dd>{units.formatLength(activeFloor.roomHeight)}</dd>
        </div>
        <div>
          <dt>Ceiling / floor depth</dt>
          <dd>{units.formatLength(activeFloor.slabThickness)}</dd>
        </div>
        <div>
          <dt>Type</dt>
          <dd>
            {selectedWall
              ? selectedWall.kind
              : selectedModel
                ? selectedModel.definition.category
                : selectedRoom
                  ? 'room'
                  : '-'}
          </dd>
        </div>
        {selectedRoom ? (
          <div>
            <dt>Area</dt>
            <dd>{units.formatArea(selectedRoom.detectedRoom.area, 2)}</dd>
          </div>
        ) : null}
        {selectedModel?.model.bayWindow && <div className="context-field">
          <dt>Cill above floor</dt>
          <dd><input key={`${selectedModel.model.id}:${selectedModel.model.wallOpeningBottom}:${units.symbol}`} aria-label="Bay cill above floor"
            type="number" step=".01" defaultValue={units.inputValue(selectedModel.model.wallOpeningBottom ?? .9)}
            onBlur={event => {
              const bottom = units.metres(event.currentTarget.valueAsNumber)
              event.currentTarget.value = units.inputValue(selectedModel.model.wallOpeningBottom ?? .9)
              if (Number.isFinite(bottom)) onUpdateModel(selectedModel.model.id, { wallOpeningBottom: bottom })
            }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} /><span>{units.symbol}</span></dd>
        </div>}
        <div className={selectedModelIsDormer ? 'context-field' : undefined}>
          <dt>{selectedModel?.model.bayWindow ? 'Front width' : selectedModelIsDormer ? 'Width' : 'Length'}</dt>
          <dd>
            {selectedModelIsDormer ? <>
              <input aria-label="Dormer width" type="text" inputMode="decimal"
                value={dormerWidthDraft ?? units.inputValue(dormerWidth)}
                onChange={event => setDormerWidthDraft(event.target.value)}
                onBlur={() => commitDormerDimension('width')}
                onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
              <span>{units.symbol}</span>
            </> : selectedWall
              ? units.formatLength(getWallLength(selectedWall))
              : selectedModelIsLight
                ? '-'
              : selectedModel
                ? units.formatLength(
                    selectedModel.definition.width *
                    selectedModel.model.scale *
                    (selectedModel.model.widthScale ?? 1)
                  )
                : '-'}
          </dd>
        </div>
        <div className={selectedWall ? 'context-field' : undefined}>
          <dt>{selectedModel ? 'Depth' : 'Thickness'}</dt>
          <dd>
            {selectedWall ? (
              <>
                <input
                  type="text"
                  inputMode="decimal"
                  value={wallThicknessInputValue}
                  onChange={(event) => setWallThicknessDraft(event.target.value)}
                  onBlur={commitWallThickness}
                  onFocus={() =>
                    setWallThicknessDraft(
                      units.inputValue(selectedWall.thickness),
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.currentTarget.blur()
                    }
                  }}
                />
                <span>{units.symbol}</span>
              </>
            ) : selectedModelIsLight
                ? '-'
                : selectedModel
                ? units.formatLength(
                    selectedModel.definition.depth *
                    selectedModel.model.scale *
                    (selectedModel.model.depthScale ?? 1)
                  )
                : '-'}
          </dd>
        </div>
        {!selectedWall ? (
          <div className={selectedModelIsDormer || selectedModelIsWindow ? 'context-field' : undefined}>
            <dt>{selectedModelIsDormer ? 'Wall height' : 'Height'}</dt>
            <dd>
              {selectedModelIsDormer ? <>
                <input aria-label="Dormer wall height" title="Front wall height above the roof mounting point, below the gable"
                  type="text" inputMode="decimal" value={dormerHeightDraft ?? units.inputValue(dormerHeight)}
                  onChange={event => setDormerHeightDraft(event.target.value)}
                  onBlur={() => commitDormerDimension('height')}
                  onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
                <span>{units.symbol}</span>
              </> : selectedModelIsWindow && selectedModel ? <>
                <input key={`${selectedModel.model.id}:${selectedModel.model.scale}:${units.symbol}`} aria-label="Window height"
                  type="number" min="0.01" step="0.01"
                  defaultValue={units.inputValue(selectedModel.definition.height * selectedModel.model.scale)}
                  onBlur={event => {
                    const value = units.metres(Number(event.target.value))
                    if (!Number.isFinite(value) || value <= 0) {
                      event.target.value = units.inputValue(selectedModel.definition.height * selectedModel.model.scale)
                      return
                    }
                    const definition = selectedModel.definition
                    const bounds = definition.localBounds ?? { minX: -definition.width / 2, maxX: definition.width / 2,
                      minZ: -definition.depth / 2, maxZ: definition.depth / 2 }
                    onUpdateModel(selectedModel.model.id, updateModelTransformField(selectedModel.model, bounds, 'height', value, definition.height))
                  }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
                <span>{units.symbol}</span>
              </> : selectedModelIsLight && selectedModel
                ? units.formatLength(selectedModel.model.height ?? selectedModel.definition.height)
                : selectedModel
                  ? units.formatLength(
                      selectedModel.definition.height * selectedModel.model.scale
                    )
                  : '-'}
            </dd>
          </div>
        ) : null}
        {selectedModel ? (
          <>
            {isLightSwitch(selectedModel.definition) && <div className="context-field">
              <dt>Controls light</dt><dd><select aria-label="Controls light" value={selectedModel.model.linkedLightId ?? ''}
                onChange={event=>onUpdateModel(selectedModel.model.id,{linkedLightId:event.currentTarget.value || undefined})}>
                <option value="">Unassigned</option>
                {activeFloor.models.filter(m=>modelsById.get(m.modelId)?.isLight).map(m=>
                  <option key={m.id} value={m.id}>{modelsById.get(m.modelId)!.name} ({m.position.x.toFixed(1)}, {m.position.y.toFixed(1)} m)</option>)}
              </select></dd>
            </div>}
            {selectedModelIsLight ? (
              <>
                <div className="context-field">
                  <dt>Enabled</dt>
                  <dd>
                    <LightEnabledInput model={selectedModel.model} control={lightControl} onUpdate={onUpdateModel} />
                  </dd>
                </div>
                <div className="context-field">
                  <dt>Colour</dt>
                  <dd>
                    <input
                      type="color"
                      value={
                        selectedModel.model.lightColor ??
                        selectedModel.definition.lightColor ??
                        selectedModel.definition.color
                      }
                      onChange={(event) =>
                        onUpdateModel(selectedModel.model.id, {
                          lightColor: event.target.value,
                        })
                      }
                    />
                  </dd>
                </div>
                <div className="context-field">
                  <dt>Power</dt>
                  <dd>
                    <input
                      type="number"
                      min={0}
                      max={5000}
                      step={10}
                      value={
                        selectedModel.model.lightPower ??
                        selectedModel.definition.lightPower ??
                        450
                      }
                      onChange={(event) =>
                        onUpdateModel(selectedModel.model.id, {
                          lightPower: Number(event.target.value),
                        })
                      }
                    />
                  </dd>
                </div>
                <div className="context-field">
                  <dt>Range ({units.symbol})</dt>
                  <dd>
                    <input
                      type="number"
                      min={units.length(0.5)}
                      max={units.length(30)}
                      step="any"
                      value={units.inputValue(
                        selectedModel.model.lightDistance ??
                        selectedModel.definition.lightDistance ??
                        10
                      )}
                      onChange={(event) =>
                        onUpdateModel(selectedModel.model.id, {
                          lightDistance: units.metres(Number(event.target.value)),
                        })
                      }
                    />
                  </dd>
                </div>
                <div className="context-field">
                  <dt>Emitter diameter ({units.symbol})</dt>
                  <dd>
                    <input type="number" aria-label="Path-traced emitter diameter" title="Width of the light source for path-traced shadows"
                      min={0} step="any" value={units.inputValue(selectedModel.model.lightDiameter ?? 0.06)}
                      onChange={event => {
                        const value = event.currentTarget.valueAsNumber
                        if (Number.isFinite(value) && value >= 0) onUpdateModel(selectedModel.model.id, { lightDiameter: units.metres(value) })
                      }} />
                  </dd>
                </div>
                <div className="context-field">
                  <dt>Falloff</dt>
                  <dd>
                    <input
                      type="number"
                      min={0.5}
                      max={2}
                      step={0.05}
                      value={
                        selectedModel.model.lightFalloff ??
                        selectedModel.definition.lightFalloff ??
                        1.15
                      }
                      onChange={(event) =>
                        onUpdateModel(selectedModel.model.id, {
                          lightFalloff: Number(event.target.value),
                        })
                      }
                    />
                  </dd>
                </div>
                {selectedModelIsSpotlight ? (
                  <div className="context-field">
                    <dt>Spread</dt>
                    <dd>
                      <input
                        type="number"
                        min={5}
                        max={120}
                        step={1}
                        value={
                          selectedModel.model.lightSpread ??
                          selectedModel.definition.lightSpread ??
                          36
                        }
                        onChange={(event) =>
                          onUpdateModel(selectedModel.model.id, {
                            lightSpread: Number(event.target.value),
                          })
                        }
                      />
                    </dd>
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <div>
                  <dt>Scale</dt>
                  <dd>
                    {selectedModel.model.scale.toFixed(2)}x /{' '}
                    {(selectedModel.model.widthScale ?? 1).toFixed(2)}w /{' '}
                    {(selectedModel.model.depthScale ?? 1).toFixed(2)}d
                  </dd>
                </div>
                <div>
                  <dt>Rotation</dt>
                  <dd>{Math.round((selectedModel.model.rotation * 180) / Math.PI)} deg</dd>
                </div>
              </>
            )}
            {selectedModelIsDoor ? (
              <div className="context-actions context-door-actions">
                <dt>Door</dt>
                <dd>
                  <button
                    type="button"
                    className="context-secondary-action"
                    aria-pressed={selectedModel.model.flipped === true}
                    title="Switch the door between inward and outward facing"
                    onClick={() =>
                      onUpdateModel(selectedModel.model.id, {
                        flipped: !selectedModel.model.flipped,
                      })
                    }
                  >
                    Flip
                  </button>
                  <button
                    type="button"
                    className="context-secondary-action"
                    aria-pressed={selectedModel.model.mirrored === true}
                    title="Mirror the door to move its hinge to the other side"
                    onClick={() =>
                      onUpdateModel(selectedModel.model.id, {
                        mirrored: !selectedModel.model.mirrored,
                      })
                    }
                  >
                    Mirror
                  </button>
                </dd>
              </div>
            ) : null}
            {(selectedModelIsDormer || selectedModelIsDormerWindow) && dormerWindowModels.length > 0 ? (
              <div className="context-field">
                <dt>Window model</dt>
                <dd>
                  <select
                    aria-label="Dormer window model"
                    value={selectedModelIsDormerWindow ? selectedModel.model.modelId : attachedDormerWindow?.modelId ?? (dormerWindowChoice || dormerWindowModels[0].id)}
                    disabled={Boolean(attachedDormerWindow)}
                    onChange={(event) => {
                      if (!selectedModelIsDormerWindow) { setDormerWindowChoice(event.target.value); return }
                      const definition = modelsById.get(event.target.value)!
                      const current = selectedModel.model, previous = selectedModel.definition
                      const scale = current.scale * previous.height / definition.height
                      onUpdateModel(current.id, { modelId: definition.id, scale,
                        widthScale: previous.width * current.scale * (current.widthScale ?? 1) / (definition.width * scale),
                        depthScale: previous.depth * current.scale * (current.depthScale ?? 1) / (definition.depth * scale),
                        materialOverrides: undefined, materialTextureTransforms: undefined })
                    }}
                  >
                    {dormerWindowModels.map((definition) => (
                      <option key={definition.id} value={definition.id}>
                        {definition.name}
                      </option>
                    ))}
                  </select>
                  {selectedModelIsDormer ? <button type="button" onClick={() => attachedDormerWindow
                    ? onSelectDormerWindow(attachedDormerWindow.id)
                    : onAddDormerWindow(selectedModel.model.id, dormerWindowChoice || dormerWindowModels[0].id)}>
                    {attachedDormerWindow ? 'Select window' : 'Add window'}
                  </button> : null}
                </dd>
              </div>
            ) : null}
            {selectedModelIsDormerWindow ? (['width', 'height', 'bottom'] as const).map(axis => {
              const model = selectedModel.model, definition = selectedModel.definition
              const parentScale = floors.flatMap(floor => floor.models).find(parent => parent.id === model.dormerAttachment!.dormerId)?.scale ?? 1
              const value = axis === 'width' ? definition.width * model.scale * (model.widthScale ?? 1)
                : axis === 'height' ? definition.height * model.scale : model.dormerAttachment!.bottom * parentScale
              const label = axis === 'bottom' ? 'Sill above dormer base' : `Window ${axis}`
              return <div className="context-field" key={axis}><dt>{label}</dt><dd>
                <input key={`${model.id}:${value}:${units.symbol}`} aria-label={label} type="number" min="0.05" step="0.01"
                  defaultValue={units.inputValue(value)} onBlur={event => {
                    const number = units.metres(Number(event.target.value))
                    if (!Number.isFinite(number) || number <= 0) { event.target.value = units.inputValue(value); return }
                    if (axis === 'bottom') onUpdateModel(model.id, { dormerAttachment: { ...model.dormerAttachment!, bottom: number / parentScale } })
                    else if (axis === 'width') onUpdateModel(model.id, { widthScale: number / (definition.width * model.scale) })
                    else {
                      const scale = number / definition.height
                      onUpdateModel(model.id, { scale, widthScale: (model.widthScale ?? 1) * model.scale / scale,
                        depthScale: (model.depthScale ?? 1) * model.scale / scale })
                    }
                  }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} /><span>{units.symbol}</span>
              </dd></div>
            }) : null}
            {selectedModelIsDormer ? (
              <>
                <div className="context-field">
                  <dt>Exterior walls</dt>
                  <dd>{renderModelMaterial('dormer-exterior', 'Dormer exterior wall', { label: 'Default external wall' })}</dd>
                </div>
                <div className="context-field">
                  <dt>Interior ceiling</dt>
                  <dd>Matches attached roof underside</dd>
                </div>
                <div className="context-field">
                  <dt>Interior walls</dt>
                  <dd>
                    {dormerContacts.length > 0 ? (
                      <span>Matches intersecting wall: {dormerWallMaterial
                        ? getSurfaceMaterialLabel(dormerWallMaterial) : 'Default internal wall'}</span>
                    ) : (
                      renderModelMaterial(DORMER_INTERIOR_MATERIAL_REGION, 'Dormer interior wall', { label: 'Default internal wall' })
                    )}
                  </dd>
                </div>
              </>
            ) : null}
            {selectedModelIsStairs ? (
              <div className="context-actions">
                <dt>Stairs</dt>
                <dd>
                  <button
                    type="button"
                    className="context-secondary-action"
                    aria-pressed={selectedModel.model.mirrored === true}
                    title="Mirror the stairs to move features such as banisters to the other side"
                    onClick={() =>
                      onUpdateModel(selectedModel.model.id, {
                        mirrored: !selectedModel.model.mirrored,
                      })
                    }
                  >
                    Mirror
                  </button>
                </dd>
              </div>
            ) : null}
            <div className="context-actions">
              <dt>Actions</dt>
              <dd>
                <button
                  type="button"
                  className="context-danger-action"
                  onClick={() => onDeleteModel(selectedModel.model.id)}
                >
                  Delete object(s)
                </button>
              </dd>
            </div>
          </>
        ) : null}
          </>
        ) : null}
        {selectedWall ? (
          <div className="context-field">
            <dt>Height</dt>
            <dd>
              <input
                type="text"
                inputMode="decimal"
                aria-label="Wall height"
                value={wallHeightInputValue}
                onChange={(event) => setWallHeightDraft(event.target.value)}
                onBlur={commitWallHeight}
                onFocus={() =>
                  setWallHeightDraft(units.inputValue(selectedWall.height))
                }
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.currentTarget.blur()
                  }
                }}
              />
              <span>{units.symbol}</span>
            </dd>
          </div>
        ) : null}
        {selectedWall ? (
          <div className="context-field">
            <dt>Allow roofs to clip height</dt>
            <dd>
              <input
                type="checkbox"
                className="context-wall-roof-clip-toggle"
                aria-label="Allow roofs to clip height"
                checked={selectedWall.allowRoofClipHeight === true}
                onChange={(event) => onUpdateWall(selectedWall.id, {
                  allowRoofClipHeight: event.target.checked,
                })}
              />
            </dd>
          </div>
        ) : null}
      </dl>
    </aside>
  )
}
