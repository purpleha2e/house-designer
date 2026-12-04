import { useMeasurementUnits } from '../editorSettings'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { boundaryImagePlacement, buildFloorPlanImport, canImportOntoFloor, floorBelowImport, floorPlanScale, installedFloorAlignment, lowerFloorReference, type FloorPlanImage, type FloorPlanImportResult } from '../assistant/floorPlanImport.ts'
import { floorPlanImageSize, floorPlanTraceTiming, type FloorPlanReference, type FloorPlanTrace } from '../assistant/floorPlanTrace.ts'
import { requestFloorPlanTrace } from '../assistant/assistantClient.ts'
import type { DesignOption, DesignProposal, FloorEdits } from '../assistant/proposal.ts'
import type { SceneSource } from '../assistant/scene.ts'
import { modelsById } from '../models/modelLibrary.ts'
import type { FloorLevel, Point } from '../types.ts'
import { FloorPlanCalibration } from './FloorPlanCalibration.tsx'
import { fitTraceToImage } from '../assistant/floorPlanImageFit.ts'
import { exteriorCorners, fitFloorCorners, hasReferenceBoundary, matchExteriorPair, sharedOutlinePairs, straightenFloorOption, type CornerPair } from '../assistant/floorCornerAlignment.ts'

type Props = {
  floor: FloorLevel
  floors: FloorLevel[]
  revision: string
  live: boolean
  installed?: boolean
  captureSource: () => SceneSource
  onPreview: (option: DesignOption | null, floors: FloorLevel[], revision: string) => void
  onApply: (proposal: DesignProposal, edits: FloorEdits, floors: FloorLevel[]) => boolean
  onImported: () => void
  onClose: () => void
}

type TracedPlan = { trace: FloorPlanTrace; reference?: FloorPlanReference; boundaryResult?: FloorPlanImportResult; floors: FloorLevel[]; source: SceneSource; id: string }
type ImportImage = FloorPlanImage & { id: string }

async function readPlanImage(file: Blob, name: string): Promise<ImportImage> {
  if (file.size > 20_000_000) throw new Error('Choose a floor plan image under 20 MB.')
  const bitmap = await createImageBitmap(file)
  try {
    const ratio = Math.min(1, floorPlanImageSize / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not prepare the floor plan image.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return { dataUrl: canvas.toDataURL('image/jpeg', .93), width: canvas.width, height: canvas.height, name, id: crypto.randomUUID() }
  } finally { bitmap.close() }
}

async function fitUpperTrace(trace: FloorPlanTrace, image: FloorPlanImage) {
  const bitmap = new Image()
  bitmap.src = image.dataUrl
  await bitmap.decode()
  const ratio = Math.min(1, 480 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * ratio))
  canvas.height = Math.max(1, Math.round(image.height * ratio))
  const context = canvas.getContext('2d')
  if (!context) return trace
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return fitTraceToImage(trace, context.getImageData(0, 0, canvas.width, canvas.height))
}

