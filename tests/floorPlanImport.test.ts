import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { buildFloorPlanImport, buildImportedOpeningFit, floorBelowImport, floorPlanScale, lowerFloorReference } from '../src/assistant/floorPlanImport.ts'
import { isFloorPlanTrace, type FloorPlanTrace } from '../src/assistant/floorPlanTrace.ts'
import { materializeProposalFloors } from '../src/assistant/proposal.ts'
import { isFloorPlanImportModel } from '../src/assistant/floorPlanOpeningDefaults.ts'
import { makeSceneSource } from '../src/assistant/scene.ts'
import { getDoorLeafCount } from '../src/doorPlan.ts'
import { syncWallOpenings } from '../src/modelPlacement.ts'
import type { ModelDefinition } from '../src/models/modelLibrary.ts'
import type { FloorLevel, WallOpening } from '../src/types.ts'
import { parseAgentRequest } from '../server/design-agent-input.ts'
import { fitTraceToImage } from '../src/assistant/floorPlanImageFit.ts'
import { alignFloorOption, cornerAxes, exteriorCorners, sharedOutlinePairs } from '../src/assistant/floorCornerAlignment.ts'
import { installedFloorAlignment } from '../src/assistant/floorPlanImport.ts'
import { buildWallTopology } from '../src/wallTopology.ts'

const corners = [{ x: .1, y: .15 }, { x: .9, y: .15 }, { x: .9, y: .85 }, { x: .1, y: .85 }]
const trace: FloorPlanTrace = {
  walls: [...corners.map((start, index) => ({ start, end: corners[(index + 1) % 4], kind: 'external' as const })),
    { start: { x: .5, y: .155 }, end: { x: .5, y: .845 }, kind: 'internal' }],
  openings: [{ wallIndex: 0, kind: 'window', start: .67, end: .81 }, { wallIndex: 4, kind: 'door', start: .42, end: .56 }],
  labels: [{ point: { x: .25, y: .5 }, name: 'Kitchen diner' }, { point: { x: .75, y: .5 }, name: 'Bedroom 1' }],
}
const floor: FloorLevel = { id: 'ground', name: 'Ground floor', elevation: 0, roomHeight: 2.5, slabThickness: .25,
  walls: [], rooms: [], models: [] }
const models: ModelDefinition[] = [
  { id: 'patio-doors', name: 'Patio doors', category: 'Doors', color: 'white',
    shape: 'box', wallMount: 'patio-door', width: 1.62, height: 2.08, depth: .08 },
]
const inputs = { trace, floor, models: new Map(models.map(model => [model.id, model])),
  image: { name: 'plan.jpg', dataUrl: 'data:image/jpeg;base64,abc=', width: 1000, height: 800 },
  calibration: { start: corners[0], end: corners[1], distance: 10 }, partitionThickness: .15,
  id: 'import', projectId: 'project', revision: 'one' }

test('the scaled trace creates native rooms, windows and doors without changing the source floor', () => {
  const result = buildFloorPlanImport(inputs)
  assert.equal(result.issue, '')
  assert.deepEqual(result.warnings, [])
  assert.ok(result.option)
  const imported = materializeProposalFloors([floor], floor.id, result.option.edits)?.[0]
  assert.ok(imported)
  assert.equal(imported.groundImage?.width, 12.5)
  assert.equal(imported.groundImage?.length, 10)
  assert.equal(imported.walls.length, 5)
  assert.equal(imported.walls[4].start.y, imported.walls[0].start.y, 'the partition joins the external wall')
  assert.equal(imported.walls[4].end.y, imported.walls[2].start.y)
  assert.deepEqual(imported.rooms.map(room => [room.name, room.function]).sort(), [['Bedroom 1', 'bedroom'], ['Kitchen diner', 'kitchen-diner']])
  assert.equal(imported.models.length, 2)
  const [window, door] = imported.models
  assert.ok([window, door].every(model => isFloorPlanImportModel(model.modelId) && model.scale === 1 && model.widthScale === undefined))
  assert.equal(result.option.edits.modelDefinitions?.length, 2)
  assert.equal(imported.walls[0].openings?.[0].id, window.id)
  assert.ok(Math.abs((imported.walls[0].openings?.[0].bottom ?? 0) - .9) < 1e-9)
  assert.ok(Math.abs((imported.walls[0].openings?.[0].height ?? 0) - 1.2) < 1e-9)
  assert.ok(Math.abs((imported.walls[0].openings?.[0].width ?? 0) - 1.5) < 1e-9)
  assert.equal(imported.walls[4].openings?.[0].id, door.id)
  assert.equal(imported.walls[4].openings?.[0].bottom, 0)
  assert.equal(floor.walls.length, 0)
  assert.equal(buildFloorPlanImport({ ...inputs, floor: imported }).option, null)
})

