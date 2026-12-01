import type { ModelDefinition } from './models/modelLibrary.ts'
import { MIN_OBJECT_TEXTURE_SCALE } from './modelMaterialOverrides.ts'
import { DEFAULT_EXTERNAL_WALL_THICKNESS_METERS } from './wallGeometry.ts'
import { WINDOW_WALL_FACE_INSET_METERS } from './wallMountedReveal.ts'

/** Editable window dimensions are metres; section coordinates start at the top left. */
export const windowStyles = { casement: 'Casement', 'flush-casement': 'Flush Casement', sash: 'Sash', bay: 'Bay' } as const
export const bayProjectionRange = { min: .15, max: 1.2, default: .45 }
export const defaultBayEdgeDistance = .3
export const maxWindowPaneGridCount = 6
export const maxBayCentreSections = 4
export const sashPaneGroups = ['upper', 'lower'] as const
export const bayPaneGroups = ['left', 'centre', 'right'] as const
export const rebatedSash = { gap: .003, width: .028 }
export const casementLip = { projection: .008, overlap: .006 }
export const isLippedCasement = (design: WindowDesign) => !design.bifold && !design.rebatedSashes &&
  (design.style === 'casement' || design.style === undefined)
export const defaultWindowCill = { projection: .05, detail: 'simple' } as const
export const defaultInternalSillProjection = .04
export const windowPaintworkRegion = { id: 'hd_frame', label: 'Paintwork', sourceMaterialNames: ['Window frame'] }
const insideRegion = { id: 'hd_inner_frame', label: 'Inside paintwork', sourceMaterialNames: ['Window interior frame'] }
const sillRegion = { id: 'hd_inner_sill', label: 'Internal sill', sourceMaterialNames: ['Window internal sill'] }
export type WindowFinish = { color: string; materialId?: string; textureScale?: number }
export type StoneLedge = WindowFinish & { thickness: number; projection: number; left: number; right: number }
export const defaultStoneLedge: StoneLedge = { thickness: .075, projection: .075, left: .1, right: .1,
  color: '#92908a', materialId: 'house-designer-grey-granite' }
export const stoneLedgeRegion = { id: 'hd_stone_ledge', label: 'Stone ledge', sourceMaterialNames: ['Window stone ledge'] }
export type BayWindowFace = typeof bayPaneGroups[number]
export type WindowStyle = keyof typeof windowStyles
export type WindowOpening = 'fixed' | 'top' | 'left' | 'right'
export type WindowDetail = 'simple' | 'detailed'
export type WindowPaneGroup = typeof sashPaneGroups[number] | typeof bayPaneGroups[number]
export type WindowPaneGrid = { columns: number; rows: number }
export type WindowSection =
  | { kind: 'pane'; opening: WindowOpening }
  | { kind: 'split'; axis: 'x' | 'y'; ratio: number; fixedFirst?: number; dividerWidth?: number; frameDivider?: true; children: [WindowSection, WindowSection] }
export type WindowDesign = {
  version: 1
  width: number
  height: number
  depth: number
  frame: number
  divider: number
  color: string
  frameMaterialId?: string
  frameTextureScale?: number
  insideFinish?: WindowFinish
  internalSill?: (WindowFinish & { projection: number }) | null
  stoneLedge?: StoneLedge
  layout: WindowSection
  style?: WindowStyle
  bayProjection?: number
  bayInstallation?: 'in-walls' | 'projecting'
  bayCentreSections?: number
  baySillHeight?: number
  joinBayCorners?: boolean
  bayEdgeDistance?: number
  paneGrids?: Partial<Record<WindowPaneGroup, WindowPaneGrid>>
  frameDetail?: WindowDetail
  separatorDetail?: WindowDetail
  cill?: { projection: number; detail: WindowDetail } | null
  rebatedSashes?: true
  frameMitres?: { left?: number; right?: number }
  bifold?: true
}
export type WindowRect = { x: number; y: number; width: number; height: number }
export type WindowCell = WindowRect & { path: string; section: WindowSection; bounds?: WindowRect }
export const fixedPane = (): WindowSection => ({ kind: 'pane', opening: 'fixed' })

