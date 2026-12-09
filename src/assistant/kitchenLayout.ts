import { createKitchenUnitFromTemplate, kitchenUnitTemplates, type KitchenStyle } from '../kitchenUnitTemplates.ts'
import { kitchenUnitDefinition, type KitchenUnitDesign } from '../kitchenUnitDesign.ts'
import { fitWallMountedObject, getWallMountedObjectDisplayPoint } from '../modelPlacement.ts'
import type { ModelDefinition } from '../models/modelLibrary.ts'
import { getModelHorizontalBounds, getStairOpeningPolygon, getStairSlabOpenings } from '../stairSlabOpenings.ts'
import type { FloorLevel, PlacedModel, Point, Wall } from '../types.ts'
import { buildWallTopology, type DetectedRoom, type WallTopology } from '../wallTopology.ts'
import { area, bounds, covers, difference, distance, edges, intersection, pointInPolygon, polygon, projection, rectangle,
  transformedFrame, union, type Bounds } from './planGeometry.ts'
import type { DesignOption } from './proposal.ts'
import { kitchenCabinetSettings, kitchenLayoutShapes, validKitchenRunLayout, type KitchenCabinetSettings, type KitchenLayoutRequirements, type KitchenLayoutShape,
  type KitchenPlanningWall, type KitchenRunLayout } from './kitchenAi.ts'

export type KitchenLayoutPreferences = KitchenLayoutRequirements
export type KitchenZoneSketch = { drawing: boolean; boxes: Bounds[]; roomSignature?: string }
export type KitchenAreaRegion = { index: number; box: Bounds }
export type KitchenAreaOverlay = {
  floorId: string
  active: boolean
  marking: boolean
  rooms: Array<{ id: string; outline: Point[] }>
  roomId: string | undefined
  regions: KitchenAreaRegion[]
  selectedRuns: number[]
  onSelectRoom: (id: string) => void
  onToggleRun: (index: number) => void
}

export function kitchenAreaRegions(boxes: Bounds[]): KitchenAreaRegion[] {
  const regions: KitchenAreaRegion[] = []
  // Keep a single click target where neighbouring runs meet.
  for (const [index, candidate] of boxes.entries()) {
    let pieces = [candidate]
    for (const { box } of regions) {
      pieces = pieces.flatMap(piece => {
        const minX = Math.max(piece.minX, box.minX), maxX = Math.min(piece.maxX, box.maxX)
        const minY = Math.max(piece.minY, box.minY), maxY = Math.min(piece.maxY, box.maxY)
        if (minX >= maxX || minY >= maxY) return [piece]
        return [
          { ...piece, maxX: minX },
          { ...piece, minX: maxX },
          { minX, maxX, minY: piece.minY, maxY: minY },
          { minX, maxX, minY: maxY, maxY: piece.maxY },
        // Don't expose the thin slivers left where cabinet boxes cross a wall face.
        ].filter(part => part.maxX - part.minX > .025 && part.maxY - part.minY > .025)
      })
    }
    regions.push(...pieces.map(box => ({ index, box })))
  }
  return regions
}

const underWindowPhrase = /\b(?:under(?:neath)?|beneath|below)\s+(?:[\w-]+\s+){0,5}windows?\b/i
const pairedPantries = /\b(?:two|2|a pair of)\s+(?:tall\s+(?:pantry\s+)?(?:units?|cabinets?|cupboards?)|(?:tall\s+)?pantr(?:y(?: units?)?|ies))\b/i
const flankKitchen = /\b(?:each|either|both|opposite)\s+(?:ends?|sides?)\b|\b(?:frame|bookend)\b/i
const balancedTallUnits = /\b(?:balanced|matching|symmetrical)\s+tall\s+(?:pantr(?:y|ies)|units?|cabinets?|cupboards?)\b/i
const kitchenZones = /\b(?:kitchen|cabinet)\s+zones?\b/i
const fillKitchenSpace = /\b(?:use|fill|maximi[sz]e|make use of)\s+(?:(?:all\s+)?(?:the\s+)?available\s+(?:space|(?:(?:kitchen|cabinet)\s+)?zones?)|all\s+(?:the\s+)?space|(?:both|all)\s+(?:the\s+)?(?:(?:marked|kitchen|cabinet)\s+)?zones?)\b/i
const useBothWalls = /\b(?:along|use|on|cover)\s+(?:both|two)\s+(?:available\s+|marked\s+|cabinet\s+|adjacent\s+)?walls?\b/i
const wallCabinets = /\b(?:wall(?:[ -]mounted)?|upper|overhead|eye[- ]level(?:\s+wall)?)\s+(?:units?|cabinets?|cupboards?)\b/i
const omitWallCabinets = /\b(?:no|without|skip|omit|avoid)\s+(?:(?:the|any)\s+)?(?:eye[- ]level\s+)?(?:wall|uppers?|overhead)\b|\bbase (?:cabinets|units) only\b/i
const tallCabinets = /\b(?:(?:tall|full[- ]height)\s+(?:units?|cabinets?|cupboards?|pantr(?:y|ies))|pantr(?:y|ies))\b/i
const baseAndWallCabinets = /\bbase(?:\s+(?:units?|cabinets?|cupboards?))?\s+(?:and|&)\s+(?:eye[- ]level\s+)?(?:wall|upper|overhead)\s+(?:units?|cabinets?|cupboards?)\b/i
const uppersOnAllRuns = /\b(?:wall[ -]mounted|wall|upper|overhead)\s+(?:units?|cabinets?|cupboards?)\b[^.!?;]{0,55}\b(?:(?:on|along|across|for|above)\s+(?:both|all|each|every)\s+(?:available\s+|marked\s+|cabinet\s+)?(?:walls?|runs?|sides?)|where(?:ver)?\s+(?:possible|practical|they\s+fit|space\s+allows))\b/i
export const pantryFitIssue = 'I couldn’t fit a tall pantry at each end while keeping the worktop and openings clear.'
export const bothWallsFitIssue = 'I couldn’t fit connected or facing cabinet runs on both walls with the current zones and clearances.'

export function isKitchenLayoutRequest(prompt: string) {
  if (/\b(?:bedrooms?|storeys?|whole house|floor plan|upstairs and downstairs)\b|\b(?:add|design|plan|build)\s+(?:(?:an?|the)\s+)?extension\b/i.test(prompt)) return false
  return /\b(?:cabinets?|cupboards?|kitchen units?)\b/i.test(prompt) ||
    (kitchenZones.test(prompt) && /\b(?:use|fill|design|plan|fit|lay\s*out|create|build|furnish|add)\b/i.test(prompt)) ||
    (underWindowPhrase.test(prompt) && /\b(?:units?|worktops?|countertops?|counters?)\b/i.test(prompt)) ||
    /\b(?:design|redesign|plan|fit|refit|lay out|furnish|create|generate|build|make|add|put|place|position|want|need)(?:\s+(?:a|an|the|my|our|this|me|us|new|straight|galley|[lu][-\s‐-—]?shap(?:e|ed)))*\s+kitchen\b/i.test(prompt) ||
    /\bkitchen\s+(?:at|in|next to|by|under|near|along)\b/i.test(prompt)
}

export function requestedKitchenFloor(prompt: string, floors: FloorLevel[]) {
  const lowerPrompt = prompt.toLowerCase()
  const named = [...floors].sort((a, b) => b.name.length - a.name.length).find(floor => {
    const name = floor.name.trim().toLowerCase()
    return name && (lowerPrompt.includes(`on ${name}`) || lowerPrompt.includes(`on the ${name}`) ||
      lowerPrompt.includes(`in ${name}`) || lowerPrompt.includes(`in the ${name}`))
  })
  if (named) return named
  const level = /\bfloor\s+(\d+)\b/i.exec(prompt)
  if (!level && !/\bground floor\b/i.test(prompt)) return undefined
  return [...floors].sort((a, b) => a.elevation - b.elevation)[level ? Number(level[1]) : 0]
}

