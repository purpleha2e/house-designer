import { BufferGeometry, Float32BufferAttribute } from 'three'
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'

// Cross-section measured from panel_interior_door_closed.glb, from rail to panel centre.
const detailedFlatPanelProfile = [
  [0, .065], [.035, .09], [.07, .155], [.12, .23], [.18, .235], [.22, .29],
  [.26, .50], [.31, .54], [.36, .63], [.43, 1], [.52, 1],
] as const
const detailedPanelProfile = [
  ...detailedFlatPanelProfile, [.57, .93],
  [.89, .29], [.93, .16], [.97, .04], [1, 0],
] as const

// Exterior infill ends at the inner edge of the moulding, leaving a level recessed field.
const simpleFlatPanelProfile = [[0, 0], [.18, 0], [1, 1]] as const

export function createMouldedPanelGeometry(width: number, height: number, thickness: number, detailed: boolean, exterior: boolean) {
  const profile = detailed ? (exterior ? detailedFlatPanelProfile : detailedPanelProfile) : simpleFlatPanelProfile
  const band = Math.min(detailed ? .056 : .015, Math.min(width, height) * .32)
  const relief = Math.min(thickness * .26, band * .24)
  const positions: number[] = []
  const rings = profile.map(([inset, depth]) => {
    const x = width / 2 - band * inset, y = height / 2 - band * inset
    return { x, y, z: thickness * .49 - depth * relief }
  })
  const corners = ({ x, y, z }: typeof rings[number], face: number) =>
    [[-x, -y, z * face], [x, -y, z * face], [x, y, z * face], [-x, y, z * face]]
  const quad = (a: number[], b: number[], c: number[], d: number[]) => positions.push(...a, ...b, ...c, ...a, ...c, ...d)
  const fields: { start: number; face: number }[] = []
  for (const face of [-1, 1]) {
    const sections = rings.map(ring => corners(ring, face))
    for (let band = 0; band < sections.length - 1; band++) {
      const outer = sections[band], inner = sections[band + 1]
      for (let i = 0; i < 4; i++) {
        const next = (i + 1) % 4
        if (face > 0) quad(outer[i], outer[next], inner[next], inner[i])
        else quad(outer[next], outer[i], inner[i], inner[next])
      }
    }
    const [a, b, c, d] = sections[sections.length - 1]
    fields.push({ start: positions.length / 3, face })
    if (face > 0) quad(a, b, c, d)
    else quad(a, d, c, b)
  }
  const front = corners(rings[0], 1), back = corners(rings[0], -1)
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4
    quad(back[i], back[next], front[next], front[i])
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2))
  geometry.computeVertexNormals()
  const moulded = toCreasedNormals(geometry, Math.PI / 9)
  // Keep the broad face flat-lit where it meets the smoothed moulding.
  const normals = moulded.getAttribute('normal')
  for (const { start, face } of fields) {
    for (let i = start; i < start + 6; i++) normals.setXYZ(i, 0, 0, face)
  }
  return moulded
}
