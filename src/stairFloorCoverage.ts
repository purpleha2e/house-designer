import { bounds, intersection, points, polygon, rectangle, union } from './assistant/planGeometry.ts'
import { getStairLayout } from './stairDesign.ts'
import type { ModelDefinition } from './models/modelLibrary.ts'
import type { PlacedModel, Point } from './types.ts'

export type StairCoverBevel = { outline: Point[]; topEdge: Point; ascent: Point; pitch: number }
export type StairCoverProfile = { openings: Point[][]; bevels: StairCoverBevel[]; length: number }

/** Trim the already wall-fitted aperture, so its moving edge never snaps back
 * to a wall. Work along the ascent in stair coordinates, including return flights. */
export function coverStairOpening(openings: Point[][], model: PlacedModel, definition: ModelDefinition, rotation: number,
  slabDepth: number, measure: boolean): StairCoverProfile {
  const cover = model.stairFloorCoverage ?? 0
  const result: StairCoverProfile = { openings, bevels: [], length: 0 }
  if ((!measure && !(cover > 0)) || !openings.length) return result
  if (!measure && cover >= 100) return { ...result, openings: [] }

  const design = definition.stairDesign
  const landings = definition.stairLandings
  const boundsCenterZ = definition.localBounds ? (definition.localBounds.maxZ + definition.localBounds.minZ) / 2 : 0
  const returning = design ? design.layout === 'u' : !!landings &&
    Math.abs(landings.lower.y - landings.upper.y) < .001 && Math.abs(landings.lower.x - landings.upper.x) > .001
  const turning = returning || design?.layout === 'l'
  const side = design ? (design.turn === 'left' ? -1 : 1) : landings && landings.upper.x < landings.lower.x ? -1 : 1
  const xSign = side * (model.mirrored ? -1 : 1)
  const forward = !design && landings && (returning ? boundsCenterZ : landings.upper.y) < landings.lower.y ? -1 : 1
  const cos = Math.cos(rotation), sin = Math.sin(rotation)
  const local = openings.map(ring => ring.map(p => {
    const dx = p.x - model.position.x, dy = p.y - model.position.y
    return { x: xSign * (cos * dx + sin * dy), y: forward * (-sin * dx + cos * dy) }
  }))
  const world = (p: Point) => ({
    x: model.position.x + cos * xSign * p.x - sin * forward * p.y,
    y: model.position.y + sin * xSign * p.x + cos * forward * p.y,
  })
  const { minX, maxX, minY, maxY } = bounds(local.flat())
  const zones: { x0: number; y0: number; x1: number; y1: number; direction: 'up' | 'across' | 'back' }[] = []
  if (!turning) {
    zones.push({ x0: minX, y0: minY, x1: maxX, y1: maxY, direction: 'up' })
  } else {
    const layout = design ? getStairLayout(design) : undefined
    const scale = model.scale || 1
    if (returning) {
      // The two flights sit beside each other. Sweep the lower flight first,
      // cross the turn, then come back along the upper flight towards its exit.
      const mid = ((layout?.lower.x ?? landings!.lower.x) + (layout?.upper.x ?? landings!.upper.x)) / 2
      const splitX = Math.max(minX, Math.min(maxX, mid * side * scale * (model.widthScale || 1)))
      const endOfFlight = layout?.flights[0].left.at(-1)
      const splitY = Math.max(minY, Math.min(maxY, endOfFlight
        ? endOfFlight.z * scale * (model.depthScale || 1) : maxY - (maxX - minX) / 2))
      zones.push(
        { x0: minX, y0: minY, x1: splitX, y1: splitY, direction: 'up' },
        { x0: minX, y0: splitY, x1: maxX, y1: maxY, direction: 'across' },
        { x0: splitX, y0: minY, x1: maxX, y1: splitY, direction: 'back' },
      )
    } else {
      const turnX = layout!.flights.at(-1)!.left[0].x * side * scale * (model.widthScale || 1)
      const splitX = Math.max(minX, Math.min(maxX, turnX))
      zones.push(
        { x0: minX, y0: minY, x1: splitX, y1: maxY, direction: 'up' },
        { x0: splitX, y0: minY, x1: maxX, y1: maxY, direction: 'across' },
      )
    }
  }
  const runs = zones.filter(zone => zone.x1 > zone.x0 && zone.y1 > zone.y0)
  const length = (zone: typeof zones[number]) => zone.direction === 'across' ? zone.x1 - zone.x0 : zone.y1 - zone.y0
  result.length = runs.reduce((total, zone) => total + length(zone), 0)
  if (!(cover > 0)) return result
  if (cover >= 100) return { ...result, openings: [] }
  let covered = result.length * cover / 100
  const remaining = runs.flatMap(zone => {
    const run = length(zone)
    const trim = Math.min(run, covered)
    covered -= trim
    if (covered > 0) return []
    const { x0, y0, x1, y1, direction } = zone
    if (trim > 0 && slabDepth > 0) {
      const across = direction === 'across', back = direction === 'back'
      const axisScale = (across ? model.widthScale : model.depthScale) || 1
      // Imported stairs only carry overall dimensions. Estimate their pitch
      // from the native travel distance so fitting the opening to a nearby wall
      // cannot change the slope. A return stair has two flights and a turn.
      const nativeRun = returning ? 2 * definition.depth : definition.depth
      const pitch = design ? design.totalRise / (design.riserCount * design.going * axisScale)
        : definition.height / (nativeRun * axisScale)
      if (pitch > 0) {
        const runBack = Math.min(trim, slabDepth / pitch)
        const edge = across ? x0 + trim : back ? y1 - trim : y0 + trim
        const strip = across ? rectangle(edge - runBack, y0, edge, y1)
          : back ? rectangle(x0, edge, x1, edge + runBack) : rectangle(x0, edge - runBack, x1, edge)
        const topEdge = world(across ? { x: edge, y: y0 } : { x: x0, y: edge })
        const sign = back ? -forward : forward
        const ascent = across ? { x: cos * xSign, y: sin * xSign }
          : { x: -sin * sign, y: cos * sign }
        result.bevels = intersection(union(local.map(polygon)), strip).map(([ring]) =>
          ({ outline: points(ring).map(world), topEdge, ascent, pitch }))
      }
    }
    if (trim >= run) return []
    return [rectangle(direction === 'across' ? x0 + trim : x0, direction === 'up' ? y0 + trim : y0,
      x1, direction === 'back' ? y1 - trim : y1)]
  })
  if (!remaining.length) return { ...result, openings: [] }
  const mask = union(remaining)
  result.openings = local.flatMap(ring => intersection(polygon(ring), mask).map(([outer]) => points(outer).map(world)))
  return result
}
