import { getStairOpeningPolygon } from './stairSlabOpenings.ts'
import { MIN_WALL_JOIN_ANGLE_RADIANS } from './wallJoinConstraints.ts'
import type { ModelHorizontalBounds } from './models/modelLibrary.ts'
import type { Point, Wall } from './types.ts'

export const STAIR_WALL_SNAP_TOLERANCE_METERS = 0.2

type StairWallSnapOptions = {
  depth: number
  localBounds?: ModelHorizontalBounds | null
  position: Point
  rotation: number
  scale: number
  widthScale?: number
  depthScale?: number
  mirrored?: boolean
  tolerance?: number
  walls: readonly Wall[]
  width: number
}

export type StairWallSnap = {
  distance: number
  position: Point
  wallId: string
}

type WallSnapCandidate = {
  wall: Wall
  direction: Point
  normal: Point
  length: number
  minAlong: number
  maxAlong: number
  delta: number
}

const SNAP_EPSILON = 0.000001
const CORNER_JOIN_TOLERANCE_METERS = 0.03
const dot = (point: Point, origin: Point, axis: Point) =>
  (point.x - origin.x) * axis.x + (point.y - origin.y) * axis.y
const cross = (first: Point, second: Point) => first.x * second.y - first.y * second.x

function getCornerTranslation(first: WallSnapCandidate, second: WallSnapCandidate, tolerance: number) {
  const determinant = cross(first.direction, second.direction)
  const sine = Math.abs(determinant)
  if (sine < Math.sin(MIN_WALL_JOIN_ANGLE_RADIANS) - SNAP_EPSILON) return null

  // Confirm the finite wall bodies meet, including a wall that ends at the other's face.
  const offset = { x: second.wall.start.x - first.wall.start.x, y: second.wall.start.y - first.wall.start.y }
  const firstJoin = cross(offset, second.direction) / determinant
  const secondJoin = cross(offset, first.direction) / determinant
  const firstReach = second.wall.thickness / (2 * sine) + CORNER_JOIN_TOLERANCE_METERS
  const secondReach = first.wall.thickness / (2 * sine) + CORNER_JOIN_TOLERANCE_METERS
  if (firstJoin < -firstReach || firstJoin > first.length + firstReach ||
      secondJoin < -secondReach || secondJoin > second.length + secondReach) return null

  // Solve for one translation that satisfies both wall-face offsets.
  const translation = {
    x: (first.delta * second.normal.y - second.delta * first.normal.y) / determinant,
    y: (second.delta * first.normal.x - first.delta * second.normal.x) / determinant,
  }
  const distance = Math.hypot(translation.x, translation.y)
  if (distance > tolerance * Math.SQRT2 + SNAP_EPSILON) return null

  for (const { direction, minAlong, maxAlong, length } of [first, second]) {
    const along = translation.x * direction.x + translation.y * direction.y
    if (maxAlong + along <= SNAP_EPSILON || minAlong + along >= length - SNAP_EPSILON) return null
  }
  return { translation, distance }
}

/**
 * Aligns a stair aperture with a nearby corner or the nearest wall face.
 * A single wall can still push an overlapping aperture clear beyond the snap tolerance.
 */
export function snapStairApertureToWalls({
  depth,
  localBounds,
  position,
  rotation,
  scale,
  widthScale = 1,
  depthScale = 1,
  mirrored = false,
  tolerance = STAIR_WALL_SNAP_TOLERANCE_METERS,
  walls,
  width,
}: StairWallSnapOptions): StairWallSnap | null {
  const aperture = getStairOpeningPolygon(
    position,
    rotation,
    width,
    depth,
    scale,
    localBounds ?? undefined,
    widthScale,
    depthScale,
    mirrored,
  )
  let bestSnap: StairWallSnap | null = null
  const cornerCandidates: WallSnapCandidate[] = []

  for (const wall of walls) {
    const dx = wall.end.x - wall.start.x
    const dy = wall.end.y - wall.start.y
    const length = Math.hypot(dx, dy)

    if (length <= SNAP_EPSILON) {
      continue
    }

    const direction = { x: dx / length, y: dy / length }
    const normal = { x: -direction.y, y: direction.x }
    const along = aperture.map((point) => dot(point, wall.start, direction))
    const across = aperture.map((point) => dot(point, wall.start, normal))
    const minAlong = Math.min(...along)
    const maxAlong = Math.max(...along)

    if (maxAlong < -tolerance || minAlong > length + tolerance) {
      continue
    }

    const minAcross = Math.min(...across)
    const maxAcross = Math.max(...across)
    const halfThickness = wall.thickness / 2
    const overlapsWall =
      minAcross < halfThickness && maxAcross > -halfThickness
    const centerAcross = dot(position, wall.start, normal)
    const positiveDelta = halfThickness - minAcross
    const negativeDelta = -halfThickness - maxAcross
    const delta = overlapsWall
      ? Math.abs(positiveDelta) <= Math.abs(negativeDelta)
        ? positiveDelta
        : negativeDelta
      : centerAcross >= 0
        ? positiveDelta
        : negativeDelta
    const clearance = overlapsWall ? 0 : Math.abs(delta)

    if (!overlapsWall && clearance > tolerance) {
      continue
    }

    const distance = Math.abs(delta)

    if (distance <= tolerance + SNAP_EPSILON) {
      cornerCandidates.push({ wall, direction, normal, length, minAlong, maxAlong, delta })
    }

    if (bestSnap && distance >= bestSnap.distance) {
      continue
    }

    bestSnap = {
      distance,
      position: {
        x: position.x + normal.x * delta,
        y: position.y + normal.y * delta,
      },
      wallId: wall.id,
    }
  }

  let bestCorner: StairWallSnap | null = null
  for (const [index, first] of cornerCandidates.entries()) {
    for (let otherIndex = index + 1; otherIndex < cornerCandidates.length; otherIndex += 1) {
      const second = cornerCandidates[otherIndex]
      const corner = getCornerTranslation(first, second, tolerance)
      if (!corner || (bestCorner && corner.distance >= bestCorner.distance)) continue

      bestCorner = {
        distance: corner.distance,
        position: { x: position.x + corner.translation.x, y: position.y + corner.translation.y },
        wallId: Math.abs(first.delta) <= Math.abs(second.delta) ? first.wall.id : second.wall.id,
      }
    }
  }

  return bestCorner ?? bestSnap
}
