import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { assembleRoofCells, constructRoofAssembly, constructRoofLinings, constructJoinedRoofAssembly, createJoinedRoofAssemblyGeometries, createRoofAssemblyGeometries, roofPanelSolid } from '../src/roofAssembly.ts'
import { subtractSolid } from '../src/convexSolid.ts'
import { getRoofCoverageUndersideFaces, roofJunctionInput, resolveRoofJunctions, roofSurfaceHeights, roofToWorld } from '../src/roofJunctions.ts'
import { resolveBuildingRoofs } from '../src/roofBuildingGeometry.ts'
import { buildBuildingRoomVolumes } from '../src/buildingRoomVolumes.ts'
import type { FloorLevel, RoofStructure } from '../src/types.ts'
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { getPitchedRoofHeightAtX } from '../src/roofProfile.ts'

function closed(assembly: ReturnType<typeof assembleRoofCells>) {
  assert.ok(assembly.faces.length)
  const bad = assembly.edges.filter(edge => edge.faces.length !== 2)
  assert.equal(bad.length, 0, `every boundary edge has two incident faces: ${JSON.stringify(bad.slice(0, 5))}`)
  assert.ok(assembly.faces.every(face => face.points.flat().every(Number.isFinite)))
}

test('Colin gable overhang retains its lower skin above the projecting bay room', () => {
  const { floors } = JSON.parse(readFileSync(new URL('../colin_house_v2.json', import.meta.url), 'utf8')) as { floors: FloorLevel[] }
  const roofs = resolveBuildingRoofs(floors)
  const { cuts, exteriorTrimCuts } = buildBuildingRoomVolumes(floors, roofs)
  const target = roofs.find(candidate => candidate.roof.id === 'b9c4f4d7-2ea6-4bc2-8b59-481280115509')!
  const parts = createJoinedRoofAssemblyGeometries(roofs.map(candidate => ({
    resolved: candidate.resolved, abuttingWalls: candidate.abuttingWalls, roomCuts: cuts, exteriorTrimCuts,
  })))
  const geometry = parts.get(target.roof.id)!
  const material = new MeshBasicMaterial()
  const soffit = new Mesh(geometry.soffit, material)
  soffit.position.set(target.roof.position.x, target.resolved.elevation, target.roof.position.y)
  soffit.rotation.y = target.roof.rotation
  soffit.updateMatrixWorld(true)
  const topSkin = soffit.clone()
  topSkin.geometry = geometry.top
  topSkin.updateMatrixWorld(true)
  try {
    for (const z of [17.92, 17.98, 18.04]) for (const x of [0, .4, .8, 1.26, 1.7, 2.1, 2.5]) {
      const hit = new Raycaster(new Vector3(x, 4.8, z), new Vector3(0, 1, 0)).intersectObject(soffit)[0]
      assert.ok(hit, `no sky-visible hole in the underside at ${x}, ${z}`)
      const top = new Raycaster(new Vector3(x, 10, z), new Vector3(0, -1, 0)).intersectObject(topSkin)[0]
      assert.ok(top && Math.abs(top.point.y - hit.point.y - target.roof.thickness!) < 1e-5,
        'the retained surface is the existing lower skin, not a patch above it')
    }
  } finally {
    for (const roof of parts.values()) Object.values(roof).forEach(part => part?.dispose())
    material.dispose()
  }
})

test('cutting a constructed roof panel closes the cut and retains its material ownership', () => {
  const panel = roofPanelSolid([[0, 1, 0], [2, 2, 0], [2, 2, 2], [0, 1, 2]], (x) => 0.8 + x / 2, 'top', 'underside', 'shell')!
  const cells = subtractSolid(panel, [[1, 0, 0, -1], [0, 0, 1, -1]], 'shell')
  const assembly = assembleRoofCells(cells)
  closed(assembly)
  assert.ok(assembly.faces.some(face => face.tag === 'shell' && face.points.every(p => Math.abs(p[0] - 1) < 1e-7)))
  assert.ok(assembly.faces.some(face => face.tag === 'top'))
})

