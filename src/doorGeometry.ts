import { BoxGeometry, BufferGeometry, CylinderGeometry, DataTexture, ExtrudeGeometry, Float32BufferAttribute, Group, LinearFilter,
  LinearMipmapLinearFilter, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Path, RepeatWrapping, Shape, SRGBColorSpace, SphereGeometry } from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import * as polygonClipping from 'polygon-clipping'
import type { Ring } from 'polygon-clipping'
import { DEFAULT_DOOR_GROOVE_COLOR, DOOR_CASING_WIDTH, DOOR_LEAF_FLOOR_GAP, STABLE_DOOR_HALF_GAP, getDoorHandleHeight, getDoorHingeSide, getDoorOpeningSize, getDoorSwingSign,
  doorHandleEdgeClearance, getDoorPanelCount, getFittedPatioDoorFrameDepth, getFoldingDoorPose, getSlidingDoorPose,
  isDoorGlassPanel, isDoorKnob, isPatioDoorDesign,
  type DoorAngles, type DoorDesign, type DoorFrameProfile, type DoorPanel } from './doorDesign.ts'
import { kitchenHandleFinishes } from './kitchenUnitDesign.ts'
import type { MaterialTextureTransform } from './types.ts'
import { mapGrain } from './timberGrain.ts'
import { createGarageDoorGeometry } from './garageDoorGeometry.ts'
import { addDoorHandle, doorRingGeometry } from './doorHandleGeometry.ts'

let oakTexture: DataTexture | undefined
function getOakTexture() {
  if (oakTexture) return oakTexture
  const width = 256, height = 512
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = x / width * Math.PI * 2, v = y / height * Math.PI * 2
    const grain = u + .12 * Math.sin(v + u * 2) + .065 * Math.sin(2 * v - u * 3) + .024 * Math.sin(4 * v + u * 5)
    const pores = Math.pow(Math.max(0, Math.sin(grain * 43 + .8 * Math.sin(v * 4))), 12)
    const shade = 7 * Math.sin(grain * 8) + 4 * Math.sin(grain * 19) + 2 * Math.sin(grain * 63) - 9 * pores
    const index = (y * width + x) * 4
    data.set([208 + shade, 168 + shade, 111 + shade * .8, 255], index)
  }
  oakTexture = new DataTexture(data, width, height)
  oakTexture.wrapS = oakTexture.wrapT = RepeatWrapping
  oakTexture.colorSpace = SRGBColorSpace
  oakTexture.magFilter = LinearFilter
  oakTexture.minFilter = LinearMipmapLinearFilter
  oakTexture.generateMipmaps = true
  oakTexture.anisotropy = 4
  oakTexture.needsUpdate = true
  return oakTexture
}

type Rect = { x: number; y: number; w: number; h: number }

function subtractPanel(rect: Rect, panel: Rect): Rect[] {
  const left = Math.max(rect.x, panel.x), right = Math.min(rect.x + rect.w, panel.x + panel.w)
  const bottom = Math.max(rect.y, panel.y), top = Math.min(rect.y + rect.h, panel.y + panel.h)
  if (left >= right || bottom >= top) return [rect]
  return [
    { x: rect.x, y: rect.y, w: rect.w, h: bottom - rect.y },
    { x: rect.x, y: top, w: rect.w, h: rect.y + rect.h - top },
    { x: rect.x, y: bottom, w: left - rect.x, h: top - bottom },
    { x: right, y: bottom, w: rect.x + rect.w - right, h: top - bottom },
  ].filter(piece => piece.w > 1e-6 && piece.h > 1e-6)
}

function plankSpacing(planks: Rect[], horizontal: boolean) {
  const maxSpacing = .008
  const spans = horizontal ? planks.map(({ x, y, w, h }) => ({ x: y, y: x, w: h, h: w })) : planks
  let spacing = 0
  for (const left of spans) for (const right of spans) {
    const gap = right.x - (left.x + left.w)
    const overlap = Math.min(left.y + left.h, right.y + right.h) - Math.max(left.y, right.y)
    if (gap > spacing && gap <= maxSpacing && overlap > 0) spacing = gap
  }
  return spacing
}

