import type { ModelDefinition } from './models/modelLibrary'
import type { MaterialTextureTransform } from './types'
import { kitchenHandleFinishes } from './kitchenUnitDesign.ts'

export const doorStyles = { vertical: 'Vertical planks', horizontal: 'Horizontal planks', raised: 'Raised panels' } as const
export type DoorStyle = keyof typeof doorStyles
export const doorFrameProfiles = { plain: 'Plain', curved: 'Simple curved', decorative: 'Decorative moulding' } as const
export type DoorFrameProfile = keyof typeof doorFrameProfiles
export const doorPanelDetails = { simple: 'Simple', detailed: 'Detailed' } as const
export type DoorPanelDetail = keyof typeof doorPanelDetails
export const DEFAULT_DOOR_GROOVE_COLOR = '#80613f'
export const doorTypes = { interior: 'Interior', front: 'Front entrance', back: 'Back entrance', patio: 'Hinged patio', french: 'French patio', bifold: 'Bi-fold patio', sliding: 'Sliding patio' } as const
export type DoorType = keyof typeof doorTypes
export const doorPanelShapes = { solid: 'Solid timber', rectangle: 'Rectangular glass', arch: 'Arch-top glass', oval: 'Oval glass' } as const
export const DOOR_GLAZING_MAX_PANES_PER_AXIS = 8
export type DoorGlazingGrid = { columns: number; rows: number }
export type DoorPanel = {
  left: number; bottom: number; width: number; height: number
  shape?: keyof typeof doorPanelShapes
  glazingGrid?: DoorGlazingGrid
} & MaterialTextureTransform
export const isDoorGlassPanel = ({ shape }: DoorPanel) => shape !== undefined && shape !== 'solid'
export type DoorFitting = { center: number; height: number; materialId?: string }
export const doorHandleStyles = {
  lever: 'Lever on rose', 'backplate-lever': 'Lever on long backplate', 'rosette-lever': 'Straight lever with separate keyhole',
  'round-knob': 'Round knob on backplate', 'octagonal-knob': 'Octagonal knob', 'decorative-knob': 'Decorative fluted knob', 'ring-pull': 'Ring pull',
} as const
export type DoorHandleStyle = keyof typeof doorHandleStyles
export type DoorAngles = [number, number]
export type GarageDoorStyle = 'smooth' | 'ribbed'
export type GarageDoorOptions = { style: GarageDoorStyle; sections: number; finish: string }
export type DoorDesign = {
  type?: DoorType
  foldPanels?: number
  stableSplit?: number
  letterbox?: DoorFitting
  knocker?: DoorFitting & { style: 'ring' | 'urn' }
  width: number
  height: number
  leafCount: 1 | 2
  style: DoorStyle
  handing: 'left' | 'right'
  swing: 'front' | 'back'
  thickness: number
  jambWidth: number
  frameProjection: number
  frameProfile?: DoorFrameProfile
  panels: DoorPanel[]
  panelDetail?: DoorPanelDetail
  grooveColor?: string
  leafTexture?: MaterialTextureTransform
  panelTexture?: MaterialTextureTransform
  oakMaterialId?: string
  frameMaterialId?: string | null
  handleFinish: keyof typeof kitchenHandleFinishes
  handleMaterialId?: string
  handleHeight?: number
  handleStyle?: DoorHandleStyle
  handlePosition?: 'latch' | 'centre'
  upperHandleStyle?: DoorHandleStyle
  garage?: GarageDoorOptions
}

export const doorDimensionFields = [
  { key: 'width', label: 'Leaf width', min: .610, max: .838 },
  { key: 'height', label: 'Leaf height', min: 1.65, max: 2.5 },
  { key: 'thickness', label: 'Door thickness', min: .03, max: .07 },
  { key: 'jambWidth', label: 'Jamb width', min: .018, max: .065 },
  { key: 'frameProjection', label: 'Frame projection per side', min: .01, max: .02 },
] as const

