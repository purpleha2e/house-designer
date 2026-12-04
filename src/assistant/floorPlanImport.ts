import type { FloorLevel, GroundImage, PlacedModel, Point, RoomFunction, Wall, WallOpening } from '../types.ts'
import type { ModelDefinition } from '../models/modelLibrary.ts'
import { buildWallTopology, getCollapsedWallIds } from '../wallTopology.ts'
import { getDoorWallOffset, getWallAngle, getWallLength, syncWallOpenings } from '../modelPlacement.ts'
import { wallDoesNotCrossOtherWalls } from '../wallJoinConstraints.ts'
import { cutoutWidth, floorPlanOpeningDefaults, isFloorPlanImportModel, matchingFloorPlanOpenings, sizedFloorPlanOpening } from './floorPlanOpeningDefaults.ts'
import { bounds, pointInPolygon } from './planGeometry.ts'
import { straightenFloorPlanWalls } from './floorPlanAngles.ts'
import type { DesignOperation, DesignOption, DesignProposal } from './proposal.ts'
import { floorPlanTraceLimits, validCornerMatches, type FloorPlanReference, type FloorPlanTrace, type TracedOpeningType } from './floorPlanTrace.ts'

export type FloorPlanImage = { name: string; dataUrl: string; width: number; height: number }
export type PlanCalibration = { start: Point; end: Point; distance: number }
export type FloorPlanImportResult = { option: DesignOption | null; issue: string; warnings: string[] }

const snapDistance = 0.13
const defaultWindowHead = 2.1
const minimumWindowHeadroom = .2
const minimumOpeningHeight = .3
const minimumWindowSill = .3
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const interpolate = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

export function canImportOntoFloor(floor: FloorLevel) {
  return !floor.walls.length && !floor.models.length && !floor.rooms.length && !floor.roofs?.length && !floor.floorFootprints?.length
}

export function floorPlanScale(image: Pick<FloorPlanImage, 'width' | 'height'>, calibration: PlanCalibration) {
  const pixels = Math.hypot((calibration.start.x - calibration.end.x) * image.width, (calibration.start.y - calibration.end.y) * image.height)
  return pixels >= 10 && Number.isFinite(calibration.distance) && calibration.distance > 0 ? calibration.distance / pixels : null
}

export function floorBelowImport(floors: FloorLevel[], target: FloorLevel) {
  return floors.filter(floor => floor.elevation < target.elevation).sort((a, b) => b.elevation - a.elevation)[0]
}

export function lowerFloorReference(lower: FloorLevel | undefined, ...dimensions: [] | [number, number]): FloorPlanReference | undefined {
  if (!lower?.walls.length) return
  const walls = (dimensions.length ? [...lower.walls] : lower.walls.filter(w => w.kind === 'external'))
    .sort((a, b) => Number(b.kind === 'external') - Number(a.kind === 'external'))
    .slice(0, floorPlanTraceLimits.walls)
  if (!walls.length) return
  return { ...(dimensions.length ? { imageWidthMetres: dimensions[0], imageHeightMetres: dimensions[1] } : { basis: 'lower-boundary' as const }),
    walls: walls.map(({ start, end, kind }) =>
    [start.x, start.y, end.x, end.y, kind === 'external' ? 1 : 0]) }
}

// A provisional image rectangle for building walls at architectural scale. The
// exterior faces are matched and checked before a boundary import can be applied.
export function boundaryImagePlacement(trace: FloorPlanTrace, lower: FloorLevel) {
  const endpoints = (walls: FloorPlanTrace['walls']) => walls.filter(w => w.kind === 'external').flatMap(w => [w.start, w.end])
  const upper = bounds(endpoints(trace.walls)), below = bounds(endpoints(lower.walls))
  const width = (below.maxX - below.minX) / (upper.maxX - upper.minX)
  const length = (below.maxY - below.minY) / (upper.maxY - upper.minY)
  if (!(width > 0 && length > 0 && Math.max(width, length) <= 300)) return null
  return { width, length, position: { x: below.minX - upper.minX * width, y: below.minY - upper.minY * length } }
}

