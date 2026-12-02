import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Mesh, Raycaster, Vector3, type Object3D } from 'three'
import { createWindowDesign, getBayElevationPanes, getBayFaceDesign, getBayWindowLayout, getSlidingSashLayout, getWindowLayout, getWindowMitredX,
  defaultStoneLedge, getWindowMaterialAssignments, getWindowPaneGridLayout, scaleWindowDesign, windowStoneFootprints,
  updateWindowSection, validateWindowDesign, windowDefinition, windowPreset, withTopOpenings,
  type WindowDesign } from '../src/windowDesign.ts'
import { createWindowGeometry, disposeWindowGeometry, setSlidingSashOpening } from '../src/windowGeometry.ts'
import { syncWallOpenings } from '../src/modelPlacement.ts'
import { fitBayWindowToWalls, getBaySillRange, linkSavedBayWindows, refitBayVariety, repairSavedBayFaceWidths } from '../src/bayWindowPlacement.ts'
import { buildWallBodyPerimeterMeshFaces } from '../src/wallEngine/wallMesh.ts'
import { getWallBodyFaceRange } from '../src/wallEngine/wallBodyPerimeter.ts'
import { WINDOW_WALL_FACE_INSET_METERS } from '../src/wallMountedReveal.ts'
import type { ModelDefinition } from '../src/models/modelLibrary.ts'
import type { FloorLevel, Wall } from '../src/types.ts'

const near = (a: number, b: number) => assert.ok(Math.abs(a-b)<1e-6, `${a} != ${b}`)

test('stone ledges keep their own finish and physical dimensions beneath every window style', () => {
  const stoneLedge = { ...defaultStoneLedge, thickness: .08, projection: .09, left: .15, right: .07 }
  const base = createWindowDesign()
  for (const style of ['casement', 'flush-casement', 'sash', 'bay'] as const) {
    for (const bayInstallation of style === 'bay' ? ['in-walls', 'projecting'] as const : [undefined]) {
      const design = scaleWindowDesign({ ...base, style, bayInstallation, stoneLedge }, 1.5, .9, 1.2)
      const saved = windowDefinition('test', 'Stone window', design)
      assert.deepEqual(JSON.parse(JSON.stringify(saved.windowDesign)).stoneLedge, stoneLedge)
      assert.equal(saved.width, design.width)
      assert.equal(getWindowMaterialAssignments(design).find(a => a.region.label === 'Stone ledge')?.id, stoneLedge.materialId)
      const group = createWindowGeometry(design)
      try {
        assert.equal(group.getObjectByName('weather-sill'), undefined)
        assert.ok(group.getObjectByName('internal-sill'))
        const meshes = group.children.filter(m => m.name === 'stone-ledge')
        assert.equal(meshes.length, bayInstallation === 'in-walls' ? 3 : 1)
        const bounds = new Box3().setFromObject(meshes[0])
        near(bounds.max.y, 0); near(bounds.min.y, -.08)
        if (style !== 'bay') {
          near(bounds.min.x, -design.width / 2 - .15); near(bounds.max.x, design.width / 2 + .07)
          near(bounds.max.z - design.depth - WINDOW_WALL_FACE_INSET_METERS, .09)
        }
      } finally { disposeWindowGeometry(group) }
      if (bayInstallation === 'in-walls') {
        const [left, centre, right] = windowStoneFootprints(design)
        for (const [a, b] of [[left[2], centre[1]], [left[3], centre[0]], [centre[2], right[1]], [centre[3], right[0]]]) {
          near(a.x, b.x); near(a.z, b.z)
        }
        assert.deepEqual(getBayFaceDesign(design, 'centre', 1).stoneLedge, { ...stoneLedge, left: 0, right: 0 })
        assert.deepEqual(getBayFaceDesign({ ...design, joinBayCorners: false }, 'centre', 1).stoneLedge, stoneLedge)
      }
    }
  }
  assert.deepEqual(windowStoneFootprints(base), [])
  assert.ok(validateWindowDesign({ ...base, stoneLedge: { ...stoneLedge, left: -1 } }))
  assert.ok(validateWindowDesign({ ...base, stoneLedge: { ...stoneLedge, thickness: 0 } }))
})

test('top openings add one valid row, including after rapid repeated clicks', () => {
  const base = { ...createWindowDesign(), width: 1.8, divider: .02 }
  const design = { ...base, layout: windowPreset(base, 3) }
  const first = withTopOpenings(design)!
  const { panes } = getWindowLayout(first)
  assert.equal(panes.length, 6)
  assert.equal(panes.filter(p => p.section.kind === 'pane' && p.section.opening === 'top' && Math.abs(p.height - .3) < 1e-6).length, 3)
  assert.equal(withTopOpenings(first), null)
  assert.equal(withTopOpenings({ ...design, height: .5 }), null)
})

test('both sills are visible by default on every builder window style and can be removed', () => {
  for (const style of ['casement', 'flush-casement', 'sash', 'bay'] as const) {
    for (const bayInstallation of style === 'bay' ? ['in-walls', 'projecting'] as const : [undefined]) {
      const design = { ...createWindowDesign(), style, bayInstallation }
      const defaults = createWindowGeometry(design, .3)
      const disabled: WindowDesign = JSON.parse(JSON.stringify({ ...design, internalSill: null, cill: null }))
      const bare = createWindowGeometry(disabled)
      try {
        assert.equal(validateWindowDesign(disabled), null)
        const outer = defaults.getObjectByName('weather-sill') as Mesh
        outer.geometry.computeBoundingBox()
        near(outer.position.z + outer.geometry.boundingBox!.max.z - design.depth - WINDOW_WALL_FACE_INSET_METERS, .03)
        const inner = defaults.getObjectByName('internal-sill') as Mesh
        inner.geometry.computeBoundingBox()
        near(-inner.geometry.boundingBox!.min.z - (.3 - WINDOW_WALL_FACE_INSET_METERS - design.depth), .04)
        assert.equal(bare.getObjectByName('weather-sill'), undefined)
        assert.equal(bare.getObjectByName('internal-sill'), undefined)
      } finally { disposeWindowGeometry(defaults); disposeWindowGeometry(bare) }
    }
  }
})

