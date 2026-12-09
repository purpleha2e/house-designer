import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useMeasurementUnits } from '../editorSettings'
import { bothWallsFitIssue, kitchenAreaRegions, kitchenLayoutPreferences, pantryFitIssue, planKitchenChoices, resolveKitchenPreferences, suggestKitchenAreas,
  type KitchenAreaOverlay, type KitchenAreaRegion, type KitchenLayoutPreferences } from '../assistant/kitchenLayout'
import { requestKitchenLayout, requestKitchenReview } from '../assistant/assistantClient'
import { ASSISTANT_PROMPT_LIMIT } from '../assistant/intent'
import { kitchenCabinetSettings, type KitchenAiUsage, type KitchenCabinetSettings, type KitchenReviewResult } from '../assistant/kitchenAi'
import type { DesignOption } from '../assistant/proposal'
import { area, intersection, pointInPolygon, polygon, rectangle, type Bounds } from '../assistant/planGeometry'
import { kitchenAppearancesMatch, readKitchenStyles, type KitchenStyle } from '../kitchenUnitTemplates'
import { modelsById } from '../models/modelLibrary'
import type { FloorLevel, Point } from '../types'
import { buildWallTopology, type WallTopology } from '../wallTopology'

type Props = {
  request: string
  consumeAutoPreview: () => boolean
  floor: FloorLevel
  floors: FloorLevel[]
  projectId: string
  revision: string
  selectedRoomSignature: string | null
  projectStyles: KitchenStyle[]
  onPreview: (option: DesignOption | null) => void
  onApply: (option: DesignOption) => boolean
  onFocus: (floor: FloorLevel, eye: Point, target: Point) => void
  onCapture: (modelId: string, signal: AbortSignal) => Promise<string>
  onBack: (message?: string) => void
  onOpenDesigner: () => void
  onDrawZones: (roomSignature: string) => void
  onAreaOverlay: (overlay: KitchenAreaOverlay | null) => void
  drawingZones: boolean
}

const measuredPoint = ({ x, y }: Point) => ({ x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 })

function useSuggestedAreas(floor: FloorLevel, floors: FloorLevel[], topology: WallTopology, roomId: string | undefined, active: boolean) {
  return useMemo(() => {
    const room = topology.rooms.find(room => room.signature === roomId)
    if (!active || !room) return []
    const saved = markedAreasForRoom(floor, room.polygon)
    return saved.length ? saved : suggestKitchenAreas(floor, floors, room, topology, modelsById)
  }, [active, floor, floors, roomId, topology])
}

function markedAreasForRoom(floor: FloorLevel, outline: Point[]) {
  const boundary = polygon(outline)
  return (floor.kitchenZones ?? []).filter(box => area(intersection(boundary,
    rectangle(box.minX, box.minY, box.maxX, box.maxY))) > .005)
}