export function kitchenLayoutPreferences(prompt: string): KitchenLayoutPreferences {
  const windowRequest = underWindowPhrase.exec(prompt)
  const windowLeadIn = windowRequest ? prompt.slice(0, windowRequest.index).split(/[.;,]|\b(?:and|but|then)\b/i).at(-1) ?? '' : ''
  const tallRequested = /\b(?:no|without|skip|omit|avoid)\s+(?:(?:a|the|any)\s+)?(?:tall|full[- ]height|pantr(?:y|ies))\b|\bbase (?:cabinets|units) only\b/i.test(prompt)
    ? false : tallCabinets.test(prompt) ? true : baseAndWallCabinets.test(prompt) ? false : undefined
  const tall = tallRequested ?? true
  const uppersRequested = omitWallCabinets.test(prompt) ? false : wallCabinets.test(prompt) ? true : undefined
  const uppers = uppersRequested ?? true
  const underWindowRequested = windowRequest ? !/\b(?:no|without|avoid|never|don't|don’t|do not)\b/i.test(windowLeadIn) : undefined
  return {
    shape: /\bu[-\s‐-—]?shap(?:e|ed)\b/i.test(prompt) ? 'u-shaped'
      : /\bl[-\s‐-—]?shap(?:e|ed)\b/i.test(prompt) ? 'l-shaped'
      : /\b(?:galley|two (?:facing|parallel|opposing) runs)\b/i.test(prompt) ? 'galley'
      : /\b(?:straight|single[- ]wall|one wall)\b/i.test(prompt) ? 'straight' : 'auto',
    tall,
    ...(tallRequested !== undefined && { tallRequested }),
    uppers,
    ...(uppersRequested !== undefined && { uppersRequested }),
    ...(uppers && (uppersOnAllRuns.test(prompt) || uppersRequested && /\beye[- ]level\b/i.test(prompt)) && { uppersOnAllRuns: true }),
    underWindow: underWindowRequested ?? false,
    ...(underWindowRequested !== undefined && { underWindowRequested }),
    ...(tall && flankKitchen.test(prompt) && (pairedPantries.test(prompt) ||
      /\b(?:tall\s+(?:pantry|unit|cabinet|cupboard)|pantr(?:y|ies))\b/i.test(prompt) && /\b(?:each|both)\s+ends?\b/i.test(prompt)) && { pantriesAtEnds: true }),
    ...(tall && balancedTallUnits.test(prompt) && { balancedTall: true }),
    ...(useBothWalls.test(prompt) ? { twoWalls: true, fillSpace: true } : fillKitchenSpace.test(prompt) && { fillSpace: true }),
  }
}

export function resolveKitchenPreferences(brief: KitchenLayoutPreferences, cabinetSettings: KitchenCabinetSettings,
  overrides: Partial<KitchenLayoutPreferences>, markedAreas = false) {
  const preferences = { ...brief }
  for (const key of kitchenCabinetSettings) {
    const setting = cabinetSettings[key]
    if (typeof setting === 'boolean') preferences[key] = setting
  }
  if (brief.balancedTall && !brief.pantriesAtEnds) delete preferences.pantriesAtEnds
  if (brief.pantriesAtEnds || preferences.pantriesAtEnds) {
    preferences.pantriesAtEnds = true
    preferences.tall = true
  }
  if (brief.fillSpace) preferences.fillSpace = true
  if (brief.balancedTall) {
    preferences.balancedTall = true
    preferences.tall = true
  }
  if (brief.uppersOnAllRuns || preferences.uppersOnAllRuns) {
    preferences.uppers = true
    preferences.uppersOnAllRuns = true
  }
  if (brief.uppersRequested !== undefined) preferences.uppers = brief.uppersRequested
  if (brief.tallRequested !== undefined) preferences.tall = brief.tallRequested
  if (brief.underWindowRequested !== undefined) preferences.underWindow = brief.underWindowRequested
  Object.assign(preferences, overrides)
  if (!preferences.tall) {
    delete preferences.pantriesAtEnds
    delete preferences.balancedTall
  }
  if (!preferences.uppers) delete preferences.uppersOnAllRuns
  else if (markedAreas) preferences.uppersOnAllRuns = true
  if (overrides.shape === 'straight' || overrides.shape === 'u-shaped') delete preferences.twoWalls
  return preferences
}

type Span = { start: number; end: number }
type Run = Span & { wall: Wall; side: -1 | 1; face: number; angle: number; frame: ReturnType<typeof transformedFrame> }
type Band = { bottom: number; top: number }
type WindowSpan = Span & { run: Run; bottom: number }
type Obstacle = Band & { outline: Point[]; blocksAisle?: boolean }
type Cabinet = {
  template: string; width: number; run: Run; x: number
  filler?: KitchenUnitDesign['endFiller']; wallCorner?: 'blind-left' | 'blind-right'
} & Obstacle
type Layout = { shape: KitchenLayoutShape; main: Run; cabinets: Cabinet[]; aisle?: number }
type RunRange = { run: Run; span: Span }

const endAllowance = .02
const aisleDepth = .95
const wallBottom = 1.4
const templates = new Map(kitchenUnitTemplates.map(template => [template.id, template]))
const baseDepth = (templates.get('base-single')!.depth + 25) / 1000
const baseHeight = templates.get('base-single')!.height / 1000
const openingClearance = .025
const upperDepth = templates.get('wall-single')!.depth / 1000
const upperBand = { bottom: wallBottom, top: wallBottom + templates.get('wall-single')!.height / 1000 }
const upperCornerFiller = .05
const upperHandleProjection = .03
const cornerSeam = .001
const kitchenTitles: Record<KitchenLayoutShape, string> = {
  straight: 'Straight kitchen', 'l-shaped': 'L-shaped kitchen', galley: 'Galley kitchen', 'u-shaped': 'U-shaped kitchen',
  separate: 'Kitchen with separate runs',
}

export function kitchenZoneAtWall(room: Point[], point: Point, reach: number): Bounds | undefined {
  const wall = edges(room).map(([start, end]) => ({ start, end, ...projection(point, start, end) }))
    .filter(edge => edge.length >= .3 && edge.gap <= reach)
    .sort((a, b) => a.gap - b.gap)[0]
  if (!wall) return
  const { start, end } = wall
  const horizontal = Math.abs(start.y - end.y) < .003
  if (!horizontal && Math.abs(start.x - end.x) >= .003) return
  const middle = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  const normal = horizontal ? { x: 0, y: 1 } : { x: 1, y: 0 }
  const offset = (point: Point, depth: number) => ({ x: point.x + normal.x * depth, y: point.y + normal.y * depth })
  const direction = pointInPolygon(offset(middle, .03), room) ? 1 : -1
  if (!pointInPolygon(offset(middle, .03 * direction), room)) return
  const depth = direction * (baseDepth + .1)
  // Include the wall face and enough depth for a standard cabinet and its worktop.
  return bounds([offset(start, -.02 * direction), offset(end, -.02 * direction), offset(start, depth), offset(end, depth)])
}

function wallRuns(room: DetectedRoom, topology: WallTopology, ceilingHeight: number) {
  return edges(room.polygon).flatMap(([a, b]) => [...topology.renderedWallsById.values()].flatMap(({ wall }) => {
    const length = distance(wall.start, wall.end)
    if (length < .3) return []
    const angle = Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x)
    const frame = transformedFrame(angle)
    const start = frame.local(wall.start)
    const first = frame.local(a), last = frame.local(b)
    const side = first.y > start.y ? 1 : -1
    const face = start.y + side * (wall.thickness / 2 + .001)
    if (Math.abs(first.y - face) > .012 || Math.abs(last.y - face) > .012) return []
    const from = Math.max(start.x, Math.min(first.x, last.x))
    const to = Math.min(start.x + length, Math.max(first.x, last.x))
    const host = { ...wall, height: Math.min(wall.height, ceilingHeight) }
    return to - from > .3 ? [{ start: from, end: to, wall: host, side, face, angle, frame } satisfies Run] : []
  }))
}

function strip(run: Run, start: number, end: number, depth: number) {
  return [
    { x: start, y: run.face }, { x: end, y: run.face },
    { x: end, y: run.face + run.side * depth }, { x: start, y: run.face + run.side * depth },
  ].map(run.frame.world)
}

function roomWindows(runs: Run[], definitions: ReadonlyMap<string, ModelDefinition>) {
  return runs.flatMap(run => {
    const origin = run.frame.local(run.wall.start).x
    return (run.wall.openings ?? []).flatMap(opening => {
      if (![opening.center, opening.width, opening.bottom].every(Number.isFinite) || opening.width <= 0) return []
      const mount = definitions.get(opening.modelId)?.wallMount
      if (mount ? mount !== 'window' : opening.bottom <= .05) return []
      const center = origin + opening.center
      const start = center - opening.width / 2
      const end = center + opening.width / 2
      return end > run.start && start < run.end ? [{ run, start, end, bottom: opening.bottom } satisfies WindowSpan] : []
    })
  })
}

function openingObstacles(topology: WallTopology) {
  return [...topology.renderedWallsById.values()].flatMap(({ wall }) => {
    const frame = transformedFrame(Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x))
    const start = frame.local(wall.start)
    return (wall.openings ?? []).map(opening => {
      const door = opening.bottom <= .05
      const halfWidth = opening.width / 2 + (door ? .15 : .035)
      const depth = wall.thickness / 2 + (door ? Math.max(aisleDepth, opening.width) : .12)
      const center = start.x + opening.center
      return { bottom: opening.bottom, top: door ? Infinity : opening.bottom + opening.height + .04,
        outline: [
          { x: center - halfWidth, y: start.y - depth }, { x: center + halfWidth, y: start.y - depth },
          { x: center + halfWidth, y: start.y + depth }, { x: center - halfWidth, y: start.y + depth },
        ].map(frame.world),
      } satisfies Obstacle
    })
  })
}