test('import measures the 15 degree tolerance in metres on a non-square image, in either direction', () => {
  for (const [degrees, expected] of [[15, 0], [15.01, 15.01], [29.99, 29.99], [30, 45], [50, 45],
    [72, 72], [79, 90], [122, 135], [-39, -45], [-144, -135], [168, 180]]) {
    const rad = degrees * Math.PI / 180
    const a = { x: 0.5, y: 0.5 }, b = { x: a.x + Math.cos(rad) / 10, y: a.y + Math.sin(rad) / 4 }
    for (const [start, end] of [[a, b], [b, a]]) {
      const result = buildFloorPlanImport({ ...inputs, calibration: { width: 10, length: 4, position: { x: 0, y: 0 } },
        trace: { walls: [{ start, end, kind: 'internal' }], openings: [], labels: [] } })
      const wall = result.option!.edits.walls[0]
      const heading = Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x)
      assert.ok(Math.abs(Math.sin(heading - expected * Math.PI / 180)) < 1e-7, `angle ${degrees} should give ${expected}`)
    }
  }
})

test('straightening keeps the partition on both exterior walls, retains its doorway and encloses both rooms', () => {
  const branch = { ...trace.walls[4], end: { x: .55, y: trace.walls[4].end.y } }
  const result = buildFloorPlanImport({ ...inputs, trace: { ...trace, walls: [...trace.walls.slice(0, 4), branch] } })
  const imported = result.option!.edits
  const partition = imported.walls[4]
  assert.ok(Math.abs(partition.start.x - partition.end.x) < 1e-7)
  assert.equal(imported.rooms.length, 2)
  assert.equal(partition.start.y, imported.walls[0].start.y)
  assert.equal(partition.end.y, imported.walls[2].start.y)
  const door = imported.models.find(model => model.wallAttachment?.wallId === partition.id)!
  assert.equal(door.id, partition.openings![0].id)
  assert.ok(Math.abs(door.position.x - partition.start.x) < 1e-7)
})

test('import picks fixed entrance, double interior and patio sizes that fit their traced openings', () => {
  const openings: FloorPlanTrace['openings'] = [
    { wallIndex: 0, kind: 'door', doorLeaves: null, start: .15, end: .31 },
    { wallIndex: 2, kind: 'door', doorLeaves: 1, start: .15, end: .24 },
    { wallIndex: 4, kind: 'door', doorLeaves: 2, start: .42, end: .64 },
  ]
  const result = buildFloorPlanImport({ ...inputs, trace: { ...trace, openings } })
  assert.equal(result.issue, '')
  assert.ok(result.option)
  const { models, walls, modelDefinitions } = result.option.edits
  const definitions = new Map([...inputs.models, ...(modelDefinitions ?? []).map(model => [model.id, model] as const)])
  assert.equal(models[0].modelId, 'patio-doors')
  assert.deepEqual(models.map(model => getDoorLeafCount(definitions.get(model.modelId)!)), [2, 1, 2])
  assert.equal(definitions.get(models[1].modelId)?.wallMount, 'exterior-door')
  assert.deepEqual(openings.map(({ wallIndex }) => Math.round(walls[wallIndex].openings![0].width * 1000)), [1620, 900, 1590])
})

