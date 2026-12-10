import { BufferGeometry, Float32BufferAttribute } from 'three'
import type { SkirtingProfile } from './modelPreferences'
import type { Point } from './types'

export function createSkirtingGeometry({ elevation, end, endInner, start, startInner, profile }: {
  elevation: number
  end: Point
  endInner: Point
  start: Point
  startInner: Point
  profile: SkirtingProfile
}) {
  const positions: number[] = []
  const indices: number[] = [0, 2, 3, 0, 1, 2]

  // The innermost points define the full-depth mitre or door return. Scale
  // that same join at each level so adjoining mouldings meet along the curve.
  profile.face.forEach(([height, depth], level) => {
    const y = elevation + height
    const fraction = depth / profile.depth
    positions.push(start.x, y, start.y, end.x, y, end.y,
      end.x + (endInner.x - end.x) * fraction, y, end.y + (endInner.y - end.y) * fraction,
      start.x + (startInner.x - start.x) * fraction, y, start.y + (startInner.y - start.y) * fraction)
    if (level === 0) return
    const a = (level - 1) * 4
    const b = level * 4
    indices.push(a, b + 1, a + 1, a, b, b + 1,
      a + 1, b + 2, a + 2, a + 1, b + 1, b + 2,
      a + 2, b + 3, a + 3, a + 2, b + 2, b + 3,
      a + 3, b, a, a + 3, b + 3, b)
  })
  const top = (profile.face.length - 1) * 4
  indices.push(top, top + 2, top + 1, top, top + 3, top + 2)
  const indexed = new BufferGeometry()
  indexed.setAttribute('position', new Float32BufferAttribute(positions, 3))
  indexed.setIndex(indices)
  const geometry = indexed.toNonIndexed()
  indexed.dispose()
  geometry.computeVertexNormals()
  return geometry
}