function modelObstacles(floor: FloorLevel, definitions: ReadonlyMap<string, ModelDefinition>, topology: WallTopology) {
  return floor.models.flatMap(model => {
    const definition = definitions.get(model.modelId)
    // Light emitters only have editor markers. Their dimensions do not describe a solid object.
    if (!definition || definition.isLight || definition.wallMount || definition.roofMount ||
      definition.placement === 'ceiling-mounted') return []
    const wall = model.wallAttachment && topology.renderedWallsById.get(model.wallAttachment.wallId)?.wall
    const size = getModelHorizontalBounds(definition)
    const legacyDepth = definition.kitchenUnitDesign && !model.kitchenUnitOrigin ? definition.depth / 2 : 0
    const localBounds = size && { ...size, minZ: size.minZ - legacyDepth, maxZ: size.maxZ - legacyDepth }
    const attachment = model.wallAttachment
    const position = wall && attachment ? getWallMountedObjectDisplayPoint(wall, attachment,
      (model.flipped ? -(localBounds?.maxZ ?? definition.depth / 2) : localBounds?.minZ ?? -definition.depth / 2) *
      model.scale * (model.depthScale ?? 1)) : model.position
    const bottom = wall ? model.height ?? (definition.kitchenUnitDesign ? wallBottom : Math.max(0, 1.45 - definition.height / 2))
      : definition.placement === 'any-surface' ? model.height ?? 0 : 0
    return [{ bottom, top: bottom + definition.height * model.scale, blocksAisle: bottom < .9,
      outline: getStairOpeningPolygon(position, model.rotation + (model.flipped ? Math.PI : 0),
        definition.width, definition.depth, model.scale, localBounds, model.widthScale, model.depthScale, model.mirrored),
    } satisfies Obstacle]
  })
}

function kitchenObstacles(floor: FloorLevel, floors: FloorLevel[], definitions: ReadonlyMap<string, ModelDefinition>, topology: WallTopology) {
  const lower = floors.filter(level => level.elevation < floor.elevation).sort((a, b) => b.elevation - a.elevation)[0]
  const stairs = lower ? getStairSlabOpenings(lower, floor, floors, definitions)
    .map(outline => ({ outline, top: Infinity, bottom: 0, blocksAisle: true })) : []
  return [...openingObstacles(topology), ...modelObstacles(floor, definitions, topology), ...stairs]
}

function availableSpans(run: Run, range: Span, band: Band, depth: number, obstacles: Obstacle[], aisle = 0) {
  if (range.end - range.start < .299 || band.top > run.wall.height + .001) return []
  const blocked = obstacles.flatMap(obstacle => {
    if (obstacle.bottom >= band.top + openingClearance || obstacle.top <= band.bottom - openingClearance) return []
    const reach = depth + (obstacle.blocksAisle ? aisle : 0)
    const clipped = intersection(polygon(obstacle.outline.map(run.frame.local)),
      rectangle(range.start, Math.min(run.face, run.face + reach * run.side),
        range.end, Math.max(run.face, run.face + reach * run.side)))
    return clipped.filter(shape => area([shape]) > .00001).map(([outer]) => {
      const box = bounds(outer.map(([x, y]) => ({ x, y })))
      return { start: box.minX - endAllowance, end: box.maxX + endAllowance }
    })
  })
  return subtractSpans(range, blocked)
}

function subtractSpans(range: Span, blocked: Span[]) {
  let start = range.start
  const free: Span[] = []
  for (const block of blocked.sort((a, b) => a.start - b.start)) {
    if (block.start - start >= .299) free.push({ start, end: block.start })
    start = Math.max(start, block.end)
  }
  if (range.end - start >= .299) free.push({ start, end: range.end })
  return free
}

function cabinet(run: Run, x: number, template: string, width: number): Cabinet {
  const preset = templates.get(template)!
  const bottom = preset.group === 'wall' ? wallBottom : 0
  const depth = preset.group === 'wall' ? upperDepth : preset.group === 'tall' ? preset.depth / 1000 : baseDepth
  return { run, x, template, width, bottom, top: bottom + preset.height / 1000,
    outline: strip(run, x - width / 2000, x + width / 2000, depth) }
}

// Pack standard 50 mm increments, preferring fewer cabinets at the same total width.
function packRoom(span: Span, run: Run, fromStart: boolean, upper = false) {
  const single = templates.get(upper ? 'wall-single' : 'base-single')!
  const double = templates.get(upper ? 'wall-double' : 'base-double')!
  const widths = [...new Set([...double.widths, ...single.widths])].sort((a, b) => b - a)
  const steps = Math.max(0, Math.floor(((span.end - span.start) * 1000 + .01) / 50))
  const counts = Array<number>(steps + 1).fill(Infinity)
  const lastWidth = Array<number>(steps + 1).fill(0)
  counts[0] = 0
  for (let i = 1; i <= steps; i++) {
    for (const width of widths) {
      const rest = i - width / 50
      if (rest >= 0 && counts[rest] + 1 < counts[i]) {
        counts[i] = counts[rest] + 1
        lastWidth[i] = width
      }
    }
  }
  let size = steps
  while (!lastWidth[size] && size > 0) size--
  const cabinets: Cabinet[] = []
  const direction = fromStart ? 1 : -1
  let edge = fromStart ? span.start : span.end
  while (size > 0) {
    const width = lastWidth[size]
    const template = !upper && !cabinets.length && templates.get('base-drawers')!.widths.includes(width)
      ? 'base-drawers' : double.widths.includes(width) ? double.id : single.id
    cabinets.push(cabinet(run, edge + direction * width / 2000, template, width))
    edge += direction * width / 1000
    size -= width / 50
  }
  return cabinets
}

const endSpan = (run: Run): Span => ({ start: run.start + endAllowance, end: run.end - endAllowance })
type ZoneMask = ReturnType<typeof union>

function baseSpans(run: Run, obstacles: Obstacle[], zone: ZoneMask | undefined) {
  const free = availableSpans(run, endSpan(run), { bottom: 0, top: baseHeight }, baseDepth, obstacles, aisleDepth)
  return spansInZone(run, free, baseDepth, zone)
}

function spansInZone(run: Run, free: Span[], depth: number, zone?: ZoneMask) {
  if (!zone) return free
  return free.flatMap(span => {
    // Remove any section where part of a cabinet's depth would fall outside the boxes.
    const outside = difference(polygon(strip(run, span.start, span.end, depth)), zone)
    const blocked = outside.filter(shape => area([shape]) > .000001).map(([outer]) => {
      const box = bounds(outer.map(([x, y]) => run.frame.local({ x, y })))
      return { start: Math.max(span.start, box.minX), end: Math.min(span.end, box.maxX) }
    })
    return subtractSpans(span, blocked)
  })
}

function validCabinet(cabinet: Cabinet, boundary: ReturnType<typeof polygon>, obstacles: Obstacle[]) {
  const footprint = polygon(cabinet.outline)
  return covers(boundary, footprint, .00002) && obstacles.every(obstacle =>
    obstacle.top <= cabinet.bottom + .001 || obstacle.bottom >= cabinet.top - .001 ||
    area(intersection(footprint, polygon(obstacle.outline))) < .00002)
}

export function suggestKitchenAreas(floor: FloorLevel, floors: FloorLevel[], room: DetectedRoom, topology: WallTopology,
  definitions: ReadonlyMap<string, ModelDefinition>): Bounds[] {
  const boundary = polygon(room.polygon)
  const obstacles = kitchenObstacles(floor, floors, definitions, topology)
  return wallRuns(room, topology, floor.roomHeight).flatMap(run => {
    if (Math.abs(Math.sin(2 * run.angle)) > .004) return []
    const fits = baseSpans(run, obstacles, undefined).some(span =>
      covers(boundary, polygon(strip(run, span.start, span.end, baseDepth + aisleDepth)), .001))
    return fits ? [bounds([...strip(run, run.start, run.end, -.02), ...strip(run, run.start, run.end, baseDepth + .1)])] : []
  })
}

function cabinetSpan(unit: Cabinet): Span {
  const halfWidth = (unit.width / 1000 + (unit.filler?.width ?? 0)) / 2
  return { start: unit.x - halfWidth, end: unit.x + halfWidth }
}

function runPoint(run: Run, x: number, depth = 0) {
  return run.frame.world({ x, y: run.face + run.side * depth })
}

