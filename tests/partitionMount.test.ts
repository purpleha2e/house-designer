import assert from 'node:assert/strict'
import test from 'node:test'
import { closestPartitionMount, mountPartition, partitionMounts } from '../src/partitionMount.ts'
import type { Point, Wall } from '../src/types.ts'
import { getRenderedWalls } from '../src/wallGeometry.ts'
import { buildWallBodyPerimeters } from '../src/wallEngine/wallBodyPerimeter.ts'
import { buildWallGraph } from '../src/wallEngine/wallGraph.ts'
import { buildWallBodyPerimeterMeshFaces } from '../src/wallEngine/wallMesh.ts'
import { buildWallTopology } from '../src/wallTopology.ts'

const host: Wall = { id: 'exterior', kind: 'external', start: { x: 0, y: 0 }, end: { x: 3, y: 0 }, height: 2.4, thickness: 0.36 }
const partition: Wall = { ...host, id: 'partition', kind: 'internal', thickness: 0.16, start: { x: -2, y: 0 }, end: host.start }

test('the end of an exterior wall offers exactly the centre and both face alignments', () => {
  for (const exterior of [host, { ...host, start: host.end, end: host.start }]) {
    const hosts = getRenderedWalls([exterior])
    const choices = partitionMounts(partition.start, partition.thickness, hosts, { x: 0, y: 0 }, 0.08)
    assert.equal(choices.length, 3)
    assert.deepEqual(choices.filter(m => m.label === 'Centre').map(m => m.point), [host.start])
    for (const side of [-1, 1]) {
      const cursor = { x: -0.04, y: side * host.thickness / 2 }
      const hit = closestPartitionMount(choices, cursor)!
      assert.equal(hit.label, 'Flush')
      assert.ok(Math.abs(hit.point.y + side * partition.thickness / 2 - cursor.y) < 1e-9)
      const [{ updates }] = mountPartition(partition, 'end', hit, [exterior, partition])
      assert.deepEqual(updates.start, partition.start)
      const attachments = buildWallGraph([exterior, { ...partition, ...updates }]).sideAttachments
      assert.ok(attachments.some(a => a.targetWallId === exterior.id && a.attachedEndpoint.endpoint === 'end'))
    }
    assert.equal(closestPartitionMount(choices, { x: -0.05, y: 0 })?.label, 'Centre')
  }
})

test('a corner keeps the same three positions across the entire rendered end', () => {
  const exteriorReturn = { ...host, id: 'return', end: { x: 0, y: -3 } }
  const expected: Point[] = [{ x: 0, y: 0 }, { x: 0, y: -0.1 }, { x: 0, y: 0.1 }]
  for (const walls of [[exteriorReturn, host], [host, exteriorReturn]]) {
    const hosts = getRenderedWalls(walls)
    for (const y of [-0.18, -0.1, -0.05, 0, 0.05, 0.1, 0.18]) {
      const choices = partitionMounts(partition.start, partition.thickness, hosts, { x: -0.18, y }, 0.06)
      assert.deepEqual(choices.map(m => [m.point.x, +m.point.y.toFixed(8)]), expected.map(p => [p.x, p.y]))
    }
  }
})

test('side joins, distant ends and equal widths do not acquire extra snap points', () => {
  const hosts = getRenderedWalls([host])
  assert.deepEqual(partitionMounts({ x: 1, y: 2 }, partition.thickness, hosts, { x: 1, y: 0 }, 0.06), [])
  assert.deepEqual(partitionMounts({ x: 0, y: 2 }, partition.thickness, hosts, host.start, 0.06), [])
  assert.deepEqual(partitionMounts(partition.start, partition.thickness, hosts, { x: -0.35, y: 0 }, 0.06), [])
  assert.deepEqual(partitionMounts(partition.start, host.thickness, hosts, host.start, 0.06), [])
})

test('both handles keep the opposite endpoint and its attached wall in place', () => {
  const moving = { ...partition, start: { x: 2, y: 1 }, end: { x: 4, y: 1 } }
  const halfway = { ...partition, id: 'halfway', start: { x: 3, y: 1 }, end: { x: 3, y: 2 } }
  for (const endpoint of ['start', 'end'] as const) {
    const opposite = endpoint === 'start' ? 'end' : 'start'
    const fixed = { ...partition, id: 'fixed', start: moving[opposite], end: { ...moving[opposite], y: 2 } }
    const point = { ...moving[endpoint], y: 0.8 }
    const updates = mountPartition(moving, endpoint, { point, label: 'Flush' }, [moving, fixed, halfway])
    assert.deepEqual(updates[0].updates, { start: moving.start, end: moving.end, [endpoint]: point })
    assert.equal(updates.some(update => update.wallId === fixed.id), false)
    assert.deepEqual(updates[1].updates, { start: { x: 3, y: 0.9 }, end: halfway.end })
  }
})

test('the face alignment remains distinct in the plan and wall graph for nearly equal widths', () => {
  const narrow = { ...partition, thickness: 0.34 }
  const otherLeg = { ...host, id: 'return', end: { x: 0, y: -3 } }
  const hosts = [otherLeg, host]
  const choices = partitionMounts(narrow.start, narrow.thickness, getRenderedWalls(hosts), host.start, 0.06)
  const target = choices.find(m => m.point.y > 0)!
  const [{ updates }] = mountPartition(narrow, 'end', target, [...hosts, narrow])
  for (const walls of [[...hosts, { ...narrow, ...updates }], [{ ...narrow, ...updates }, ...hosts]]) {
    const topology = buildWallTopology(walls, { detectRooms: false })
    assert.deepEqual(topology.renderedWallsById.get(narrow.id)!.wall.end, target.point)
    assert.deepEqual(topology.renderedWallsById.get(host.id)!.wall.start, host.start)
    const attachments = buildWallGraph(walls).sideAttachments
    assert.ok(attachments.some(a => a.targetWallId === host.id && a.attachedEndpoint.wallId === narrow.id))
  }
})

test('a face-aligned continuation preserves the joined corner in plan and mesh', () => {
  const vertical = { ...host, id: 'return', end: { x: 0, y: -3 } }
  const hosts = [vertical, host]
  const choices = partitionMounts(partition.start, partition.thickness, getRenderedWalls(hosts), host.start, 0.06)
  const target = choices.find(mount => mount.point.y < 0)!
  const [{ updates }] = mountPartition(partition, 'end', target, [...hosts, partition])
  const walls = [...hosts, { ...partition, ...updates }]
  const plan = buildWallBodyPerimeters(walls)
  assert.deepEqual(plan.diagnostics, [])
  assert.equal(plan.perimeters.length, 1)
  assert.equal(plan.perimeters[0].holes.length, 0)
  const outer = host.thickness / 2
  assert.ok(plan.perimeters[0].outline.some(p => Math.hypot(p.x + outer, p.y - outer) < 1e-6))

  const partitionFaces = buildWallBodyPerimeterMeshFaces(walls)
    .filter(face => face.kind === 'side' && face.materialSource.wallId === partition.id)
  assert.equal(partitionFaces.filter(face => face.vertices.some(({ position }) => Math.abs(position[0] + outer) < 1e-6)).length, 2)
})