export function getWindowMaterialAssignments(design: WindowDesign) {
  const sill = getWindowInternalSill(design)
  return [
    { region: windowPaintworkRegion, id: design.frameMaterialId, textureScale: design.frameTextureScale ?? 1 },
    { region: insideRegion, id: design.insideFinish?.materialId, textureScale: design.insideFinish?.textureScale ?? 1 },
    { region: sillRegion, id: sill?.materialId, textureScale: sill?.textureScale ?? 1 },
    { region: stoneLedgeRegion, id: design.stoneLedge?.materialId, textureScale: design.stoneLedge?.textureScale ?? 1 },
  ].filter((item): item is typeof item & { id: string } => !!item.id)
}

export function getWindowInternalSill(design: WindowDesign) {
  if (design.internalSill !== undefined) return design.internalSill
  if (design.bifold) return null
  return { projection: defaultInternalSillProjection, ...(design.insideFinish ?? {
    color: design.color, materialId: design.frameMaterialId, textureScale: design.frameTextureScale,
  }) }
}

export function getInternalSillDepth(design: WindowDesign, wallThickness = DEFAULT_EXTERNAL_WALL_THICKNESS_METERS) {
  const sill = getWindowInternalSill(design)
  if (!sill) return 0
  // When a deep frame already projects into the room, measure the overhang from the plaster face.
  return internalSillDepth(design.depth, sill.projection, wallThickness)
}

export function internalSillDepth(frameDepth: number, projection: number, wallThickness = DEFAULT_EXTERNAL_WALL_THICKNESS_METERS) {
  return Math.max(.001, wallThickness - WINDOW_WALL_FACE_INSET_METERS - frameDepth + projection)
}

function validPaneGridCount(count: number) {
  return Number.isInteger(count) && count >= 1 && count <= maxWindowPaneGridCount
}

export function getWindowPaneGrid(design: WindowDesign, group: WindowPaneGroup): WindowPaneGrid {
  const grid = design.paneGrids?.[group]
  return grid && validPaneGridCount(grid.columns) && validPaneGridCount(grid.rows) ? grid : { columns: 1, rows: 1 }
}

export function getWindowPaneGridLayout(design: WindowDesign, group: WindowPaneGroup, rect: WindowRect, inset: number) {
  const { columns, rows } = getWindowPaneGrid(design, group)
  const { divider } = design
  const x = rect.x + inset, y = rect.y + inset
  const width = rect.width - 2 * inset
  const paneWidth = (width - (columns - 1) * divider) / columns
  const paneHeight = (rect.height - 2 * inset - (rows - 1) * divider) / rows
  const panes: WindowRect[] = []
  const dividers: (WindowRect & { axis: 'x' | 'y' })[] = []
  for (let row = 0; row < rows; row++) {
    const top = y + row * (paneHeight + divider)
    for (let column = 0; column < columns; column++) {
      const left = x + column * (paneWidth + divider)
      panes.push({ x: left, y: top, width: paneWidth, height: paneHeight })
      if (column < columns - 1) dividers.push({ x: left + paneWidth, y: top, width: divider, height: paneHeight, axis: 'x' })
    }
    if (row < rows - 1) dividers.push({ x, y: top + paneHeight, width, height: divider, axis: 'y' })
  }
  return { panes, dividers }
}

export function createWindowDesign(): WindowDesign {
  return { version: 1, width: 1.2, height: 1.2, depth: 0.08, frame: 0.06, divider: 0.05,
    color: '#f4f3ee', layout: fixedPane() }
}

export function getSlidingSashLayout(design: WindowDesign) {
  const rail = Math.min(.045, design.frame)
  const clearance = .003
  const inset = design.frame + clearance
  const height = design.height - 2 * inset
  const upper = { x: inset, y: inset, width: design.width - 2 * inset, height: (height + rail) / 2 }
  const travel = (height - rail) / 2
  return { rail, upper, lower: { ...upper, y: inset + travel }, travel }
}

