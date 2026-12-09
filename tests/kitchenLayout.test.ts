import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Mesh } from 'three'
import { isKitchenLayoutRequest, kitchenLayoutPreferences, planKitchenChoices, planKitchenLayout, requestedKitchenFloor, resolveKitchenPreferences } from '../src/assistant/kitchenLayout.ts'
import { getWallMountedObjectDisplayPoint } from '../src/modelPlacement.ts'
import { materializeProposalFloors } from '../src/assistant/proposal.ts'
import type { Bounds } from '../src/assistant/planGeometry.ts'
import { createKitchenUnitDesign } from '../src/kitchenUnitDesign.ts'
import { createKitchenUnitGeometry } from '../src/kitchenUnitGeometry.ts'
import { getKitchenAppearance, kitchenUnitTemplates } from '../src/kitchenUnitTemplates.ts'
import type { ModelDefinition } from '../src/models/modelLibrary.ts'
import type { FloorLevel, Point } from '../src/types.ts'
import { buildWallTopology } from '../src/wallTopology.ts'

const style = { id: 'willow', name: 'Willow', appearance: getKitchenAppearance({
  ...createKitchenUnitDesign(), doorStyle: 'raised-panel', frontMaterialId: 'wood', handleFinish: 'brushed-bronze',
}) }

function kitchenFloor(width = 5.5, depth = 3.7, angle = 0): FloorLevel {
  const points: Point[] = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: depth }, { x: 0, y: depth }]
  const corners = points.map(({ x, y }) => ({
    x: 1 + Math.cos(angle) * x - Math.sin(angle) * y,
    y: 2 + Math.sin(angle) * x + Math.cos(angle) * y,
  }))
  return { id: 'ground', name: 'Ground', elevation: 0, roomHeight: 2.65, slabThickness: .2, models: [], rooms: [],
    walls: corners.map((start, index) => ({ id: `w${index}`, kind: 'external', start,
      end: corners[(index + 1) % 4], thickness: .3, height: 2.65 })) }
}

function plan(floor: FloorLevel, prompt: string, definitions = new Map<string, ModelDefinition>(), boxes?: Bounds[]) {
  const room = buildWallTopology(floor.walls).rooms[0]
  assert.ok(room)
  return planKitchenLayout({ floor, floors: [floor], room, style, preferences: kitchenLayoutPreferences(prompt),
    definitions, id: 'preview', projectId: 'project', revision: '1', boxes })
}

test('fits an independently composed run at the requested offset and rejects a run across a doorway', () => {
  const floor = kitchenFloor(7)
  floor.walls[0] = { ...floor.walls[0], openings: [{ id: 'door', modelId: 'door', center: 3.6, width: .9, bottom: 0, height: 2.05 }] }
  const room = buildWallTopology(floor.walls).rooms[0]!
  const result = planKitchenChoices({ floor, floors: [floor], room, style, definitions: new Map(),
    preferences: kitchenLayoutPreferences('Straight run with base cabinets only'), id: 'plan', projectId: 'project', revision: '1' })
  assert.ok('fit' in result)
  const wall = result.walls.find(wall => Math.abs(wall.start.y - 2.151) < .001 && Math.abs(wall.end.y - 2.151) < .001)!
  const run = { wall: wall.id, startMm: 400, endMm: 2000 }
  const design = result.fit({ shape: 'straight', runs: [run] })!
  assert.ok(design)
  assert.ok(design.option.edits.models.every((model, index) => {
    const start = model.position.x - design.option.edits.modelDefinitions![index].width / 2 - wall.start.x
    return start >= .399 && start <= 2
  }))
  assert.ok(!result.choices.some(choice => JSON.stringify(choice.option.edits.models.map(model => model.position)) ===
    JSON.stringify(design.option.edits.models.map(model => model.position))))
  assert.equal(result.fit({ shape: 'straight', runs: [{ ...run, startMm: 3000, endMm: 4200 }] }), undefined)
})