test('joining unequal panel subdivisions removes their internal walls and conforms the shared boundary', () => {
  const make = (x1: number, x2: number, z1: number, z2: number) => roofPanelSolid(
    [[x1, 1, z1], [x2, 1, z1], [x2, 1, z2], [x1, 1, z2]], () => 0, 'top', 'underside', 'shell')!
  const assembly = assembleRoofCells([make(0, 1, 0, 2), make(1, 2, 0, 1), make(1, 2, 1, 2)])
  closed(assembly)
  assert.ok(!assembly.faces.some(face => face.points.every(p => Math.abs(p[0] - 1) < 1e-7)))
})

test('roof and eave boxes form one closed assembly after a room-volume cut', () => {
  const roof: RoofStructure = { id: 'roof', type: 'up-and-over', width: 6, depth: 8,
    pitchDegrees: 30, position: { x: 0, y: 0 }, rotation: 0, overhangSide: 0.3 }
  const resolved = resolveRoofJunctions([roofJunctionInput(roof, 'floor', 3)])[0]
  const input = { resolved, roomCuts: [{ face: [[-5, 4, 1], [0, 4, 1], [0, 4, 2], [-5, 4, 2]] as [number, number, number][], thickness: 0.04, bottomY: 0 }] }
  const assembly = constructRoofAssembly(input)
  closed(assembly)
  assert.ok(assembly.faces.some(face => face.tag === 'eaves'))
  const geometries = createRoofAssemblyGeometries(input)
  for (const geometry of Object.values(geometries)) {
    assert.ok([...geometry.getAttribute('position').array, ...geometry.getAttribute('normal').array, ...geometry.getAttribute('uv').array].every(Number.isFinite))
    geometry.dispose()
  }
})

test('a clipping roof keeps its overhang above the walls it trims in its own room', () => {
  const { floors } = JSON.parse(readFileSync(new URL('../colin_house_v2.json', import.meta.url), 'utf8')) as { floors: FloorLevel[] }
  const roofs = resolveBuildingRoofs(floors)
  const porch = roofs.find(candidate => candidate.roof.id === '316c6436-0af8-4dc5-9790-ad4352f645cc')!
  assert.equal(porch.roof.position.x, 4.820947043446451, 'the authored roof remains central')
  assert.equal(porch.roof.supportWidth, 3.100000086892902)
  const { cuts } = buildBuildingRoomVolumes(floors, roofs)
  const geometries = createRoofAssemblyGeometries({ resolved: porch.resolved,
    abuttingWalls: porch.abuttingWalls, roomCuts: cuts })
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const mesh = new Mesh(geometries.top, material)
  mesh.position.set(porch.roof.position.x, porch.floorTopElevation, porch.roof.position.y)
  mesh.updateMatrixWorld(true)
  for (const z of [16.7, 17, 17.45]) {
    const hits = new Raycaster(new Vector3(3.14, 2.5, z), new Vector3(0, -1, 0)).intersectObject(mesh)
    assert.ok(hits.length, 'the horizontal room fallback must not remove the roof overhang')
    assert.ok(hits[0].point.y < 2.4, 'the wall needs trimming; the roof was not raised to hide it')
  }
  const parts = Object.values(geometries).map(geometry => {
    const part = mesh.clone()
    part.geometry = geometry
    part.updateMatrixWorld(true)
    return part
  })
  for (const x of [3.17, 3.2, 3.25]) for (const z of [16.8, 17, 17.2]) {
    const hits = new Raycaster(new Vector3(x, 1.8, z), new Vector3(0, 1, 0), 0, 0.5).intersectObjects(parts)
    assert.equal(hits.length, 0, `the boxed eave must not hang below the sloping hall ceiling at ${x}, ${z}`)
  }
  const exteriorEave = new Raycaster(new Vector3(3.14, 1.8, 17), new Vector3(0, 1, 0), 0, 0.599).intersectObjects(parts)
  assert.ok(exteriorEave.length, 'the same exterior boxed eave remains outside the hall wall')
  Object.values(geometries).forEach(geometry => geometry.dispose())
  material.dispose()
})

