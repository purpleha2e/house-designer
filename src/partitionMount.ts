import type { Point, Wall } from './types.ts'
import type { RenderedWall } from './wallGeometry.ts'

type Endpoint = 'start' | 'end'
export type PartitionMount = {
  point: Point
  label: 'Centre' | 'Flush'
}

type PartitionWallEnd = {
  point: Point
  alignment: number
  wallId: string
  mounts: PartitionMount[]
}

const subtract = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y })
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y
const along = (p: Point, axis: Point, amount: number) => ({
  x: p.x + axis.x * amount,
  y: p.y + axis.y * amount,
})
const length = (p: Point) => Math.hypot(p.x, p.y)

/** Locate an end-on join. The outward direction and three positions come from the
 * wall geometry. The pointer only selects an end and a position on it. */
export function partitionMounts(
  fixedEnd: Point, thickness: number, hosts: readonly RenderedWall[], pointer: Point, reach: number,
): PartitionMount[] {
  const ends: PartitionWallEnd[] = []
  for (const { wall, startExtension, endExtension } of hosts) {
    if (wall.kind !== 'external') continue
    const run = subtract(wall.end, wall.start)
    const span = length(run)
    const inset = Math.abs(wall.thickness - thickness) / 2
    if (!span || inset <= 0.000001) continue

    const axis = { x: run.x / span, y: run.y / span }
    const normal = { x: -axis.y, y: axis.x }
    for (const endpoint of ['start', 'end'] as const) {
      const point = wall[endpoint]
      const sign = endpoint === 'start' ? -1 : 1
      const extension = endpoint === 'start' ? startExtension : endExtension
      const direction = subtract(fixedEnd, point)
      const runLength = length(direction)
      const alignment = runLength ? sign * dot(direction, axis) / runLength : 0
      // The perpendicular leg of a corner is a side join, so it cannot supply
      // the end-on positions for a wall continuing the other leg.
      if (alignment <= Math.SQRT1_2) continue

      const cursorOffset = subtract(pointer, point)
      const axial = sign * dot(cursorOffset, axis)
      const lateral = Math.abs(dot(cursorOffset, normal))
      const halfWidth = Math.max(wall.thickness, thickness) / 2
      if (axial < -reach || axial > Math.max(0, extension) + reach || lateral > halfWidth + reach) continue

      ends.push({
        point, alignment, wallId: wall.id,
        mounts: [
          { point, label: 'Centre' },
          { point: along(point, normal, -inset), label: 'Flush' },
          { point: along(point, normal, inset), label: 'Flush' },
        ],
      })
    }
  }
  // Rank ends by alignment first. At a shared corner the selected leg stays
  // the same while the pointer moves across its centre and face positions.
  ends.sort((a, b) => b.alignment - a.alignment ||
    length(subtract(pointer, a.point)) - length(subtract(pointer, b.point)) ||
    a.point.x - b.point.x || a.point.y - b.point.y || a.wallId.localeCompare(b.wallId))
  return ends[0]?.mounts ?? []
}

export function closestPartitionMount(mounts: readonly PartitionMount[], point: Point) {
  let closest: PartitionMount | undefined
  let closestDistance = Infinity
  for (const mount of mounts) {
    const distance = length(subtract(point, mount.point))
    if (distance < closestDistance - 0.000001) {
      closest = mount
      closestDistance = distance
    }
  }
  return closest
}

export function mountPartition(wall: Wall, endpoint: Endpoint, mount: PartitionMount, walls: Wall[]) {
  const next = { start: wall.start, end: wall.end, [endpoint]: mount.point }
  const updates = [{ wallId: wall.id, updates: next }]
  const run = subtract(wall.end, wall.start)
  const squaredLength = dot(run, run)
  if (!squaredLength) return updates

  // Move attached endpoints by the displacement at their station on the partition.
  const displacement = subtract(mount.point, wall[endpoint])
  function moveAttachedPoint(point: Point) {
    const station = Math.min(1, Math.max(0, dot(subtract(point, wall.start), run) / squaredLength))
    const original = along(wall.start, run, station)
    if (length(subtract(point, original)) > 0.03) return point
    const weight = endpoint === 'start' ? 1 - station : station
    return weight ? along(point, displacement, weight) : point
  }
  for (const neighbour of walls) {
    if (neighbour.id === wall.id || neighbour.kind !== 'internal') continue
    const start = moveAttachedPoint(neighbour.start)
    const end = moveAttachedPoint(neighbour.end)
    if (start !== neighbour.start || end !== neighbour.end) {
      updates.push({ wallId: neighbour.id, updates: { start, end } })
    }
  }
  return updates
}