test('interior paint and rounded sill are independent on straight, sash and bay windows', () => {
  for (const variant of [{ style: 'casement' }, { style: 'flush-casement' }, { style: 'sash' },
    { style: 'bay', bayInstallation: 'in-walls' }, { style: 'bay', bayInstallation: 'projecting' }] as const) {
    for (const frameDetail of ['simple', 'detailed'] as const) {
      const design: WindowDesign = { ...createWindowDesign(), ...variant, frameDetail, color: '#111111',
        insideFinish: { color: '#eeeeee' }, internalSill: { color: '#aa7744', projection: .045 } }
      const thickness = .36
      const group = createWindowGeometry(design, thickness)
      try {
        const sills: Mesh[] = []
        group.traverse(mesh => { if (mesh instanceof Mesh && mesh.name === 'internal-sill') sills.push(mesh) })
        assert.equal(sills.length, design.bayInstallation === 'in-walls' ? 3 : 1)
        for (const sill of sills) {
          assert.equal(sill.material.color.getHexString(), 'aa7744')
          const pos = sill.geometry.getAttribute('position')
          const depth = thickness - design.depth - WINDOW_WALL_FACE_INSET_METERS + .045
          const radius = .011
          const nose = Array.from({ length: pos.count }, (_, i) => new Vector3().fromBufferAttribute(pos, i))
            .filter(p => p.z <= -depth + radius + 1e-6)
          near(Math.min(...nose.map(p => p.z)), -depth)
          for (const end of [-1, 1]) {
            const arc = nose.filter(p => end * p.x > 0)
            near(Math.min(...arc.map(p => p.y)), -radius)
            near(Math.max(...arc.map(p => p.y)), radius)
            assert.ok(new Set(arc.map(p => p.y.toFixed(5))).size >= 16)
            for (const p of arc) near(Math.hypot(p.y, p.z + depth - radius), radius)
          }
        }
        const head = group.getObjectByName('frame-top') as Mesh
        const inner = head.parent!.getObjectByName('frame-top-inside') as Mesh
        assert.equal(inner.material.color.getHexString(), 'eeeeee')
        assert.equal(head.material.color.getHexString(), '111111')
        head.geometry.computeBoundingBox()
        inner.geometry.computeBoundingBox()
        near(head.geometry.boundingBox!.min.z + head.position.z, inner.geometry.boundingBox!.max.z + inner.position.z)
        near(inner.geometry.boundingBox!.min.z + inner.position.z, 0)
        near(head.geometry.boundingBox!.max.z + head.position.z, design.depth)
      } finally { disposeWindowGeometry(group) }
    }
  }
})

test('optional cills project the specified distance on every window style and preserve the opening size', () => {
  for (const variant of [{}, { style: 'casement' }, { style: 'flush-casement' }, { style: 'sash' },
    { style: 'bay', bayInstallation: 'in-walls' }, { style: 'bay', bayInstallation: 'projecting' }] as const) {
    let simpleVertices = 0
    for (const detail of [null, 'simple', 'detailed'] as const) {
      const design: WindowDesign = { ...createWindowDesign(), ...variant, cill: detail && { detail, projection: .075 } }
      const definition = windowDefinition('test', 'Window', design)
      const group = createWindowGeometry(definition.windowDesign!)
      try {
        const meshes: Mesh[] = []
        group.traverse(object => { if (object instanceof Mesh && object.name === 'weather-sill') meshes.push(object) })
        assert.equal(meshes.length, detail ? design.style === 'bay' ? 3 : 1 : 0)
        for (const mesh of meshes) {
          mesh.geometry.computeBoundingBox()
          near(mesh.geometry.boundingBox!.max.z + mesh.position.z, design.depth + .075)
          const count = mesh.geometry.getAttribute('position').count
          if (detail === 'simple') simpleVertices = count
          else assert.ok(count > simpleVertices)
        }
        near(definition.width, design.width)
        near(definition.depth, design.depth)
      } finally { disposeWindowGeometry(group) }
    }
  }
})

test('sash windows have stacked glazing on separate tracks and the lower sash can slide', () => {
  const design: WindowDesign = { ...createWindowDesign(), style: 'sash' }
  assert.equal(validateWindowDesign(design), null)
  assert.match(validateWindowDesign({ ...design, height: .3 })!, /sash needs/)
  const layout = getSlidingSashLayout(design)
  near(layout.upper.y + layout.upper.height - layout.lower.y, layout.rail)
  const group = createWindowGeometry(design)
  try {
    const upper = group.getObjectByName('glass-sash-upper')!
    const lower = group.getObjectByName('glass-sash-lower')!
    assert.ok(upper.position.z > lower.position.z)
    assert.ok(upper.position.y > lower.position.y)
    setSlidingSashOpening(group, .75)
    const upperY = upper.getWorldPosition(new Vector3()).y
    near(lower.getWorldPosition(new Vector3()).y, lower.position.y + layout.travel * .75)
    near(upperY, upper.position.y)
    const restored = windowDefinition('sash', 'Sash window', JSON.parse(JSON.stringify(design))).windowDesign
    assert.deepEqual(restored, design)
  } finally { disposeWindowGeometry(group) }
})

test('sill projection is measured from the plaster when a deep frame protrudes through a thin wall', () => {
  const design = { ...createWindowDesign(), depth: .12, internalSill: { color: '#dddddd', projection: .05 } }
  const wallThickness = .1
  const group = createWindowGeometry(design, wallThickness)
  try {
    const nose = new Box3().setFromObject(group.getObjectByName('internal-sill')!).min.z
    near(design.depth + WINDOW_WALL_FACE_INSET_METERS - wallThickness - nose, .05)
  } finally { disposeWindowGeometry(group) }
})

test('flush casements meet the frame face and casements have a proud sash', () => {
  const design: WindowDesign = { ...createWindowDesign(), layout: { kind: 'pane', opening: 'left' } }
  const flush = createWindowGeometry({ ...design, style: 'flush-casement' })
  const casement = createWindowGeometry({ ...design, style: 'casement' })
  try {
    const flushSash = new Box3().setFromObject(flush.getObjectByName('sash-top-r')!)
    const casementSash = new Box3().setFromObject(casement.getObjectByName('sash-lip-top-r')!)
    near(flushSash.max.z, design.depth)
    near(casementSash.max.z, design.depth + .008)
    assert.ok(flushSash.min.x > casementSash.min.x)
  } finally { disposeWindowGeometry(flush); disposeWindowGeometry(casement) }
})

