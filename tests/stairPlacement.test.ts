import assert from 'node:assert/strict'
import test from 'node:test'
import { snapStairApertureToWalls } from '../src/stairPlacement.ts'
import type { Wall } from '../src/types.ts'

const horizontalWall: Wall = {
  end: { x: 8, y: 0 },
  height: 2.4,
  id: 'wall',
  kind: 'external',
  start: { x: 0, y: 0 },
  thickness: 0.3,
}

const verticalWall: Wall = {
  ...horizontalWall,
  id: 'return',
  start: { x: 0, y: 0.15 },
  end: { x: 0, y: 8 },
  thickness: 0.1,
}

function snap(position: { x: number; y: number }, walls = [horizontalWall]) {
  return snapStairApertureToWalls({
    depth: 1,
    position,
    rotation: 0,
    scale: 1,
    walls,
    width: 1,
  })
}

test('snaps a stair aperture edge to a nearby wall face', () => {
  const result = snap({ x: 3, y: 0.8 })

  assert.ok(result)
  assert.equal(result.wallId, 'wall')
  assert.ok(Math.abs(result.position.y - 0.65) < 0.000001)
})

test('does not snap across a gap larger than 20cm', () => {
  assert.equal(snap({ x: 3, y: 0.86 }), null)
})

test('pushes an overlapping aperture out to the nearest wall face', () => {
  const result = snap({ x: 3, y: 0.4 })

  assert.ok(result)
  assert.ok(Math.abs(result.position.y - 0.65) < 0.000001)
})

test('ignores walls outside the longitudinal extent of the aperture', () => {
  assert.equal(snap({ x: 10, y: 0.4 }), null)
})

test('can snap against a wall supplied by an adjoining floor', () => {
  const upperWall = {
    ...horizontalWall,
    id: 'upper-wall',
  }
  const result = snap({ x: 3, y: 0.8 }, [upperWall])

  assert.equal(result?.wallId, 'upper-wall')
})

test('snaps using offset local bounds instead of a centred footprint', () => {
  const result = snapStairApertureToWalls({
    depth: 1,
    localBounds: { minX: -0.5, maxX: 0.5, minZ: 0, maxZ: 1 },
    position: { x: 3, y: 0.3 },
    rotation: 0,
    scale: 1,
    walls: [horizontalWall],
    width: 1,
  })

  assert.ok(result)
  assert.ok(Math.abs(result.position.y - 0.15) < 0.000001)
})

test('snaps flush to both walls of a corner, including a butt joint with different wall thicknesses', () => {
  const result = snap({ x: 0.72, y: 0.78 }, [horizontalWall, verticalWall])

  assert.ok(result)
  assert.ok(Math.abs(result.position.x - 0.55) < 1e-6)
  assert.ok(Math.abs(result.position.y - 0.65) < 1e-6)
  assert.deepEqual(snap(result.position, [horizontalWall, verticalWall])?.position, result.position)
})

test('finds the same corner when a wall is reversed or the stair already touches one face', () => {
  const reversed = { ...verticalWall, start: verticalWall.end, end: verticalWall.start }
  const result = snap({ x: 0.55, y: 0.78 }, [reversed, horizontalWall])

  assert.deepEqual(result?.position, { x: 0.55, y: 0.65 })
})

test('keeps the nearest single-wall snap when the other wall is too far away or the walls do not meet', () => {
  const detached = { ...verticalWall, start: { x: 0, y: 0.5 } }

  assert.deepEqual(snap({ x: 0.8, y: 0.78 }, [horizontalWall, verticalWall])?.position, { x: 0.8, y: 0.65 })
  assert.deepEqual(snap({ x: 0.72, y: 0.78 }, [horizontalWall, detached])?.position, { x: 0.72, y: 0.65 })
})

test('aligns both axes in a rotated corner using the projected stair bounds', () => {
  const turn = Math.PI / 4
  const rotate = ({ x, y }: { x: number; y: number }) => ({
    x: x * Math.cos(turn) - y * Math.sin(turn),
    y: x * Math.sin(turn) + y * Math.cos(turn),
  })
  const walls = [horizontalWall, verticalWall].map((wall) => ({
    ...wall, start: rotate(wall.start), end: rotate(wall.end),
  }))
  const result = snapStairApertureToWalls({ depth: 1, width: 1, scale: 1, rotation: turn, walls,
    position: rotate({ x: 0.72, y: 0.78 }) })
  const expected = rotate({ x: 0.55, y: 0.65 })

  assert.ok(result)
  assert.ok(Math.hypot(result.position.x - expected.x, result.position.y - expected.y) < 1e-6)
})

test('finds one translation that reaches both faces of an angled corner', () => {
  const sine = Math.sqrt(3) / 2
  const returnWall = { ...verticalWall, start: { x: 0, y: 0 }, end: { x: 4, y: 8 * sine } }
  const y = 0.65
  const x = (0.05 + (sine + 0.5) / 2 + y / 2) / sine
  const result = snap({ x: x + 0.12, y: y + 0.12 }, [horizontalWall, returnWall])

  assert.ok(result)
  assert.ok(Math.hypot(result.position.x - x, result.position.y - y) < 1e-6)
})
