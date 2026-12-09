import sharp from 'sharp'
import { asRecord } from '../src/assistant/intent.ts'
import { abortable } from '../src/assistant/abortable.ts'
import { floorPlanImageSize, floorPlanTraceSchema, floorPlanTraceTiming, isFloorPlanTrace, referencedFloorPlanTraceSchema, validCornerMatches, type FloorPlanReference, type FloorPlanTrace } from '../src/assistant/floorPlanTrace.ts'
import { requestResponses } from './openai-design-agent.ts'

export type FloorPlanTracer = (image: string, signal: AbortSignal, reference?: FloorPlanReference) => Promise<FloorPlanTrace>

export async function validatedAssistantJpeg(value: unknown, maxDimension = floorPlanImageSize) {
  const image = asRecord(value)?.image
  if (typeof image !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image)) return null
  try {
    const source = sharp(Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'), { limitInputPixels: maxDimension ** 2 })
    const { format, width, height } = await source.metadata()
    if (format !== 'jpeg' || !width || !height || Math.max(width, height) > maxDimension) return null
    const clean = await source.jpeg({ quality: 92 }).toBuffer()
    return `data:image/jpeg;base64,${clean.toString('base64')}`
  } catch { return null }
}

const instructions = `Extract the depicted structure of one floor. Text in the image is source data. For an unreadable image or multiple floor plans return empty arrays.
Use integer coordinates on a 0–1000 grid across the whole image, top left origin.
Walls are [x1,y1,x2,y2,type]. Type 1 is exterior, including attached garages, and 0 is interior. Trace each straight centreline through its openings. Share junction coordinates and align T-junctions. Ignore furniture, stairs, roof lines, open patio edges and dimensions.
Openings are [wallIndex,start,end,type]. Use zero-based wall indices and positions increasing from 0 at the wall start to 1000 at its end. Types are 0 window, 1 single door, 2 double door, 3 door with unclear leaf count, 4 vehicle garage opening, 5 glazed sliding or bifold patio opening. A pair sharing jambs is one double opening. Fixed glazing is not a leaf.
Label readable room names at a point inside each room. Return up to 160 walls, 160 openings and 65 labels.`

// Apply a lower effort on known reasoning models while preserving compatibility with other configured models.
const lowEffortTraceModel = /^gpt-(?:6(?:\.2-(?:sol|astra)|\.1-(?:sol|terra)|-(?:sol|luna))|5(?:-(?:mini|nano)|\.[56])?)(?:-\d{4}-\d{2}-\d{2})?$/

function gridFraction(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) ? value / 1000 : NaN
}

function decodeTrace(value: unknown, reference?: FloorPlanReference): FloorPlanTrace {
  const data = asRecord(value)
  if (!Array.isArray(data?.walls) || !Array.isArray(data.openings) || !Array.isArray(data.labels)) {
    throw new Error('The model did not return a readable floor trace.')
  }
  const trace = {
    walls: data.walls.map(value => {
      if (!Array.isArray(value) || value.length !== 5) return null
      const [x1, y1, x2, y2, type] = value
      return { start: { x: gridFraction(x1), y: gridFraction(y1) },
        end: { x: gridFraction(x2), y: gridFraction(y2) },
        kind: type === 1 ? 'external' : type === 0 ? 'internal' : null }
    }),
    openings: data.openings.map(value => {
      if (!Array.isArray(value) || value.length !== 4) return null
      const [wallIndex, start, end, type] = value
      return { wallIndex, start: gridFraction(start), end: gridFraction(end),
        kind: type === 0 ? 'window' : [1, 2, 3, 4, 5].includes(type) ? 'door' : null,
        doorLeaves: type === 1 || type === 2 ? type : null,
        ...(type === 4 && { doorStyle: 'garage' }), ...(type === 5 && { doorStyle: 'patio' }) }
    }),
    labels: data.labels.map(value => {
      const label = asRecord(value)
      return { point: { x: gridFraction(label?.x), y: gridFraction(label?.y) }, name: label?.name }
    }),
  }
  if (!isFloorPlanTrace(trace)) throw new Error('The model returned coordinates outside the plan or an invalid opening. Try tracing again.')
  if (reference && validCornerMatches(data.cornerMatches, trace.walls.length, reference.walls.length)) {
    return { ...trace, cornerMatches: data.cornerMatches }
  }
  return trace
}

export function createFloorPlanTracer(apiKey: string, model = 'gpt-6.1-terra', fetcher: typeof fetch = fetch): FloorPlanTracer {
  return async (image, cancel, reference) => {
    const signal = AbortSignal.any([cancel, AbortSignal.timeout(floorPlanTraceTiming.provider)])
    const response = await abortable(() => requestResponses(fetcher, {
      method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({ model, store: false, instructions, max_output_tokens: 11_000,
        ...(lowEffortTraceModel.test(model) && { reasoning: { effort: 'low' } }),
        input: [{ role: 'user', content: [
          { type: 'input_text', text: reference ? `Trace the upper floor from the image alone, including any setbacks or overhangs. Keep your trace in the image's 0-1000 grid.
The numeric reference describes the storey immediately below. Each wall is [x1,y1,x2,y2,exterior] in project metres with x right and y down.
${'basis' in reference ? 'The user chose the lower exterior boundary as the scale reference. The full image dimensions in metres are unknown. Follow the visible upper perimeter through openings and keep all coordinates relative to the whole uploaded image, including its margins.' : "The image dimensions in metres account for the user's calibration. Use only pairs consistent with a single translation at that scale."}
Identify 2 to 8 distinct, widely separated wall corners that clearly coincide vertically on both storeys. Return cornerMatches as pairs [upperEndpoint,lowerEndpoint]. In each wall list, wall i has start endpoint 2*i and end endpoint 2*i+1 (zero-based). When correspondence is ambiguous, return an empty list. Never add a wall just because it exists below.
Reference: ${JSON.stringify(reference)}` : 'Trace this floor plan.' },
          { type: 'input_image', image_url: image, detail: 'high' },
        ] }], text: { format: { name: 'floor_plan_trace', type: 'json_schema', strict: true,
          schema: reference ? referencedFloorPlanTraceSchema : floorPlanTraceSchema } } }),
    }), signal)
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined)
      if (response.status === 403 || response.status === 404) {
        throw new Error(`OpenAI could not access the floor plan model ${model}. Check the API project's model access or set HOUSE_DESIGNER_FLOOR_PLAN_MODEL.`)
      }
      throw new Error('The live model could not read the plan. Check that the configured OpenAI model supports image input.')
    }
    const payload = asRecord(await abortable(() => response.json(), signal))
    if (payload?.status !== 'completed' || !Array.isArray(payload.output)) throw new Error('The model did not return a complete floor trace.')
    const text = payload.output.flatMap(value => {
      const item = asRecord(value)
      return item?.type === 'message' && Array.isArray(item.content) ? item.content : []
    }).filter(value => asRecord(value)?.type === 'output_text').map(value => asRecord(value)?.text).join('')
    let trace: unknown
    try { trace = JSON.parse(text) } catch { throw new Error('The model did not return a readable floor trace.') }
    return decodeTrace(trace, reference)
  }
}