test('closed casements overlap the rail and project only 8 mm from the finished separator', () => {
  for (const frameDetail of ['simple', 'detailed'] as const) {
    const design: WindowDesign = { ...topLights(), style: 'casement', divider: .02, frameDetail, cill: null }
    const group = createWindowGeometry(design)
    try {
      group.updateMatrixWorld(true)
      for (const bar of getWindowLayout(design).dividers) {
        const rail = new Box3().setFromObject(group.getObjectByName('divider-' + bar.path)!)
        near(rail.max.z, design.depth)
        near(rail.min.z, 0)
        if (bar.section.kind !== 'split' || bar.section.axis !== 'y') continue
        near(rail.max.y - rail.min.y, design.frame)
        const lip = new Box3().setFromObject(group.getObjectByName('sash-lip-bottom-' + bar.path + '.0')!)
        near(lip.max.z - rail.max.z, .008)
        near(rail.max.y - lip.min.y, .006)
      }
      near(windowDefinition('test', 'Casement', design).localBounds!.maxZ, design.depth + .008)
    } finally { disposeWindowGeometry(group) }
  }
})

test('all generated window panes have two 4 mm sheets and a 22 mm cavity after resizing', () => {
  for (const variant of [{ style: 'casement' }, { style: 'flush-casement' }, { style: 'sash' },
    { style: 'bay', bayInstallation: 'in-walls' }, { style: 'bay', bayInstallation: 'projecting' }] as const) {
    const design = scaleWindowDesign({ ...topLights(), ...variant }, 1.3, .9, 1.4)
    const group = createWindowGeometry(design)
    try {
      let count = 0
      group.traverse(mesh => {
        if (!(mesh instanceof Mesh) || !mesh.name.startsWith('glass-')) return
        const pos = mesh.geometry.getAttribute('position')
        const surfaces = Array.from({ length: pos.count }, (_, i) => Math.round(pos.getZ(i) * 1000))
        assert.deepEqual([...new Set(surfaces)].sort((a,b) => a-b), [-15,-11,11,15])
        count++
      })
      assert.ok(count > 0)
    } finally { disposeWindowGeometry(group) }
  }
})

test('flush casement top lights close against full-depth supports with a backed joint and a room-side handle', () => {
  for (const frameDetail of ['simple', 'detailed'] as const) {
    const base: WindowDesign = { ...createWindowDesign(), width: 1.8, style: 'flush-casement', divider: .02,
      frameDetail, separatorDetail: 'detailed', insideFinish: { color: '#555555' } }
    const design = withTopOpenings({ ...base, layout: windowPreset(base, 3) })!
    const { panes, dividers } = getWindowLayout(design)
    const group = createWindowGeometry(design)
    try {
      group.updateMatrixWorld(true)
      for (const bar of dividers) {
        assert.ok(bar.sashSupport)
        const bounds = new Box3().setFromObject(group.getObjectByName('divider-' + bar.path)!)
          .union(new Box3().setFromObject(group.getObjectByName('divider-' + bar.path + '-inside')!))
        near(bounds.min.z, 0)
        near(bounds.max.z, design.depth)
        if (bar.section.kind === 'split' && bar.section.axis === 'y') near(bounds.max.y - bounds.min.y, design.frame)
      }
      const hit = (x: number, y: number, side: number) => new Raycaster(
        new Vector3(x, y, side), new Vector3(0, 0, -side)).intersectObjects(group.children, false)[0]
      for (const pane of panes.filter(p => p.section.kind === 'pane' && p.section.opening === 'top')) {
        const handle = group.getObjectByName('handle-top-' + pane.path)!
        const { x, y } = handle.position
        assert.equal(hit(x, y, -1)?.object, handle)
        assert.equal(hit(x, y, 1)?.object.name, 'sash-bottom-' + pane.path)
        const bottom = design.height - pane.y - pane.height
        for (const offset of [-.0005, .0035]) near(hit(x, bottom + offset, 1).point.z, design.depth)
        assert.equal(hit(x, bottom + .0015, 1)?.object.name, 'sash-rebate-' + pane.path)
      }
    } finally { disposeWindowGeometry(group) }
  }
})

test('flush supports respect individual widths, compact saved layouts and fixed glazing bars', () => {
  const design: WindowDesign = { ...createWindowDesign(), style: 'flush-casement', divider: .02, layout: {
    kind: 'split', axis: 'y', ratio: .5, fixedFirst: .3, children: [
      { kind: 'pane', opening: 'top' },
      { kind: 'split', axis: 'y', ratio: .5, children: [{ kind: 'pane', opening: 'fixed' }, { kind: 'pane', opening: 'fixed' }] },
    ],
  } }
  const [transom, glazingBar] = getWindowLayout(design).dividers
  near(transom.height, design.frame)
  assert.equal(glazingBar.sashSupport, false)
  near(glazingBar.height, .02)
  const custom = updateWindowSection(design.layout, 'r', s => ({ ...s, dividerWidth: .035 }))
  near(getWindowLayout({ ...design, layout: custom }).dividers[0].height, .035)
  const compact = { ...design, height: .67 }
  assert.equal(validateWindowDesign(compact), null)
  near(getWindowLayout(compact).dividers[0].height, .02)
})

test('a three-sided bay projects from a standard wall cutout and saves its projection', () => {
  const design: WindowDesign = { ...createWindowDesign(), width: 1.8, height: 1.4, style: 'bay', bayProjection: .55 }
  assert.equal(validateWindowDesign(design), null)
  assert.match(validateWindowDesign({ ...design, bayProjection: .09 })!, /Bay projection/)
  const { outline, wingWidth, frontWidth } = getBayWindowLayout(design)
  assert.equal(outline.length, 4)
  assert.ok(wingWidth > .55 && frontWidth < design.width)
  const scaled = scaleWindowDesign(design, 1.1, 1.1, 1.2)
  near(getBayWindowLayout(scaled).projection, .66)
  const definition = windowDefinition('bay', 'Bay window', design)
  near(definition.width, design.width)
  near(definition.depth, design.depth)
  near(definition.localBounds!.maxZ, design.depth + .55 + .05)
  assert.equal(definition.windowDesign?.bayProjection, .55)
  const group = createWindowGeometry(design)
  try {
    const bounds = new Box3().setFromObject(group, true)
    near(bounds.min.y, 0)
    near(bounds.max.y, design.height)
    near(bounds.max.z, design.depth + .55 + .05)
    assert.ok(group.getObjectByName('bay-face-0')!.rotation.y < 0)
    near(group.getObjectByName('bay-face-1')!.rotation.y, 0)
    assert.ok(group.getObjectByName('bay-face-2')!.rotation.y > 0)
  } finally { disposeWindowGeometry(group) }
})