test('routes a kitchen brief and keeps whole-floor briefs in the architectural assistant', () => {
  const prompt = 'Design an L-shaped kitchen with my Willow style and no wall cabinets'
  assert.equal(isKitchenLayoutRequest(prompt), true)
  assert.deepEqual(kitchenLayoutPreferences(prompt), { shape: 'l-shaped', uppers: false, uppersRequested: false, tall: true, underWindow: false })
  assert.deepEqual(kitchenLayoutPreferences('Straight run with base cabinets only'), {
    shape: 'straight', uppers: false, uppersRequested: false, tall: false, tallRequested: false, underWindow: false,
  })
  const windowRequest = 'I want the units to flow underneath the kitchen window'
  assert.equal(isKitchenLayoutRequest(windowRequest), true)
  assert.equal(kitchenLayoutPreferences(windowRequest).underWindow, true)
  assert.equal(kitchenLayoutPreferences('Design a kitchen but do not put the cabinets under the window').underWindow, false)
  assert.equal(isKitchenLayoutRequest('Design a ground floor with two bedrooms and a kitchen'), false)
  assert.equal(isKitchenLayoutRequest('Redesign the whole house with three bedrooms and use the available kitchen zones.'), false)
  assert.equal(isKitchenLayoutRequest('Fit patio doors to the kitchen'), false)
  assert.equal(isKitchenLayoutRequest('Put the kitchen at the windowed end of Room 1 on Floor 0, next to the Utility.'), true)
  const ground = kitchenFloor()
  const upper = { ...ground, id: 'upper', name: 'Upstairs', elevation: 2.9 }
  assert.equal(requestedKitchenFloor('Put the kitchen in Room 1 on Floor 0', [upper, ground]), ground)
  assert.equal(requestedKitchenFloor('Build the kitchen on Upstairs', [ground, upper]), upper)
  const uBrief = 'Please design a kitchen in the zones given. Should be a galley style with units in a u-shape'
  assert.equal(isKitchenLayoutRequest(uBrief), true)
  assert.equal(kitchenLayoutPreferences(uBrief).shape, 'u-shaped')
  assert.equal(kitchenLayoutPreferences('Plan a galley kitchen').shape, 'galley')
  assert.equal(kitchenLayoutPreferences('Fit a U‑shaped kitchen').shape, 'u-shaped')
})

test('a kitchen-zone brief routes and fits a stepped room with wall cupboards and balanced tall units', () => {
  const brief = 'please use the available kitchen zones to create a nice rich kitchen. use wall units where possible and include balanced tall units where appropriate'
  assert.equal(isKitchenLayoutRequest(brief), true)
  const preferences = kitchenLayoutPreferences(brief)
  assert.equal(preferences.fillSpace, true)
  assert.equal(preferences.uppersOnAllRuns, true)
  assert.equal(preferences.balancedTall, true)
  assert.equal(preferences.pantriesAtEnds, undefined)
  assert.equal(resolveKitchenPreferences(preferences, { pantriesAtEnds: true }, {}).pantriesAtEnds, undefined)

  const floor = kitchenFloor()
  const corners = [{ x: 0, y: 0 }, { x: 5.17, y: 0 }, { x: 5.17, y: 2.72 },
    { x: 8.63, y: 2.72 }, { x: 8.63, y: 7.35 }, { x: 0, y: 7.35 }]
  floor.walls = corners.map((start, index) => ({ id: `w${index}`, kind: 'external', start,
    end: corners[(index + 1) % corners.length], thickness: .3, height: 2.65 }))
  for (const [index, center, width] of [[0, 2.55, 1.1], [1, 1.25, 1], [2, 1.65, 1.2]]) {
    floor.walls[index].openings = [{ id: `window-${index}`, modelId: 'window', center, bottom: 1.05, width, height: 1 }]
  }
  floor.walls[3].openings = [{ id: 'door', modelId: 'door', center: 2.35, bottom: 0, width: 1.1, height: 2.05 }]
  const boxes = [
    { minX: -.01, minY: .155, maxX: 1.25, maxY: 7.05 },
    { minX: 0, minY: .15, maxX: 4.95, maxY: 1.4 },
    { minX: 4, minY: -.07, maxX: 5.35, maxY: 3.4 },
    { minX: 4, minY: 2.85, maxX: 8.65, maxY: 4.34 },
  ]
  const result = plan(floor, brief, undefined, boxes)
  assert.ok('option' in result, JSON.stringify(result))
  assert.equal(result.shape, 'separate')
  assert.match(result.option.proposal.narrative!.explanation, /all 4 marked zones/)
  const pantries = result.option.edits.modelDefinitions!.filter(item => item.kitchenUnitDesign?.unitType === 'tall')
  assert.equal(pantries.length, 2)
  assert.equal(pantries[0].width, pantries[1].width)
  floor.roomHeight = 2.05
  const lowCeiling = plan(floor, brief, undefined, boxes)
  assert.ok('option' in lowCeiling, JSON.stringify(lowCeiling))
  assert.ok(lowCeiling.option.edits.modelDefinitions!.every(item => item.kitchenUnitDesign?.unitType !== 'tall'))
})