export function getBayWindowLayout(design: WindowDesign) {
  const projection = design.bayProjection ?? bayProjectionRange.default
  const shoulder = Math.min(projection, design.width / 4)
  const wingWidth = Math.hypot(shoulder, projection)
  const frontWidth = design.width - 2 * shoulder
  // Preview dimensions describe the glazing assembly. Add masonry along each face
  // so a short nominal wing can still preview a bay intended for much longer walls.
  const outerGap = isFittedBayWindow(design) ? design.bayEdgeDistance ?? defaultBayEdgeDistance : 0
  const cornerGap = hasJoinedBayCorners(design) ? 0 : outerGap
  const wingScale = wingWidth > 0 ? 1 + (outerGap + cornerGap) / wingWidth : 1
  const cornerX = frontWidth / 2 + cornerGap
  const half = cornerX + shoulder * wingScale
  const wallProjection = projection * wingScale
  const outline = [
    { x: -half, z: 0 }, { x: -cornerX, z: wallProjection },
    { x: cornerX, z: wallProjection }, { x: half, z: 0 },
  ]
  const faces = bayPaneGroups.map((face, index) => {
    const start = outline[index], end = outline[index + 1]
    const length = Math.hypot(end.x - start.x, end.z - start.z)
    const dx = length > 0 ? (end.x - start.x) / length : 0, dz = length > 0 ? (end.z - start.z) / length : 0
    const startGap = face === 'left' ? outerGap : cornerGap
    const endGap = face === 'right' ? outerGap : cornerGap
    return { face, start: { x: start.x + dx * startGap, z: start.z + dz * startGap },
      end: { x: end.x - dx * endGap, z: end.z - dz * endGap } }
  })
  return {
    projection, shoulder, wingWidth, frontWidth, outline, faces, wallWidth: 2 * half, wallProjection,
  }
}

export function isFittedBayWindow(design?: WindowDesign) {
  return design?.style === 'bay' && design.bayInstallation === 'in-walls'
}

export function getWindowCill(design: WindowDesign) {
  if (design.stoneLedge) return null
  if (design.cill !== undefined) return design.cill
  return design.bifold ? null : defaultWindowCill
}

export function hasJoinedBayCorners(design: WindowDesign) {
  return isFittedBayWindow(design) && design.joinBayCorners !== false
}

export function getWindowMitredX(design: WindowDesign, x: number, z: number) {
  const { left = 0, right = 0 } = design.frameMitres ?? {}
  const fraction = x / design.width + .5
  return x + (z - design.depth / 2) * (left * (1 - fraction) + right * fraction)
}

/** Plan corners in frame coordinates, from the back left around the outside nose. */
export function stoneLedgeFootprint(width: number, depth: number, ledge: StoneLedge, mitres?: WindowDesign['frameMitres']) {
  const nose = depth + WINDOW_WALL_FACE_INSET_METERS + ledge.projection
  const left = (z: number) => -width / 2 - ledge.left + (mitres?.left ?? 0) * (z - depth / 2)
  const right = (z: number) => width / 2 + ledge.right + (mitres?.right ?? 0) * (z - depth / 2)
  return [{ x: left(0), z: 0 }, { x: left(nose), z: nose }, { x: right(nose), z: nose }, { x: right(0), z: 0 }]
}

export function windowStoneFootprints(design: WindowDesign) {
  const ledge = design.stoneLedge
  if (!ledge) return []
  if (design.style !== 'bay') return [stoneLedgeFootprint(design.width, design.depth, ledge, design.frameMitres)]
  const { faces } = getBayWindowLayout(design)
  const joined = !isFittedBayWindow(design) || hasJoinedBayCorners(design)
  const angles = faces.map(({ start, end }) => Math.atan2(end.z - start.z, end.x - start.x))
  const pieces = faces.map(({ start, end }, i) => {
    const angle = angles[i], cos = Math.cos(angle), sin = Math.sin(angle)
    const mitres = joined ? { left: i ? Math.tan((angle - angles[i - 1]) / 2) : 0,
      right: i < 2 ? Math.tan((angle - angles[i + 1]) / 2) : 0 } : undefined
    const ends = { ...ledge, left: !joined || i === 0 ? ledge.left : 0, right: !joined || i === 2 ? ledge.right : 0 }
    return stoneLedgeFootprint(Math.hypot(end.x - start.x, end.z - start.z), design.depth, ends, mitres).map(({ x, z }) => ({
      x: (start.x + end.x) / 2 + x * cos - (z - design.depth / 2) * sin,
      z: (start.z + end.z + design.depth) / 2 + x * sin + (z - design.depth / 2) * cos,
    }))
  })
  // A projecting bay has one solid slab reaching back to the supporting wall.
  return isFittedBayWindow(design) ? pieces : [[pieces[0][0], pieces[0][1], pieces[0][2], pieces[1][2], pieces[2][2], pieces[2][3]]]
}

