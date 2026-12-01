import { ExtrudeGeometry, Shape } from 'three'
import type { WindowDesign } from './windowDesign.ts'

export const windowSillHeight = .022
export const windowCillInset = .008

export function stoneLedgeGeometry(corners: { x: number; z: number }[], thickness: number) {
  const shape = new Shape()
  corners.forEach(({ x, z }, i) => i ? shape.lineTo(x, z) : shape.moveTo(x, z))
  // The top beds against the underside of the frame at y = 0.
  const geometry = new ExtrudeGeometry(shape.closePath(), { depth: thickness, bevelEnabled: false }).rotateX(Math.PI / 2)
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv')
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    if (Math.abs(normal.getY(i)) > .9) uv.setXY(i, x, z)
    else uv.setXY(i, x * normal.getZ(i) - z * normal.getX(i), y)
  }
  return geometry
}

export function internalSillGeometry(width: number, depth: number) {
  const radius = windowSillHeight / 2
  const centre = radius - depth
  // For very short projections the semicircle finishes underneath the frame.
  const back = Math.max(0, centre)
  const section = new Shape().absarc(radius, centre, radius, Math.PI, 2 * Math.PI, false)
    .lineTo(windowSillHeight, back).lineTo(0, back).closePath()
  return new ExtrudeGeometry(section, { depth: width, bevelEnabled: false, curveSegments: 8 })
    .translate(-radius, 0, -width / 2).rotateZ(Math.PI / 2).rotateY(Math.PI / 2)
}

export function exteriorCillGeometry(width: number, cill: NonNullable<WindowDesign['cill']>) {
  const height = windowSillHeight
  const nose = windowCillInset + cill.projection
  const section = new Shape().moveTo(0, 0).lineTo(height, 0).lineTo(height, windowCillInset)
  if (cill.detail === 'detailed') {
    const lip = Math.min(.004, cill.projection / 4)
    section.lineTo(.016, nose - lip).lineTo(.013, nose).lineTo(.006, nose)
      .lineTo(.004, nose - lip).lineTo(0, nose - lip)
      .lineTo(0, nose - 2 * lip).lineTo(.003, nose - 2.5 * lip).lineTo(0, nose - 3 * lip)
  } else section.lineTo(.009, nose).lineTo(0, nose)
  return new ExtrudeGeometry(section.closePath(), { depth: width, bevelEnabled: false })
    .translate(-height / 2, 0, -width / 2).rotateZ(Math.PI / 2).rotateY(Math.PI / 2)
}
