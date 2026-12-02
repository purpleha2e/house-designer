import { ObjectPreviewLighting } from './ObjectPreviewLighting'
import { useEffect, useRef, useState } from 'react'
import { BuilderSaveActions } from './ObjectBuilder'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import type { ModelDefinition } from '../models/modelLibrary'
import { bayPaneGroups, bayProjectionRange, createWindowDesign, defaultBayEdgeDistance, fixedPane, getBayElevationPanes, getBayWindowLayout, getSlidingSashLayout,
  defaultInternalSillProjection, defaultWindowCill, getWindowCill, getWindowInternalSill, getWindowLayout, getWindowPaneGrid, getWindowPaneGridLayout, hasJoinedBayCorners, isFittedBayWindow, maxBayCentreSections,
  maxWindowPaneGridCount, sashPaneGroups,
  updateWindowSection, validateWindowDesign, windowPreset, windowStyles, withTopOpenings,
  type WindowDesign, type WindowDetail, type WindowFinish, type WindowOpening, type WindowPaneGroup, type WindowSection, type WindowStyle } from '../windowDesign'
import { downloadWindowGlb, windowDefinition } from '../windowLibrary'
import { WindowContent } from './ThreeDView'
import { MaterialChoice } from './MaterialChoice'
import { StoneLedgeFields } from './StoneLedgeFields'
import { windowStoneFootprints } from '../windowDesign'
import type { SurfaceMaterialProduct } from '../types'
import { PbrEnvironmentProvider } from './PbrEnvironment'
import './WindowBuilder.css'

const paneGroupLabels: Record<WindowPaneGroup, string> = {
  upper: 'Upper sash', lower: 'Lower sash', left: 'Left face', centre: 'Centre face', right: 'Right face',
}
const paneCounts = Array.from({ length: maxWindowPaneGridCount }, (_, index) => index + 1)

function FinishFields({ label, colourLabel, finish, materials, onChange }: {
  label: string; colourLabel: string; finish: WindowFinish; materials: SurfaceMaterialProduct[]; onChange: (finish: WindowFinish) => void
}) {
  return <>
    <MaterialChoice label={label} value={finish.materialId ?? ''} materials={materials}
      scaleOnly textureTransform={finish} onTextureChange={(_, textureScale) => onChange({ ...finish, textureScale })}
      original={{ label: 'Flat colour', color: finish.color }} onChange={id => onChange({ ...finish, materialId: id || undefined })} />
    {!finish.materialId && <label>{colourLabel}<input type="color" value={finish.color} onChange={e => onChange({ ...finish, color: e.target.value })} /></label>}
  </>
}