test('fitting the saved Matt house stepped outline aligns every outside face across different wall thicknesses', () => {
  const house = JSON.parse(readFileSync(new URL('../matt_house_1.json', import.meta.url), 'utf8'))
  const lower: FloorLevel = house.floors[0]
  const distort = ({ x, y }: { x: number; y: number }) => ({ x: 1.06*x-1.1 + (x>5 && x<7 ? .22 : 0),
    y: .93*y + .45 + (y>3 && y<4 ? .13 : 0) })
  const walls = lower.walls.map(w => ({ ...w, thickness: w.kind === 'external' ? .36 : w.thickness,
    start: distort(w.start), end: distort(w.end), openings: undefined }))
  const rooms = buildWallTopology(walls).rooms.map((r,i) => ({ signature: r.signature, id: 'r'+i, name: 'Room '+i }))
  const upper = { ...floor, walls, rooms, groundImage: { ...inputs.image, position: { x:0, y:0 }, width:20,length:20,visible:true,opacity:.45 } }
  const pairs = sharedOutlinePairs(walls, lower.walls)
  assert.equal(pairs?.length, 8)
  const result = alignFloorOption(installedFloorAlignment(upper, 'p','r'), cornerAxes(pairs!), upper.groundImage)
  const bottom = exteriorCorners(lower.walls)
  for (const corner of exteriorCorners(result.edits.walls)) {
    assert.ok(bottom.some(c => Math.hypot(c.face.x-corner.face.x, c.face.y-corner.face.y) < .001))
  }
  assert.deepEqual(result.edits.rooms.map(r=>r.name), rooms.map(r=>r.name))
  assert.ok(result.edits.rooms.every(r => buildWallTopology(result.edits.walls).rooms.some(room=>room.signature===r.signature)))
  assert.equal(sharedOutlinePairs(trace.walls.map((w,i)=>({...w, id:'w'+i, thickness:.3, height:2.5})), lower.walls), null)
})

test('an upper floor uses the immediately lower storey and translates the entire calibrated import together', () => {
  const raw = buildFloorPlanImport(inputs).option!.edits
  const shift = (point: { x: number; y: number }) => ({ x: point.x - 18, y: point.y + 7 })
  const lower = { ...floor, id: 'third', elevation: 6, walls: raw.walls.map(wall =>
    ({ ...wall, start: shift(wall.start), end: shift(wall.end) })) }
  const upper = { ...floor, id: 'fourth', elevation: 9 }
  const levels = [upper, floor, lower, { ...floor, id: 'second', elevation: 3 }]
  assert.equal(floorBelowImport(levels, upper), lower)
  assert.equal(floorBelowImport(levels, floor), undefined)
  assert.equal(lowerFloorReference(floorBelowImport(levels, lower), 12.5, 10), undefined)
  const reference = lowerFloorReference(lower, 12.5, 10)!
  const result = buildFloorPlanImport({ ...inputs, floor: upper, reference, trace: { ...trace, cornerMatches: [[0, 0], [1, 1]] } })
  assert.ok(result.option)
  assert.deepEqual(result.warnings, [])
  const applied = materializeProposalFloors(levels, upper.id, result.option.edits)!
  assert.equal(applied.find(f => f.id === lower.id), lower)
  const imported = applied.find(f => f.id === upper.id)!
  assert.deepEqual(imported.groundImage?.position, { x: -18, y: 7 })
  assert.deepEqual(imported.walls.map(wall => wall.start), lower.walls.map(wall => wall.start))
  assert.deepEqual(imported.rooms.map(room => room.name).sort(), ['Bedroom 1', 'Kitchen diner'])
  assert.deepEqual(imported.models.map(m => m.position), raw.models.map(m => shift(m.position)))

  for (const cornerMatches of [[], [[0, 0], [7, 7]], [[0, 0], [1, 3]], [[0, 50]]] as NonNullable<FloorPlanTrace['cornerMatches']>[]) {
    const geometric = buildFloorPlanImport({ ...inputs, floor: upper, reference, trace: { ...trace, cornerMatches } })
    assert.deepEqual(geometric.option?.edits.groundImage?.position, { x: -18, y: 7 })
  }
  const partial = { ...inputs, floor: upper, reference: { ...reference, walls: reference.walls.slice(0, 1) } }
  assert.match(buildFloorPlanImport(partial).warnings[0], /Use Match corners/)
  const manual = buildFloorPlanImport({ ...partial, imageOrigin: { x: -18, y: 7 } })
  assert.deepEqual(manual.option?.edits, result.option.edits)
})