/** Build one ordinary wall-mounted window from a bay face and its glazing grid. */
export function getBayFaceDesign(design: WindowDesign, face: BayWindowFace, width: number): WindowDesign {
  const { rows, columns } = getWindowPaneGrid(design, face)
  function splitEvenly(axis: 'x' | 'y', count: number, span: number, divider: number,
    child: (span: number) => WindowSection, frameDivider?: true): WindowSection {
    if (count === 1) return child(span)
    const cell = (span - (count - 1) * divider) / count
    const firstCount = Math.floor(count / 2)
    const firstSpan = firstCount * (cell + divider) - divider
    return { kind: 'split', axis, ratio: firstSpan / (span - divider),
      ...(frameDivider && { frameDivider, dividerWidth: divider }),
      children: [splitEvenly(axis, firstCount, firstSpan, divider, child, frameDivider),
        splitEvenly(axis, count - firstCount, span - firstSpan - divider, divider, child, frameDivider)] }
  }
  const sashInset = 2 * (rebatedSash.gap + rebatedSash.width)
  const grille = (span: number) => splitEvenly('y', rows, design.height - 2 * design.frame - sashInset, design.divider,
    () => splitEvenly('x', columns, span - sashInset, design.divider, fixedPane))
  const sections = face === 'centre' ? design.bayCentreSections ?? 1 : 1
  const count = Number.isInteger(sections) && sections >= 1 && sections <= maxBayCentreSections ? sections : 1
  return { version: 1, width, height: design.height, depth: design.depth, frame: design.frame, divider: design.divider,
    color: design.color, frameMaterialId: design.frameMaterialId, frameDetail: design.frameDetail, separatorDetail: design.separatorDetail, rebatedSashes: true,
    frameTextureScale: design.frameTextureScale, insideFinish: design.insideFinish, internalSill: design.internalSill,
    stoneLedge: design.stoneLedge && { ...design.stoneLedge,
      left: face !== 'left' && hasJoinedBayCorners(design) ? 0 : design.stoneLedge.left,
      right: face !== 'right' && hasJoinedBayCorners(design) ? 0 : design.stoneLedge.right },
    cill: design.cill, layout: splitEvenly('x', count, width - 2 * design.frame, design.frame, grille, true) }
}

export function scaleWindowDesign(design: WindowDesign, x: number, y: number, z: number): WindowDesign {
  return { ...design, width: design.width * x, height: design.height * y, depth: design.depth * z,
    ...(design.style === 'bay' && { bayProjection: (design.bayProjection ?? bayProjectionRange.default) * z }) }
}

function hasOpeningAtEdge(section: WindowSection, axis: 'x' | 'y', edge: 0 | 1): boolean {
  if (section.kind === 'pane') return section.opening !== 'fixed'
  if (section.axis === axis) return hasOpeningAtEdge(section.children[edge], axis, edge)
  return section.children.some(child => hasOpeningAtEdge(child, axis, edge))
}

export function getWindowLayout(design: WindowDesign) {
  const layout = layoutWindowSections(design, true)
  // Compact saved windows may only have room for their original separator widths.
  if ((design.style === 'flush-casement' || isLippedCasement(design)) && !layout.panes.every(paneFits)) return layoutWindowSections(design, false)
  return layout
}

