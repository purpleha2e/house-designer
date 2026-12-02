import { getWallAngle, getWallLength, openingBelongsToModel, type ModelPlacement } from './modelPlacement.ts'
import { getWallBodyFaceRange } from './wallEngine/wallBodyPerimeter.ts'
import { bayPaneGroups, defaultBayEdgeDistance, getBayFaceDesign, hasJoinedBayCorners, isFittedBayWindow, validateWindowDesign, windowDefinition,
  type BayWindowFace, type WindowDesign } from './windowDesign.ts'
import { WINDOW_WALL_FACE_INSET_METERS } from './wallMountedReveal.ts'
import type { ModelDefinition } from './models/modelLibrary'
import type { FloorLevel, PlacedModel, Point, Wall, WallOpening } from './types.ts'

const joinTolerance = .06

export function getBaySillRange(bayId: string, models: PlacedModel[], walls: Wall[], definitions: ReadonlyMap<string, ModelDefinition>) {
  const parts = models.filter(model => model.bayWindow?.id === bayId)
  if (parts.length !== 3) return null
  const owners = new Set(parts.map(part => part.id))
  let min = .15, max = Infinity
  for (const part of parts) {
    const wall = walls.find(w => w.id === part.wallAttachment?.wallId)
    const definition = definitions.get(part.modelId)
    if (!wall || !definition || !part.wallAttachment) return null
    const height = definition.height * part.scale
    max = Math.min(max, wall.height - height - .1)
    const width = part.wallOpeningFit?.width ?? definition.width * part.scale * (part.widthScale ?? 1)
    const center = part.wallAttachment.offset + (part.wallOpeningFit?.centerOffset ?? 0)
    const bottom = part.wallOpeningBottom ?? .9
    for (const opening of wall.openings ?? []) {
      if (opening.unfitted || openingBelongsToModel(opening, owners, wall.id) ||
          Math.abs(opening.center - center) >= (opening.width + width) / 2) continue
      if (opening.bottom >= bottom + height - 1e-6) max = Math.min(max, opening.bottom - height)
      else if (opening.bottom + opening.height <= bottom + 1e-6) min = Math.max(min, opening.bottom + opening.height)
      else return null
    }
  }
  return max >= min ? { min, max } : null
}

type FittedBayFace = Omit<ModelPlacement, 'floorId' | 'wallAttachment'> & {
  face: BayWindowFace
  design: WindowDesign
  opening: { width: number; centerOffset: number; junctions?: WallOpening['junctions'] }
  wallAttachment: NonNullable<ModelPlacement['wallAttachment']>
}

