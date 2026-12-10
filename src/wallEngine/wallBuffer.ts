import type { SelectableSurface } from '../types.ts'
import type { WallMeshFace, WallMeshSource, WallMeshVertex } from './wallMesh.ts'
import { wallLightingCornerPlanes } from './wallLightingCorners.ts'
import { conformWallRenderEdges } from './wallRenderEdges.ts'
import { roomWallMaskFrames, type RoomWallMaskFrame } from './roomWallMask.ts'

export type WallBufferGroup = {
  count: number
  faceIds: string[]
  materialIndex: number
  start: number
}

export type WallBufferMaterialSlot = {
  index: number
  source: WallMeshSource
}

export type WallBufferBuildOptions = {
  floorId: string
  groupBy?: 'face' | 'material' | 'pick'
  /** Render-only batching; use a separate face/pick payload for selection. */
  materialBatchKey?: (source: WallMeshSource) => string
}

type WallAttributeData = number[] | Float32Array
export type WallBufferGeometryPayload = {
  groups: WallBufferGroup[]
  materialSlots: WallBufferMaterialSlot[]
  normals: WallAttributeData
  pickTargets: Map<number, SelectableSurface>
  lightingReceiverOffsets: WallAttributeData
  /** XY maps the interior gradient. Z identifies an exterior facade. */
  roomMaskUv?: WallAttributeData
  lightingCornerPlanes: [WallAttributeData, WallAttributeData]
  positions: WallAttributeData
  uvs: WallAttributeData
}

/** Convert in the worker, then transfer ownership instead of deserializing
 * hundreds of thousands of boxed numbers on the editor's UI thread. */
export function transferWallBufferPayload(payload: WallBufferGeometryPayload) {
  const buffers: ArrayBuffer[] = []
  const pack = (values: WallAttributeData) => {
    const data = new Float32Array(values)
    buffers.push(data.buffer)
    return data
  }
  const packed: WallBufferGeometryPayload = { ...payload,
    positions: pack(payload.positions), normals: pack(payload.normals), uvs: pack(payload.uvs),
    lightingReceiverOffsets: pack(payload.lightingReceiverOffsets),
    ...(payload.roomMaskUv && { roomMaskUv: pack(payload.roomMaskUv) }),
    lightingCornerPlanes: [pack(payload.lightingCornerPlanes[0]), pack(payload.lightingCornerPlanes[1])],
  }
  return { payload: packed, buffers }
}

const QUAD_TRIANGLE_INDICES = [0, 1, 2, 0, 2, 3] as const
const REVERSED_QUAD_TRIANGLE_INDICES = [0, 2, 1, 0, 3, 2] as const

export function wallMeshSourceKey(source: WallMeshSource) {
  const role = source.openingReveal ? 'opening-reveal' : source.role ?? 'surface'
  return JSON.stringify([source.wallId, source.side, role, source.fragmentId])
}

function getOrCreateMaterialIndex(
  materialSlots: WallBufferMaterialSlot[],
  indicesBySource: Map<string, number>,
  source: WallMeshSource,
  key = wallMeshSourceKey(source),
) {
  const existingIndex = indicesBySource.get(key)
  if (existingIndex !== undefined) return existingIndex

  const slot = {
    index: materialSlots.length,
    source,
  }

  materialSlots.push(slot)
  const storedKey = wallMeshSourceKey(source)
  if (!indicesBySource.has(storedKey)) indicesBySource.set(storedKey, slot.index)
  return slot.index
}

function pickTargetFromSource(
  source: WallMeshSource,
  floorId: string,
): SelectableSurface | null {
  if (typeof source.side !== 'number') {
    return null
  }

  return {
    floorId,
    side: source.side,
    type: 'wall-face',
    wallId: source.wallId,
  }
}

function pickTargetFromFace(
  face: WallMeshFace,
  floorId: string,
  groupBy: NonNullable<WallBufferBuildOptions['groupBy']>,
): SelectableSurface | null {
  if (typeof face.pickSource.side !== 'number') {
    return null
  }

  if (groupBy !== 'face') {
    return pickTargetFromSource(face.pickSource, floorId)
  }

  return {
    floorId,
    fragmentId: face.faceId,
    side: face.pickSource.side,
    type: 'wall-surface-fragment',
    wallId: face.pickSource.wallId,
  }
}

function triangleWindingMatchesFaceNormal(face: WallMeshFace) {
  const [first, second, third] = face.vertices.map((vertex) => vertex.position)
  const firstEdge = [
    second[0] - first[0],
    second[1] - first[1],
    second[2] - first[2],
  ]
  const secondEdge = [
    third[0] - first[0],
    third[1] - first[1],
    third[2] - first[2],
  ]
  const triangleNormal = [
    firstEdge[1] * secondEdge[2] - firstEdge[2] * secondEdge[1],
    firstEdge[2] * secondEdge[0] - firstEdge[0] * secondEdge[2],
    firstEdge[0] * secondEdge[1] - firstEdge[1] * secondEdge[0],
  ]
  const normalDot =
    triangleNormal[0] * face.normal[0] +
    triangleNormal[1] * face.normal[1] +
    triangleNormal[2] * face.normal[2]

  return normalDot >= 0
}

