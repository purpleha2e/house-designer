import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { buildFloorPlanImport, canImportOntoFloor, floorPlanScale, type FloorPlanImage } from '../assistant/floorPlanImport.ts'
import { floorPlanImageSize, floorPlanTraceTiming, type FloorPlanTrace } from '../assistant/floorPlanTrace.ts'
import { requestFloorPlanTrace } from '../assistant/assistantClient.ts'
import type { DesignOption, DesignProposal, FloorEdits } from '../assistant/proposal.ts'
import type { SceneSource } from '../assistant/scene.ts'
import { modelsById } from '../models/modelLibrary.ts'
import type { FloorLevel, Point } from '../types.ts'
import { FloorPlanCalibration } from './FloorPlanCalibration.tsx'

type Props = {
  floor: FloorLevel
  floors: FloorLevel[]
  revision: string
  live: boolean
  captureSource: () => SceneSource
  onPreview: (option: DesignOption | null, floors: FloorLevel[], revision: string) => void
  onApply: (proposal: DesignProposal, edits: FloorEdits, floors: FloorLevel[]) => boolean
  onImported: () => void
  onClose: () => void
}

type TracedPlan = { trace: FloorPlanTrace; floors: FloorLevel[]; source: SceneSource; id: string }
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

export function FloorPlanImport(props: Props) {
  const { floor, floors, revision, live } = props
  const [image, setImage] = useState<ImportImage | null>(null)
  const [points, setPoints] = useState<Point[]>([])
  const [distance, setDistance] = useState('')
  const [plan, setPlan] = useState<TracedPlan | null>(null)
  const [busy, setBusy] = useState<'reading' | 'tracing' | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  const latest = useRef(props)
  const emptyFloor = canImportOntoFloor(floor)
  const stale = !!plan && (plan.floors !== floors || plan.source.revision !== revision || plan.source.selection.floorId !== floor.id)
  const result = useMemo(() => {
    if (!plan || !image || points.length !== 2 || stale) return null
    const { source, id, trace } = plan
    try {
      return buildFloorPlanImport({ trace, image, calibration: { start: points[0], end: points[1], distance: Number(distance) },
        floor, models: modelsById, projectId: source.projectId, revision, id,
        partitionThickness: source.partitionThickness })
    } catch {
      return { option: null, issue: 'The editor could not build a floor from this trace.', warnings: [] }
    }
  }, [plan, image, points, distance, floor, revision, stale])
  const preview = result?.option?.edits

  useLayoutEffect(() => { latest.current = props })
  useEffect(() => {
    if (busy !== 'tracing') return
    const started = Date.now()
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [busy])
  useLayoutEffect(() => {
    latest.current.onPreview(result?.option ?? null, floors, revision)
  }, [result, floors, revision])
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

  const calibration = points.length === 2 ? { start: points[0], end: points[1], distance: Number(distance) } : null
  const scale = image && calibration ? floorPlanScale(image, calibration) : null
  const calibrated = !!scale && !!image && Math.max(image.width, image.height) * scale <= 300
  const runTrace = async () => {
    if (!image || !calibrated || !emptyFloor || !live || request.current) return
    const source = props.captureSource()
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(floorPlanTraceTiming.editor)])
    request.current = controller
    setBusy('tracing'); setElapsed(0); setError(''); setPlan(null)
    try {
      const data = await requestFloorPlanTrace(image.dataUrl, signal)
      signal.throwIfAborted()
      if (latest.current.floors !== floors || latest.current.revision !== revision || latest.current.floor.id !== floor.id) {
        throw new Error('The floor changed while tracing. Check the selected floor and trace again.')
      }
      setPlan({ trace: data, floors, source, id: `plan-import-${crypto.randomUUID()}` })
    } catch (reason) {
      if (!controller.signal.aborted) setError(signal.aborted ? 'The editor stopped waiting for the floor trace. Try tracing the plan again.' :
        reason instanceof TypeError ? 'The connection to the workspace server was interrupted.' :
        reason instanceof Error ? reason.message : 'The plan could not be traced.')
    } finally {
      if (request.current === controller) { request.current = null; setBusy(null) }
    }
  }

  const apply = () => {
    if (!result?.option || result.issue || !plan) return
    const { proposal, edits } = result.option
    if (props.onApply(proposal, edits, plan.floors)) props.onImported()
    else setError('The floor changed before the trace could be applied. Trace the selected floor again.')
  }

  const panelSize = preview ? '' : image ? ' floor-plan-import-calibrating' : ' floor-plan-import-setup'
  return <aside className={`design-assistant floor-plan-import${panelSize}`} aria-label="Import floor plan">
    <header className="design-assistant-header">
      <div><h2>Import floor plan</h2><p>{floor.name}</p></div>
      <button type="button" className="design-assistant-close" onClick={props.onClose} aria-label="Back to AI Design Assistant">×</button>
    </header>
    <div className="design-assistant-scroll floor-plan-import-body">
      {preview ? <>
        <p role="status">The proposed floor is ready in the 2D view.</p>
        <p>{preview.walls.length} walls · {preview.walls.reduce((count, wall) => count + (wall.openings?.length ?? 0), 0)} openings · {preview.rooms.length} rooms</p>
        {result?.warnings.map(warning => <p key={warning} className="design-assistant-warnings">{warning}</p>)}
        <p>Apply the floor to edit it in the main editor.</p>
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
          <FloorPlanCalibration key={image.id} image={image} points={points} disabled={!!busy}
            onPick={point => setPoints(current => current.length < 2 ? [...current, point] : current)} />
          {points.length < 2 && <p>Click two points a known distance apart. ({points.length} of 2)</p>}
          <div className="design-assistant-actions floor-plan-import-scale">
            <label>Known distance (m) <input type="number" min="0" step="any" value={distance} disabled={!!busy}
              onChange={event => setDistance(event.target.value)} /></label>
            <button type="button" disabled={!!busy || !points.length} onClick={() => setPoints([])}>Reset scale points</button>
          </div>
          {points.length === 2 && !!distance && !calibrated && <p role="status">Use two points at least 10 pixels apart and enter their distance in metres.</p>}
        </>}
        {busy === 'reading' && <p role="status">Opening the image…</p>}
      </>}
    </div>
    <div className="design-assistant-form">
      {(error || result?.issue) && <p role="alert" className="floor-plan-import-error">{error || result?.issue}</p>}
      {busy === 'tracing' ? <p role="status">Live AI is tracing the plan… <span aria-hidden="true">{elapsed}s elapsed</span></p> :
        !live ? <p>Live AI must be configured to trace a floor plan.</p> : !preview && <p>Tracing sends the image to the configured OpenAI model.</p>}
      <div className="design-assistant-actions">
        {busy === 'tracing' ? <button type="button" onClick={() => {
          request.current?.abort(); request.current = null; setBusy(null)
        }}>Cancel trace</button> : preview ? <>
          <button type="button" onClick={props.onClose}>Discard</button>
          <button type="button" className="design-assistant-primary" onClick={apply}>Apply proposed floor</button>
        </> : <button type="button" className="design-assistant-primary"
          disabled={!calibrated || !emptyFloor || !live || !!busy} onClick={() => void runTrace()}>Trace floor plan</button>}
      </div>
    </div>
  </aside>
}