function findBayWalls(walls: Wall[], frontWallId: string) {
  const front = walls.find(wall => wall.id === frontWallId)
  if (!front || front.kind !== 'external') return null
  const frontLength = getWallLength(front)
  if (frontLength <= joinTolerance) return null
  const ux = (front.end.x - front.start.x) / frontLength
  const uy = (front.end.y - front.start.y) / frontLength
  const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) <= joinTolerance

  function sideWall(joint: Point, along: -1 | 1) {
    const returns = walls.flatMap(wall => {
      if (wall === front || wall.kind !== 'external') return []
      const startsAtJoint = near(wall.start, joint)
      if (!startsAtJoint && !near(wall.end, joint)) return []
      const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y
      const length = Math.hypot(dx, dy)
      const direction = startsAtJoint ? 1 : -1
      const setback = direction * (ux * dy - uy * dx)
      const flare = along * direction * (dx * ux + dy * uy)
      if (length <= joinTolerance || Math.abs(setback) < .15 * length || flare < -joinTolerance) return []
      const back = startsAtJoint ? wall.end : wall.start
      if (flare < .15 * length) {
        // A square return joins an outward shoulder, or has a free end in an unfinished plan.
        const continuations = walls.flatMap(next => {
          if (next === wall || next === front || next.kind !== 'external') return []
          return near(next.start, back) ? [next.end] : near(next.end, back) ? [next.start] : []
        })
        if (continuations.length && !continuations.some(point => {
          const x = point.x - back.x, y = point.y - back.y
          return along * (x * ux + y * uy) > .8 * Math.hypot(x, y)
        })) return []
      }
      return [{ wall, startsAtJoint, setback, back }]
    })
    return returns.length === 1 ? returns[0] : null
  }

  const start = sideWall(front.start, -1)
  const end = sideWall(front.end, 1)
  if (!start || !end || start.wall === end.wall || start.setback * end.setback <= 0) return null
  // A rectangular room also has two perpendicular returns. A bay opens back into the house.
  if (walls.some(wall => wall.kind === 'external' && ((near(wall.start, start.back) && near(wall.end, end.back)) ||
    (near(wall.end, start.back) && near(wall.start, end.back))))) return null
  const frontSide = start.setback > 0 ? -1 : 1
  const parts = [
    { wall: start.wall, followsWall: !start.startsAtJoint, face: frontSide === 1 ? 'left' : 'right',
      joinStart: start.startsAtJoint ? front.id : undefined, joinEnd: !start.startsAtJoint ? front.id : undefined },
    { wall: front, followsWall: true, face: 'centre', joinStart: start.wall.id, joinEnd: end.wall.id },
    { wall: end.wall, followsWall: end.startsAtJoint, face: frontSide === 1 ? 'right' : 'left',
      joinStart: end.startsAtJoint ? front.id : undefined, joinEnd: !end.startsAtJoint ? front.id : undefined },
  ] as const
  return { frontSide, parts }
}

export function fitBayWindowToWalls(design: WindowDesign, walls: Wall[], frontWallId: string): FittedBayFace[] | null {
  if (!isFittedBayWindow(design)) return null
  const bay = findBayWalls(walls, frontWallId)
  if (!bay) return null
  const { frontSide, parts } = bay
  const joined = hasJoinedBayCorners(design)
  const edgeDistance = design.bayEdgeDistance ?? defaultBayEdgeDistance
  if (!Number.isFinite(edgeDistance) || edgeDistance < 0) return null
  const highestSill = Math.min(...parts.map(({ wall }) => wall.height)) - design.height - .1
  if (highestSill < .15) return null
  const wallOpeningBottom = Math.min(design.baySillHeight ?? .9, highestSill)
  const fitted: FittedBayFace[] = []

  for (const part of parts) {
    const { wall, followsWall, face } = part
    const joinStart = joined ? part.joinStart : undefined
    const joinEnd = joined ? part.joinEnd : undefined
    const length = getWallLength(wall)
    const side = followsWall === (frontSide === 1) ? 1 : -1
    const inside = getWallBodyFaceRange(walls, wall, side === 1 ? -1 : 1)
    const outside = getWallBodyFaceRange(walls, wall, side)
    const left = joinStart ? 0 : outside.start + edgeDistance
    const right = joinEnd ? length : outside.end - edgeDistance
    if ((!joinStart && left < Math.max(0, inside.start) - 1e-6) ||
        (!joinEnd && right > Math.min(length, inside.end) + 1e-6)) {
      // A square-ended frame and reveal must clear the corner across the wall thickness.
      return null
    }
    const startSlope = joinStart ? (outside.start - inside.start) / wall.thickness : 0
    const endSlope = joinEnd ? (outside.end - inside.end) / wall.thickness : 0
    const frameInset = WINDOW_WALL_FACE_INSET_METERS + design.depth / 2
    const frameLeft = joinStart ? outside.start - frameInset * startSlope : left
    const frameRight = joinEnd ? outside.end - frameInset * endSlope : right
    const fittedDesign = getBayFaceDesign(design, face, frameRight - frameLeft)
    if (joinStart || joinEnd) {
      fittedDesign.frameMitres = side === 1 ? { left: startSlope, right: endSlope } : { left: -endSlope, right: -startSlope }
    }
    if (validateWindowDesign(fittedDesign)) return null
    if (wall.openings?.some(opening => !opening.unfitted &&
      opening.center - opening.width / 2 < right && opening.center + opening.width / 2 > left &&
      opening.bottom < wallOpeningBottom + design.height && opening.bottom + opening.height > wallOpeningBottom)) return null
    const offset = (frameLeft + frameRight) / 2
    const rotation = getWallAngle(wall) + (side === 1 ? 0 : Math.PI)
    const position = { x: wall.start.x + (wall.end.x - wall.start.x) * offset / length,
      y: wall.start.y + (wall.end.y - wall.start.y) * offset / length }
    fitted.push({ face, design: fittedDesign, position, rotation, wallOpeningBottom, opening: {
      width: right - left, centerOffset: (left + right) / 2 - offset,
      junctions: joinStart || joinEnd ? { start: joinStart, end: joinEnd } : undefined,
    },
      wallAttachment: { wallId: wall.id, offset, side } })
  }
  return fitted
}

