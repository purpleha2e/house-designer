import type { Point, Wall } from './types.ts'

type SpacingWall = Pick<Wall, 'start' | 'end' | 'thickness'>

export const WALL_SPACING_EPSILON_METERS = 1e-6

export function getParallelWallSpacing(fixed: SpacingWall, moving: SpacingWall) {
  const fixedX = fixed.end.x - fixed.start.x
  const fixedY = fixed.end.y - fixed.start.y
  const movingX = moving.end.x - moving.start.x
  const movingY = moving.end.y - moving.start.y
  const fixedLength = Math.hypot(fixedX, fixedY)
  const movingLength = Math.hypot(movingX, movingY)
  if (!fixedLength || !movingLength) return null

  const normal = { x: -fixedY / fixedLength, y: fixedX / fixedLength }
  const alignment = normal.x * (movingX / movingLength) + normal.y * (movingY / movingLength)
  if (!Number.isFinite(alignment) || Math.abs(alignment) > 1e-6) return null

  const signedOffset = (moving.start.x - fixed.start.x) * normal.x +
    (moving.start.y - fixed.start.y) * normal.y
  if (!Number.isFinite(signedOffset) || Math.abs(signedOffset) <= WALL_SPACING_EPSILON_METERS) return null

  const side = Math.sign(signedOffset)
  const direction: Point = { x: normal.x * side, y: normal.y * side }
  const clearGap = Math.abs(signedOffset) - (fixed.thickness + moving.thickness) / 2
  return Number.isFinite(clearGap) ? { clearGap, direction } : null
}