test('Colin front bay fascia remains continuous after narrow room triangles trim its interior', () => {
  const { floors } = JSON.parse(readFileSync(new URL('../colin_house_v2.json', import.meta.url), 'utf8')) as { floors: FloorLevel[] }
  const roofs = resolveBuildingRoofs(floors)
  const bay = roofs.find(candidate => candidate.roof.id === '316c6436-0af8-4dc5-9790-ad4352f645cc')!
  const { cuts, exteriorTrimCuts } = buildBuildingRoomVolumes(floors, roofs)
  const geometry = createRoofAssemblyGeometries({ resolved: bay.resolved,
    abuttingWalls: bay.abuttingWalls, roomCuts: cuts, exteriorTrimCuts })
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const fascia = new Mesh(geometry.eaves!, material)
  fascia.position.set(bay.roof.position.x, bay.floorTopElevation, bay.roof.position.y)
  fascia.updateMatrixWorld(true)
  try {
    for (let x = 3.80; x <= 3.84; x += 0.0005) for (const y of [2.13, 2.2, 2.27]) {
      const hits = new Raycaster(new Vector3(x, y, 18.8), new Vector3(0, 0, -1), 0, .1).intersectObject(fascia)
      assert.ok(hits.length, `fascia slit at ${x}, ${y}`)
    }
  } finally {
    Object.values(geometry).forEach(part => part?.dispose())
    material.dispose()
  }
})

test('saved asymmetric junction roofs produce closed assemblies including chamfers and eave extensions', () => {
  const { floors } = JSON.parse(readFileSync(new URL('./fixtures/roofFinishingRegression.json', import.meta.url), 'utf8')) as { floors: FloorLevel[] }
  for (const mounted of [false, true]) {
    if (mounted) floors.flatMap(f => f.roofs ?? []).forEach(r => { delete r.mountSide })
    for (const candidate of resolveBuildingRoofs(floors)) {
      const assembly = constructRoofAssembly({ resolved: candidate.resolved, abuttingWalls: candidate.abuttingWalls })
      if (assembly.faces.length) closed(assembly)
    }
  }
})

test('a passive fitted roof preserves the joined valley below the horizontal room ceiling', () => {
  const { floors } = JSON.parse(readFileSync(new URL('../colin_house_v2.json', import.meta.url), 'utf8')) as { floors: FloorLevel[] }
  const candidates = resolveBuildingRoofs(floors)
  const roofs = candidates.filter(candidate => candidate.floorId === floors[1].id)
  const cuts = buildBuildingRoomVolumes(floors, candidates).cuts
  const geometries = createJoinedRoofAssemblyGeometries(roofs.map(candidate => ({
    resolved: candidate.resolved, abuttingWalls: candidate.abuttingWalls, roomCuts: cuts,
  })))
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const meshes = roofs.map(candidate => {
    const mesh = new Mesh(geometries.get(candidate.roof.id)!.top, material)
    mesh.position.set(candidate.roof.position.x, candidate.floorTopElevation, candidate.roof.position.y)
    mesh.rotation.y = candidate.roof.rotation
    mesh.updateMatrixWorld(true)
    return mesh
  })
  for (const x of [3.16, 3.18, 3.2]) for (const z of [15.85, 15.95, 16.05]) {
    const expected = Math.max(...roofs.flatMap(candidate => roofSurfaceHeights(candidate.resolved.faces, { x, y: z })))
    assert.ok(expected < 5.1, 'the valley is below the unfitted room ceiling')
    const hit = new Raycaster(new Vector3(x, 10, z), new Vector3(0, -1, 0)).intersectObjects(meshes)[0]
    assert.ok(hit && Math.abs(hit.point.y - expected) < 1e-5,
      `the room must not carve a hole through the valley at ${x}, ${z}`)
  }
  const branchIndex = roofs.findIndex(candidate => candidate.roof.id === 'b9c4f4d7-2ea6-4bc2-8b59-481280115509')
  const eaves = meshes[branchIndex].clone()
  eaves.geometry = geometries.get(roofs[branchIndex].roof.id)!.eaves
  eaves.updateMatrixWorld(true)
  const wallInsideZ = 16.20428526292765
  const edge = new Raycaster(new Vector3(3.25, 4.805, 15.5), new Vector3(0, 0, 1)).intersectObject(eaves)[0]
  assert.ok(edge && edge.point.z > wallInsideZ + 0.00005 && edge.point.z < wallInsideZ + 0.001,
    'the eave closure sits inside the wall, without a coplanar strip on its room-side finish')
  const receiver = roofs.find(candidate => candidate.roof.fitSupportingWalls)!
  const ceilingAtValley = roofSurfaceHeights(getRoofCoverageUndersideFaces(receiver.resolved), { x: 3.295, y: 15.938 })
  assert.ok(ceilingAtValley.length && Math.max(...ceilingAtValley) < 5.08,
    'the fitted roof includes its passive joined branch when cutting the horizontal ceiling')
  const linings = constructRoofLinings({ resolved: receiver.resolved, roomCuts: cuts })
  assert.ok(linings.length)
  linings.forEach(closed)
  const lining = new Mesh(geometries.get(receiver.roof.id)!.underside, material)
  lining.position.set(receiver.roof.position.x, receiver.floorTopElevation, receiver.roof.position.y)
  lining.rotation.y = receiver.roof.rotation
  lining.updateMatrixWorld(true)
  for (const x of [3.125, 3.15, 3.25]) for (const z of [15.8, 16, 16.15]) {
    const hit = new Raycaster(new Vector3(x, 4.5, z), new Vector3(0, 1, 0)).intersectObject(lining)[0]
    assert.ok(hit && hit.point.y < 5.1, `the receiving room has its own continuous ceiling finish at ${x}, ${z}`)
  }
  geometries.forEach(parts => Object.values(parts).forEach(geometry => geometry.dispose()))
  material.dispose()
})