export function makeFittedBayParts(variety: ModelDefinition, faces: FittedBayFace[], bayId: string, createId: () => string,
  previous: PlacedModel[] = []) {
  return faces.map(({ design, face, opening, ...mount }) => {
    const old = previous.find(model => model.bayWindow?.face === face)
    const definition = windowDefinition(old?.modelId ?? `custom-window-${createId()}`, `${variety.name} · ${face}`, design)
    const instance: PlacedModel = { ...mount, id: old?.id ?? createId(), modelId: definition.id, scale: 1,
      bayWindow: { id: bayId, varietyId: variety.id, face,
        ...(old?.bayWindow?.customSillHeight && { customSillHeight: true as const }) },
      ...(opening.junctions && { wallOpeningFit: { ...opening, junctions: opening.junctions } }) }
    return { definition, instance, face }
  })
}

export function clearFittedBayOpenings(walls: Wall[], ownerIds: ReadonlySet<string>) {
  return walls.map(wall => ({ ...wall, openings: wall.openings?.filter(opening => !openingBelongsToModel(opening, ownerIds, wall.id)) }))
}

/** Older house files saved the three rectangular models with names from their source bay. */
export function linkSavedBayWindows(floor: FloorLevel, definitions: ReadonlyMap<string, ModelDefinition>): FloorLevel {
  const unlinked = floor.models.filter(model => !model.bayWindow && model.wallAttachment &&
    definitions.get(model.modelId)?.windowDesign?.rebatedSashes)
  if (!unlinked.length) return floor
  const varieties = [...definitions.values()].filter(variety => isFittedBayWindow(variety.windowDesign))
  const linked = new Map<string, PlacedModel['bayWindow']>()
  for (const centre of unlinked) {
    const name = definitions.get(centre.modelId)?.name
    const matches = varieties.filter(variety => name === `${variety.name} · centre`)
    if (matches.length !== 1) continue
    const variety = matches[0]
    const bay = findBayWalls(floor.walls, centre.wallAttachment!.wallId)
    if (!bay) continue
    const parts = bayPaneGroups.map(face => {
      const wallId = bay.parts.find(candidate => candidate.face === face)?.wall.id
      return unlinked.filter(model => !linked.has(model.id) && model.wallAttachment?.wallId === wallId &&
        definitions.get(model.modelId)?.name === `${variety.name} · ${face}`)
    })
    if (parts.some(matches => matches.length !== 1)) continue
    parts.forEach(([model], index) => linked.set(model.id, { id: centre.id, varietyId: variety.id, face: bayPaneGroups[index] }))
  }
  return linked.size ? { ...floor, models: floor.models.map(model => linked.has(model.id)
    ? { ...model, bayWindow: linked.get(model.id) } : model) } : floor
}

