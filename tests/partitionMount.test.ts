import assert from 'node:assert/strict'
import test from 'node:test'
import { mountPartition, partitionMounts } from '../src/partitionMount.ts'
import type { Wall } from '../src/types.ts'
import { buildWallGraph } from '../src/wallEngine/wallGraph.ts'

const host: Wall = { id: 'exterior', kind: 'external', start: { x: 0, y: 0 }, end: { x: 3, y: 0 }, height: 2.4, thickness: 0.4 }
const partition: Wall = { ...host, id: 'partition', kind: 'internal', thickness: 0.16, start: { x: 5, y: 0.1 }, end: host.end }

test('both flush mounts account for the two wall thicknesses, in either host direction', () => {
  for (const exterior of [host, { ...host, start: host.end, end: host.start }]) {
    const choices = partitionMounts(partition, 'end', exterior, host.end)
    const inset = (host.thickness - partition.thickness) / 2
    const quarter = host.thickness / 4
    assert.deepEqual(choices.map(m => m.point.y).sort((a, b) => a - b), [-inset, -quarter, 0, quarter, inset])
    for (const mount of choices.filter(choice => choice.label === 'Flush')) {
      const [{ updates }] = mountPartition(partition, 'end', mount, [host, partition])
      assert.equal(updates.start.y, updates.end.y)
      const attachments = buildWallGraph([host, { ...partition, ...updates }]).sideAttachments
      assert.ok(attachments.some(a => a.targetWallId === host.id && a.attachedEndpoint.endpoint === 'end'))
    }
  }
})

test('side mounts offer the near face and centre, preserving an oblique branch angle at its far end', () => {
  const branch = { ...partition, start: { x: 1, y: 3 }, end: { x: 2, y: 0.15 } }
  const [centre, face] = partitionMounts(branch, 'end', host, branch.end)
  assert.deepEqual(centre.point, { x: 2, y: 0 })
  assert.deepEqual(face.point, { x: 2, y: 0.2 })
  const [{ updates }] = mountPartition(branch, 'end', face, [host, branch])
  assert.deepEqual(updates, { start: branch.start, end: face.point })
})
