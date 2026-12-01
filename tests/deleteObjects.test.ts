import assert from 'node:assert/strict'
import test from 'node:test'
import { deleteProjectObjects } from '../src/deleteObjects.ts'
import type { FloorLevel, PlacedModel, SurfaceMaterialAssignment, Wall, WallOpening } from '../src/types.ts'

const model = (id: string, properties: Partial<PlacedModel> = {}): PlacedModel =>
  ({ id, modelId: 'window', position: { x: 0, y: 0 }, rotation: 0, scale: 1, ...properties })
const opening = (id: string): WallOpening => ({ id, modelId: 'window', center: 1, width: .5, height: 1, bottom: .8 })
const wall = (id: string, openings: WallOpening[] = []): Wall => ({ id, kind: 'external', start: { x: 0, y: 0 },
  end: { x: 4, y: 0 }, thickness: .3, height: 2.4, openings })
const floor: FloorLevel = { id: 'ground', name: 'Ground', elevation: 0, roomHeight: 2.4, slabThickness: .2,
  rooms: [], models: [], walls: [], roofs: [] }

test('deleting a wall removes the complete fitted bay and all its distributed openings and finishes', () => {
  const source = { ...floor, walls: [wall('front'), wall('return', [
    opening('bay:front:wall:return'), opening('bay:side'), opening('manual'),
  ])], models: [
    model('bay:front', { bayWindow: { id: 'bay', varietyId: 'v', face: 'centre' }, wallAttachment: { wallId: 'front', offset: 1, side: 1 } }),
    model('bay:side', { bayWindow: { id: 'bay', varietyId: 'v', face: 'left' }, wallAttachment: { wallId: 'return', offset: 1, side: 1 } }),
    model('chair'),
  ] }
  const finishes: SurfaceMaterialAssignment[] = ['bay:front:wall:return', 'manual'].map(id => ({ id, materialId: 'finish',
    target: { type: 'portal-floor', floorId: floor.id, wallId: 'return', openingId: id } }))
  const result = deleteProjectObjects([source, floor], finishes, { wallIds: ['front'] }, new Map())!
  assert.deepEqual(result.floors[0].models.map(m => m.id), ['chair'])
  assert.deepEqual(result.floors[0].walls.map(w => [w.id, w.openings?.map(o => o.id)]), [['return', ['manual']]])
  assert.deepEqual(result.assignments.map(a => a.id), ['manual'])
  assert.equal(result.floors[1], floor)
})

test('removing a roof removes its dormer and attached glazing in any model order', () => {
  const source: FloorLevel = { ...floor, roofs: [{ id: 'roof', type: 'up-and-over', width: 6, depth: 4,
    position: { x: 2, y: 2 }, rotation: 0, pitchDegrees: 35 }], models: [
    model('child', { dormerAttachment: { dormerId: 'dormer', offset: 0, bottom: .5 } }),
    model('dormer', { roofAttachment: { roofId: 'roof', surface: 'positive-x', localPosition: { x: 1, y: 0 } } }),
    model('chair'),
  ] }
  const result = deleteProjectObjects([source], [], { roofIds: ['roof'] }, new Map())!
  assert.deepEqual(result.floors[0].models.map(m => m.id), ['chair'])
  assert.deepEqual(result.floors[0].roofs, [])
  assert.equal(deleteProjectObjects(result.floors, [], { roofIds: ['roof'] }, new Map()), null)
})