function matchedImageOrigin(trace: FloorPlanTrace, reference: FloorPlanReference, width: number, height: number): Point | null {
  if (!validCornerMatches(trace.cornerMatches, trace.walls.length, reference.walls.length)) return null
  const corners: Point[] = [], offsets: Point[] = []
  for (const [upperId, lowerId] of trace.cornerMatches) {
    const wall = trace.walls[Math.floor(upperId / 2)]
    const upper = upperId % 2 ? wall.end : wall.start
    const [x1, y1, x2, y2] = reference.walls[Math.floor(lowerId / 2)]
    const lower = lowerId % 2 ? { x: x2, y: y2 } : { x: x1, y: y1 }
    const offset = { x: lower.x - upper.x * width, y: lower.y - upper.y * height }
    // A rotation, a scale mismatch or conflicting pairs cannot be resolved by moving the image.
    if (offsets.some(other => length(other, offset) > .25)) return null
    if (corners.some(other => length(lower, other) < .05)) continue
    corners.push(lower)
    offsets.push(offset)
  }
  if (!corners.some(a => corners.some(b => length(a, b) >= 1))) return null
  return { x: offsets.reduce((sum, p) => sum + p.x, 0) / offsets.length,
    y: offsets.reduce((sum, p) => sum + p.y, 0) / offsets.length }
}

// Repeated offsets between exterior corners vote for an alignment, even if
// adjoining walls were split or the two storeys have different footprints.
function outlineOrigin(trace: FloorPlanTrace, reference: FloorPlanReference, width: number, height: number): Point | null {
  const distinct = (points: Point[]) => points.filter((p, i) => !points.slice(0, i).some(q => length(p, q) < .08))
  const upper = distinct(trace.walls.filter(w => w.kind === 'external').flatMap(w => [w.start, w.end])
    .map(p => ({ x: p.x * width, y: p.y * height })))
  const lower = distinct(reference.walls.filter(w => w[4]).flatMap(([x, y, x2, y2]) => [{ x, y }, { x: x2, y: y2 }]))
  if (Math.min(lower.length, upper.length) < 3) return null
  const bins = new Map<string, { x: number; y: number; count: number }>()
  for (const p of upper) for (const q of lower) {
    const dx = q.x - p.x, dy = q.y - p.y
    const key = `${Math.round(dx / .25)},${Math.round(dy / .25)}`
    const bin = bins.get(key) ?? { x: 0, y: 0, count: 0 }
    bin.x += dx; bin.y += dy; bin.count++
    bins.set(key, bin)
  }
  const candidates: Array<{ offset: Point; votes: number; error: number }> = []
  for (const bin of [...bins.values()].sort((a, b) => b.count - a.count).slice(0, 32)) {
    const guess = { x: bin.x / bin.count, y: bin.y / bin.count }
    const pairs: Array<{ p: Point; q: Point; error: number }> = []
    for (const p of upper) for (const q of lower) {
      const error = Math.hypot(p.x + guess.x - q.x, p.y + guess.y - q.y)
      if (error <= .25) pairs.push({ p, q, error })
    }
    const used = new Set<Point>()
    const matches = pairs.sort((a, b) => a.error - b.error).filter(({ p, q }) => {
      if (used.has(p) || used.has(q)) return false
      used.add(p); used.add(q); return true
    })
    if (matches.length < Math.max(3, .45 * Math.min(upper.length, lower.length))) continue
    const a = matches[0].p
    const b = matches.reduce((best, m) => length(a, m.p) > length(a, best) ? m.p : best, a)
    const span = length(a, b)
    if (span < 1 || !matches.some(({ p }) => Math.abs((p.x-a.x)*(b.y-a.y) - (p.y-a.y)*(b.x-a.x)) / span > .5)) continue
    candidates.push({ offset: { x: matches.reduce((sum, m) => sum + m.q.x - m.p.x, 0) / matches.length,
      y: matches.reduce((sum, m) => sum + m.q.y - m.p.y, 0) / matches.length },
      votes: matches.length, error: matches.reduce((sum, m) => sum + m.error, 0) / matches.length })
  }
  candidates.sort((a, b) => b.votes - a.votes || a.error - b.error)
  const best = candidates[0]
  if (!best || candidates.some(c => c.votes === best.votes && length(c.offset, best.offset) > .35 && c.error <= best.error + .06)) return null
  return best.offset
}