function facingAisle(first: RunRange, second: RunRange, boundary: ReturnType<typeof polygon>, obstacles: Obstacle[]) {
  const { run, span } = first
  if (Math.cos(run.angle - second.run.angle) * run.side * second.run.side > -.9998) return undefined
  const front = [second.span.start, second.span.end].map(x => run.frame.local(runPoint(second.run, x, baseDepth)))
  const from = Math.max(span.start, Math.min(front[0].x, front[1].x))
  const to = Math.min(span.end, Math.max(front[0].x, front[1].x))
  const depth = Math.min(...front.map(point => (point.y - run.face) * run.side))
  const width = depth - baseDepth
  if (to - from < .6 || width + .001 < aisleDepth) return undefined
  const aisle = polygon([
    runPoint(run, from, baseDepth), runPoint(run, to, baseDepth), runPoint(run, to, depth), runPoint(run, from, depth),
  ])
  return covers(boundary, aisle, .001) && obstacles.every(obstacle =>
    !obstacle.blocksAisle || area(intersection(aisle, polygon(obstacle.outline))) < .00002) ? width : undefined
}

function joinedArms(bridge: Run, end: 'start' | 'end', entries: Array<{ run: Run; spans: Span[] }>) {
  const joint = runPoint(bridge, bridge[end])
  return entries.flatMap(({ run, spans }) => {
    if (Math.abs(Math.cos(bridge.angle - run.angle)) > .01) return []
    const beginsAtCorner = distance(joint, runPoint(run, run.start)) < .025
    const endsAtCorner = distance(joint, runPoint(run, run.end)) < .025
    if (!beginsAtCorner && !endsAtCorner) return []
    const end = beginsAtCorner ? 'start' : 'end'
    const range = spans.find(span => Math.abs(span[end] - run[end]) < .04)
    if (!range) return []
    const direction = beginsAtCorner ? 1 : -1
    const template = beginsAtCorner === (run.side === 1) ? 'corner-left' : 'corner-right'
    const start = run[end] + direction * cornerSeam
    // Prefer a wider corner, leaving room for at least one cabinet on the facing run.
    for (const size of [...templates.get(template)!.widths].reverse()) {
      if (size / 1000 < baseDepth + .25) continue
      const next = start + direction * size / 1000
      const units = packRoom({ ...range, [end]: next }, run, beginsAtCorner)
      if (!units.length) continue
      const corner = cabinet(run, (start + next) / 2, template, size)
      const edge = cabinetSpan(units.at(-1)!)
      const workingFront = start + direction * (baseDepth + .05)
      return [{ run, units: [corner, ...units],
        span: beginsAtCorner ? { start: workingFront, end: edge.end } : { start: edge.start, end: workingFront } }]
    }
    return []
  })
}

function fitBridge(run: Run, span: Span) {
  const units = packRoom(span, run, true)
  const last = units.at(-1)
  if (!last) return []
  const fillerWidth = span.end - cabinetSpan(last).end
  if (fillerWidth > cornerSeam) {
    const x = last.x + fillerWidth / 2
    const filler = { width: fillerWidth, side: run.side } satisfies NonNullable<KitchenUnitDesign['endFiller']>
    units[units.length - 1] = { ...last, x, filler, outline: strip(run, last.x - last.width / 2000, span.end, baseDepth) }
  }
  return units
}

function planBaseRuns(runs: Run[], boundary: ReturnType<typeof polygon>, obstacles: Obstacle[],
  shape: KitchenLayoutPreferences['shape'], zone: ZoneMask | undefined, proposed?: Map<Run, Span>) {
  const layouts: Layout[] = []
  const spans = runs.flatMap(run => {
    const limit = proposed?.get(run)
    if (proposed && !limit) return []
    return [{ run, spans: baseSpans(run, obstacles, zone).map(span => limit
      ? { start: Math.max(span.start, limit.start), end: Math.min(span.end, limit.end) } : span)
      .filter(span => span.end - span.start >= .299) }]
  })
  const add = (main: Run, cabinets: Cabinet[], shape: Layout['shape'], aisle?: number) => {
    if (cabinets.reduce((total, unit) => total + unit.width, 0) < 1200) return
    if (proposed && (new Set(cabinets.map(unit => unit.run)).size !== proposed.size || cabinets.some(unit => {
      const span = cabinetSpan(unit), limit = proposed.get(unit.run)!
      const tolerance = unit.template.startsWith('corner') ? endAllowance + .002 : .002
      return span.start < limit.start - tolerance || span.end > limit.end + tolerance
    }))) return
    if (proposed && [...proposed].some(([run, span]) => {
      const ends = cabinets.filter(unit => unit.run === run).map(cabinetSpan)
      const allowance = (end: 'start' | 'end') => {
        // At a return, the adjoining cabinet occupies the corner depth on this wall.
        const point = runPoint(run, span[end])
        const joined = (shape === 'l-shaped' || shape === 'u-shaped') && [...proposed].some(([other, reach]) =>
          Math.abs(Math.cos(run.angle - other.angle)) < .02 &&
          Math.min(distance(point, runPoint(other, reach.start)), distance(point, runPoint(other, reach.end))) < .06)
        return .301 + (joined ? baseDepth : 0)
      }
      return Math.min(...ends.map(end => end.start)) - span.start > allowance('start') ||
        span.end - Math.max(...ends.map(end => end.end)) > allowance('end')
    })) return
    if (cabinets.every((unit, index) => (!zone || covers(zone, polygon(unit.outline), .00002)) &&
      validCabinet(unit, boundary, [...obstacles, ...cabinets.slice(0, index)]))) {
      layouts.push({ shape, main, cabinets, aisle })
    }
  }
  const roomForAisle = (units: Cabinet[]) => units.every(unit => {
    const span = cabinetSpan(unit)
    return covers(boundary, polygon(strip(unit.run, span.start, span.end, baseDepth + aisleDepth)), .001)
  })
  for (const { run, spans: ranges } of spans) {
    for (const range of ranges) {
      if (shape === 'auto' || shape === 'straight') {
        for (const fromStart of [true, false]) {
          const units = packRoom(range, run, fromStart)
          if (roomForAisle(units)) add(run, units, 'straight')
        }
      }
      if (shape !== 'auto' && shape !== 'l-shaped') continue
      for (const fromStart of [true, false]) {
        const end = fromStart ? 'start' : 'end'
        if (Math.abs(range[end] - run[end]) > .04) continue
        const joint = run.frame.world({ x: run[end], y: run.face })
        for (const { run: other, spans: returns } of spans) {
          if (Math.abs(Math.cos(run.angle - other.angle)) > .02) continue
          const meets = (key: 'start' | 'end') => distance(joint, other.frame.world({ x: other[key], y: other.face })) < .025
          if (!meets('start') && !meets('end')) continue
          const returnStarts = meets('start')
          const returnRange = returns.find(item => returnStarts ? item.start - other.start < .04 : other.end - item.end < .04)
          if (!returnRange) continue
          const shortened = returnStarts ? { ...returnRange, start: other.start + baseDepth + .001 }
            : { ...returnRange, end: other.end - baseDepth - .001 }
          const returnUnits = packRoom(shortened, other, returnStarts)
          if (!returnUnits.length) continue
          const leftBlind = fromStart === (run.side === 1)
          const template = leftBlind ? 'corner-left' : 'corner-right'
          for (const width of [...templates.get(template)!.widths].reverse().filter(width => width / 1000 >= baseDepth + .25)) {
            const near = fromStart ? run.start + .001 : run.end - .001
            const far = near + (fromStart ? 1 : -1) * width / 1000
            if (far < range.start || far > range.end) continue
            const corner = cabinet(run, (near + far) / 2, template, width)
            const mainUnits = packRoom({ ...range, [end]: far }, run, fromStart)
            if (roomForAisle(mainUnits) && roomForAisle(returnUnits)) add(run, [corner, ...mainUnits, ...returnUnits], 'l-shaped')
          }
        }
      }
    }
  }
  if (shape === 'auto' || shape === 'galley') {
    const runs = spans.flatMap(({ run, spans: ranges }) => ranges.map(range => {
      const units = packRoom(range, run, true)
      return { run, units, span: { start: range.start, end: units.length ? cabinetSpan(units.at(-1)!).end : range.start } }
    })).filter(entry => entry.span.end - entry.span.start >= .9)
    for (const [index, first] of runs.entries()) {
      for (const second of runs.slice(index + 1)) {
        const width = facingAisle(first, second, boundary, obstacles)
        if (width && roomForAisle([...first.units, ...second.units])) add(first.run, [...first.units, ...second.units], 'galley', width)
      }
    }
  }
  if (shape === 'auto' || shape === 'u-shaped') {
    for (const { run, spans: ranges } of spans) {
      if (run.end - run.start < 2 * baseDepth + aisleDepth - .001) continue
      if (!ranges.some(range => range.start - run.start < .04 && run.end - range.end < .04)) continue
      const middle = fitBridge(run, { start: run.start + baseDepth + cornerSeam, end: run.end - baseDepth - cornerSeam })
      if (!middle.length || !roomForAisle(middle)) continue
      const left = joinedArms(run, 'start', spans)
      const right = joinedArms(run, 'end', spans)
      for (const first of left) for (const second of right) {
        const width = facingAisle(first, second, boundary, obstacles)
        if (!width || !roomForAisle([...first.units.slice(1), ...second.units.slice(1)])) continue
        const main = first.span.end - first.span.start >= second.span.end - second.span.start ? first.run : second.run
        add(main, [...first.units, ...middle, ...second.units], 'u-shaped', width)
      }
    }
  }
  return layouts.sort((a, b) => score(b) - score(a))
}

