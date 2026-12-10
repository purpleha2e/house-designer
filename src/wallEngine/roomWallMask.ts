import type { WallMeshFace } from './wallMesh.ts'

export type RoomWallMaskFrame = {
  minU: number; maxU: number; bottom: number; top: number; tx: number; tz: number
  minShade: number; maxShade: number
  minCorner?: [number, number, number]; maxCorner?: [number, number, number]
}
type Frame = RoomWallMaskFrame
type Span = Frame & { faces: WallMeshFace[] }

/** A continuous room-facing wall gets one frame, including the pieces above
 * and beside its openings. Material partitions and grid UVs are independent. */
export function roomWallMaskFrames(
  faces: WallMeshFace[],
  cornerPlanes: ReadonlyMap<WallMeshFace, [number, number, number][]>,
) {
  const planes = new Map<string, Map<string, Span>>()
  for (const face of faces) {
    const room = face.roomSignature ?? face.maskRoomSignature
    if (!room || face.kind !== 'side' || Math.abs(face.normal[1]) > .001 || face.storeyBoundary ||
        face.materialSource.role === 'cap' || face.lightingReceiverPlane) continue
    const [nx, , nz] = face.normal
    const [x, , z] = face.vertices[0].position
    const key = JSON.stringify([room, ...[nx, nz, nx * x + nz * z].map(n => Math.round(n * 1000))])
    const walls = planes.get(key) ?? new Map<string, Span>()
    planes.set(key, walls)
    const span = walls.get(face.wallId) ?? { minU: Infinity, maxU: -Infinity, bottom: Infinity, top: -Infinity,
      tx: -nz, tz: nx, minShade: 0, maxShade: 0, faces: [] }
    for (const { position: [px, py, pz] } of face.vertices) {
      const u = px * span.tx + pz * span.tz
      span.minU = Math.min(span.minU, u)
      span.maxU = Math.max(span.maxU, u)
      span.bottom = Math.min(span.bottom, py)
      span.top = Math.max(span.top, py)
    }
    span.faces.push(face)
    walls.set(face.wallId, span)
  }
  const frames = new Map<WallMeshFace, Frame>()
  for (const walls of planes.values()) {
    let run: Frame | undefined
    for (const span of [...walls.values()].sort((a,b) => a.minU-b.minU)) {
      if (!run || span.minU > run.maxU + .002) run = { ...span }
      else {
        run.maxU = Math.max(run.maxU, span.maxU)
        run.bottom = Math.min(run.bottom, span.bottom)
        run.top = Math.max(run.top, span.top)
      }
      for (const face of span.faces) frames.set(face, run)
    }
  }
  // Only an inward turn blocks ambient light. Resolve each corner against
  // the ends of the complete run, so jambs and material splits add no bands.
  for (const [face, frame] of frames) {
    const [x, , z] = face.vertices[0].position
    const u = x * frame.tx + z * frame.tz
    for (const plane of cornerPlanes.get(face) ?? []) {
      const [nx, nz, d] = plane
      const slope = nx * frame.tx + nz * frame.tz
      if (Math.abs(slope) < .01) continue
      const cornerU = u + (d - nx * x - nz * z) / slope
      const normalDot = nx * face.normal[0] + nz * face.normal[2]
      const shade = normalDot <= 0 ? 1 : Math.min(1, Math.abs(slope))
      if (Math.abs(cornerU - frame.minU) < .002 && shade > frame.minShade) {
        frame.minShade = shade
        frame.minCorner = plane
      }
      if (Math.abs(cornerU - frame.maxU) < .002 && shade > frame.maxShade) {
        frame.maxShade = shade
        frame.maxCorner = plane
      }
    }
  }
  return frames
}