export function KitchenLayoutPanel(props: Props) {
  const units = useMeasurementUnits()
  const { floor, floors, request, revision, projectStyles, drawingZones, onAreaOverlay } = props
  const topology = useMemo(() => buildWallTopology(floor.walls, { floorFootprints: floor.floorFootprints }),
    [floor.walls, floor.floorFootprints])
  const rooms = topology.rooms
  const choices = rooms.map((room, index) => {
    const metadata = floor.rooms.find(item => item.signature === room.signature)
    return { room, label: metadata?.name || `Room ${index + 1}`, kitchen: metadata?.function === 'kitchen-diner' ||
      /\bkitchen\b/i.test(metadata?.name ?? '') }
  })
  const saved = readKitchenStyles()
  const styles = [...saved, ...projectStyles.filter(style => !saved.some(item => item.id === style.id))]
  const lowerRequest = request.toLowerCase()
  const namedStyles = [...styles].sort((a, b) => b.name.length - a.name.length)
  const namedRoom = [...choices].sort((a, b) => b.label.length - a.label.length)
    .find(choice => choice.label.toLowerCase() !== 'kitchen' && lowerRequest.includes(choice.label.toLowerCase()))
  const kitchenRooms = choices.filter(choice => choice.kitchen)
  const defaultRoom = namedRoom ?? choices.find(choice => choice.room.signature === props.selectedRoomSignature) ??
    (kitchenRooms.length === 1 ? kitchenRooms[0] : choices.length === 1 ? choices[0] : undefined)
  const [roomId, setRoomId] = useState(defaultRoom?.room.signature ?? '')
  const [areaStep, setAreaStep] = useState<'choose' | 'change' | 'mark' | 'brief'>(request.trim() ? 'brief' : 'choose')
  const choosingArea = areaStep !== 'brief'
  const marking = areaStep === 'mark'
  const [selectedRuns, setSelectedRuns] = useState<number[]>([])
  const [areaScope, setAreaScope] = useState<{
    roomId: string; boxes: Bounds[]; regions: KitchenAreaRegion[]; saved: FloorLevel['kitchenZones']
  } | null>(null)
  const [styleId, setStyleId] = useState(namedStyles.find(style => lowerRequest.includes(style.name.toLowerCase()))?.id ??
    (styles.length === 1 ? styles[0].id : ''))
  const [brief, setBrief] = useState(request)
  const [layoutOverride, setLayoutOverride] = useState<KitchenLayoutPreferences['shape']>()
  const overrides = layoutOverride ? { shape: layoutOverride } : {}
  const [inferredSettings, setInferredSettings] = useState<KitchenCabinetSettings>({})
  const [issue, setIssue] = useState('')
  const [usage, setUsage] = useState<KitchenAiUsage | undefined>()
  const [busy, setBusy] = useState<'design' | 'capture' | 'review' | null>(null)
  const [reviewImage, setReviewImage] = useState('')
  const [review, setReview] = useState<KitchenReviewResult | null>(null)
  const [reviewIssue, setReviewIssue] = useState('')
  const pending = useRef<AbortController | null>(null)
  const previewAfterRoomChoice = useRef(false)
  const latest = useRef({ floors, revision })
  useLayoutEffect(() => { latest.current = { floors, revision } }, [floors, revision])
  useEffect(() => () => pending.current?.abort(), [])
  const [preview, setPreview] = useState<{
    option: DesignOption; focus: { eye: Point; target: Point }; floors: FloorLevel[]; revision: string; style: KitchenStyle
  } | null>(null)
  const firstBox = floor.kitchenZones?.[0]
  const room = choices.find(choice => choice.room.signature === roomId)?.room ?? (firstBox && choices.find(choice =>
    pointInPolygon({ x: (firstBox.minX + firstBox.maxX) / 2, y: (firstBox.minY + firstBox.maxY) / 2 }, choice.room.polygon))?.room)
  const markedBoxes = room ? markedAreasForRoom(floor, room.polygon) : []
  const activeRoomId = room?.signature
  const currentScope = areaScope?.roomId === activeRoomId && areaScope?.saved === floor.kitchenZones ? areaScope : null
  const boxes = currentScope?.boxes ?? markedBoxes
  const briefPreferences = kitchenLayoutPreferences(brief)
  const preferences = resolveKitchenPreferences(briefPreferences, inferredSettings, overrides, boxes.length > 0)
  const suggestedRuns = useSuggestedAreas(floor, floors, topology, activeRoomId, marking)
  const regions = useMemo(() => kitchenAreaRegions(suggestedRuns), [suggestedRuns])
  const roomOutlines = useMemo(() => rooms.map(room => ({ id: room.signature, outline: room.polygon })), [rooms])
  const choosePlanRoom = useCallback((id: string) => { setRoomId(id); setSelectedRuns([]); setAreaScope(null) },
    [setRoomId, setSelectedRuns, setAreaScope])
  const togglePlanRun = useCallback((index: number) => {
    setSelectedRuns(current => current.includes(index) ? current.filter(value => value !== index) : [...current, index])
  }, [setSelectedRuns])
  useLayoutEffect(() => {
    if (drawingZones || !choosingArea && !currentScope) { onAreaOverlay(null); return }
    onAreaOverlay({ floorId: floor.id, active: choosingArea, marking, roomId: activeRoomId, rooms: roomOutlines,
      regions: choosingArea ? regions : currentScope!.regions, selectedRuns,
      onSelectRoom: choosePlanRoom, onToggleRun: togglePlanRun })
  }, [activeRoomId, choosingArea, choosePlanRoom, currentScope, drawingZones, floor.id, onAreaOverlay, roomOutlines,
    marking, regions, selectedRuns, togglePlanRun])
  useLayoutEffect(() => () => onAreaOverlay(null), [onAreaOverlay])
  const style = styles.find(style => style.id === styleId)
  const stale = !!preview && (preview.floors !== floors || preview.revision !== revision ||
    !style || style.name !== preview.style.name || !kitchenAppearancesMatch(style.appearance, preview.style.appearance))
  const models = !stale ? preview?.option.edits.models ?? [] : []
  const definitions = !stale ? preview?.option.edits.modelDefinitions ?? [] : []

  function reset() {
    if (preview) props.onPreview(null)
    setPreview(null)
    setIssue('')
    setReviewImage('')
    setReview(null)
    setReviewIssue('')
  }

  function confirmKitchenArea(selection: Bounds[]) {
    if (!room) return
    reset()
    setAreaScope({ roomId: room.signature, boxes: selection, saved: floor.kitchenZones,
      regions: regions.filter(({ index }) => selectedRuns.includes(index)) })
    setAreaStep('brief')
  }

  function updateBrief(text: string) {
    setBrief(text)
    setInferredSettings({})
    reset()
  }

  async function generate() {
    if (!room || !style || pending.current) return
    reset()
    setUsage(undefined)
    const controller = new AbortController()
    pending.current = controller
    setBusy('design')
    try {
      const input = { floor, floors, room, style, preferences, definitions: modelsById, boxes,
        id: `kitchen-layout-${crypto.randomUUID()}`, projectId: props.projectId, revision, allowRunDesign: true }
      const result = planKitchenChoices(input, 6)
      if ('issue' in result) { setIssue(result.issue); return }
      const ai = await requestKitchenLayout({
        brief: brief.trim() || 'Choose a practical kitchen layout in the selected style.',
        room: { name: (choices.find(choice => choice.room === room)?.label ?? 'Kitchen').slice(0, 180), outline: room.polygon.map(measuredPoint) },
        style: style.name.slice(0, 60), zones: boxes, windows: result.windows.map(window => ({
          ...window, start: measuredPoint(window.start), end: measuredPoint(window.end),
        })),
        walls: result.walls.map(wall => ({ ...wall, start: measuredPoint(wall.start), end: measuredPoint(wall.end) })),
        requirements: preferences, overrides,
        choices: result.choices.map(({ option, shape, underWindow, aisleMm }, index) => ({
          id: index + 1, shape, underWindow, aisleMm,
          cabinets: option.edits.models.map((model, index) => {
            const definition = option.edits.modelDefinitions![index]
            return { type: definition.name.slice(style.name.length + 3, style.name.length + 63), widthMm: Math.round(definition.width * 1000),
              back: measuredPoint(model.position), heading: Math.round(model.rotation * 1000) / 1000 }
          }),
        })),
      }, controller.signal)
      if (controller.signal.aborted) return
      setUsage(ai.usage)
      if (latest.current.floors !== floors || latest.current.revision !== revision) {
        setIssue('The floor changed. Request another OpenAI preview from the current plan.')
        return
      }
      const cabinetSettings = ai.cabinetSettings ?? inferredSettings
      setInferredSettings(cabinetSettings)
      const resolved = resolveKitchenPreferences(briefPreferences, cabinetSettings, overrides, boxes.length > 0)
      const settingsChanged = kitchenCabinetSettings.some(key => resolved[key] !== preferences[key])
      const finalPlan = settingsChanged ? planKitchenChoices({ ...input, preferences: resolved }, 6) : result
      if ('issue' in finalPlan) { setIssue(finalPlan.issue); return }
      const fitted = ai.layout ? finalPlan.fit(ai.layout) : undefined
      const suggested = ai.choice === null ? undefined : result.choices[ai.choice - 1]
      const checked = suggested && (settingsChanged
        ? finalPlan.choices.find(choice => choice.footprintKey === suggested.footprintKey) : suggested)
      const selected = fitted ?? checked ?? (boxes.length || resolved.pantriesAtEnds || resolved.fillSpace || resolved.uppersOnAllRuns || settingsChanged
        ? finalPlan.choices[0] : undefined)
      if (!selected) {
        setIssue(finalPlan.areaIssue ?? (resolved.pantriesAtEnds ? pantryFitIssue : resolved.twoWalls ? bothWallsFitIssue : ai.layout
          ? 'The proposed cabinet runs could not be fitted in the available space. Adjust the brief or cabinet zones and try again.' : ai.message))
        return
      }
      setPreview({ ...selected, floors, revision, style })
      props.onPreview(selected.option)
    } catch (error) {
      if (!controller.signal.aborted) setIssue(error instanceof Error ? error.message : 'I couldn’t prepare a kitchen preview.')
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setBusy(null)
    }
  }

  const requestFirstPreview = useEffectEvent(() => {
    if (choosingArea || drawingZones) return
    const previewRoom = previewAfterRoomChoice.current
    previewAfterRoomChoice.current = false
    if (previewRoom || props.consumeAutoPreview() && boxes.length) void generate()
  })
  useEffect(() => {
    const start = window.setTimeout(() => requestFirstPreview(), 0)
    return () => window.clearTimeout(start)
  }, [areaStep])

  async function visualReview(sendImage: boolean) {
    if (!preview || stale || !models.length || pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(sendImage ? 'review' : 'capture')
    setReviewIssue('')
    setReview(null)
    try {
      if (sendImage) {
        const result = await requestKitchenReview({ image: reviewImage, brief: brief.trim(),
          layout: preview.option.proposal.narrative?.title ?? 'Kitchen' }, controller.signal)
        if (!controller.signal.aborted) { setReview(result); setReviewImage('') }
      } else {
        const image = await props.onCapture(models[0].id, controller.signal)
        if (!controller.signal.aborted) setReviewImage(image)
      }
    } catch (error) {
      if (!controller.signal.aborted) setReviewIssue(error instanceof Error ? error.message : 'The kitchen review could not be prepared.')
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setBusy(null)
    }
  }

  function applyKitchen() {
    if (!preview || stale) return
    const newestStyle = readKitchenStyles().find(item => item.id === preview.style.id) ??
      props.projectStyles.find(item => item.id === preview.style.id)
    if (!newestStyle || newestStyle.name !== preview.style.name ||
      !kitchenAppearancesMatch(newestStyle.appearance, preview.style.appearance) || !props.onApply(preview.option)) {
      reset()
      setIssue('The floor or style changed. Preview the kitchen again before applying it.')
      return
    }
    props.onBack(`I placed ${models.length} cabinets in the ${preview.style.name} style. Undo removes the whole kitchen in one step.`)
  }

  return <aside className="design-assistant" aria-label="Kitchen layout" hidden={props.drawingZones}>
    <header className="design-assistant-header">
      <div><h2>Kitchen Assistant</h2><p>{floor.name} · OpenAI</p></div>
      <button type="button" className="design-assistant-close" onClick={() => { reset(); props.onBack() }}
        aria-label="Back to AI Design Assistant">×</button>
    </header>
    {choosingArea ? <div className="design-assistant-scroll">
      <section className="design-assistant-proposal kitchen-layout-form" aria-label="Choose the kitchen area">
        <p><strong>Where should the kitchen go?</strong></p>
        {!choices.length ? <p>Draw a closed room on this floor before planning a kitchen.</p> : <>
          <label>Room<select value={room?.signature ?? ''} onChange={event => choosePlanRoom(event.target.value)}>
            <option value="" disabled>Choose a room</option>
            {choices.map(choice => <option value={choice.room.signature} key={choice.room.signature}>{choice.label}</option>)}
          </select></label>
          {!room ? <p>Click inside a room on the plan to get started.</p> : marking ? <>
            <p>Click an outlined area to mark it for cabinets. Click a green area again to clear it.</p>
            <div className="design-assistant-actions">
              <button type="button" onClick={() => props.onDrawZones(room.signature)}>Draw a custom area</button>
              <button type="button" onClick={() => setAreaStep('choose')}>Back</button>
              <button type="button" className="design-assistant-primary" disabled={
                !selectedRuns.some(index => suggestedRuns[index])}
                onClick={() => confirmKitchenArea(selectedRuns.flatMap(index => suggestedRuns[index] ?? []))}>Continue</button>
            </div>
          </> : <div className="design-assistant-actions">
            <button type="button" onClick={() => {
              previewAfterRoomChoice.current = Boolean(brief.trim() && style)
              setSelectedRuns([])
              confirmKitchenArea([])
            }}>Use whole room</button>
            <button type="button" onClick={() => setAreaStep('mark')}>Use marked areas</button>
          </div>}
        </>}
        {areaStep === 'change' && <div className="design-assistant-actions">
          <button type="button" onClick={() => setAreaStep('brief')}>Back to brief</button>
        </div>}
      </section>
    </div> : <div className="design-assistant-scroll">
      <form className="design-assistant-proposal kitchen-layout-form" onSubmit={event => { event.preventDefault(); void generate() }}>
        {choices.length ? <label>Room<select disabled={!!busy} value={room?.signature ?? ''} onChange={event => { choosePlanRoom(event.target.value); reset() }}>
          <option value="" disabled>Choose a room</option>
          {choices.map(choice => <option value={choice.room.signature} key={choice.room.signature}>
            {choice.label} · {units.formatArea(choice.room.area)}</option>)}
        </select></label> : <p>Draw a closed room on this floor before planning a kitchen.</p>}
        {styles.length ? <label>Saved kitchen style<select disabled={!!busy} value={styleId} onChange={event => { setStyleId(event.target.value); reset() }}>
          <option value="" disabled>Choose a saved style</option>
          {styles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label> : <p>Save a style in Kitchen Designer to use it here.</p>}
        {!styles.length && <div className="design-assistant-actions"><button type="button" onClick={props.onOpenDesigner}>Open Kitchen Designer</button></div>}
        <label>Describe your kitchen<textarea value={brief} rows={3} maxLength={ASSISTANT_PROMPT_LIMIT} disabled={!!busy}
          placeholder="Run the base units under the window and add a tall pantry."
          onChange={event => updateBrief(event.target.value)} /></label>
        <label>Layout<select disabled={!!busy} value={preferences.shape} onChange={event => {
          setLayoutOverride(event.target.value as KitchenLayoutPreferences['shape']); reset()
        }}>
          <option value="auto">Best fit</option>
          <option value="straight">Straight run</option>
          <option value="l-shaped">L-shaped</option>
          <option value="galley">Galley</option>
          <option value="u-shaped">U-shaped</option>
        </select></label>
        {room && <div className="kitchen-area-choice">
          <p><strong>Where should the cabinets go?</strong></p>
          <p>{boxes.length
            ? `${boxes.length} cabinet ${boxes.length === 1 ? 'area' : 'areas'}`
            : 'Use the whole room or choose cabinet areas on the plan.'}</p>
          <div className="design-assistant-actions">
            <button type="button" disabled={!!busy} onClick={() => setAreaStep('change')}>Choose on plan</button>
          </div>
        </div>}
        <button type="submit" className="design-assistant-primary" disabled={!room || !style || !!busy}>
          {room && !boxes.length ? 'Preview whole room' : 'Preview kitchen'}
        </button>
        {busy === 'design' && <p role="status">OpenAI is designing a layout from the measured room…</p>}
      </form>
      {issue && <p className="kitchen-layout-notice" role="status">{issue}</p>}
      {usage && <p className="kitchen-layout-notice" aria-label="Kitchen token usage">
        OpenAI · {usage.inputTokens.toLocaleString()} input · {usage.outputTokens.toLocaleString()} output tokens
      </p>}
      {stale && <p className="kitchen-layout-notice" role="status">The floor or style changed. Preview the kitchen again before applying it.</p>}
      {!!models.length && preview && <section className="design-assistant-proposal" aria-label="Kitchen preview">
        <p><strong>{preview.option.proposal.narrative?.title}</strong> · {models.length} cabinets</p>
        {preview.option.proposal.narrative?.explanation && <p>{preview.option.proposal.narrative.explanation}</p>}
        <p>Review the cabinets in the plan or the 3D view before placing them.</p>
        {preview.option.proposal.warnings.map(warning => <p key={warning} className="design-assistant-warnings">{warning}</p>)}
        <details>
          <summary>Cabinets and sizes</summary>
          <ul>{definitions.map(definition => <li key={definition.id}>
            {definition.name.slice(preview.style.name.length + 3)}</li>)}</ul>
        </details>
        <div className="design-assistant-actions">
          <button type="button" disabled={busy === 'capture'} onClick={() => props.onFocus(floor, preview.focus.eye, preview.focus.target)}>View in 3D</button>
          <button type="button" disabled={!!busy} onClick={reset}>Discard</button>
          <button type="button" disabled={!!busy} className="design-assistant-primary" onClick={applyKitchen}>Apply kitchen</button>
        </div>
        <details>
          <summary>AI visual review</summary>
          <p>Frame the cabinets in 3D to ask OpenAI for feedback on how the kitchen looks.</p>
          {reviewImage && <img className="kitchen-review-image" src={reviewImage} alt="Cropped kitchen preview to send to OpenAI" />}
          <div className="design-assistant-actions">
            <button type="button" disabled={!!busy} onClick={() => void visualReview(false)}>{reviewImage ? 'Retake crop' : 'Capture 3D crop'}</button>
            {reviewImage && <button type="button" disabled={!!busy} onClick={() => void visualReview(true)}>Send image to OpenAI</button>}
          </div>
          {busy === 'capture' && <p role="status">Capturing the 3D view…</p>}
          {busy === 'review' && <p role="status">OpenAI is reviewing the image…</p>}
          {reviewIssue && <p role="status" className="design-assistant-warnings">{reviewIssue}</p>}
          {review && <p role="status">{review.message}</p>}
          {review?.usage && <p aria-label="Visual review token usage">
            OpenAI · {review.usage.inputTokens.toLocaleString()} input · {review.usage.outputTokens.toLocaleString()} output tokens
          </p>}
        </details>
      </section>}
    </div>}
  </aside>
}