function score(layout: Layout) {
  const corners = layout.cabinets.filter(unit => unit.template.startsWith('corner')).length
  return layout.cabinets.reduce((total, unit) => total + unit.width, 0) - corners * 450
}

function coversWindow(units: Cabinet[], window: WindowSpan) {
  const spans = units.flatMap(unit => unit.run === window.run && unit.top <= baseHeight && unit.bottom === 0
    ? [cabinetSpan(unit)] : [])
    .sort((first, second) => first.start - second.start)
  const seamTolerance = .002
  let covered = window.start
  for (const span of spans) {
    if (span.start > covered + seamTolerance) break
    covered = Math.max(covered, span.end)
    if (covered >= window.end - seamTolerance) return true
  }
  return false
}

function fitPantriesAtEnds(layout: Layout, boundary: ReturnType<typeof polygon>, obstacles: Obstacle[], zone: ZoneMask | undefined,
  requiredWindows: WindowSpan[] | undefined) {
  const runs = [...new Set(layout.cabinets.map(unit => unit.run))]
  const joined = layout.shape === 'l-shaped' || layout.shape === 'u-shaped'
  const ends = runs.flatMap(run => {
    const base = layout.cabinets.filter(unit => unit.run === run && unit.template.startsWith('base-'))
    if (!base.length) return []
    const spans = base.map(cabinetSpan)
    const start = Math.min(...spans.map(span => span.start))
    const end = Math.max(...spans.map(span => span.end))
    return (['start', 'end'] as const).filter(edge => !joined || !runs.some(other => other !== run &&
      [other.start, other.end].some(offset => distance(runPoint(run, run[edge]), runPoint(other, offset)) < .025)))
      .map(edge => ({ run, edge, start, end, base, point: runPoint(run, edge === 'start' ? start : end) }))
  })
  const pairs = ends.flatMap((first, index) => ends.slice(index + 1)
    .filter(second => layout.shape === 'straight' || first.run !== second.run)
    .map(second => ({ first, second, separation: distance(first.point, second.point) })))
    .sort((first, second) => second.separation - first.separation)
  for (const width of [...templates.get('tall-pantry')!.widths].reverse()) {
    const size = width / 1000
    for (const { first, second } of pairs) {
      const endRuns = first.run === second.run ? [first] : [first, second]
      const pantries = [first, second].map(({ run, edge, start, end }) =>
        cabinet(run, edge === 'start' ? start + size / 2 : end - size / 2, 'tall-pantry', width))
      const remaining = layout.cabinets.filter(unit => !endRuns.some(endRun => endRun.base.includes(unit)))
      const replanned = endRuns.map(({ run, start, end }) => {
        const gap = { start: start + (first.run === run && first.edge === 'start' || second.run === run && second.edge === 'start' ? size : 0),
          end: end - (first.run === run && first.edge === 'end' || second.run === run && second.edge === 'end' ? size : 0) }
        const units = packRoom(gap, run, true)
        return { gap, units }
      })
      // Keep the pantry fronts at the ends of the measured run and avoid gaps between units.
      if (replanned.some(({ gap, units }) => gap.end < gap.start - .002 ||
        gap.end - gap.start - units.reduce((length, unit) => length + unit.width / 1000, 0) > .002)) continue
      const cabinets = [...remaining, ...replanned.flatMap(item => item.units), ...pantries]
      if (!cabinets.some(unit => unit.template.startsWith('base-'))) continue
      if ((!requiredWindows || requiredWindows.some(window => coversWindow(cabinets, window))) &&
        cabinets.every((unit, index) => unit.top <= unit.run.wall.height &&
        (!zone || covers(zone, polygon(unit.outline), .00002)) &&
        validCabinet(unit, boundary, [...obstacles, ...cabinets.slice(0, index)]))) {
        return { ...layout, cabinets }
      }
    }
  }
}

type WallCabinetAreas = { zone: ZoneMask; portions: ZoneMask[]; runs: Run[] }

function fitWallCorners(ranges: RunRange[], fits: (unit: Cabinet, otherUnits: Cabinet[]) => boolean) {
  const units: Cabinet[] = []
  const single = templates.get('wall-single')!, double = templates.get('wall-double')!
  const width = single.defaultWidth
  const returnWidths = [...new Set([...single.widths, ...double.widths])].sort((a, b) => b - a)
  const ends = ['start', 'end'] as const
  for (const { run, span } of ranges) {
    for (const end of ends) {
      if (Math.abs(span[end] - run[end]) > .04 || span.end - span.start < width / 1000) continue
      const direction = end === 'start' ? 1 : -1
      const corner: Cabinet = { ...cabinet(run, span[end] + direction * width / 2000, 'wall-single', width),
        wallCorner: direction === run.side ? 'blind-left' : 'blind-right' }
      if (!fits(corner, units)) continue
      const joint = runPoint(run, run[end])
      for (const { run: other, span: returning } of ranges) {
        if (Math.abs(Math.cos(run.angle - other.angle)) > .01) continue
        const otherEnd = ends.find(edge => distance(joint, runPoint(other, other[edge])) < .008)
        if (!otherEnd) continue
        const inward = otherEnd === 'start' ? 1 : -1
        const start = other[otherEnd] + inward * (upperDepth + cornerSeam)
        const first = Math.min(start, other[otherEnd]), last = Math.max(start, other[otherEnd])
        if (area(intersection(polygon(corner.outline), polygon(strip(other, first, last, upperDepth)))) < .02) continue
        if (start < returning.start - .001 || start > returning.end + .001) continue
        const limit = returning[inward > 0 ? 'end' : 'start']
        const roomForDoor = units.filter(unit => unit.run === other).map(cabinetSpan).reduce((reach, occupied) => {
          const near = (occupied[otherEnd] - start) * inward
          const far = (occupied[inward > 0 ? 'end' : 'start'] - start) * inward
          return far > 0 ? Math.min(reach, near) : reach
        }, (limit - start) * inward) - upperCornerFiller
        const doorWidth = returnWidths.find(size => size / 1000 <= roomForDoor + .00001)
        if (!doorWidth) continue
        const door = cabinet(other, start + inward * (upperCornerFiller + doorWidth / 2000),
          double.widths.includes(doorWidth) ? double.id : single.id, doorWidth)
        const finish = start + inward * (upperCornerFiller + doorWidth / 1000)
        const fitted: Cabinet = { ...door, x: (start + finish) / 2,
          filler: { width: upperCornerFiller, side: inward === other.side ? -1 : 1 },
          outline: strip(other, Math.min(start, finish), Math.max(start, finish), upperDepth) }
        if (!fits(fitted, [...units, corner])) continue
        units.push(corner, fitted)
        break
      }
    }
  }
  return units
}