function layoutWindowSections(design: WindowDesign, widenTransoms: boolean) {
  const panes: WindowCell[] = []
  const dividers: (WindowCell & { dividerWidth: number; sashSupport: boolean })[] = []
  const sashes: (WindowRect & { path: string })[] = []
  const inset = (rect: WindowRect, amount: number) => ({ x: rect.x + amount, y: rect.y + amount,
    width: rect.width - 2 * amount, height: rect.height - 2 * amount })
  function visit(section: WindowSection, rect: WindowRect, path: string, depth: number, insideSash = false) {
    if (depth > 12) return // An invalid draft is reported by validation, without crashing its preview.
    const frameDivider = section.kind === 'split' && section.frameDivider
    if (design.rebatedSashes && !insideSash && !frameDivider) {
      const sash = inset(rect, rebatedSash.gap)
      sashes.push({ ...sash, path })
      rect = inset(sash, rebatedSash.width)
      insideSash = true
    }
    if (section.kind === 'pane') { panes.push({ ...rect, path, section }); return }
    const horizontal = section.axis === 'x'
    const sashSupport = (design.style === 'flush-casement' || isLippedCasement(design)) &&
      (hasOpeningAtEdge(section.children[0], section.axis, 1) || hasOpeningAtEdge(section.children[1], section.axis, 0))
    const dividerWidth = section.dividerWidth ?? (widenTransoms && sashSupport && section.axis === 'y'
      ? Math.max(design.frame, design.divider) : design.divider)
    const span = (horizontal ? rect.width : rect.height) - dividerWidth
    const first = section.fixedFirst ?? span * section.ratio
    const second = span - first
    dividers.push({ ...rect, path, section, bounds: rect, dividerWidth, sashSupport,
      x: rect.x + (horizontal ? first : 0), y: rect.y + (horizontal ? 0 : first),
      width: horizontal ? dividerWidth : rect.width, height: horizontal ? rect.height : dividerWidth })
    visit(section.children[0], { ...rect, width: horizontal ? first : rect.width,
      height: horizontal ? rect.height : first }, `${path}.0`, depth + 1, insideSash)
    visit(section.children[1], { x: rect.x + (horizontal ? first + dividerWidth : 0),
      y: rect.y + (horizontal ? 0 : first + dividerWidth),
      width: horizontal ? second : rect.width, height: horizontal ? rect.height : second }, `${path}.1`, depth + 1, insideSash)
  }
  visit(design.layout, { x: design.frame, y: design.frame,
    width: design.width - 2 * design.frame, height: design.height - 2 * design.frame }, 'r', 0)
  return { panes, dividers, sashes }
}

export function updateWindowSection(layout: WindowSection, path: string,
  update: (section: WindowSection) => WindowSection): WindowSection {
  const indices = path.split('.').slice(1).map(Number)
  function visit(section: WindowSection, level: number): WindowSection {
    if (level === indices.length) return update(section)
    if (section.kind !== 'split') return section
    return { ...section, children: section.children.map((child, i) => i === indices[level]
      ? visit(child, level + 1) : child) as [WindowSection, WindowSection] }
  }
  return visit(layout, 0)
}

export function withTopOpenings(design: WindowDesign, panes = getWindowLayout(design).panes): WindowDesign | null {
  const top = Math.min(...panes.map(pane => pane.y))
  let layout = design.layout
  for (const pane of panes) {
    if (Math.abs(pane.y - top) > 1e-8 || pane.height - .3 - design.divider < .1 - 1e-8) continue
    layout = updateWindowSection(layout, pane.path, section => ({
      kind: 'split', axis: 'y', ratio: .3 / (pane.height - design.divider), fixedFirst: .3,
      children: [{ kind: 'pane', opening: 'top' }, section],
    }))
  }
  const next = { ...design, layout }
  return layout !== design.layout && !validateWindowDesign(next) ? next : null
}

export function windowPreset(design: WindowDesign, count: number): WindowSection {
  function columns(n: number, width: number): WindowSection {
    if (n === 1) return fixedPane()
    const paneWidth = (width - (n - 1) * design.divider) / n
    return { kind: 'split', axis: 'x', ratio: paneWidth / (width - design.divider),
      children: [fixedPane(), columns(n - 1, width - paneWidth - design.divider)] }
  }
  return columns(Math.max(1, Math.min(design.bifold ? 8 : 4, Math.round(count))), design.width - 2 * design.frame)
}