function plankRecess(panel: Rect, leaf: Rect, margin: number): Rect {
  const edge = .002
  const x = Math.max(leaf.x + edge, panel.x - margin)
  const y = Math.max(leaf.y + edge, panel.y - margin)
  const right = Math.min(leaf.x + leaf.w - edge, panel.x + panel.w + margin)
  const top = Math.min(leaf.y + leaf.h - edge, panel.y + panel.h + margin)
  return { x, y, w: right - x, h: top - y }
}

function frameFace(style: DoorFrameProfile, jambWidth: number, innerDepth: number, wallFace: number, projection: number) {
  const profile = new Path().moveTo(-jambWidth, innerDepth)
  const outer = DOOR_CASING_WIDTH
  const z = (height: number) => wallFace + height * projection
  const corner = (u: number, height: number) => profile.lineTo(u * outer, z(height))
  const curve = (u1: number, h1: number, u2: number, h2: number, u: number, height: number) =>
    profile.bezierCurveTo(u1 * outer, z(h1), u2 * outer, z(h2), u * outer, z(height))

  if (style === 'plain') {
    const step = z(.34)
    const middle = (innerDepth + step) / 2
    profile.lineTo(-jambWidth * .86, innerDepth).lineTo(-jambWidth * .86, middle)
      .lineTo(-jambWidth * .69, middle).lineTo(-jambWidth * .69, step)
    corner(.25, .34).lineTo(outer * .25, z(1))
  } else if (style === 'curved') {
    const shoulder = z(.71)
    const tangent = .45 * projection / outer
    profile.bezierCurveTo(-jambWidth * .94, (innerDepth + shoulder) / 2,
      -jambWidth * .38, shoulder - tangent * jambWidth * .38, 0, shoulder)
    curve(.20, .80, .39, 1, .64, 1)
  } else {
    const shoulder = z(.18)
    profile.bezierCurveTo(-jambWidth * .94, (innerDepth + shoulder) / 2,
      -jambWidth * .38, shoulder - (shoulder - innerDepth) * .14, 0, shoulder)
    curve(.025, .35, .095, .43, .15, .27)
    corner(.18, .27).lineTo(outer * .18, z(.42))
    curve(.23, .62, .30, .59, .37, .43)
    curve(.44, .35, .52, .60, .56, .80)
    corner(.59, .80).lineTo(outer * .59, z(.91))
    corner(.66, .91).lineTo(outer * .66, z(1))
  }
  return corner(1, 1).getPoints(10)
}

function frameProfile(style: DoorFrameProfile, jambWidth: number, leafHalf: number, wallFace: number, projection: number,
  swingFace: number, fitted: boolean) {
  const seat = leafHalf + .00035
  const stopDepth = Math.max(0, Math.min(.012, (wallFace - seat) * .8))
  const swingDepth = Math.min(leafHalf, wallFace)
  const stopFace = stopDepth > .001 ? seat + stopDepth : swingDepth
  const front = frameFace(style, jambWidth, swingDepth, wallFace, projection)
  const back = frameFace(style, jambWidth, stopFace, wallFace, projection)
  const backing = wallFace - projection * .035

  const profile = new Shape().moveTo(-jambWidth, swingFace * swingDepth)
  for (const { x, y } of front.slice(1)) profile.lineTo(x, swingFace * y)
  if (!fitted) {
    // The wall fits into the back of the two casing flanges.
    profile.lineTo(DOOR_CASING_WIDTH, swingFace * backing).lineTo(0, swingFace * backing)
      .lineTo(0, -swingFace * backing).lineTo(DOOR_CASING_WIDTH, -swingFace * backing)
  }
  for (const { x, y } of back.reverse()) profile.lineTo(x, -swingFace * y)
  if (stopDepth > .001) {
    const stopEdge = -jambWidth - Math.min(.012, jambWidth * .6)
    profile.lineTo(stopEdge, -swingFace * stopFace).lineTo(stopEdge, -swingFace * seat)
      .lineTo(-jambWidth, -swingFace * seat)
  }
  return profile.closePath()
}

