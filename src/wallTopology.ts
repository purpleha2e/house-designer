import * as polygonClipping from 'polygon-clipping'
import type { FloorLevel, Point, Room, Wall } from './types'
import { getRenderedWalls, getWallPolygon, wallEndpointMergeTolerance, type RenderedWall } from './wallGeometry.ts'

export const EXTERNAL_WALL_NODE_MERGE_METERS = 0.25
const GRAPH_EPSILON_METERS = 0.03
const MIN_ROOM_AREA_SQUARE_METERS = 0.5
export const WALL_TOPOLOGY_VERSION = 4
type ClippingPoint = [number, number]
type ClippingRing = ClippingPoint[]
type ClippingPolygon = ClippingRing[]
type ClippingMultiPolygon = ClippingPolygon[]
const polygonClippingRuntime = polygonClipping as typeof polygonClipping & {
  default?: typeof polygonClipping
}
const polygonUnion =
  polygonClippingRuntime.union ?? polygonClippingRuntime.default?.union
const polygonIntersection =
  polygonClippingRuntime.intersection ?? polygonClippingRuntime.default!.intersection

export type WallEndpoint = 'start' | 'end'

export type WallNodeConnection = {
  endpoint: WallEndpoint
  wall: Wall
}

export type WallNode = {
  id: string
  point: Point
  connections: WallNodeConnection[]
}

export type WallTopology = {
  nodes: WallNode[]
  rooms: DetectedRoom[]
  nodesByEndpoint: Map<string, WallNode>
  renderedWallsById: Map<string, RenderedWall>
  wallPolygonsById: Map<string, Point[]>
}

export type DetectedRoom = {
  area: number
  id: string
  polygon: Point[]
  signature: string
}

function distance(start: Point, end: Point) {
  return Math.hypot(end.x - start.x, end.y - start.y)
}

function getPointKey(point: Point, epsilon = GRAPH_EPSILON_METERS) {
  return `${Math.round(point.x / epsilon)}:${Math.round(point.y / epsilon)}`
}

function pointsEqual(firstPoint: Point, secondPoint: Point) {
  return distance(firstPoint, secondPoint) <= GRAPH_EPSILON_METERS
}

function getProjectionOnSegment(point: Point, start: Point, end: Point) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lengthSquared = dx * dx + dy * dy

  if (lengthSquared === 0) {
    return { point: start, rawT: 0, t: 0 }
  }

  const rawT = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared
  const t = Math.max(0, Math.min(1, rawT))

  return {
    point: {
      x: start.x + dx * t,
      y: start.y + dy * t,
    },
    rawT,
    t,
  }
}

function pointIsOnSegment(point: Point, start: Point, end: Point) {
  const projection = getProjectionOnSegment(point, start, end)

  return (
    projection.rawT >= -GRAPH_EPSILON_METERS &&
    projection.rawT <= 1 + GRAPH_EPSILON_METERS &&
    distance(point, projection.point) <= GRAPH_EPSILON_METERS
  )
}

function pointTouchesWallBody(point: Point, wall: Wall) {
  const projection = getProjectionOnSegment(point, wall.start, wall.end)

  return (
    projection.rawT >= -GRAPH_EPSILON_METERS &&
    projection.rawT <= 1 + GRAPH_EPSILON_METERS &&
    distance(point, projection.point) <=
      wall.thickness / 2 + GRAPH_EPSILON_METERS
  )
}

function pointTouchesFloorBoundary(point: Point, footprints: Point[][]) {
  return footprints.some(ring => ring.some((start, index) =>
    pointIsOnSegment(point, start, ring[(index + 1) % ring.length])))
}

function internalWallCanBoundRoom(wall: Wall, walls: Wall[], footprints: Point[][]) {
  if (wall.kind !== 'internal') {
    return true
  }

  return (['start', 'end'] as const).every((endpoint) =>
    pointTouchesFloorBoundary(wall[endpoint], footprints) ||
    walls.some(
      (otherWall) =>
        otherWall.id !== wall.id && pointTouchesWallBody(wall[endpoint], otherWall),
    ),
  )
}

