import type { GroundImage, Point, Wall } from '../types.ts'
import { getWallAngle, getWallLength } from '../modelPlacement.ts'
import { buildWallTopology, matchChangedRoomSignatures, remapRoomMetadata } from '../wallTopology.ts'
import { buildCeilingSlabFootprints } from '../ceilingSlabFootprint.ts'
import type { DesignOption } from './proposal.ts'
import { distance } from './planGeometry.ts'
import { straightenFloorPlanWalls } from './floorPlanAngles.ts'

export type CornerPair = { upper: Point; lower: Point; targetFace: Point }
type Knot = { from: number; to: number }
type Axes = { x: Knot[]; y: Knot[] }
export function cornerAxes(pairs: CornerPair[]): Axes {
  function axis(key: keyof Point) {
    const knots: Knot[] = []
    for (const p of [...pairs].sort((a, b) => a.upper[key] - b.upper[key])) {
      const last = knots.at(-1), from = p.upper[key], to = p.lower[key]
      if (last && Math.abs(last.from - from) < .001 && Math.abs(last.to - to) < .001) continue
      if (last && (from <= last.from + .001 || to < last.to - .001 || (to <= last.to + .001 && from-last.from > .25))) {
        throw new Error('These corners would fold a wall back on itself. Choose corresponding corners in the same plan orientation.')
      }
      knots.push({ from, to: last && Math.abs(to-last.to) < .001 ? last.to : to })
    }
    return knots
  }
  return { x: axis('x'), y: axis('y') }
}

function coordinate(knots: Knot[], value: number) {
  if (!knots.length) return value
  if (knots.length === 1) return value + knots[0].to - knots[0].from
  const end = knots.findIndex((k, i) => i > 0 && value <= k.from)
  const i = end < 0 ? knots.length - 1 : end
  const a = knots[i - 1], b = knots[i]
  if (a.to === b.to && value < a.from) return a.to + value-a.from
  if (a.to === b.to && value > b.from) return b.to + value-b.from
  return a.to + (value - a.from) * (b.to - a.to) / (b.from - a.from)
}
export const mapCornerPoint = (p: Point, axes: Axes): Point => ({ x: coordinate(axes.x, p.x), y: coordinate(axes.y, p.y) })

// Associate each selectable outside face vertex with the wall junction that
// controls it. Keeping the upper face offset accounts for unequal wall gauges.
export function exteriorCorners(walls: Wall[]) {
  const exterior = walls.filter(w => w.kind === 'external')
  const vertices = buildCeilingSlabFootprints(exterior).flat()
  const ends = exterior.flatMap(w => [w.start, w.end])
  const centers = [...new Map(ends.map(p => [`${p.x.toFixed(4)},${p.y.toFixed(4)}`, p])).values()]
  return centers.map(center => {
    const face = vertices.reduce<Point | undefined>((best, p) => !best ||
      Math.hypot(center.x-p.x, center.y-p.y) < Math.hypot(center.x-best.x, center.y-best.y) ? p : best, undefined)
    const gauges = exterior.filter(w => distance(w.start, center) < .005 || distance(w.end, center) < .005).map(w => w.thickness)
    return { center, face: face && distance(face, center) <= 2*Math.max(...gauges) ? face : center,
      gauge: gauges.every(n => n === gauges[0]) ? gauges[0] : null }
  })
}

type ExteriorCorner = ReturnType<typeof exteriorCorners>[number]
export function matchExteriorPair(upper: ExteriorCorner, lower: ExteriorCorner, followOutline = false): CornerPair {
  const ratio = followOutline && upper.gauge && lower.gauge ? upper.gauge / lower.gauge : null
  const dx = ratio === null ? upper.face.x-upper.center.x : (lower.face.x-lower.center.x)*ratio
  const dy = ratio === null ? upper.face.y-upper.center.y : (lower.face.y-lower.center.y)*ratio
  return { upper: upper.center, lower: { x: lower.face.x-dx, y: lower.face.y-dy }, targetFace: lower.face }
}

function outlineCorners(walls: Wall[]) {
  const exterior = walls.filter(w => w.kind === 'external')
  const outlines = buildCeilingSlabFootprints(exterior)
  if (outlines.length !== 1) return []
  const corners = exteriorCorners(exterior), ring = outlines[0]
  const result: ExteriorCorner[] = []
  for (let i = 0; i < ring.length; i++) {
    const a = ring[(i+ring.length-1)%ring.length], p = ring[i], b = ring[(i+1)%ring.length]
    const cross = (p.x-a.x)*(b.y-p.y) - (p.y-a.y)*(b.x-p.x)
    if (Math.abs(cross) < .12 * distance(a,p)*distance(p,b)) continue
    const corner = corners.find(c => distance(c.face,p) < .005)
    if (!corner || result.includes(corner)) return []
    result.push(corner)
  }
  return result
}