test('creates a styled layout with supported widths and wall attachments without altering the source', () => {
  const floor = kitchenFloor()
  const result = plan(floor, 'Straight kitchen')
  assert.ok('option' in result, JSON.stringify(result))
  const { proposal, edits } = result.option
  assert.ok(edits.models.some(model => model.wallAttachment && model.height === 1.4))
  assert.ok(edits.modelDefinitions?.some(model => model.kitchenUnitDesign?.unitType === 'tall'))
  const supported = new Set(kitchenUnitTemplates.flatMap(template => [...template.widths]))
  for (const { kitchenUnitDesign: design } of edits.modelDefinitions!) {
    assert.ok(design && design.styleId === style.id && design.doorStyle === 'raised-panel' && design.frontMaterialId === 'wood')
    assert.ok(supported.has(Math.round(design.width * 1000)))
  }
  const [applied] = materializeProposalFloors([floor], proposal.floorId, edits)!
  assert.deepEqual(floor.models, [])
  assert.deepEqual(applied.models, edits.models)
  assert.deepEqual(applied.walls, floor.walls)
})

test('cabinet preferences come from the brief and a layout selection may override shape', () => {
  const brief = kitchenLayoutPreferences('Keep the wall above the worktop bare and put a full-height pantry at each end.')
  const inferred = { uppers: false, underWindow: null, tall: true, pantriesAtEnds: true }
  const resolved = resolveKitchenPreferences(brief, inferred, {})
  assert.equal(resolved.uppers, false)
  assert.equal(resolved.pantriesAtEnds, true)
  assert.equal(resolveKitchenPreferences(brief, inferred, { shape: 'l-shaped' }).shape, 'l-shaped')
  const underWindow = kitchenLayoutPreferences('Put base cabinets underneath the window.')
  assert.equal(resolveKitchenPreferences(underWindow, { underWindow: false }, {}).underWindow, true)
})

test('Best fit uses the three marked walls and fits requested eye-level cabinets around low windows', () => {
  const floor = kitchenFloor()
  const corners = [{ x: 0, y: 0 }, { x: 6.12, y: 0 }, { x: 6.12, y: 2 },
    { x: 8.37, y: 2 }, { x: 8.37, y: 5.74 }, { x: 0, y: 5.74 }]
  floor.walls = corners.map((start, index) => ({ id: `w${index}`, kind: 'external', start,
    end: corners[(index + 1) % corners.length], thickness: .3, height: 2.65 }))
  const windows = [1.6, 4.55].map((center, index) => ({ id: `window-${index}`, modelId: 'window', center, bottom: .9, width: 1, height: 1.2 }))
  floor.walls[0].openings = windows
  floor.walls[3].openings = [{ id: 'door', modelId: 'door', center: 1.75, bottom: 0, width: 1.5, height: 2.05 }]
  const boxes = [
    { minX: .14, minY: .14, maxX: .86, maxY: 5.6 },
    { minX: .14, minY: .14, maxX: 5.98, maxY: .86 },
    { minX: 5.25, minY: .14, maxX: 5.98, maxY: 2 },
  ]
  const brief = kitchenLayoutPreferences('Please use base and eye-level wall cabinets')
  const preferences = resolveKitchenPreferences(brief, { uppers: false, tall: true }, {})
  assert.equal(preferences.uppers, true)
  assert.equal(preferences.tall, false)
  const room = buildWallTopology(floor.walls).rooms[0]!
  const plan = planKitchenChoices({ floor, floors: [floor], room, style, preferences, definitions: new Map(), boxes,
    id: 'preview', projectId: 'project', revision: '1' })
  assert.ok('choices' in plan)
  const result = plan.choices[0]
  assert.equal(result.shape, 'separate')
  assert.equal(result.upperWallCount, 3)
  assert.match(result.option.proposal.narrative!.explanation, /all 3 marked zones/)
  const left = plan.walls.find(wall => wall.start.x < .2 && wall.end.x < .2)!
  const [startMm, endMm] = left.freeMm[0]
  assert.equal(plan.fit({ shape: 'straight', runs: [{ wall: left.id, startMm, endMm }] }), undefined)
  for (const [index, model] of result.option.edits.models.entries()) {
    const cabinet = result.option.edits.modelDefinitions![index]
    assert.notEqual(cabinet.kitchenUnitDesign?.unitType, 'tall')
    if (model.position.y > .2) continue
    const center = model.wallAttachment?.offset ?? model.position.x
    assert.ok(windows.every(window => Math.abs(window.center - center) >= (window.width + cabinet.width) / 2 - .002))
  }
})