function extendRoomDividerIntoAdjoiningWalls(
  renderedWall: RenderedWall,
  walls: Wall[],
  footprints: Point[][],
): RenderedWall {
  const { wall } = renderedWall

  if (wall.kind !== 'internal') {
    return renderedWall
  }

  const endpointTouchesAnotherWall = (endpoint: 'start' | 'end') =>
    pointTouchesFloorBoundary(wall[endpoint], footprints) ||
    walls.some(
      (otherWall) =>
        otherWall.id !== wall.id && pointTouchesWallBody(wall[endpoint], otherWall),
    )

  return {
    ...renderedWall,
    startExtension: endpointTouchesAnotherWall('start')
      ? Math.max(renderedWall.startExtension, GRAPH_EPSILON_METERS)
      : renderedWall.startExtension,
    endExtension: endpointTouchesAnotherWall('end')
      ? Math.max(renderedWall.endExtension, GRAPH_EPSILON_METERS)
      : renderedWall.endExtension,
  }
}

function pointIsInPolygon(point: Point, polygon: Point[]) {
  let isInside = false

  for (let index = 0, previousIndex = polygon.length - 1; index < polygon.length; previousIndex = index, index += 1) {
    const currentPoint = polygon[index]
    const previousPoint = polygon[previousIndex]

    if (pointIsOnSegment(point, previousPoint, currentPoint)) {
      return true
    }

    const intersects =
      currentPoint.y > point.y !== previousPoint.y > point.y &&
      point.x <
        ((previousPoint.x - currentPoint.x) * (point.y - currentPoint.y)) /
          (previousPoint.y - currentPoint.y) +
          currentPoint.x

    if (intersects) {
      isInside = !isInside
    }
  }

  return isInside
}

type WallPolygonEdgeSide = -1 | 1 | null

function getPolygonEdgeSide(index: number): WallPolygonEdgeSide {
  if (index === 0) {
    return 1
  }

  if (index === 2) {
    return -1
  }

  return null
}

function getPolygonEdges(polygon: Point[], wallId: string) {
  return polygon.map((start, index) => ({
    end: polygon[(index + 1) % polygon.length],
    side: getPolygonEdgeSide(index),
    start,
    wallId,
  }))
}

function getSignedArea(points: Point[]) {
  return (
    points.reduce((area, point, index) => {
      const nextPoint = points[(index + 1) % points.length]
      return area + point.x * nextPoint.y - nextPoint.x * point.y
    }, 0) / 2
  )
}

function getPolygonCentroid(points: Point[]) {
  if (points.length === 0) {
    return { x: 0, y: 0 }
  }

  return {
    x: points.reduce((total, point) => total + point.x, 0) / points.length,
    y: points.reduce((total, point) => total + point.y, 0) / points.length,
  }
}

function getRoomKey(points: Point[]) {
  return points
    .map((point) => getPointKey(point))
    .sort()
    .join('|')
}

function pointsAreClose(firstPoint: Point, secondPoint: Point) {
  return distance(firstPoint, secondPoint) <= GRAPH_EPSILON_METERS
}

function getOpenRingPoints(ring: ClippingRing) {
  const points = ring.map(([x, y]) => ({ x, y }))
  const firstPoint = points[0]
  const lastPoint = points[points.length - 1]

  return firstPoint && lastPoint && pointsAreClose(firstPoint, lastPoint)
    ? points.slice(0, -1)
    : points
}

