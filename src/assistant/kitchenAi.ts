import { asRecord, ASSISTANT_PROMPT_LIMIT } from './intent.ts'
import type { Bounds } from './planGeometry.ts'
import type { Point } from '../types.ts'

export const kitchenAiEndpoint = '/api/workspace/assistant/kitchen'
export const kitchenAiInputBytes = 12_000
export const kitchenReviewEndpoint = `${kitchenAiEndpoint}/review`
export const kitchenReviewImageSize = 512
export const kitchenReviewInputBytes = 180_000
export const kitchenLayoutShapes = ['straight', 'l-shaped', 'galley', 'u-shaped'] as const
export type KitchenRunShape = typeof kitchenLayoutShapes[number]
export type KitchenLayoutShape = KitchenRunShape | 'separate'
export type KitchenLayoutRequirements = {
  shape: 'auto' | KitchenRunShape
  tall: boolean
  tallRequested?: boolean
  uppers: boolean
  uppersRequested?: boolean
  uppersOnAllRuns?: boolean
  underWindow: boolean
  underWindowRequested?: boolean
  pantriesAtEnds?: boolean
  balancedTall?: boolean
  fillSpace?: boolean
  twoWalls?: boolean
}
export const kitchenCabinetSettings = ['tall', 'uppers', 'uppersOnAllRuns', 'underWindow', 'pantriesAtEnds', 'balancedTall', 'fillSpace'] as const
export type KitchenCabinetSettings = Partial<Record<typeof kitchenCabinetSettings[number], boolean | null>>
export type KitchenRunDesign = { wall: number; startMm: number; endMm: number }
export type KitchenRunLayout = { shape: KitchenRunShape; runs: KitchenRunDesign[] }
export type KitchenPlanningWall = { id: number; start: Point; end: Point; freeMm: [number, number][] }
export type KitchenAiRequest = {
  brief: string
  room: { name: string; outline: Point[] }
  style: string
  zones: Bounds[]
  wallZones?: Bounds[]
  windows: Array<{ start: Point; end: Point; sill: number }>
  walls?: KitchenPlanningWall[]
  requirements?: KitchenLayoutRequirements
  overrides?: Partial<KitchenLayoutRequirements>
  choices: Array<{ id: number; shape: KitchenLayoutShape; underWindow: boolean; aisleMm?: number;
    cabinets: Array<{ type: string; widthMm: number; back: Point; heading: number }> }>
}
export type KitchenAiUsage = { inputTokens: number; outputTokens: number }
export type KitchenAiResult = { choice: number | null; layout?: KitchenRunLayout | null; cabinetSettings?: KitchenCabinetSettings;
  message: string; usage?: KitchenAiUsage }
export type KitchenReviewRequest = { image: string; brief: string; layout: string }
export type KitchenReviewResult = { message: string; usage?: KitchenAiUsage }

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const point = (value: unknown): value is Point => {
  const item = asRecord(value)
  return !!item && finite(item.x) && finite(item.y)
}
const shortText = (value: unknown, limit: number): value is string => typeof value === 'string' && value.length <= limit
const shape = (value: unknown): value is KitchenRunShape => kitchenLayoutShapes.some(item => item === value)
const validCabinetSettings = (value: unknown, nullable: boolean) => {
  const settings = asRecord(value)
  return !!settings && kitchenCabinetSettings.every(key => settings[key] === undefined || typeof settings[key] === 'boolean' ||
    nullable && settings[key] === null)
}