function pushFaceBuffers({
  face,
  lightingReceiverOffsets,
  lightingCornerPlanes,
  cornerPlanes,
  normals,
  positions,
  uvs,
  conformed,
  roomMaskUv,
  maskFrame,
}: {
  face: WallMeshFace
  lightingReceiverOffsets: number[]
  lightingCornerPlanes: [number[], number[]]
  cornerPlanes: [number, number, number][]
  normals: number[]
  positions: number[]
  uvs: number[]
  conformed?: WallMeshVertex[]
  roomMaskUv?: number[]
  maskFrame?: RoomWallMaskFrame
}) {
  const start = positions.length / 3
  const triangleIndices = triangleWindingMatchesFaceNormal(face)
    ? QUAD_TRIANGLE_INDICES
    : REVERSED_QUAD_TRIANGLE_INDICES

  let vertices = triangleIndices.map(index => face.vertices[index])
  if (conformed) {
    const center: WallMeshVertex = { position: [0, 0, 0], uv: [0, 0] }
    for (const vertex of conformed) {
      for (const axis of [0, 1, 2] as const) center.position[axis] += vertex.position[axis] / conformed.length
      for (const axis of [0, 1] as const) center.uv[axis] += vertex.uv[axis] / conformed.length
    }
    const forward = triangleWindingMatchesFaceNormal(face)
    vertices = conformed.flatMap((a, i) => {
      const b = conformed[(i + 1) % conformed.length]
      return forward ? [center, a, b] : [center, b, a]
    })
  }
  vertices.forEach((vertex) => {
    if (roomMaskUv) {
      if (maskFrame) {
        const [x, y, z] = vertex.position
        const u = x * maskFrame.tx + z * maskFrame.tz
        const along = (u - maskFrame.minU) / Math.max(.001, maskFrame.maxU - maskFrame.minU)
        roomMaskUv.push(along * maskFrame.maxShade - (1 - along) * maskFrame.minShade,
          2 * (y - maskFrame.bottom) / Math.max(.001, maskFrame.top - maskFrame.bottom) - 1)
      } else roomMaskUv.push(0, 0)
      roomMaskUv.push(face.exteriorFacade ? 1 : 0)
    }
    const plane = face.lightingReceiverPlane
    const distance = plane ? plane[2] - plane[0] * vertex.position[0] - plane[1] * vertex.position[2] : 0
    lightingReceiverOffsets.push(plane ? plane[0] * distance : 0, 0, plane ? plane[1] * distance : 0)
    for (let i = 0; i < 2; i++) lightingCornerPlanes[i].push(...(cornerPlanes[i] ?? [0, 0, 0]))

    positions.push(...vertex.position)
    normals.push(...face.normal)
    uvs.push(...vertex.uv)
  })

  return {
    count: vertices.length,
    start,
  }
}

export function buildWallBufferGeometryPayload(
  faces: WallMeshFace[],
  { floorId, groupBy = 'material', materialBatchKey }: WallBufferBuildOptions,
): WallBufferGeometryPayload {
  const groups: WallBufferGroup[] = []
  const materialSlots: WallBufferMaterialSlot[] = []
  const normals: number[] = []
  const lightingReceiverOffsets: number[] = []
  const lightingCornerPlanes: [number[], number[]] = [[], []]
  const corners = wallLightingCornerPlanes(faces)
  const conformed = conformWallRenderEdges(faces)
  const pickTargets = new Map<number, SelectableSurface>()
  const positions: number[] = []
  const uvs: number[] = []
  const batchIndices = new Map<string, number>()
  const indicesBySource = new Map<string, number>()
  const batching = groupBy === 'material' && materialBatchKey
  const maskFrames = batching ? roomWallMaskFrames(faces, corners) : undefined
  const roomMaskUv = batching ? [] as number[] : undefined
  const materialIndexForFace = (face: WallMeshFace) => {
    if (batching) {
      const key = batching(face.materialSource)
      const existing = batchIndices.get(key)
      if (existing !== undefined) return existing
      const index = materialSlots.length
      batchIndices.set(key, index)
      materialSlots.push({ index, source: face.materialSource })
      return index
    }
    return getOrCreateMaterialIndex(materialSlots, indicesBySource,
      groupBy === 'pick' ? face.pickSource : face.materialSource,
      groupBy === 'face' ? face.faceId : undefined)
  }
  const faceEntries = faces.map((face, order) => ({
    face,
    materialIndex: materialIndexForFace(face),
    order,
  }))

  faceEntries
    .sort(
      (first, second) =>
        first.materialIndex - second.materialIndex || first.order - second.order,
    )
    .forEach(({ face, materialIndex }) => {
      // Continue corner attenuation across coplanar wall pieces. A short
      // end piece can be narrower than the lighting voxel at a bay return.
      const maskFrame = maskFrames?.get(face)
      const cornerPlanes = [...(corners.get(face) ?? [])]
      for (const plane of [maskFrame?.minCorner, maskFrame?.maxCorner]) {
        if (plane && !cornerPlanes.some(p => p.every((n, i) => Math.abs(n - plane[i]) < .0001))) cornerPlanes.push(plane)
      }
      const group = pushFaceBuffers({
        face,
        lightingReceiverOffsets,
        lightingCornerPlanes,
        cornerPlanes,
        normals,
        positions,
        uvs,
        conformed: conformed.get(face),
        roomMaskUv, maskFrame,
      })
      const pickTarget = pickTargetFromFace(face, floorId, groupBy)
      const previousGroup = groups[groups.length - 1]

      if (
        previousGroup &&
        previousGroup.materialIndex === materialIndex &&
        previousGroup.start + previousGroup.count === group.start
      ) {
        previousGroup.count += group.count
        previousGroup.faceIds.push(face.faceId)
      } else {
        groups.push({
          ...group,
          faceIds: [face.faceId],
          materialIndex,
        })
      }

      if (!batching && pickTarget && !pickTargets.has(materialIndex)) {
        pickTargets.set(materialIndex, pickTarget)
      }
    })

  return {
    groups,
    roomMaskUv,
    lightingReceiverOffsets,
    lightingCornerPlanes,
    materialSlots,
    normals,
    pickTargets,
    positions,
    uvs,
  }
}