function buildDetectedRoomsFromWallUnion(
  renderedWalls: RenderedWall[],
  footprints: Point[][],
): DetectedRoom[] {
  if (!polygonUnion) {
    return []
  }

  const rawWallPolygons: ClippingPolygon[] = renderedWalls.map((renderedWall) => [
    getWallPolygon(renderedWall).map((point) => [point.x, point.y]),
  ])

  // Fill the space outside an explicit slab boundary for room detection only.
  // Its empty interior behaves like a room perimeter without creating walls,
  // pick targets, roof supports or light occluders.
  if (footprints.length) {
    const points = [...footprints.flat(), ...renderedWalls.flatMap(({ wall }) => [wall.start, wall.end])]
    const margin = 1 + Math.max(0, ...renderedWalls.map(({ wall }) => wall.thickness))
    const minX = Math.min(...points.map(p => p.x)) - margin
    const minY = Math.min(...points.map(p => p.y)) - margin
    const maxX = Math.max(...points.map(p => p.x)) + margin
    const maxY = Math.max(...points.map(p => p.y)) + margin
    rawWallPolygons.push([
      [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]],
      ...footprints.map(ring => ring.map(({ x, y }): ClippingPoint => [x, y])),
    ])
  }

  // Adjacent wall faces can differ by a few floating-point bits. Snap their
  // polygon coordinates before union so a microscopic gap cannot merge rooms.
  const wallPolygons = rawWallPolygons.map((polygon) =>
    polygon.map((ring) =>
      ring.map(([x, y]): ClippingPoint => [
        Math.round(x * 1e6) / 1e6,
        Math.round(y * 1e6) / 1e6,
      ]),
    ),
  )

  if (wallPolygons.length === 0) {
    return []
  }

  const unionPolygons = polygonUnion as unknown as (
    ...polygons: ClippingPolygon[]
  ) => ClippingMultiPolygon
  let union: ClippingMultiPolygon

  try {
    union = unionPolygons(...wallPolygons)
  } catch (error) {
    try {
      union = unionPolygons(...rawWallPolygons)
    } catch (retryError) {
      console.warn('[HouseDesigner] Wall polygon union failed; using graph room detection.', error, retryError)
      return []
    }
  }
  const roomsByKey = new Map<string, DetectedRoom>()

  union.forEach((polygon) => {
    polygon.slice(1).forEach((ring) => {
      const roomPolygon = getOpenRingPoints(ring)
      const area = Math.abs(getSignedArea(roomPolygon))

      if (area < MIN_ROOM_AREA_SQUARE_METERS) {
        return
      }

      const roomKey = getRoomKey(roomPolygon)

      if (roomsByKey.has(roomKey)) {
        return
      }

      roomsByKey.set(roomKey, {
        area,
        id: `room-${roomsByKey.size + 1}`,
        polygon: roomPolygon,
        signature: roomKey,
      })
    })
  })

  return [...roomsByKey.values()]
}

function getSegmentIntersection(
  firstStart: Point,
  firstEnd: Point,
  secondStart: Point,
  secondEnd: Point,
) {
  const firstDx = firstEnd.x - firstStart.x
  const firstDy = firstEnd.y - firstStart.y
  const secondDx = secondEnd.x - secondStart.x
  const secondDy = secondEnd.y - secondStart.y
  const denominator = firstDx * secondDy - firstDy * secondDx

  if (Math.abs(denominator) <= 1e-9) {
    return null
  }

  const startDx = secondStart.x - firstStart.x
  const startDy = secondStart.y - firstStart.y
  const firstT = (startDx * secondDy - startDy * secondDx) / denominator
  const secondT = (startDx * firstDy - startDy * firstDx) / denominator

  if (
    firstT < -GRAPH_EPSILON_METERS ||
    firstT > 1 + GRAPH_EPSILON_METERS ||
    secondT < -GRAPH_EPSILON_METERS ||
    secondT > 1 + GRAPH_EPSILON_METERS
  ) {
    return null
  }

  return {
    firstT: Math.max(0, Math.min(1, firstT)),
    point: {
      x: firstStart.x + firstDx * firstT,
      y: firstStart.y + firstDy * firstT,
    },
    secondT: Math.max(0, Math.min(1, secondT)),
  }
}

