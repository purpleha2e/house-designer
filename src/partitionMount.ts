import type { Point, Wall } from './types.ts'

type Endpoint = 'start' | 'end'
type Mount = { point: Point; label: 'Centre' | 'Flush' | 'Face' | '1/4'; axis?: Point }

const nearAxisCosine = Math.cos(Math.PI / 12)
const subtract = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y })
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y
const along = (p: Point, axis: Point, amount: number) => ({
  x: p.x + axis.x * amount,
  y: p.y + axis.y * amount,
})
const length = (p: Point) => Math.hypot(p.x, p.y)
const opposite = (endpoint: Endpoint) => endpoint === 'start' ? 'end' : 'start'

export function exteriorQuarterPoints(host: Wall, startExtension: number, endExtension: number, movingThickness: number) {
  const run = subtract(host.end, host.start)
  const span = length(run)
  if (!span) return []
  const axis = { x: run.x / span, y: run.y / span }
  const normal = { x: -axis.y, y: axis.x }
  return (['start', 'end'] as const).flatMap(endpoint => {
    const cap = along(host[endpoint], axis, endpoint === 'start' ? -startExtension : endExtension)
    const inset = along(cap, axis, (endpoint === 'start' ? 1 : -1) * movingThickness / 2)
    return ([-1, 1] as const).flatMap(side => [
      { point: along(cap, normal, side * host.thickness / 4), endpoint, side, role: 'external-end-quarter' as const },
      { point: along(inset, normal, side * host.thickness / 2), endpoint, side, role: 'external-side-quarter' as const },
    ])
  })
}

export function partitionMounts(wall: Wall, endpoint: Endpoint, host: Wall, pick: Point, startExtension = 0, endExtension = 0): Mount[] {
  if (wall.kind !== 'internal' || host.kind !== 'external') return []
  const run = subtract(host.end, host.start)
  const span = length(run)
  if (!span) return []

  const axis = { x: run.x / span, y: run.y / span }
  const normal = { x: -axis.y, y: axis.x }
  const station = Math.max(0, Math.min(span, dot(subtract(pick, host.start), axis)))
  const foot = along(host.start, axis, station)
  if (length(subtract(foot, pick)) > host.thickness / 2 + 0.4) return []

  const far = wall[opposite(endpoint)]
  const tip = station < span / 2 ? host.start : host.end
  const direction = subtract(far, tip)
  const outwardProjection = dot(direction, axis) * (tip === host.start ? -1 : 1)
  const nearTip = length(subtract(pick, tip)) < host.thickness + 0.4
  const continuation = nearTip && outwardProjection > nearAxisCosine * length(direction)
  const mounts: Mount[] = []
  if (continuation) {
    mounts.push({ point: tip, label: 'Centre', axis })
    const inset = (host.thickness - wall.thickness) / 2
    if (Math.abs(inset) > 0.001) {
      mounts.push({ point: along(tip, normal, -inset), label: 'Flush', axis })
      mounts.push({ point: along(tip, normal, inset), label: 'Flush', axis })
    }
  } else {
    const branch = subtract(far, foot)
    const perpendicularDistance = dot(branch, normal)
    const branchLength = length(branch)
    if (!branchLength || Math.abs(perpendicularDistance) < 0.25 * branchLength) return []
    const side = Math.sign(perpendicularDistance)
    const alignAxis = Math.abs(perpendicularDistance) >= nearAxisCosine * branchLength ? normal : undefined
    mounts.push({ point: foot, label: 'Centre', axis: alignAxis },
      { point: along(foot, normal, side * host.thickness / 2), label: 'Face', axis: alignAxis },
      { point: along(foot, normal, side * host.thickness / 4), label: '1/4', axis: alignAxis })
  }
  if (nearTip) {
    for (const target of exteriorQuarterPoints(host, startExtension, endExtension, wall.thickness)) {
      if (host[target.endpoint] !== tip) continue
      if (continuation ? target.role !== 'external-end-quarter' :
        target.role !== 'external-side-quarter' || dot(direction, normal) * target.side <= 0) continue
      if (!mounts.some(m => length(subtract(m.point, target.point)) < 0.001)) {
        mounts.push({ point: target.point, label: '1/4', axis: mounts[0].axis })
      }
    }
  }
  return mounts
}

export function mountPartition(wall: Wall, endpoint: Endpoint, mount: Mount, walls: Wall[]) {
  const far = wall[opposite(endpoint)]
  const aligned = mount.axis
    ? along(mount.point, mount.axis, dot(subtract(far, mount.point), mount.axis))
    : far
  const next = endpoint === 'start' ? { start: mount.point, end: aligned } : { start: aligned, end: mount.point }
  const updates = [{ wallId: wall.id, updates: next }]
  const run = subtract(wall.end, wall.start)
  const squaredLength = dot(run, run)
  if (!squaredLength) return updates

  // Move attached endpoints by the displacement at their station on the partition.
  const newRun = subtract(next.end, next.start)
  function moveAttachedPoint(point: Point) {
    const station = Math.min(1, Math.max(0, dot(subtract(point, wall.start), run) / squaredLength))
    const original = along(wall.start, run, station)
    if (length(subtract(point, original)) > 0.03) return point
    const target = along(next.start, newRun, station)
    return along(point, subtract(target, original), 1)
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