function FloorAlignmentPreview({ lower, base, walls, onChange, onBusy }: { lower: FloorLevel; base: DesignOption; walls: FloorEdits['walls'];
  onChange: (option: DesignOption | null) => void; onBusy: (busy: boolean) => void }) {
  const [picking, setPicking] = useState(false)
  const [upperIndex, setUpperIndex] = useState<number | null>(null)
  const [pairs, setPairs] = useState<CornerPair[]>([])
  const [message, setMessage] = useState('')
  const [working, setWorking] = useState(false)
  const original = useMemo(() => exteriorCorners(base.edits.walls), [base])
  const upstairs = useMemo(() => exteriorCorners(walls), [walls])
  const downstairs = useMemo(() => exteriorCorners(lower.walls), [lower])
  const outline = useMemo(() => sharedOutlinePairs(base.edits.walls, lower.walls), [base, lower])
  async function update(next: CornerPair[]) {
    setPicking(false); setUpperIndex(null); setMessage('')
    if (!next.length) { setPairs([]); onChange(null); return }
    setWorking(true); onBusy(true)
    try {
      const option = await fitFloorCorners(base, next)
      onChange(option); setPairs(next)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not align the floor.') }
    finally { setWorking(false); onBusy(false) }
  }
  const visibleWalls = picking ? upperIndex !== null ? lower.walls : walls : [...lower.walls, ...walls]
  const points = visibleWalls.flatMap(wall => [wall.start, wall.end])
  const corners = picking ? upperIndex === null ? upstairs : downstairs : []
  const pick = (index: number) => {
    if (upperIndex === null) { setUpperIndex(index); return }
    const pair = matchExteriorPair(original[upperIndex], downstairs[index])
    void update([...pairs.filter(p => Math.hypot(p.upper.x-pair.upper.x,p.upper.y-pair.upper.y) > .001), pair])
  }
  const xs = points.map(p => p.x), ys = points.map(p => p.y)
  const left = Math.min(...xs), top = Math.min(...ys)
  const viewBox = [left - .5, top - .5, Math.max(...xs) - left + 1, Math.max(...ys) - top + 1].join(' ')
  const draw = (wall: typeof walls[number]) => <line key={wall.id} x1={wall.start.x} y1={wall.start.y}
    x2={wall.end.x} y2={wall.end.y} vectorEffect="non-scaling-stroke" />
  return <figure className="floor-plan-alignment">
    {picking && <p role="status">{upperIndex !== null ? `Select the same corner on ${lower.name}.` : 'Select a shared exterior corner on the upper floor.'}</p>}
    <svg viewBox={viewBox} role={picking ? 'group' : 'img'} aria-label={picking ? 'Choose a wall corner' : `Proposed walls over ${lower.name}`}>
      {(!picking || upperIndex === null) && <g stroke="#2365ac" strokeWidth={2.5}>{walls.map(draw)}</g>}
      {(!picking || upperIndex !== null) && <g stroke="#373c42" strokeWidth={1.5} strokeDasharray={picking ? undefined : '4 4'}>{lower.walls.map(draw)}</g>}
      {corners.map(({face}, i) => <circle key={i} cx={face.x} cy={face.y} r={.09} stroke="transparent" strokeWidth={9}
        fill="#ab3f07" vectorEffect="non-scaling-stroke" tabIndex={0} role="button" aria-label={`Corner ${i + 1}`}
        onClick={() => pick(i)} onKeyDown={event => {
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(i) }
        }} />)}
    </svg>
    {!picking && <figcaption>Blue shows the proposed floor. Dashed lines show {lower.name}.</figcaption>}
    {!picking && outline && <button type="button" disabled={working} onClick={() => void update(outline)}>Use lower floor outline</button>}
    <button type="button" disabled={working} onClick={() => { setUpperIndex(null); setPicking(!picking) }}>{picking ? 'Cancel corner selection' : 'Match corners'}</button>
    {pairs.length > 0 && !picking && <><p>{pairs.length} exterior {pairs.length === 1 ? 'corner matched' : 'corners matched'}. Check the 3D preview.</p>
      <button type="button" disabled={working} onClick={() => void update([])}>Reset matches</button></>}
    {message && <p role="alert">{message}</p>}
  </figure>
}