type GraphEdge = {
  from: string
  side: WallPolygonEdgeSide
  wallId: string
  to: string
}

function loopUsesBothSidesOfAnyWall(
  wallSidesByWallId: Map<string, Set<WallPolygonEdgeSide>>,
) {
  return [...wallSidesByWallId.values()].some(
    (sides) => sides.has(1) && sides.has(-1),
  )
}

function normalizeDetectedRooms(rooms: DetectedRoom[]) {
  return rooms
    .sort((firstRoom, secondRoom) => {
      const firstCentroid = getPolygonCentroid(firstRoom.polygon)
      const secondCentroid = getPolygonCentroid(secondRoom.polygon)

      return firstCentroid.y - secondCentroid.y || firstCentroid.x - secondCentroid.x
    })
    .map((room, index) => ({
      ...room,
      id: `room-${index + 1}`,
    }))
}

function buildDetectedRooms(walls: Wall[], footprints: Point[][]): DetectedRoom[] {
  const roomBoundaryWalls = walls.filter((wall) =>
    internalWallCanBoundRoom(wall, walls, footprints),
  )
  // Rendering trims side-attached dividers back to the receiving wall face.
  // For polygon topology that edge-only contact is numerically fragile and can
  // leave the rooms connected. Extend eligible internal dividers slightly into
  // the adjoining body while calculating rooms only.
  const renderedWalls = getRenderedWalls(roomBoundaryWalls).map((renderedWall) =>
    extendRoomDividerIntoAdjoiningWalls(renderedWall, roomBoundaryWalls, footprints),
  )
  const unionRooms = buildDetectedRoomsFromWallUnion(renderedWalls, footprints)

  if (unionRooms.length > 0 || footprints.length > 0) {
    return normalizeDetectedRooms(unionRooms)
  }

  const wallPolygons = renderedWalls.map(getWallPolygon)
  const sourceSegments = renderedWalls.flatMap((renderedWall) =>
    getPolygonEdges(getWallPolygon(renderedWall), renderedWall.wall.id),
  )
  const splitPointsBySegment = sourceSegments.map((segment) => [
    { ...segment.start, t: 0 },
    { ...segment.end, t: 1 },
  ])

  for (const [segmentIndex, segment] of sourceSegments.entries()) {
    const splitPoints = splitPointsBySegment[segmentIndex]

    for (const [otherSegmentIndex, otherSegment] of sourceSegments.entries()) {
      if (otherSegmentIndex === segmentIndex) {
        continue
      }

      for (const point of [otherSegment.start, otherSegment.end]) {
        const projection = getProjectionOnSegment(point, segment.start, segment.end)

        if (
          projection.rawT >= -GRAPH_EPSILON_METERS &&
          projection.rawT <= 1 + GRAPH_EPSILON_METERS &&
          distance(point, projection.point) <= GRAPH_EPSILON_METERS
        ) {
          splitPoints.push({ ...projection.point, t: projection.t })
        }
      }

      for (const point of [segment.start, segment.end]) {
        const projection = getProjectionOnSegment(
          point,
          otherSegment.start,
          otherSegment.end,
        )

        if (
          projection.rawT >= -GRAPH_EPSILON_METERS &&
          projection.rawT <= 1 + GRAPH_EPSILON_METERS &&
          distance(point, projection.point) <= GRAPH_EPSILON_METERS
        ) {
          splitPoints.push({ ...point, t: getProjectionOnSegment(point, segment.start, segment.end).t })
        }
      }

      const intersection = getSegmentIntersection(
        segment.start,
        segment.end,
        otherSegment.start,
        otherSegment.end,
      )

      if (intersection) {
        splitPoints.push({ ...intersection.point, t: intersection.firstT })
      }
    }
  }

  const pointsByKey = new Map<string, Point>()
  const edges: GraphEdge[] = []
  const edgeKeys = new Set<string>()

  for (const [segmentIndex] of sourceSegments.entries()) {
    const uniqueSplitPoints = splitPointsBySegment[segmentIndex]
      .sort((firstPoint, secondPoint) => firstPoint.t - secondPoint.t)
      .reduce<Array<Point & { t: number }>>((points, point) => {
        if (!points.some((candidatePoint) => pointsEqual(candidatePoint, point))) {
          points.push(point)
        }

        return points
      }, [])

    for (let index = 0; index < uniqueSplitPoints.length - 1; index += 1) {
      const start = uniqueSplitPoints[index]
      const end = uniqueSplitPoints[index + 1]

      if (distance(start, end) <= GRAPH_EPSILON_METERS) {
        continue
      }

      const startKey = getPointKey(start)
      const endKey = getPointKey(end)
      const edgeKey = [startKey, endKey].sort().join('>')

      if (edgeKeys.has(edgeKey)) {
        continue
      }

      edgeKeys.add(edgeKey)
      pointsByKey.set(startKey, { x: start.x, y: start.y })
      pointsByKey.set(endKey, { x: end.x, y: end.y })
      edges.push({
        from: startKey,
        side: sourceSegments[segmentIndex].side,
        to: endKey,
        wallId: sourceSegments[segmentIndex].wallId,
      })
      edges.push({
        from: endKey,
        side: sourceSegments[segmentIndex].side,
        to: startKey,
        wallId: sourceSegments[segmentIndex].wallId,
      })
    }
  }

  const outgoingEdgesByPoint = new Map<string, GraphEdge[]>()

  for (const edge of edges) {
    outgoingEdgesByPoint.set(edge.from, [
      ...(outgoingEdgesByPoint.get(edge.from) ?? []),
      edge,
    ])
  }

  for (const outgoingEdges of outgoingEdgesByPoint.values()) {
    outgoingEdges.sort((firstEdge, secondEdge) => {
      const fromPoint = pointsByKey.get(firstEdge.from)!
      const firstToPoint = pointsByKey.get(firstEdge.to)!
      const secondToPoint = pointsByKey.get(secondEdge.to)!
      return (
        Math.atan2(firstToPoint.y - fromPoint.y, firstToPoint.x - fromPoint.x) -
        Math.atan2(secondToPoint.y - fromPoint.y, secondToPoint.x - fromPoint.x)
      )
    })
  }

  const visited = new Set<string>()
  const roomsByKey = new Map<string, DetectedRoom>()

  for (const edge of edges) {
    const startState = `${edge.from}>${edge.to}`

    if (visited.has(startState)) {
      continue
    }

    const loop: Point[] = []
    const loopWallIds = new Set<string>()
    const loopWallSidesByWallId = new Map<string, Set<WallPolygonEdgeSide>>()
    let currentEdge = edge
    const pathStates: string[] = []
    const pathStateSet = new Set<string>()

    for (let step = 0; step < edges.length + 1; step += 1) {
      const state = `${currentEdge.from}>${currentEdge.to}`

      if (visited.has(state) || pathStateSet.has(state)) {
        break
      }

      pathStates.push(state)
      pathStateSet.add(state)
      loop.push(pointsByKey.get(currentEdge.from)!)
      loopWallIds.add(currentEdge.wallId)
      loopWallSidesByWallId.set(
        currentEdge.wallId,
        loopWallSidesByWallId.get(currentEdge.wallId) ?? new Set(),
      )
      loopWallSidesByWallId.get(currentEdge.wallId)!.add(currentEdge.side)

      const outgoingEdges = outgoingEdgesByPoint.get(currentEdge.to) ?? []
      const reverseEdgeIndex = outgoingEdges.findIndex(
        (candidateEdge) => candidateEdge.to === currentEdge.from,
      )

      if (reverseEdgeIndex === -1) {
        break
      }

      const nextEdge =
        outgoingEdges[(reverseEdgeIndex - 1 + outgoingEdges.length) % outgoingEdges.length]

      currentEdge = nextEdge

      if (currentEdge.from === edge.from && currentEdge.to === edge.to) {
        pathStates.forEach((pathState) => visited.add(pathState))
        const area = getSignedArea(loop)
        const absoluteArea = Math.abs(area)

        if (
          absoluteArea >= MIN_ROOM_AREA_SQUARE_METERS &&
          loopWallIds.size >= 3 &&
          !loopUsesBothSidesOfAnyWall(loopWallSidesByWallId)
        ) {
          const roomKey = getRoomKey(loop)

          if (!roomsByKey.has(roomKey)) {
            roomsByKey.set(roomKey, {
              area: absoluteArea,
              id: `room-${roomsByKey.size + 1}`,
              polygon: loop,
              signature: roomKey,
            })
          }
        }

        break
      }
    }
  }

  const rooms = [...roomsByKey.values()].filter((room) => {
    const centroid = getPolygonCentroid(room.polygon)
    return !wallPolygons.some((wallPolygon) => pointIsInPolygon(centroid, wallPolygon))
  })
  const largestArea = Math.max(...rooms.map((room) => room.area), 0)
  const roomsWithoutOutsideFace =
    rooms.length > 1
      ? rooms.filter((room) => room.area < largestArea - GRAPH_EPSILON_METERS)
      : rooms

  return normalizeDetectedRooms(roomsWithoutOutsideFace)
}