test('deep chamfers keep the lowered fascia and soffit closed below the original eave', () => {
  const roof: RoofStructure = { id: 'roof', type: 'up-and-over', width: 4.4, depth: 6.4,
    supportWidth: 4, supportDepth: 6, supportPosition: { x: 0, y: 0 },
    pitchDegrees: 33, position: { x: 0, y: 0 }, rotation: 0,
    overhangSide: 0.2, overhangEnd: 0.2, thickness: 0.04,
    ridgeEndChamfer: { angleDegrees: 33, distance: 4.25 } }
  const resolved = resolveRoofJunctions([roofJunctionInput(roof, 'floor', 3)])[0]
  const assembly = constructRoofAssembly({ resolved })
  closed(assembly)
  const geometries = createRoofAssemblyGeometries({ resolved })
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const mesh = new Mesh(geometries.eaves!, material)
  mesh.position.y = resolved.elevation; mesh.updateMatrixWorld()
  const slope = Math.tan(33 * Math.PI / 180)
  const endHeight = 3 + 2 * slope - 4.25 * slope
  for (const x of [-1.9, 0, 1.9]) {
    const hit = new Raycaster(new Vector3(x, endHeight - 0.1, 4), new Vector3(0, 0, -1)).intersectObject(mesh)[0]
    assert.ok(hit && Math.abs(hit.point.z - 3.2) < 1e-5, 'fascia follows the lowered chamfer along its end')
  }
  for (const x of [-2.1, 2.1]) {
    const hit = new Raycaster(new Vector3(x, 0, 3.1), new Vector3(0, 1, 0)).intersectObject(mesh)[0]
    assert.ok(hit && hit.point.y < 2, 'the lowered chamfer retains a soffit across each side overhang')
  }
  Object.values(geometries).forEach(g => g.dispose()); material.dispose()
})

test('joined saved assemblies retain a closed shared boundary after room cuts', () => {
  const { floors } = JSON.parse(readFileSync(new URL('./fixtures/roofFinishingRegression.json', import.meta.url), 'utf8')) as { floors: FloorLevel[] }
  const roofs = resolveBuildingRoofs(floors), roomCuts = buildBuildingRoomVolumes(floors, roofs).cuts
  for (const floor of floors) {
    const inputs = roofs.filter(r => r.floorId === floor.id).map(r => ({ resolved: r.resolved, abuttingWalls: r.abuttingWalls, roomCuts }))
    if (!inputs.length) continue
    const assembly = constructJoinedRoofAssembly(inputs)
    closed(assembly)
    const reversed = constructJoinedRoofAssembly([...inputs].reverse())
    closed(reversed)
    assert.deepEqual(reversed.faces, assembly.faces, 'material ownership and geometry are independent of input order')
  }
})