export function FloorPlanImport(props: Props) {
  const units = useMeasurementUnits()
  const { floor, floors, revision, live } = props
  const [image, setImage] = useState<ImportImage | null>(null)
  const [points, setPoints] = useState<Point[]>([])
  const [distance, setDistance] = useState('')
  const [scaleMethod, setScaleMethod] = useState<'measured' | 'boundary'>('measured')
  const [plan, setPlan] = useState<TracedPlan | null>(null)
  const [busy, setBusy] = useState<'reading' | 'tracing' | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState('')
  const [alignment, setAlignment] = useState<{ base: DesignOption; option: DesignOption } | null>(null)
  const [anglePreview, setAnglePreview] = useState<{ source: DesignOption; result: DesignOption } | null>(null)
  const [aligning, setAligning] = useState(false)
  const request = useRef<AbortController | null>(null)
  const latest = useRef(props)
  const emptyFloor = canImportOntoFloor(floor)
  const lower = floorBelowImport(floors, floor)
  const boundaryAvailable = useMemo(() => !!lower && hasReferenceBoundary(lower.walls), [lower])
  const useBoundary = boundaryAvailable && scaleMethod === 'boundary'
  const stale = !!plan && (plan.floors !== floors || plan.source.revision !== revision || plan.source.selection.floorId !== floor.id)
  const result = useMemo(() => {
    if (props.installed && floor.groundImage) {
      return { option: installedFloorAlignment(floor, latest.current.captureSource().projectId, revision), issue: '', warnings: [] }
    }
    if (!plan || !image || stale) return null
    if (useBoundary) return plan.boundaryResult
    if (plan.boundaryResult || points.length !== 2) return null
    const { source, id, trace } = plan
    try {
      return buildFloorPlanImport({ trace, image, calibration: { start: points[0], end: points[1], distance: units.metres(Number(distance)) },
        floor, models: modelsById, projectId: source.projectId, revision, id,
        partitionThickness: source.partitionThickness, reference: plan.reference })
    } catch {
      return { option: null, issue: 'The editor could not build a floor from this trace.', warnings: [] }
    }
  }, [plan, image, points, distance, units, floor, revision, stale, props.installed, lower, useBoundary])
  const base = result?.option
  const aligned = alignment && alignment.base === base ? alignment.option : base
  const anglesApplied = anglePreview && anglePreview.source === aligned
  const option = anglesApplied ? anglePreview.result : aligned
  const adjusted = option && option !== base ? option : null
  const preview = option?.edits

  useLayoutEffect(() => { latest.current = props })
  useEffect(() => {
    if (busy !== 'tracing') return
    const started = Date.now()
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [busy])
  useLayoutEffect(() => {
    latest.current.onPreview((props.installed ? adjusted : option) ?? null, floors, revision)
  }, [adjusted, option, props.installed, floors, revision])
  useLayoutEffect(() => () => {
    request.current?.abort()
    const current = latest.current
    current.onPreview(null, current.floors, current.revision)
  }, [])

  const chooseImage = async (load: () => Promise<ImportImage>) => {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setBusy('reading'); setError('')
    try {
      const prepared = await load()
      if (controller.signal.aborted) return
      setImage(prepared); setPoints([]); setDistance(''); setPlan(null)
    } catch {
      if (!controller.signal.aborted) setError('Choose a readable PNG, JPEG or WebP image under 20 MB.')
    } finally {
      if (request.current === controller) { request.current = null; setBusy(null) }
    }
  }

  const calibration = points.length === 2 ? { start: points[0], end: points[1], distance: units.metres(Number(distance)) } : null
  const scale = image && calibration ? floorPlanScale(image, calibration) : null
  const calibrated = !!scale && !!image && Math.max(image.width, image.height) * scale <= 300
  const reuseBoundaryTrace = !useBoundary && !stale && !!plan?.boundaryResult && plan.trace.walls.length > 0
  const runTrace = async () => {
    if (!image || (!useBoundary && !calibrated) || !emptyFloor || !live || request.current) return
    const reference = useBoundary ? lowerFloorReference(lower) : lowerFloorReference(lower, image.width * scale!, image.height * scale!)
    if (reuseBoundaryTrace && plan) {
      setPlan({ ...plan, reference, boundaryResult: undefined })
      return
    }
    const source = props.captureSource()
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(floorPlanTraceTiming.editor)])
    request.current = controller
    setBusy('tracing'); setElapsed(0); setError(''); setPlan(null)
    try {
      const data = await requestFloorPlanTrace(image.dataUrl, signal, reference)
      const trace = reference ? await fitUpperTrace(data, image) : data
      const id = `plan-import-${crypto.randomUUID()}`
      let boundaryResult: FloorPlanImportResult | undefined
      if (useBoundary && lower) {
        try {
          const calibration = boundaryImagePlacement(trace, lower)
          if (!calibration) throw new Error('The trace has no usable exterior boundary.')
          const built = buildFloorPlanImport({ trace, image, calibration, floor, models: modelsById,
            projectId: source.projectId, revision, id, partitionThickness: source.partitionThickness })
          if (!built.option) throw new Error(built.issue)
          const pairs = sharedOutlinePairs(built.option.edits.walls, lower.walls)
          if (!pairs) throw new Error(`The traced outline does not match the boundary of ${lower.name}.`)
          boundaryResult = { ...built, option: await fitFloorCorners(built.option, pairs) }
        } catch (reason) {
          boundaryResult = { option: null, warnings: [], issue: `${reason instanceof Error ? reason.message : 'Could not fit the boundary.'} Choose two points to scale this trace by a known distance.` }
        }
      }
      signal.throwIfAborted()
      if (latest.current.floors !== floors || latest.current.revision !== revision || latest.current.floor.id !== floor.id) {
        throw new Error('The floor changed while tracing. Check the selected floor and trace again.')
      }
      setPlan({ trace, reference, boundaryResult, floors, source, id })
    } catch (reason) {
      if (!controller.signal.aborted) setError(signal.aborted ? 'The editor stopped waiting for the floor trace. Try tracing the plan again.' :
        reason instanceof TypeError ? 'The connection to the workspace server was interrupted.' :
        reason instanceof Error ? reason.message : 'The plan could not be traced.')
    } finally {
      if (request.current === controller) { request.current = null; setBusy(null) }
    }
  }

  const apply = () => {
    if (!option || result?.issue || (!plan && !props.installed)) return
    const { proposal, edits } = option
    if (props.onApply(proposal, edits, plan?.floors ?? floors)) props.onImported()
    else setError('The floor changed before the trace could be applied. Trace the selected floor again.')
  }

  const panelSize = preview ? '' : image ? ' floor-plan-import-calibrating' : ' floor-plan-import-setup'
  return <aside className={`design-assistant floor-plan-import${panelSize}`} aria-label="Import floor plan">
    <header className="design-assistant-header">
      <div><h2>{props.installed ? 'Align imported floor' : 'Import floor plan'}</h2><p>{floor.name}</p></div>
      <button type="button" className="design-assistant-close" onClick={props.onClose} aria-label="Back to AI Design Assistant">×</button>
    </header>
    <div className="design-assistant-scroll floor-plan-import-body">
      {preview ? <>
        <p role="status">{props.installed ? (lower ? `Align ${floor.name} with ${lower.name}, or straighten its walls.` : `Straighten the traced walls on ${floor.name}.`) : useBoundary
          ? `The proposed floor is fitted to the exterior boundary of ${lower?.name}.` : 'The proposed floor is ready in the 2D view.'}</p>
        {lower && base && (plan?.reference || props.installed) && preview.groundImage && <FloorAlignmentPreview key={base.proposal.id}
          lower={lower} base={base} walls={preview.walls} onBusy={setAligning}
          onChange={next => setAlignment(next ? { base, option: next } : null)} />}
        <p>{preview.walls.length} walls · {preview.walls.reduce((count, wall) => count + (wall.openings?.length ?? 0), 0)} openings · {preview.rooms.length} rooms</p>
        {props.installed && aligned && <button type="button" disabled={aligning || !!anglesApplied} onClick={() => {
          try {
            const next = straightenFloorOption(aligned)
            setAnglePreview({ source: aligned, result: next })
            setError('')
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : 'Could not straighten these walls.')
          }
        }}>Straighten wall angles</button>}
        {anglesApplied && <p role="status">{anglePreview.result === aligned
          ? 'The wall directions already fit the tolerance.' : 'Previewing walls snapped within 15° of a 45° increment.'}</p>}
        {result?.warnings.filter(w => !adjusted || !w.startsWith('Automatic alignment')).map(warning => <p key={warning} className="design-assistant-warnings">{warning}</p>)}
      </> : <>
        {!emptyFloor && <p role="status">Select an empty floor or add a floor to import the plan.</p>}
        {stale && <p role="status">The floor changed. Trace the selected floor to refresh the preview.</p>}
        <label className="floor-plan-import-field">Floor plan image
          <input type="file" accept="image/png,image/jpeg,image/webp" disabled={!emptyFloor || !!busy} onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void chooseImage(() => readPlanImage(file, file.name))
          }} />
        </label>
        {emptyFloor && floor.groundImage && <button type="button" disabled={!!busy} onClick={() => {
          const { dataUrl, name } = floor.groundImage!
          void chooseImage(async () => readPlanImage(await (await fetch(dataUrl)).blob(), name))
        }}>Use existing floor image</button>}
        {image && <>
          <p className="floor-plan-import-name">{image.name}</p>
          {boundaryAvailable && <fieldset className="floor-plan-scale-method" disabled={!!busy}>
            <legend>Scale reference</legend>
            <label><input type="radio" name="floor-scale-method" checked={!useBoundary} onChange={() => setScaleMethod('measured')} />Choose two points</label>
            <label><input type="radio" name="floor-scale-method" checked={useBoundary} onChange={() => setScaleMethod('boundary')} />Use {lower?.name} boundary</label>
          </fieldset>}
          {useBoundary && <p>Use this when both floors share an exterior outline and face the same direction. The boundary sets the scale and position.</p>}
          <FloorPlanCalibration key={image.id} image={image} points={useBoundary ? [] : points} disabled={!!busy || useBoundary}
            onPick={point => setPoints(current => current.length < 2 ? [...current, point] : current)} />
          {!useBoundary && points.length < 2 && <p>Click two points a known distance apart. ({points.length} of 2)</p>}
          {!useBoundary && <div className="design-assistant-actions floor-plan-import-scale">
            <label>Known distance ({units.symbol}) <input type="number" min="0" step="any" value={distance} disabled={!!busy}
              onChange={event => setDistance(event.target.value)} /></label>
            <button type="button" disabled={!!busy || !points.length} onClick={() => setPoints([])}>Reset scale points</button>
          </div>}
          {!useBoundary && points.length === 2 && !!distance && !calibrated && <p role="status">Use two points at least 10 pixels apart and enter their distance in {units.symbol === 'ft' ? 'feet' : 'metres'}.</p>}
        </>}
        {busy === 'reading' && <p role="status">Opening the image…</p>}
      </>}
    </div>
    <div className="design-assistant-form">
      {(error || result?.issue) && <p role="alert" className="floor-plan-import-error">{error || result?.issue}</p>}
      {busy === 'tracing' ? <p role="status">Live AI is tracing the plan… <span aria-hidden="true">{elapsed}s elapsed</span></p> :
        !live && !props.installed ? <p>Live AI must be configured to trace a floor plan.</p> : !preview && <p>{lower?.walls.length
          ? `Tracing sends the image and wall positions from ${lower.name} to the configured OpenAI model. Use the same plan orientation so shared corners can align.`
          : 'Tracing sends the image to the configured OpenAI model.'}</p>}
      <div className="design-assistant-actions">
        {busy === 'tracing' ? <button type="button" onClick={() => {
          request.current?.abort(); request.current = null; setBusy(null)
        }}>Cancel trace</button> : preview ? <>
          <button type="button" onClick={props.onClose}>Discard</button>
          {!props.installed && <button type="button" disabled={!live || aligning} onClick={() => void runTrace()}>Trace again</button>}
          <button type="button" className="design-assistant-primary" disabled={aligning || (props.installed && !adjusted)} onClick={apply}>{props.installed ? 'Apply alignment' : 'Apply proposed floor'}</button>
        </> : <button type="button" className="design-assistant-primary"
          disabled={(!useBoundary && !calibrated) || !emptyFloor || !live || !!busy} onClick={() => void runTrace()}>{reuseBoundaryTrace ? 'Preview measured floor' : 'Trace floor plan'}</button>}
      </div>
    </div>
  </aside>
}
