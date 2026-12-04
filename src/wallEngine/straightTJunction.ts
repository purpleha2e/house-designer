import type { Wall } from '../types.ts'
import type { WallEndpointKey } from './wallGraph.ts'

type Arm = { wall: Wall; endpoint: WallEndpointKey }
const epsilon = 1e-6

/** A split straight wall and an incoming branch within 15 degrees of perpendicular. */
export function getStraightTJunction(arms: Arm[]) {
  if (arms.length !== 3) return null
  const directions = arms.map(({ wall, endpoint }) => {
    const joint = wall[endpoint]
    const far = wall[endpoint === 'start' ? 'end' : 'start']
    const dx = far.x - joint.x, dy = far.y - joint.y
    const length = Math.hypot(dx, dy)
    return { x: dx / length, y: dy / length, length, joint }
  })
  if (directions.some(d => d.length < epsilon ||
    Math.hypot(d.joint.x - directions[0].joint.x, d.joint.y - directions[0].joint.y) > epsilon)) return null
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3, k = (i + 2) % 3
    const axis = directions[i], other = directions[j], branch = directions[k]
    if (Math.hypot(axis.x + other.x, axis.y + other.y) > epsilon ||
      arms[i].wall.kind !== arms[j].wall.kind ||
      Math.abs(axis.x * branch.x + axis.y * branch.y) > Math.sin(Math.PI / 12)) continue
    return { run: [arms[i], arms[j]], axis, branch: arms[k], branchDirection: branch, otherLength: other.length }
  }
  return null
}

/** Slide all three tips together along the run, keeping the far end of the branch fixed. */
export function squareTJunction(arms: Arm[], branchWallId?: string) {
  const tee = getStraightTJunction(arms)
  if (!tee || (branchWallId !== undefined && tee.branch.wall.id !== branchWallId)) return null
  const { axis, branchDirection, otherLength } = tee
  const shift = (axis.x * branchDirection.x + axis.y * branchDirection.y) * branchDirection.length
  if (Math.abs(shift) <= epsilon || shift >= axis.length - epsilon || shift <= -otherLength + epsilon) return null
  const point = { x: axis.joint.x + axis.x * shift, y: axis.joint.y + axis.y * shift }
  return arms.map(({ wall, endpoint }) => ({
    wallId: wall.id,
    updates: { start: wall.start, end: wall.end, [endpoint]: point },
  }))
}