function getEndpointKey(wallId: string, endpoint: WallEndpoint) {
  return `${wallId}:${endpoint}`
}

function createNodeId(point: Point) {
  return `${Math.round(point.x / EXTERNAL_WALL_NODE_MERGE_METERS)}:${Math.round(
    point.y / EXTERNAL_WALL_NODE_MERGE_METERS,
  )}`
}

function endpointNodeMergeDistance(wall: Wall, node: WallNode) {
  const nodeHasExternalWall = node.connections.some(
    (connection) => connection.wall.kind !== 'internal',
  )
  const nodeHasInternalWall = node.connections.some(
    (connection) => connection.wall.kind === 'internal',
  )
  const wallIsExternal = wall.kind !== 'internal'
  const wallIsInternal = wall.kind === 'internal'

  if (
    (wallIsInternal && nodeHasInternalWall) ||
    (wallIsInternal && nodeHasExternalWall) ||
    (wallIsExternal && nodeHasInternalWall)
  ) {
    return GRAPH_EPSILON_METERS
  }

  return EXTERNAL_WALL_NODE_MERGE_METERS
}

function findNode(nodes: WallNode[], point: Point, wall: Wall) {
  return nodes.find(node => {
    const gap = distance(node.point, point)
    const tolerance = endpointNodeMergeDistance(wall, node)
    return gap <= tolerance && node.connections.every(connection =>
      gap <= wallEndpointMergeTolerance(wall, connection.wall, tolerance))
  })
}