test('a chosen area without a wall prevents an incomplete preview even if the model proposes a valid run elsewhere', () => {
  const floor = kitchenFloor()
  const room = buildWallTopology(floor.walls).rooms[0]!
  const boxes = [
    { minX: 1.12, minY: 1.95, maxX: 5.85, maxY: 2.87 },
    { minX: 3, minY: 3.55, maxX: 3.85, maxY: 4.4 },
  ]
  const result = planKitchenChoices({ floor, floors: [floor], room, style, preferences: kitchenLayoutPreferences('Base units only'),
    definitions: new Map(), boxes, id: 'preview', projectId: 'project', revision: '1', allowRunDesign: true })
  assert.ok('choices' in result)
  assert.equal(result.choices.length, 0)
  assert.match(result.areaIssue ?? '', /1 of the 2 chosen areas/)
  const wall = result.walls[0]
  const [startMm, endMm] = wall.freeMm[0]
  assert.equal(result.fit({ shape: 'straight', runs: [{ wall: wall.id, startMm, endMm }] }), undefined)
})

test('base and wall areas independently constrain their own cabinet level', () => {
  const floor = kitchenFloor()
  const room = buildWallTopology(floor.walls).rooms[0]!
  const boxes = [{ minX: 1.2, minY: 2.12, maxX: 5.8, maxY: 2.9 }]
  const wallBoxes = [{ minX: 6.03, minY: 2.9, maxX: 6.38, maxY: 4.6 }]
  const input = { floor, floors: [floor], room, style, preferences: kitchenLayoutPreferences('Base and wall cabinets'),
    definitions: new Map(), boxes, wallBoxes, id: 'preview', projectId: 'project', revision: '1' }
  const result = planKitchenLayout(input)
  assert.ok('option' in result, JSON.stringify(result))
  assert.equal(result.occupiedZones, 1)
  assert.equal(result.occupiedWallZones, 1)
  const walls = result.option.edits.models.filter(model => model.wallAttachment)
  assert.ok(walls.length)
  assert.ok(walls.every(model => model.wallAttachment!.wallId === 'w1'))
  assert.ok(result.option.edits.models.filter(model => !model.wallAttachment).every(model => model.position.y < 2.2))
  const invalid = planKitchenLayout({ ...input, wallBoxes: [{ minX: 3, minY: 3.1, maxX: 3.7, maxY: 4.6 }] })
  assert.ok('issue' in invalid)
  assert.match(invalid.issue, /0 of the 1 chosen wall areas/)
})

test('fits the mirrored corner, worktop and plinth on a rotated L-shaped layout', () => {
  for (const reverse of [false, true]) {
    const floor = kitchenFloor(5.5, 3.7, .43)
    if (reverse) floor.walls = floor.walls.map(wall => ({ ...wall, start: wall.end, end: wall.start }))
    const result = plan(floor, 'L-shaped kitchen with base units only')
    assert.ok('option' in result, JSON.stringify(result))
    assert.equal(result.shape, 'l-shaped')
    const { edits } = result.option
    const corner = edits.modelDefinitions!.find(model => model.kitchenUnitDesign?.fittedCorner)!
    const placed = edits.models.find(model => model.modelId === corner.id)!
    const group = createKitchenUnitGeometry(corner.kitchenUnitDesign!)
    group.updateMatrixWorld()
    const cornerFront = group.getObjectByName('corner-front-join')
    const cornerPlinth = group.getObjectByName('corner-plinth-join')
    assert.ok(cornerFront instanceof Mesh && cornerPlinth instanceof Mesh)
    assert.ok(Math.abs(new Box3().setFromObject(cornerPlinth).max.z - corner.depth) < .00001)
    assert.ok(Math.abs(new Box3().setFromObject(cornerFront).max.z - corner.depth) < .00001)
    const returnUnit = edits.models.find(model => Math.abs(Math.cos(model.rotation - placed.rotation)) < .01)!
    assert.ok(returnUnit)
    const distanceAlongReturn = -(returnUnit.position.x - placed.position.x) * Math.sin(placed.rotation) +
      (returnUnit.position.y - placed.position.y) * Math.cos(placed.rotation)
    const returnWidth = edits.modelDefinitions!.find(model => model.id === returnUnit.modelId)!.width
    assert.ok(Math.abs(distanceAlongReturn - returnWidth / 2 - corner.depth) < .003)
  }
})

