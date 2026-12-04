import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareWallRendering, resolveWallEngineFinish } from '../src/wallEngine/wallRenderPreparation.ts'
import { buildWallBodyPerimeterMeshFaces, buildWallMeshFaces } from '../src/wallEngine/wallMesh.ts'
import type { SurfaceMaterialAssignment, Wall } from '../src/types.ts'

test('default grid starts at each mitred bottom corner and continues across openings on an upper floor', () => {
  const corner = { x: -3.47, y: 1.83 }
  const wall: Wall = { id: 'front', kind: 'external', start: { x: corner.x + 3, y: corner.y + 4 },
    end: corner, thickness: .2, height: 2.7, openings: [{ id: 'window', center: 2.1, width: .9, height: 1.2, bottom: .73 }] }
  const walls: Wall[] = [wall, { ...wall, id: 'return', start: corner,
    end: { x: corner.x - 4, y: corner.y + 3 }, openings: [] }]
  const faces = buildWallBodyPerimeterMeshFaces(walls, { verticalUvOffset: 3.17 })
  const job = { kind: 'render' as const, walls, faces, floorId: 'upper', elevation: 3.17, surfaceAssignments: [] }
  const { renderFaces } = prepareWallRendering(job)
  const tops = renderFaces.filter(face => face.kind === 'top')
  assert.ok(tops.length)
  for (const face of tops) {
    for (const vertex of face.vertices) assert.deepEqual(vertex.uv, [.5, .5])
  }
  for (const side of [1, -1]) {
    const vertices = renderFaces.filter(face => face.wallId === wall.id && face.kind === 'side' &&
      face.pickSource.side === side && Math.abs(face.normal[0] * .6 + face.normal[2] * .8) < 1e-6).flatMap(face => face.vertices)
    const distance = ([x, , z]: number[]) => x * .6 + z * .8
    const start = Math.min(...vertices.filter(v => v.position[1] === 0).map(v => distance(v.position)))
    assert.ok(vertices.length > 4 && Number.isFinite(start))
    for (const { position, uv } of vertices) {
      assert.ok(Math.abs(uv[0] - (distance(position) - start)) < 1e-5)
      assert.equal(uv[1], position[1])
    }
  }
  const assignment: SurfaceMaterialAssignment = { id: 'finish', materialId: 'brick',
    target: { type: 'wall-face', wallId: wall.id, side: 'both' } }
  const assigned = prepareWallRendering({ ...job, surfaceAssignments: [assignment], availableMaterialIds: ['brick'] })
  for (const face of assigned.renderFaces.filter(f => f.wallId === wall.id && f.kind === 'side')) {
    assert.deepEqual(face.vertices, faces.find(original => original.faceId === face.faceId)!.vertices)
  }
})

test('worker wall preparation preserves vertices and batches equivalent side/cap finishes',()=>{
  const wall:Wall={id:'wall',kind:'external',start:{x:0,y:0},end:{x:2,y:0},height:2.4,thickness:.3}
  const faces=buildWallMeshFaces([wall]),original=structuredClone(faces)
  const assignment:SurfaceMaterialAssignment={id:'paint',materialId:'white',target:{type:'wall-face',floorId:'floor',wallId:'wall',side:'both'}}
  const result=structuredClone(prepareWallRendering({kind:'render',faces,walls:[wall],surfaceAssignments:[assignment],floorId:'floor',elevation:0}))
  assert.deepEqual(faces,original,'worker preparation must not mutate canonical clipping faces')
  assert.equal(result.payload.groups.length,2,'equivalent painted faces share one slot; unassigned wall body retains its fallback')
  assert.equal(result.payload.positions.length,faces.length*6*3)
  assert.equal(result.renderFaces.length,faces.length)
  for(const slot of result.payload.materialSlots)assert.equal(resolveWallEngineFinish({source:slot.source,surfaceAssignments:[assignment],wallsById:new Map([['wall',wall]])}).assignment?.materialId,
    slot.source.role==='cap'||typeof slot.source.side==='number'?'white':undefined)
  const side=faces.find(face=>face.pickSource.side===1)!
  const fragment:SurfaceMaterialAssignment={id:'brick',materialId:'brick',target:{type:'wall-surface-fragment',wallId:'wall',side:1,fragmentId:side.faceId}}
  const changed=prepareWallRendering({kind:'render',faces,walls:[wall],surfaceAssignments:[assignment,fragment],floorId:'floor',elevation:0})
  const painted=changed.renderFaces.find(face=>face.faceId===side.faceId)!
  assert.equal(painted.materialSource.fragmentId,side.faceId)
  assert.equal(resolveWallEngineFinish({source:painted.materialSource,surfaceAssignments:[assignment,fragment],wallsById:new Map([['wall',wall]])}).assignment?.materialId,'brick')
})