const panelSpacing = {
  vertical: { x: .005, y: .003 }, horizontal: { x: .005, y: .003 }, raised: { x: .12, y: .115 },
} as const
const minPanelSize = .025
export const doorTextureScale = { min: .1, max: 10 } as const

function panelPresetArea(style: DoorStyle) {
  const insetX = style === 'raised' ? .15 : .135
  const insetY = style === 'horizontal' ? .035 : .10
  return { left: insetX, bottom: insetY, width: 1 - 2 * insetX, height: 1 - 2 * insetY }
}

function fitPanelSpan(start: number, span: number, count: number, gap: number, minimum: number) {
  const size = Math.max(span, minimum * count)
  const origin = Math.min(.99 - size, Math.max(.01, start + (span - size) / 2))
  const spacing = count > 1 ? Math.min(gap, Math.max(0, (size - minimum * count) / (count - 1))) : 0
  return { origin, size, spacing, cell: (size - spacing * (count - 1)) / count }
}

function arrangeDoorPanels(style: DoorStyle, panels: DoorPanel[], area: DoorPanel) {
  if (!panels.length) return []
  const columns = style === 'vertical' ? panels.length : style === 'raised' ? Math.min(2, panels.length) : 1
  const rows = Math.ceil(panels.length / columns)
  const { x, y } = panelSpacing[style]
  const minWidth = (minPanelSize + 1e-8) / doorDimensionFields[0].min
  const across = fitPanelSpan(area.left, area.width, columns, x, minWidth)
  const up = fitPanelSpan(area.bottom, area.height, rows, y, (minPanelSize + 1e-8) / doorDimensionFields[1].min)
  return panels.map((panel, index) => {
    const row = Math.floor(index / columns)
    const rowCount = Math.min(columns, panels.length - row * columns)
    const rowSpan = rowCount === columns ? across : fitPanelSpan(across.origin, across.size, rowCount, x, minWidth)
    return { ...panel, left: rowSpan.origin + (index % columns) * (rowSpan.cell + rowSpan.spacing),
      bottom: up.origin + row * (up.cell + up.spacing), width: rowSpan.cell, height: up.cell }
  })
}

export function doorPresetPanels(style: DoorStyle): DoorPanel[] {
  const area = panelPresetArea(style)
  return arrangeDoorPanels(style, Array.from({ length: style === 'raised' ? 4 : 5 }, () => area), area)
}

/** Keep the extent of the old layout while filling it with evenly sized rows and columns. */
export function spaceDoorPanels(design: DoorDesign, panels: DoorPanel[]) {
  let area = panelPresetArea(design.style)
  if (design.panels.length) {
    const left = Math.min(...design.panels.map(panel => panel.left))
    const bottom = Math.min(...design.panels.map(panel => panel.bottom))
    const right = Math.max(...design.panels.map(panel => panel.left + panel.width))
    const top = Math.max(...design.panels.map(panel => panel.bottom + panel.height))
    if ([left, bottom, right, top].every(Number.isFinite) && left >= .01 && right <= .99 && bottom >= .01 && top <= .99) {
      area = { left, bottom, width: right - left, height: top - bottom }
    }
  }
  return arrangeDoorPanels(design.style, panels, area)
}

export function createDoorDesign(): DoorDesign {
  return { width: .762, height: 1.981, leafCount: 1, style: 'vertical', handing: 'left', swing: 'front',
    thickness: .045, jambWidth: .028, frameProjection: .015, frameProfile: 'plain',
    panels: doorPresetPanels('vertical'), handleFinish: 'brushed-silver', handleHeight: 1 }
}

export function doorTypePreset(type: DoorType): DoorDesign {
  const base = { ...createDoorDesign(), type }
  if (type === 'interior') return base
  const patio = type !== 'front' && type !== 'back'
  const glass: DoorPanel = { left: .12, width: .76, bottom: patio ? .09 : type === 'front' ? .71 : .55, height: patio ? .85 : type === 'front' ? .22 : .38,
    shape: type === 'front' ? 'arch' : 'rectangle' }
  const lower = { left: .13, bottom: .08, width: .74, height: .34 }
  return { ...base, style: 'raised', width: patio ? .75 : .9, height: 2.05, thickness: .054,
    panels: patio ? [glass] : [lower, glass], leafCount: type === 'french' || type === 'sliding' ? 2 : 1,
    foldPanels: type === 'bifold' ? 4 : undefined, letterbox: type === 'front' ? { center: .5, height: .99 } : undefined,
    handleStyle: ['front', 'back', 'patio', 'french'].includes(type) ? 'backplate-lever' : undefined }
}