test('fits handed wall corners with fixed panels and flush return fillers across a marked U', () => {
  for (const reverse of [false, true]) {
    const floor = kitchenFloor()
    if (reverse) floor.walls = floor.walls.map(wall => ({ ...wall, start: wall.end, end: wall.start }))
    const room = buildWallTopology(floor.walls).rooms[0]!
    const boxes = [
      { minX: 1.13, minY: 2.13, maxX: 6.37, maxY: 2.86 },
      { minX: 1.13, minY: 2.13, maxX: 1.86, maxY: 5.53 },
      { minX: 5.64, minY: 2.13, maxX: 6.37, maxY: 5.53 },
    ]
    const result = planKitchenLayout({ floor, floors: [floor], room, style,
      preferences: kitchenLayoutPreferences('U-shaped kitchen with base and wall cabinets'), definitions: new Map(),
      boxes, wallBoxes: boxes, id: 'preview', projectId: 'project', revision: '1' })
    assert.ok('option' in result, JSON.stringify(result))
    assert.equal(result.occupiedWallZones, 3)
    const { models, modelDefinitions } = result.option.edits
    const uppers = models.flatMap(model => {
      const attachment = model.wallAttachment
      if (!attachment) return []
      const definition = modelDefinitions!.find(item => item.id === model.modelId)!
      const design = definition.kitchenUnitDesign!
      const geometry = createKitchenUnitGeometry(design)
      const wall = floor.walls.find(item => item.id === attachment.wallId)!
      const rear = getWallMountedObjectDisplayPoint(wall, attachment, 0)
      geometry.position.set(rear.x, model.height!, rear.y)
      geometry.rotation.y = -model.rotation
      geometry.updateMatrixWorld(true)
      return [{ design, geometry }]
    })
    const corners = uppers.filter(unit => unit.design.fittedCorner)
    const returns = uppers.filter(unit => unit.design.endFiller)
    assert.equal(corners.length, 2)
    assert.equal(returns.length, 2)
    for (const { geometry } of corners) {
      assert.equal(geometry.children.filter(part => part.name === 'handle-bar').length, 1)
      const blank = new Box3().setFromObject(geometry.getObjectByName('corner-blank')!)
      assert.ok(returns.some(({ geometry }) => new Box3().setFromObject(geometry.getObjectByName('end-filler')!)
        .expandByScalar(.002).intersectsBox(blank)))
    }
    for (const [index, first] of uppers.entries()) {
      const firstBox = new Box3().setFromObject(first.geometry).expandByScalar(-.002)
      for (const second of uppers.slice(index + 1)) {
        if (Math.abs(Math.cos(first.geometry.rotation.y - second.geometry.rotation.y)) > .01) continue
        // Check individual parts so a handle away from the junction doesn't enlarge the whole cabinet.
        for (const part of second.geometry.children) {
          const secondBox = new Box3().setFromObject(part).expandByScalar(-.002)
          if (!firstBox.intersectsBox(secondBox)) continue
          assert.ok(first.geometry.children.every(item => !new Box3().setFromObject(item).expandByScalar(-.002)
            .intersectsBox(secondBox)), 'perpendicular wall cabinets and hardware must have clear space')
        }
      }
    }
  }
})

test('reserves door clearance and rejects a room without room to work in front of the cabinets', () => {
  const floor = kitchenFloor(5.5, 1.85)
  floor.walls[0].openings = [{ id: 'patio', modelId: 'door', center: 2.7, width: 2.5, bottom: 0, height: 2.1 }]
  const result = plan(floor, 'Straight kitchen with base units only')
  assert.ok('option' in result, JSON.stringify(result))
  for (const model of result.option.edits.models) {
    const definition = result.option.edits.modelDefinitions!.find(item => item.id === model.modelId)!
    const span = (Math.abs(Math.cos(model.rotation)) * definition.width + Math.abs(Math.sin(model.rotation)) * definition.depth) / 2
    const center = model.position.x - Math.sin(model.rotation) * definition.depth / 2
    assert.ok(center + span <= 2.3 || center - span >= 5.1)
  }

  assert.match((plan(kitchenFloor(1.6, 1.6), 'Straight kitchen') as { issue: string }).issue, /clear space/)
})

