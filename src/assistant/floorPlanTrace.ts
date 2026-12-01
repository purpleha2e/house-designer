import type { Point, WallKind } from '../types.ts'
import { asRecord } from './intent.ts'

export const floorPlanImageSize = 1800
export const floorPlanTraceLimits = { walls: 160, openings: 160, labels: 65 }
export const floorPlanTraceTiming = { provider: 150_000, editor: 165_000, heartbeat: 8_000 }

export type TracedWall = { start: Point; end: Point; kind: WallKind }
export type TracedOpeningType =
  { kind: 'door'; doorLeaves?: 1 | 2 | null; doorStyle?: 'garage' | 'patio' } | { kind: 'window'; doorLeaves?: null; doorStyle?: never }
export type TracedOpening = { wallIndex: number; start: number; end: number } & TracedOpeningType
export type FloorPlanTrace = { walls: TracedWall[]; openings: TracedOpening[]; labels: Array<{ point: Point; name: string }> }

const fraction = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1
function point(value: unknown): value is Point {
  const data = asRecord(value)
  return !!data && fraction(data.x) && fraction(data.y)
}

export function isFloorPlanTrace(value: unknown): value is FloorPlanTrace {
  const data = asRecord(value)
  if (!data) return false
  const { walls, openings, labels } = data
  return Array.isArray(walls) && walls.length <= floorPlanTraceLimits.walls && walls.every(value => {
    const wall = asRecord(value)
    return !!wall && point(wall.start) && point(wall.end) && (wall.kind === 'external' || wall.kind === 'internal')
  }) && Array.isArray(openings) && openings.length <= floorPlanTraceLimits.openings && openings.every(value => {
    const opening = asRecord(value)
    return !!opening && typeof opening.wallIndex === 'number' && Number.isInteger(opening.wallIndex) &&
      opening.wallIndex >= 0 && opening.wallIndex < walls.length &&
      (opening.kind === 'door' || opening.kind === 'window') && fraction(opening.start) && fraction(opening.end) && opening.start < opening.end &&
      (opening.doorLeaves == null || opening.kind === 'door' && (opening.doorLeaves === 1 || opening.doorLeaves === 2)) &&
      (opening.doorStyle === undefined || opening.kind === 'door' && (opening.doorStyle === 'garage' || opening.doorStyle === 'patio'))
  }) && Array.isArray(labels) && labels.length <= floorPlanTraceLimits.labels && labels.every(value => {
    const label = asRecord(value)
    return !!label && point(label.point) && typeof label.name === 'string' && label.name.trim().length > 0 && label.name.length <= 80
  })
}

const gridCoordinate = { type: 'integer' }
const object = (properties: Record<string, object>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })
const array = (items: object) => ({ type: 'array', items })
export const floorPlanTraceSchema = object({
  walls: array(array(gridCoordinate)),
  openings: array(array(gridCoordinate)),
  labels: array(object({ x: gridCoordinate, y: gridCoordinate, name: { type: 'string' } })),
})