/** Repair stale frame widths only when the saved cutout and attachment still match the wall fit. */
export function repairSavedBayFaceWidths(floors: FloorLevel[], definitions: ReadonlyMap<string, ModelDefinition>) {
  const uses = new Map<string, number>()
  for (const { models } of floors) for (const model of models) {
    uses.set(model.modelId, (uses.get(model.modelId) ?? 0) + 1)
  }
  const repaired: ModelDefinition[] = []
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
  for (const floor of floors) {
    const groups = new Map<string, PlacedModel[]>()
    for (const model of floor.models) {
      if (!model.bayWindow || !model.wallOpeningFit) continue
      const id = model.bayWindow.id
      const group = groups.get(id)
      if (group) group.push(model)
      else groups.set(id, [model])
    }
    for (const parts of groups.values()) {
      const centre = parts.find(part => part.bayWindow?.face === 'centre')
      if (parts.length !== 3 || !centre?.wallAttachment || !centre.bayWindow) continue
      const variety = definitions.get(centre.bayWindow.varietyId)?.windowDesign
      if (!variety || !hasJoinedBayCorners(variety)) continue
      const walls = clearFittedBayOpenings(floor.walls, new Set(parts.map(part => part.id)))
      const fit = fitBayWindowToWalls({ ...variety, baySillHeight: centre.wallOpeningBottom ?? variety.baySillHeight },
        walls, centre.wallAttachment.wallId)
      for (const face of fit ?? []) {
        const model = parts.find(part => part.bayWindow?.face === face.face)
        const attachment = model?.wallAttachment
        const opening = model?.wallOpeningFit
        if (!model || !attachment || !opening || uses.get(model.modelId) !== 1 ||
          model.scale !== 1 || (model.widthScale ?? 1) !== 1 || (model.depthScale ?? 1) !== 1 || model.flipped || model.mirrored ||
          attachment.wallId !== face.wallAttachment.wallId || attachment.side !== face.wallAttachment.side ||
          !near(attachment.offset, face.wallAttachment.offset) || !near(opening.width, face.opening.width) ||
          !near(opening.centerOffset, face.opening.centerOffset) || opening.junctions.start !== face.opening.junctions?.start ||
          opening.junctions.end !== face.opening.junctions?.end) continue
        const definition = definitions.get(model.modelId)
        const design = definition?.windowDesign
        if (!definition || !design?.frameMitres || near(design.width, face.design.width) ||
          !near(design.depth, face.design.depth) || !near(design.height, face.design.height) ||
          !near(design.frameMitres.left ?? 0, face.design.frameMitres?.left ?? 0) ||
          !near(design.frameMitres.right ?? 0, face.design.frameMitres?.right ?? 0)) continue
        const corrected = { ...design, width: face.design.width }
        if (!validateWindowDesign(corrected)) {
          repaired.push({ ...definition, ...windowDefinition(definition.id, definition.name, corrected) })
        }
      }
    }
  }
  return repaired
}

export function refitBayVariety(floor: FloorLevel, variety: ModelDefinition, createId: () => string) {
  const groups = new Map<string, PlacedModel[]>()
  for (const model of floor.models) {
    const bay = model.bayWindow
    if (bay?.varietyId === variety.id) groups.set(bay.id, [...(groups.get(bay.id) ?? []), model])
  }
  if (groups.size && (!variety.windowDesign || !isFittedBayWindow(variety.windowDesign))) {
    throw new Error('Save as a new variety to change the installation type of a fitted bay.')
  }
  return [...groups].flatMap(([id, models]) => {
    const front = models.find(model => model.bayWindow?.face === 'centre')?.wallAttachment
    const walls = clearFittedBayOpenings(floor.walls, new Set(models.map(model => model.id)))
    const override = models.find(model => model.bayWindow?.customSillHeight)?.wallOpeningBottom
    const design = variety.windowDesign!
    const faces = front && fitBayWindowToWalls(override === undefined ? design : { ...design, baySillHeight: override }, walls, front.wallId)
    if (!faces || models.length !== faces.length || faces.some(face => !models.some(model =>
      model.bayWindow?.face === face.face && model.wallAttachment?.wallId === face.wallAttachment.wallId))) {
      throw new Error(`This design doesn’t fit the bay on ${floor.name}. Check the corner-to-frame distance, height and pane layout against the bay walls.`)
    }
    return makeFittedBayParts(variety, faces, id, createId, models)
  })
}