function projectionFraction(point: Point, start: Point, end: Point) {
  const dx = end.x - start.x, dy = end.y - start.y
  return ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy || 1)
}

function wallsOverlap(a: Wall, b: Wall) {
  const start = projectionFraction(b.start, a.start, a.end)
  const end = projectionFraction(b.end, a.start, a.end)
  if (length(b.start, interpolate(a.start, a.end, start)) > .015 ||
      length(b.end, interpolate(a.start, a.end, end)) > .015) return false
  return (Math.min(1, Math.max(start, end)) - Math.max(0, Math.min(start, end))) * getWallLength(a) > .02
}

function usableWalls(tracedWalls: Wall[]) {
  // Keep the longer outline walls first when the trace contradicts itself.
  const candidates = [...tracedWalls].sort((a, b) =>
    Number(b.kind === 'external') - Number(a.kind === 'external') || getWallLength(b) - getWallLength(a))
  const exteriorWalls: Wall[] = []
  const accepted: Wall[] = []
  for (const wall of candidates) {
    if (getWallLength(wall) < .15 || accepted.some(other => wallsOverlap(wall, other))) continue
    if (!wallDoesNotCrossOtherWalls({ movingWall: wall, tolerance: .015, walls: exteriorWalls })) continue
    accepted.push(wall)
    if (wall.kind === 'external') exteriorWalls.push(wall)
  }
  const collapsed = getCollapsedWallIds(accepted)
  const usable = new Set(accepted.filter(wall => !collapsed.has(wall.id)))
  return new Set(tracedWalls.filter(wall => usable.has(wall)))
}

function snapTracedWalls(walls: Wall[]) {
  const nodes: Point[] = []
  const node = (point: Point) => {
    const match = nodes.find(candidate => length(point, candidate) <= snapDistance)
    if (match) return match
    nodes.push(point)
    return point
  }
  const joined = walls.map(wall => ({ ...wall, start: node(wall.start), end: node(wall.end) }))
  const junctions = new Map<Point, Point>()
  for (const wall of joined) for (const endpoint of [wall.start, wall.end]) {
    if (junctions.has(endpoint) || joined.some(other => other !== wall && (other.start === endpoint || other.end === endpoint))) continue
    let closestDistance = snapDistance
    let closest = endpoint
    for (const host of joined) {
      if (wall === host) continue
      const along = projectionFraction(endpoint, host.start, host.end)
      if (along <= 0 || along >= 1) continue
      const projection = interpolate(host.start, host.end, along)
      const distance = length(endpoint, projection)
      if (distance > closestDistance) continue
      const dot = (wall.end.x - wall.start.x) * (host.end.x - host.start.x) + (wall.end.y - wall.start.y) * (host.end.y - host.start.y)
      if (Math.abs(dot) > 0.8 * length(wall.start, wall.end) * length(host.start, host.end)) continue
      closest = projection
      closestDistance = distance
    }
    junctions.set(endpoint, closest)
  }
  return straightenFloorPlanWalls(joined.map(wall => ({
    ...wall, start: junctions.get(wall.start) ?? wall.start, end: junctions.get(wall.end) ?? wall.end,
  })))
}

