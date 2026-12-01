import { createDoorDesign, createGarageDoorDesign, doorDefinition, doorPresetPanels, validateDoorDesign } from '../doorDesign.ts'
import type { ModelDefinition } from '../models/modelLibrary.ts'
import { createWindowDesign, validateWindowDesign, windowDefinition, windowPreset } from '../windowDesign.ts'
import type { WallKind } from '../types.ts'
import type { TracedOpeningType } from './floorPlanTrace.ts'
import { BIFOLD_DOOR_MODELS } from './modelVariants.ts'

const prefix = 'import-opening-preset-'
export const isFloorPlanImportModel = (id: string) => id.startsWith(prefix)

export function floorPlanOpeningDefaults(importId: string, models: ReadonlyMap<string, ModelDefinition>) {
  const frame = { ...createDoorDesign(), style: 'raised' as const, panels: doorPresetPanels('raised') }
  const interior = [1, 2].flatMap(leafCount => [610, 686, 762, 838].map(width =>
    doorDefinition(`${prefix}${importId}-interior-${leafCount}-${width}`,
      `Imported ${leafCount === 1 ? 'interior' : 'double interior'} door · ${width} mm leaf`,
      { ...frame, width: width / 1000, leafCount: leafCount === 1 ? 1 : 2 })))
  const exterior = [762, 838].map(width =>
    doorDefinition(`${prefix}${importId}-entrance-${width}`, `Imported entrance door · ${width} mm leaf`,
      { ...frame, width: width / 1000 }, 'exterior-door'))
  const patio = models.get('patio-doors')
  const garage = [2400, 2700, 3000, 4800, 5000, 5400, 6000].map(width =>
    doorDefinition(`${prefix}${importId}-garage-${width}`, `Imported garage door · ${width} mm`, createGarageDoorDesign(width / 1000)))
  const windows = [600, 900, 1200, 1500, 1800, 2400].map(width => {
    const design = { ...createWindowDesign(), width: width / 1000, height: width === 600 ? .6 : 1.2 }
    const panes = width < 1200 ? 1 : width < 1800 ? 2 : 3
    return windowDefinition(`${prefix}${importId}-window-${width}`, `Imported window · ${width} × ${design.height * 1000} mm`,
      { ...design, layout: windowPreset(design, panes) })
  })
  return { interior, exterior, patio, bifold: models.get(BIFOLD_DOOR_MODELS.closed), windows, garage }
}

export const cutoutWidth = (model: ModelDefinition) => model.openingWidth ?? model.width

export function matchingFloorPlanOpenings(defaults: ReturnType<typeof floorPlanOpeningDefaults>, wall: WallKind, opening: TracedOpeningType, measuredWidth: number) {
  let candidates: ModelDefinition[]
  if (opening.kind === 'window') candidates = defaults.windows
  else if (opening.doorStyle === 'garage') candidates = wall === 'external' ? defaults.garage : []
  else if (wall === 'internal') candidates = defaults.interior.filter(model => opening.doorLeaves == null || model.doorLeafCount === opening.doorLeaves)
  else if (opening.doorStyle === 'patio') candidates = [defaults.patio, defaults.bifold].filter(model => model !== undefined)
  else candidates = [
    ...(opening.doorLeaves === 2 ? [] : defaults.exterior),
    ...(opening.doorLeaves !== 1 && defaults.patio ? [defaults.patio] : []),
  ]
  const tolerance = opening.kind === 'window' ? .15 : .1
  const difference = (model: ModelDefinition) => Math.abs(cutoutWidth(model) - measuredWidth)
  return candidates.filter(model => difference(model) <= tolerance + 1e-6).sort((a, b) => difference(a) - difference(b))
}

/** Create geometry at the cutout dimensions. Frame and hardware dimensions remain physical. */
export function sizedFloorPlanOpening(id: string, type: TracedOpeningType, width: number, height: number) {
  const modelId = prefix + id
  const widthMm = Math.round(width * 1000), heightMm = Math.round(height * 1000)
  if (type.doorStyle === 'garage') {
    const design = createGarageDoorDesign(width, height)
    if (!validateDoorDesign(design)) return doorDefinition(modelId, `Imported garage door · ${widthMm} mm`, design)
  } else if (type.kind === 'window' || type.doorStyle === 'patio') {
    const bifold = type.doorStyle === 'patio'
    if (bifold && (width < 1.4 || width > 6.5 || height < 1.65 || height > 3.3)) return
    const design = { ...createWindowDesign(), width, height, ...(bifold && { bifold: true as const }) }
    const panes = bifold ? Math.max(3, Math.round(width / .8)) : Math.max(1, Math.min(4, Math.round(width / .7)))
    design.layout = windowPreset(design, panes)
    if (!validateWindowDesign(design)) {
      return windowDefinition(modelId, `Imported ${bifold ? 'bifold door' : 'window'} · ${widthMm} × ${heightMm} mm`, design)
    }
  }
}
