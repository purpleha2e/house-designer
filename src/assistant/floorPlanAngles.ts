import type { Point, Wall } from '../types.ts'

const step = Math.PI / 4
const tolerance = Math.PI / 12
const epsilon = 1e-8
type Junction = { original: Point; point: Point; runs: Run[] }
type Run = {
  nodes: Junction[]
  start: Junction
  end: Junction
  normal: Point
  originalNormal: Point
  error: number
  fixedOffset?: number
}
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y

// Each connected run constrains its shared corners and T-junctions to one line.
// Alternating perpendicular projections finds the nearest arrangement satisfying
// all the lines. An already aligned exterior face stays at its traced position.
function fitComponent(runs: Run[]) {
  const candidates = runs.filter(run => run.error > epsilon).sort((a, b) => b.error - a.error)
  if (!candidates.length) return
  const nodes = new Set(runs.flatMap(run => run.nodes))
  for (let attempt = 0; attempt < candidates.length; attempt++) {
    for (const node of nodes) node.point = { ...node.original }
    for (let pass = 0; pass < 600; pass++) {
      let maxError = 0
      for (const { nodes, normal, fixedOffset } of runs) {
        const offset = fixedOffset ?? nodes.reduce((sum, node) => sum + dot(node.point, normal), 0) / nodes.length
        for (const { point } of nodes) {
          const delta = offset - dot(point, normal)
          point.x += normal.x * delta
          point.y += normal.y * delta
          maxError = Math.max(maxError, Math.abs(delta))
        }
      }
      if (maxError > epsilon) continue
      // In a shallow triangle, snapping two sides to the same direction can
      // flatten the room. Retain the less certain angle if a span folds up.
      if (runs.every(({ start, end }) => {
        const dx = end.original.x - start.original.x, dy = end.original.y - start.original.y
        return (end.point.x - start.point.x) * dx + (end.point.y - start.point.y) * dy > 0.5 * (dx * dx + dy * dy)
      })) return
      break
    }
    candidates[attempt].normal = candidates[attempt].originalNormal
  }
  for (const node of nodes) node.point = node.original
}

function preserveForks(node: Junction) {
  const ends = node.runs.filter(run => node === run.start || node === run.end)
  for (const [i, a] of ends.entries()) for (const b of ends.slice(i + 1)) {
    const sign = (node === a.start ? 1 : -1) * (node === b.start ? 1 : -1)
    // Two distinct runs leaving a corner on the same side would overlap if
    // rounded to the same heading, for example at the tip of a shallow triangle.
    if (sign * dot(a.normal, b.normal) < 1 - epsilon ||
      sign * dot(a.originalNormal, b.originalNormal) >= 1 - epsilon) continue
    const lessCertain = a.error > b.error ? a : b
    lessCertain.normal = lessCertain.originalNormal
    lessCertain.error = 0
  }
}

export function straightenFloorPlanWalls(walls: Wall[], preserveExterior = false): Wall[] {
  const junctions = new Map<string, Junction>()
  const junction = (p: Point) => {
    const key = `${p.x},${p.y}`
    let node = junctions.get(key)
    if (!node) {
      node = { original: p, point: p, runs: [] }
      junctions.set(key, node)
    }
    return node
  }
  const ends = walls.map(wall => ({ start: junction(wall.start), end: junction(wall.end) }))
  const runs = new Set<Run>()
  for (const [i, wall] of walls.entries()) {
    const { start, end } = ends[i]
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y
    const length = Math.hypot(dx, dy)
    if (length < epsilon) continue
    const angle = Math.atan2(dy, dx)
    const target = Math.round(angle / step) * step
    const error = Math.abs(angle - target)
    const originalNormal = { x: -dy / length, y: dx / length }
    const fixedExterior = wall.kind === 'external' && (preserveExterior || error < epsilon)
    const shouldSnap = !fixedExterior && error <= tolerance + epsilon
    const normal = shouldSnap ? { x: -Math.sin(target), y: Math.cos(target) } : originalNormal
    const nodes = [start, end]
    for (const node of junctions.values()) {
      if (node === start || node === end) continue
      const offset = { x: node.original.x - wall.start.x, y: node.original.y - wall.start.y }
      const station = (dx * offset.x + dy * offset.y) / length
      if (station > 0 && station < length && Math.abs(dot(originalNormal, offset)) < epsilon) nodes.push(node)
    }
    const run: Run = { start, end, nodes, originalNormal, normal, error: shouldSnap ? error : 0,
      fixedOffset: fixedExterior ? dot(wall.start, normal) : undefined }
    runs.add(run)
    for (const node of nodes) node.runs.push(run)
  }
  for (const node of junctions.values()) preserveForks(node)
  for (const first of runs) {
    const component = [first]
    runs.delete(first)
    for (const run of component) {
      for (const node of run.nodes) for (const peer of node.runs) {
        if (runs.delete(peer)) component.push(peer)
      }
    }
    fitComponent(component)
  }
  return walls.map((wall, i) => ({ ...wall, start: ends[i].start.point, end: ends[i].end.point }))
}