function furnishLayout(layout: Layout, preferences: KitchenLayoutPreferences,
  boundary: ReturnType<typeof polygon>, obstacles: Obstacle[], zone: ZoneMask | undefined, wallAreas: WallCabinetAreas | undefined,
  target?: WindowSpan) {
  const units = [...layout.cabinets]
  const onMain = units.filter(unit => unit.run === layout.main && unit.template.startsWith('base-'))
  if (preferences.tall && (!wallAreas || preferences.tallRequested) &&
    !units.some(unit => unit.template === 'tall-pantry') && onMain.length > 1) {
    const first = onMain[0], last = onMain.at(-1)!
    const fromStart = first.x < last.x
    const direction = fromStart ? 1 : -1
    const start = Math.min(first.x - first.width / 2000, last.x - last.width / 2000)
    const end = Math.max(first.x + first.width / 2000, last.x + last.width / 2000)
    const remaining = units.filter(unit => !onMain.includes(unit))
    for (const width of [...templates.get('tall-pantry')!.widths].reverse()) {
      const span = fromStart ? { start, end: end - width / 1000 } : { start: start + width / 1000, end }
      const base = packRoom(span, layout.main, fromStart)
      if (base.reduce((total, unit) => total + unit.width, 0) < 900) continue
      const adjacent = base.at(-1)!
      const tall = cabinet(layout.main, adjacent.x + direction * (adjacent.width + width) / 2000, 'tall-pantry', width)
      if ((!target || coversWindow([...remaining, ...base], target)) &&
        base.every(unit => validCabinet(unit, boundary, [...obstacles, ...remaining]) &&
          (!zone || covers(zone, polygon(unit.outline), .00002))) &&
        tall.top <= tall.run.wall.height && validCabinet(tall, boundary, [...obstacles, ...remaining])) {
        units.splice(0, units.length, ...remaining, ...base, tall)
        break
      }
    }
  }
  if (!preferences.uppers && !wallAreas) return units

  const upperZone = wallAreas?.zone ?? zone
  const runs = wallAreas?.runs ?? (preferences.uppersOnAllRuns ? [...new Set(layout.cabinets.map(unit => unit.run))] : [layout.main])
  const useMarkedArea = !!wallAreas || !!zone && preferences.uppersOnAllRuns
  const fitUppers = (order: Run[]) => {
    const blockedBy = [...obstacles, ...units]
    const ranges = order.flatMap(run => {
      let range = endSpan(run)
      if (!useMarkedArea) {
        const worktop = units.filter(unit => unit.run === run && (unit.template.startsWith('base-') ||
          preferences.uppersOnAllRuns && unit.template.startsWith('corner-')))
        if (!worktop.length) return []
        const spans = worktop.map(cabinetSpan)
        if (preferences.uppersOnAllRuns) {
          // A blind corner worktop can also serve the first part of its adjoining wall.
          const wallEdge = polygon(strip(run, run.start, run.end, .01))
          for (const corner of units.filter(unit => unit.run !== run && unit.template.startsWith('corner-'))) {
            for (const [overlap] of intersection(wallEdge, polygon(corner.outline))) {
              const projected = bounds(overlap.map(([x, y]) => run.frame.local({ x, y })))
              spans.push({ start: projected.minX, end: projected.maxX })
            }
          }
        }
        range = { start: Math.min(...spans.map(span => span.start)), end: Math.max(...spans.map(span => span.end)) }
      }
      return spansInZone(run, availableSpans(run, range, upperBand, upperDepth, blockedBy), upperDepth, upperZone)
        .map(span => ({ run, span }))
    })
    const fits = (unit: Cabinet, otherUnits: Cabinet[]) =>
      (!upperZone || covers(upperZone, polygon(unit.outline), .00002)) &&
      validCabinet(unit, boundary, [...blockedBy, ...otherUnits])
    const uppers = fitWallCorners(ranges, fits)
    for (const { run, span } of ranges) {
      const sameRun = uppers.filter(unit => unit.run === run).map(cabinetSpan)
        .filter(occupied => occupied.start < span.end && occupied.end > span.start)
      const adjacent = uppers.filter(unit => unit.run !== run).map(unit => {
        const reach = cabinetSpan(unit)
        // Keep the return clear of projecting handles, including when a fitted corner does not fit.
        return { ...unit, outline: strip(unit.run, reach.start, reach.end, upperDepth + upperHandleProjection) }
      })
      for (const open of subtractSpans(span, sameRun)) {
        for (const free of availableSpans(run, open, upperBand, upperDepth + upperHandleProjection, adjacent)) {
          const touchesRight = sameRun.some(occupied => Math.abs(occupied.start - free.end) < .002)
          const additions = packRoom(free, run, !touchesRight, true)
          uppers.push(...additions.filter(unit => fits(unit, uppers)))
        }
      }
    }
    return uppers
  }
  const primary = fitUppers(runs)
  if (runs.length < 2) return [...units, ...primary]
  // Give either run a chance to start at a shared corner before the other run is fitted.
  const reverse = fitUppers([...runs].reverse())
  const primaryAreas = occupiedAreaCount(primary, wallAreas?.portions ?? [], .04)
  const reverseAreas = occupiedAreaCount(reverse, wallAreas?.portions ?? [], .04)
  if (primaryAreas !== reverseAreas) return [...units, ...(reverseAreas > primaryAreas ? reverse : primary)]
  const wallCount = (cabinets: Cabinet[]) => new Set(cabinets.map(unit => unit.run.wall.id)).size
  const corners = (cabinets: Cabinet[]) => cabinets.filter(unit => unit.wallCorner).length
  const width = (cabinets: Cabinet[]) => cabinets.reduce((sum, unit) => sum + unit.width, 0)
  return [...units, ...(wallCount(reverse) > wallCount(primary) ||
    wallCount(reverse) === wallCount(primary) && (corners(reverse) > corners(primary) ||
      corners(reverse) === corners(primary) && width(reverse) > width(primary)) ? reverse : primary)]
}

function occupiedAreaCount(cabinets: Cabinet[], zones: ZoneMask[], minArea: number) {
  if (!zones.length) return 0
  const footprints = cabinets.map(unit => polygon(unit.outline))
  return zones.filter(zone => footprints.reduce((sum, footprint) => sum + area(intersection(footprint, zone)), 0) >= minArea).length
}

function zonePortions(masks: ReturnType<typeof rectangle>[], minArea: number) {
  return masks.map((mask, index) => {
    const exclusive = difference(mask, ...masks.filter((_, other) => other !== index))
    return area(exclusive) >= minArea ? exclusive : [mask]
  })
}

function kitchenSpaceUse(layout: Layout, exclusiveZones: ZoneMask[]) {
  return {
    zones: occupiedAreaCount(layout.cabinets, exclusiveZones, .12),
    width: layout.cabinets.reduce((sum, unit) => sum + unit.width + (unit.filler?.width ?? 0) * 1000, 0),
  }
}

const cabinetWalls = (layout: Layout) => [...new Set(layout.cabinets.map(unit => unit.run.wall.id))].sort()

function fillSeparateRuns(layout: Layout, runs: Run[], boundary: ReturnType<typeof polygon>, obstacles: Obstacle[], zone: ZoneMask): Layout {
  const cabinets = [...layout.cabinets]
  const bands = runs.flatMap(run => baseSpans(run, obstacles, zone).map(span => ({ run, span })))
    .sort((a, b) => b.span.end - b.span.start - (a.span.end - a.span.start))
  const workingArea = (cabinet: Cabinet) => {
    const span = cabinetSpan(cabinet)
    return polygon(strip(cabinet.run, span.start, span.end, baseDepth + aisleDepth))
  }
  for (const { run, span } of bands) {
    // Keep standing space in front of each run and preserve the approach to fitted cabinets.
    const fitted = cabinets.map(unit => ({ approach: workingArea(unit), footprint: polygon(unit.outline) }))
    const stripShape = polygon(strip(run, span.start, span.end, baseDepth))
    const blocked = fitted.flatMap(({ approach }) =>
      intersection(stripShape, approach).filter(shape => area([shape]) > .00002).map(([outline]) => {
        const box = bounds(outline.map(([x, y]) => run.frame.local({ x, y })))
        return { start: Math.max(span.start, box.minX - cornerSeam), end: Math.min(span.end, box.maxX + cornerSeam) }
      }))
    for (const range of subtractSpans(span, blocked)) {
      const additions = packRoom(range, run, true)
      const clear = additions.filter(unit => {
        const footprint = polygon(unit.outline)
        const approach = workingArea(unit)
        return covers(zone, footprint, .00002) && covers(boundary, approach, .001) &&
          validCabinet(unit, boundary, obstacles) && fitted.every(other =>
            area(intersection(footprint, other.approach)) < .00002 && area(intersection(approach, other.footprint)) < .00002)
      })
      cabinets.push(...clear)
    }
  }
  return cabinets.length > layout.cabinets.length ? { main: layout.main, shape: 'separate', cabinets } : layout
}

type KitchenLayoutInput = {
  floor: FloorLevel; floors: FloorLevel[]; room: DetectedRoom; style: KitchenStyle; preferences: KitchenLayoutPreferences
  definitions: ReadonlyMap<string, ModelDefinition>; id: string; projectId: string; revision: string; boxes?: readonly Bounds[]
  wallBoxes?: readonly Bounds[]
  allowRunDesign?: boolean
}
type KitchenChoices = { choices: ReturnType<typeof buildKitchenOption>[]; areaIssue?: string; windows: Array<{ start: Point; end: Point; sill: number }>;
  walls: KitchenPlanningWall[]; fit: (layout: KitchenRunLayout) => ReturnType<typeof buildKitchenOption> | undefined } |
  { issue: string }

export function planKitchenLayout(input: KitchenLayoutInput) {
  const result = planKitchenChoices(input, 1)
  return 'issue' in result ? result : result.choices[0]
}

