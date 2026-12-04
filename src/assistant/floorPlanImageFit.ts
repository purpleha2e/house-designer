import type { Point } from '../types.ts'
import type { FloorPlanTrace } from './floorPlanTrace.ts'

type Axis = 'x' | 'y'
type Fit = { scale: number; offset: number }
type InkProfile = { at: number; weight: number; ink: Float32Array }
const identity: Fit = { scale: 1, offset: 0 }
const mapped = (n: number, fit: Fit) => n * fit.scale + fit.offset

// Measure ink along each proposed wall span. A long wall carries more evidence
// than a short run of lettering, and blank space in a doorway is allowed.
function wallProfiles(trace: FloorPlanTrace, raster: ImageData, axis: Axis, acrossFit: Fit) {
  const vertical = axis === 'x', across = vertical ? 'y' : 'x'
  const size = vertical ? raster.width : raster.height, otherSize = vertical ? raster.height : raster.width
  const profiles: InkProfile[] = []
  for (const wall of trace.walls) {
    const span = Math.abs(wall.end[across] - wall.start[across]) * otherSize
    if (span < 10 || Math.abs(wall.end[axis] - wall.start[axis]) * size > Math.max(2, .04 * span)) continue
    const from = Math.max(0, Math.round(mapped(Math.min(wall.start[across], wall.end[across]), acrossFit) * otherSize))
    const to = Math.min(otherSize, Math.round(mapped(Math.max(wall.start[across], wall.end[across]), acrossFit) * otherSize))
    if (to - from < 8) continue
    const raw = new Float32Array(size), ink = new Float32Array(size)
    for (let n = 0; n < size; n++) {
      let sum = 0
      for (let t = from; t < to; t++) {
        const pixel = (vertical ? t * raster.width + n : n * raster.width + t) * 4
        const light = (raster.data[pixel] + 2 * raster.data[pixel + 1] + raster.data[pixel + 2]) / 4
        sum += Math.min(1, Math.max(0, (205 - light) / 105))
      }
      raw[n] = sum / (to - from)
    }
    for (let i = 1; i < size - 1; i++) ink[i] = (raw[i - 1] + 2 * raw[i] + raw[i + 1]) / 4
    profiles.push({ at: (wall.start[axis] + wall.end[axis]) / 2, weight: span * (wall.kind === 'external' ? 2 : 1), ink })
  }
  return profiles
}

function fitAxis(profiles: InkProfile[], start: Fit, min: number, max: number): Fit {
  if (profiles.length < 2) return start
  const size = profiles[0].ink.length
  const total = profiles.reduce((sum, p) => sum + p.weight, 0)
  function score(fit: Fit) {
    if (mapped(min, fit) < 0 || mapped(max, fit) > 1) return -1
    let sum = 0, first = 1, last = 0
    for (const p of profiles) {
      const strength = p.ink[Math.round(mapped(p.at, fit) * (size - 1))] ?? 0
      sum += strength * p.weight
      if (strength >= .36) { first = Math.min(first, p.at); last = Math.max(last, p.at) }
    }
    if (last - first < .2 * (max - min)) return 0
    return sum / total - .12 * (Math.abs(fit.scale - 1) + Math.abs(fit.offset))
  }
  const baseline = score(start)
  let best = start, bestScore = baseline
  const middle = (min + max) / 2
  const shiftLimit = Math.ceil(.18 * size)
  for (let percent = 72; percent <= 142; percent++) {
    const scale = percent / 100
    for (let shift = -shiftLimit; shift <= shiftLimit; shift++) {
      const fit = { scale, offset: middle * (1 - scale) + shift / size }
      const quality = score(fit)
      if (quality > bestScore) { best = fit; bestScore = quality }
    }
  }
  return bestScore >= .36 && bestScore > baseline + .045 ? best : start
}

export function fitTraceToImage(trace: FloorPlanTrace, raster: ImageData): FloorPlanTrace {
  if (!trace.walls.length) return trace
  const points = [...trace.walls.flatMap(wall => [wall.start, wall.end]), ...trace.labels.map(label => label.point)]
  const xs = points.map(p => p.x), ys = points.map(p => p.y)
  let x = identity, y = identity
  // Re-evaluate the wall spans after moving perpendicular walls into position.
  for (let pass = 0; pass < 2; pass++) {
    x = fitAxis(wallProfiles(trace, raster, 'x', y), x, Math.min(...xs), Math.max(...xs))
    y = fitAxis(wallProfiles(trace, raster, 'y', x), y, Math.min(...ys), Math.max(...ys))
  }
  if (x === identity && y === identity) return trace
  const move = (p: Point) => ({ x: mapped(p.x, x), y: mapped(p.y, y) })
  return { ...trace, walls: trace.walls.map(w => ({ ...w, start: move(w.start), end: move(w.end) })),
    labels: trace.labels.map(label => ({ ...label, point: move(label.point) })) }
}