export function sharedOutlinePairs(upper: Wall[], lower: Wall[]) {
  const source = outlineCorners(upper), target = outlineCorners(lower)
  if (source.length < 3 || target.length !== source.length) return null
  const n = source.length
  const candidates: CornerPair[][] = []
  for (let shift = 0; shift < n; shift++) {
    const ordered = source.map((_, i) => target[(shift+i)%n])
    if (!source.every(({ face: a }, i) => {
      const b = source[(i+1)%n].face, c = ordered[i].face, d = ordered[(i+1)%n].face
      return (b.x-a.x)*(d.x-c.x) + (b.y-a.y)*(d.y-c.y) > .97 * distance(a,b)*distance(c,d)
    })) continue
    candidates.push(source.map((c,i) => matchExteriorPair(c, ordered[i], true)))
  }
  return candidates.length === 1 ? candidates[0] : null
}

export function hasReferenceBoundary(walls: Wall[]) {
  return outlineCorners(walls).length >= 3
}

export async function fitFloorCorners(base: DesignOption, pairs: CornerPair[]) {
  const axes = cornerAxes(pairs)
  const image = await alignReferenceImage(base.edits.groundImage!, axes)
  const aligned = alignFloorOption(base, axes, image)
  // Fitting the boundary can stretch the two axes by different amounts.
  const option = base.proposal.method === 'plan-import' ? straightenFloorOption(aligned, true) : aligned
  const original = exteriorCorners(base.edits.walls), fitted = exteriorCorners(option.edits.walls)
  for (const pair of pairs) {
    const i = original.findIndex(c => distance(c.center, pair.upper) < .001)
    if (!fitted[i] || distance(pair.targetFace, fitted[i].face) > .01)
      throw new Error('The wall faces at these corners have different angles. Choose corresponding exterior corners.')
  }
  return option
}

export function alignFloorOption(base: DesignOption, axes: Axes, image: GroundImage): DesignOption {
  const move = (p: Point) => mapCornerPoint(p, axes)
  const walls = base.edits.walls.map(w => ({ ...w, start: move(w.start), end: move(w.end) }))
  return remapFloorOption(base, walls, move, image, move)
}

export function straightenFloorOption(base: DesignOption, preserveExterior = false): DesignOption {
  const walls = straightenFloorPlanWalls(base.edits.walls, preserveExterior)
  const moved = new Map<string, Point>()
  for (const [i, wall] of walls.entries()) {
    for (const end of ['start', 'end'] as const) {
      const original = base.edits.walls[i][end]
      if (distance(original, wall[end]) > 1e-7) moved.set(`${original.x},${original.y}`, wall[end])
    }
  }
  if (!moved.size) return base
  const move = (p: Point) => moved.get(`${p.x},${p.y}`) ?? p
  return remapFloorOption(base, walls, move, base.edits.groundImage)
}