export function planKitchenChoices(input: KitchenLayoutInput, limit = 12): KitchenChoices {
  const { floor, floors, room, preferences, definitions, boxes = [], wallBoxes = [] } = input
  if (wallBoxes.length && preferences.uppersRequested === false) {
    return { issue: 'The brief excludes wall cabinets. Change the brief or clear the wall cabinet areas.' }
  }
  if (floor.roomHeight < baseHeight) return { issue: 'The ceiling is too low for these cabinet templates.' }
  const topology = buildWallTopology(floor.walls, { floorFootprints: floor.floorFootprints })
  const roomBoundary = polygon(room.polygon)
  const obstacles = kitchenObstacles(floor, floors, definitions, topology)
  const runs = wallRuns(room, topology, floor.roomHeight)
  const windows = roomWindows(runs, definitions)
  if (preferences.underWindow && !windows.length && !input.allowRunDesign) return { issue: 'There’s no window on the selected room’s walls.' }
  const suitableWindows = windows.filter(window => window.bottom >= baseHeight + openingClearance)
  if (preferences.underWindow && !suitableWindows.length && !input.allowRunDesign) return { issue: 'The window sill is too low for the standard worktop height.' }
  const masks = boxes.map(box => rectangle(box.minX, box.minY, box.maxX, box.maxY))
  const zone = masks.length ? union(masks[0], ...masks.slice(1)) : undefined
  const fillSpace = preferences.fillSpace ?? masks.length > 1
  const areaIssue = (occupied: number) => `The current layout and clearances allow cabinets in ${occupied} of the ${masks.length} chosen areas. ${preferences.shape === 'auto'
    ? 'Check that every area touches a wall and leaves enough room for a cabinet and access.'
    : 'Adjust the cabinet areas or choose Best fit to continue.'}`
  const exclusiveZones = zonePortions(masks, .12)
  const wallMasks = wallBoxes.map(box => rectangle(box.minX, box.minY, box.maxX, box.maxY))
  const wallAreas = wallMasks.length ? { zone: union(wallMasks[0], ...wallMasks.slice(1)), portions: zonePortions(wallMasks, .04), runs } : undefined
  const prepare = (layout: Layout) => {
    if (preferences.twoWalls && layout.shape !== 'l-shaped' && layout.shape !== 'galley') return []
    const pair = preferences.tall && (preferences.pantriesAtEnds || preferences.balancedTall) &&
      !layout.cabinets.some(unit => unit.template === 'tall-pantry')
      ? fitPantriesAtEnds(layout, roomBoundary, obstacles, zone, preferences.underWindow ? suitableWindows : undefined) : undefined
    if (!pair && preferences.tall && preferences.pantriesAtEnds) return []
    const fitted = pair ?? layout
    const window = suitableWindows.find(window => coversWindow(fitted.cabinets, window))
    return !preferences.underWindow || window ? [{ layout: fitted, window, use: kitchenSpaceUse(fitted, exclusiveZones) }] : []
  }
  const layouts = planBaseRuns(runs, roomBoundary, obstacles, preferences.shape, zone)
  const prepared = layouts.flatMap(prepare)
  if (masks.length || fillSpace) prepared.sort((a, b) => b.use.zones - a.use.zones || b.use.width - a.use.width)
  if (zone && masks.length > 1 && preferences.shape === 'auto' && !preferences.twoWalls &&
    !preferences.pantriesAtEnds && (prepared[0]?.use.zones ?? 0) < masks.length) {
    const initialCoverage = prepared[0]?.use.zones ?? 0
    const grouped = new Map<string, Layout>()
    for (const { layout } of prepared) {
      const key = JSON.stringify([layout.shape, cabinetWalls(layout)])
      if (!grouped.has(key)) grouped.set(key, layout)
      if (grouped.size === 6) break
    }
    const seeds = [...grouped.values()]
    if (!seeds.length && runs[0]) seeds.push({ shape: 'separate', main: runs[0], cabinets: [] })
    for (const layout of seeds) {
      const extended = fillSeparateRuns(layout, runs, roomBoundary, obstacles, zone)
      if (extended.cabinets.reduce((width, unit) => width + unit.width, 0) < 1200) continue
      prepared.push(...prepare(extended).filter(choice => choice.use.zones > initialCoverage))
    }
    prepared.sort((a, b) => b.use.zones - a.use.zones || b.use.width - a.use.width)
  }
  const best = prepared[0]?.use
  const usesAvailableSpace = (use: ReturnType<typeof kitchenSpaceUse>) => use.zones === masks.length &&
    (!best || use.zones > best.zones || !fillSpace || use.width >= best.width - 50)
  const matches = prepared.filter(choice => usesAvailableSpace(choice.use))
  if (!matches.length && !input.allowRunDesign) {
    if (masks.length && best && best.zones < masks.length) return { issue: areaIssue(best.zones) }
    if (preferences.pantriesAtEnds && preferences.tall) return { issue: pantryFitIssue }
    if (preferences.twoWalls) return { issue: bothWallsFitIssue }
    if (!preferences.underWindow && (preferences.shape === 'galley' || preferences.shape === 'u-shaped')) {
      const where = zone ? 'in the marked zones' : 'in this room'
      return { issue: preferences.shape === 'u-shaped'
        ? `I couldn’t fit two facing runs joined at one end ${where}. A U-shaped layout needs space for both corners and 950 mm of clear aisle between the worktops.`
        : `I couldn’t fit two facing runs ${where} with 950 mm of clear aisle between the worktops.` }
    }
    if (zone) return { issue: preferences.underWindow
      ? 'The marked area doesn’t fit a continuous worktop beneath the window. Extend a box along the window wall or adjust the layout.'
      : 'I couldn’t fit this layout inside the boxes. Include the wall edge and the full depth of the cabinets.' }
    if (preferences.underWindow) return { issue: preferences.shape === 'auto'
      ? 'There isn’t enough clear space for a continuous worktop beneath the window.'
      : 'This layout can’t fit a continuous worktop beneath the window. Try Best fit.' }
    return { issue: preferences.shape === 'l-shaped'
      ? 'I couldn’t fit an L-shaped run around a clear corner. Try Best fit or Straight run.'
      : 'I couldn’t fit a cabinet run with clear space in front. Try a different room or move furniture away from the walls.' }
  }
  const distinct = new Map<string, typeof matches[number]>()
  // Give OpenAI a meaningful choice of shapes before more variations of the same shape.
  const representatives = preferences.shape === 'auto' ? [...kitchenLayoutShapes, 'separate'].flatMap(shape => {
    const best = matches.find(choice => choice.layout.shape === shape)
    return best ? [best] : []
  }).sort((a, b) => score(b.layout) - score(a.layout)) : []
  for (const choice of [...representatives, ...matches]) {
    const { layout, window } = choice
    const usedWalls = cabinetWalls(layout)
    const key = JSON.stringify([layout.shape, usedWalls, window?.run.wall.id, window?.start])
    if (!distinct.has(key)) distinct.set(key, choice)
    if (distinct.size >= limit) break
  }
  const windowsInPlan = windows.map(window => ({
    start: window.run.frame.world({ x: window.start, y: window.run.face }),
    end: window.run.frame.world({ x: window.end, y: window.run.face }), sill: window.bottom,
  }))
  const options = [...distinct.values()].map(({ layout, window }, index) =>
    buildKitchenOption({ ...input, id: `${input.id}-${index + 1}` }, layout, window, roomBoundary, obstacles, zone, exclusiveZones, wallAreas))
  const allAreas = options.filter(option => option.occupiedZones === masks.length && option.occupiedWallZones === wallMasks.length)
  const mostUpperWalls = preferences.uppersOnAllRuns ? Math.max(0, ...allAreas.map(option => option.upperWallCount)) : 0
  const choices = allAreas.filter(option => option.upperWallCount >= mostUpperWalls)
  const measuredRuns = runs.flatMap(run => {
    const freeMm = baseSpans(run, obstacles, zone).map((span): [number, number] => [
      Math.max(0, Math.round((span.start - run.start) * 1000)),
      Math.min(Math.round((run.end - run.start) * 1000), Math.round((span.end - run.start) * 1000)),
    ]).filter(([start, end]) => start < end)
    return freeMm.length ? [{ run, freeMm }] : []
  })
  const walls = measuredRuns.map(({ run, freeMm }, index): KitchenPlanningWall => ({ id: index + 1,
    start: runPoint(run, run.start), end: runPoint(run, run.end), freeMm,
  }))
  if (!choices.length && !walls.some(wall => wall.freeMm.length)) return { issue: zone
    ? 'The marked zones have no space for cabinets against the room walls. Include the wall edge and the full cabinet depth.'
    : 'There is no clear wall space for cabinets in this room.' }
  const bestBaseCoverage = options.length ? Math.max(...options.map(option => option.occupiedZones)) : best?.zones ?? 0
  const coverageIssue = choices.length ? undefined : bestBaseCoverage < masks.length ? areaIssue(bestBaseCoverage) : wallMasks.length
    ? `Wall cabinets fit in ${Math.max(0, ...options.filter(option => option.occupiedZones === masks.length)
      .map(option => option.occupiedWallZones))} of the ${wallMasks.length} chosen wall areas. Check the areas near windows, doors and tall units.` : undefined
  if (coverageIssue && !input.allowRunDesign) return { issue: coverageIssue }
  return { choices, areaIssue: coverageIssue, windows: windowsInPlan, walls, fit: proposed => {
    if (!validKitchenRunLayout(proposed, walls) || preferences.shape !== 'auto' && preferences.shape !== proposed.shape) return
    const spans = new Map(proposed.runs.map(({ wall, startMm, endMm }) => {
      const { run } = measuredRuns[wall - 1]
      return [run, { start: run.start + startMm / 1000, end: run.start + endMm / 1000 }]
    }))
    for (const layout of planBaseRuns(runs, roomBoundary, obstacles, proposed.shape, zone, spans)) {
      const choice = prepare(layout).find(choice => usesAvailableSpace(choice.use))
      if (!choice) continue
      const option = buildKitchenOption({ ...input, id: `${input.id}-designed` }, choice.layout, choice.window, roomBoundary, obstacles, zone, exclusiveZones, wallAreas)
      if (option.occupiedZones === masks.length && option.occupiedWallZones === wallMasks.length && option.upperWallCount >= mostUpperWalls) return option
    }
  } }
}

