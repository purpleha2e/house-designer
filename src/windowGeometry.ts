import { BoxGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, Path, Shape, type BufferGeometry } from 'three'
import { exteriorCillGeometry, internalSillGeometry, stoneLedgeGeometry, windowCillInset, windowSillHeight } from './windowSillGeometry.ts'
import { doubleGlazingGeometry, glazingThickness } from './windowGlazing.ts'
import { mapGrain } from './timberGrain.ts'
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { bayPaneGroups, getBayFaceDesign, getBayWindowLayout, getInternalSillDepth, getSlidingSashLayout, getWindowCill, getWindowInternalSill, getWindowLayout, getWindowMitredX, getWindowPaneGridLayout,
  casementLip, hasJoinedBayCorners, isFittedBayWindow, isLippedCasement,
  rebatedSash, sashPaneGroups, stoneLedgeRegion, windowStoneFootprints, type WindowDesign, type WindowDetail, type WindowPaneGroup, type WindowRect } from './windowDesign.ts'

const windowSeparatorDepth = .02

type FrameSide = 'left' | 'right' | 'top' | 'bottom'

function profiledRail(axis: 'x' | 'y', width: number, height: number, depth: number, half: 'inside' | 'outside' | undefined, fixedFrame: boolean, flushJoint: boolean, side?: FrameSide) {
  const vertical = axis === 'x'
  const halfWidth = (vertical ? width : height) / 2
  const outward = side === 'top' || side === 'right' ? 1 : -1
  const edge = [[.58, -.5], [.78, -.42], [.78, -.34], [1, -.26], [1, .26], [.78, .34], [.78, .42], [.58, .5]]
  const section = new Shape()
  const profile = half === 'inside' ? [...edge.slice(0, 4), [1, 0]]
    : half === 'outside' ? [[1, 0], ...edge.slice(4)] : edge
  const negative = profile.toReversed().map(([x, z]) => [-x, z])
  for (const [index, [x, z]] of [...profile, ...negative].entries()) {
    // The fixed frame beds flat against the reveal through its full depth.
    const outerEdge = x * outward > 0
    const square = (fixedFrame && outerEdge) || (flushJoint && z >= 0 && (fixedFrame || !side || outerEdge))
    const across = square ? Math.sign(x) : x
    if (index === 0) section.moveTo(across * halfWidth, z * depth)
    else section.lineTo(across * halfWidth, z * depth)
  }
  section.closePath()
  return extrudeRail(section, axis, width, height, side)
}

function extrudeRail(section: Shape, axis: 'x' | 'y', width: number, height: number, side?: FrameSide) {
  const vertical = axis === 'x'
  const length = vertical ? height : width
  const halfWidth = (vertical ? width : height) / 2
  const outward = side === 'top' || side === 'right' ? 1 : -1
  const geometry = new ExtrudeGeometry(section, { depth: length, bevelEnabled: false }).translate(0, 0, -length / 2)
  if (side) {
    const positions = geometry.getAttribute('position')
    for (let i = 0; i < positions.count; i++) {
      const across = positions.getX(i), along = positions.getZ(i)
      // Cut both members on the same diagonal through every step of the moulding.
      const inset = halfWidth - outward * across
      positions.setZ(i, along - Math.sign(along) * inset)
    }
    geometry.computeVertexNormals()
  }
  return vertical ? geometry.rotateX(Math.PI / 2) : geometry.rotateZ(Math.PI / 2).rotateY(Math.PI / 2)
}

/** Origin matches wall-mounted assets: centred X, bottom Y, back face Z=0. */
export function createWindowGeometry(design: WindowDesign, wallThickness?: number) {
  const group = buildWindowGeometry(design, wallThickness)
  if (design.stoneLedge) {
    const material = new MeshStandardMaterial({ name: stoneLedgeRegion.sourceMaterialNames[0], color: design.stoneLedge.color, roughness: .88,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })
    for (const corners of windowStoneFootprints(design)) {
      const mesh = new Mesh(stoneLedgeGeometry(corners, design.stoneLedge.thickness), material)
      mesh.name = 'stone-ledge'
      mesh.castShadow = mesh.receiveShadow = true
      group.add(mesh)
    }
  }
  if (getWindowInternalSill(design)) group.traverse(mesh => {
    if (mesh instanceof Mesh && mesh.name === 'internal-sill') mesh.geometry = toCreasedNormals(mesh.geometry, Math.PI / 6)
  })
  return group
}

