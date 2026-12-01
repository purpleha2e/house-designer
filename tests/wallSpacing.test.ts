import assert from 'node:assert/strict'
import test from 'node:test'
import { getParallelWallSpacing } from '../src/wallSpacing.ts'

test('parallel wall spacing is perpendicular and accounts for both wall thicknesses', () => {
  const fixed = { start: { x: 0, y: 0 }, end: { x: 4, y: 3 }, thickness: .1 }
  const moving = { start: { x: 1.6, y: 6.2 }, end: { x: -2.4, y: 3.2 }, thickness: .3 }
  for (const [anchor, other, sign] of [[fixed, moving, 1], [moving, fixed, -1]] as const) {
    const spacing = getParallelWallSpacing(anchor, other)!
    assert.ok(Math.abs(spacing.clearGap - 3.8) < 1e-10)
    assert.deepEqual(spacing.direction, { x: -.6 * sign, y: .8 * sign })
  }
})

test('coincident, skew and zero-length walls do not have a clear parallel spacing', () => {
  const wall = { start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness: .1 }
  assert.equal(getParallelWallSpacing(wall, wall), null)
  assert.equal(getParallelWallSpacing(wall, { ...wall, end: { x: 4, y: 1 } }), null)
  assert.equal(getParallelWallSpacing(wall, { ...wall, end: wall.start }), null)
})
