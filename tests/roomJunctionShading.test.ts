import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { createCeilingShadeMap } from '../src/materials/ceilingShading.ts'
import { getRenderedWalls } from '../src/wallGeometry.ts'
import { buildWallTopology } from '../src/wallTopology.ts'
import { buildFloorWallSurfaceFaces } from '../src/wallEngine/floorWallSurfaceMesh.ts'
import { buildWallBufferGeometryPayload } from '../src/wallEngine/wallBuffer.ts'
import { createWallBufferGeometry } from '../src/wallEngine/wallThreeGeometry.ts'
import type { FloorLevel } from '../src/types.ts'

const { floors } = JSON.parse(readFileSync(new URL('../colin_house_v2.json', import.meta.url), 'utf8')) as { floors: FloorLevel[] }
const floor = floors[0]
const rooms = buildWallTopology(floor.walls).rooms

test('the sofa wall receives continuous corner shading up to the Colin bay return', () => {
  const faces = buildFloorWallSurfaceFaces({ renderedWalls: getRenderedWalls(floor.walls), rooms, useWallBodyPerimeterMesh: true })
  const payload = buildWallBufferGeometryPayload(faces, { floorId: floor.id, materialBatchKey: () => 'paint' })
  const geometry = createWallBufferGeometry(payload)
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const mesh = new Mesh(geometry, material)
  try {
    // Each pair straddles a coplanar seam on one side of the bay return.
    for (const [x,z,dx,dz] of [[2,17.42,1,0],[2,17.48,1,0],[2.64,17,0,1],[2.7,17,0,1]]) {
      const hit = new Raycaster(new Vector3(x, 1.5, z), new Vector3(dx, 0, dz)).intersectObject(mesh)[0]
      assert.ok(hit?.face)
      const plane = dx ? new Vector3(0,-1,-17.594) : new Vector3(-1,0,-2.845)
      const planes = [0, 1].map(i => new Vector3().fromBufferAttribute(geometry.attributes[`hdGICorner${i}`], hit.face!.a))
      assert.ok(planes.some(p => p.distanceTo(plane) < .002), `Missing bay return at (${x}, ${z})`)
    }
  } finally { geometry.dispose(); material.dispose() }
})

test('a projecting wall still meets the shaded ceiling on a shallow return', () => {
  const outline = [[0,0],[4,0],[4,3],[3.2,3],[3.2,2.7],[2,2.7],[2,3],[0,3]].map(([x,y])=>({x,y}))
  for (const polygon of [outline, [...outline].reverse()]) {
    const map = createCeilingShadeMap(polygon)!
    const { data, width, height } = map.image
    const at = (x: number,y: number, channel = 0) =>
      data[4 * (Math.floor(y * height / 3) * width + Math.floor(x * width / 4)) + channel]
    try {
      const contact = at(2.02, 2.68), straight = at(2.6, 2.68), recess = at(1.97, 2.97)
      assert.ok(straight > 0 && straight < .4 * 255, 'the straight wall casts a subtle ceiling shadow')
      assert.ok(contact > .45 * straight && contact < .8 * straight, `tip ${contact}, straight ${straight}`)
      assert.ok(recess > contact, 'a recessed corner receives additional shade')
      assert.ok(at(2.6, 2.43) < .3 * straight, 'the contact shadow fades within a few decimetres')
      assert.equal(at(2.6, 2.26), 0, 'the projecting wall does not darken the open ceiling')
      assert.equal(at(2,1.4), 0, 'the centre of the room keeps its ceiling brightness')
      assert.ok(at(2.6, 2.68, 2) < 45, 'the ceiling probe moves away from the wall and into the room')
      assert.ok(at(1.97, 2.68, 1) < 128, 'the ceiling probe moves to the open side of the projecting tip')
      assert.equal(at(2, 1.4, 1), 128, 'the centre of the room keeps its original skylight probe')
      assert.equal(at(2, 1.4, 2), 128, 'the centre of the room keeps its original skylight probe')
    } finally { map.dispose() }
  }
})

test('the angled bay wall has the same room shading beside and above the window', () => {
  const faces = buildFloorWallSurfaceFaces({ renderedWalls: getRenderedWalls(floor.walls), rooms, useWallBodyPerimeterMesh: true })
  const bayWall = floor.walls.find(w => w.start.x > 2.6 && w.start.x < 2.7 && w.start.y > 17 && w.end.y > 18)!
  const inside = faces.filter(f => f.wallId === bayWall.id && f.kind === 'side' && f.normal[0] < -.7 && f.normal[2] < -.7)
  assert.ok(inside.length >= 3, 'the opening and mitre split the interior face')
  const knownRoom = inside.find(f => f.maskRoomSignature)?.maskRoomSignature
  assert.ok(knownRoom)
  for (const f of inside) assert.equal(f.maskRoomSignature, knownRoom, f.faceId)
  const outside = faces.filter(f => f.wallId === bayWall.id && f.normal[0] > .7 && f.normal[2] > .7)
  assert.ok(outside.length > 0)
  for (const f of outside) assert.equal(f.maskRoomSignature, undefined, f.faceId)
})