function roomFunction(name: string): RoomFunction | undefined {
  if (/\b(bed\s?room|bed)\b/i.test(name)) return 'bedroom'
  if (/\b(bath\s?room|en[ -]?suite|bath|shower)\b/i.test(name)) return 'bathroom'
  if (/\b(kitchen|diner)\b/i.test(name)) return 'kitchen-diner'
  if (/\b(lounge|living|sitting)\b/i.test(name)) return 'living-room'
  if (/\b(landing|hallway|hall)\b/i.test(name)) return 'landing'
  if (/\butility\b/i.test(name)) return 'utility'
  if (/\b(office|study)\b/i.test(name)) return 'office'
  if (/\b(wc|cloakroom)\b/i.test(name)) return 'cloakroom'
}

const garageRoom = /\bgarages?\b/i

function openingType(type: TracedOpeningType, wall: Wall, center: number, width: number, garages: Point[][]): TracedOpeningType {
  if (type.kind === 'window' || wall.kind !== 'external' || type.doorStyle === 'garage') return type
  const angle = getWallAngle(wall)
  const position = interpolate(wall.start, wall.end, center / getWallLength(wall))
  const besideGarage = width >= 1.8 && [-1, 1].some(side => {
    const distance = side * (wall.thickness / 2 + .12)
    const point = { x: position.x - Math.sin(angle) * distance, y: position.y + Math.cos(angle) * distance }
    return garages.some(polygon => pointInPolygon(point, polygon))
  })
  if (besideGarage) return { kind: 'door', doorStyle: 'garage' }
  if (type.doorStyle === 'patio' || width >= 2 && width <= 4.5 && type.doorLeaves !== 1) return { kind: 'door', doorStyle: 'patio' }
  return type
}

function modelForOpening(definition: ModelDefinition, id: string, wall: Wall, walls: Wall[], center: number, bottom: number) {
  const offset = center - (definition.openingCenterOffset ?? 0)
  if (getDoorWallOffset(wall, walls, definition, offset) === null) return null
  const position = interpolate(wall.start, wall.end, offset / getWallLength(wall))
  const rotation = getWallAngle(wall)
  const model: PlacedModel = { id, modelId: definition.id, position, rotation, scale: 1, wallAttachment: { wallId: wall.id, offset, side: 1 },
    ...(definition.wallMount === 'window' && { wallOpeningBottom: bottom }) }
  const placement = { id, wallId: wall.id, position, rotation, offset: center, width: cutoutWidth(definition), height: definition.height }
  const operation: DesignOperation = definition.wallMount === 'window'
    ? { type: 'create-window', ...placement, bottom }
    : { type: 'create-doorway', ...placement, side: 1, roomId: '' }
  return { model, operation }
}

function floorProposal(id: string, projectId: string, revision: string, floor: FloorLevel, method: 'plan-import' | 'opening-fit' | 'floor-alignment',
  operations: DesignOperation[], warnings: string[], rooms: DesignProposal['rooms'] = []): DesignProposal {
  return { version: 1, id, projectId, floorId: floor.id, floorName: floor.name, sourceRevision: revision,
    method, workspaceSignature: '', stairId: '', priority: 'bedrooms',
    requirements: { bedrooms: 1, bathrooms: 1, landing: 'standard', bathroom: 'standard', primaryBedroom: 'standard', oppositeBedroom: null },
    assumptions: [], rooms, operations, validation: { passed: true, checks: [] }, warnings, tradeoff: '',
    preserved: { wallIds: [], openingIds: [], stairId: '', stairOpenings: [] }, landingRoute: [], layoutAxis: 0,
    metrics: { smallestBedroom: 0, bedroomArea: 0, bathroomArea: 0, landingArea: 0, circulationWidth: 0,
      daylitBedrooms: 0, landingDaylight: false, usableArea: rooms.reduce((area, room) => area + room.area, 0) },
  }
}

export function installedFloorAlignment(floor: FloorLevel, projectId: string, revision: string): DesignOption {
  return { proposal: floorProposal('align-' + floor.id, projectId, revision, floor, 'floor-alignment', [], []),
    edits: { walls: floor.walls, rooms: floor.rooms, models: floor.models, removedModelIds: floor.models.map(m => m.id),
      groundImage: floor.groundImage, floorFootprints: floor.floorFootprints } }
}