function remapFloorOption(base: DesignOption, walls: Wall[], move: (point: Point) => Point,
  image: GroundImage | undefined, moveImagePoint?: (point: Point) => Point): DesignOption {
  const { edits, proposal } = base
  const oldWalls = new Map(edits.walls.map(w => [w.id, w]))
  const newWalls = new Map(walls.map(w => [w.id, w]))
  function wallOffset(id: string, offset: number) {
    const a = oldWalls.get(id)!, b = newWalls.get(id)!
    const t = offset / getWallLength(a)
    if (!moveImagePoint) return t * getWallLength(b)
    const p = moveImagePoint({ x: a.start.x + (a.end.x-a.start.x)*t, y: a.start.y + (a.end.y-a.start.y)*t })
    return ((p.x-b.start.x)*(b.end.x-b.start.x) + (p.y-b.start.y)*(b.end.y-b.start.y)) / getWallLength(b)
  }
  for (const wall of walls) {
    if (!wall.openings?.length) continue
    wall.openings = wall.openings.map(o => ({ ...o, center: wallOffset(wall.id, o.center) }))
    const ordered = [...wall.openings].sort((a,b) => a.center-b.center)
    if (ordered.some((o,i) => o.center-o.width/2 < -.001 || o.center+o.width/2 > getWallLength(wall)+.001 ||
      i > 0 && o.center-o.width/2 < ordered[i-1].center+ordered[i-1].width/2-.001)) {
      throw new Error('These corners would leave too little wall for an existing opening. Choose a different match.')
    }
  }
  const models = edits.models.map(m => {
    const mount = m.wallAttachment, wall = mount && newWalls.get(mount.wallId)
    if (!mount || !wall) return { ...m, position: move(m.position) }
    const opening = wall.openings?.find(o => o.id === m.id)
    const oldOpening = oldWalls.get(wall.id)?.openings?.find(o => o.id === m.id)
    const offset = opening && oldOpening ? opening.center - (oldOpening.center - mount.offset) : wallOffset(wall.id, mount.offset)
    const t = offset/getWallLength(wall)
    return { ...m, position: { x: wall.start.x + t*(wall.end.x-wall.start.x), y: wall.start.y + t*(wall.end.y-wall.start.y) },
      rotation: m.rotation + getWallAngle(wall) - getWallAngle(oldWalls.get(wall.id)!),
      wallAttachment: { ...mount, offset } }
  })
  const floorFootprints = edits.floorFootprints?.map(poly => poly.map(move))
  const before = buildWallTopology(edits.walls, { floorFootprints: edits.floorFootprints }).rooms
  const after = buildWallTopology(walls, { floorFootprints }).rooms
  const transformed = before.map(room => {
    const polygon = room.polygon.map(move)
    const doubleArea = polygon.reduce((sum,p,i) => {
      const q = polygon[(i+1)%polygon.length]
      return sum + p.x*q.y - q.x*p.y
    }, 0)
    return { ...room, signature: 'before/' + room.signature, polygon, area: Math.abs(doubleArea)/2 }
  })
  const signatures = new Map([...matchChangedRoomSignatures(transformed, after)].map(([s,t]) => [s.slice('before/'.length), t]))
  const rooms = remapRoomMetadata(edits.rooms, signatures)
  if (before.length !== after.length || rooms.some(r => !after.some(a => a.signature === r.signature))) {
    throw new Error('These corners would change the room boundaries. Choose a different match.')
  }
  return { edits: { ...edits, walls, models, rooms, floorFootprints, groundImage: image },
    proposal: { ...proposal, operations: [...walls.map(w => ({ ...w, type: 'create-partition' as const })),
      ...proposal.operations.flatMap(op => {
        if (op.type !== 'create-window' && op.type !== 'create-doorway') return []
        const m = models.find(m => m.id === op.id)
        return m ? [{ ...op, rotation: m.rotation, position: m.position, offset: wallOffset(op.wallId, op.offset) }] : []
      })],
      rooms: proposal.rooms.map(r => ({ ...r, polygon: r.polygon.map(move), labelPoint: move(r.labelPoint) })) } }
}

export async function alignReferenceImage(image: GroundImage, axes: Axes): Promise<GroundImage> {
  const { position, width, length } = image
  const start = mapCornerPoint(position, axes)
  const end = mapCornerPoint({ x: position.x + width, y: position.y + length }, axes)
  const aligned = { ...image, position: start, width: end.x-start.x, length: end.y-start.y }
  if (axes.x.length <= 2 && axes.y.length <= 2) return aligned
  // Bake a piecewise fit into the portable image; the editor stores a single rectangular overlay.
  const source = new Image()
  source.src = image.dataUrl
  await source.decode()
  const canvas = document.createElement('canvas')
  canvas.width = source.naturalWidth; canvas.height = source.naturalHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Could not resize the floor image.')
  const breaks = (knots: Knot[], a: number, b: number) => [a, ...knots.map(k=>k.from).filter(v=>v>a && v<b), b]
  const xs = breaks(axes.x, position.x, position.x+width), ys = breaks(axes.y, position.y, position.y+length)
  for (let i=1; i<xs.length; i++) for (let j=1; j<ys.length; j++) {
    const x = xs[i-1], y = ys[j-1], p = mapCornerPoint({x,y}, axes), q = mapCornerPoint({x:xs[i],y:ys[j]}, axes)
    ctx.drawImage(source, (x-position.x)*canvas.width/width, (y-position.y)*canvas.height/length,
      (xs[i]-x)*canvas.width/width, (ys[j]-y)*canvas.height/length,
      (p.x-start.x)*canvas.width/aligned.width, (p.y-start.y)*canvas.height/aligned.length,
      (q.x-p.x)*canvas.width/aligned.width, (q.y-p.y)*canvas.height/aligned.length)
  }
  return { ...aligned, dataUrl: canvas.toDataURL('image/png') }
}