const countMeshes = (object: Object3D, prefix: string) => object.children.filter(child =>
  child instanceof Mesh && child.name.startsWith(prefix)).length

test('fitted bay sash joints block sightlines from both sides while the panes stay clear', () => {
  for (const frameDetail of ['simple', 'detailed'] as const) {
    const bay: WindowDesign = { ...createWindowDesign(), style: 'bay', bayCentreSections: 3, frameDetail }
    for (const face of ['left', 'centre', 'right'] as const) {
      const design = getBayFaceDesign(bay, face, face === 'centre' ? 2 : .6)
      const group = createWindowGeometry(design)
      try {
        group.updateMatrixWorld(true)
        const opaque = group.children.filter(child => child.castShadow)
        function blocked(x: number, y: number, side: number) {
          const ray = new Raycaster(new Vector3(x - design.width / 2, design.height - y, side), new Vector3(0, 0, -side))
          return ray.intersectObjects(opaque, false).length > 0
        }
        for (const sash of getWindowLayout(design).sashes) {
          const centreX = sash.x + sash.width / 2, centreY = sash.y + sash.height / 2
          for (const side of [-1, 1]) {
            for (const offset of [.0001, .0015, .0029]) {
              assert.ok(blocked(sash.x - offset, centreY, side))
              assert.ok(blocked(sash.x + sash.width + offset, centreY, side))
              assert.ok(blocked(centreX, sash.y - offset, side))
              assert.ok(blocked(centreX, sash.y + sash.height + offset, side))
              assert.ok(blocked(sash.x - offset, sash.y - offset, side))
            }
            assert.equal(blocked(centreX, centreY, side), false)
          }
        }
      } finally { disposeWindowGeometry(group) }
    }
  }
})

test('sash grids have equal panes and the lower separators move with the glazing', () => {
  const design: WindowDesign = { ...createWindowDesign(), style: 'sash',
    paneGrids: { upper: { columns: 3, rows: 2 }, lower: { columns: 2, rows: 1 } }, separatorDetail: 'detailed' }
  assert.equal(validateWindowDesign(design), null)
  const sash = getSlidingSashLayout(design)
  const { panes } = getWindowPaneGridLayout(design, 'upper', sash.upper, sash.rail)
  assert.equal(panes.length, 6)
  near(panes[0].width * 3 + design.divider * 2, sash.upper.width - 2 * sash.rail)
  near(panes[0].height * 2 + design.divider, sash.upper.height - 2 * sash.rail)
  const group = createWindowGeometry(design)
  try {
    const upper = group.getObjectByName('sliding-sash-upper')!
    const lower = group.getObjectByName('sliding-sash-lower')!
    assert.equal(countMeshes(upper, 'glass-'), 6)
    assert.equal(countMeshes(upper, 'divider-'), 5)
    assert.equal(countMeshes(lower, 'glass-'), 2)
    const separator = lower.getObjectByName('divider-sash-lower-0') as Mesh
    assert.equal(separator.geometry.type, 'ExtrudeGeometry')
    near(new Box3().setFromObject(separator).getSize(new Vector3()).z, .02)
    near(separator.position.z, lower.getObjectByName('glass-sash-lower-0')!.position.z)
    const before = separator.getWorldPosition(new Vector3()).y
    setSlidingSashOpening(group, 1)
    near(separator.getWorldPosition(new Vector3()).y - before, sash.travel)
  } finally { disposeWindowGeometry(group) }
  assert.match(validateWindowDesign({ ...design, width: .38 })!, /100 mm/)
  assert.match(validateWindowDesign({ ...design, paneGrids: { lower: { rows: 1.5, columns: 2 } } })!, /rows and columns/)
})