function getTopologySnappedWalls(
  walls: Wall[],
  nodesByEndpoint: Map<string, WallNode>,
) {
  return walls.map((wall) => ({
    ...wall,
    start: nodesByEndpoint.get(getEndpointKey(wall.id, 'start'))?.point ?? wall.start,
    end: nodesByEndpoint.get(getEndpointKey(wall.id, 'end'))?.point ?? wall.end,
  }))
}

function buildWallNodes(walls: Wall[]) {
  const nodes: WallNode[] = []
  const nodesByEndpoint = new Map<string, WallNode>()

  for (const wall of walls) {
    for (const endpoint of ['start', 'end'] as const) {
      const point = wall[endpoint]
      const existingNode = findNode(nodes, point, wall)
      const node =
        existingNode ??
        ({
          id: createNodeId(point),
          point,
          connections: [],
        } satisfies WallNode)

      if (!existingNode) {
        nodes.push(node)
      }

      node.connections.push({ endpoint, wall })
      nodesByEndpoint.set(getEndpointKey(wall.id, endpoint), node)
    }
  }

  return { nodes, nodesByEndpoint }
}

export function getCollapsedWallIds(walls: Wall[]) {
  const { nodesByEndpoint } = buildWallNodes(walls)
  return new Set(walls.filter(wall =>
    nodesByEndpoint.get(getEndpointKey(wall.id, 'start')) === nodesByEndpoint.get(getEndpointKey(wall.id, 'end')),
  ).map(wall => wall.id))
}