function buildWindowGeometry(design: WindowDesign, wallThickness?: number, bayFace?: WindowPaneGroup, cillMitres = design.frameMitres) {
  const group = new Group()
  group.name = 'parametric-window'
  group.userData.windowDesign = design
  const frame = new MeshStandardMaterial({ color: design.color, roughness: 0.38 })
  frame.name = 'Window frame'
  const inside = design.insideFinish ? new MeshStandardMaterial({ name: 'Window interior frame', color: design.insideFinish.color, roughness: .38 }) : frame
  const internalSill = getWindowInternalSill(design)
  const sillMaterial = internalSill && !bayFace && !isFittedBayWindow(design)
    ? new MeshStandardMaterial({ name: 'Window internal sill', color: internalSill.color, roughness: .38 }) : undefined
  const glass = new MeshStandardMaterial({ color: '#b8dfec', transparent: true, opacity: 1 - Math.sqrt(1 - .32),
    roughness: 0.12, metalness: 0.1, depthWrite: false })
  glass.name = 'Window glass'
  const metal = new MeshStandardMaterial({ color: '#b7bec4', roughness: 0.25, metalness: 0.7 })
  metal.name = 'Window handles'
  function addMesh(name: string, x: number, y: number, w: number, h: number,
    z: number, geometry: BufferGeometry, material: MeshStandardMaterial, parent: Group) {
    if ((material === frame && design.frameMaterialId) || (material === inside && design.insideFinish?.materialId) ||
      (material === sillMaterial && internalSill?.materialId)) mapGrain(geometry, w >= h, parent.children.length)
    const mesh = new Mesh(geometry, material)
    mesh.name = name
    mesh.position.set(x + w / 2 - design.width / 2, design.height - y - h / 2, z)
    // Frames must test building shadows rather than receiving sun through walls.
    // Transparent panes must not turn the window opening into an opaque shadow.
    mesh.receiveShadow = true
    mesh.castShadow = material !== glass
    parent.add(mesh)
  }
  function box(name: string, x: number, y: number, w: number, h: number,
    depth: number, z: number, material = frame, parent = group) {
    addMesh(name, x, y, w, h, z, new BoxGeometry(Math.max(w, .001), Math.max(h, .001), depth), material, parent)
  }
  function rail(name: string, x: number, y: number, w: number, h: number, axis: 'x' | 'y',
    depth: number, z: number, detail: WindowDetail | undefined, parent = group, side?: FrameSide, flushJoint = false) {
    function addHalf(half?: 'inside' | 'outside') {
      const material = half === 'inside' ? inside : frame
      const part = half === 'inside' ? name + '-inside' : name
      if (detail === 'detailed') addMesh(part, x, y, w, h, z,
        profiledRail(axis, Math.max(w, .001), Math.max(h, .001), depth, half, name.startsWith('frame-'), flushJoint, side), material, parent)
      else box(part, x, y, w, h, half ? depth / 2 : depth, z + (half === 'inside' ? -depth / 4 : half === 'outside' ? depth / 4 : 0), material, parent)
    }
    if (design.insideFinish) { addHalf('inside'); addHalf('outside') }
    else addHalf()
  }
  function addFrame(prefix: string, rect: WindowRect, thickness: number, depth: number, z: number, suffix = '', parent = group) {
    const { x, y, width, height } = rect
    const detail = design.frameDetail
    const squareJoint = design.style === 'flush-casement' || (prefix === 'frame' && !bayFace && isLippedCasement(design) &&
      getWindowLayout(design).panes.some(p => p.section.kind === 'pane' && p.section.opening !== 'fixed'))
    const endInset = detail === 'detailed' ? 0 : thickness
    rail(`${prefix}-top${suffix}`, x, y, width, thickness, 'y', depth, z, detail, parent, 'top', squareJoint)
    rail(`${prefix}-bottom${suffix}`, x, y + height - thickness, width, thickness, 'y', depth, z, detail, parent, 'bottom', squareJoint)
    rail(`${prefix}-left${suffix}`, x, y + endInset, thickness, height - 2 * endInset, 'x', depth, z, detail, parent, 'left', squareJoint)
    rail(`${prefix}-right${suffix}`, x + width - thickness, y + endInset, thickness, height - 2 * endInset, 'x', depth, z, detail, parent, 'right', squareJoint)
  }
  function addPaneGrid(grid: WindowPaneGroup, rect: WindowRect, inset: number, separatorDepth: number,
    glassZ: number, name: string, parent = group) {
    const { panes, dividers } = getWindowPaneGridLayout(design, grid, rect, inset)
    for (const [index, bar] of dividers.entries()) {
      rail(`divider-${name}-${index}`, bar.x, bar.y, bar.width, bar.height, bar.axis, separatorDepth, glassZ, design.separatorDetail, parent)
    }
    for (const [index, pane] of panes.entries()) {
      addGlass(`glass-${name}${panes.length === 1 ? '' : `-${index}`}`, pane.x, pane.y, pane.width, pane.height, glassZ, parent)
    }
  }
  function addGlass(name: string, x: number, y: number, width: number, height: number, centre: number, parent = group) {
    addMesh(name, x, y, width, height, centre, doubleGlazingGeometry(width, height), glass, parent)
  }
  function addCasementLip(pane: WindowRect & { path: string }, stile: number) {
    const { overlap, projection } = casementLip
    const x = pane.x - overlap, y = pane.y - overlap
    const width = pane.width + 2 * overlap, height = pane.height + 2 * overlap
    const railWidth = stile + overlap, half = railWidth / 2
    // The chamfer returns to a broad flat face. The lap sits entirely outside the fixed frame.
    const profile = new Shape().moveTo(-half, 0).lineTo(half, 0).lineTo(half, projection / 2)
      .lineTo(half - .004, projection).lineTo(-half + .004, projection).lineTo(-half, projection / 2).closePath()
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      const vertical = side === 'left' || side === 'right'
      const w = vertical ? railWidth : width, h = vertical ? height : railWidth
      addMesh(`sash-lip-${side}-${pane.path}`, side === 'right' ? x + width - w : x,
        side === 'bottom' ? y + height - h : y, w, h, design.depth,
        extrudeRail(profile, vertical ? 'x' : 'y', w, h, side), frame, group)
    }
  }
  const f = design.frame, z = design.depth / 2
  const fixedGlassZ = Math.min(design.depth * .6, design.depth - glazingThickness / 2)
  const fixedSeparatorDepth = Math.min(windowSeparatorDepth, 2 * (design.depth - fixedGlassZ))
  const opening = { x: 0, y: 0, width: design.width, height: design.height }
  const fittedBay = isFittedBayWindow(design)
  if (!fittedBay) addFrame('frame', opening, f, design.depth, z)
  if (sillMaterial && !fittedBay && !bayFace) {
    const depth = getInternalSillDepth(design, wallThickness)
    const height = windowSillHeight
    const geometry = internalSillGeometry(design.width, depth)
    const top = design.style === 'bay' ? f : height
    addMesh('internal-sill', 0, design.height - top, design.width, height, 0, geometry, sillMaterial, group)
  }
  const cill = getWindowCill(design)
  if (cill && design.style !== 'bay') {
    const height = windowSillHeight
    const geometry = exteriorCillGeometry(design.width, cill)
    const back = design.depth - windowCillInset
    if (cillMitres && !design.frameMitres) {
      const face = { ...design, frameMitres: cillMitres }
      const positions = geometry.getAttribute('position')
      for (let i = 0; i < positions.count; i++) {
        positions.setX(i, getWindowMitredX(face, positions.getX(i), positions.getZ(i) + back))
      }
      geometry.computeVertexNormals()
    }
    addMesh('weather-sill', 0, design.height - height, design.width, height, back, geometry, frame, group)
  }
  if (bayFace) {
    addPaneGrid(bayFace, opening, f, fixedSeparatorDepth, fixedGlassZ, 'r')
    return group
  }
  if (design.style === 'sash') {
    const sash = getSlidingSashLayout(design)
    const trackDepth = Math.max(glazingThickness, design.depth * .38)
    const separatorDepth = Math.min(windowSeparatorDepth, trackDepth)
    for (const side of sashPaneGroups) {
      const unit = new Group()
      unit.name = `sliding-sash-${side}`
      if (side === 'lower') unit.userData.sashTravel = sash.travel
      group.add(unit)
      const trackOffset = Math.max(design.depth / 4, trackDepth / 2)
      const sz = design.depth / 2 + (side === 'upper' ? trackOffset : -trackOffset)
      const { x, y, width, height } = sash[side]
      addFrame('sash', sash[side], sash.rail, trackDepth, sz, `-${side}`, unit)
      addPaneGrid(side, sash[side], sash.rail, separatorDepth, sz, `sash-${side}`, unit)
      if (side === 'lower') box('sash-lift', x + width / 2 - .036, y + height - sash.rail * .65, .072, .014, .012, sz - trackDepth / 2 - .006, metal, unit)
    }
    return group
  }
  if (design.style === 'bay') {
    const { outline, faces } = getBayWindowLayout(design)
    const angles = outline.slice(0, 3).map((point, index) => Math.atan2(outline[index + 1].z - point.z, outline[index + 1].x - point.x))
    for (const [index, { start, end }] of faces.entries()) {
      const dx = end.x - start.x, dz = end.z - start.z
      const angle = -angles[index]
      const width = Math.hypot(dx, dz)
      const faceDesign = fittedBay ? getBayFaceDesign(design, bayPaneGroups[index], width) : { ...design, width, style: undefined }
      const mitres = {
        left: index > 0 ? Math.tan((angles[index] - angles[index - 1]) / 2) : 0,
        right: index < 2 ? Math.tan((angles[index] - angles[index + 1]) / 2) : 0,
      }
      if (hasJoinedBayCorners(design)) faceDesign.frameMitres = mitres
      const face = buildWindowGeometry(faceDesign, wallThickness, fittedBay ? undefined : bayPaneGroups[index], fittedBay ? faceDesign.frameMitres : mitres)
      face.name = `bay-face-${index}`
      face.position.set((start.x + end.x) / 2 - Math.sin(angle) * z, 0,
        (start.z + end.z) / 2 + z - Math.cos(angle) * z)
      face.rotation.y = angle
      group.add(face)
    }
    if (fittedBay) return group
    const board = new Shape()
    outline.forEach(({ x, z: projection }, index) => {
      // Meet detailed rails at their core so the cap doesn't fill their exterior profile.
      const edge = design.frameDetail === 'detailed' ? projection + z : projection ? projection + design.depth : 0
      if (index === 0) board.moveTo(x, edge)
      else board.lineTo(x, edge)
    })
    board.closePath()
    for (const [name, y] of [['bay-sill', f], ['bay-head', design.height]] as const) {
      const geometry = new ExtrudeGeometry(board, { depth: f, bevelEnabled: false })
      const lining = name === 'bay-sill' ? sillMaterial ?? inside : inside
      if (lining !== frame) {
        const normals = geometry.getAttribute('normal')
        geometry.clearGroups()
        for (let i = 0; i < normals.count; i += 3) {
          const index = normals.getZ(i) * (name === 'bay-sill' ? -1 : 1) > .99 ? 1 : 0
          const last = geometry.groups.at(-1)
          if (last?.materialIndex === index) last.count += 3
          else geometry.addGroup(i, 3, index)
        }
      }
      const cap = new Mesh(geometry, lining === frame ? frame : [frame, lining])
      if (design.frameMaterialId || design.insideFinish?.materialId || internalSill?.materialId) mapGrain(geometry, true, group.children.length)
      cap.name = name
      cap.rotation.x = Math.PI / 2
      cap.position.y = y
      cap.castShadow = cap.receiveShadow = true
      group.add(cap)
    }
    return group
  }
  const { panes, dividers, sashes } = getWindowLayout(design)
  function addSashRebate(sash: WindowRect & { path: string }) {
    // Back the clearance with a recessed rebate that laps into both the sash and the fixed frame.
    const lap = .002
    const outerX = sash.width / 2 + rebatedSash.gap + lap, outerY = sash.height / 2 + rebatedSash.gap + lap
    const innerX = sash.width / 2 - lap, innerY = sash.height / 2 - lap
    const rebate = new Shape().moveTo(-outerX, -outerY).lineTo(-outerX, outerY)
      .lineTo(outerX, outerY).lineTo(outerX, -outerY).closePath()
    rebate.holes.push(new Path().moveTo(-innerX, -innerY).lineTo(innerX, -innerY)
      .lineTo(innerX, innerY).lineTo(-innerX, innerY).closePath())
    const depth = .006
    const outerDepth = design.insideFinish ? depth / 2 : depth
    addMesh(`sash-rebate-${sash.path}`, sash.x, sash.y, sash.width, sash.height, fixedGlassZ + depth / 2 - outerDepth,
      new ExtrudeGeometry(rebate, { depth: outerDepth, bevelEnabled: false }), frame, group)
    if (design.insideFinish) addMesh(`sash-rebate-${sash.path}-inside`, sash.x, sash.y, sash.width, sash.height, fixedGlassZ - depth / 2,
      new ExtrudeGeometry(rebate, { depth: depth / 2, bevelEnabled: false }), inside, group)
  }
  for (const sash of sashes) {
    addSashRebate(sash)
    addFrame('glazed-sash', sash, rebatedSash.width, Math.max(glazingThickness, design.depth * .66), fixedGlassZ, `-${sash.path}`)
  }
  const dividerDepth = design.bifold ? design.depth : fixedSeparatorDepth
  const dividerZ = design.bifold ? z : fixedGlassZ
  for (const d of dividers) {
    if (d.section.kind === 'split') {
      const framed = d.section.frameDivider || d.sashSupport || isLippedCasement(design)
      rail(`divider-${d.path}`, d.x, d.y, d.width, d.height, d.section.axis,
        framed ? design.depth : dividerDepth, framed ? z : dividerZ, framed ? design.frameDetail : design.separatorDetail,
        group, undefined, d.sashSupport || isLippedCasement(design))
    }
  }
  for (const [index, p] of panes.entries()) {
    const opening = p.section.kind === 'pane' ? p.section.opening : 'fixed'
    const lipped = opening !== 'fixed' && isLippedCasement(design)
    const s = opening === 'fixed' ? 0 : lipped ? Math.min(.045, design.frame, p.width / 4, p.height / 4) : .025
    const gap = s && design.style === 'flush-casement' ? rebatedSash.gap : 0
    const { x, y, width, height } = { x: p.x + gap, y: p.y + gap, width: p.width - 2 * gap, height: p.height - 2 * gap }
    if (s) {
      const sashDepth = Math.max(glazingThickness, design.depth * .7)
      const sashFront = design.depth
      if (gap) addSashRebate({ x, y, width, height, path: p.path })
      addFrame('sash', { x, y, width, height }, s, sashDepth, sashFront - sashDepth / 2, `-${p.path}`)
      if (lipped) addCasementLip(p, s)
      const topHung = opening === 'top'
      const handleWidth = topHung ? .05 : .012, handleHeight = topHung ? .012 : .05, handleDepth = .015
      const handleX = topHung ? x + width / 2 : opening === 'left' ? x + width - s / 2 : x + s / 2
      const handleY = topHung ? y + height - s / 2 : y + height / 2
      box(`handle-${opening}-${p.path}`, handleX - handleWidth / 2, handleY - handleHeight / 2, handleWidth, handleHeight,
        handleDepth, sashFront - sashDepth - handleDepth / 2, metal)
    }
    if (design.bifold && index === 0) {
      const x = p.x + p.width - .019
      const y = Math.max(p.y, design.height - 1.07)
      box('bifold-handle', x, y, .018, .14, .024, design.depth + .012, metal)
      box('bifold-handle-inside', x, y, .018, .14, .024, -.012, metal)
    }
    addGlass(`glass-${p.path}`, x+s, y+s, width-2*s, height-2*s, fixedGlassZ)
  }
  if (design.frameMitres) {
    for (const mesh of group.children) {
      if (!(mesh instanceof Mesh)) continue
      const positions = mesh.geometry.getAttribute('position')
      for (let index = 0; index < positions.count; index++) {
        const x = positions.getX(index) + mesh.position.x
        const depth = positions.getZ(index) + mesh.position.z
        positions.setX(index, getWindowMitredX(design, x, depth) - mesh.position.x)
      }
      positions.needsUpdate = true
      mesh.geometry.computeVertexNormals()
    }
  }
  return group
}

export function setSlidingSashOpening(group: Group, opening: number) {
  const sash = group.getObjectByName('sliding-sash-lower')
  if (sash) sash.position.y = sash.userData.sashTravel * Math.min(1, Math.max(0, opening))
}

export function disposeWindowGeometry(group: Group) {
  const materials = new Set<MeshStandardMaterial>()
  group.traverse(object => {
    if (object instanceof Mesh) { object.geometry.dispose(); for (const material of [object.material].flat()) materials.add(material) }
  })
  materials.forEach(material => material.dispose())
}
