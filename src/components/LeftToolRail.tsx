import { useMeasurementUnits } from '../editorSettings'
import { useState, type ReactNode } from 'react'
import { PlanFloorSelect } from './PlanFloorSelect'
import { MaterialLibraryTree } from './MaterialLibraryTree'
import { useMaterialFolders } from '../materials/useMaterialFolders'
import type {
  FloorLevel,
  SelectableSurface,
  SurfaceMaterialProduct,
  SurfaceWallSide,
  WallKind,
} from '../types'
import { MAX_WALL_HEIGHT_METERS } from '../wallGeometry'

export type RailPanel = 'align' | 'floor' | 'materials' | 'wall'
type WallMaterialMode = 'full' | 'lower'
type ModelAlignDirection = 'bottom' | 'left' | 'right' | 'top'

const MIN_INTERNAL_WALL_THICKNESS = 0.05
const MAX_INTERNAL_WALL_THICKNESS = 0.3
const MIN_WALL_HEIGHT = 0.05
const MIN_TEXTURE_SCALE = 0.001
const MIN_SLAB_THICKNESS = 0.05
const MAX_SLAB_THICKNESS = 1

const clampInternalWallThickness = (thickness: number) =>
  Math.min(
    MAX_INTERNAL_WALL_THICKNESS,
    Math.max(MIN_INTERNAL_WALL_THICKNESS, thickness),
  )

const formatDecimalInputValue = (value: number) =>
  Number.isFinite(value)
    ? value.toString()
    : ''

const parseTextureScaleInput = (value: string) => {
  const parsedValue = Number.parseFloat(value)

  return Number.isFinite(parsedValue) && parsedValue >= MIN_TEXTURE_SCALE
    ? parsedValue
    : null
}

type LeftToolRailProps = {
  isRoofView?: boolean
  activeFloorId: string
  floors: FloorLevel[]
  internalWallThickness: number
  isAddingWall: boolean
  isSplittingWall: boolean
  isRoofMode: boolean
  materials: SurfaceMaterialProduct[]
  openPanel: RailPanel | null
  selectedSurface: SelectableSurface | null
  selectedModelCount: number
  selectedWallHeight: number | null
  wallCount: number
  wallHeight: number
  wallKind: WallKind
  onAddEmptyFloor: () => void
  onAddFloor: () => void
  onAddCeilingLoftFloor: () => void
  addLoftFloorDisabledReason: string | null
  onApplyMaterial: (options: {
    coverageHeight?: number
    customColor?: string
    materialId: string
    textureRotation: number
    textureScale: number
    wallMode?: WallMaterialMode
    wallSide?: SurfaceWallSide
  }) => void
  onAlignModels: (direction: ModelAlignDirection) => void
  onDeleteFloor: () => void
  onInternalWallThicknessChange: (thickness: number) => void
  onOpenModelSelector: () => void
  onOpenMaterialEditor?: () => void
  onPanelChange: (panel: RailPanel | null) => void
  onRoofModeChange: (isRoofMode: boolean) => void
  onSelectFloor: (floorId: string, roofView?: boolean) => void
  onSlabThicknessChange: (thickness: number) => void
  onCeilingModeChange: (mode: NonNullable<FloorLevel['ceilingMode']>) => void
  onToggleAddWall: () => void
  onToggleSplitWall: () => void
  onWallHeightChange: (height: number) => void
  onWallKindChange: (wallKind: WallKind) => void
}

function IconButton({
  active = false,
  children,
  disabled = false,
  label,
  onClick,
}: {
  active?: boolean
  children: ReactNode
  disabled?: boolean
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={active ? 'active' : ''}
      aria-label={label}
      aria-pressed={active || undefined}
      disabled={disabled}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function IconSvg({
  children,
}: {
  children: ReactNode
}) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.9"
    >
      {children}
    </svg>
  )
}

function WallIcon() {
  return (
    <IconSvg>
      <g fill="currentColor" stroke="none">
        <path d="M2 2.5h4.25v4H2z M7.25 2.5h9.5v4h-9.5z M17.75 2.5H22v4h-4.25z" />
        <path d="M2 7.5h9.5v4H2z M12.5 7.5H22v4h-9.5z" />
        <path d="M2 12.5h4.25v4H2z M7.25 12.5h9.5v4h-9.5z M17.75 12.5H22v4h-4.25z" />
        <path d="M2 17.5h9.5v4H2z M12.5 17.5H22v4h-9.5z" />
      </g>
    </IconSvg>
  )
}