export function WindowBuilder({ definition, instanceCount, materials, onClose, onSave }: {
  definition: ModelDefinition | null; instanceCount: number; materials: SurfaceMaterialProduct[]; onClose: () => void;
  onSave: (definition: ModelDefinition, place: boolean) => Promise<void>
}) {
  const [design, setDesign] = useState<WindowDesign>(() => structuredClone(definition?.windowDesign ?? {
    ...createWindowDesign(), style: 'casement', layout: { kind: 'pane', opening: 'left' },
  }))
  const [name, setName] = useState(definition?.name ?? 'My window')
  const [selected, setSelected] = useState('r')
  const [view, setView] = useState<'2d' | '3d'>('2d')
  const [sashOpening, setSashOpening] = useState(0)
  const [previewCamera, setPreviewCamera] = useState<{ position: [number, number, number]; fov: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [past, setPast] = useState<WindowDesign[]>([])
  const svgRef = useRef<SVGSVGElement>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const dragRef = useRef<{ path: string; start: WindowDesign } | null>(null)
  const validation = validateWindowDesign(design)
  const layout = getWindowLayout(design)
  const sash = design.style === 'sash' ? getSlidingSashLayout(design) : null
  const bay = design.style === 'bay' ? getBayWindowLayout(design) : null
  const fittedBay = isFittedBayWindow(design)
  const cill = getWindowCill(design)
  const internalSill = getWindowInternalSill(design)
  const outsideFinish = { color: design.color, materialId: design.frameMaterialId, textureScale: design.frameTextureScale }
  const paintColour = materials.find(material => material.id === design.frameMaterialId)?.pbr.baseColor ?? design.color
  const paneGroups = sash ? sashPaneGroups : bay ? bayPaneGroups : []
  const paneCount = paneGroups.length ? paneGroups.reduce((count, group) => {
    const { columns, rows } = getWindowPaneGrid(design, group)
    return count + columns * rows * (fittedBay && group === 'centre' ? design.bayCentreSections ?? 1 : 1)
  }, 0) : layout.panes.length
  const selectedPane = layout.panes.find(p => p.path === selected)
  const selectedDivider = layout.dividers.find(p => p.path === selected)
  const update = (next: WindowDesign) => { setPast(p => [...p.slice(-39), design]); setDesign(next); setError('') }
  const sectionUpdate = (callback: (s: WindowSection) => WindowSection) => update({ ...design,
    layout: updateWindowSection(design.layout, selected, callback) })
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const initialFocus = dialogRef.current?.querySelector<HTMLButtonElement>('[data-default-save]:enabled') ?? dialogRef.current
    initialFocus?.focus()
    return () => previous?.focus()
  }, [])
  const commit = async (copy: boolean, place: boolean) => {
    if (validation || !name.trim()) return
    setBusy(true); setError('')
    try {
      const id = !copy && definition ? definition.id : `custom-window-${crypto.randomUUID()}`
      await onSave(windowDefinition(id, copy ? `${name} copy` : name, design), place)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save the window.'); setBusy(false) }
  }
  const split = (axis: 'x' | 'y') => sectionUpdate(s => ({ kind: 'split', axis, ratio: 0.5, children: [s, fixedPane()] }))
  const topLights = !validation && !paneGroups.length && layout.panes.length <= 16 ? withTopOpenings(design, layout.panes) : null
  const changeDividerSize = (size: number, fixed?: boolean) => {
    if (!selectedDivider || selectedDivider.section.kind !== 'split' || !selectedDivider.bounds) return
    const s = selectedDivider.section, b = selectedDivider.bounds
    const span = (s.axis === 'x' ? b.width : b.height) - selectedDivider.dividerWidth
    sectionUpdate(() => ({ ...s, ratio: Math.max(0.001, Math.min(0.999, size/span)),
      fixedFirst: (fixed ?? s.fixedFirst !== undefined) ? size : undefined }))
  }
  const dividerFirstSize = selectedDivider && selectedDivider.bounds && selectedDivider.section.kind === 'split'
    ? selectedDivider.section.fixedFirst ?? ((selectedDivider.section.axis === 'x' ? selectedDivider.bounds.width : selectedDivider.bounds.height)-selectedDivider.dividerWidth)*selectedDivider.section.ratio : 0
  const previewWidth = bay?.wallWidth ?? design.width
  const elevationFrames = fittedBay && bay ? bay.faces.map(({ start, end }) => ({
    x: start.x + previewWidth / 2, width: end.x - start.x,
  })) : [{ x: 0, width: Math.max(design.width, .01) }]
  const extent = Math.max(previewWidth, design.height, 0.3)
  const ledgeSpans = !validation ? windowStoneFootprints(design).map(points => {
    const ends = points.map(p => p.x + previewWidth / 2)
    return { left: Math.min(...ends), right: Math.max(...ends) }
  }) : []
  const pad = Math.max(extent * .13, (design.stoneLedge?.thickness ?? 0) * 1.1,
    ...ledgeSpans.map(span => Math.max(-span.left, span.right - previewWidth) * 1.1))
  const changeStyle = (style: WindowStyle) => {
    dragRef.current = null
    setSelected('r')
    setSashOpening(0)
    const newBay = style === 'bay' && !design.bayInstallation && definition?.windowDesign?.style !== 'bay'
    const grid = { columns: 2, rows: 2 }
    update({ ...design, style, ...(newBay && {
      bayInstallation: 'in-walls', width: Math.max(design.width, 2.6), divider: .02, bayCentreSections: 3,
      paneGrids: { left: grid, centre: grid, right: grid, ...design.paneGrids }, frameDetail: design.frameDetail ?? 'detailed',
    }) })
  }
  return <div className="modal-backdrop window-builder-backdrop">
    <section className="window-builder window-variety-editor" role="dialog" aria-modal="true" aria-labelledby="window-builder-title" tabIndex={-1} ref={dialogRef}
      onKeyDown={e => {
        if (!e.currentTarget.contains(e.target as Node)) return
        if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose() }
        if (e.key === 'Tab') {
          const items = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]') ?? [])
          const first = items[0], last = items.at(-1)
          if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { e.preventDefault(); last?.focus() }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus() }
        }
        e.stopPropagation()
      }}>
      <header><div><span className="window-builder-eyebrow">{design.bifold ? 'MY DOORS' : 'MY WINDOWS'}</span>
        <h2 id="window-builder-title">{design.bifold ? 'Edit bifold door' : definition ? 'Edit window variety' : 'Build a window'}</h2>
        <p>{definition ? `Saving updates ${instanceCount} placed ${instanceCount === 1 ? 'window' : 'windows'} of this variety across all floors.` : 'Design a reusable window, then place it anywhere in your house.'}</p></div>
        <button type="button" aria-label="Close window builder" onClick={onClose} disabled={busy}>×</button></header>
      <div className="window-builder-body" inert={busy}>
        <div className="window-builder-centre">
          <nav aria-label="Window preview"><button type="button" aria-pressed={view==='2d'} onClick={() => setView('2d')}>2D layout</button>
            <button type="button" aria-pressed={view==='3d'} onClick={() => {
              setPreviewCamera(current => current ?? { position: [extent * 1.15, extent * 0.8, extent * 1.65], fov: 42 })
              setView('3d')
            }} disabled={!!validation}>3D preview</button></nav>
          <div className="window-builder-preview">
          {view === '2d' && <svg ref={svgRef} aria-label="Window front view, viewed from outside" viewBox={`${-pad} ${-pad} ${previewWidth+pad*2} ${design.height+pad*2}`}
            onPointerMove={e => {
              const drag = dragRef.current, svg = svgRef.current
              if (!drag || !svg) return
              const matrix = svg.getScreenCTM(); if (!matrix) return
              const point = new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse())
              const divider = getWindowLayout(drag.start).dividers.find(d => d.path===drag.path)!
              const s = divider.section, b = divider.bounds!
              if (s.kind !== 'split') return
              const dividerWidth = divider.dividerWidth
              const span = (s.axis==='x'?b.width:b.height)-dividerWidth
              const size = Math.max(0.1, Math.min(span-0.1, (s.axis==='x'?point.x-b.x:point.y-b.y)-dividerWidth/2))
              const next = { ...design, layout: updateWindowSection(design.layout,drag.path,() => ({...s,ratio:size/span,fixedFirst:s.fixedFirst===undefined?undefined:size})) }
              if (!validateWindowDesign(next)) setDesign(next)
            }} onPointerUp={() => { const start = dragRef.current?.start; if (start) setPast(p => [...p.slice(-39),start]); dragRef.current=null }}
            onPointerCancel={() => { if(dragRef.current) setDesign(dragRef.current.start); dragRef.current=null }}>
            {elevationFrames.map((frame, i) => <rect key={i} {...frame} height={Math.max(design.height,0.01)} fill={paintColour} stroke="#657382" strokeWidth={extent*0.003}/>)}
            {sash && !validation && <>
              <rect x={design.frame} y={design.frame} width={design.width - 2 * design.frame}
                height={design.height - 2 * design.frame} fill="#f3f7fa" />
              {(['lower', 'upper'] as const).map(group => <g key={group} transform={group === 'lower' ? `translate(0 ${-sash.travel * sashOpening})` : undefined}>
                <rect {...sash[group]} fill={paintColour} stroke="#657587" strokeWidth={extent * .002} />
                {getWindowPaneGridLayout(design, group, sash[group], sash.rail).panes.map((pane, index) =>
                  <rect key={index} {...pane} fill="#d0e7ee" />)}
              </g>)}
            </>}
            {bay && !validation && getBayElevationPanes(design).map(({ face, ...pane }, index) =>
              <rect key={index} {...pane} fill={face === 'centre' ? '#d0e7ee' : '#b4ced8'} stroke="#657587" strokeWidth={extent * .002} />)}
            {!sash && !bay && <>
            {layout.panes.filter(p => p.width > 0 && p.height > 0).map((p,i) => <g key={p.path} role="button" tabIndex={0} aria-label={`Select pane ${i+1}`} onClick={() => setSelected(p.path)}
              onKeyDown={e => { if(e.key==='Enter'||e.key===' ') {e.preventDefault();setSelected(p.path)} }} className="window-builder-pane">
              <rect x={p.x} y={p.y} width={Math.max(0,p.width)} height={Math.max(0,p.height)} fill={selected===p.path?'#a1d5eb':'#d0e7ee'} stroke={selected===p.path?'#1475b4':'#7496a6'} strokeWidth={extent*0.003}/>
              {p.section.kind==='pane' && p.section.opening!=='fixed' ? <path fill="none" stroke="#4c7789" strokeWidth={extent*0.003} strokeDasharray={`${extent*0.012} ${extent*0.008}`}
                d={p.section.opening==='top' ? `M ${p.x} ${p.y} L ${p.x+p.width/2} ${p.y+p.height} L ${p.x+p.width} ${p.y}` : p.section.opening==='left' ? `M ${p.x} ${p.y} L ${p.x+p.width} ${p.y+p.height/2} L ${p.x} ${p.y+p.height}` : `M ${p.x+p.width} ${p.y} L ${p.x} ${p.y+p.height/2} L ${p.x+p.width} ${p.y+p.height}`} /> : null}
              <text x={p.x+p.width/2} y={p.y+p.height/2} textAnchor="middle" dominantBaseline="middle" fontSize={Math.min(extent*0.032,p.width*0.17,p.height*0.2)} fill="#2b5061">{p.section.kind==='pane'?({fixed:'Fixed',top:'Top hung',left:'Left hung',right:'Right hung'})[p.section.opening]:''}</text>
            </g>)}
            {layout.dividers.map((d,i) => <rect key={d.path} role="button" tabIndex={0} aria-label={`Select divider ${i+1}`} className={`window-builder-divider ${d.section.kind==='split'?d.section.axis:''}`}
              x={d.x} y={d.y} width={Math.max(d.width,0)} height={Math.max(d.height,0)} fill={selected===d.path?'#2a86b8':paintColour} stroke="#70808c" strokeWidth={extent*0.002}
              onKeyDown={e => {if(e.key==='Enter'||e.key===' ') {e.preventDefault();setSelected(d.path)}}}
              onPointerDown={e => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setSelected(d.path); dragRef.current={path:d.path,start:design} }} />)}
            </>}
            {cill && elevationFrames.map(({ x, width }, i) => <g key={i} pointerEvents="none" stroke="#70808c" strokeWidth={extent * .0015}>
              <rect x={x} y={design.height - .022} width={width} height={.022} fill={paintColour} />
              {cill.detail === 'detailed' && <line x1={x} x2={x + width} y1={design.height - .007} y2={design.height - .007} />}
            </g>)}
            {design.stoneLedge && ledgeSpans.map(({ left, right }, i) => <rect key={i} x={left} y={design.height}
              width={right - left} height={design.stoneLedge!.thickness} fill={design.stoneLedge!.color} />)}
            <text x={previewWidth/2} y={-pad*0.4} textAnchor="middle" fontSize={extent*0.035} fill="#536477">{Math.round(previewWidth*1000)} mm</text>
            <text transform={`translate(${-pad*0.4} ${design.height/2}) rotate(-90)`} textAnchor="middle" fontSize={extent*0.035} fill="#536477">{Math.round(design.height*1000)} mm</text>
          </svg>}
          {previewCamera && <Canvas shadows camera={previewCamera} frameloop="demand" style={{ display: view === '3d' && !validation ? 'block' : 'none' }}>
            <color attach="background" args={['#e8eef3']} /><ObjectPreviewLighting />
            <PbrEnvironmentProvider intensity={0.55}>
              {!validation && <group position={[0,-design.height/2,0]}><WindowContent design={design} sashOpening={sashOpening}/></group>}
            </PbrEnvironmentProvider><OrbitControls makeDefault />
          </Canvas>}
          {view === '3d' && validation && <p>Correct the dimensions to preview this window.</p>}
          </div><p className="window-builder-help">{sash || bay ? 'Viewed from outside' : 'Viewed from outside · Click a pane to edit it. Drag a divider to resize sections.'}</p>
        </div>
        <div className="window-builder-controls">
          <aside className="window-builder-settings">
            <label>Variety name<input value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>
            {!design.bifold && <label>Window style<select value={design.style ?? 'casement'} onChange={e => changeStyle(e.target.value as WindowStyle)}>
              {Object.entries(windowStyles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>}
            {bay && <label>Bay installation<select value={design.bayInstallation ?? 'projecting'}
              onChange={e => update({ ...design, bayInstallation: e.target.value as WindowDesign['bayInstallation'] })}>
              <option value="in-walls">Fit into three walls</option>
              <option value="projecting">Project from one wall</option>
            </select></label>}
            {fittedBay && <label className="window-builder-checkbox"><input type="checkbox" checked={hasJoinedBayCorners(design)}
              onChange={e => update({ ...design, joinBayCorners: e.target.checked })} />Join the windows at the corners</label>}
            {fittedBay && <label>Corner to frame (mm)<input type="number" min={0} step={1}
              value={Math.round((design.bayEdgeDistance ?? defaultBayEdgeDistance) * 1000)}
              onChange={e => update({ ...design, bayEdgeDistance: Number(e.target.value) / 1000 })} />
              <small>{hasJoinedBayCorners(design)
                ? 'Measured along each outside wall face from the side wall to the end of the frame.'
                : 'Measured along the outside wall face at both ends of each window.'}</small></label>}
            <h3>Overall dimensions</h3>
            <div className="window-builder-fields">{(['width', 'height', 'depth', 'frame', 'divider'] as const).map(key =>
              <label key={key}>{({width:fittedBay ? 'Preview glazing width' : 'Width',height:'Height',depth:'Frame depth',frame:'Frame width',divider:paneGroups.length ? 'Separator width' : 'Default divider width'})[key]} (mm)
                <input type="number" min={key==='width'||key==='height'?300:key==='depth'?30:20} max={key==='width'||key==='height'?10000:key==='depth'?500:200}
                  step={5} value={Math.round(design[key]*1000)} onChange={e => update({ ...design, [key]: Number(e.target.value)/1000 })} /></label>)}
              {bay && <label>{fittedBay ? 'Preview glazing projection' : 'Bay projection'} (mm)<input type="number" min={bayProjectionRange.min * 1000} max={bayProjectionRange.max * 1000}
                step={5} value={Math.round(bay.projection * 1000)} onChange={e => update({ ...design, bayProjection: Number(e.target.value) / 1000 })} /></label>}
              {fittedBay && <label>Sill height (mm)<input type="number" min={150} step={5}
                value={Math.round((design.baySillHeight ?? .9) * 1000)}
                onChange={e => update({ ...design, baySillHeight: Number(e.target.value) / 1000 })} /></label>}
            </div>
            <h3>Outside paintwork</h3>
            <FinishFields label="Paintwork" colourLabel="Frame colour" materials={materials}
              finish={outsideFinish}
              onChange={finish => update({ ...design, color: finish.color, frameMaterialId: finish.materialId, frameTextureScale: finish.textureScale })} />
            <h3>Inside paintwork</h3>
            <label className="window-builder-checkbox"><input type="checkbox" checked={!design.insideFinish}
              onChange={e => update({ ...design, insideFinish: e.target.checked ? undefined : outsideFinish })} />Match outside finish</label>
            {design.insideFinish && <FinishFields label="Inside paintwork" colourLabel="Inside frame colour" materials={materials}
              finish={design.insideFinish} onChange={insideFinish => update({ ...design, insideFinish })} />}
            <h3>Outside sill</h3>
            {!design.bifold && <StoneLedgeFields ledge={design.stoneLedge} materials={materials}
              onChange={stoneLedge => update({ ...design, stoneLedge })} />}
            {!design.stoneLedge && <>
            <label>Window cill<select value={cill?.detail ?? 'none'} onChange={e => update({ ...design,
              cill: e.target.value === 'none' ? null : { detail: e.target.value as WindowDetail, projection: cill?.projection ?? defaultWindowCill.projection },
            })}><option value="none">None</option><option value="simple">Simple</option><option value="detailed">Detailed</option></select></label>
            {cill && <label>Projection beyond frame (mm)<input type="number" min={1} step={1}
              value={Math.round(cill.projection * 1000)} onChange={e => update({ ...design,
                cill: { ...cill, projection: Number(e.target.value) / 1000 },
              })} /></label>}
            </>}
            <h3>Internal sill</h3>
            <label className="window-builder-checkbox"><input type="checkbox" checked={!!internalSill}
              onChange={e => update({ ...design, internalSill: e.target.checked ? {
                projection: defaultInternalSillProjection, ...(design.insideFinish ?? outsideFinish),
              } : null })} />Add internal sill</label>
            {internalSill && <>
              <label>Projection beyond inside wall (mm)<input type="number" min={1} step={1}
                value={Math.round(internalSill.projection * 1000)} onChange={e => update({ ...design,
                  internalSill: { ...internalSill, projection: Number(e.target.value) / 1000 } })} /></label>
              <FinishFields label="Internal sill" colourLabel="Internal sill colour" materials={materials} finish={internalSill}
                onChange={finish => update({ ...design, internalSill: { ...internalSill, ...finish } })} />
            </>}
            <h3>Profiles</h3>
            {(['frameDetail', 'separatorDetail'] as const).map(key => <label key={key}>{key === 'frameDetail' ? 'Frame detail' : 'Separator detail'}
              <select value={design[key] ?? 'simple'} onChange={e => update({ ...design, [key]: e.target.value as WindowDetail })}>
                <option value="simple">Simple</option>
                <option value="detailed">Detailed</option>
              </select>
            </label>)}
            {!sash && !bay && <>
              <h3>Starting layout</h3><div className="window-builder-presets">{[1,2,3,4].map(n =>
                <button type="button" key={n} onClick={() => { update({ ...design, layout: windowPreset(design,n) }); setSelected('r') }}>{n} {n===1?'pane':'panes'}</button>)}</div>
              <button type="button" disabled={!topLights} onClick={() => { if (topLights) { update(topLights); setSelected('r') } }}>Add 300 mm top openings</button>
              <p className="window-builder-help">Top openings keep their height when you resize. Select a divider to change this.</p>
            </>}
            <button type="button" disabled={!past.length} onClick={() => { setDesign(past[past.length-1]); setPast(p => p.slice(0,-1)); setSelected('r') }}>Undo layout change</button>
          </aside>
          <aside className="window-builder-selection">
            {paneGroups.length > 0 && <>
              <h3>Pane layout</h3>
              {paneGroups.map(group => <fieldset className="window-builder-fields window-builder-pane-grid" key={group}>
                <legend>{paneGroupLabels[group]}</legend>
                {fittedBay && group === 'centre' && <label className="window-builder-centre-frames">Frames
                  <select value={design.bayCentreSections ?? 1} onChange={e => update({ ...design, bayCentreSections: Number(e.target.value) })}>
                    {paneCounts.slice(0, maxBayCentreSections).map(count => <option key={count} value={count}>{count}</option>)}
                  </select>
                </label>}
                {(['columns', 'rows'] as const).map(key => <label key={key}>{key === 'columns' ? 'Columns' : 'Rows'}
                  <select value={getWindowPaneGrid(design, group)[key]} onChange={e => update({ ...design, paneGrids: {
                    ...design.paneGrids, [group]: { ...getWindowPaneGrid(design, group), [key]: Number(e.target.value) },
                  } })}>
                    {paneCounts.map(count => <option key={count} value={count}>{count}</option>)}
                  </select>
                </label>)}
              </fieldset>)}
            </>}
            {sash ? <>
              <label>Lower sash opening <output>{Math.round(sashOpening * 100)}%</output>
                <input type="range" min="0" max="100" value={Math.round(sashOpening * 100)} disabled={!!validation}
                  onChange={e => setSashOpening(Number(e.target.value) / 100)} /></label>
            </> : bay ? <>
              <h3>Bay footprint</h3>
              {fittedBay && <p>Placement uses the width and angle of each existing wall.</p>}
              {!validation && <svg className="window-builder-bay-plan" aria-label="Bay window in plan"
                viewBox={`${-previewWidth / 2 - pad} ${-pad} ${previewWidth + 2 * pad} ${bay.wallProjection + 2 * pad}`}>
                <polygon points={bay.outline.map(point => `${point.x},${point.z}`).join(' ')}
                  fill="#deedf3" stroke="#37677e" strokeWidth={extent * .01} />
                {fittedBay && bay.faces.map(({ face, start, end }) => <line key={face} x1={start.x} y1={start.z} x2={end.x} y2={end.z}
                  stroke="#37677e" strokeWidth={extent * .035} />)}
                <line x1={-previewWidth / 2} x2={previewWidth / 2} y1="0" y2="0"
                  stroke="#657587" strokeWidth={extent * .012} strokeDasharray={`${extent * .02} ${extent * .012}`} />
              </svg>}
            </> : <>
            <h3>{selectedPane?'Selected pane':selectedDivider?'Selected divider':'Select a pane or divider'}</h3>
            {selectedPane ? <>
              <p>{Math.round(selectedPane.width*1000)} × {Math.round(selectedPane.height*1000)} mm inside frame</p>
              <label>Opening type<select value={selectedPane.section.kind==='pane'?selectedPane.section.opening:'fixed'} onChange={e => sectionUpdate(() => ({kind:'pane',opening:e.target.value as WindowOpening}))}>
                <option value="fixed">Fixed glass</option><option value="top">Top hung</option><option value="left">Left hung</option><option value="right">Right hung</option>
              </select></label>
              <button type="button" onClick={() => split('x')} disabled={layout.panes.length>=64}>Split side by side</button>
              <button type="button" onClick={() => split('y')} disabled={layout.panes.length>=64}>Split top and bottom</button>
              {selected!=='r' ? <button type="button" onClick={() => {const parent=selected.slice(0,selected.lastIndexOf('.'));update({...design,layout:updateWindowSection(design.layout,parent,()=>fixedPane())});setSelected(parent)}}>Merge parent section</button>:null}
            </> : selectedDivider && selectedDivider.section.kind==='split' ? <>
              <label>Separator width (mm)<input type="number" min={20} max={200} step={5}
                value={Math.round(selectedDivider.dividerWidth*1000)}
                onChange={e => sectionUpdate(s => s.kind === 'split' ? { ...s, dividerWidth: Number(e.target.value)/1000 } : s)}/></label>
              <button type="button" disabled={selectedDivider.section.dividerWidth===undefined}
                onClick={() => sectionUpdate(s => s.kind === 'split' ? { ...s, dividerWidth: undefined } : s)}>Use default width</button>
              <p className="window-builder-help">Changes only this separator. Other separators keep their own widths.</p>
              <label>{selectedDivider.section.axis==='x'?'Left section width':'Top section height'} (mm)<input type="number" min={100} step={5} value={Math.round(dividerFirstSize*1000)} onChange={e => changeDividerSize(Number(e.target.value)/1000)}/></label>
              <label className="window-builder-checkbox"><input type="checkbox" checked={selectedDivider.section.fixedFirst!==undefined} onChange={e => changeDividerSize(dividerFirstSize,e.target.checked)}/>Keep this measurement when resizing</label>
              <p className="window-builder-help">Otherwise, sections resize in proportion to the window.</p>
              <button type="button" onClick={() => sectionUpdate(()=>fixedPane())}>Remove divider and its splits</button>
            </> : <p>Choose a section in the 2D preview.</p>}
            </>}
          </aside>
        </div>
      </div>
      <footer><div role="status" className={validation||error?'window-builder-error':''}>{error||validation||(busy?'Saving your window…':`${paneCount} ${paneCount === 1 ? 'pane' : 'panes'} · Saved locally on this browser and in your house file`)}</div>
        <div className="window-builder-actions"><button type="button" disabled={busy||!!validation} onClick={async()=>{try{await downloadWindowGlb(design,name)}catch(e){setError(String(e))}}}>Download GLB</button>
          {definition?<button type="button" disabled={busy||!!validation||!name.trim()} onClick={()=>void commit(true,false)}>Save as new variety</button>:null}
          <BuilderSaveActions editing={!!definition} saveLabel={definition ? 'Save' : 'Save to My windows'}
            disabled={busy || !!validation || !name.trim()} onSave={place => commit(false, place)} /></div></footer>
    </section></div>
}