function storedDoorType(type: TracedOpeningType): WallOpening['traceDoor'] {
  if (type.kind === 'door') return type.doorStyle ?? (type.doorLeaves === 1 ? 'single' : type.doorLeaves === 2 ? 'double' : undefined)
}

export function buildFloorPlanImport({ trace, image, calibration, floor, models, projectId, revision, id, partitionThickness, reference, imageOrigin }: {
  trace: FloorPlanTrace; image: FloorPlanImage; calibration: PlanCalibration | Pick<GroundImage, 'position' | 'width' | 'length'>; floor: FloorLevel; reference?: FloorPlanReference; imageOrigin?: Point;
  models: ReadonlyMap<string, ModelDefinition>; projectId: string; revision: string; id: string; partitionThickness: number;
}): FloorPlanImportResult {
  if (!canImportOntoFloor(floor)) return { option: null, issue: 'Choose an empty floor to import the plan.', warnings: [] }
  const scale = 'start' in calibration ? floorPlanScale(image, calibration) : null
  const width = 'width' in calibration ? calibration.width : image.width * (scale ?? 0)
  const height = 'length' in calibration ? calibration.length : image.height * (scale ?? 0)
  if (!(width > 0 && height > 0 && Math.max(width, height) <= 300)) return { option: null, issue: 'Check the scale points and enter their actual distance in metres.', warnings: [] }
  if (!trace.walls.length) return { option: null, issue: 'No walls were found. Try a clearer floor plan.', warnings: [] }

  const origin = 'position' in calibration ? calibration.position : imageOrigin ?? (reference && (outlineOrigin(trace, reference, width, height) ?? matchedImageOrigin(trace, reference, width, height)))
  const position = origin ?? { x: 0, y: 0 }
  const toMetres = (point: Point): Point => ({ x: position.x + point.x * width, y: position.y + point.y * height })
  const groundImage: GroundImage = { dataUrl: image.dataUrl, name: image.name, position,
    width, length: height, opacity: .45, visible: true }
  const tracedWalls = snapTracedWalls(trace.walls.map((wall, index) => ({ ...wall, start: toMetres(wall.start), end: toMetres(wall.end),
    id: `${id}-wall-${index}`, thickness: wall.kind === 'external' ? .3 : partitionThickness, height: floor.roomHeight })))
  const keptWalls = usableWalls(tracedWalls)
  const walls = [...keptWalls]
  if (!walls.length) return { option: null, issue: 'The trace contained no usable walls. Try tracing the image again.', warnings: [] }
  const topology = buildWallTopology(walls)
  const labels = trace.labels.flatMap(label => label.name.trim() ? [{ point: toMetres(label.point), name: label.name.trim() }] : [])
  const rooms = topology.rooms.map((room, index) => {
    const label = labels.find(label => pointInPolygon(label.point, room.polygon))
    const labelPoint = label?.point ?? room.polygon.reduce((total, point) => ({
      x: total.x + point.x / room.polygon.length, y: total.y + point.y / room.polygon.length,
    }), { x: 0, y: 0 })
    return { ...room, id: `${id}-room-${index}`, name: label?.name ?? `Room ${index + 1}`, labelPoint, function: roomFunction(label?.name ?? '') }
  })
  const garages = rooms.filter(room => garageRoom.test(room.name)).map(room => room.polygon)
  const warnings: string[] = []
  if (reference && !origin) warnings.push('Automatic alignment is uncertain. Use Match corners to position this floor.')
  const omittedWalls = tracedWalls.length - walls.length
  if (omittedWalls) warnings.push(`Skipped ${omittedWalls} short or conflicting wall ${omittedWalls === 1 ? 'segment' : 'segments'}.`)
  if (!topology.rooms.length) warnings.push('No enclosed rooms were detected. Join the walls in the main editor to create rooms.')

  const placed: PlacedModel[] = []
  const operations: DesignOperation[] = walls.map(wall => ({ ...wall, type: 'create-partition' }))
  const spans = new Map<string, Array<[number, number]>>()
  const defaults = floorPlanOpeningDefaults(id, models)
  const usedPresets = new Map<string, ModelDefinition>()
  let omitted = 0
  let unfitted = 0
  for (const [index, opening] of trace.openings.entries()) {
    const wall = tracedWalls[opening.wallIndex]
    if (!keptWalls.has(wall)) { omitted++; continue }
    const wallLength = getWallLength(wall)
    const start = Math.max(.03, wallLength * opening.start), end = Math.min(wallLength - .03, wallLength * opening.end)
    const tracedWidth = end - start
    const isWindow = opening.kind === 'window'
    const used = spans.get(wall.id) ?? []
    if (tracedWidth < .3) { omitted++; continue }
    const offset = (start + end) / 2
    const type = openingType(opening, wall, offset, tracedWidth, garages)
    const head = isWindow ? Math.min(defaultWindowHead, wall.height - minimumWindowHeadroom) : wall.height
    if (head < minimumOpeningHeight) { omitted++; continue }
    const fitsSpan = (width: number) => offset - width / 2 >= .03 - 1e-6 && offset + width / 2 <= wallLength - .03 + 1e-6 &&
      !used.some(([a, b]) => offset - width / 2 < b - 1e-6 && offset + width / 2 > a + 1e-6)
    const instanceId = `${id}-opening-${index}`
    const height = isWindow ? Math.min(tracedWidth <= .7 ? .6 : 1.2, head - minimumWindowSill) :
      Math.min(type.doorStyle === 'garage' ? 2.1 : type.doorStyle === 'patio' ? 2.08 : 2.021, head)
    const candidates = matchingFloorPlanOpenings(defaults, wall.kind, type, tracedWidth)
    const fitted = candidates.find(candidate =>
      candidate.height <= (isWindow ? head - minimumWindowSill + 1e-6 : head + 1e-6) && fitsSpan(cutoutWidth(candidate)) &&
      getDoorWallOffset(wall, walls, candidate, offset - (candidate.openingCenterOffset ?? 0)) !== null)
    const definition = fitted ?? (type.doorStyle === 'garage' && wall.kind !== 'external' ? undefined :
      sizedFloorPlanOpening(instanceId, type, tracedWidth, height))
    const placement = definition && fitsSpan(cutoutWidth(definition)) &&
      modelForOpening(definition, instanceId, wall, walls, offset, isWindow ? head - definition.height : 0)
    if (!definition || !placement) {
      const bottom = isWindow ? Math.min(.9, Math.max(0, head - minimumOpeningHeight)) : 0
      const openingHeight = isWindow ? head - bottom : height
      if (!fitsSpan(tracedWidth) || getDoorWallOffset(wall, walls, { id: '', width: tracedWidth, height: openingHeight }, offset) === null) {
        omitted++; continue
      }
      wall.openings = [...(wall.openings ?? []), { id: instanceId, modelId: 'unfitted-opening', center: offset, width: tracedWidth,
        bottom, height: openingHeight, unfitted: true, traceDoor: storedDoorType(type) }]
      used.push([start, end]); spans.set(wall.id, used)
      unfitted++
      continue
    }
    const width = cutoutWidth(definition)
    if (isFloorPlanImportModel(definition.id)) usedPresets.set(definition.id, definition)
    placed.push(placement.model)
    used.push([offset - width / 2, offset + width / 2]); spans.set(wall.id, used)
    operations.push(placement.operation)
  }
  if (unfitted) warnings.push(`${unfitted} ${unfitted === 1 ? 'opening was' : 'openings were'} kept without a model. Fit them in the main editor.`)
  if (omitted) warnings.push(`Skipped ${omitted} ${omitted === 1 ? 'opening' : 'openings'} that did not fit the traced walls.`)
  const built = syncWallOpenings({ ...floor, walls, models: placed }, new Map([...models, ...usedPresets]))
  const option: DesignOption = {
    edits: { walls: built.walls, models: placed, rooms: rooms.map(({ id, name, signature, function: purpose }) => ({ id, name, signature, function: purpose })),
      groundImage, modelDefinitions: [...usedPresets.values()] },
    proposal: floorProposal(id, projectId, revision, floor, 'plan-import', operations, warnings,
      rooms.map(room => ({ ...room, function: room.function ?? 'living-room', windowIds: [] }))),
  }
  return { option, issue: '', warnings }
}