export const exteriorPanelLayouts = {
  solid: 'Plain leaf', panelled: 'Four timber panels', half: 'Glazed upper half', full: 'Full-height glass',
  twin: 'Twin arched lights', oval: 'Oval light', grid: 'Six glazed lights',
} as const

export function exteriorDoorPanels(layout: keyof typeof exteriorPanelLayouts): DoorPanel[] {
  switch (layout) {
    case 'solid': return []
    case 'panelled': return doorPresetPanels('raised')
    case 'half': return doorTypePreset('back').panels
    case 'full': return doorTypePreset('french').panels
    case 'twin': return [.12,.54].flatMap(left => [
      { left, width:.34, bottom:.08, height:.34 },
      { left, width:.34, bottom:.54, height:.39, shape:'arch' as const },
    ])
    case 'oval': return [{ left:.27, bottom:.54, width:.46, height:.38, shape:'oval' }]
    case 'grid': return Array.from({ length:6 }, (_,i) => ({
      left:.1+(i%2)*.42, width:.38, bottom:.1+Math.floor(i/2)*.27, height:.24, shape:'rectangle',
    }))
  }
}

export function fitDoorPanelsToStableSplit(panels: DoorPanel[], height: number, split: number): DoorPanel[] {
  return panels.map(panel => {
    const bottom = panel.bottom * height
    const top = (panel.bottom + panel.height) * height
    if (top <= split - STABLE_DOOR_HALF_GAP || bottom >= split + STABLE_DOOR_HALF_GAP) return panel

    // Leave a timber rail beside the split. Keep the larger part of each crossing panel.
    const spaceBelow = split - bottom, spaceAbove = top - split
    const clearance = Math.min(.02, Math.max(spaceBelow, spaceAbove) - minPanelSize - 1e-8)
    if (clearance < STABLE_DOOR_HALF_GAP) return panel
    const edge = spaceAbove >= spaceBelow ? split + clearance : split - clearance
    return spaceAbove >= spaceBelow
      ? { ...panel, bottom: edge / height, height: (top - edge) / height }
      : { ...panel, height: (edge - bottom) / height }
  })
}

export function doorControls(design: DoorDesign) {
  if (design.garage) return []
  if (design.stableSplit !== undefined) return ['lower half', 'upper half']
  if (design.type === 'bifold') return ['folding doors']
  if (design.type === 'sliding') return ['sliding door']
  return design.leafCount === 2 ? ['left leaf', 'right leaf'] : ['door']
}

export function getSlidingDoorPose(design: DoorDesign, angle: number, index: number) {
  const side = index === 0 ? -1 : 1
  const moving = index === (design.handing === 'left' ? 1 : 0)
  const travel = moving ? (design.width + .004) * Math.min(1, Math.max(0, angle / 90)) : 0
  return { x: side * (getDoorOpeningSize(design).width / 2 - design.jambWidth - .003 - travel),
    z: (moving ? 1 : -1) * (design.thickness + .012) / 2, moving }
}

export function getDoorWidthRange(design: DoorDesign) {
  return design.type && design.type !== 'interior' ? { min: .45, max: 1.2 } : doorDimensionFields[0]
}

export function getDoorPanelCount(design: DoorDesign) {
  return design.type === 'bifold' ? design.foldPanels ?? 4 : design.leafCount
}