function FloorIcon() {
  return (
    <IconSvg>
      <g transform="translate(2 2) scale(.5)" fill="currentColor" stroke="none">
        <path d="M0 0h4L0 4z M0 5.5 5.5 0h1L10.5 4 0 14.5z
                 M8.5 0h10l4.5 4.5-5 5z M20.5 0h8l-4 4z
                 M19 10.5 29.5 0h2L36 4.5 24 16.5z M33.5 0H40v6.5z" />
        <path d="m6.5 10 5-5 17 17-5 5z M31.5 10l5-5 3.5 3.5v10z
                 m-7 7 6-6 5 5-6 6z M0 16.5l5.5-5.5 5 5-7 7L0 19.5z
                 M0 21.5l2.5 2.5L0 26.5z" />
        <path d="m24.5 28 12-12 3.5 3.5v3l-10.5 10.5z
                 M0 28.5l11.5-11.5 5 5-13 13L0 31.5z
                 m11.5 0 6-6 11 11-6 6z M0 33.5 2.5 36 0 38.5z
                 M0 40l10.5-10.5 5 5L10 40z M12 40l4.5-4.5L21 40z
                 M24 40l11-11 5 5-6 6z M36 28l4-4v8z M36 40l4-4v4z" />
      </g>
    </IconSvg>
  )
}

function RoofIcon() {
  return (
    <IconSvg>
      <path d="M3 14 12 5l9 9" />
      <path d="M6 13h12" />
      <path d="M7 13v6h10v-6" />
      <path d="M12 5v14" />
    </IconSvg>
  )
}

function ModelIcon() {
  return (
    <IconSvg>
      <path d="m12 4 7 4-7 4-7-4 7-4Z" />
      <path d="M5 8v8l7 4 7-4V8" />
      <path d="M12 12v8" />
    </IconSvg>
  )
}

function MaterialIcon() {
  return (
    <IconSvg>
      <path d="M6 4h12v16H6z" />
      <path d="M6 8h12" />
      <path d="M6 12h12" />
      <path d="M6 16h12" />
      <path d="M10 4v4" />
      <path d="M14 8v4" />
      <path d="M10 12v4" />
      <path d="M14 16v4" />
    </IconSvg>
  )
}

function AlignIcon() {
  return (
    <IconSvg>
      <path d="M5 5v14" />
      <path d="M9 7h10" />
      <path d="M9 12h7" />
      <path d="M9 17h10" />
      <path d="M5 12h2" />
    </IconSvg>
  )
}

function UndoIcon() {
  return (
    <IconSvg>
      <path d="m9 7-4 4 4 4" />
      <path d="M5 11h9a5 5 0 0 1 4.6 7" />
    </IconSvg>
  )
}

function RedoIcon() {
  return (
    <IconSvg>
      <path d="m15 7 4 4-4 4" />
      <path d="M19 11h-9a5 5 0 0 0-4.6 7" />
    </IconSvg>
  )
}

function CopyIcon() {
  return (
    <IconSvg>
      <path d="M8 8h11v11H8z" />
      <path d="M5 16V5h11" />
    </IconSvg>
  )
}

function CutIcon() {
  return (
    <IconSvg>
      <path d="m5 5 14 14" />
      <path d="m19 5-6 6" />
      <circle cx="6" cy="17" r="2" />
      <circle cx="6" cy="7" r="2" />
    </IconSvg>
  )
}

function PasteIcon() {
  return (
    <IconSvg>
      <path d="M9 4h6l1 2h3v14H5V6h3l1-2Z" />
      <path d="M9 4v4h6V4" />
    </IconSvg>
  )
}