test('near-level chamfer and side eaves share a flat soffit through both corners', () => {
  for (const end of [-1, 1]) {
    const roof: RoofStructure = { id: 'roof', type: 'up-and-over', width: 4.4, depth: 6.4,
      supportWidth: 4, supportDepth: 6, supportPosition: { x: 0, y: 0 },
      pitchDegrees: 45, position: { x: 0, y: 0 }, rotation: 0,
      overhangSide: 0.2, overhangEnd: 0.2, thickness: 0.04,
      [end < 0 ? 'ridgeStartChamfer' : 'ridgeEndChamfer']: { angleDegrees: 30, distance: 2.16 / Math.tan(Math.PI / 6) } }
    const resolved = resolveRoofJunctions([roofJunctionInput(roof, 'floor', 0)])[0]
    closed(constructRoofAssembly({ resolved }))
    const geometries = createRoofAssemblyGeometries({ resolved })
    const material = new MeshBasicMaterial({ side: DoubleSide })
    const mesh = new Mesh(geometries.eaves!, material)
    mesh.updateMatrixWorld()
    for (const side of [-1, 1]) for (const distance of [1.95, 2.01, 2.05, 2.15, 2.19]) {
      const x = side * distance
      const bottom = -0.2 - 0.04 - 0.16
      const hits = (y: number) => new Raycaster(new Vector3(x, y, end * 3.3),
        new Vector3(0, 0, -end), 0, 0.10001).intersectObject(mesh)
      assert.ok(hits(bottom + 0.005).length, `fascia reaches its bottom at ${x}`)
      assert.equal(hits(bottom - 0.005).length, 0, `no hanging fascia step at ${x}`)
      for (const z of [3.01, 3.1, 3.19]) {
        const hit = new Raycaster(new Vector3(x, -1, end * z), new Vector3(0, 1, 0)).intersectObject(mesh)[0]
        assert.ok(hit && Math.abs(hit.point.y - bottom) < 1e-6, 'the complete soffit is level, including its rear edge')
      }
    }
    Object.values(geometries).forEach(g => g.dispose()); material.dispose()
  }
})

test('a crossing gable cuts a hip roof without turning, stretching or restarting its tile courses', () => {
  const hip: RoofStructure = { id: 'hip', type: 'hip', width: 9.2, depth: 10.9, pitchDegrees: 25,
    position: { x: 7.8, y: 8.1 }, rotation: -Math.PI / 2 }
  const gable: RoofStructure = { ...hip, id: 'gable', type: 'up-and-over', width: 6.5, depth: 6.4,
    rotation: 0, position: { x: 9.1, y: 4.7 }, ridgeStartChamfer: { angleDegrees: 24, distance: 3.35 } }
  const resolved = resolveRoofJunctions([hip, gable].map(roof => roofJunctionInput(roof, 'floor', 5)))
  const parts = createJoinedRoofAssemblyGeometries(resolved.map(r => ({ resolved: r })))
  const top = parts.get('hip')!.top
  const positions = top.getAttribute('position'), normals = top.getAttribute('normal'), uvs = top.getAttribute('uv')
  const phaseBySlope = new Map<string, number>()
  assert.ok(positions.count > 0)
  for (let i = 0; i < positions.count; i++) {
    const n = new Vector3().fromBufferAttribute(normals, i)
    const sinPitch = Math.hypot(n.x, n.z)
    // A metre of downhill travel drops sin(pitch) metres. The same elevation
    // must therefore have the same V everywhere along that slope.
    const phase = uvs.getY(i) + positions.getY(i) / sinPitch
    const slope = [n.x, n.z].map(v => Math.round(v * 10000)).join(',')
    const first = phaseBySlope.get(slope) ?? phase
    assert.ok(Math.abs(phase - first) < 1e-5, 'tile rows stay level and share their origin')
    phaseBySlope.set(slope, first)
    const j = i % 3 === 2 ? i - 2 : i + 1
    const edgeLength = new Vector3().fromBufferAttribute(positions, i).distanceTo(new Vector3().fromBufferAttribute(positions, j))
    assert.ok(Math.abs(edgeLength - Math.hypot(uvs.getX(j) - uvs.getX(i), uvs.getY(j) - uvs.getY(i))) < 1e-5,
      'clipped tiles retain their size on the slope')
    const alongCourse = (positions.getX(i) * n.z - positions.getZ(i) * n.x) / sinPitch
    assert.ok(Math.abs(uvs.getX(i) - alongCourse) < 1e-5, 'tile joints line up across clipped pieces')
  }
  assert.equal(phaseBySlope.size, 4)
  for (const roof of parts.values()) Object.values(roof).forEach(part => part?.dispose())
})