/** Alternating hinge pins sit on opposite faces so folded panels stack side by side. */
export function getFoldingDoorPose(design: DoorDesign, degrees: number) {
  const side = getDoorHingeSide(design, 0), face = design.swing === 'front' ? 1 : -1
  const count = getDoorPanelCount(design), halfThickness = design.thickness / 2
  const run = -side * (design.width + .004)
  let pinX = side * (getDoorOpeningSize(design).width / 2 - design.jambWidth - .003)
  let pinZ = face * halfThickness
  return Array.from({ length: count }, (_, index) => {
    const direction = index % 2 === 0 ? face : -face
    const yaw = side * direction * Math.min(90, Math.max(0, degrees)) * Math.PI / 180
    const c = Math.cos(yaw), s = Math.sin(yaw), depth = direction * halfThickness
    const pose = { x: pinX - s * depth, z: pinZ - c * depth, yaw }
    pinX += run * c - 2 * depth * s
    pinZ += -run * s - 2 * depth * c
    return pose
  })
}

export const garageDoorDimensions = [
  { key: 'width', label: 'Opening width', min: 1.8, max: 6.5 },
  { key: 'height', label: 'Opening height', min: 1.8, max: 3.3 },
] as const
export const garageDoorMaterialRegions = [
  { id: 'hd_panel', label: 'Door panels', sourceMaterialNames: ['hd_panel'] },
  { id: 'hd_frame', label: 'Surround', sourceMaterialNames: ['hd_frame'] },
]

export function createGarageDoorDesign(width = 2.4, height = 2.1): DoorDesign {
  return { ...createDoorDesign(), width, height, thickness: .045, jambWidth: .065, panels: [],
    garage: { style: 'smooth', sections: 4, finish: '#505762' } }
}

export const DOOR_CASING_WIDTH = .036
export const DOOR_MAX_ANGLE = 110
export const DOOR_LEAF_FLOOR_GAP = .009
export const STABLE_DOOR_HALF_GAP = .002
export const doorMaterialRegions = [{ id: 'hd_oak', label: 'Oak', sourceMaterialNames: ['hd_oak'] },
  { id: 'hd_frame', label: 'Frame', sourceMaterialNames: ['hd_frame'] },
  { id: 'hd_handle', label: 'Handle, backplate and hinges', sourceMaterialNames: ['hd_handle'] }]
const letterboxRegion = { id: 'hd_letterbox', label: 'Letterbox', sourceMaterialNames: ['hd_letterbox'] }
const knockerRegion = { id: 'hd_knocker', label: 'Knocker', sourceMaterialNames: ['hd_knocker'] }
export function getDoorMaterialRegions(design: DoorDesign) {
  if (design.garage) return garageDoorMaterialRegions
  return [...doorMaterialRegions, ...(design.letterbox ? [letterboxRegion] : []), ...(design.knocker ? [knockerRegion] : [])]
}
export const doorRenderMaterialRegions = [...doorMaterialRegions, letterboxRegion, knockerRegion,
  { id: 'hd_door_fittings', label: 'Hinges and fittings', sourceMaterialNames: ['hd_door_fittings'] }]

export function getDoorMaterialIds(design: DoorDesign, overrides?: Record<string, string>) {
  const leaf = overrides?.hd_oak ?? design.oakMaterialId
  const frame = overrides?.hd_frame ?? (design.frameMaterialId === undefined ? leaf : design.frameMaterialId)
  const handle = overrides?.hd_handle ?? design.handleMaterialId
  // Older placed doors used one hardware override for every fitting.
  const fittings = overrides?.hd_door_fittings ?? overrides?.hd_handle
  const letterbox = design.letterbox && (design.letterbox.materialId ?? fittings)
  const knocker = design.knocker && (design.knocker.materialId ?? fittings)
  return { ...(leaf && { hd_oak: leaf }), ...(frame && { hd_frame: frame }), ...(handle && { hd_handle: handle }),
    ...(fittings && { hd_door_fittings: fittings }), ...(letterbox && { hd_letterbox: letterbox }),
    ...(knocker && { hd_knocker: knocker }), ...overrides }
}