test('a compressed upper-floor trace is fitted to printed wall lines before matching its stepped footprint downstairs', () => {
  const width = 420, height = 390
  const raster = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) } as ImageData
  const outline = [[55, 95], [163, 95], [163, 32], [346, 32], [346, 95], [378, 95], [378, 355], [55, 355]]
  const segments = [...outline.map((p, i) => [p, outline[(i + 1) % outline.length]]),
    [[55, 192], [378, 192]], [[230, 192], [230, 355]], [[163, 95], [163, 192]]]
  const normalized = ([x, y]: number[]) => ({ x: (x / width - .025) / 1.055, y: (y / height - .015) / 1.23 })
  const distorted: FloorPlanTrace = { walls: segments.map(([a, b], i) => ({ start: normalized(a), end: normalized(b),
    kind: i < outline.length ? 'external' : 'internal' })), openings: [], labels: [] }
  assert.equal(fitTraceToImage(distorted, raster), distorted, 'an empty raster cannot justify changing a trace')
  for (const [[x1, y1], [x2, y2]] of segments) {
    for (let y = Math.min(y1, y2) - 2; y <= Math.max(y1, y2) + 2; y++) {
      for (let x = Math.min(x1, x2) - 2; x <= Math.max(x1, x2) + 2; x++) raster.data.fill(52, (y * width + x) * 4, (y * width + x) * 4 + 3)
    }
  }
  const fitted = fitTraceToImage(distorted, raster)
  fitted.walls.forEach((w, i) => {
    assert.ok(Math.abs(w.start.x * width - segments[i][0][0]) < 4, `wall ${i}, x=${w.start.x * width}`)
    assert.ok(Math.abs(w.start.y * height - segments[i][0][1]) < 4, `wall ${i}, y=${w.start.y * height}`)
  })
  const lower = { ...floor, walls: outline.map(([x, y], i) => ({ id: String(i), kind: 'external' as const, thickness: .3, height: 2.5,
    start: { x: x / 32 - 8, y: y / 32 + 4 }, end: { x: outline[(i+1)%8][0] / 32 - 8, y: outline[(i+1)%8][1] / 32 + 4 } })) }
  const result = buildFloorPlanImport({ ...inputs, trace: fitted, image: { ...inputs.image, width, height },
    calibration: { start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, distance: width / 32 },
    reference: lowerFloorReference(lower, width / 32, height / 32) })
  const position = result.option?.edits.groundImage?.position
  assert.ok(position && Math.hypot(position.x + 8, position.y - 4) < .15)
  assert.deepEqual(result.warnings, [])
})

test('unmatched openings keep their traced width and are replaced by a fitted editor model', () => {
  const result = buildFloorPlanImport({ ...inputs, trace: { ...trace, openings: [
    { wallIndex: 0, kind: 'door', doorStyle: 'garage', start: .1, end: .262 },
    { wallIndex: 2, kind: 'door', doorLeaves: 1, start: .10, end: .37 },
    { wallIndex: 4, kind: 'door', doorLeaves: 1, start: .425, end: .495 },
  ] } })
  assert.ok(result.option)
  const imported = materializeProposalFloors([floor], floor.id, result.option.edits)?.[0]
  assert.ok(imported)
  assert.equal(imported.models.length, 0)
  assert.deepEqual([0, 2, 4].map(i => [imported.walls[i].openings?.[0].unfitted, Math.round(imported.walls[i].openings![0].width * 1000)]),
    [[true, 1620], [true, 2700], [true, 490]])
  assert.match(result.warnings[0], /3 openings were kept without a model/)
  const source = makeSceneSource({ floors: [imported], models: inputs.models, projectId: inputs.projectId,
    revision: inputs.revision, partitionThickness: inputs.partitionThickness,
    selection: { floorId: imported.id, roomSignature: null, wallIds: [], modelIds: [], roofId: null } })
  assert.ok(parseAgentRequest({ mode: 'live', prompt: 'Look at this floor.', source, history: [], previous: null }))
  const wall = imported.walls[0], offset = wall.openings![0].center
  const withPatio = syncWallOpenings({ ...imported, models: [{
    id: 'replacement-patio', modelId: 'patio-doors', position: { x: wall.start.x + offset, y: wall.start.y },
    rotation: 0, scale: 1, wallAttachment: { wallId: wall.id, offset, side: 1 },
  }] }, inputs.models)
  assert.deepEqual(withPatio.walls[0].openings?.map(opening => [opening.id, opening.unfitted]), [['replacement-patio', undefined]])
  assert.equal(withPatio.walls[2].openings?.[0].unfitted, true)
})