export function LeftToolRail({
  activeFloorId,
  floors,
  internalWallThickness,
  isAddingWall,
  isSplittingWall,
  isRoofMode,
  isRoofView = false,
  materials,
  openPanel,
  selectedSurface,
  selectedModelCount,
  selectedWallHeight,
  wallHeight,
  wallKind,
  onAddEmptyFloor,
  onAddFloor,
  onAddCeilingLoftFloor,
  addLoftFloorDisabledReason,
  onApplyMaterial,
  onAlignModels,
  onDeleteFloor,
  onInternalWallThicknessChange,
  onOpenModelSelector,
  onOpenMaterialEditor,
  onPanelChange,
  onRoofModeChange,
  onSelectFloor,
  onSlabThicknessChange,
  onCeilingModeChange,
  onToggleAddWall,
  onToggleSplitWall,
  onWallHeightChange,
  onWallKindChange,
}: LeftToolRailProps) {
  const units = useMeasurementUnits()
  const materialFolders = useMaterialFolders()
  const [selectedMaterialId, setSelectedMaterialId] = useState('')
  const [wallMaterialMode, setWallMaterialMode] =
    useState<WallMaterialMode>('full')
  const [wallCoverageHeight, setWallCoverageHeight] = useState(1.2)
  const [textureScale, setTextureScale] = useState(1)
  const [textureScaleInput, setTextureScaleInput] = useState('1')
  const [textureRotation, setTextureRotation] = useState(0)
  const [internalWallThicknessDraft, setInternalWallThicknessDraft] = useState<
    string | null
  >(null)
  const [wallHeightDraft, setWallHeightDraft] = useState<string | null>(null)
  const [slabThicknessDraft, setSlabThicknessDraft] = useState<{
    floorId: string
    value: string
  } | null>(null)
  const activeFloor = floors.find((floor) => floor.id === activeFloorId)
  const internalWallThicknessInputValue =
    internalWallThicknessDraft ?? units.inputValue(internalWallThickness)
  const wallHeightInputValue =
    wallHeightDraft ?? units.inputValue(wallHeight)
  const slabThicknessInputValue =
    slabThicknessDraft?.floorId === activeFloorId
      ? slabThicknessDraft.value
      : units.inputValue(activeFloor?.slabThickness ?? 0)

  const updateInternalWallThickness = (value: string) => {
    setInternalWallThicknessDraft(value)

    const parsedValue = units.metres(Number.parseFloat(value))

    if (
      !Number.isFinite(parsedValue) ||
      parsedValue < MIN_INTERNAL_WALL_THICKNESS ||
      parsedValue > MAX_INTERNAL_WALL_THICKNESS
    ) {
      return
    }

    onInternalWallThicknessChange(parsedValue)
  }
  const commitInternalWallThickness = () => {
    if (internalWallThicknessDraft === null) {
      return
    }

    const parsedValue = units.metres(Number.parseFloat(internalWallThicknessDraft))

    if (!Number.isFinite(parsedValue)) {
      setInternalWallThicknessDraft(null)
      return
    }

    const clampedValue = clampInternalWallThickness(parsedValue)
    onInternalWallThicknessChange(clampedValue)
    setInternalWallThicknessDraft(null)
  }
  const commitWallHeight = () => {
    if (wallHeightDraft === null || !activeFloor) {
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
    onWallHeightChange(height)
    setWallHeightDraft(null)
  }
  const commitSlabThickness = () => {
    if (slabThicknessDraft?.floorId !== activeFloorId || !activeFloor) {
      return
    }

    const parsedValue = units.metres(Number.parseFloat(slabThicknessDraft.value))

    if (!Number.isFinite(parsedValue)) {
      setSlabThicknessDraft(null)
      return
    }

    const thickness = Math.min(
      MAX_SLAB_THICKNESS,
      Math.max(MIN_SLAB_THICKNESS, parsedValue),
    )

    setSlabThicknessDraft(null)
    if (Math.abs(thickness - activeFloor.slabThickness) > 0.000001) {
      onSlabThicknessChange(thickness)
    }
  }
  const togglePanel = (panel: RailPanel) => {
    onRoofModeChange(false)
    onPanelChange(openPanel === panel ? null : panel)
  }
  const selectedMaterialIsVisible = materials.some(
    (material) => material.id === selectedMaterialId,
  )
  const materialToApply = selectedMaterialIsVisible
    ? selectedMaterialId
    : materials[0]?.id ?? ''
  const selectedSurfaceLabel =
    selectedSurface?.type === 'room-floor'
      ? 'Floor selected'
      : selectedSurface?.type === 'ceiling'
        ? 'Ceiling selected'
        : selectedSurface?.type === 'portal-floor'
          ? 'Doorway floor selected'
          : selectedSurface?.type === 'roof'
            ? selectedSurface.part === 'gable-interior' ? 'Inside gable wall selected' :
              selectedSurface.part === 'underside' ? 'Roof underside selected' :
              selectedSurface.part === 'gable' ? 'Roof gable selected' : 'Roof selected'
        : selectedSurface?.type === 'wall-face' ||
            selectedSurface?.type === 'wall-surface-fragment'
          ? 'Wall selected'
          : selectedSurface?.type === 'floor-slab-edge'
            ? 'Slab edge selected'
          : 'Select a wall, floor or ceiling in 3D'
  const applySelectedMaterial = () => {
    if (!selectedSurface || !materialToApply) {
      return
    }

    const parsedTextureScale = parseTextureScaleInput(textureScaleInput)
    const scaleToApply = parsedTextureScale ?? textureScale

    onApplyMaterial({
      coverageHeight:
        (selectedSurface.type === 'wall-face' ||
          selectedSurface.type === 'wall-surface-fragment') &&
        wallMaterialMode === 'lower'
          ? Math.min(
              selectedWallHeight ?? wallCoverageHeight,
              Math.max(0.05, wallCoverageHeight),
            )
          : selectedWallHeight ?? undefined,
      materialId: materialToApply,
      textureRotation,
      textureScale: scaleToApply,
      wallMode:
        selectedSurface.type === 'wall-face' ||
        selectedSurface.type === 'wall-surface-fragment'
          ? wallMaterialMode
          : undefined,
      wallSide:
        selectedSurface.type === 'wall-face' ||
        selectedSurface.type === 'wall-surface-fragment'
          ? selectedSurface.side
          : undefined,
    })

    if (parsedTextureScale !== null) {
      setTextureScale(parsedTextureScale)
      setTextureScaleInput(formatDecimalInputValue(parsedTextureScale))
    }
  }

  return (
    <>
      <nav className="left-tool-rail" aria-label="Editor tools">
        <IconButton
          active={isAddingWall || isSplittingWall || openPanel === 'wall'}
          label="Wall tools"
          onClick={() => {
            if (isAddingWall) {
              onToggleAddWall()
              onPanelChange('wall')
            } else togglePanel('wall')
          }}
        >
          <WallIcon />
        </IconButton>
        <IconButton
          active={openPanel === 'floor'}
          label="Floor tools"
          onClick={() => togglePanel('floor')}
        >
          <FloorIcon />
        </IconButton>
        <IconButton
          active={isRoofMode}
          label="Roof tools"
          onClick={() => {
            onPanelChange(null)
            onRoofModeChange(!isRoofMode)
          }}
        >
          <RoofIcon />
        </IconButton>
        <IconButton label="Add object" onClick={onOpenModelSelector}>
          <ModelIcon />
        </IconButton>
        <IconButton
          active={openPanel === 'materials'}
          label="Materials"
          onClick={() => togglePanel('materials')}
        >
          <MaterialIcon />
        </IconButton>
        <IconButton
          active={openPanel === 'align'}
          disabled={selectedModelCount < 2}
          label="Align"
          onClick={() => togglePanel('align')}
        >
          <AlignIcon />
        </IconButton>
      </nav>

      {openPanel ? (
        <aside className={`left-tool-flyout${openPanel === 'materials' ? ' materials-flyout' : ''}`} aria-label={`${openPanel} tools`}>
          {openPanel === 'wall' ? (
            <>
              <header>
                <h2>Walls</h2>
                <p>{isSplittingWall ? 'Click an existing wall to split it' : 'Choose wall type'}</p>
              </header>
              <button type="button" onClick={onToggleAddWall}>Add wall</button>
              <button type="button" className={isSplittingWall ? 'active' : ''} aria-pressed={isSplittingWall}
                disabled={!floors.some(floor => floor.id === activeFloorId && floor.walls.length > 0)}
                onClick={() => { onToggleSplitWall(); onPanelChange(null) }}>
                Split wall
              </button>
              <div className="flyout-segmented-control" aria-label="Wall type">
                <button
                  type="button"
                  className={wallKind === 'external' ? 'active' : ''}
                  onClick={() => onWallKindChange('external')}
                >
                  External
                </button>
                <button
                  type="button"
                  className={wallKind === 'internal' ? 'active' : ''}
                  onClick={() => onWallKindChange('internal')}
                >
                  Internal
                </button>
              </div>
              <label className="flyout-field">
                <span>Wall height</span>
                <div>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={wallHeightInputValue}
                    onChange={(event) => setWallHeightDraft(event.target.value)}
                    onBlur={commitWallHeight}
                    onFocus={() =>
                      setWallHeightDraft(units.inputValue(wallHeight))
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.currentTarget.blur()
                      }
                    }}
                  />
                  <span>{units.symbol}</span>
                </div>
              </label>
              <label className="flyout-field">
                <span>Internal thickness</span>
                <div>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={internalWallThicknessInputValue}
                    onChange={(event) =>
                      updateInternalWallThickness(event.target.value)
                    }
                    onBlur={commitInternalWallThickness}
                    onFocus={() =>
                      setInternalWallThicknessDraft(
                        units.inputValue(internalWallThickness),
                      )
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.currentTarget.blur()
                      }
                    }}
                  />
                  <span>{units.symbol}</span>
                </div>
              </label>
            </>
          ) : null}

          {openPanel === 'floor' ? (
            <>
              <header>
                <h2>Floors</h2>
                <p>{activeFloor ? `Editing ${activeFloor.name}` : 'No active floor'}</p>
              </header>
              <label className="flyout-select">
                <span>Editing floor (2D)</span>
                <PlanFloorSelect floors={floors} floorId={activeFloorId} roofView={isRoofView} onChange={onSelectFloor} />
              </label>
              <small className="flyout-field-help">
                Choose which floor to edit in 2D. Use the 3D toolbar to control which floors are visible there.
              </small>
              <label className="flyout-field">
                <span>Ceiling / floor depth</span>
                <div>
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={!activeFloor}
                    value={slabThicknessInputValue}
                    onChange={(event) =>
                      setSlabThicknessDraft({
                        floorId: activeFloorId,
                        value: event.target.value,
                      })
                    }
                    onBlur={commitSlabThickness}
                    onFocus={() =>
                      setSlabThicknessDraft({
                        floorId: activeFloorId,
                        value: units.inputValue(
                          activeFloor?.slabThickness ?? 0,
                        ),
                      })
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.currentTarget.blur()
                      }
                    }}
                  />
                  <span>{units.symbol}</span>
                </div>
                <small className="flyout-field-help">
                  From this storey&rsquo;s wall top to the floor level above.
                </small>
              </label>
              {activeFloor && !floors.some(floor => floor.elevation > activeFloor.elevation) ? (
                <label className="flyout-select">
                  <span>Ceiling under roof</span>
                  <select value={activeFloor.ceilingMode ?? 'horizontal'}
                    onChange={event => onCeilingModeChange(event.target.value as 'horizontal' | 'open')}>
                    <option value="horizontal">Horizontal ceiling</option>
                    <option value="open">Open to roof</option>
                  </select>
                </label>
              ) : null}
              <button type="button" disabled={!activeFloor?.walls.length} onClick={onAddFloor}>
                Add floor from external walls
              </button>
              <button type="button" onClick={onAddCeilingLoftFloor}
                disabled={Boolean(addLoftFloorDisabledReason)}
                title={addLoftFloorDisabledReason ?? undefined}>
                Add ceiling/loft floor to this level
              </button>
              <small className="flyout-field-help">
                {addLoftFloorDisabledReason ?? 'Creates a floor above this level using the ceiling / floor depth, open to the existing roof.'}
              </small>
              <button type="button" onClick={onAddEmptyFloor}>
                Add empty floor
              </button>
              <button type="button" title="Delete the current floor" disabled={floors.length <= 1} onClick={onDeleteFloor}>
                Delete current floor
              </button>
            </>
          ) : null}

          {openPanel === 'materials' ? (
            <>
              <header>
                <h2>Materials</h2>
                <p>{selectedSurfaceLabel}</p>
              </header>
              {onOpenMaterialEditor && <button type="button" onClick={onOpenMaterialEditor}>Open material browser</button>}
              <MaterialLibraryTree materials={materials} folders={materialFolders} selectedId={materialToApply}
                onSelect={material => setSelectedMaterialId(material.id)} />
              <p className="material-picker-selection">Selected: {materials.find(material => material.id === materialToApply)?.productName ?? 'Choose a material'}</p>
              <label className="flyout-field">
                <span>Texture scale</span>
                <div>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={textureScaleInput}
                    onChange={(event) => {
                      const nextValue = event.target.value

                      setTextureScaleInput(nextValue)

                      const parsedValue = parseTextureScaleInput(nextValue)
                      if (parsedValue !== null) {
                        setTextureScale(parsedValue)
                      }
                    }}
                    onBlur={() => {
                      const parsedValue = parseTextureScaleInput(textureScaleInput)

                      if (parsedValue === null) {
                        setTextureScaleInput(formatDecimalInputValue(textureScale))
                        return
                      }

                      setTextureScale(parsedValue)
                      setTextureScaleInput(formatDecimalInputValue(parsedValue))
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.currentTarget.blur()
                      }
                    }}
                  />
                  <span>x</span>
                </div>
              </label>
              <label className="flyout-select">
                <span>Orientation</span>
                <select
                  value={textureRotation}
                  onChange={(event) => setTextureRotation(Number(event.target.value))}
                >
                  <option value={0}>0 deg</option>
                  <option value={90}>90 deg</option>
                  <option value={180}>180 deg</option>
                  <option value={270}>270 deg</option>
                </select>
              </label>
              {selectedSurface?.type === 'wall-face' ||
              selectedSurface?.type === 'wall-surface-fragment' ? (
                <>
                  <div className="flyout-segmented-control" aria-label="Wall finish area">
                    <button
                      type="button"
                      className={wallMaterialMode === 'full' ? 'active' : ''}
                      onClick={() => setWallMaterialMode('full')}
                    >
                      Wall
                    </button>
                    <button
                      type="button"
                      className={wallMaterialMode === 'lower' ? 'active' : ''}
                      onClick={() => setWallMaterialMode('lower')}
                    >
                      Lower wall
                    </button>
                  </div>
                  {wallMaterialMode === 'lower' ? (
                    <label className="flyout-field">
                      <span>Height</span>
                      <div>
                        <input
                          type="number"
                          min={units.length(0.05)}
                          max={units.length(selectedWallHeight ?? 3)}
                          step="0.05"
                          value={units.inputValue(wallCoverageHeight)}
                          onChange={(event) => {
                            const parsedValue = Number.parseFloat(event.target.value)

                            if (Number.isFinite(parsedValue)) {
                              setWallCoverageHeight(units.metres(parsedValue))
                            }
                          }}
                        />
                        <span>{units.symbol}</span>
                      </div>
                    </label>
                  ) : null}
                </>
              ) : null}
              <button
                type="button"
                disabled={!selectedSurface || !materialToApply}
                onClick={applySelectedMaterial}
              >
                Apply material
              </button>
            </>
          ) : null}

          {openPanel === 'align' ? (
            <>
              <header>
                <h2>Align</h2>
                <p>{selectedModelCount} objects selected</p>
              </header>
              <div className="flyout-grid-control" aria-label="Align selected objects">
                <button
                  type="button"
                  disabled={selectedModelCount < 2}
                  onClick={() => onAlignModels('top')}
                >
                  Top
                </button>
                <button
                  type="button"
                  disabled={selectedModelCount < 2}
                  onClick={() => onAlignModels('bottom')}
                >
                  Bottom
                </button>
                <button
                  type="button"
                  disabled={selectedModelCount < 2}
                  onClick={() => onAlignModels('left')}
                >
                  Left
                </button>
                <button
                  type="button"
                  disabled={selectedModelCount < 2}
                  onClick={() => onAlignModels('right')}
                >
                  Right
                </button>
              </div>
            </>
          ) : null}
        </aside>
      ) : null}
    </>
  )
}

type EditToolbarProps = {
  canCopy: boolean
  canPaste: boolean
  canRedo: boolean
  canUndo: boolean
  onCopy: () => void
  onCut: () => void
  onPaste: () => void
  onRedo: () => void
  onUndo: () => void
}

export function EditToolbar({ canCopy, canPaste, canRedo, canUndo, onCopy, onCut, onPaste, onRedo, onUndo }: EditToolbarProps) {
  return <div className="edit-toolbar" role="group" aria-label="Edit actions">
    <IconButton disabled={!canUndo} label="Undo" onClick={onUndo}>
      <UndoIcon />
    </IconButton>
    <IconButton disabled={!canRedo} label="Redo" onClick={onRedo}>
      <RedoIcon />
    </IconButton>
    <IconButton disabled={!canCopy} label="Copy" onClick={onCopy}>
      <CopyIcon />
    </IconButton>
    <IconButton disabled={!canCopy} label="Cut" onClick={onCut}>
      <CutIcon />
    </IconButton>
    <IconButton disabled={!canPaste} label="Paste" onClick={onPaste}>
      <PasteIcon />
    </IconButton>
  </div>
}