test('coplanar adjacent roofs share tile coordinates across their ownership boundary', () => {
  const make = (id: string, z: number) => roofJunctionInput({ id, type: 'lean-to', width: 4, depth: 4,
    pitchDegrees: 30, position: { x: 0, y: z }, rotation: 0 }, 'floor', 3)
  const resolved = resolveRoofJunctions([make('a', 0), make('b', 4)])
  const geometries = createJoinedRoofAssemblyGeometries(resolved.map(r => ({ resolved: r })))
  const edgeUvs = resolved.map(r => {
    const geometry = geometries.get(r.roof.id)!.top, p = geometry.getAttribute('position'), uv = geometry.getAttribute('uv')
    const entries = new Map<string, number[]>()
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i) + r.roof.position.y - 2) < 1e-6)
      entries.set(p.getX(i).toFixed(6), [uv.getX(i), uv.getY(i)])
    return entries
  })
  assert.ok(edgeUvs[0].size >= 2)
  for (const [key, uv] of edgeUvs[0]) assert.deepEqual(uv, edgeUvs[1].get(key))
  geometries.forEach(parts => Object.values(parts).forEach(g => g.dispose()))
})

test('a chamfer reaching the wall top has continuous end fascia, including the joined corner', () => {
  const { floors } = JSON.parse(readFileSync(new URL('./fixtures/roofAssemblyRegression.json', import.meta.url), 'utf8')) as { floors: FloorLevel[] }
  const roofs = resolveBuildingRoofs(floors), roomCuts = buildBuildingRoomVolumes(floors, roofs).cuts
  const inputs = roofs.filter(r => r.floorId === floors[1].id).map(r => ({ resolved: r.resolved, abuttingWalls: r.abuttingWalls, roomCuts }))
  const assembly = constructJoinedRoofAssembly(inputs)
  closed(assembly)
  assert.deepEqual(constructJoinedRoofAssembly([...inputs].reverse()).faces, assembly.faces)
  const sharedSlope = assembly.faces.filter(face => face.tag.endsWith('/top') &&
    Math.abs(face.plane[0] - 0.4694715627864) < 1e-7 && Math.abs(face.plane[3] - 4.7978) < 0.001)
  assert.equal(new Set(sharedSlope.map(face => face.tag)).size, 2, 'both roofs retain their selectable tile faces')
  for (const face of sharedSlope) for (let axis = 0; axis < 4; axis++)
    assert.ok(Math.abs(face.plane[axis] - sharedSlope[0].plane[axis]) < 1e-10, 'joined skins lie on one exact plane')
  const geometries = createJoinedRoofAssemblyGeometries(inputs)
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const meshes = inputs.map(({ resolved: r }) => {
    const mesh = new Mesh(geometries.get(r.roof.id)!.eaves!, material)
    mesh.position.set(r.roof.position.x, r.elevation + (r.roof.heightOffset ?? 0), r.roof.position.y)
    mesh.rotation.y = r.roof.rotation; mesh.updateMatrixWorld()
    return mesh
  })
  const chamfer = roofs.find(r => r.roof.asymmetricSides)!.resolved
  const endX = roofToWorld(chamfer.roof, chamfer.elevation, [0, 0, chamfer.extents.maxY])[0]
  for (const z of [10.5, 11.5, 12.5, 13.5, 14.5, 15.74, 15.75, 15.8, 15.85, 15.94, 16]) {
    const hit = new Raycaster(new Vector3(-2, 4.88, z), new Vector3(1, 0, 0), 0, 1.5).intersectObjects(meshes)[0]
    assert.ok(hit, `end fascia remains at ${z}`)
    assert.ok(Math.abs(hit.point.x - endX) < 1e-5)
  }
  for (const z of [16.35, 16.45, 16.55, 16.65]) {
    const hits = new Raycaster(new Vector3(-2, 4.6, z), new Vector3(1, 0, 0), 0, 1.4).intersectObjects(meshes)
    assert.equal(hits.length, 0, 'the hidden lower slope leaves no isolated fascia below the joined roof')
  }
  assert.ok(!assembly.faces.some(face => face.tag.endsWith('/top') && face.points.some(p =>
    p[0] < -0.6271027 && p[1] < 4.79 && p[2] > 16.32 && p[2] < 16.71)),
  'shared support at the upper slope cannot retain a lower tile fragment')
  const shells = inputs.map(({ resolved: r }) => {
    const mesh = new Mesh(geometries.get(r.roof.id)!.shell, material)
    mesh.position.set(r.roof.position.x, r.elevation + (r.roof.heightOffset ?? 0), r.roof.position.y)
    mesh.rotation.y = r.roof.rotation; mesh.updateMatrixWorld()
    return mesh
  })
  for (const z of [16.1, 16.2, 16.25]) {
    const hits = new Raycaster(new Vector3(-2, 4.82, z), new Vector3(1, 0, 0), 0, 1.3).intersectObjects(shells)
    assert.equal(hits.length, 0, 'tile shell cannot replace the fascia finish at the joined edge')
  }
  geometries.forEach(parts => Object.values(parts).forEach(g => g.dispose()))
  material.dispose()
})