test('a point light leaves both marked utility worktop runs clear', () => {
  const floor = kitchenFloor(3.21, 3.319)
  const room = buildWallTopology(floor.walls).rooms[0]!
  const light: ModelDefinition = { id: 'point-light', name: 'Point Light', category: 'Lighting', color: '#ffffff',
    width: .25, depth: .25, height: .25, isLight: true, lightKind: 'point', shape: 'light' }
  const model = { id: 'utility-light', modelId: light.id, position: { x: 2.712, y: 3.63 },
    height: 1.82, lightEnabled: false, rotation: 0, scale: 1 }
  const boxes = [
    { minX: 1.13, maxX: 1.85, minY: 2.15, maxY: 5.169 },
    { minX: 1.15, maxX: 4.06, minY: 4.469, maxY: 5.189 },
  ]
  const preferences = resolveKitchenPreferences(kitchenLayoutPreferences(''), {}, {}, true)
  const input = { floor, floors: [floor], room, style, preferences, boxes, definitions: new Map([[light.id, light]]),
    id: 'utility', projectId: 'project', revision: '1' }
  const clear = planKitchenChoices(input)
  assert.ok('choices' in clear && clear.choices[0]?.shape === 'l-shaped')
  const litFloor = { ...floor, models: [model] }
  const lit = planKitchenChoices({ ...input, floor: litFloor, floors: [litFloor] })
  assert.ok('choices' in lit)
  assert.deepEqual(lit.walls, clear.walls)
  assert.deepEqual(lit.choices[0]?.option.edits, clear.choices[0].option.edits)

  const obstacle = { ...light, name: 'Floor box', isLight: false, shape: 'box' } satisfies ModelDefinition
  const blocked = planKitchenChoices({ ...input, floor: litFloor, floors: [litFloor], definitions: new Map([[light.id, obstacle]]) })
  assert.ok('choices' in blocked && blocked.walls.some(wall => wall.freeMm.length > 1))
})

test('uses the base space under a high window while keeping wall units and pantry clear of glazing', () => {
  const floor = kitchenFloor(5.5, 2.65)
  floor.walls[0].openings = [{ id: 'window', modelId: 'window', center: 2.75, width: 5, bottom: 1.05, height: 1 }]
  const furniture: ModelDefinition = { id: 'bench', name: 'Bench', category: 'Furniture',
    color: '#332f29', width: 5.2, height: .8, depth: .5, shape: 'box' }
  floor.models = [{ id: furniture.id, modelId: furniture.id, position: { x: 3.75, y: 4.25 }, rotation: 0, scale: 1 }]
  const result = plan(floor, 'Straight kitchen', new Map([[furniture.id, furniture]]))
  assert.ok('option' in result, JSON.stringify(result))
  assert.ok(result.option.edits.models.every(model => model.position.y < 2.2))
  assert.ok(result.option.edits.modelDefinitions!.every(({ kitchenUnitDesign }) => kitchenUnitDesign?.unitType === 'base'))
})

test('a requested continuous run chooses a shorter window wall and explains a low sill', () => {
  const floor = kitchenFloor()
  floor.walls[1].openings = [{ id: 'window', modelId: 'window', center: 1.85, width: 1.4, bottom: 1.08, height: 1 }]
  const result = plan(floor, 'Straight kitchen with units flowing under the window')
  assert.ok('option' in result, JSON.stringify(result))
  assert.match(result.option.proposal.narrative!.explanation, /continuous worktop/)
  assert.ok(result.option.edits.models.every(model => model.position.x > 6.3))
  assert.ok(result.option.edits.models.some(model => {
    const definition = result.option.edits.modelDefinitions!.find(item => item.id === model.modelId)!
    return definition.kitchenUnitDesign?.unitType === 'base' && Math.abs(model.position.y - 3.85) <= definition.width / 2
  }))
  floor.walls[1].openings[0].bottom = .85
  const tooLow = plan(floor, 'Straight kitchen with cabinets underneath the window')
  assert.ok('issue' in tooLow)
  assert.match(tooLow.issue, /sill is too low/)
})

test('boxes limit the cabinet footprints and can guide a joined L beneath a window', () => {
  const floor = kitchenFloor()
  floor.walls[1].openings = [{ id: 'window', modelId: 'window', center: 1.85, width: 1.4, bottom: 1.08, height: 1 }]
  const right = { minX: 5.7, minY: 2.6, maxX: 6.55, maxY: 5.75 }
  const bottom = { minX: 2.4, minY: 4.9, maxX: 6.55, maxY: 5.75 }
  const layout = plan(floor, 'L-shaped kitchen with base units only beneath the window', undefined, [right, bottom])
  assert.ok('option' in layout, JSON.stringify(layout))
  assert.equal(layout.shape, 'l-shaped')
  const placed = layout.option.edits.models
  assert.ok(placed.some(model => model.position.y > 5.5))
  assert.ok(placed.some(model => model.position.x > 6.3))
  assert.ok(placed.every(model => model.position.x > 6.3 || model.position.y > 5.5))
  const shallow = plan(floor, 'Straight kitchen', undefined, [{ ...right, minX: 6.1 }])
  assert.ok('issue' in shallow)
  assert.match(shallow.issue, /inside the boxes/)
})