export function buildImportedOpeningFit({ floor, models, projectId, revision, id }: {
  floor: FloorLevel; models: ReadonlyMap<string, ModelDefinition>; projectId: string; revision: string; id: string;
}): FloorPlanImportResult {
  const garageSignatures = new Set(floor.rooms.filter(room => garageRoom.test(room.name)).map(room => room.signature))
  const garages = garageSignatures.size
    ? buildWallTopology(floor.walls, { floorFootprints: floor.floorFootprints }).rooms
      .filter(room => garageSignatures.has(room.signature)).map(room => room.polygon)
    : []
  const defaults = floorPlanOpeningDefaults(id, models)
  const placed: PlacedModel[] = []
  const operations: DesignOperation[] = []
  const usedPresets = new Map<string, ModelDefinition>()
  let unmatched = 0
  for (const wall of floor.walls) for (const opening of wall.openings ?? []) {
    if (!opening.unfitted) continue
    const savedType: TracedOpeningType = opening.bottom > .05 ? { kind: 'window' } :
      { kind: 'door', doorStyle: opening.traceDoor === 'patio' || opening.traceDoor === 'garage' ? opening.traceDoor : undefined,
        doorLeaves: opening.traceDoor === 'single' ? 1 : opening.traceDoor === 'double' ? 2 : undefined }
    const type = openingType(savedType, wall, opening.center, opening.width, garages)
    const exactPreset = matchingFloorPlanOpenings(defaults, wall.kind, type, opening.width)
      .find(definition => Math.abs(cutoutWidth(definition) - opening.width) < 1e-6 && Math.abs(definition.height - opening.height) < 1e-6)
    const definition = exactPreset ?? (type.doorStyle === 'garage' && wall.kind !== 'external' ? undefined :
      sizedFloorPlanOpening(`${id}-${placed.length}`, type, opening.width, opening.height))
    const fitsHeight = opening.bottom + opening.height <= wall.height + 1e-6
    const overlaps = wall.openings?.some(other => other !== opening &&
      Math.abs(other.center - opening.center) < (other.width + opening.width) / 2 - 1e-6 &&
      other.bottom < opening.bottom + opening.height - 1e-6 && opening.bottom < other.bottom + other.height - 1e-6)
    const placement = definition && fitsHeight && !overlaps &&
      modelForOpening(definition, opening.id, wall, floor.walls, opening.center, opening.bottom)
    if (!definition || !placement) { unmatched++; continue }
    if (isFloorPlanImportModel(definition.id)) usedPresets.set(definition.id, definition)
    placed.push(placement.model)
    operations.push(placement.operation)
  }
  if (!placed.length) return { option: null, issue: 'No traced cutouts on this floor could be fitted automatically.', warnings: [] }
  const warnings = unmatched ? [`${unmatched} ${unmatched === 1 ? 'cutout remains open' : 'cutouts remain open'} for manual fitting.`] : []
  const fitted = syncWallOpenings({ ...floor, models: [...floor.models, ...placed] }, new Map([...models, ...usedPresets]))
  return {
    option: { proposal: floorProposal(id, projectId, revision, floor, 'opening-fit', operations, warnings),
      edits: { walls: fitted.walls, models: placed, rooms: floor.rooms, modelDefinitions: [...usedPresets.values()] } },
    issue: '', warnings,
  }
}