test('recognized standard garage openings use the garage designer instead of patio doors', () => {
  const result = buildFloorPlanImport({ ...inputs, trace: { ...trace, openings: [
    { wallIndex: 0, kind: 'door', doorStyle: 'garage', start: .12, end: .36 },
  ] } })
  assert.ok(result.option)
  const { models, modelDefinitions, walls } = result.option.edits
  assert.equal(models.length, 1)
  assert.equal(models[0].scale, 1)
  assert.ok(modelDefinitions?.find(model => model.id === models[0].modelId)?.doorDesign?.garage)
  assert.equal(Math.round(walls[0].openings![0].width * 1000), 2400)
})

const namedTrace: FloorPlanTrace = { ...trace, labels: [
  { point: { x: .25, y: .5 }, name: 'Kitchen diner' }, { point: { x: .75, y: .5 }, name: 'Triple Garage' },
] }

test('nonstandard garage, bifold and window widths get physically sized models', () => {
  const openings: FloorPlanTrace['openings'] = [
    { wallIndex: 1, kind: 'door', doorLeaves: 2, start: .18, end: .8 },
    { wallIndex: 3, kind: 'door', doorLeaves: 2, start: .25, end: .717 },
    { wallIndex: 0, kind: 'window', start: .17, end: .379 },
    { wallIndex: 2, kind: 'window', start: .15, end: .19 },
  ]
  const result = buildFloorPlanImport({ ...inputs, trace: { ...namedTrace, openings } })
  assert.deepEqual(result.warnings, [])
  assert.ok(result.option)
  const { models, modelDefinitions, walls } = result.option.edits
  assert.equal(models.length, 4)
  assert.ok(modelDefinitions?.[0].doorDesign?.garage)
  assert.ok(modelDefinitions[1].windowDesign?.bifold)
  assert.equal(modelDefinitions[1].wallMount, 'patio-door')
  assert.ok(models.every(model => model.scale === 1 && model.widthScale === undefined))
  assert.deepEqual(openings.map(({ wallIndex }) => Math.round(walls[wallIndex].openings![0].width * 1000)), [4340, 3269, 2090, 400])
  assert.equal(walls[2].openings?.[0].height, .6)
})

test('legacy imported cutouts can be fitted locally at their existing dimensions', () => {
  const imported = buildFloorPlanImport({ ...inputs, trace: { ...namedTrace, openings: [
    { wallIndex: 2, kind: 'window', start: .12, end: .24 },
  ] } }).option
  assert.ok(imported)
  const existing = materializeProposalFloors([floor], floor.id, imported.edits)![0]
  const cutouts: WallOpening[] = [
    { id: 'window-cutout', modelId: 'unfitted-opening', unfitted: true, center: 2.5, width: 2.06, bottom: .93, height: 1.17 },
    { id: 'garage-cutout', modelId: 'unfitted-opening', unfitted: true, center: 3.5, width: 4.32, bottom: 0, height: 2.2 },
    { id: 'bifold-cutout', modelId: 'unfitted-opening', unfitted: true, center: 4, width: 3.57, bottom: 0, height: 2.021 },
  ]
  const target = { ...existing, walls: existing.walls.map((wall, index) => index !== 2 && index < 4
    ? { ...wall, openings: [cutouts[index === 3 ? 2 : index]] } : wall) }
  const models = new Map([...inputs.models, ...imported.edits.modelDefinitions!.map(def => [def.id, def] as const)])
  const fit = buildImportedOpeningFit({ ...inputs, floor: target, models, id: 'fit' })
  assert.ok(fit.option)
  assert.deepEqual(fit.warnings, [])
  assert.equal(fit.option.edits.models.length, 3)
  const applied = materializeProposalFloors([target], target.id, fit.option.edits)![0]
  assert.equal(applied.models.length, 4)
  assert.equal(applied.models[0], existing.models[0])
  assert.equal(applied.rooms, target.rooms)
  assert.equal(applied.groundImage, target.groundImage)
  assert.deepEqual(applied.walls.map(({ id, start, end }) => ({ id, start, end })),
    target.walls.map(({ id, start, end }) => ({ id, start, end })))
  const fittedCutouts = [0, 1, 3].map(i => applied.walls[i].openings![0])
  for (const [index, cutout] of fittedCutouts.entries()) {
    assert.equal(cutout.id, cutouts[index].id)
    assert.equal(cutout.unfitted, undefined)
    for (const key of ['center', 'width', 'bottom', 'height'] as const) {
      assert.ok(Math.abs(cutout[key] - cutouts[index][key]) < 1e-6)
    }
  }
  assert.ok(fit.option.edits.modelDefinitions?.[1].doorDesign?.garage)
  assert.ok(fit.option.edits.modelDefinitions?.[2].windowDesign?.bifold)
  assert.equal(buildImportedOpeningFit({ ...inputs, floor: applied, models, id: 'repeat' }).option, null)
})