test('fits wall units on both requested walls and leaves the window clear', () => {
  const floor = kitchenFloor()
  const window = { id: 'window', modelId: 'window', center: 1.85, width: 1.4, bottom: 1.08, height: 1 }
  floor.walls[1].openings = [window]
  const boxes = [
    { minX: 5.7, minY: 2.6, maxX: 6.55, maxY: 5.75 },
    { minX: 2.4, minY: 4.9, maxX: 6.55, maxY: 5.75 },
  ]
  const brief = "Layout a kitchen in the available space. Please use both walls. I'd like wall units on both walls too."
  assert.equal(kitchenLayoutPreferences(brief).uppersOnAllRuns, true)
  const result = plan(floor, brief, undefined, boxes)
  assert.ok('option' in result, JSON.stringify(result))
  const uppers = result.option.edits.models.filter(model => model.wallAttachment)
  assert.deepEqual([...new Set(uppers.map(model => model.wallAttachment!.wallId))].sort(), ['w1', 'w2'])
  for (const model of uppers.filter(model => model.wallAttachment?.wallId === 'w1')) {
    const definition = result.option.edits.modelDefinitions!.find(item => item.id === model.modelId)!
    assert.ok(Math.abs(model.wallAttachment!.offset - window.center) >= (definition.width + window.width) / 2)
  }
  assert.match(result.option.proposal.narrative!.explanation, /Wall cabinets fit on both walls/)

  window.width = 3.2
  const blocked = plan(floor, brief, undefined, boxes)
  assert.ok('option' in blocked, JSON.stringify(blocked))
  assert.deepEqual([...new Set(blocked.option.edits.models.flatMap(model => model.wallAttachment?.wallId ?? []))], ['w2'])
  assert.match(blocked.option.proposal.warnings.join(' '), /Wall cabinets fit on 1 of the 2 walls/)
})

test('fills both cabinet zones and fits matching tall pantries at the open ends of the L', () => {
  const floor = kitchenFloor()
  floor.walls[1].openings = [{ id: 'window', modelId: 'window', center: 1.85, width: 1.4, bottom: 1.08, height: 1 }]
  const boxes = [
    { minX: 5.7, minY: 2.6, maxX: 6.55, maxY: 5.75 },
    { minX: 2.4, minY: 4.9, maxX: 6.55, maxY: 5.75 },
  ]
  const brief = 'Can you lay out a kitchen in the space provided, I’d like two tall units either side to frame the kitchen. Please use all available space and use two tall pantry units at either end.'
  const preferences = kitchenLayoutPreferences(brief)
  assert.equal(preferences.pantriesAtEnds, true)
  assert.equal(preferences.fillSpace, true)
  assert.equal(kitchenLayoutPreferences('Please ensure units run along both available walls.').twoWalls, true)
  const room = buildWallTopology(floor.walls).rooms[0]!
  const result = planKitchenChoices({ floor, floors: [floor], room, style, preferences, definitions: new Map(), boxes,
    id: 'preview', projectId: 'project', revision: '1' })
  assert.ok('fit' in result)
  assert.ok(result.choices.length && result.choices.every(choice => choice.shape === 'l-shaped'))
  const wall = result.walls.find(wall => wall.freeMm.some(([start, end]) => end - start > 3000))!
  const [startMm, endMm] = wall.freeMm[0]
  assert.equal(result.fit({ shape: 'straight', runs: [{ wall: wall.id, startMm, endMm }] }), undefined)
  const { option } = result.choices[0]
  const definitions = option.edits.modelDefinitions!
  const pantryDefinitions = definitions.filter(model => model.kitchenUnitDesign?.unitType === 'tall')
  assert.equal(pantryDefinitions.length, 2)
  assert.equal(pantryDefinitions[0].width, pantryDefinitions[1].width)
  const pantries = pantryDefinitions.map(definition => option.edits.models.find(model => model.modelId === definition.id)!)
  assert.ok(pantries.some(pantry => pantry.position.x > 6.3 && pantry.position.y < 3.15))
  assert.ok(pantries.some(pantry => pantry.position.y > 5.5 && pantry.position.x < 3))
  assert.match(option.proposal.narrative!.explanation, /Two \d+ mm tall pantries.*all 2 marked zones/)
})

test('frames a straight worktop with both pantries or reports that the pair cannot fit', () => {
  const floor = kitchenFloor()
  const brief = 'A straight kitchen with two tall pantries, one at each end.'
  const result = plan(floor, brief)
  assert.ok('option' in result)
  const definitions = result.option.edits.modelDefinitions!
  const base = result.option.edits.models.filter(model => !model.wallAttachment).sort((first, second) => {
    const xAxis = Math.abs(Math.cos(first.rotation)) > .5
    return xAxis ? first.position.x - second.position.x : first.position.y - second.position.y
  })
  assert.deepEqual(base.filter(model => definitions.find(definition => definition.id === model.modelId)?.kitchenUnitDesign?.unitType === 'tall'),
    [base[0], base.at(-1)])
  floor.roomHeight = 2.05
  const impossible = plan(floor, brief)
  assert.ok('issue' in impossible)
  assert.match(impossible.issue, /couldn’t fit a tall pantry at each end/)
})

