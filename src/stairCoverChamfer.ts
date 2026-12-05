import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three'
import { edges, intersection, points, polygon } from './assistant/planGeometry.ts'
import { subtractPlanCutouts, type PlanFootprint } from './planarCutouts.ts'
import { getSlabOpeningRevealEdges } from './slabOpeningReveals.ts'
import type { StairCoverBevel } from './stairFloorCoverage.ts'
import type { Point } from './types.ts'

type Edge = { point: Point; nextPoint: Point }
type Panel = Edge & { bottom: number; top: number }
type Band = { footprint: PlanFootprint; bevel: StairCoverBevel }
const tolerance = 0.000005

function alongSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy)
  if (length < tolerance || Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) > tolerance * length) return null
  const distance = ((p.x - a.x) * dx + (p.y - a.y) * dy) / length
  return distance >= -tolerance && distance <= length + tolerance ? Math.max(0, Math.min(1, distance / length)) : null
}

// A clipped opening edge can run past both ends of the sloping strip.
// Split at those transitions before assigning the reveal height.
function splitAtBands<T extends Edge>(edge: T, bands: Band[]) {
  const a = edge.point, b = edge.nextPoint
  const at = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  const boundaries = bands.flatMap(({ footprint, bevel }) => [footprint.outline, ...footprint.holes]
    .flatMap(ring => edges(ring).map(([p, q]) => ({ p, q, bevel }))))
  const cuts = new Set([0, 1])
  for (const { p } of boundaries) {
    const t = alongSegment(p, a, b)
    if (t !== null) cuts.add(t)
  }
  const sorted = [...cuts].sort((x, y) => x - y)
  return sorted.slice(1).map((end, i) => {
    const start = sorted[i], mid = at((start + end) / 2)
    const bevel = boundaries.find(({ p, q }) => alongSegment(mid, p, q) !== null)?.bevel
    return { ...edge, point: at(start), nextPoint: at(end), bevel }
  })
}

export function getStairCoverLining(bevels: StairCoverBevel[], slab: PlanFootprint[], panels: Panel[], bottom: number, top: number) {
  if (!bevels.length) return { geometry: null, panels }
  const slabPolygons = slab.map(f => [polygon(f.outline)[0], ...f.holes.map(h => polygon(h)[0])])
  const bands = bevels.flatMap(bevel => intersection(polygon(bevel.outline), slabPolygons).map(([outer, ...holes]) =>
    ({ bevel, footprint: { outline: points(outer), holes: holes.map(points) } })))
  const height = (b: StairCoverBevel, p: Point) => Math.max(bottom, Math.min(top,
    top + ((p.x - b.topEdge.x) * b.ascent.x + (p.y - b.topEdge.y) * b.ascent.y) * b.pitch))
  const positions: number[] = [], uv: number[] = []
  const vertex = (p: Point, y: number, u: number, v: number) => {
    positions.push(p.x, y, p.y)
    uv.push(u, v)
  }
  for (const { footprint, bevel } of bands) {
    const rings = [footprint.outline, ...footprint.holes]
    const vertices = rings.flat()
    const [outer, ...holes] = rings.map(r => r.map(p => new Vector2(p.x, p.y)))
    for (const tri of ShapeUtils.triangulateShape(outer, holes)) for (const i of tri) {
      const p = vertices[i]
      vertex(p, height(bevel, p), p.x, p.y)
    }
  }
  const side = (a: Point, b: Point, lowA: number, lowB: number, highA: number, highB: number) => {
    const width = Math.hypot(b.x - a.x, b.y - a.y)
    if (width < tolerance) return
    if (highA > lowA + tolerance) {
      vertex(a, lowA, 0, lowA); vertex(b, highB, width, highB); vertex(a, highA, 0, highA)
    }
    if (highB > lowB + tolerance) {
      vertex(a, lowA, 0, lowA); vertex(b, lowB, width, lowB); vertex(b, highB, width, highB)
    }
  }
  const flatPanels = panels.flatMap(panel => splitAtBands(panel, bands).filter(part => {
    if (!part.bevel) return true
    const { point: a, nextPoint: b, bevel } = part
    side(a, b, Math.max(part.bottom, height(bevel, a)), Math.max(part.bottom, height(bevel, b)), part.top, part.top)
    return false
  }))
  // Below the bevel, the flat slab on either side of the stair still has an
  // exposed edge. Its height tapers from the full slab thickness to zero.
  const strips = bands.map(band => band.footprint)
  const underside = slab.flatMap(footprint => subtractPlanCutouts(footprint, strips))
  for (const edge of getSlabOpeningRevealEdges(underside, strips, 0)) {
    for (const { point: a, nextPoint: b, bevel } of splitAtBands(edge, bands)) {
      if (bevel) side(a, b, bottom, bottom, height(bevel, a), height(bevel, b))
    }
  }
  if (!positions.length) return { panels: flatPanels, geometry: null }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.computeVertexNormals()
  return { geometry, panels: flatPanels }
}
