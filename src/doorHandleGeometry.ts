import { CylinderGeometry, ExtrudeGeometry, LatheGeometry, Path, Shape, SphereGeometry, TorusGeometry, Vector2,
  type BufferGeometry, type Mesh } from 'three'
import type { DoorHandleStyle } from './doorDesign.ts'

export function doorRingGeometry() {
  return new TorusGeometry(.04, .007, 16, 72)
}

function keyhole() {
  return new Path().moveTo(.003, -.014).lineTo(.003, -.005)
    .absarc(0, 0, .006, -Math.PI / 3, 4 * Math.PI / 3, false)
    .lineTo(-.003, -.014).closePath()
}

function lockPlate(long: boolean) {
  const outline = new Shape()
  if (long) {
    const x = .023, y = .083, corner = .005
    outline.moveTo(-x + corner, -y).lineTo(x - corner, -y).lineTo(x, -y + corner).lineTo(x, y - corner)
      .lineTo(x - corner, y).lineTo(-x + corner, y).lineTo(-x, y - corner).lineTo(-x, -y + corner).closePath()
  } else {
    outline.absarc(0, 0, .022, 0, 2 * Math.PI, false)
  }
  const hole = keyhole()
  outline.holes.push(new Path(hole.getPoints(12).map(point => point.add(new Vector2(0, long ? -.057 : .004)))))
  return new ExtrudeGeometry(outline, { depth: .005, bevelEnabled: true, bevelSize: .001, bevelThickness: .001, bevelSegments: 1 })
}

function sculptedKnob(octagonal: boolean) {
  const profile = octagonal
    ? [[0, -.013], [.022, -.013], [.033, -.004], [.033, .012], [.025, .018], [0, .018]]
    : [[0, -.013], [.022, -.013], [.032, -.006], [.034, .006], [.029, .017], [.015, .024], [.007, .026], [0, .026]]
  const geometry = new LatheGeometry(profile.map(([radius, depth]) => new Vector2(radius, depth)), octagonal ? 8 : 96)
  if (octagonal) {
    const faceted = geometry.toNonIndexed()
    geometry.dispose()
    faceted.computeVertexNormals()
    return faceted
  }
  const points = geometry.getAttribute('position')
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i), z = points.getZ(i)
    const flute = 1 + .09 * Math.cos(16 * Math.atan2(x, z))
    points.setXYZ(i, x * flute, points.getY(i), z * flute)
  }
  geometry.computeVertexNormals()
  return geometry
}

type MountHandlePart = (name: string, geometry: BufferGeometry, x: number, y: number, out: number) => Mesh

export function addDoorHandle(style: DoorHandleStyle, hingeSide: -1 | 1, face: number, mount: MountHandlePart) {
  const disc = (name: string, geometry: BufferGeometry, y: number, out: number) => {
    mount(name, geometry, 0, y, out).rotation.x = face * Math.PI / 2
  }
  const plate = (long: boolean, y: number) => {
    mount(long ? 'handle-backplate' : 'handle-escutcheon', lockPlate(long), 0, y, .001).rotation.y = face > 0 ? 0 : Math.PI
  }

  if (style === 'ring-pull') {
    disc('handle-ring-mount', new CylinderGeometry(.022, .025, .008, 24), .041, .004)
    disc('handle-ring-pivot', new CylinderGeometry(.009, .011, .020, 16), .041, .014)
    mount('door-handle', doorRingGeometry(), 0, 0, .021).rotation.x = face * .15
    return
  }

  const longPlate = style === 'backplate-lever' || style === 'round-knob'
  if (longPlate) plate(true, 0)
  else {
    const sides = style === 'octagonal-knob' ? 8 : 32
    disc('handle-rosette', new CylinderGeometry(.024, .025, .008, sides), 0, .004)
  }
  if (style === 'rosette-lever') plate(false, -.058)

  if (style === 'round-knob' || style === 'octagonal-knob' || style === 'decorative-knob') {
    disc('handle-neck', new CylinderGeometry(.012, .016, .029, 20), 0, .019)
    if (style === 'round-knob') {
      mount('door-handle', new SphereGeometry(.027, 24, 16), 0, 0, .041).scale.z = .76
    } else {
      disc('door-handle', sculptedKnob(style === 'octagonal-knob'), 0, .037)
    }
    return
  }

  const straight = style === 'rosette-lever'
  disc('handle-neck', new CylinderGeometry(.01, .01, .047, 16), 0, .025)
  const lever = new CylinderGeometry(.009, straight ? .009 : .01, straight ? .12 : .102, 18)
  mount('door-handle', lever, hingeSide * (straight ? .05 : .045), 0, .047).rotation.z = Math.PI / 2
}