export function kitchenAiRequestIssue(value: unknown): string | undefined {
  const input = asRecord(value), room = asRecord(input?.room)
  if (!input || !shortText(input.brief, ASSISTANT_PROMPT_LIMIT) || !input.brief.trim()) return 'Enter a shorter kitchen brief.'
  if (!shortText(input.style, 60)) return 'The kitchen style name is longer than 60 characters.'
  if (!room || !shortText(room.name, 180) || !Array.isArray(room.outline) || room.outline.length < 3 || !room.outline.every(point)) {
    return 'Habreno could not measure the selected room outline.'
  }
  const validZones = (zones: unknown) => Array.isArray(zones) && zones.every(value => {
    const box = asRecord(value)
    return box && finite(box.minX) && finite(box.maxX) && finite(box.minY) && finite(box.maxY) &&
      box.minX < box.maxX && box.minY < box.maxY
  })
  if (!validZones(input.zones) || input.wallZones !== undefined && !validZones(input.wallZones)) {
    return 'A marked cabinet zone has invalid dimensions.'
  }
  if (!Array.isArray(input.windows) || !input.windows.every(value => {
    const window = asRecord(value)
    return window && point(window.start) && point(window.end) && finite(window.sill)
  })) return 'Habreno could not measure a window in the selected room.'
  if (input.walls !== undefined && (!Array.isArray(input.walls) || !input.walls.every((value, index) => {
    const wall = asRecord(value)
    return wall && wall.id === index + 1 && point(wall.start) && point(wall.end) && Array.isArray(wall.freeMm) &&
      wall.freeMm.every(span => Array.isArray(span) && span.length === 2 &&
        span.every(Number.isSafeInteger) && span[0] >= 0 && span[0] < span[1])
  }))) return 'Habreno could not measure the usable wall lengths for cabinets.'
  const requirements = asRecord(input.requirements)
  if (input.requirements !== undefined && (!requirements || !(requirements.shape === 'auto' || shape(requirements.shape)) ||
    ![requirements.tall, requirements.uppers, requirements.underWindow].every(value => typeof value === 'boolean') ||
    ![requirements.pantriesAtEnds, requirements.balancedTall, requirements.fillSpace, requirements.twoWalls,
      requirements.uppersOnAllRuns, requirements.uppersRequested, requirements.tallRequested, requirements.underWindowRequested]
      .every(value => value === undefined || typeof value === 'boolean'))) {
    return 'The kitchen layout settings are invalid.'
  }
  if (input.overrides !== undefined && !validCabinetSettings(input.overrides, false)) return 'The manual cabinet settings are invalid.'
  if (!Array.isArray(input.choices) || !input.choices.length && !(Array.isArray(input.walls) && input.walls.length > 0) ||
    input.choices.length > 12 || !input.choices.every((value, index) => {
    const option = asRecord(value)
    return option && option.id === index + 1 && (shape(option.shape) || option.shape === 'separate') &&
      (option.aisleMm === undefined || finite(option.aisleMm) && option.aisleMm > 0) &&
      typeof option.underWindow === 'boolean' && Array.isArray(option.cabinets) &&
      option.cabinets.length >= 1 && option.cabinets.length <= 128 && option.cabinets.every(value => {
        const cabinet = asRecord(value)
        return cabinet && shortText(cabinet.type, 60) && finite(cabinet.widthMm) && cabinet.widthMm > 0 &&
          point(cabinet.back) && finite(cabinet.heading)
      })
  })) return 'Habreno could not measure a fitted cabinet option.'
}

export function validKitchenAiRequest(value: unknown): value is KitchenAiRequest {
  return kitchenAiRequestIssue(value) === undefined
}

export function validKitchenRunLayout(value: unknown, walls: KitchenPlanningWall[]): value is KitchenRunLayout {
  const layout = asRecord(value)
  if (!layout || !shape(layout.shape) || !Array.isArray(layout.runs)) return false
  const count = { straight: 1, 'l-shaped': 2, galley: 2, 'u-shaped': 3 }[layout.shape]
  return layout.runs.length === count && new Set(layout.runs.map(item => asRecord(item)?.wall)).size === count &&
    layout.runs.every(item => {
      const run = asRecord(item)
      const wall = walls.find(wall => wall.id === run?.wall)
      if (!run || !wall || !finite(run.startMm) || !finite(run.endMm)) return false
      const length = Math.round(Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) * 1000)
      return Number.isSafeInteger(run.startMm) && Number.isSafeInteger(run.endMm) &&
        run.startMm >= 0 && run.endMm - run.startMm >= 300 && run.endMm <= length + 2
    })
}

export function validKitchenAiResult(value: unknown, choices: KitchenAiRequest['choices'], walls: KitchenPlanningWall[] = []): value is KitchenAiResult {
  const result = asRecord(value)
  return !!result && (result.choice === null || choices.some(choice => choice.id === result.choice)) &&
    (result.layout == null || validKitchenRunLayout(result.layout, walls)) &&
    (result.cabinetSettings === undefined || validCabinetSettings(result.cabinetSettings, true)) && validKitchenReviewResult(value)
}

export function validKitchenReviewRequest(value: unknown): value is KitchenReviewRequest {
  const input = asRecord(value)
  return !!input && shortText(input.brief, ASSISTANT_PROMPT_LIMIT) && shortText(input.layout, 180) &&
    typeof input.image === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(input.image)
}

export function validKitchenReviewResult(value: unknown): value is KitchenReviewResult {
  const result = asRecord(value)
  const usage = asRecord(result?.usage)
  return !!result && shortText(result.message, 400) && !!result.message.trim() && (result.usage === undefined || !!usage &&
      finite(usage.inputTokens) && usage.inputTokens >= 0 && finite(usage.outputTokens) && usage.outputTokens >= 0)
}