test('bay pane grids and frame profiles round-trip while preserving the wall cutout', () => {
  const design: WindowDesign = { ...createWindowDesign(), width: 1.8, height: 1.4, style: 'bay', bayProjection: .55,
    paneGrids: { left: { columns: 1, rows: 2 }, centre: { columns: 3, rows: 2 }, right: { columns: 2, rows: 2 } },
    frameDetail: 'detailed', separatorDetail: 'simple' }
  const definition = windowDefinition('bay-grid', 'Bay with glazing bars', JSON.parse(JSON.stringify(design)))
  assert.deepEqual(definition.windowDesign, design)
  near(definition.width, design.width)
  near(definition.height, design.height)
  near(definition.localBounds!.maxZ, design.depth + .55 + .05)
  const elevation = getBayElevationPanes(design)
  assert.equal(elevation.length, 12)
  assert.ok(elevation.filter(pane => pane.face === 'left').every(pane => pane.x + pane.width < .45))
  assert.ok(elevation.filter(pane => pane.face === 'right').every(pane => pane.x > 1.35))
  assert.equal((decodeURIComponent(definition.previewUrl!).match(/#a8cfdf/g) ?? []).length, 12)
  const group = createWindowGeometry(definition.windowDesign!)
  const simple = createWindowGeometry({ ...design, frameDetail: 'simple' })
  try {
    for (const [index, count] of [2, 6, 4].entries()) {
      const face = group.getObjectByName(`bay-face-${index}`)!
      assert.equal(countMeshes(face, 'glass-'), count)
      assert.equal((face.getObjectByName('frame-top') as Mesh).geometry.type, 'ExtrudeGeometry')
      assert.equal((face.getObjectByName('divider-r-0') as Mesh).geometry.type, 'BoxGeometry')
    }
    for (const name of ['bay-face-0', 'bay-face-1', 'bay-face-2']) {
      const bounds = new Box3().setFromObject(group.getObjectByName(name)!)
      const before = new Box3().setFromObject(simple.getObjectByName(name)!)
      near(bounds.min.distanceTo(before.min), 0)
      near(bounds.max.distanceTo(before.max), 0)
    }
    near(new Box3().setFromObject(group, true).max.z, design.depth + .55 + .05)
  } finally { disposeWindowGeometry(group); disposeWindowGeometry(simple) }
  assert.match(validateWindowDesign({ ...design, bayProjection: .15 })!, /100 mm/)
})

test('each step of the detailed head and sill meets the jamb on all fitted bay faces', () => {
  const design: WindowDesign = { ...createWindowDesign(), style: 'bay', bayInstallation: 'in-walls', frameDetail: 'detailed' }
  const bay = createWindowGeometry(design)
  const endPoints = (mesh: Mesh, axis: 'x' | 'y', positive: boolean) => {
    const positions = mesh.geometry.getAttribute('position')
    return Array.from({ length: positions.count }, (_, i) => new Vector3().fromBufferAttribute(positions, i))
      .filter(point => (point[axis] > 0) === positive)
      .map(point => point.add(mesh.position))
  }
  try {
    for (const face of bay.children) {
      for (const top of face.children.filter(child => /^(frame|glazed-sash)-top/.test(child.name))) {
        for (const horizontal of ['top', 'bottom']) {
          for (const vertical of ['left', 'right']) {
            const rail = face.getObjectByName(top.name.replace('-top', '-' + horizontal)) as Mesh
            const jamb = face.getObjectByName(top.name.replace('-top', '-' + vertical)) as Mesh
            const a = endPoints(rail, 'x', vertical === 'right'), b = endPoints(jamb, 'y', horizontal === 'top')
            assert.ok(new Set(a.map(p => p.z.toFixed(5))).size >= 8, 'The full stepped profile reaches the cut')
            for (const [first, second] of [[a,b], [b,a]]) {
              assert.ok(first.every(p => second.some(q => p.distanceTo(q) < 1e-6)), `${rail.name} meets ${jamb.name}`)
            }
          }
        }
      }
    }
  } finally { disposeWindowGeometry(bay) }
})

test('fixed frames meet the wall squarely at every depth and keep their glazing moulding', () => {
  const design: WindowDesign = { ...createWindowDesign(), frameDetail: 'detailed', insideFinish: { color: '#eeeeee' } }
  for (const style of ['casement', 'bay'] as const) {
    const group = createWindowGeometry({ ...design, style, bayInstallation: 'in-walls' })
    try {
      group.traverse(part => {
        if (!(part instanceof Mesh) || !/^frame-(top|bottom|left|right)(-inside)?$/.test(part.name)) return
        const face = part.parent!.userData.windowDesign as WindowDesign
        const side = part.name.split('-')[1]
        const vertical = side === 'left' || side === 'right'
        const sign = side === 'right' || side === 'top' ? 1 : -1
        const positions = part.geometry.getAttribute('position')
        const edges = new Map<number, number[]>()
        for (let i = 0; i < positions.count; i++) {
          const z = Number((positions.getZ(i) + part.position.z).toFixed(7))
          const across = vertical ? positions.getX(i) + part.position.x : positions.getY(i) + part.position.y
          if (!edges.has(z)) edges.set(z, [])
          edges.get(z)!.push(sign * across)
        }
        for (const [z, offsets] of edges) {
          const outer = vertical ? getWindowMitredX(face, sign * face.width / 2, z) : side === 'top' ? face.height : 0
          near(Math.max(...offsets), sign * outer)
        }
        if (!vertical) assert.ok(new Set([...edges.values()].map(row => Math.min(...row).toFixed(5))).size >= 3)
      })
    } finally { disposeWindowGeometry(group) }
  }
})

test('simple and detailed bay separators sit at the glazing plane and are 20 mm deep on all faces', () => {
  const grid = { columns: 2, rows: 2 }
  const design: WindowDesign = { ...createWindowDesign(), style: 'bay', depth: .18,
    paneGrids: { left: grid, centre: grid, right: grid } }
  for (const separatorDetail of ['simple', 'detailed'] as const) {
    const group = createWindowGeometry({ ...design, separatorDetail })
    try {
      for (let index = 0; index < 3; index++) {
        const face = group.getObjectByName(`bay-face-${index}`)!
        const glassZ = face.getObjectByName('glass-r-0')!.position.z
        const frame = face.getObjectByName('frame-top') as Mesh
        frame.geometry.computeBoundingBox()
        near(frame.geometry.boundingBox!.getSize(new Vector3()).z, design.depth)
        for (const separator of face.children.filter((object): object is Mesh => object instanceof Mesh && object.name.startsWith('divider-'))) {
          separator.geometry.computeBoundingBox()
          near(separator.geometry.boundingBox!.getSize(new Vector3()).z, .02)
          near(separator.position.z, glassZ)
        }
      }
    } finally { disposeWindowGeometry(group) }
  }
})

test('fitted bays create three matching windows inside the actual splayed wall openings', () => {
  const grid = { columns: 2, rows: 2 }
  const design: WindowDesign = { ...createWindowDesign(), width: 2.6, style: 'bay', bayInstallation: 'in-walls',
    bayCentreSections: 3, divider: .02, frameDetail: 'detailed', joinBayCorners: false,
    paneGrids: { left: grid, centre: grid, right: grid } }
  const points = [{ x: 0, y: 1 }, { x: 2, y: 1 }, { x: 2.7, y: 0 }, { x: 5.2, y: 0 },
    { x: 6.25, y: 1 }, { x: 8, y: 1 }, { x: 8, y: 6 }, { x: 0, y: 6 }]
  const walls: Wall[] = points.map((start, i) => ({ id: `wall-${i}`, kind: 'external', start,
    end: points[(i + 1) % points.length], height: 2.5, thickness: .3 }))
  const wing = walls[1]
  walls[1] = { ...wing, start: wing.end, end: wing.start }
  assert.equal(validateWindowDesign(design), null)
  assert.equal(fitBayWindowToWalls(design, walls, 'wall-5'), null)
  assert.equal(fitBayWindowToWalls(design, walls.slice(2), 'wall-2'), null)
  const faces = fitBayWindowToWalls(design, walls, 'wall-2')!
  for (const distance of [undefined, .225, .4]) {
    const spaced = { ...design, bayEdgeDistance: distance }
    const gap = distance ?? .3
    const preview = getBayWindowLayout(spaced)
    const fitted = fitBayWindowToWalls(spaced, walls, 'wall-2')!
    assert.equal(fitted.length, 3)
    for (const [i, part] of fitted.entries()) {
      const wall = walls.find(w => w.id === part.wallAttachment.wallId)!
      const outside = getWallBodyFaceRange(walls, wall, part.wallAttachment.side)
      near(part.wallAttachment.offset - part.design.width / 2 - outside.start, gap)
      near(outside.end - part.wallAttachment.offset - part.design.width / 2, gap)
      const { start, end } = preview.faces[i]
      near(Math.hypot(start.x - preview.outline[i].x, start.z - preview.outline[i].z), gap)
      near(Math.hypot(end.x - preview.outline[i + 1].x, end.z - preview.outline[i + 1].z), gap)
    }
  }
  assert.equal(fitBayWindowToWalls({ ...design, bayEdgeDistance: .65 }, walls, 'wall-2'), null)
  assert.ok(validateWindowDesign({ ...design, bayEdgeDistance: -.1 }))
  assert.deepEqual(faces.map(face => [face.face, face.wallAttachment.wallId]), [
    ['right', 'wall-1'], ['centre', 'wall-2'], ['left', 'wall-3'],
  ])
  const definitions = new Map(faces.map(({ design, face }) => [face, windowDefinition(face, face, design)]))
  const floor: FloorLevel = { id: 'f', name: 'F', walls, elevation: 0, roomHeight: 2.5, slabThickness: .2, rooms: [], roofs: [],
    models: faces.map(({ face, position, rotation, wallAttachment, wallOpeningBottom }) => ({
      id: `${face}-window`, modelId: face, position, rotation, wallAttachment, wallOpeningBottom, scale: 1,
    })) }
  const installed = syncWallOpenings(floor, definitions)
  assert.equal(installed.walls.filter(wall => wall.openings?.length).length, 3)
  assert.equal(installed.walls.length, walls.length)
  for (const face of faces) {
    const opening = installed.walls.find(wall => wall.id === face.wallAttachment.wallId)!.openings![0]
    near(opening.width, face.design.width)
    near(opening.bottom, .9)
    const group = createWindowGeometry(face.design)
    try {
      assert.ok(group.getObjectByName('weather-sill'))
      assert.equal(countMeshes(group, 'glazed-sash-top-'), face.face === 'centre' ? 3 : 1)
      assert.equal(countMeshes(group, 'glass-'), face.face === 'centre' ? 12 : 4)
      const panes = getWindowLayout(face.design)
      assert.equal(panes.dividers.filter(divider => divider.section.kind === 'split' && divider.section.frameDivider).length,
        face.face === 'centre' ? 2 : 0)
    } finally { disposeWindowGeometry(group) }
  }
  assert.equal(fitBayWindowToWalls(design, installed.walls, 'wall-2'), null, 'does not overlap existing windows')
  const squareWalls = walls.map(wall => {
    const square = (p: Wall['start']) => p === points[1] ? { ...p, x: points[2].x }
      : p === points[4] ? { ...p, x: points[3].x }
      : p === points[2] || p === points[3] ? { ...p, y: -.1 } : p
    return { ...wall, start: square(wall.start), end: square(wall.end) }
  })
  const squareBay = fitBayWindowToWalls(design, squareWalls, 'wall-2')!
  assert.equal(squareBay.length, 3)
  assert.ok(squareBay.filter(face => face.face !== 'centre').every(face => Math.abs(Math.cos(face.rotation)) < 1e-6))
  const back = { ...walls[0], id: 'bay-back', start: squareWalls[0].end, end: squareWalls[4].start }
  assert.equal(fitBayWindowToWalls(design, [...squareWalls.slice(1, 4), back], 'wall-2'), null, 'does not treat a rectangular room as a bay')

  for (const bayWalls of [walls, squareWalls]) {
    const joinedDesign = { ...design, joinBayCorners: true, bayEdgeDistance: .325 }
    const fitted = fitBayWindowToWalls(joinedDesign, bayWalls, 'wall-2')!
    const preview = getBayWindowLayout(joinedDesign)
    for (const [i, { start, end }] of preview.faces.entries()) {
      near(Math.hypot(start.x - preview.outline[i].x, start.z - preview.outline[i].z), i === 0 ? .325 : 0)
      near(Math.hypot(end.x - preview.outline[i + 1].x, end.z - preview.outline[i + 1].z), i === 2 ? .325 : 0)
    }
    const models = fitted.map(({ face, position, rotation, wallAttachment, wallOpeningBottom, opening }) => ({
      id: `${face}-window`, modelId: face, position, rotation, wallAttachment, wallOpeningBottom, scale: 1,
      wallOpeningFit: { ...opening, junctions: opening.junctions! },
    }))
    const varieties = new Map(fitted.map(({ design, face }) => [face, windowDefinition(face, face, design)]))
    const joined = syncWallOpenings(JSON.parse(JSON.stringify({ ...floor, walls: bayWalls, models })), varieties)
    for (const part of fitted.filter(part => part.face !== 'centre')) {
      const wall = joined.walls.find(w => w.id === part.wallAttachment.wallId)!
      const outer = getWallBodyFaceRange(joined.walls, wall, part.wallAttachment.side)
      const opening = wall.openings![0]
      const atEnd = !!opening.junctions?.start
      near(atEnd ? outer.end - opening.center - opening.width / 2 : opening.center - opening.width / 2 - outer.start, .325)
      near(atEnd ? outer.end - part.wallAttachment.offset - part.design.width / 2
        : part.wallAttachment.offset - part.design.width / 2 - outer.start, .325)
    }
    const front = joined.walls[2].openings![0]
    near(front.width, 2.5)
    assert.deepEqual(front.junctions, { start: 'wall-1', end: 'wall-3' })
    const masonry = buildWallBodyPerimeterMeshFaces(joined.walls)
    const middle = front.bottom + front.height / 2
    assert.ok(masonry.every(face => face.wallId !== 'wall-2' || face.kind !== 'side' ||
      !face.vertices.some(vertex => vertex.position[1] < middle) || !face.vertices.some(vertex => vertex.position[1] > middle)),
    'the front wall is clear across the whole glazing band')
    const corner = (face: typeof fitted[number], end: 'start' | 'end', z: number) => {
      const wall = bayWalls.find(wall => wall.id === face.wallAttachment.wallId)!
      const positiveX = (face.wallAttachment.side === 1) === (end === 'end')
      const x = getWindowMitredX(face.design, face.design.width / 2 * (positiveX ? 1 : -1), z)
      const depth = wall.thickness / 2 - WINDOW_WALL_FACE_INSET_METERS - face.design.depth + z
      return new Vector3(face.position.x + Math.cos(face.rotation) * x - Math.sin(face.rotation) * depth, 0,
        face.position.y + Math.sin(face.rotation) * x + Math.cos(face.rotation) * depth)
    }
    for (const z of [0, design.depth]) {
      near(corner(fitted[0], 'start', z).distanceTo(corner(fitted[1], 'start', z)), 0)
      near(corner(fitted[1], 'end', z).distanceTo(corner(fitted[2], 'start', z)), 0)
    }

    const savedVariety = windowDefinition('joined-variety', 'Joined bay', joinedDesign)
    const savedDefinitions = new Map(varieties)
    savedDefinitions.set(savedVariety.id, savedVariety)
    const affectedFace = fitted[0]
    const oldDefinition = savedDefinitions.get(affectedFace.face)!
    savedDefinitions.set(oldDefinition.id, windowDefinition(oldDefinition.id, oldDefinition.name,
      { ...oldDefinition.windowDesign!, width: affectedFace.design.width + .275, color: '#38393a' }))
    const savedFloor: FloorLevel = { ...joined, models: joined.models.map(model => ({ ...model,
      bayWindow: { id: 'joined-instance', varietyId: savedVariety.id, face: model.modelId as typeof affectedFace.face } })) }
    const repaired = repairSavedBayFaceWidths([savedFloor], savedDefinitions)
    assert.deepEqual(repaired.map(definition => definition.id), [affectedFace.face])
    near(repaired[0].windowDesign!.width, affectedFace.design.width)
    assert.equal(repaired[0].windowDesign!.color, '#38393a')
    assert.deepEqual(repairSavedBayFaceWidths([{ ...savedFloor, models: savedFloor.models.map(model =>
      model.modelId === affectedFace.face ? { ...model, wallOpeningFit: { ...model.wallOpeningFit!, width: 1.15 } } : model) }], savedDefinitions), [])
  }
  const variety = windowDefinition('saved-bay', 'Saved bay', { ...design, joinBayCorners: undefined })
  const legacyDefinitions = new Map(definitions)
  legacyDefinitions.set(variety.id, variety)
  for (const [id, definition] of definitions) legacyDefinitions.set(id, { ...definition, name: `${variety.name} · ${id}` })
  const linked = linkSavedBayWindows(installed, legacyDefinitions)
  assert.equal(new Set(linked.models.map(model => model.bayWindow?.id)).size, 1)
  assert.ok(linked.models.every(model => model.bayWindow?.varietyId === variety.id))
  const updated = windowDefinition(variety.id, variety.name, { ...variety.windowDesign!, baySillHeight: 1.1, color: '#293849' })
  const parts = refitBayVariety(linked, updated, () => { throw Error('Existing bays must keep their IDs') })
  assert.equal(parts.length, 3)
  assert.ok(parts.every(part => part.instance.wallOpeningBottom === 1.1 && part.definition.windowDesign?.color === '#293849'))
  assert.ok(parts.every(part => part.instance.wallOpeningFit?.junctions))
  const moved = syncWallOpenings({ ...linked, models: linked.models.map(model => ({ ...model,
    wallOpeningBottom: .65, bayWindow: { ...model.bayWindow!, customSillHeight: true } })) }, legacyDefinitions)
  const range = getBaySillRange(moved.models[0].bayWindow!.id, moved.models, moved.walls, legacyDefinitions)!
  near(range.min, .15)
  near(range.max, Math.min(...moved.walls.map(wall => wall.height)) - design.height - .1)
  const obstructed = moved.walls.map(wall => wall.id === moved.models[0].wallAttachment!.wallId
    ? { ...wall, openings: [...wall.openings!, { ...wall.openings![0], id: 'other', bottom: .1, height: .35 }] } : wall)
  near(getBaySillRange(moved.models[0].bayWindow!.id, moved.models, obstructed, legacyDefinitions)!.min, .45)
  assert.ok(refitBayVariety(moved, updated, () => 'unused').every(part => part.instance.wallOpeningBottom === .65))

  const preview = createWindowGeometry({ ...variety.windowDesign!, internalSill: { color: '#aa8866', projection: .04 } })
  try {
    assert.equal(preview.children.length, 3)
    assert.equal(preview.getObjectByName('bay-head'), undefined)
    assert.equal(preview.getObjectByName('bay-sill'), undefined)
    const seamPoints = (face: Object3D, name: string, end: -1 | 1) => {
      const geometry = face.userData.windowDesign as WindowDesign
      const mesh = face.getObjectByName(name) as Mesh
      const points = mesh.geometry.getAttribute('position')
      const seam: Vector3[] = []
      for (let index = 0; index < points.count; index++) {
        const point = new Vector3().fromBufferAttribute(points, index)
        const x = getWindowMitredX(geometry, end * geometry.width / 2, point.z + mesh.position.z)
        if (Math.abs(x - point.x - mesh.position.x) < 1e-6) seam.push(mesh.localToWorld(point))
      }
      return seam
    }
    for (const [index, face] of preview.children.slice(0, -1).entries()) {
      for (const [first, second] of [['frame-top', 'frame-top'], ['frame-bottom', 'frame-bottom'],
        ['frame-right', 'frame-left'], ['weather-sill', 'weather-sill'], ['internal-sill', 'internal-sill']]) {
        const a = seamPoints(face, first, 1), b = seamPoints(preview.children[index + 1], second, -1)
        assert.ok(a.length > 0 && b.length > 0)
        assert.ok(a.every(point => b.some(other => point.distanceTo(other) < 1e-6)), `${first} joins ${second}`)
      }
    }
  } finally { disposeWindowGeometry(preview) }
})

function topLights(): WindowDesign {
  const d = createWindowDesign()
  d.layout = windowPreset(d, 2)
  for (const path of ['r.0','r.1']) d.layout = updateWindowSection(d.layout,path,s => ({kind:'split',axis:'y',ratio:.25,
    fixedFirst:.3,children:[{kind:'pane',opening:'top'},s]}))
  return d
}

test('one to four presets fill the frame with equal panes and no overlaps', () => {
  for (const n of [1,2,3,4]) {
    const d = createWindowDesign(); d.layout = windowPreset(d,n)
    assert.equal(validateWindowDesign(d),null)
    const {panes,dividers}=getWindowLayout(d)
    assert.equal(panes.length,n); assert.equal(dividers.length,n-1)
    panes.forEach(p=>near(p.width,panes[0].width))
    near(panes.reduce((sum,p)=>sum+p.width,0)+dividers.length*d.divider+2*d.frame,d.width)
    near(panes.at(-1)!.x+panes.at(-1)!.width,d.width-d.frame)
  }
})
test('nested top openings retain their physical height as the variety grows', () => {
  const d=topLights(), grown={...d,width:1.8,height:2}
  const before=getWindowLayout(d).panes, after=getWindowLayout(grown).panes
  assert.equal(after.length,4)
  near(after[0].height,.3); near(after[2].height,.3)
  near(after[1].height-before[1].height,.8)
  assert.ok(after[0].width>before[0].width)
  assert.deepEqual(JSON.parse(JSON.stringify(d)),d)
  const changed=updateWindowSection(d.layout,'r.0.0',()=>({kind:'pane',opening:'left'}))
  assert.notDeepEqual(changed,d.layout)
  assert.equal(getWindowLayout(d).panes[0].section.kind==='pane'&&getWindowLayout(d).panes[0].section.opening,'top')
})
test('individual vertical and horizontal separator widths preserve defaults, pane bounds and fixed top lights', () => {
  const d=topLights()
  d.layout=updateWindowSection(d.layout,'r',s=>s.kind==='split'?{...s,dividerWidth:.08}:s)
  d.layout=updateWindowSection(d.layout,'r.0',s=>s.kind==='split'?{...s,dividerWidth:.035}:s)
  assert.equal(validateWindowDesign(d),null)
  for (const height of [1.2,1.8]) {
    const resized={...d,height,divider:.065}
    const {panes,dividers}=getWindowLayout(resized)
    near(dividers[0].width,.08)
    near(dividers[1].height,.035)
    near(dividers[2].height,.065)
    near(panes[0].height,.3);near(panes[2].height,.3)
    near(panes[1].y,panes[0].y+panes[0].height+.035)
    near(panes[3].y,panes[2].y+panes[2].height+.065)
    near(panes[2].x,panes[0].x+panes[0].width+.08)
    near(panes[1].y+panes[1].height,height-resized.frame)
    near(panes[3].y+panes[3].height,height-resized.frame)
    const group=createWindowGeometry(resized)
    near(new Box3().setFromObject(group.getObjectByName('divider-r')!).getSize(new Vector3()).x,.08)
    near(new Box3().setFromObject(group.getObjectByName('divider-r.0')!).getSize(new Vector3()).y,.035)
    near(new Box3().setFromObject(group.getObjectByName('divider-r.1')!).getSize(new Vector3()).y,.065)
    disposeWindowGeometry(group)
  }
  const restored=JSON.parse(JSON.stringify(d)) as WindowDesign
  assert.deepEqual(getWindowLayout(restored),getWindowLayout(d))
  restored.layout=updateWindowSection(restored.layout,'r',s=>s.kind==='split'?{...s,dividerWidth:undefined}:s)
  near(getWindowLayout({...restored,divider:.07}).dividers[0].width,.07)
  near(getWindowLayout(d).dividers[0].width,.08)
})
test('individual separator widths reject invalid measurements and panes made too small', () => {
  const d=createWindowDesign();d.width=.4;d.layout=windowPreset(d,2)
  for (const dividerWidth of [0,-.02,.01,.201,NaN,Infinity]) {
    const layout=updateWindowSection(d.layout,'r',s=>s.kind==='split'?{...s,dividerWidth}:s)
    assert.match(validateWindowDesign({...d,layout})!,/Individual divider widths/)
  }
  const layout=updateWindowSection(d.layout,'r',s=>s.kind==='split'?{...s,dividerWidth:.2}:s)
  assert.match(validateWindowDesign({...d,layout})!,/at least 100 mm/)
})
test('invalid small panes, bad dimensions and malformed layouts cannot be saved', () => {
  const d=topLights()
  assert.match(validateWindowDesign({...d,height:.5})!,/at least 100 mm/)
  assert.ok(validateWindowDesign({...d,width:NaN}))
  assert.ok(validateWindowDesign({...d,depth:0}))
  assert.ok(validateWindowDesign({...d,color:'invalid'}))
  assert.ok(validateWindowDesign({...d,layout:{kind:'split',children:[]}}))
})
test('generated glass, frames, sashes and handles have physical dimensions after resizing', () => {
  const d=topLights()
  for (const height of [1.2,2]) {
    const group=createWindowGeometry({...d,height})
    const bounds=new Box3().setFromObject(group), size=bounds.getSize(new Vector3())
    near(size.x,d.width); near(size.y,height); near(bounds.min.y,0)
    assert.equal(group.children.filter(o=>o.name.startsWith('glass-')).length,4)
    assert.equal(group.children.filter(o=>o.name.startsWith('handle-top')).length,2)
    const top=group.getObjectByName('frame-top') as Mesh
    near(new Box3().setFromObject(top).getSize(new Vector3()).y,d.frame)
    const divider=group.getObjectByName('divider-r')!
    near(new Box3().setFromObject(divider).getSize(new Vector3()).z,d.depth)
    near(divider.position.z,d.depth/2)
    assert.deepEqual(group.userData.windowDesign,{...d,height})
    disposeWindowGeometry(group)
  }
})
test('window frames, sashes and handles receive building shadows without glass blocking daylight', () => {
  const group = createWindowGeometry(topLights())
  try {
    let glass = 0, opaque = 0
    group.traverse(object => {
      if (!(object instanceof Mesh)) return
      assert.equal(object.receiveShadow, true, `${object.name} receives building shadows`)
      const isGlass = object.name.startsWith('glass-')
      assert.equal(object.castShadow, !isGlass, `${object.name} casts only opaque shadows`)
      if (isGlass) glass++
      else opaque++
    })
    assert.equal(glass, 4)
    assert.ok(opaque > 4, 'includes dividers, opening sashes and handles')
  } finally {
    disposeWindowGeometry(group)
  }
})

test('changing a shared variety updates all wall cuts while other varieties retain their size', () => {
  const definition: ModelDefinition={id:'custom-window-test',name:'Test',category:'My windows',shape:'box',wallMount:'window',
    width:1.2,height:1.2,depth:.08,color:'#ffffff',windowDesign:topLights()}
  const other={...definition,id:'other'}
  const models=new Map([[definition.id,definition],[other.id,other]])
  const floor:FloorLevel={id:'f',name:'Test',elevation:0,roomHeight:3,slabThickness:.2,rooms:[],
    walls:[{id:'wall',start:{x:0,y:0},end:{x:12,y:0},height:3,thickness:.2,kind:'external'}],
    models:[definition.id,definition.id,other.id].map((modelId,i)=>({id:`w${i}`,modelId,position:{x:2+i*4,y:0},rotation:0,scale:1,
      wallOpeningBottom:.8,wallAttachment:{wallId:'wall',offset:2+i*4,side:1}}))}
  const before=syncWallOpenings(floor,models)
  models.set(definition.id,{...definition,width:1.8,height:1.5,windowDesign:{...topLights(),width:1.8,height:1.5}})
  const after=syncWallOpenings(before,models)
  after.walls[0].openings!.forEach((o,i) => {near(o.width,i<2?1.8:1.2);near(o.height,i<2?1.5:1.2)})
  assert.deepEqual(after.models,floor.models,'variety update preserves placements and sill heights')
})