/** A shared setting replaces only its own axis of any previously authored panel mapping. */
export function getDoorPanelTextureValue(design: DoorDesign, key: keyof MaterialTextureTransform) {
  const fallback = key === 'textureScale' ? 1 : 0
  const shared = design.panelTexture?.[key]
  if (shared !== undefined) return shared
  const first = design.panels[0]?.[key] ?? fallback
  return design.panels.every(panel => (panel[key] ?? fallback) === first) ? first : undefined
}

function validDoorTexture(transform: MaterialTextureTransform | undefined) {
  if (transform === undefined) return true
  if (!transform || typeof transform !== 'object' || Array.isArray(transform)) return false
  const { textureScale, textureRotation } = transform
  return (textureScale === undefined || (Number.isFinite(textureScale) &&
    textureScale >= doorTextureScale.min && textureScale <= doorTextureScale.max)) &&
    (textureRotation === undefined || Number.isFinite(textureRotation))
}

export function getDoorOpeningSize(design: DoorDesign) {
  if (design.garage) return { width: design.width, height: design.height }
  const count = getDoorPanelCount(design)
  return { width: design.width * count + 2 * design.jambWidth + .006 + (count - 1) * .004,
    height: design.height + design.jambWidth + .012 }
}

export function isPatioDoorDesign(design: DoorDesign) {
  return design.type === 'patio' || design.type === 'french' ||
    design.type === 'bifold' || design.type === 'sliding'
}

function getDoorFrameDepth(design: DoorDesign) {
  return .1 + design.frameProjection * 2
}

export function getFittedPatioDoorFrameDepth(design: DoorDesign, wallThickness: number, depthScale: number) {
  return Math.min(getDoorFrameDepth(design) * depthScale, Math.max(.001, wallThickness - .002))
}

export function getDoorHandleHeight(design: DoorDesign) {
  return design.handleHeight ?? (DOOR_LEAF_FLOOR_GAP + Math.min(1, design.height * .53))
}

export function isDoorKnob(style: DoorHandleStyle | undefined) {
  return style === 'round-knob' || style === 'octagonal-knob' || style === 'decorative-knob'
}

export function doorHandleEdgeClearance(style: DoorHandleStyle | undefined) {
  return style === 'backplate-lever' || style === 'round-knob' || style === 'rosette-lever' ? .09 : .05
}

export function getDoorHandleHeightBounds(design: DoorDesign) {
  const clearance = design.type === 'sliding' ? .05 : doorHandleEdgeClearance(design.handleStyle)
  return { min: clearance, max: design.height - clearance }
}

export function normalizeDoorAngles(angles?: unknown): DoorAngles {
  return [0, 1].map(index => {
    const angle: unknown = Array.isArray(angles) ? angles[index] : undefined
    return typeof angle === 'number' && Number.isFinite(angle) ? Math.max(0, Math.min(DOOR_MAX_ANGLE, angle)) : 0
  }) as DoorAngles
}

export function getDoorHingeSide(design: DoorDesign, index: number): -1 | 1 {
  return design.leafCount === 2 ? index === 0 ? -1 : 1 : design.handing === 'left' ? -1 : 1
}

export function getDoorSwingSign(design: DoorDesign, index: number) {
  return getDoorHingeSide(design, index) * (design.swing === 'front' ? 1 : -1)
}