/** Sweep the cross-section around the opening, meeting on a common mitre plane. */
function sweepFrame(profile: Shape, opening: { width: number; height: number }, part: -1 | 1 | 'head',
  smooth: boolean, fittedJambWidth?: number) {
  const geometry = new ExtrudeGeometry(profile, { depth: 1, bevelEnabled: false, curveSegments: 10 })
  const positions = geometry.getAttribute('position')
  for (let i = 0; i < positions.count; i++) {
    let offset = positions.getX(i)
    const depth = positions.getY(i), step = positions.getZ(i)
    if (fittedJambWidth !== undefined && offset > -fittedJambWidth) {
      // Keep the moulding within the jamb. A small overlap hides the joint with the reveal.
      offset = -fittedJambWidth + (offset + fittedJambWidth) *
        (fittedJambWidth + .001) / (fittedJambWidth + DOOR_CASING_WIDTH)
    }
    const span = opening.width / 2 + offset, height = opening.height + offset
    if (part === 'head') positions.setXYZ(i, (2 * step - 1) * span, height, depth)
    else positions.setXYZ(i, part * span, (part < 0 ? step : 1 - step) * height, depth)
  }
  geometry.computeVertexNormals()
  return mapGrain(smooth ? toCreasedNormals(geometry, Math.PI / 5) : geometry, part === 'head', part === 'head' ? 0 : part)
}

function raisedPanel(w: number, h: number, thickness: number) {
  const bevel = Math.min(.013, w * .2, h * .2)
  const x = w / 2 - bevel, y = h / 2 - bevel
  const profile = new Shape().moveTo(-x, -y).lineTo(x, -y).lineTo(x, y).lineTo(-x, y).closePath()
  const bevelDepth = thickness * .14
  const depth = thickness - 2 * bevelDepth
  return new ExtrudeGeometry(profile, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevelDepth, bevelSegments: 2 })
    .translate(0, 0, -depth / 2)
}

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