export function wallEditCollapsesGeometry(previousWalls: Wall[], nextWalls: Wall[]) {
  const nextCollapsedIds = getCollapsedWallIds(nextWalls)
  if (!nextCollapsedIds.size) return false

  // Existing collapsed walls in a saved floor should not block unrelated edits.
  const previousCollapsedIds = getCollapsedWallIds(previousWalls)
  return [...nextCollapsedIds].some(id => !previousCollapsedIds.has(id))
}

export function buildWallTopology(
  walls: Wall[],
  { detectRooms = true, floorFootprints = [] }: { detectRooms?: boolean; floorFootprints?: Point[][] } = {},
): WallTopology {
  const { nodes, nodesByEndpoint } = buildWallNodes(walls)
  const topologyWalls = getTopologySnappedWalls(walls, nodesByEndpoint)
  const renderedWalls = getRenderedWalls(topologyWalls)
  const renderedWallsById = new Map(
    renderedWalls.map((renderedWall) => [renderedWall.wall.id, renderedWall]),
  )
  const wallPolygonsById = new Map(
    renderedWalls.map((renderedWall) => [
      renderedWall.wall.id,
      getWallPolygon(renderedWall),
    ]),
  )

  return {
    nodes,
    rooms: detectRooms ? buildDetectedRooms(topologyWalls, floorFootprints) : [],
    nodesByEndpoint,
    renderedWallsById,
    wallPolygonsById,
  }
}

export function getWallEndpointNode(
  topology: WallTopology,
  wallId: string,
  endpoint: WallEndpoint,
) {
  return topology.nodesByEndpoint.get(getEndpointKey(wallId, endpoint)) ?? null
}

export function getOtherNodeConnections(
  topology: WallTopology,
  wall: Wall,
  endpoint: WallEndpoint,
) {
  return (
    getWallEndpointNode(topology, wall.id, endpoint)?.connections.filter(
      (connection) => connection.wall.id !== wall.id,
    ) ?? []
  )
}

export function matchChangedRoomSignatures(before: DetectedRoom[], after: DetectedRoom[]) {
  const beforeSignatures = new Set(before.map(room => room.signature))
  const afterSignatures = new Set(after.map(room => room.signature))
  const toClippingPolygon = (room: DetectedRoom): ClippingPolygon => [
    room.polygon.map(({ x, y }) => [x, y]),
  ]
  const ringArea = (ring: ClippingRing) => Math.abs(getSignedArea(getOpenRingPoints(ring)))
  const oldRooms = before.filter(room => !afterSignatures.has(room.signature))
  const newRooms = after.filter(room => !beforeSignatures.has(room.signature))
  const matches = oldRooms.flatMap(oldRoom => newRooms.flatMap(newRoom => {
    const maxArea = Math.max(oldRoom.area, newRoom.area)
    if (Math.min(oldRoom.area, newRoom.area) <= maxArea / 2) return []
    const overlap = polygonIntersection(toClippingPolygon(oldRoom), toClippingPolygon(newRoom))
      .reduce((sum, [outline, ...holes]) => sum + ringArea(outline) - holes.reduce((area, hole) => area + ringArea(hole), 0), 0)
    return overlap > maxArea / 2 ? [{ oldRoom, newRoom, score: overlap / maxArea }] : []
  })).sort((a, b) => b.score - a.score)

  const remapped = new Map<string, string>()
  const claimed = new Set<string>()
  for (const { oldRoom, newRoom } of matches) {
    if (remapped.has(oldRoom.signature) || claimed.has(newRoom.signature)) continue
    remapped.set(oldRoom.signature, newRoom.signature)
    claimed.add(newRoom.signature)
  }
  return remapped
}