function buildKitchenOption(input: KitchenLayoutInput, layout: Layout, window: WindowSpan | undefined,
  roomBoundary: ReturnType<typeof polygon>, obstacles: Obstacle[], zone: ZoneMask | undefined, exclusiveZones: ZoneMask[], wallAreas?: WallCabinetAreas) {
  const { floor, room, style, preferences, id, projectId, revision } = input
  const units = furnishLayout(layout, preferences, roomBoundary, obstacles, zone, wallAreas, window).filter(unit => {
    const mask = unit.bottom > 0 ? wallAreas?.zone ?? zone : zone
    return !mask || covers(mask, polygon(unit.outline), .00002)
  })
  const models: PlacedModel[] = []
  const modelDefinitions: ModelDefinition[] = []
  const placedUnits: Cabinet[] = []
  for (const [index, unit] of units.entries()) {
    const { run, width } = unit
    const template = templates.get(unit.template)!
    const design = createKitchenUnitFromTemplate(template, width, style)
    if (template.group === 'corner' || unit.wallCorner) design.fittedCorner = true
    if (unit.wallCorner) design.layout = unit.wallCorner
    if (unit.filler) design.endFiller = unit.filler
    const fillerLabel = unit.filler ? ` + ${Math.round(unit.filler.width * 1000)} mm filler` : ''
    const definition = kitchenUnitDefinition(`custom-kitchen-unit-${id}-${index}`,
      `${style.name} · ${width} mm ${unit.wallCorner ? 'Fitted corner wall unit' : template.label}${fillerLabel}`, design)
    const rotation = run.angle + (run.side < 0 ? Math.PI : 0)
    const position = run.frame.world({ x: unit.x, y: run.face })
    const model: PlacedModel = { id: `${id}-${index}`, modelId: definition.id, position, rotation, scale: 1, kitchenUnitOrigin: 'back' }
    if (template.group === 'wall') {
      const wall = floor.walls.find(wall => wall.id === run.wall.id)!
      const mount = fitWallMountedObject(definition, wall,
        { wallId: wall.id, side: run.side, offset: run.frame.local(position).x - run.frame.local(wall.start).x },
        { height: wallBottom }, floor.walls)
      if (!mount || Math.abs(mount.height - wallBottom) > .001 || distance(position,
        getWallMountedObjectDisplayPoint(wall, mount.wallAttachment, 0)) > .008) continue
      Object.assign(model, mount)
    }
    modelDefinitions.push(definition)
    models.push(model)
    placedUnits.push(unit)
  }
  const occupiedZones = occupiedAreaCount(placedUnits.filter(unit => unit.bottom === 0), exclusiveZones, .12)
  const occupiedWallZones = occupiedAreaCount(placedUnits.filter(unit => unit.bottom > 0), wallAreas?.portions ?? [], .04)
  const pantries = modelDefinitions.filter(model => model.kitchenUnitDesign?.unitType === 'tall')
  const zoneCount = input.boxes?.length ?? 0
  const runWalls = cabinetWalls(layout)
  const upperWallCount = new Set(models.flatMap(model => model.wallAttachment ? [model.wallAttachment.wallId] : [])).size
  const warnings = [
    ...(preferences.tall && (!wallAreas || preferences.tallRequested) && !pantries.length
      ? ['There wasn’t room for a tall unit alongside the worktop run.'] : []),
    ...(preferences.uppers && !upperWallCount
      ? ['There wasn’t a clear wall section for wall cabinets above the worktop.'] : []),
    ...(preferences.uppersOnAllRuns && upperWallCount > 0 && upperWallCount < runWalls.length
      ? [`Wall cabinets fit on ${upperWallCount} of the ${runWalls.length} walls. The other wall space is too narrow or blocked by openings or other units.`] : []),
  ]
  const main = window?.run ?? (layout.cabinets.some(unit => unit.run === layout.main && unit.template.startsWith('base-'))
    ? layout.main : layout.cabinets.find(unit => unit.template.startsWith('base-'))!.run)
  const visible = layout.cabinets.filter(unit => unit.run === main && unit.template.startsWith('base-'))
  const center = window ? (window.start + window.end) / 2 : visible[Math.floor(visible.length / 2)]?.x ?? layout.cabinets[0].x
  const reach = [2.65, 2.3, 2, 1.7, 1.4].find(depth => {
    if (layout.aisle && depth > baseDepth + layout.aisle - .25) return false
    const sightline = polygon(strip(main, center - .12, center + .12, depth))
    return covers(roomBoundary, sightline, .0001) && obstacles.every(obstacle =>
      !obstacle.blocksAisle || area(intersection(sightline, polygon(obstacle.outline))) < .00002)
  }) ?? baseDepth + (layout.aisle ? Math.min(.8, layout.aisle / 2) : .8)
  const focus = {
    eye: main.frame.world({ x: center, y: main.face + main.side * reach }),
    target: main.frame.world({ x: center, y: main.face + main.side * .25 }),
  }
  const aisleMm = layout.aisle ? Math.round(layout.aisle * 1000) : undefined
  const checks = ['Cabinets fit inside the room and keep clear of doors, low windows and existing objects.']
  if (aisleMm) checks.push(`${aisleMm} mm clear between the facing worktops.`)
  const proposal: DesignOption['proposal'] = {
    version: 1, method: 'kitchen-layout', id, projectId, sourceRevision: revision, floorId: floor.id, floorName: floor.name,
    stairId: '', workspaceSignature: room.signature, requirements: { bedrooms: 1, bathrooms: 1,
      landing: 'standard', bathroom: 'standard', primaryBedroom: 'standard', oppositeBedroom: null },
    priority: 'landing', assumptions: [], rooms: [], operations: [], warnings, tradeoff: '',
    validation: { passed: true, checks },
    narrative: { title: kitchenTitles[layout.shape], explanation: [
      pantries.length === 2
        ? `Two ${Math.round(pantries[0].width * 1000)} mm tall pantries frame the kitchen, one at each end.`
        : pantries.length === 1 ? `The layout includes one ${Math.round(pantries[0].width * 1000)} mm tall pantry.` : '',
      zoneCount > 1 && occupiedZones === zoneCount ? `The cabinet runs extend into all ${zoneCount} marked zones.` : '',
      wallAreas && occupiedWallZones === wallAreas.portions.length
        ? `Wall cabinets fit in ${occupiedWallZones === 1 ? 'the marked wall area' : `all ${occupiedWallZones} marked wall areas`}.` : '',
      preferences.uppersOnAllRuns && runWalls.length > 1 && upperWallCount === runWalls.length
        ? `Wall cabinets fit on ${runWalls.length === 2 ? 'both walls' : 'all cabinet walls'}.` : '',
      window ? 'The base cabinets form a continuous worktop beneath the window.' : '',
      aisleMm ? `${aisleMm} mm clear between the facing worktops.` : '',
    ].filter(Boolean).join(' '),
      advantages: [], compromises: [] },
    preserved: { wallIds: floor.walls.map(wall => wall.id), openingIds: [], stairId: '', stairOpenings: [] },
    metrics: { smallestBedroom: 0, bedroomArea: 0, bathroomArea: 0, landingArea: 0, circulationWidth: layout.aisle ?? 0,
      daylitBedrooms: 0, landingDaylight: false, usableArea: room.area },
    landingRoute: [], layoutAxis: main.angle,
  }
  return { option: { proposal, edits: { walls: [], rooms: floor.rooms, models, modelDefinitions } }, focus, shape: layout.shape,
    underWindow: !!window, aisleMm, upperWallCount, occupiedZones, occupiedWallZones, footprintKey: JSON.stringify([layout.shape, runWalls]) }
}