test('a U-shaped galley joins two facing runs with fitted corners and a continuous worktop', () => {
  const floor = kitchenFloor(2.73, 4.1)
  const boxes = [
    { minX: .95, minY: 1.95, maxX: 1.8, maxY: 5.9 },
    { minX: 2.9, minY: 1.95, maxX: 3.8, maxY: 5.9 },
    { minX: .95, minY: 1.95, maxX: 3.8, maxY: 2.8 },
  ]
  const room = buildWallTopology(floor.walls).rooms[0]!
  const options = planKitchenChoices({ floor, floors: [floor], room, style, definitions: new Map(), boxes,
    preferences: kitchenLayoutPreferences('A galley-style kitchen in a U-shape with base units only'),
    id: 'preview', projectId: 'project', revision: '1' })
  assert.ok('fit' in options)
  const runs = options.walls.flatMap(wall => wall.freeMm.map(([startMm, endMm]) => ({ wall: wall.id, startMm, endMm })))
  const result = options.fit({ shape: 'u-shaped', runs })
  assert.ok(result)
  assert.equal(result.shape, 'u-shaped')
  assert.equal(result.aisleMm, 1228)
  const { models, modelDefinitions = [] } = result.option.edits
  assert.equal(modelDefinitions.filter(definition => definition.kitchenUnitDesign?.fittedCorner).length, 2)
  const bridge = models.filter(model => Math.abs(model.position.y - 2.151) < .001).map(model => {
    const definition = modelDefinitions.find(item => item.id === model.modelId)!
    return { start: model.position.x - definition.width / 2, end: model.position.x + definition.width / 2 }
  }).sort((a, b) => a.start - b.start)
  assert.ok(bridge.length > 1)
  assert.ok(Math.abs(bridge[0].start - (1.151 + .6)) <= .002)
  assert.ok(Math.abs(bridge.at(-1)!.end - (3.579 - .6)) <= .002)
  for (const [index, next] of bridge.slice(1).entries()) assert.ok(Math.abs(bridge[index].end - next.start) < .001)

  const filler = modelDefinitions.find(model => model.kitchenUnitDesign?.endFiller)!
  const group = createKitchenUnitGeometry(filler.kitchenUnitDesign!)
  group.updateMatrixWorld()
  assert.ok(group.getObjectByName('end-filler-plinth'))
  const worktop = new Box3().setFromObject(group.getObjectByName('worktop')!)
  assert.ok(Math.abs(worktop.max.x - worktop.min.x - filler.width) < .00001)
})

test('a galley uses the facing zones and a U cannot squeeze through a narrow aisle', () => {
  const floor = kitchenFloor(2.2, 4.1)
  const first = { minX: .95, minY: 1.95, maxX: 1.8, maxY: 5.9 }
  const second = { minX: 2.38, minY: 1.95, maxX: 3.25, maxY: 5.9 }
  const bridge = { minX: .95, minY: 1.95, maxX: 3.25, maxY: 2.8 }
  const narrow = plan(floor, 'U-shaped kitchen', undefined, [first, second, bridge])
  assert.ok('issue' in narrow)
  assert.match(narrow.issue, /950 mm of clear aisle/)
  const wider = kitchenFloor(2.73, 4.1)
  const result = plan(wider, 'Galley kitchen with base units only', undefined,
    [first, { ...second, minX: 2.9, maxX: 3.8 }])
  assert.ok('option' in result, JSON.stringify(result))
  assert.equal(result.shape, 'galley')
  assert.ok(result.option.edits.models.every(model => model.position.x < 1.2 || model.position.x > 3.5))
  assert.ok(!result.option.edits.modelDefinitions!.some(definition => definition.kitchenUnitDesign?.fittedCorner))
})

test('Best fit offers four feasible shapes before variations of the same footprint', () => {
  const floor = kitchenFloor()
  const room = buildWallTopology(floor.walls).rooms[0]
  const result = planKitchenChoices({ floor, floors: [floor], room, style, preferences: kitchenLayoutPreferences('Design a kitchen'),
    definitions: new Map(), id: 'preview', projectId: 'project', revision: '1' }, 4)
  assert.ok('choices' in result, JSON.stringify(result))
  assert.deepEqual(new Set(result.choices.map(choice => choice.shape)), new Set(['straight', 'l-shaped', 'galley', 'u-shaped']))
})