for (const matchOverhang of [false, true]) {
test(`the saved mounted roof keeps a closed fascia with ${matchOverhang ? 'explicitly matched' : 'continuous side-pitch'} overhangs`, () => {
  const { floors } = JSON.parse(readFileSync(new URL('./fixtures/roofAssemblyRegression.json', import.meta.url), 'utf8')) as { floors: FloorLevel[] }
  if (matchOverhang) {
    const source = floors.flatMap(f => f.roofs ?? []).find(r => r.asymmetricSides)!
    const target = floors.flatMap(f => f.roofs ?? []).find(r => r.id === source.ridgeHeightTargetRoofId)!
    source.overhangPitchDegrees = target.overhangPitchDegrees ?? target.pitchDegrees
  }
  const before = JSON.stringify(floors)
  const roofs = resolveBuildingRoofs(floors)
  const mounted = roofs.find(r => r.roof.asymmetricSides)!.resolved
  const target = roofs.find(r => r.roof.id === mounted.roof.ridgeHeightTargetRoofId)!.resolved
  const edgeHeight = mounted.elevation + getPitchedRoofHeightAtX(mounted.roof, mounted.support, mounted.extents.minX)
  const targetHeight = target.elevation + getPitchedRoofHeightAtX(target.roof, target.support, target.extents.minX)
  assert.ok(Math.abs(edgeHeight - targetHeight) < 1e-9, 'nearby outer tile edges meet at one height regardless of pitch')
  const roomCuts = buildBuildingRoomVolumes(floors, roofs).cuts
  const inputs = roofs.filter(r => r.floorId === floors[1].id).map(r => ({ resolved: r.resolved, abuttingWalls: r.abuttingWalls, roomCuts }))
  const assembly = constructJoinedRoofAssembly(inputs)
  closed(assembly)
  const fasciaBottom = edgeHeight - 0.04 - 0.16
  const edgeZ = mounted.roof.position.y + mounted.extents.minX
  const fascia = assembly.faces.filter(face => face.tag.endsWith('/eaves') &&
    face.points.every(p => Math.abs(p[2] - edgeZ) < 1e-7))
  assert.ok(fascia.length > 0)
  assert.ok(fascia.every(face => face.points.every(p => p[1] >= fasciaBottom - 1e-7)), 'no fascia hangs below the shared bottom')
  assert.equal(JSON.stringify(floors), before, 'saved roof settings remain unchanged')
})
}

for (const fixture of ['red_house_material_regions', 'springfield_13']) {
  test(`${fixture} remains closed when constructed with its room and slab cuts`, () => {
    const { floors } = JSON.parse(readFileSync(new URL(`./fixtures/roof-junctions/${fixture}.json`, import.meta.url), 'utf8')) as { floors: FloorLevel[] }
    const roofs = resolveBuildingRoofs(floors), roomCuts = buildBuildingRoomVolumes(floors, roofs).cuts
    for (const floor of floors) {
      const inputs = roofs.filter(r => r.floorId === floor.id).map(r => ({ resolved: r.resolved, abuttingWalls: r.abuttingWalls, roomCuts }))
      if (inputs.length) closed(constructJoinedRoofAssembly(inputs))
    }
  })
}