// Match the actual wall faces along a room outline, even if a large wall move
// leaves little overlap between the old and new room polygons.
function getRoomBoundaryKey(room: DetectedRoom, wallFaces: ReturnType<typeof getPolygonEdges>) {
  const tolerance = 1e-5
  const boundary = wallFaces.filter(face => room.polygon.some((start, index) => {
    const end = room.polygon[(index + 1) % room.polygon.length]
    const from = getProjectionOnSegment(start, face.start, face.end)
    const to = getProjectionOnSegment(end, face.start, face.end)
    const length = distance(face.start, face.end)
    const overlap = Math.abs(from.t - to.t) * length
    if (overlap <= tolerance) return false

    const pointOnFaceLine = (t: number) => ({
      x: face.start.x + (face.end.x - face.start.x) * t,
      y: face.start.y + (face.end.y - face.start.y) * t,
    })
    return distance(start, pointOnFaceLine(from.rawT)) <= tolerance &&
      distance(end, pointOnFaceLine(to.rawT)) <= tolerance
  }))
  return boundary.length ? JSON.stringify(boundary.map(face => [face.wallId, face.side]).sort()) : ''
}

function groupRoomsByBoundary(topology: WallTopology, excludedSignatures: Set<string>) {
  const wallFaces = [...topology.wallPolygonsById].flatMap(([wallId, polygon]) =>
    getPolygonEdges(polygon, wallId).filter(edge => edge.side !== null))
  const roomsByBoundary = new Map<string, DetectedRoom[]>()
  for (const room of topology.rooms) {
    if (excludedSignatures.has(room.signature)) continue
    const key = getRoomBoundaryKey(room, wallFaces)
    if (key) roomsByBoundary.set(key, [...(roomsByBoundary.get(key) ?? []), room])
  }
  return roomsByBoundary
}

export function remapRoomMetadata(rooms: Room[], signatures: ReadonlyMap<string, string>) {
  return rooms.map(room => {
    const signature = signatures.get(room.signature)
    return signature ? { ...room, signature } : room
  })
}

export function preserveRoomMetadataAfterWallMove(before: FloorLevel, after: FloorLevel): FloorLevel {
  if (!before.rooms?.length) return after

  const oldTopology = buildWallTopology(before.walls, { floorFootprints: before.floorFootprints })
  const newTopology = buildWallTopology(after.walls, { floorFootprints: after.floorFootprints })
  if (oldTopology.rooms.length !== newTopology.rooms.length) return after

  const oldSignatures = new Set(oldTopology.rooms.map(room => room.signature))
  const newSignatures = new Set(newTopology.rooms.map(room => room.signature))
  if (oldTopology.rooms.every(room => newSignatures.has(room.signature))) return after

  const oldBoundaries = groupRoomsByBoundary(oldTopology, newSignatures)
  const newBoundaries = groupRoomsByBoundary(newTopology, oldSignatures)
  const signatures = new Map<string, string>()
  for (const [key, oldRooms] of oldBoundaries) {
    const newRooms = newBoundaries.get(key)
    if (oldRooms.length === 1 && newRooms?.length === 1) {
      signatures.set(oldRooms[0].signature, newRooms[0].signature)
    }
  }

  const claimedSignatures = new Set(signatures.values())
  const overlapMatches = matchChangedRoomSignatures(
    oldTopology.rooms.filter(room => !signatures.has(room.signature)),
    newTopology.rooms.filter(room => !claimedSignatures.has(room.signature)),
  )
  for (const [oldSignature, newSignature] of overlapMatches) {
    signatures.set(oldSignature, newSignature)
  }

  return signatures.size ? { ...after, rooms: remapRoomMetadata(after.rooms, signatures) } : after
}