export function validateDoorDesign(value: unknown) {
  if (!value || typeof value !== 'object') return 'A door design is required.'
  const design = value as DoorDesign
  if (design.garage !== undefined) {
    const options = design.garage
    if (!options || !['smooth', 'ribbed'].includes(options.style) ||
      !Number.isInteger(options.sections) || options.sections < 3 || options.sections > 8 ||
      !/^#[0-9a-f]{6}$/i.test(options.finish)) return 'Choose a valid garage door style, section count and finish.'
    for (const { key, label, min, max } of [...garageDoorDimensions,
      { key: 'thickness', label: 'Panel depth', min: .03, max: .08 } as const,
      { key: 'jambWidth', label: 'Surround width', min: .035, max: .15 } as const]) {
      if (!Number.isFinite(design[key]) || design[key] < min || design[key] > max) {
        return `${label} must be between ${Math.round(min * 1000)} and ${Math.round(max * 1000)} mm.`
      }
    }
    return null
  }
  if (design.type !== undefined && !Object.hasOwn(doorTypes, design.type)) return 'Choose a valid door type.'
  if (design.type === 'bifold' && (design.leafCount !== 1 || !Number.isInteger(getDoorPanelCount(design)) ||
    getDoorPanelCount(design) < 2 || getDoorPanelCount(design) > 6)) return 'Choose between two and six folding panels.'
  if ((design.type === 'french' || design.type === 'sliding') && design.leafCount !== 2) return 'Choose two leaves for this patio door.'
  if (design.stableSplit !== undefined && (design.type !== 'back' || design.leafCount !== 1 ||
    !Number.isFinite(design.stableSplit) || design.stableSplit < .5 || design.stableSplit > design.height - .4))
    return 'Place the stable split at least 500 mm above the leaf bottom and 400 mm below its top.'
  for (const fitting of [design.letterbox, design.knocker]) {
    if (fitting === undefined) continue
    const halfWidth = fitting === design.letterbox ? .15 : .052
    if (!fitting || !Number.isFinite(fitting.center) || !Number.isFinite(fitting.height) ||
      Math.min(fitting.center, 1 - fitting.center) * design.width < halfWidth ||
      fitting.height < .1 || fitting.height > design.height - .1) return 'Keep exterior hardware within the door.'
    if (fitting.materialId !== undefined && (typeof fitting.materialId !== 'string' || !fitting.materialId.trim()))
      return 'Choose a valid fitting material.'
  }
  if (design.knocker && !['ring', 'urn'].includes(design.knocker.style)) return 'Choose a valid knocker.'
  for (const field of doorDimensionFields) {
    const { key, label } = field
    const { min, max } = key === 'width' ? getDoorWidthRange(design) : field
    if (!Number.isFinite(design[key]) || design[key] < min || design[key] > max) {
      return `${label} must be between ${Math.round(min * 1000)} and ${Math.round(max * 1000)} mm.`
    }
  }
  if ((design.leafCount !== 1 && design.leafCount !== 2) ||
    (design.handing !== 'left' && design.handing !== 'right') || (design.swing !== 'front' && design.swing !== 'back') ||
    !Object.hasOwn(doorStyles, design.style) || !Object.hasOwn(kitchenHandleFinishes, design.handleFinish)) return 'Choose valid door options.'
  if (design.oakMaterialId !== undefined && (typeof design.oakMaterialId !== 'string' || !design.oakMaterialId.trim())) return 'Choose a valid door finish.'
  if (design.frameMaterialId != null && (typeof design.frameMaterialId !== 'string' || !design.frameMaterialId.trim())) return 'Choose a valid frame finish.'
  if (design.handleMaterialId !== undefined && (typeof design.handleMaterialId !== 'string' || !design.handleMaterialId.trim())) return 'Choose a valid handle material.'
  if (design.frameProfile !== undefined && !Object.hasOwn(doorFrameProfiles, design.frameProfile)) return 'Choose a valid frame profile.'
  if (design.panelDetail !== undefined && !Object.hasOwn(doorPanelDetails, design.panelDetail)) return 'Choose a valid panel detail.'
  for (const style of [design.handleStyle, design.upperHandleStyle]) {
    if (style !== undefined && !Object.hasOwn(doorHandleStyles, style)) return 'Choose a valid handle style.'
  }
  if (design.handlePosition !== undefined && design.handlePosition !== 'latch' && design.handlePosition !== 'centre') return 'Choose a valid handle position.'
  if (design.handleHeight !== undefined) {
    const { min, max } = getDoorHandleHeightBounds(design)
    if (!Number.isFinite(design.handleHeight) || design.handleHeight < min || design.handleHeight > max) {
      return `Handle height must be between ${Math.round(min * 1000)} and ${Math.round(max * 1000)} mm.`
    }
  }
  if (design.grooveColor !== undefined && (typeof design.grooveColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(design.grooveColor))) {
    return 'Choose a valid plank groove colour.'
  }
  if (!validDoorTexture(design.leafTexture) || !validDoorTexture(design.panelTexture)) return 'Choose a valid door texture scale and rotation.'
  if (!Array.isArray(design.panels) || design.panels.length > 16) return 'Use up to 16 panels per leaf.'
  for (const panel of design.panels) {
    if (!panel || ![panel.left, panel.bottom, panel.width, panel.height].every(Number.isFinite) ||
      panel.left < .01 - 1e-8 || panel.bottom < .01 - 1e-8 || panel.left + panel.width > .99 + 1e-8 || panel.bottom + panel.height > .99 + 1e-8 ||
      panel.width * design.width < minPanelSize || panel.height * design.height < minPanelSize) return 'Each panel needs at least 25 mm in both directions and must stay inside the leaf.'
    if (!validDoorTexture(panel)) return 'Choose a valid panel texture scale and rotation.'
    if (panel.shape !== undefined && !Object.hasOwn(doorPanelShapes, panel.shape)) return 'Choose a valid panel shape.'
    if (panel.glazingGrid !== undefined && (!panel.glazingGrid ||
      ![panel.glazingGrid.columns, panel.glazingGrid.rows].every(count =>
        Number.isInteger(count) && count >= 1 && count <= DOOR_GLAZING_MAX_PANES_PER_AXIS))) {
      return `Choose 1 to ${DOOR_GLAZING_MAX_PANES_PER_AXIS} rows and columns for the glazing.`
    }
    if (design.stableSplit !== undefined && panel.bottom * design.height < design.stableSplit + STABLE_DOOR_HALF_GAP &&
      (panel.bottom + panel.height) * design.height > design.stableSplit - STABLE_DOOR_HALF_GAP) return 'Move panels clear of the stable split.'
  }
  if (design.panels.some((a, index) => design.panels.slice(index + 1).some(b =>
    a.left < b.left + b.width - 1e-6 && b.left < a.left + a.width - 1e-6 &&
    a.bottom < b.bottom + b.height - 1e-6 && b.bottom < a.bottom + a.height - 1e-6))) return 'Panels must fit without overlapping.'
  return null
}

export function doorDefinition(id: string, name: string, design: DoorDesign,
  mount: 'interior-door' | 'exterior-door' | 'patio-door' = 'interior-door'): ModelDefinition {
  const error = validateDoorDesign(design)
  if (error) throw new Error(error)
  const opening = getDoorOpeningSize(design)
  if (design.type) mount = design.type === 'interior' ? 'interior-door' :
    design.type === 'front' || design.type === 'back' ? 'exterior-door' : 'patio-door'
  if (design.garage) {
    const depth = design.thickness
    return { id, name: name.trim() || 'Garage door', category: 'My doors', objectType: 'exterior-door', wallMount: 'exterior-door',
      shape: 'box', color: design.garage.finish, width: opening.width, depth, height: opening.height,
      openingWidth: opening.width, doorLeafCount: 1, doorDesign: structuredClone(design),
      localBounds: { minX: -opening.width / 2, maxX: opening.width / 2, minZ: -depth / 2, maxZ: depth / 2 },
      tags: ['garage', 'sectional', design.garage.style], materialRegions: garageDoorMaterialRegions }
  }
  const width = opening.width + (mount === 'patio-door' ? 0 : DOOR_CASING_WIDTH * 2)
  const depth = getDoorFrameDepth(design)
  return { id, name: name.trim() || 'Oak door', category: 'My doors', objectType: mount,
    wallMount: mount, shape: 'box', color: '#c99e68', width, depth, height: opening.height,
    openingWidth: opening.width, doorLeafCount: design.leafCount, doorDesign: structuredClone(design),
    localBounds: { minX: -width / 2, maxX: width / 2, minZ: -depth / 2, maxZ: depth / 2 },
    tags: ['oak', doorStyles[design.style].toLowerCase(), ...(design.type ? [doorTypes[design.type]] : [])], materialRegions: getDoorMaterialRegions(design),
  }
}