test('windows leave space above the opening even on a short wall', () => {
  const result = buildFloorPlanImport({ ...inputs, floor: { ...floor, roomHeight: 2.05 } })
  assert.equal(result.issue, '')
  const opening = result.option?.edits.walls[0].openings?.[0]
  assert.ok(opening)
  assert.ok(Math.abs(opening.bottom + opening.height - 1.85) < 1e-9)
})

test('validation rejects malformed coordinates or invalid calibration', () => {
  assert.ok(isFloorPlanTrace(trace))
  assert.equal(isFloorPlanTrace({ ...trace, openings: [{ ...trace.openings[0], wallIndex: 5 }] }), false)
  assert.equal(isFloorPlanTrace({ ...trace, openings: [{ ...trace.openings[0], doorLeaves: 2 }] }), false)
  assert.equal(isFloorPlanTrace({ ...trace, openings: [{ ...trace.openings[1], doorLeaves: 3 }] }), false)
  assert.equal(isFloorPlanTrace({ ...trace, walls: [{ ...trace.walls[0], start: { x: 1.1, y: 0 } }] }), false)
  assert.equal(floorPlanScale(inputs.image, { ...inputs.calibration, end: inputs.calibration.start }), null)
  assert.equal(floorPlanScale({ width: 200, height: 100 },
    { start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, distance: 10 }), 10 / Math.hypot(200, 100))
})

test('the usable floor remains applicable when the trace includes merged endpoints and overlapping openings', () => {
  const shortSegment = { ...trace.walls[0], end: { x: .105, y: .15 } }
  const duplicate = { ...trace.walls[0], start: trace.walls[0].end, end: trace.walls[0].start }
  const result = buildFloorPlanImport({ ...inputs, trace: { ...trace, walls: [...trace.walls, shortSegment, duplicate],
    openings: [...trace.openings, trace.openings[0]] } })
  assert.equal(result.issue, '')
  assert.ok(result.option?.proposal.validation.passed)
  assert.equal(result.option.edits.walls.length, 5)
  assert.equal(result.option.edits.models.length, 2)
  assert.equal(result.option.edits.rooms.length, 2)
  assert.deepEqual(result.warnings, ['Skipped 2 short or conflicting wall segments.', 'Skipped 1 opening that did not fit the traced walls.'])
})

test('an open outline is editable after import, but an entirely collapsed trace cannot be applied', () => {
  const unclosed = { walls: trace.walls.slice(0, 3), labels: [], openings: [] }
  const result = buildFloorPlanImport({ ...inputs, trace: unclosed })
  assert.ok(result.option?.proposal.validation.passed)
  assert.equal(result.option.edits.walls.length, 3)
  assert.match(result.warnings[0], /No enclosed rooms/)
  const collapsed = { ...unclosed, walls: [{ ...trace.walls[0], end: trace.walls[0].start }] }
  assert.equal(buildFloorPlanImport({ ...inputs, trace: collapsed }).option, null)
})