function mouldedPanel(width: number, height: number, thickness: number, detailed: boolean, exterior: boolean) {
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

export function setDoorLeafAngles(group: Group, design: DoorDesign, angles: DoorAngles) {
  if (design.garage) return
  if (design.type === 'bifold') {
    getFoldingDoorPose(design, angles[0]).forEach(({ x, z, yaw }, index) => {
      const leaf = group.getObjectByName(`door-leaf-${index}`)
      if (leaf) { leaf.position.x = x; leaf.position.z = z; leaf.rotation.y = yaw }
    })
    return
  }
  for (let index = 0; index < (design.stableSplit === undefined ? design.leafCount : 2); index++) {
    const leaf = group.getObjectByName(`door-leaf-${index}`)
    if (leaf && design.type === 'sliding') {
      const pose = getSlidingDoorPose(design, angles[0], index)
      leaf.position.x = pose.x; leaf.position.z = pose.z
      continue
    }
    if (leaf) leaf.rotation.y = getDoorSwingSign(design, index) * angles[index] * Math.PI / 180
  }
}

const clipping = polygonClipping as typeof polygonClipping & { default?: typeof polygonClipping }
const intersectPolygons = clipping.intersection ?? clipping.default!.intersection

function glazingSpans(half: number, count: number, barWidth: number) {
  const paneWidth = (2 * half - (count - 1) * barWidth) / count
  return Array.from({ length: count }, (_, index) => {
    const start = -half + index * (paneWidth + barWidth)
    return { start, end: index === count - 1 ? half : start + paneWidth }
  })
}

function glazedPanel(rect: Rect, panel: DoorPanel, depth: number, z: number, mapping: MaterialTextureTransform) {
  const rim = Math.min(.015, rect.w * .12, rect.h * .12)
  const a = rect.w / 2 - rim, b = rect.h / 2 - rim
  const opening = new Shape()
  if (panel.shape === 'oval') opening.absellipse(0, 0, a, b, 0, Math.PI * 2, false, 0)
  else if (panel.shape === 'arch') {
    const rise = Math.min(a, b)
    opening.moveTo(-a,-b).lineTo(a,-b).lineTo(a,b-rise)
    opening.absellipse(0,b-rise,a,rise,0,Math.PI,false,0).closePath()
  } else opening.moveTo(-a,-b).lineTo(a,-b).lineTo(a,b).lineTo(-a,b).closePath()
  const surround = new Shape().moveTo(-rect.w/2,-rect.h/2).lineTo(rect.w/2,-rect.h/2)
    .lineTo(rect.w/2,rect.h/2).lineTo(-rect.w/2,rect.h/2).closePath()
  const outline = opening.getPoints(24)
  surround.holes.push(new Path(outline.slice().reverse()))
  const x = rect.x + rect.w / 2, y = rect.y + rect.h / 2
  const extrude = (path: Shape, thickness: number) => new ExtrudeGeometry(path, { depth: thickness, bevelEnabled: false, curveSegments: 24 })
    .translate(x,y,z-thickness/2)
  const timber = [mapGrain(extrude(surround, depth), false, 0, mapping)]
  const { columns, rows } = panel.glazingGrid ?? { columns: 1, rows: 1 }
  if (columns === 1 && rows === 1) return { timber, panes: [extrude(opening, .03)] }

  const barWidth = Math.min(.022, 2 * a / columns * .22, 2 * b / rows * .22)
  const across = glazingSpans(a, columns, barWidth)
  const up = glazingSpans(b, rows, barWidth)
  const aperture: Ring = outline.map(({ x, y }) => [x, y])
  const clipToAperture = (left: number, bottom: number, right: number, top: number) => {
    const bounds: Ring = [[left, bottom], [right, bottom], [right, top], [left, top], [left, bottom]]
    return intersectPolygons([aperture], [bounds]).map(([ring]) => {
      const shape = new Shape().moveTo(...ring[0])
      for (const point of ring.slice(1)) shape.lineTo(...point)
      return shape
    })
  }
  const panes = across.flatMap(({ start: left, end: right }) => up.flatMap(({ start: bottom, end: top }) =>
    clipToAperture(left, bottom, right, top).map(shape => extrude(shape, .03))))
  const barDepth = Math.min(depth, .04)
  // Vertical bars run through the grid. Horizontal rails meet them between the columns.
  for (const [index, column] of across.slice(0, -1).entries()) {
    for (const shape of clipToAperture(column.end, -b, across[index + 1].start, b)) {
      timber.push(mapGrain(extrude(shape, barDepth), false, index + 1, mapping))
    }
  }
  for (const [index, row] of up.slice(0, -1).entries()) {
    for (const column of across) {
      for (const shape of clipToAperture(column.start, row.end, column.end, up[index + 1].start)) {
        timber.push(mapGrain(extrude(shape, barDepth), true, index + 1, mapping))
      }
    }
  }
  return { timber, panes }
}

function curvedHardwareMaterial(base: MeshPhysicalMaterial) {
  const material = base.clone()
  // A single brushing direction creates uneven highlights around a ring.
  material.anisotropy = 0
  return material
}

export function createDoorGeometry(design: DoorDesign, wallThickness = .1, instanceDepthScale = 1,
  fitted = isPatioDoorDesign(design)) {
  if (design.garage) return createGarageDoorGeometry(design, instanceDepthScale)
  const group = new Group()
  const wood = new MeshStandardMaterial({ name: 'hd_oak', map: getOakTexture(), color: '#ffffff', roughness: .51 })
  const frame = wood.clone()
  frame.name = 'hd_frame'
  const finish = kitchenHandleFinishes[design.handleFinish]
  const metal = new MeshPhysicalMaterial({ name: 'hd_door_fittings', color: finish.color, metalness: finish.metalness,
    roughness: finish.roughness, anisotropy: finish.anisotropy })
  metal.userData.doorHardware = true
  const handleMetal = metal.clone()
  handleMetal.name = 'hd_handle'
  const opening = getDoorOpeningSize(design)
  const { width, height, thickness, jambWidth } = design
  const swingFace = design.swing === 'front' ? 1 : -1
  const folding = design.type === 'bifold'
  const sliding = design.type === 'sliding'
  const hingeZ = folding || sliding ? 0 : swingFace * thickness / 2
  const leafCentre = -hingeZ
  const frameDepth = (fitted ? getFittedPatioDoorFrameDepth(design, wallThickness, instanceDepthScale) : wallThickness) /
    instanceDepthScale
  const projection = fitted
    ? Math.min(design.frameProjection / instanceDepthScale, Math.max(0, (frameDepth - thickness) / 2))
    : design.frameProjection / instanceDepthScale
  const wallFace = frameDepth / 2 - (fitted ? projection : 0)
  const style = design.frameProfile ?? 'plain'
  const planked = design.style !== 'raised'
  const panelGap = planked ? .004 : .0022
  const panelThickness = planked ? thickness - .006 : thickness * .82
  const addWood = (owner: Group, name: string, pieces: BufferGeometry[], material: MeshStandardMaterial) => {
    const geometry = mergeGeometries(pieces, false)
    pieces.forEach(piece => piece.dispose())
    if (!geometry) throw new Error('Could not build door woodwork.')
    const mesh = new Mesh(geometry, material)
    mesh.name = name
    owner.add(mesh)
  }
  const timber = (w: number, h: number, d: number, x: number, y: number, z: number, horizontal: boolean, phase = 0,
    mapping?: MaterialTextureTransform) => {
    const box = new BoxGeometry(w, h, d)
    const mapped = mapGrain(box, horizontal, phase, mapping).toNonIndexed()
    box.dispose()
    return mapped.translate(x, y, z)
  }

  const profile = frameProfile(style, jambWidth, thickness / 2, wallFace, projection, swingFace, fitted)
  const framePieces = ([-1, 1, 'head'] as const).map(part =>
    sweepFrame(profile, opening, part, style !== 'plain', fitted ? jambWidth : undefined))
  if (fitted && !folding && !sliding) {
    const thresholdHeight = DOOR_LEAF_FLOOR_GAP - .003
    framePieces.push(timber(opening.width - jambWidth, thresholdHeight, frameDepth, 0, thresholdHeight / 2, 0, true))
  }
  addWood(group, 'door-frame', framePieces, frame)
  if (folding || sliding) {
    const span = opening.width - 2 * jambWidth
    const tracks = sliding ? [-1,1].map(side => side * (thickness+.012)/2) : [0]
    for (const z of tracks) for (const y of [.004,height+DOOR_LEAF_FLOOR_GAP+.002]) {
      const track = new Mesh(new BoxGeometry(span,.006,.014),metal)
      track.name = 'patio-guide-track'; track.position.set(0,y,z); group.add(track)
    }
  }

  let grooveMaterial: MeshStandardMaterial | undefined
  let glass: MeshPhysicalMaterial | undefined
  let ringPullMaterial: MeshPhysicalMaterial | undefined
  const count = design.stableSplit !== undefined ? 2 : getDoorPanelCount(design)
  for (let index = 0; index < count; index++) {
    const leaf = new Group()
    leaf.name = `door-leaf-${index}`
    const side = getDoorHingeSide(design, index)
    leaf.position.set(side * (opening.width / 2 - jambWidth - .003), DOOR_LEAF_FLOOR_GAP, hingeZ)
    group.add(leaf)
    const xMin = side < 0 ? 0 : -width
    const bottom = design.stableSplit !== undefined && index === 1 ? design.stableSplit + STABLE_DOOR_HALF_GAP : 0
    const top = design.stableSplit !== undefined && index === 0 ? design.stableSplit - STABLE_DOOR_HALF_GAP : height
    const panels = design.panels.filter(panel => panel.bottom * height >= bottom - 1e-8 && (panel.bottom + panel.height) * height <= top + 1e-8)
      .map(panel => ({ x: xMin + panel.left * width, y: panel.bottom * height, w: panel.width * width, h: panel.height * height, panel }))
    const leafRect = { x: xMin, y: bottom, w: width, h: top-bottom }
    const margin = panelGap / 2 + plankSpacing(panels, design.style === 'horizontal')
    const isGlazed = (part: typeof panels[number]) => isDoorGlassPanel(part.panel)
    const insets = panels.map(part => planked && !isGlazed(part) ? plankRecess(part, leafRect, margin) : part)
    const field = insets.reduce((pieces, inset) => pieces.flatMap(piece => subtractPanel(piece, inset)), [leafRect])
    const pieces = field.map(({ x, y, w, h }, i) => timber(w, h, thickness, x + w / 2, y + h / 2, leafCentre, w > h, i, design.leafTexture))
    if (panels.length) {
      const backing = { x: xMin + .001, y: bottom + .001, w: width - .002, h: top-bottom-.002 }
      const solid = panels.filter(isGlazed).reduce<Rect[]>((parts, part) => parts.flatMap(p => subtractPanel(p, part)), [backing])
      pieces.push(...solid.map(p => timber(p.w, p.h, thickness * .42, p.x + p.w/2, p.y + p.h/2, leafCentre, false, 0, design.leafTexture)))
    }
    panels.forEach((part, i) => {
      const { x, y, w, h, panel: spec } = part
      const mapping = { ...spec, ...design.panelTexture }
      if (isGlazed(part)) {
        const glazing = glazedPanel(part, spec, thickness, leafCentre, mapping)
        pieces.push(...glazing.timber)
        glass ??= new MeshPhysicalMaterial({ name: 'door-glass', color: '#c4dce4', transparent: true, opacity: .24, roughness: .06, depthWrite: false })
        const geometry = glazing.panes.length === 1 ? glazing.panes[0] : mergeGeometries(glazing.panes, false)!
        if (glazing.panes.length > 1) glazing.panes.forEach(pane => pane.dispose())
        const pane = new Mesh(geometry, glass)
        pane.name = 'door-glazing'
        pane.userData.skipCastShadow = true
        leaf.add(pane)
      } else if (design.style === 'raised') {
        const exterior = design.type !== undefined && design.type !== 'interior'
        const detailed = design.panelDetail === 'detailed'
        const panel = exterior || detailed ? mouldedPanel(w - panelGap, h - panelGap, thickness, detailed, exterior) :
          raisedPanel(w - panelGap, h - panelGap, panelThickness)
        pieces.push(mapGrain(panel, false, i + 2, mapping).translate(x + w / 2, y + h / 2, leafCentre))
      } else pieces.push(timber(w - panelGap, h - panelGap, panelThickness, x + w / 2, y + h / 2, leafCentre, design.style === 'horizontal', i + 2, mapping))
    })
    addWood(leaf, 'door-leaf-woodwork', pieces, wood)
    if (planked && panels.some(part => !isGlazed(part))) {
      grooveMaterial ??= new MeshStandardMaterial({ name: 'door-plank-groove', color: design.grooveColor ?? DEFAULT_DOOR_GROOVE_COLOR, roughness: .8 })
      // Adjacent recesses overlap. Subdivide the backing so their faces are coplanar without covering each other.
      const woodInsets = insets.filter((_, i) => !isGlazed(panels[i]))
      const channels = woodInsets.flatMap((inset, i) => [...panels.filter(isGlazed), ...woodInsets.slice(0, i)]
        .reduce((pieces, other) => pieces.flatMap(piece => subtractPanel(piece, other)), [inset]))
        .map(({ x, y, w, h }) => timber(w, h, panelThickness - .002, x + w / 2, y + h / 2, leafCentre, false))
      addWood(leaf, 'door-plank-grooves', channels, grooveMaterial)
    }

    const addHardware = (name: string, geometry: BufferGeometry, x: number, y: number, z: number,
      handle = false, material = handle ? handleMetal : metal) => {
      const mesh = new Mesh(geometry, material)
      mesh.name = name
      mesh.position.set(x, y, z)
      if (handle) mesh.userData.doorHandleLeaf = folding || sliding ? 0 : index
      leaf.add(mesh)
      return mesh
    }
    const fittingZ = leafCentre + thickness / 2
    if (index === 0 || design.stableSplit !== undefined) {
      const letter = design.letterbox, knocker = design.knocker
      if (letter && letter.height - DOOR_LEAF_FLOOR_GAP >= bottom && letter.height - DOOR_LEAF_FLOOR_GAP <= top) {
        const x = xMin + width * letter.center, y = letter.height - DOOR_LEAF_FLOOR_GAP
        const letterboxMaterial = metal.clone()
        letterboxMaterial.name = 'hd_letterbox'
        addHardware('letterbox-plate', new BoxGeometry(.3,.08,.008), x,y,fittingZ+.004, false, letterboxMaterial)
        addHardware('letterbox-flap', new BoxGeometry(.256,.046,.009), x,y,fittingZ+.011, false, letterboxMaterial).rotation.x = -.12
      }
      if (knocker && knocker.height - DOOR_LEAF_FLOOR_GAP >= bottom && knocker.height - DOOR_LEAF_FLOOR_GAP <= top) {
        const x = xMin + width * knocker.center, y = knocker.height - DOOR_LEAF_FLOOR_GAP
        const knockerMaterial = curvedHardwareMaterial(metal)
        knockerMaterial.name = 'hd_knocker'
        const addKnocker = (name: string, geometry: BufferGeometry, up: number, out: number) =>
          addHardware(name, geometry, x, y + up, fittingZ + out, false, knockerMaterial)
        addKnocker('knocker-striker', new SphereGeometry(.018, 24, 16), -.04, .008)
        addKnocker('knocker-mount', new SphereGeometry(.018, 24, 16), .04, .012)
        const ring = addKnocker('door-knocker', doorRingGeometry(), 0, .025)
        if (knocker.style === 'urn') {
          ring.scale.set(.67, 1.3, 1)
          addKnocker('urn-pull', new SphereGeometry(.016, 24, 16), -.047, .026)
        }
      }
    }
    if (!sliding) for (const ratio of [.14, .51, .86]) addHardware('hinge', new CylinderGeometry(.007, .007, .076, 12), 0,
      bottom + (top-bottom)*ratio, folding ? (index % 2 ? -1 : 1)*swingFace*thickness/2 : 0)
    if (folding && index !== count-1) continue
    const requestedHeight = getDoorHandleHeight(design) - DOOR_LEAF_FLOOR_GAP
    if (sliding) {
      if (getSlidingDoorPose(design,0,index).moving) for (const face of [-1,1]) {
        addHardware('sliding-door-pull', new BoxGeometry(.023,.15,.008),-side*.045,requestedHeight,face*(thickness/2+.004),true)
      }
      continue
    }
    const upperStable = design.stableSplit !== undefined && index === 1
    const handleStyle = (upperStable ? design.upperHandleStyle : undefined) ?? design.handleStyle ?? 'lever'
    const gripMaterial = handleStyle === 'ring-pull' ? (ringPullMaterial ??= curvedHardwareMaterial(handleMetal)) : handleMetal
    const clearance = Math.max(.07, doorHandleEdgeClearance(handleStyle))
    const handleY = design.stableSplit === undefined ? requestedHeight : Math.min(top - clearance, Math.max(bottom + clearance, requestedHeight))
    const centreKnob = design.handlePosition === 'centre' && isDoorKnob(handleStyle)
    const handleX = -side * (centreKnob ? width / 2 : width - .058)
    for (const face of [-1, 1]) {
      const faceZ = face * thickness / 2 + leafCentre
      addDoorHandle(handleStyle, side, face, (name, geometry, x, y, out) =>
        addHardware(name, geometry, handleX + x, handleY + y, faceZ + face * out, true, gripMaterial))
    }
  }
  if (folding || sliding) setDoorLeafAngles(group, design, [0,0])
  return group
}