export function validateWindowDesign(value: unknown): string | null {
  if (!value || typeof value !== 'object') return 'The window design is missing.'
  const d = value as WindowDesign
  if (d.version !== 1) return 'Unsupported window design version.'
  if (d.bifold !== undefined && d.bifold !== true) return 'Choose a valid glazed opening type.'
  if (d.style !== undefined && (!Object.hasOwn(windowStyles, d.style) || d.bifold)) return 'Choose a valid window style.'
  if (d.bayInstallation !== undefined && d.bayInstallation !== 'in-walls' && d.bayInstallation !== 'projecting') return 'Choose a valid bay installation.'
  if (d.bayCentreSections !== undefined && (!Number.isInteger(d.bayCentreSections) ||
    d.bayCentreSections < 1 || d.bayCentreSections > maxBayCentreSections)) return `Choose 1–${maxBayCentreSections} centre frames.`
  if (d.rebatedSashes !== undefined && d.rebatedSashes !== true) return 'Choose a valid sash frame.'
  if (d.cill != null && (!Number.isFinite(d.cill.projection) || d.cill.projection <= 0 ||
    !['simple', 'detailed'].includes(d.cill.detail))) return 'Choose a cill profile and enter a positive projection.'
  if (d.joinBayCorners !== undefined && typeof d.joinBayCorners !== 'boolean') return 'Choose a valid bay corner option.'
  if (d.bayEdgeDistance !== undefined && (!Number.isFinite(d.bayEdgeDistance) || d.bayEdgeDistance < 0)) return 'Enter a corner-to-frame distance of zero or more.'
  if (d.baySillHeight !== undefined && (!Number.isFinite(d.baySillHeight) || d.baySillHeight < .15)) return 'The bay sill height must be at least 150 mm.'
  if (d.frameMitres !== undefined && (!d.frameMitres || typeof d.frameMitres !== 'object' ||
    Object.values(d.frameMitres).some(slope => !Number.isFinite(slope) || Math.abs(slope) > 4))) return 'The window frame corners are invalid.'
  for (const key of ['width', 'height', 'depth', 'frame', 'divider'] as const) {
    if (!Number.isFinite(d[key]) || d[key] <= 0) return 'Enter positive dimensions for the window and frame.'
  }
  if (d.width < 0.3 || d.height < 0.3 || d.width > 10 || d.height > 10) return 'Window width and height must be between 300 and 10,000 mm.'
  if (d.frame < 0.02 || d.frame > 0.2 || d.divider < 0.02 || d.divider > 0.2 || d.depth < 0.03 || d.depth > 0.5) return 'Frame and divider widths must be 20–200 mm; depth must be 30–500 mm.'
  if (!/^#[0-9a-f]{6}$/i.test(d.color)) return 'Choose a frame colour.'
  if (d.frameMaterialId !== undefined && (typeof d.frameMaterialId !== 'string' || !d.frameMaterialId.trim())) return 'Choose a valid paintwork material.'
  if (d.stoneLedge !== undefined && (!d.stoneLedge ||
    ![d.stoneLedge.thickness, d.stoneLedge.projection].every(v => Number.isFinite(v) && v > 0) ||
    ![d.stoneLedge.left, d.stoneLedge.right].every(v => Number.isFinite(v) && v >= 0))) return 'Enter a positive ledge thickness and projection, and an extension of zero or more on each side.'
  for (const finish of [d.insideFinish, d.internalSill ?? undefined, d.stoneLedge]) {
    if (finish !== undefined && (!finish || !/^#[0-9a-f]{6}$/i.test(finish.color) ||
      (finish.materialId !== undefined && (typeof finish.materialId !== 'string' || !finish.materialId.trim())))) return 'Choose a valid window finish.'
  }
  if (d.internalSill && (!Number.isFinite(d.internalSill.projection) || d.internalSill.projection <= 0)) return 'Enter a positive internal sill projection.'
  if ([d.frameTextureScale, d.insideFinish?.textureScale, d.internalSill?.textureScale, d.stoneLedge?.textureScale].some(scale =>
    scale !== undefined && (!Number.isFinite(scale) || scale < MIN_OBJECT_TEXTURE_SCALE))) return `Texture scale must be at least ${MIN_OBJECT_TEXTURE_SCALE}.`
  if ([d.frameDetail, d.separatorDetail].some(detail => detail !== undefined && detail !== 'simple' && detail !== 'detailed')) {
    return 'Choose Simple or Detailed for the frame and separators.'
  }
  if (d.paneGrids !== undefined) {
    const groups: readonly string[] = [...sashPaneGroups, ...bayPaneGroups]
    if (!d.paneGrids || typeof d.paneGrids !== 'object' || Array.isArray(d.paneGrids) ||
      Object.entries(d.paneGrids).some(([group, grid]) => !groups.includes(group) ||
        !grid || !validPaneGridCount(grid.columns) || !validPaneGridCount(grid.rows))) {
      return `Choose between 1 and ${maxWindowPaneGridCount} rows and columns for each pane layout.`
    }
  }
  let count = 0
  let invalidDividerWidth = false
  function check(s: WindowSection, depth: number): boolean {
    if (!s || depth > 12 || ++count > 2 * maxBayCentreSections * maxWindowPaneGridCount ** 2 - 1) return false
    if (s.kind === 'pane') return ['fixed', 'top', 'left', 'right'].includes(s.opening)
    if (s.frameDivider !== undefined && (s.frameDivider !== true || s.axis !== 'x')) return false
    if (s.dividerWidth !== undefined && (!Number.isFinite(s.dividerWidth) || s.dividerWidth < 0.02 || s.dividerWidth > 0.2)) {
      invalidDividerWidth = true
      return false
    }
    return s.kind === 'split' && ['x', 'y'].includes(s.axis) && Number.isFinite(s.ratio) && s.ratio > 0 && s.ratio < 1 &&
      (s.fixedFirst === undefined || (Number.isFinite(s.fixedFirst) && s.fixedFirst > 0)) &&
      Array.isArray(s.children) && s.children.length === 2 && s.children.every(c => check(c, depth + 1))
  }
  if (!check(d.layout, 0)) return invalidDividerWidth ? 'Individual divider widths must be between 20 and 200 mm.' : 'The pane layout is invalid or has too many splits.'
  if (d.style === 'sash') {
    const sash = getSlidingSashLayout(d)
    const fits = sashPaneGroups.every(group => getWindowPaneGridLayout(d, group, sash[group], sash.rail).panes.every(paneFits))
    return fits ? null : 'Each sash needs at least 100 mm of width and height per pane. Use fewer panes, reduce the frame or separator width, or enlarge the window.'
  }
  if (d.style === 'bay') {
    const { projection, wingWidth, frontWidth } = getBayWindowLayout(d)
    if (!Number.isFinite(projection) || projection < bayProjectionRange.min || projection > bayProjectionRange.max) {
      return 'Bay projection must be between 150 and 1200 mm.'
    }
    const fits = bayPaneGroups.every(group => {
      const width = group === 'centre' ? frontWidth : wingWidth
      return isFittedBayWindow(d) ? !validateWindowDesign(getBayFaceDesign(d, group, width)) : getWindowPaneGridLayout(d, group, {
        x: 0, y: 0, width, height: d.height,
      }, d.frame).panes.every(paneFits)
    })
    return fits ? null : 'Each bay pane needs at least 100 mm of width and height. Use fewer panes, reduce the frame or separator width, or enlarge the bay.'
  }
  const { panes } = getWindowLayout(d)
  if (!panes.every(paneFits)) return 'Each pane needs at least 100 mm of width and height. Move a divider, remove a split, or enlarge the window.'
  return null
}

function paneFits(pane: WindowRect) {
  return pane.width >= .1 - 1e-8 && pane.height >= .1 - 1e-8
}

export function windowThumbnail(design: WindowDesign) {
  const rect = (r: WindowRect, fill: string) => `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" fill="${fill}"/>`
  const layout = design.style === 'sash' ? (() => {
    const sash = getSlidingSashLayout(design)
    return { panes: sashPaneGroups.flatMap(group => getWindowPaneGridLayout(design, group, sash[group], sash.rail).panes), dividers: [] }
  })() : design.style === 'bay' ? { panes: getBayElevationPanes(design), dividers: [] } : getWindowLayout(design)
  const bay = isFittedBayWindow(design) ? getBayWindowLayout(design) : null
  const width = bay?.wallWidth ?? design.width
  const frames = bay ? bay.faces.map(({ start, end }) => ({ x: start.x + width / 2, width: end.x - start.x })) : [{ x: 0, width }]
  const ledges = windowStoneFootprints(design).map(points => {
    const xs = points.map(point => point.x + width / 2)
    return { x: Math.min(...xs), y: design.height, width: Math.max(...xs) - Math.min(...xs), height: design.stoneLedge!.thickness }
  })
  const left = Math.min(0, ...ledges.map(r => r.x)), right = Math.max(width, ...ledges.map(r => r.x + r.width))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} 0 ${right-left} ${design.height + (design.stoneLedge?.thickness ?? 0)}">${frames.map(f => rect({...f,y:0,height:design.height}, design.color)).join('')}${layout.panes.map(p => rect(p, '#a8cfdf')).join('')}${layout.dividers.map(p => rect(p, design.color)).join('')}${ledges.map(r => rect(r, design.stoneLedge!.color)).join('')}</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

export function getBayElevationPanes(design: WindowDesign) {
  const { shoulder, wingWidth, frontWidth, faces, wallWidth } = getBayWindowLayout(design)
  return faces.flatMap(({ face: group, start }) => {
    const x = start.x + wallWidth / 2
    const width = group === 'centre' ? frontWidth : wingWidth
    const scale = group === 'centre' ? 1 : shoulder / wingWidth
    const { panes } = isFittedBayWindow(design) ? getWindowLayout(getBayFaceDesign(design, group, width))
      : getWindowPaneGridLayout(design, group, { x: 0, y: 0, width, height: design.height }, design.frame)
    return panes.map(pane => ({ x: x + pane.x * scale, y: pane.y, width: pane.width * scale, height: pane.height, face: group }))
  })
}

export function windowDefinition(id: string, name: string, design: WindowDesign): ModelDefinition {
  const error = validateWindowDesign(design)
  if (error) throw new Error(error)
  const mount = design.bifold ? 'patio-door' : 'window'
  const sill = getWindowCill(design)?.projection ?? 0
  const lip = isLippedCasement(design) && getWindowLayout(design).panes.some(p => p.section.kind === 'pane' && p.section.opening !== 'fixed')
    ? casementLip.projection : 0
  const { left = 0, right = 0 } = design.frameMitres ?? {}
  const halfDepth = design.depth / 2
  const backDepth = getInternalSillDepth(design)
  const bay = design.style === 'bay' ? getBayWindowLayout(design) : null
  const boundsWidth = bay?.wallWidth ?? design.width
  const wingOverhang = bay && sill ? (halfDepth + sill) * bay.projection / bay.wingWidth : 0
  const ledge = windowStoneFootprints(design).flat()
  return { id, name: name.trim() || (design.bifold ? 'Glazed bifold door' : 'Custom window'),
    category: design.bifold ? 'My doors' : 'My windows', objectType: mount,
    wallMount: mount, shape: 'box', color: design.color, width: design.width,
    height: design.height, depth: design.depth, windowDesign: structuredClone(design),
    localBounds: { minX: Math.min(-boundsWidth / 2 + Math.min(-wingOverhang, -(halfDepth + backDepth) * left, (halfDepth + sill) * left), ...ledge.map(p => p.x)),
      maxX: Math.max(boundsWidth / 2 + Math.max(wingOverhang, -(halfDepth + backDepth) * right, (halfDepth + sill) * right), ...ledge.map(p => p.x)),
      minZ: Math.min(backDepth ? -backDepth : 0, ...ledge.map(p => p.z)), maxZ: Math.max(design.depth + (bay?.wallProjection ?? 0) + Math.max(sill, lip), ...ledge.map(p => p.z)) },
    previewUrl: windowThumbnail(design) }
}
