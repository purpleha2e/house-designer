import { useMeasurementUnits } from '../editorSettings'
import { renderModelPlanPreview } from '../modelPlanPreview'
import { traceModelPlanPreview } from '../modelPlanDrawingClient'
import type { ModelPlanDrawing } from '../modelPlanDrawing'
import { ToolbarIcon } from './ToolbarIcon'
import { ViewportContextMenu } from './ViewportContextMenu'
import { WallSpacingDialog } from './WallSpacingDialog'
import { getParallelWallSpacing, WALL_SPACING_EPSILON_METERS } from '../wallSpacing'
import { PlanRuler } from './PlanRuler'
import { StairPlanSymbol } from './StairPlanSymbol'
import { squareTJunction } from '../wallEngine/straightTJunction'
import { DoorPlanSymbol } from './DoorPlanSymbol'
import { getDoorHingeSide, normalizeDoorAngles } from '../doorDesign'
import type { DesignProposal } from '../assistant/proposal'
import type { KitchenAreaOverlay, KitchenZoneSketch } from '../assistant/kitchenLayout'
import type { Bounds } from '../assistant/planGeometry'
import { kitchenZoneAtWall } from '../assistant/kitchenLayout'
import { getDoorLeafCount, isPlanDoor } from '../doorPlan'
import { useToolbarMenu } from './useToolbarMenu'
/* eslint-disable react-hooks/set-state-in-effect */
import { RoofSettingsFields } from './RoofSettingsFields'
import { PlanFloorSelect } from './PlanFloorSelect'
import { ROOF_TYPE_LABELS } from '../roofLabels'
import { buildRoofProfileFaces, getGableRidgeX } from '../roofProfile'
import { getLeanToPlanFootprint, resolveBuildingRoofs } from '../roofBuildingGeometry'
import { roofJunctionInput, roofToWorld } from '../roofJunctions'
import { buildBayRoofFaces, createBayRoofLayout, getBayRoofPolygon, getBayRoofRidge, getBayRoofWithWallSupport } from '../bayRoof'
import { DEFAULT_ROOF_THICKNESS_METERS } from '../roofThickness'
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  Arrow,
  Circle,
  Group,
  Layer,
  Line,
  Rect,
  Shape,
  Stage,
  Text,
} from 'react-konva'
import Konva from 'konva'
import { resizeHandles, resizeObjectFromHandle, type HandleBounds, type ResizeHandle } from '../objectHandles'
import type { ModelTransformPreviewRef } from '../modelTransformPreview'
import { getModelTransformBounds, getModelTransformValues, updateModelTransformField } from '../modelTransformFields'
import { ObjectTransformPanel } from './ObjectTransformPanel'
import { GroundImageControls, GroundImageLayer } from './GroundImage'
import { getWallDragDelta } from '../wallDragModifiers'
import { getWallStartAtOffset, getWallStartGuide, parseWallStartOffset, type WallStartGuide } from '../wallStartGuide'
import { getWallSplitAtDistance, getWallSplitGuide, getWallSplitTarget, type WallSplitTarget } from '../wallSplit'
import { getWallJoinChain } from '../wallJoin'
import { snapWallTranslationToReferences } from '../wallReferenceSnap'
import { getTransformDragDelta, getTransformRotation } from '../transformModifiers'
import type { KonvaEventObject } from 'konva/lib/Node'
import type { Stage as KonvaStage } from 'konva/lib/Stage'
import type {
  FloorLevel,
  GroundImage,
  FloorplanViewportState,
  PlacedModel,
  Point,
  RoofStructure,
  Wall,
  WallKind,
} from '../types'
import { DEFAULT_FLOORPLAN_VIEWPORT } from '../projectViewState'
import { framePlan, limitPlanViewport, modelCameraBounds } from '../editorCameraBounds'
import {
  getClosestExternalWallPoint as findRoofPlacementWallAnchor,
  alignRoofPlacementPoint,
  buildRoofAttachmentContext,
  getRoofPlacementSnapPoints,
  getLeanToRotationFromMountingWall,
} from '../roofPlacementAnchors'
import {
  getModelAssetUrl,
  modelsById,
  type ModelDefinition,
} from '../models/modelLibrary'
import { getModelBuilderType } from '../models/objectCatalogue'
import {
  ceilingMountFits,
  doorPlacementFits,
  getCeilingMountArea,
  getDoorDragMount,
  getPlanSurfacePlacementHeight,
  getWallMountedObjectDisplayPoint,
  fitWallMountedObject,
  getWallMountedObjectPlacement,
  resolveWallCabinetPlacement,
  getWallMountForPoint as getPlacementWallMount,
  isWallMountedDecoration,
  type ModelPlacement,
} from '../modelPlacement'
import { findDormerPlacement } from '../dormerPlacement'
import { snapStairApertureToWalls } from '../stairPlacement'
import { getStairLayout } from '../stairDesign'
import { getStairGuardrailPaths } from '../stairGuardrails'
import { getStairSlabOpenings } from '../stairSlabOpenings'
import {
  endpointSnapRespectsMinimumJoinAngle,
  wallRespectsMinimumJoinAngles,
} from '../wallJoinConstraints'
import { getRenderedWalls, getWallPolygon } from '../wallGeometry'
import { buildWallBodyPerimeters, type WallBodyPerimeter } from '../wallEngine/wallBodyPerimeter'
import { closestPartitionMount, mountPartition, partitionMounts, type PartitionMount } from '../partitionMount.ts'
import { buildWallGraph } from '../wallEngine/wallGraph.ts'
import { matchRoomBoundaryPolygons } from '../wallEngine/roomSurfaceMesh'
import { subtractPlanCutouts } from '../planarCutouts'
import {
  buildWallTopology,
  getOtherNodeConnections,
  getWallEndpointNode,
  WALL_TOPOLOGY_VERSION,
  type DetectedRoom,
  type WallTopology,
} from '../wallTopology'
import {
  Box3,
} from 'three'
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { createFloorplanGltfLoader } from '../floorplanAssetLoading'
import { clearModelAssetBounds, getModelAssetBounds, rememberModelAssetBounds, type ModelAssetBounds } from '../modelAssetBounds'
import { getBayWindowLayout, getWindowMitredX, isFittedBayWindow, scaleWindowDesign } from '../windowDesign'
import { fitBayWindowToWalls } from '../bayWindowPlacement'
import { WINDOW_WALL_FACE_INSET_METERS } from '../wallMountedReveal'

const METERS_TO_PIXELS = 60
const MIN_WALL_LENGTH_METERS = 0.15
const CONNECTION_SNAP_METERS = 0.25
const WALL_JOIN_EPSILON_METERS = 0.03
const ALIGNMENT_GUIDE_TOLERANCE_METERS = 0.5
const WALL_DIRECTION_SNAP_TOLERANCE_METERS = 0.04
const DIMENSION_OFFSET_METERS = 0.28
const STRAIGHT_DIMENSION_JOIN_MIN_DOT = Math.cos(Math.PI / 180)
const RIGHT_ANGLE_DIMENSION_JOIN_MAX_DOT = Math.sin(Math.PI / 180)
const DIMENSION_CHEVRON_LENGTH_METERS = 0.09
const DIMENSION_CHEVRON_MAX_SCREEN_PIXELS = 9
const DIMENSION_CHEVRON_ANGLE_RADIANS = Math.PI / 5
const DIMENSION_TICK_METERS = 0.065
const DIMENSION_TICK_MAX_SCREEN_PIXELS = 10
const MIN_ZOOM = 0.45
const MAX_ZOOM = 4
const ZOOM_STEP = 1.2
const MEASUREMENT_TEXT_SCALE_THRESHOLD = 2
const MEASUREMENT_TEXT_FIT_PADDING_METERS = 0.12
const MIN_MEASUREMENT_TEXT_FIT_SCALE = 0.72
const MEASUREMENT_TEXT_OFFSET_METERS = 0.1
const ANGLE_WIDGET_RADIUS_METERS = 0.65
const SNAP_MARKER_INNER_RADIUS = 3
const SNAP_MARKER_OUTER_RADIUS = 9
const DRAFT_EXTERNAL_WALL_THICKNESS = 0.3
const MIN_MODEL_SCALE = 0.2
const MAX_MODEL_SCALE = 5
const MODEL_TRANSLATION_STEP_METERS = 0.1
const WALL_DRAG_CONNECTION_TOLERANCE_METERS = 0.04
const WALL_DIRECTION_SNAP_RADIANS = Math.PI / 4
const WALL_MODEL_SNAP_DISTANCE_METERS = 0.65
function getRoomHighlightColors(index: number) {
  const hue = (205 + index * 137.508) % 360
  const formattedHue = hue.toFixed(1)
  return {
    fill: `hsla(${formattedHue}, 78%, 52%, 0.18)`,
    stroke: `hsl(${formattedHue}, 72%, 43%)`,
    selectedStroke: `hsl(${formattedHue}, 86%, 31%)`,
  }
}

type FloorplanCanvasProps = {
  onSelectFloor?: (floorId: string, roofView?: boolean) => void
  isRoofView?: boolean
  projectMenu?: (onClose: () => void) => ReactNode
  editControls?: ReactNode
  assistantPanel?: ReactNode
  kitchenZones?: KitchenZoneSketch & { onAddBox: (box: Bounds) => void }
  kitchenArea?: KitchenAreaOverlay
  assistantPreview?: { proposal: DesignProposal; previewFloors: FloorLevel[];
    modelDefinitions?: ModelDefinition[];
    overlays?: Record<string, Pick<DesignProposal, 'operations' | 'rooms' | 'preserved'>>; stair?: {
    definition: ModelDefinition; upperFloorId: string; openings: Point[][]
  } } | null
  onGroundImageChange?: (image: GroundImage | undefined) => void
  showImages?: boolean
  onShowImagesChange?: (visible: boolean) => void
  modelTransformPreviewRef?: ModelTransformPreviewRef
  activeFloor: FloorLevel
  children?: ReactNode | ((transformControls: ReactNode) => ReactNode)
  floors: FloorLevel[]
  initialViewport?: FloorplanViewportState
  internalWallThickness: number
  isAddingWall: boolean
  isSplittingWall?: boolean
  isRoofMode: boolean
  modelAssetVersion: number
  placementModel: ModelDefinition | null
  projectFileName: string
  selectedModelId: string | null
  selectedModelIds: string[]
  selectedRoofId: string | null
  selectedRoomSignature: string | null
  selectedWallId: string | null
  selectedWallIds: string[]
  wallHeight: number
  wallKind: WallKind
  onAddWall: (wall: { start: Point; end: Point }) => void
  onSplitWall?: (wallId: string, offset: number) => void
  onJoinWalls?: (wallIds: string[]) => void
  onAddRoof: (options: RoofCreateOptions) => void
  onCancelModelPlacement: () => void
  onDeleteModel: (modelId: string) => void
  onEditModelVariety?: (modelId: string) => void
  onDeleteRoof: (roofId: string) => void
  onDeleteWalls: (wallIds: string[]) => void
  onFillOpening?: (wallId: string, openingId: string) => void
  onExitAddWall: () => void
  onStopAddingWalls?: () => void
  onStartMeasuring?: () => void
  onOpenProperties?: () => void
  onViewportChange: (
    floorId: string,
    viewport: FloorplanViewportState,
  ) => void
  onSelectModel: (modelId: string | null, additive?: boolean) => void
  onSelectRoof: (roofId: string | null) => void
  onSelectRoom: (roomSignature: string | null) => void
  onMoveRoomLabel?: (floorId: string, roomSignature: string, position: Point) => void
  onRenameRoomLabel?: (floorId: string, roomSignature: string) => void
  onSelectWall: (wallId: string | null, additive?: boolean) => void
  onRoofPlacementPreviewChange: (preview: RoofPlacementPreview | null) => void
  onPlaceModel: (placement: ModelPlacement) => void
  onUpdateModel: (modelId: string, updates: Partial<PlacedModel>) => void
  onUpdateRoof: (roofId: string, updates: Partial<RoofStructure>) => void
  onUpdateWall: (wallId: string, updates: Pick<Wall, 'end' | 'start'>) => void
  onUpdateWalls: (
    updates: Array<{ wallId: string; updates: Pick<Wall, 'end' | 'start'> }>,
    options?: { separateHistory?: boolean },
  ) => boolean | void
  viewportRestoreRevision: number
}

export type RoofPlacementPreview = {
  floorId: string
  roof: RoofStructure
}

export type RoofCreateOptions = {
  leanToProjection?: number
  asymmetricSides?: boolean
  ridgeOffset?: number
  ridgeHeight?: number
  ridgeHeightTargetRoofId?: string
  mountSide?: RoofStructure['mountSide']
  heightOffset?: number
  fitSupportingWalls?: boolean
  clipsGeometry?: boolean
  allowInteriorSkin?: boolean
  interiorSkinDepth?: number
  thickness?: number
  bayOutline?: Point[]
  bayRoofStyle?: RoofStructure['bayRoofStyle']
  bayRidgeLength?: number
  depth?: number
  floorId: string
  overhangEnd?: number
  overhangPitchDegrees?: number
  soffitColor?: string
  overhangSide?: number
  overhangSideNegative?: number
  overhangSidePositive?: number
  pitchDegrees: number
  position?: Point
  ridgeEndChamfer?: RoofStructure['ridgeEndChamfer']
  ridgeStartChamfer?: RoofStructure['ridgeStartChamfer']
  rotation?: number
  supportDepth?: number
  supportPosition?: Point
  supportWidth?: number
  type: RoofStructure['type']
  width: number
}

type CanvasSize = {
  width: number
  height: number
}

type TransformMode = 'rotate' | 'scale' | 'translate'

type RoofPlacementDirection = 'east' | 'north' | 'south' | 'west'

type ModelMoveDragState = {
  axis: 'x' | 'y' | null
  modelId: string
  startPosition: Point
  wallObjectPlacement?: NonNullable<ReturnType<typeof getWallMountedObjectPlacement>>
  ceilingPosition?: Point
}

type ModelRotateDragState = {
  modelId: string
  startAngle: number
  startRotation: number
  center: Point
  localCenter: Point
}

type ModelScaleDragState = {
  axis: 'x' | 'y' | null
  modelId: string
  startClientX: number
  startClientY: number
  startDepthScale: number
  startDistance: number
  startWidthScale: number
}

type RoofResizeCorner = 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right'

type RoofResizeDragState = {
  corner: RoofResizeCorner
  roof: RoofStructure
}

type FloorplanRenderOptions = {
  externalDimensions: boolean
  floorAreaSummary: boolean
  internalDimensions: boolean
  roomAreas: boolean
  roomHighlights: boolean
  snapToReferenceFloors: boolean
}

type ContextMenuState = {
  wallEndpoint?: 'start' | 'end'
  openingId?: string
  targetId: string
  targetType: 'model' | 'roof' | 'room' | 'wall'
  x: number
  y: number
}

type PanState = {
  offsetX: number
  offsetY: number
  stageX: number
  stageY: number
  startClientX: number
  startClientY: number
}

type StagePanState = {
  offsetX: number
  offsetY: number
  stageX: number
  stageY: number
}

type WheelZoomState = {
  commitTimer: number
  viewport: FloorplanViewportState
}

type WallDragState =
  | {
      pendingWall?: Pick<Wall, 'end' | 'start'>
      pendingWalls?: Record<string, Pick<Wall, 'end' | 'start'>>
      seedWallIds: string[]
      mountedEndpoints: Set<string>
      startWalls: Record<string, Pick<Wall, 'end' | 'start'>>
      type: 'wall'
      wallIds: string[]
      wallId: string
      startPointer: Point
      startWall: Pick<Wall, 'end' | 'start'>
    }
  | {
      type: 'endpoint'
      mountUpdates?: ReturnType<typeof mountPartition>
      endpoint: 'start' | 'end'
      pendingWall?: Pick<Wall, 'end' | 'start'>
      wallId: string
      startWall: Pick<Wall, 'end' | 'start'>
    }

type WallMeasurementEditState = {
  anchorEndpoint: 'end' | 'start'
  movingEndpoint: 'end' | 'start'
  wallId: string
}

type SnapTarget = {
  point: Point
  kind: 'endpoint' | 'junction'
  label?: string
  snapPointRole?: 'wall-endpoint'
  snapWall?: Wall
}

type SnapSegment = {
  start: Point
  end: Point
  endpointsOnly?: boolean
  includeEndpoints?: boolean
  label?: string
  snapPointRole?: 'wall-endpoint'
  snapWall?: Wall
}

type WallSnapChoice = PartitionMount & { blocked?: boolean }

type EndpointGuide = {
  endpoint: Point
  projection: Point
  distance: number
  crossDistance: number
}

type AlignmentAxis = 'diagonal-down' | 'diagonal-up' | 'x' | 'y'

type AlignmentGuide = EndpointGuide & {
  axis: AlignmentAxis
}

type DimensionGuide = {
  start: Point
  end: Point
  faceStart: Point
  faceEnd: Point
  witnessStart?: boolean
  witnessEnd?: boolean
  labelPoint: Point
  tickMode: 'cross' | 'internal'
  length: number
  rotation: number
  side?: -1 | 1
}

type DimensionCandidate = DimensionGuide & {
  blockerCount: number
  segmentEnd: number
  segmentStart: number
  side: -1 | 1
}

type InternalEndpointOffsetDecision = {
  endpoint: 'start' | 'end'
  otherWallId: string
  otherWallKind: WallKind
  reason: string
  side: -1 | 1
}

type InternalBlockerDiagnostic = {
  blockers: Array<[number, number]>
  side: -1 | 1
}

type AngleWidget = {
  arcPoints: number[]
  baselineEnd: Point
  labelPoint: Point
  label: string
}

type ModelBounds = ModelAssetBounds

const modelPreviewCache = new Map<string, ModelPlanDrawing>()
const modelPreviewPromiseCache = new Map<string, Promise<ModelPlanDrawing>>()
const modelBoundsPromiseCache = new Map<string, Promise<ModelBounds>>()
const modelGltfPromiseCache = new Map<
  string,
  ReturnType<GLTFLoader['loadAsync']>
>()

export function clearFloorplanModelAssetCaches() {
  modelPreviewCache.clear()
  modelPreviewPromiseCache.clear()
  clearModelAssetBounds()
  modelBoundsPromiseCache.clear()
  modelGltfPromiseCache.clear()
}

function loadModelGltf(sourceUrl: string) {
  const cachedPromise = modelGltfPromiseCache.get(sourceUrl)

  if (cachedPromise) {
    return cachedPromise
  }

  const loader = createFloorplanGltfLoader()
  const promise = loader.loadAsync(sourceUrl)
  modelGltfPromiseCache.set(sourceUrl, promise)
  promise.catch(() => modelGltfPromiseCache.delete(sourceUrl))
  return promise
}

function loadModelBounds(sourceUrl: string) {
  const cachedBounds = getModelAssetBounds(sourceUrl)
  if (cachedBounds) return Promise.resolve(cachedBounds)
  const cachedPromise = modelBoundsPromiseCache.get(sourceUrl)

  if (cachedPromise) {
    return cachedPromise
  }

  const promise = loadModelGltf(sourceUrl).then((gltf) => {
    return rememberModelAssetBounds(sourceUrl, new Box3().setFromObject(gltf.scene))
  })

  modelBoundsPromiseCache.set(sourceUrl, promise)
  promise.catch(() => modelBoundsPromiseCache.delete(sourceUrl))
  return promise
}

function loadModelPreview(sourceUrl: string) {
  const cachedPreview = modelPreviewCache.get(sourceUrl)

  if (cachedPreview) {
    return Promise.resolve(cachedPreview)
  }

  const cachedPromise = modelPreviewPromiseCache.get(sourceUrl)

  if (cachedPromise) {
    return cachedPromise
  }

  const promise = loadModelGltf(sourceUrl).then(gltf => renderModelPlanPreview(gltf.scene)).then(traceModelPlanPreview).then(drawing => {
    modelPreviewCache.set(sourceUrl, drawing)
    return drawing
  })

  modelPreviewPromiseCache.set(sourceUrl, promise)
  promise.then(
    () => modelPreviewPromiseCache.delete(sourceUrl),
    () => modelPreviewPromiseCache.delete(sourceUrl),
  )
  return promise
}

function GLBModelPreview({
  height,
  opacity,
  selected,
  sourceUrl,
  stroke,
  strokeWidth,
  width,
  x,
  y,
}: {
  height: number
  opacity: number
  selected: boolean
  sourceUrl: string
  stroke: string
  strokeWidth: number
  width: number
  x: number
  y: number
}) {
  const [previewImage, setPreviewImage] = useState<ModelPlanDrawing | null>(
    () => modelPreviewCache.get(sourceUrl) ?? null,
  )

  useEffect(() => {
    if (previewImage || modelPreviewCache.has(sourceUrl)) {
      setPreviewImage(modelPreviewCache.get(sourceUrl) ?? null)
      return
    }

    let isMounted = true
    loadModelPreview(sourceUrl)
      .then((canvas) => {
        if (isMounted) {
          setPreviewImage(canvas)
        }
      })
      .catch(() => undefined)

    return () => {
      isMounted = false
    }
  }, [previewImage, sourceUrl])

  return (
    <>
      <Rect
        x={x}
        y={y}
        width={width}
        height={height}
        fill={previewImage ? undefined : '#ffffff'}
        listening={!previewImage}
        opacity={0.78}
        stroke={!previewImage || selected ? stroke : undefined}
        strokeWidth={strokeWidth}
        strokeScaleEnabled={false}
      />
      {previewImage ? <Group x={x} y={y} opacity={opacity} name="model-plan-drawing">
        <Shape name="model-plan-silhouette" fill="white" stroke="#111827" strokeWidth={1} strokeScaleEnabled={false}
          sceneFunc={(context, shape) => {
            context.beginPath()
            for (const path of previewImage.outlines) {
              for (let i = 0; i < path.length; i += 2) {
                if (i === 0) context.moveTo(path[i] * width, path[i + 1] * height)
                else context.lineTo(path[i] * width, path[i + 1] * height)
              }
              context.closePath()
            }
            context.fillStrokeShape(shape)
          }} />
        <Shape name="model-plan-detail" stroke="#111827" strokeWidth={1} strokeScaleEnabled={false}
          lineJoin="round" lineCap="round" listening={false}
          sceneFunc={(context, shape) => {
            context.beginPath()
            for (const path of previewImage.lines) for (let i = 0; i < path.length; i += 2) {
              if (i === 0) context.moveTo(path[i] * width, path[i + 1] * height)
              else context.lineTo(path[i] * width, path[i + 1] * height)
            }
            context.strokeShape(shape)
          }} />
      </Group> : null}
    </>
  )
}

function toCanvasPoint(point: Point): Point {
  return {
    x: point.x * METERS_TO_PIXELS,
    y: point.y * METERS_TO_PIXELS,
  }
}

function buildPlanWallBodies(topology: WallTopology) {
  return buildWallBodyPerimeters([...topology.renderedWallsById.values()].map(({ wall }) => wall))
}

function WallPerimeterShape({ perimeter, reference = false }: { perimeter: WallBodyPerimeter; reference?: boolean }) {
  return <Shape fill={reference ? '#64748b' : '#aab4bf'} opacity={reference ? 0.2 : 1}
    stroke={reference ? undefined : '#334155'} strokeWidth={1.5} strokeScaleEnabled={false}
    lineJoin="miter" listening={false}
    sceneFunc={(context, shape) => {
      context.beginPath()
      for (const ring of [perimeter.outline, ...perimeter.holes]) {
        ring.forEach((point, index) => {
          const canvasPoint = toCanvasPoint(point)
          if (index === 0) context.moveTo(canvasPoint.x, canvasPoint.y)
          else context.lineTo(canvasPoint.x, canvasPoint.y)
        })
        context.closePath()
      }
      context.fillStrokeShape(shape)
    }} />
}

function ReferenceFloorWalls({ walls }: { walls: Wall[] }) {
  const plan = useMemo(() => buildPlanWallBodies(buildWallTopology(walls, { detectRooms: false })), [walls])
  return plan.perimeters.map((perimeter, index) =>
    <WallPerimeterShape key={`${perimeter.componentId}:${index}`} perimeter={perimeter} reference />)
}

function toPlanPoint(point: Point): Point {
  return {
    x: point.x / METERS_TO_PIXELS,
    y: point.y / METERS_TO_PIXELS,
  }
}

function distance(start: Point, end: Point) {
  return Math.hypot(end.x - start.x, end.y - start.y)
}

function dot(first: Point, second: Point) {
  return first.x * second.x + first.y * second.y
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function parseLengthInput(value: string) {
  const length = Number.parseFloat(value)
  return Number.isFinite(length) && length > 0 ? length : null
}

function parseAngleInput(value: string) {
  const angle = Number.parseFloat(value)
  return Number.isFinite(angle) ? angle : null
}

function getAngleDegrees(start: Point, end: Point) {
  return (normalizeAngle(Math.atan2(end.y - start.y, end.x - start.x)) * 180) /
    Math.PI
}

function getDraftWallThickness(
  wallKind: WallKind,
  internalWallThickness: number,
) {
  return wallKind === 'external'
    ? DRAFT_EXTERNAL_WALL_THICKNESS
    : internalWallThickness
}

function normalize(dx: number, dy: number): Point {
  const length = Math.hypot(dx, dy)

  if (length === 0) {
    return { x: 0, y: 0 }
  }

  return { x: dx / length, y: dy / length }
}

function getEndpointDirectionFrom(endpoint: Point, wall: Wall): Point | null {
  if (distance(endpoint, wall.start) <= WALL_JOIN_EPSILON_METERS) {
    return normalize(wall.end.x - wall.start.x, wall.end.y - wall.start.y)
  }

  if (distance(endpoint, wall.end) <= WALL_JOIN_EPSILON_METERS) {
    return normalize(wall.start.x - wall.end.x, wall.start.y - wall.end.y)
  }

  return null
}

function getFaceContinuation(
  wall: Wall,
  endpoint: 'start' | 'end',
  side: -1 | 1,
  walls: Wall[],
) {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const centerlineDirection = normalize(dx, dy)
  const directionAwayFromEndpoint =
    endpoint === 'start'
      ? centerlineDirection
      : { x: -centerlineDirection.x, y: -centerlineDirection.y }
  const faceNormal = {
    x: -centerlineDirection.y * side,
    y: centerlineDirection.x * side,
  }
  const endpointPoint = endpoint === 'start' ? wall.start : wall.end
  let continuation = 0

  for (const otherWall of walls) {
    if (otherWall.id === wall.id) {
      continue
    }

    const closestPointOnOtherWall = getClosestPointOnSegment(
      endpointPoint,
      otherWall.start,
      otherWall.end,
    )
    const projectionOnOtherWall = getProjectionOnSegment(
      endpointPoint,
      otherWall.start,
      otherWall.end,
    )
    const distanceToOtherWallCenterline = distance(
      endpointPoint,
      projectionOnOtherWall.point,
    )
    const isWithinOtherWallBody =
      projectionOnOtherWall.t >= 0 &&
      projectionOnOtherWall.t <= 1 &&
      distanceToOtherWallCenterline <=
        otherWall.thickness / 2 + WALL_JOIN_EPSILON_METERS

    if (isWithinOtherWallBody) {
      const otherWallDirection = normalize(
        otherWall.end.x - otherWall.start.x,
        otherWall.end.y - otherWall.start.y,
      )
      const otherWallNormal = {
        x: -otherWallDirection.y,
        y: otherWallDirection.x,
      }
      const directionDotNormal =
        directionAwayFromEndpoint.x * otherWallNormal.x +
        directionAwayFromEndpoint.y * otherWallNormal.y
      const signedDistanceToCenterline =
        (endpointPoint.x - closestPointOnOtherWall.x) * otherWallNormal.x +
        (endpointPoint.y - closestPointOnOtherWall.y) * otherWallNormal.y

      if (Math.abs(directionDotNormal) > 0.08) {
        const faceDistances = [-otherWall.thickness / 2, otherWall.thickness / 2]
          .map((faceDistance) =>
            (faceDistance - signedDistanceToCenterline) / directionDotNormal,
          )
          .filter((faceDistance) => faceDistance >= 0)
        const distanceToNearFace = Math.min(...faceDistances)
        const continuationToWallFace = Number.isFinite(distanceToNearFace)
          ? -distanceToNearFace
          : 0

        if (Math.abs(continuationToWallFace) > Math.abs(continuation)) {
          continuation = continuationToWallFace
        }
      }

      continue
    }

    const otherDirection = getEndpointDirectionFrom(endpointPoint, otherWall)
    if (!otherDirection) {
      continue
    }

    const cross =
      directionAwayFromEndpoint.x * otherDirection.y -
      directionAwayFromEndpoint.y * otherDirection.x

    if (Math.abs(cross) < 0.08) {
      continue
    }

    const adjacentHalfThickness = otherWall.thickness / 2
    const otherWallGoesTowardFace =
      otherDirection.x * faceNormal.x + otherDirection.y * faceNormal.y > 0
    const sideContinuation = otherWallGoesTowardFace
      ? -adjacentHalfThickness
      : adjacentHalfThickness

    if (Math.abs(sideContinuation) > Math.abs(continuation)) {
      continuation = sideContinuation
    }
  }

  return continuation
}

function getVisibleLengthContinuations(wall: Wall, walls: Wall[]) {
  return ([-1, 1] as const).map((side) => ({
    start: getFaceContinuation(wall, 'start', side, walls),
    end: getFaceContinuation(wall, 'end', side, walls),
  }))
}

function subtractBlockedIntervals(
  length: number,
  blockedIntervals: Array<[number, number]>,
) {
  return blockedIntervals
    .map(([start, end]) => [
      Math.max(0, Math.min(start, length)),
      Math.max(0, Math.min(end, length)),
    ] as [number, number])
    .filter(([start, end]) => end - start > MIN_WALL_LENGTH_METERS / 2)
    .sort(([firstStart], [secondStart]) => firstStart - secondStart)
    .reduce<Array<[number, number]>>(
      (segments, [blockedStart, blockedEnd]) =>
        segments.flatMap(([segmentStart, segmentEnd]) => {
          if (blockedEnd <= segmentStart || blockedStart >= segmentEnd) {
            return [[segmentStart, segmentEnd]]
          }

          return [
            [segmentStart, Math.max(segmentStart, blockedStart)] as [number, number],
            [Math.min(segmentEnd, blockedEnd), segmentEnd] as [number, number],
          ].filter(([start, end]) => end - start >= MIN_WALL_LENGTH_METERS)
        }),
      [[0, length]],
    )
}

function getFaceBlockers(
  wall: Wall,
  side: -1 | 1,
  walls: Wall[],
  topology: WallTopology,
): Array<[number, number]> {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const length = Math.hypot(dx, dy)

  if (length === 0) {
    return []
  }

  const unit = { x: dx / length, y: dy / length }
  const normal = { x: -unit.y, y: unit.x }
  const faceNormal = { x: normal.x * side, y: normal.y * side }
  const measuredFaceDistance = (wall.thickness / 2) * side

  return walls.flatMap((otherWall) => {
    if (otherWall.id === wall.id) {
      return []
    }

    const polygon = topology.wallPolygonsById.get(otherWall.id)

    if (!polygon) {
      return []
    }

    const axisDistances = polygon.map(
      (point) => (point.x - wall.start.x) * unit.x + (point.y - wall.start.y) * unit.y,
    )
    const normalDistances = polygon.map(
      (point) =>
        (point.x - wall.start.x) * normal.x + (point.y - wall.start.y) * normal.y,
    )
    const minAxisDistance = Math.min(...axisDistances)
    const maxAxisDistance = Math.max(...axisDistances)
    const minNormalDistance = Math.min(...normalDistances)
    const maxNormalDistance = Math.max(...normalDistances)
    const touchesStartEndpoint = minAxisDistance <= CONNECTION_SNAP_METERS
    const touchesEndEndpoint = maxAxisDistance >= length - CONNECTION_SNAP_METERS
    const endpointConnection =
      touchesStartEndpoint || touchesEndEndpoint
        ? getOtherNodeConnections(
            topology,
            wall,
            touchesStartEndpoint ? 'start' : 'end',
          ).find((connection) => connection.wall.id === otherWall.id)
        : null

    if (endpointConnection) {
      const otherDirection =
        endpointConnection.endpoint === 'start'
          ? normalize(
              otherWall.end.x - otherWall.start.x,
              otherWall.end.y - otherWall.start.y,
            )
          : normalize(
              otherWall.start.x - otherWall.end.x,
              otherWall.start.y - otherWall.end.y,
            )
      const leavesIntoMeasuredSide =
        otherDirection.x * faceNormal.x + otherDirection.y * faceNormal.y > 0.08

      if (!leavesIntoMeasuredSide) {
        return []
      }
    }

    const crossesMeasuredFace =
      measuredFaceDistance >= minNormalDistance - WALL_JOIN_EPSILON_METERS &&
      measuredFaceDistance <= maxNormalDistance + WALL_JOIN_EPSILON_METERS
    const overlapsWallSpan =
      maxAxisDistance > WALL_JOIN_EPSILON_METERS &&
      minAxisDistance < length - WALL_JOIN_EPSILON_METERS

    if (!crossesMeasuredFace || !overlapsWallSpan) {
      return []
    }

    return [[minAxisDistance, maxAxisDistance] as [number, number]]
  })
}

function getCenterlineLengthForVisibleLength(
  wall: Wall,
  walls: Wall[],
  visibleLength: number,
) {
  const continuations = getVisibleLengthContinuations(wall, walls)
  const averageContinuation =
    continuations.reduce(
      (total, continuation) => total + continuation.start + continuation.end,
      0,
    ) / continuations.length

  return Math.max(MIN_WALL_LENGTH_METERS, visibleLength - averageContinuation)
}

function getPlanCenter(walls: Wall[]) {
  const points = walls.flatMap((wall) => [wall.start, wall.end])

  if (points.length === 0) {
    return { x: 0, y: 0 }
  }

  return {
    x: points.reduce((total, point) => total + point.x, 0) / points.length,
    y: points.reduce((total, point) => total + point.y, 0) / points.length,
  }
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
  const signedArea = getSignedArea(points)

  if (Math.abs(signedArea) < 0.0001) {
    return {
      x: points.reduce((total, point) => total + point.x, 0) / points.length,
      y: points.reduce((total, point) => total + point.y, 0) / points.length,
    }
  }

  const factor = points.reduce(
    (total, point, index) => {
      const nextPoint = points[(index + 1) % points.length]
      const cross = point.x * nextPoint.y - nextPoint.x * point.y

      return {
        x: total.x + (point.x + nextPoint.x) * cross,
        y: total.y + (point.y + nextPoint.y) * cross,
      }
    },
    { x: 0, y: 0 },
  )

  return {
    x: factor.x / (6 * signedArea),
    y: factor.y / (6 * signedArea),
  }
}

function pointIsInPolygon(point: Point, polygon: Point[]) {
  let isInside = false

  for (
    let index = 0, previousIndex = polygon.length - 1;
    index < polygon.length;
    previousIndex = index, index += 1
  ) {
    const currentPoint = polygon[index]
    const previousPoint = polygon[previousIndex]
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

function getDistanceToPolygonEdge(point: Point, polygon: Point[]) {
  return polygon.reduce((closestDistance, start, index) => {
    const end = polygon[(index + 1) % polygon.length]
    const closestPoint = getClosestPointOnSegment(point, start, end)

    return Math.min(closestDistance, distance(point, closestPoint))
  }, Number.POSITIVE_INFINITY)
}

function getRoomLabelPoint(polygon: Point[]) {
  const centroid = getPolygonCentroid(polygon)
  const bounds = polygon.reduce(
    (currentBounds, point) => ({
      maxX: Math.max(currentBounds.maxX, point.x),
      maxY: Math.max(currentBounds.maxY, point.y),
      minX: Math.min(currentBounds.minX, point.x),
      minY: Math.min(currentBounds.minY, point.y),
    }),
    {
      maxX: Number.NEGATIVE_INFINITY,
      maxY: Number.NEGATIVE_INFINITY,
      minX: Number.POSITIVE_INFINITY,
      minY: Number.POSITIVE_INFINITY,
    },
  )
  const center = {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2,
  }
  const candidates = [centroid, center]
  const sampleCount = 8

  for (let xIndex = 1; xIndex < sampleCount; xIndex += 1) {
    for (let yIndex = 1; yIndex < sampleCount; yIndex += 1) {
      candidates.push({
        x: bounds.minX + ((bounds.maxX - bounds.minX) * xIndex) / sampleCount,
        y: bounds.minY + ((bounds.maxY - bounds.minY) * yIndex) / sampleCount,
      })
    }
  }

  return candidates
    .filter((point) => pointIsInPolygon(point, polygon))
    .sort((firstPoint, secondPoint) => {
      const firstEdgeDistance = getDistanceToPolygonEdge(firstPoint, polygon)
      const secondEdgeDistance = getDistanceToPolygonEdge(secondPoint, polygon)

      return (
        secondEdgeDistance - firstEdgeDistance ||
        distance(firstPoint, centroid) - distance(secondPoint, centroid)
      )
    })[0] ?? centroid
}

function getLoopPointKey(point: Point) {
  return `${Math.round(point.x / WALL_JOIN_EPSILON_METERS)}:${Math.round(
    point.y / WALL_JOIN_EPSILON_METERS,
  )}`
}

type ExternalLoopEdge = {
  endKey: string
  startKey: string
  wall: Wall
}

function getExternalWallOutsideSide(wall: Wall, walls: Wall[]): -1 | 1 | null {
  const externalWalls = walls.filter((candidateWall) => candidateWall.kind !== 'internal')

  if (externalWalls.length < 3) {
    return null
  }

  const edges = externalWalls.map((candidateWall) => ({
    wall: candidateWall,
    startKey: getLoopPointKey(candidateWall.start),
    endKey: getLoopPointKey(candidateWall.end),
  }))
  const connections = new Map<string, ExternalLoopEdge[]>()
  const pointsByKey = new Map<string, Point>()

  for (const edge of edges) {
    connections.set(edge.startKey, [...(connections.get(edge.startKey) ?? []), edge])
    connections.set(edge.endKey, [...(connections.get(edge.endKey) ?? []), edge])
    pointsByKey.set(edge.startKey, edge.wall.start)
    pointsByKey.set(edge.endKey, edge.wall.end)
  }

  const loops = edges.flatMap((edge) =>
    [
      traceExternalLoop(edge, edge.startKey, edge.endKey, connections, pointsByKey),
      traceExternalLoop(edge, edge.endKey, edge.startKey, connections, pointsByKey),
    ].filter((loop): loop is ExternalLoopEdge[] => Boolean(loop)),
  )
  const bestLoop = loops
    .filter((loop) => loop.some((edge) => edge.wall.id === wall.id))
    .sort((firstLoop, secondLoop) => {
      const firstArea = Math.abs(
        getSignedArea(firstLoop.map((edge) => pointsByKey.get(edge.startKey)!)),
      )
      const secondArea = Math.abs(
        getSignedArea(secondLoop.map((edge) => pointsByKey.get(edge.startKey)!)),
      )

      return secondArea - firstArea
    })[0]

  if (!bestLoop) {
    return null
  }

  const loopPoints = bestLoop.map((edge) => pointsByKey.get(edge.startKey)!)
  const loopArea = getSignedArea(loopPoints)
  const loopEdge = bestLoop.find((edge) => edge.wall.id === wall.id)

  if (!loopEdge) {
    return null
  }

  const wallDirectionMatchesLoop =
    loopEdge.startKey === getLoopPointKey(wall.start) &&
    loopEdge.endKey === getLoopPointKey(wall.end)
  const interiorSideForLoopDirection = loopArea > 0 ? 1 : -1
  const interiorSide = wallDirectionMatchesLoop
    ? interiorSideForLoopDirection
    : ((-interiorSideForLoopDirection) as -1 | 1)

  return (-interiorSide) as -1 | 1
}

function traceExternalLoop(
  firstEdge: ExternalLoopEdge,
  startKey: string,
  endKey: string,
  connections: Map<string, ExternalLoopEdge[]>,
  pointsByKey: Map<string, Point>,
) {
  const loop: ExternalLoopEdge[] = [
    {
      ...firstEdge,
      startKey,
      endKey,
    },
  ]
  const visitedStates = new Set<string>()
  let previousKey = startKey
  let currentKey = endKey
  let currentEdge = firstEdge
  const maxSteps = connections.size * 4

  for (let step = 0; step < maxSteps; step += 1) {
    const stateKey = `${currentEdge.wall.id}:${previousKey}:${currentKey}`

    if (visitedStates.has(stateKey)) {
      return null
    }

    visitedStates.add(stateKey)

    if (currentKey === startKey) {
      return loop.length >= 3 ? loop : null
    }

    const candidates = (connections.get(currentKey) ?? [])
      .map((edge) => {
        const nextKey = edge.startKey === currentKey ? edge.endKey : edge.startKey

        return {
          edge: {
            ...edge,
            startKey: currentKey,
            endKey: nextKey,
          },
          nextKey,
        }
      })
      .filter(
        (candidate) =>
          candidate.edge.wall.id !== currentEdge.wall.id ||
          candidate.nextKey !== previousKey,
      )

    if (candidates.length === 0) {
      return null
    }

    const previousPoint = pointsByKey.get(previousKey)!
    const currentPoint = pointsByKey.get(currentKey)!
    const incomingAngle = Math.atan2(
      currentPoint.y - previousPoint.y,
      currentPoint.x - previousPoint.x,
    )
    const nextCandidate = candidates.reduce((bestCandidate, candidate) => {
      const bestPoint = pointsByKey.get(bestCandidate.nextKey)!
      const candidatePoint = pointsByKey.get(candidate.nextKey)!
      const bestTurn = normalizeAngle(
        incomingAngle -
          Math.atan2(bestPoint.y - currentPoint.y, bestPoint.x - currentPoint.x),
      )
      const candidateTurn = normalizeAngle(
        incomingAngle -
          Math.atan2(
            candidatePoint.y - currentPoint.y,
            candidatePoint.x - currentPoint.x,
          ),
      )

      return candidateTurn < bestTurn ? candidate : bestCandidate
    }, candidates[0])

    loop.push(nextCandidate.edge)
    previousKey = currentKey
    currentKey = nextCandidate.nextKey
    currentEdge = nextCandidate.edge
  }

  return null
}

function applyMeasuredLengthAndAngleForWall(
  start: Point,
  pointerEnd: Point,
  lengthInput: string | null,
  angleInput: string | null,
  wall: Wall,
  walls: Wall[],
) {
  const typedLength = parseLengthInput(lengthInput ?? '')
  const typedAngle = parseAngleInput(angleInput ?? '')
  const angle = ((typedAngle ?? getAngleDegrees(start, pointerEnd)) * Math.PI) / 180
  const initialLength = typedLength ?? distance(start, pointerEnd)
  const initialEnd = {
    x: start.x + Math.cos(angle) * initialLength,
    y: start.y + Math.sin(angle) * initialLength,
  }

  if (!typedLength) {
    return initialEnd
  }

  const measuredWall: Wall = {
    ...wall,
    start,
    end: initialEnd,
  }
  const centerlineLength = getCenterlineLengthForVisibleLength(
    measuredWall,
    walls,
    typedLength,
  )

  return {
    x: start.x + Math.cos(angle) * centerlineLength,
    y: start.y + Math.sin(angle) * centerlineLength,
  }
}

function applyMeasuredLengthAndAngle(
  start: Point,
  pointerEnd: Point,
  lengthInput: string | null,
  angleInput: string | null,
  wallKind: WallKind,
  internalWallThickness: number,
  roomHeight: number,
  walls: Wall[],
) {
  const draftWall: Wall = {
    id: 'draft-wall',
    kind: wallKind,
    start,
    end: pointerEnd,
    thickness: getDraftWallThickness(wallKind, internalWallThickness),
    height: roomHeight,
  }

  return applyMeasuredLengthAndAngleForWall(
    start,
    pointerEnd,
    lengthInput,
    angleInput,
    draftWall,
    walls,
  )
}

function getExternalDimensionSide(wall: Wall, walls: Wall[]): -1 | 1 {
  const loopOutsideSide = getExternalWallOutsideSide(wall, walls)

  if (loopOutsideSide !== null) {
    return loopOutsideSide
  }

  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const length = Math.hypot(dx, dy)

  if (length === 0) {
    return 1
  }

  const normal = { x: -dy / length, y: dx / length }
  const midpoint = {
    x: (wall.start.x + wall.end.x) / 2,
    y: (wall.start.y + wall.end.y) / 2,
  }
  const planCenter = getPlanCenter(walls)
  const centerSide =
    (planCenter.x - midpoint.x) * normal.x +
    (planCenter.y - midpoint.y) * normal.y

  return centerSide < 0 ? 1 : -1
}

function isObliqueDimensionJoin(first: Point, second: Point) {
  const alignment = Math.abs(dot(first, second))
  return alignment > RIGHT_ANGLE_DIMENSION_JOIN_MAX_DOT && alignment < STRAIGHT_DIMENSION_JOIN_MIN_DOT
}

function getRenderedFaceExtension(wall: Wall, endpoint: 'start' | 'end', direction: Point, normal: Point, body: Point[]) {
  const from = wall[endpoint]
  const halfThickness = wall.thickness / 2
  const along = body.flatMap(point => {
    const delta = { x: point.x - from.x, y: point.y - from.y }
    return Math.abs(dot(delta, normal) - halfThickness) < 1e-6 ? [dot(delta, direction)] : []
  })
  if (along.length < 2) return null
  return endpoint === 'start' ? -Math.min(...along) : Math.max(...along)
}

type ExternalDimensionEndpoint = { extension: number; continuation?: Point; showWitness?: boolean }

function getAngledExteriorDimensionEndpoint(
  wall: Wall,
  endpoint: 'start' | 'end',
  side: -1 | 1,
  direction: Point,
  normal: Point,
  walls: Wall[],
  topology: WallTopology,
  wallBodies: ReadonlyMap<string, Point[]> | undefined,
): ExternalDimensionEndpoint | null {
  const body = wallBodies?.get(wall.id)
  if (!wallBodies || !body) return null

  const neighbours = getOtherNodeConnections(topology, wall, endpoint).filter(connection => wallBodies.has(connection.wall.id))
  if (neighbours.length !== 1 || neighbours[0].wall.kind === 'internal') return null

  const neighbour = neighbours[0]
  const adjacent = topology.renderedWallsById.get(neighbour.wall.id)?.wall ?? neighbour.wall
  const adjacentDirection = normalize(adjacent.end.x - adjacent.start.x, adjacent.end.y - adjacent.start.y)
  if (!isObliqueDimensionJoin(direction, adjacentDirection)) return null

  const adjacentSide = endpoint === neighbour.endpoint ? -side : side
  if (getExternalDimensionSide(neighbour.wall, walls) !== adjacentSide) return null
  const extension = getRenderedFaceExtension(wall, endpoint, direction, normal, body)
  return extension === null ? null : { extension, showWitness: true }
}

function getExternalDimensionEndpoint(
  wall: Wall,
  endpoint: 'start' | 'end',
  side: -1 | 1,
  renderedExtension: number,
  walls: Wall[],
  topology: WallTopology,
): ExternalDimensionEndpoint {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const length = Math.hypot(dx, dy)

  if (length === 0) {
    return { extension: 0 }
  }

  const unit = { x: dx / length, y: dy / length }
  const endpointPoint = endpoint === 'start' ? wall.start : wall.end
  const faceNormal = {
    x: -unit.y * side,
    y: unit.x * side,
  }
  const connections = getOtherNodeConnections(topology, wall, endpoint)
  const joinedExteriorWalls = connections.flatMap(({ wall: otherWall, endpoint: otherEndpoint }) => {
    if (otherWall.kind === 'internal') return []
    const neighbour = topology.renderedWallsById.get(otherWall.id)?.wall ?? otherWall
    const join = neighbour[otherEndpoint]
    const farEnd = neighbour[otherEndpoint === 'start' ? 'end' : 'start']
    return [{ thickness: neighbour.thickness, direction: normalize(farEnd.x - join.x, farEnd.y - join.y) }]
  })
  const outwardSign = endpoint === 'start' ? -1 : 1
  const straightContinuation = joinedExteriorWalls.find(({ direction }) =>
    outwardSign * (unit.x * direction.x + unit.y * direction.y) >= STRAIGHT_DIMENSION_JOIN_MIN_DOT,
  )
  // The rendered wall bodies can overlap at a join. The rulers share its centre.
  let offset = straightContinuation ? 0 : renderedExtension

  if (connections.length >= 2) {
    let measuredSideStop: number | null = null
    let outsideCornerExtension: number | null = null

    for (const { thickness, direction } of joinedExteriorWalls) {
      const isPerpendicular =
        Math.abs(unit.x * direction.x + unit.y * direction.y) <= 0.08

      if (!isPerpendicular) {
        continue
      }

      const turnsIntoMeasuredSide =
        direction.x * faceNormal.x + direction.y * faceNormal.y > 0.08

      if (turnsIntoMeasuredSide) {
        measuredSideStop = Math.min(
          measuredSideStop ?? Number.POSITIVE_INFINITY,
          -thickness / 2,
        )
      } else if (!straightContinuation) {
        outsideCornerExtension = Math.max(
          outsideCornerExtension ?? Number.NEGATIVE_INFINITY,
          thickness / 2,
        )
      }
    }

    if (measuredSideStop !== null) return { extension: measuredSideStop }
    if (outsideCornerExtension !== null) return { extension: outsideCornerExtension }
  }

  for (const otherWall of walls) {
    if (otherWall.id === wall.id || otherWall.kind === 'internal') {
      continue
    }

    const otherDx = otherWall.end.x - otherWall.start.x
    const otherDy = otherWall.end.y - otherWall.start.y
    const otherLength = Math.hypot(otherDx, otherDy)

    if (otherLength === 0) {
      continue
    }

    const otherUnit = {
      x: otherDx / otherLength,
      y: otherDy / otherLength,
    }
    const otherIsPerpendicular =
      Math.abs(unit.x * otherUnit.x + unit.y * otherUnit.y) <= 0.08

    if (!otherIsPerpendicular) {
      continue
    }

    const renderedOtherWall = topology.renderedWallsById.get(otherWall.id)

    if (renderedOtherWall) {
      const otherPolygon = getWallPolygon(renderedOtherWall)
      const endpointAxisDistance = endpoint === 'start' ? 0 : length
      const endpointNormalDistance =
        (endpointPoint.x - wall.start.x) * faceNormal.x +
        (endpointPoint.y - wall.start.y) * faceNormal.y
      const polygonAxisDistances = otherPolygon.map(
        (point) =>
          (point.x - wall.start.x) * unit.x + (point.y - wall.start.y) * unit.y,
      )
      const polygonNormalDistances = otherPolygon.map(
        (point) =>
          (point.x - wall.start.x) * faceNormal.x +
          (point.y - wall.start.y) * faceNormal.y,
      )
      const minAxisDistance = Math.min(...polygonAxisDistances)
      const maxAxisDistance = Math.max(...polygonAxisDistances)
      const minNormalDistance = Math.min(...polygonNormalDistances)
      const maxNormalDistance = Math.max(...polygonNormalDistances)
      const endpointIsWithinOtherThickness =
        endpointAxisDistance >= minAxisDistance - WALL_JOIN_EPSILON_METERS &&
        endpointAxisDistance <= maxAxisDistance + WALL_JOIN_EPSILON_METERS
      const otherWallCrossesEndpoint =
        endpointNormalDistance > minNormalDistance + otherWall.thickness &&
        endpointNormalDistance < maxNormalDistance - otherWall.thickness

      if (endpointIsWithinOtherThickness && otherWallCrossesEndpoint) {
        const nearFaceDistance =
          endpoint === 'start' ? maxAxisDistance : minAxisDistance

        offset =
          endpoint === 'start'
            ? Math.min(offset, -nearFaceDistance)
            : Math.min(offset, nearFaceDistance - length)
        continue
      }
    }

    const projectionOnOtherWall = getProjectionOnSegment(
      endpointPoint,
      otherWall.start,
      otherWall.end,
    )
    const distanceToOtherCenterline = distance(
      endpointPoint,
      projectionOnOtherWall.point,
    )
    const endpointHitsOtherWallBody =
      projectionOnOtherWall.t > WALL_JOIN_EPSILON_METERS &&
      projectionOnOtherWall.t < 1 - WALL_JOIN_EPSILON_METERS &&
      distanceToOtherCenterline <=
        otherWall.thickness / 2 + WALL_JOIN_EPSILON_METERS

    if (endpointHitsOtherWallBody) {
      const otherNormal = {
        x: -otherUnit.y,
        y: otherUnit.x,
      }
      const extensionDirection =
        endpoint === 'start' ? { x: -unit.x, y: -unit.y } : unit
      const directionDotNormal =
        extensionDirection.x * otherNormal.x +
        extensionDirection.y * otherNormal.y
      const signedDistanceToCenterline =
        (endpointPoint.x - projectionOnOtherWall.point.x) * otherNormal.x +
        (endpointPoint.y - projectionOnOtherWall.point.y) * otherNormal.y
      const faceDistances = [-otherWall.thickness / 2, otherWall.thickness / 2]
        .map((faceDistance) =>
          Math.abs(directionDotNormal) > 0.08
            ? (faceDistance - signedDistanceToCenterline) / directionDotNormal
            : Number.POSITIVE_INFINITY,
        )
        .filter((faceDistance) => faceDistance >= 0)
      const distanceToNearFace = Math.min(...faceDistances)

      if (Number.isFinite(distanceToNearFace)) {
        offset = Math.min(offset, -distanceToNearFace)
      }

      continue
    }

    const otherStartDistance = distance(endpointPoint, otherWall.start)
    const otherEndDistance = distance(endpointPoint, otherWall.end)
    const otherDirection =
      otherStartDistance <= CONNECTION_SNAP_METERS
        ? normalize(
            otherWall.end.x - otherWall.start.x,
            otherWall.end.y - otherWall.start.y,
          )
        : otherEndDistance <= CONNECTION_SNAP_METERS
          ? normalize(
              otherWall.start.x - otherWall.end.x,
              otherWall.start.y - otherWall.end.y,
            )
          : null

    if (!otherDirection) {
      continue
    }

    const isPerpendicular =
      Math.abs(unit.x * otherDirection.x + unit.y * otherDirection.y) <= 0.08

    if (!isPerpendicular) {
      continue
    }

    const turnsIntoMeasuredSide =
      otherDirection.x * faceNormal.x + otherDirection.y * faceNormal.y > 0.08

    if (turnsIntoMeasuredSide) {
      offset = Math.min(offset, -otherWall.thickness / 2)
    } else if (!straightContinuation) {
      offset = Math.max(offset, otherWall.thickness / 2)
    }
  }

  return {
    extension: offset,
    continuation: offset === 0 && straightContinuation?.thickness === wall.thickness
      ? straightContinuation.direction
      : undefined,
  }
}

function getInternalDimensionEndpointOffset(
  wall: Wall,
  endpoint: 'start' | 'end',
  side: -1 | 1,
  _renderedExtension: number,
  walls: Wall[],
  topology: WallTopology,
  decisions?: InternalEndpointOffsetDecision[],
) {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const length = Math.hypot(dx, dy)

  if (length === 0) {
    return 0
  }

  const unit = { x: dx / length, y: dy / length }
  const endpointPoint = endpoint === 'start' ? wall.start : wall.end
  const normal = { x: -unit.y, y: unit.x }
  const faceNormal = { x: normal.x * side, y: normal.y * side }
  const endpointAxisDistance = endpoint === 'start' ? 0 : length
  const endpointNormalDistance =
    (endpointPoint.x - wall.start.x) * normal.x +
    (endpointPoint.y - wall.start.y) * normal.y
  let offset = 0

  for (const otherWall of walls) {
    if (otherWall.id === wall.id) {
      continue
    }

    const polygon = topology.wallPolygonsById.get(otherWall.id)

    if (!polygon) {
      continue
    }

    const otherDx = otherWall.end.x - otherWall.start.x
    const otherDy = otherWall.end.y - otherWall.start.y
    const otherLength = Math.hypot(otherDx, otherDy)

    if (otherLength === 0) {
      continue
    }

    const otherDirection = {
      x: otherDx / otherLength,
      y: otherDy / otherLength,
    }
    const otherStartDistance = distance(endpointPoint, otherWall.start)
    const otherEndDistance = distance(endpointPoint, otherWall.end)
    const otherDirectionAwayFromEndpoint =
      otherStartDistance <= CONNECTION_SNAP_METERS
        ? otherDirection
        : otherEndDistance <= CONNECTION_SNAP_METERS
          ? { x: -otherDirection.x, y: -otherDirection.y }
          : null
    const isPerpendicular =
      Math.abs(unit.x * otherDirection.x + unit.y * otherDirection.y) <= 0.08

    if (!isPerpendicular) {
      continue
    }

    const adjoiningWallRunsAwayFromMeasuredSide = otherDirectionAwayFromEndpoint
      ? otherDirectionAwayFromEndpoint.x * faceNormal.x +
          otherDirectionAwayFromEndpoint.y * faceNormal.y <=
        0.08
      : false

    if (adjoiningWallRunsAwayFromMeasuredSide) {
      decisions?.push({
        endpoint,
        otherWallId: otherWall.id,
        otherWallKind: otherWall.kind,
        reason: 'using far end-cap face: adjoining wall runs away from measured side',
        side,
      })
    }

    const axisDistances = polygon.map(
      (point) => (point.x - wall.start.x) * unit.x + (point.y - wall.start.y) * unit.y,
    )
    const normalDistances = polygon.map(
      (point) =>
        (point.x - wall.start.x) * normal.x + (point.y - wall.start.y) * normal.y,
    )
    const minAxisDistance = Math.min(...axisDistances)
    const maxAxisDistance = Math.max(...axisDistances)
    const minNormalDistance = Math.min(...normalDistances)
    const maxNormalDistance = Math.max(...normalDistances)
    const endpointIsInsideOtherWallSpan =
      endpointAxisDistance >= minAxisDistance - CONNECTION_SNAP_METERS &&
      endpointAxisDistance <= maxAxisDistance + CONNECTION_SNAP_METERS &&
      endpointNormalDistance >= minNormalDistance - CONNECTION_SNAP_METERS &&
      endpointNormalDistance <= maxNormalDistance + CONNECTION_SNAP_METERS

    if (!endpointIsInsideOtherWallSpan) {
      continue
    }

    // A return that turns away leaves this face exposed to the far edge of the corner.
    const faceOffset = adjoiningWallRunsAwayFromMeasuredSide
      ? endpoint === 'start'
        ? -minAxisDistance
        : maxAxisDistance - length
      : endpoint === 'start'
        ? -maxAxisDistance
        : minAxisDistance - length

    decisions?.push({
      endpoint,
      otherWallId: otherWall.id,
      otherWallKind: otherWall.kind,
      reason: `offset ${offset.toFixed(3)} -> ${faceOffset.toFixed(3)}`,
      side,
    })
    offset = faceOffset
  }

  return offset
}

function getDimensionGuides(
  wall: Wall,
  walls: Wall[],
  topology: WallTopology,
  { externalDimensions, internalDimensions, includeDiagonalInterior = false, wallBodies }:
    Pick<FloorplanRenderOptions, 'externalDimensions' | 'internalDimensions'> & {
      includeDiagonalInterior?: boolean; wallBodies?: ReadonlyMap<string, Point[]>
    } = {
    externalDimensions: true,
    internalDimensions: true,
  },
): DimensionGuide[] {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const centerlineLength = Math.hypot(dx, dy)

  if (centerlineLength === 0 || (!externalDimensions && !internalDimensions)) {
    return []
  }

  const renderedWall = topology.renderedWallsById.get(wall.id)
  // Both endpoints of a short saved wall can snap to the same node.
  if (renderedWall && distance(renderedWall.wall.start, renderedWall.wall.end) === 0) {
    return []
  }

  const unitX = dx / centerlineLength
  const unitY = dy / centerlineLength
  const normalX = -unitY
  const normalY = unitX
  const offset = wall.thickness / 2 + DIMENSION_OFFSET_METERS
  const isDiagonalWall = Math.abs(unitX) > 0.001 && Math.abs(unitY) > 0.001
  const outside = wall.kind === 'internal' ? null : getExternalDimensionSide(wall, walls)
  const guides: DimensionGuide[] = []

  if (outside !== null && externalDimensions) {
    const side = outside
    const exteriorWall = renderedWall?.wall ?? wall
    const exteriorUnit = normalize(exteriorWall.end.x - exteriorWall.start.x, exteriorWall.end.y - exteriorWall.start.y)
    const exteriorNormal = { x: -exteriorUnit.y * side, y: exteriorUnit.x * side }
    const getJoin = (endpoint: 'start' | 'end', extension: number) => getAngledExteriorDimensionEndpoint(
      exteriorWall, endpoint, side, exteriorUnit, exteriorNormal, walls, topology, wallBodies,
    ) ?? getExternalDimensionEndpoint(exteriorWall, endpoint, side, extension, walls, topology)
    const startJoin = getJoin('start', renderedWall?.startExtension ?? 0)
    const endJoin = getJoin('end', renderedWall?.endExtension ?? 0)
    const measuredSegment = {
      start: {
        x: exteriorWall.start.x - exteriorUnit.x * startJoin.extension,
        y: exteriorWall.start.y - exteriorUnit.y * startJoin.extension,
      },
      end: {
        x: exteriorWall.end.x + exteriorUnit.x * endJoin.extension,
        y: exteriorWall.end.y + exteriorUnit.y * endJoin.extension,
      },
    }
    const rulerPoint = (point: Point, continuation?: Point) => {
      if (!continuation) return { x: point.x + exteriorNormal.x * offset, y: point.y + exteriorNormal.y * offset }
      // Intersect the offset lines so both rulers use the same tick at a slight bend.
      const adjacentNormal = { x: -continuation.y, y: continuation.x }
      const dot = exteriorNormal.x * adjacentNormal.x + exteriorNormal.y * adjacentNormal.y
      const sign = Math.sign(dot)
      const scale = offset / (1 + Math.abs(dot))
      return {
        x: point.x + (exteriorNormal.x + adjacentNormal.x * sign) * scale,
        y: point.y + (exteriorNormal.y + adjacentNormal.y * sign) * scale,
      }
    }
    const start = rulerPoint(measuredSegment.start, startJoin.continuation)
    const end = rulerPoint(measuredSegment.end, endJoin.continuation)
    const measuredLength = distance(measuredSegment.start, measuredSegment.end)
    const onWallFace = (point: Point) => ({
      x: point.x + exteriorNormal.x * wall.thickness / 2,
      y: point.y + exteriorNormal.y * wall.thickness / 2,
    })

    guides.push({
      start,
      end,
      faceStart: onWallFace(measuredSegment.start),
      faceEnd: onWallFace(measuredSegment.end),
      witnessStart: startJoin.showWitness,
      witnessEnd: endJoin.showWitness,
      labelPoint: {
        x: (start.x + end.x) / 2,
        y: (start.y + end.y) / 2,
      },
      tickMode: 'cross',
      side,
      length: measuredLength,
      rotation: (Math.atan2(exteriorUnit.y, exteriorUnit.x) * 180) / Math.PI,
    })
  }

  if (!internalDimensions || (isDiagonalWall && !includeDiagonalInterior)) {
    return guides
  }

  // Partitions have two interior faces. For a perimeter wall only the face
  // opposite the outside belongs to the internal dimension layer, even before
  // the perimeter has closed into a room.
  const internalSides: (-1 | 1)[] = outside === null ? [-1, 1] : [outside === 1 ? -1 : 1]
  const sides = internalSides.map((side) => ({
    side,
    blockers: getFaceBlockers(wall, side, walls, topology),
  }))
  const candidates = sides.flatMap<DimensionCandidate>(({ side, blockers }) => {
    const startContinuation = getInternalDimensionEndpointOffset(
      wall,
      'start',
      side,
      renderedWall?.startExtension ?? 0,
      walls,
      topology,
    )
    const endContinuation = getInternalDimensionEndpointOffset(
      wall,
      'end',
      side,
      renderedWall?.endExtension ?? 0,
      walls,
      topology,
    )
    const faceStart = {
      x: wall.start.x - unitX * startContinuation,
      y: wall.start.y - unitY * startContinuation,
    }
    const faceEnd = {
      x: wall.end.x + unitX * endContinuation,
      y: wall.end.y + unitY * endContinuation,
    }
    const inward = { x: normalX * side, y: normalY * side }
    const halfThickness = wall.thickness / 2
    const visibleLength = distance(faceStart, faceEnd)

    return subtractBlockedIntervals(
      visibleLength,
      blockers.map(([start, end]) => [
        start + startContinuation,
        end + startContinuation,
      ]),
    ).map(([segmentStart, segmentEnd]) => {
      const segmentFaceStart = {
        x: faceStart.x + unitX * segmentStart + inward.x * halfThickness,
        y: faceStart.y + unitY * segmentStart + inward.y * halfThickness,
      }
      const segmentFaceEnd = {
        x: faceStart.x + unitX * segmentEnd + inward.x * halfThickness,
        y: faceStart.y + unitY * segmentEnd + inward.y * halfThickness,
      }

      return {
        ...createInteriorDimensionGuide(segmentFaceStart, segmentFaceEnd, inward),
        blockerCount: blockers.length,
        segmentEnd,
        segmentStart,
        side,
      }
    })
  })

  return [...guides, ...candidates]
}

function createInteriorDimensionGuide(faceStart: Point, faceEnd: Point, inward: Point): DimensionGuide {
  const offset = (point: Point) => ({
    x: point.x + inward.x * DIMENSION_OFFSET_METERS,
    y: point.y + inward.y * DIMENSION_OFFSET_METERS,
  })
  const start = offset(faceStart)
  const end = offset(faceEnd)
  return {
    start, end, faceStart, faceEnd,
    labelPoint: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
    tickMode: 'internal',
    length: distance(faceStart, faceEnd),
    rotation: (Math.atan2(faceEnd.y - faceStart.y, faceEnd.x - faceStart.x) * 180) / Math.PI,
  }
}

function getInteriorFaceRange(guide: DimensionGuide, other: DimensionGuide, tolerance: number): [number, number] | null {
  const { faceStart, faceEnd } = guide
  const unit = normalize(faceEnd.x - faceStart.x, faceEnd.y - faceStart.y)
  const inward = { x: guide.start.x - faceStart.x, y: guide.start.y - faceStart.y }
  const otherInward = { x: other.start.x - other.faceStart.x, y: other.start.y - other.faceStart.y }
  const facing = inward.x * otherInward.x + inward.y * otherInward.y
  if (facing < DIMENSION_OFFSET_METERS ** 2 * STRAIGHT_DIMENSION_JOIN_MIN_DOT) return null

  const start = { x: other.faceStart.x - faceStart.x, y: other.faceStart.y - faceStart.y }
  const end = { x: other.faceEnd.x - faceStart.x, y: other.faceEnd.y - faceStart.y }
  if ([start, end].some(point => Math.abs(unit.x * point.y - unit.y * point.x) > tolerance)) return null
  const a = start.x * unit.x + start.y * unit.y
  const b = end.x * unit.x + end.y * unit.y
  return [Math.min(a, b), Math.max(a, b)]
}

function sliceInteriorDimension(guide: DimensionGuide, start: number, end: number) {
  const { faceStart, faceEnd } = guide
  const unit = normalize(faceEnd.x - faceStart.x, faceEnd.y - faceStart.y)
  const inward = normalize(guide.start.x - faceStart.x, guide.start.y - faceStart.y)
  const pointAt = (along: number) => ({ x: faceStart.x + unit.x * along, y: faceStart.y + unit.y * along })
  return createInteriorDimensionGuide(pointAt(start), pointAt(end), inward)
}

function getRoomDimensionCorners(boundary: Point[]) {
  const corners = [...boundary]
  for (let index = corners.length - 1; index >= 0 && corners.length > 3; index--) {
    const start = corners[(index + corners.length - 1) % corners.length]
    const join = corners[index]
    const end = corners[(index + 1) % corners.length]
    const before = normalize(join.x - start.x, join.y - start.y)
    const after = normalize(end.x - join.x, end.y - join.y)
    if (dot(before, after) < STRAIGHT_DIMENSION_JOIN_MIN_DOT) continue
    const projection = getProjectionOnSegment(join, start, end)
    if (distance(join, projection.point) <= WALL_JOIN_EPSILON_METERS) corners.splice(index, 1)
  }
  return corners
}

function getRoomBoundaryGuides(polygon: Point[], showWitnesses = false) {
  const side = Math.sign(getSignedArea(polygon))
  const along = polygon.map((point, index) => {
    const next = polygon[(index + 1) % polygon.length]
    return normalize(next.x - point.x, next.y - point.y)
  })
  const normals = along.map(direction => ({ x: -direction.y * side, y: direction.x * side }))
  const corners = showWitnesses ? polygon.map((_, index) => {
    const previous = (index + polygon.length - 1) % polygon.length
    return isObliqueDimensionJoin(along[previous], along[index])
  }) : []
  return polygon.flatMap((start, index) => {
    const next = (index + 1) % polygon.length
    const end = polygon[next]
    if (distance(start, end) < MIN_WALL_LENGTH_METERS) return []
    const guide = createInteriorDimensionGuide(start, end, normals[index])
    return [{ ...guide, witnessStart: corners[index], witnessEnd: corners[next] }]
  })
}

function getInteriorDimensionGuides(wallGuides: DimensionGuide[], roomBoundaries: Point[][]) {
  const roomGuides = roomBoundaries.flatMap(boundary => getRoomBoundaryGuides(boundary))

  // Retain measurements along open walls in the same plan, outside the room edges.
  const openGuides = wallGuides.flatMap(guide => {
    const covered = roomGuides.flatMap(room => {
      const range = getInteriorFaceRange(guide, room, WALL_JOIN_EPSILON_METERS)
      return range ? [[range[0] - WALL_JOIN_EPSILON_METERS, range[1] + WALL_JOIN_EPSILON_METERS] as [number, number]] : []
    })
    return covered.length
      ? subtractBlockedIntervals(distance(guide.faceStart, guide.faceEnd), covered)
        .map(([start, end]) => sliceInteriorDimension(guide, start, end))
      : [guide]
  })

  const merged: DimensionGuide[] = []
  const tolerance = 0.001
  for (let guide of openGuides) {
    for (let i = 0; i < merged.length;) {
      const range = getInteriorFaceRange(guide, merged[i], tolerance)
      const length = distance(guide.faceStart, guide.faceEnd)
      if (!range || range[1] < -tolerance || range[0] > length + tolerance) {
        i++
        continue
      }
      guide = sliceInteriorDimension(guide, Math.min(0, range[0]), Math.max(length, range[1]))
      merged.splice(i, 1)
      i = 0
    }
    merged.push(guide)
  }
  const roomDimensions = roomBoundaries.flatMap(boundary => getRoomBoundaryGuides(getRoomDimensionCorners(boundary), true))
  return [...roomDimensions, ...merged]
}

function snapToWallDirection(start: Point, end: Point): Point {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const length = Math.hypot(dx, dy)

  if (length === 0) {
    return end
  }

  const snappedAngle =
    Math.round(Math.atan2(dy, dx) / WALL_DIRECTION_SNAP_RADIANS) *
    WALL_DIRECTION_SNAP_RADIANS

  return {
    x: start.x + Math.cos(snappedAngle) * length,
    y: start.y + Math.sin(snappedAngle) * length,
  }
}

function getDistanceFromPointToRay(point: Point, rayStart: Point, rayEnd: Point) {
  const dx = rayEnd.x - rayStart.x
  const dy = rayEnd.y - rayStart.y
  const length = Math.hypot(dx, dy)

  if (length === 0) {
    return distance(point, rayStart)
  }

  return Math.abs((point.x - rayStart.x) * dy - (point.y - rayStart.y) * dx) /
    length
}

function rotateVector(vector: Point, angle: number) {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)

  return {
    x: vector.x * cos - vector.y * sin,
    y: vector.x * sin + vector.y * cos,
  }
}

function getRoofPlacementRotation(
  roofType: RoofStructure['type'],
  direction: RoofPlacementDirection,
) {
  if (roofType === 'up-and-over') {
    return direction === 'east' || direction === 'west' ? -Math.PI / 2 : 0
  }

  if (roofType === 'lean-to') {
    if (direction === 'east') {
      return 0
    }

    if (direction === 'west') {
      return Math.PI
    }

    if (direction === 'north') {
      return Math.PI / 2
    }

    return -Math.PI / 2
  }

  if (direction === 'east') {
    return 0
  }

  if (direction === 'west') {
    return Math.PI
  }

  if (direction === 'north') {
    return -Math.PI / 2
  }

  return Math.PI / 2
}

function getRoomContainingPoint(rooms: DetectedRoom[], point: Point) {
  return rooms.find((room) => pointIsInPolygon(point, room.polygon)) ?? null
}

function getExteriorWallSide(wall: Wall, rooms: DetectedRoom[]): -1 | 1 {
  if (wall.kind !== 'external') {
    return 1
  }

  const length = distance(wall.start, wall.end)

  if (length <= 0.000001) {
    return 1
  }

  const unit = {
    x: (wall.end.x - wall.start.x) / length,
    y: (wall.end.y - wall.start.y) / length,
  }
  const normal = {
    x: -unit.y,
    y: unit.x,
  }
  const midpoint = {
    x: (wall.start.x + wall.end.x) / 2,
    y: (wall.start.y + wall.end.y) / 2,
  }
  const sampleDistance = wall.thickness / 2 + 0.08
  const positiveRoom = getRoomContainingPoint(rooms, {
    x: midpoint.x + normal.x * sampleDistance,
    y: midpoint.y + normal.y * sampleDistance,
  })
  const negativeRoom = getRoomContainingPoint(rooms, {
    x: midpoint.x - normal.x * sampleDistance,
    y: midpoint.y - normal.y * sampleDistance,
  })

  if (positiveRoom && !negativeRoom) {
    return -1
  }

  if (negativeRoom && !positiveRoom) {
    return 1
  }

  return 1
}

function getLeanToRotationFromSnappedWall(
  points: Point[],
  walls: Wall[],
  rooms: DetectedRoom[],
) {
  if (points.length < 2) {
    return null
  }

  const tolerance = 0.18
  const selectedWall = walls
    .filter((wall) => wall.kind === 'external')
    .map((wall) => {
      const wallLength = distance(wall.start, wall.end)

      if (wallLength <= 0.000001) {
        return null
      }

      const unit = {
        x: (wall.end.x - wall.start.x) / wallLength,
        y: (wall.end.y - wall.start.y) / wallLength,
      }
      const matchedPoints = points.flatMap((point) => {
        const closestPoint = getClosestPointOnSegment(
          point,
          wall.start,
          wall.end,
        )
        const pointDistance = distance(point, closestPoint)

        if (pointDistance > tolerance) {
          return []
        }

        return [{
          distance: pointDistance,
          station:
            (closestPoint.x - wall.start.x) * unit.x +
            (closestPoint.y - wall.start.y) * unit.y,
        }]
      })
      const span =
        matchedPoints.length > 1
          ? Math.max(...matchedPoints.map((point) => point.station)) -
            Math.min(...matchedPoints.map((point) => point.station))
          : 0
      const averageDistance =
        matchedPoints.length > 0
          ? matchedPoints.reduce(
              (total, point) => total + point.distance,
              0,
            ) / matchedPoints.length
          : Number.POSITIVE_INFINITY

      return {
        averageDistance,
        matchedPoints,
        span,
        wall,
      }
    })
    .filter((candidate): candidate is NonNullable<typeof candidate> =>
      Boolean(candidate),
    )
    .filter(({ matchedPoints, span }) => matchedPoints.length >= 2 && span >= 0.3)
    .sort((firstCandidate, secondCandidate) => {
      return (
        secondCandidate.span - firstCandidate.span ||
        firstCandidate.averageDistance - secondCandidate.averageDistance
      )
    })[0]?.wall

  if (!selectedWall) {
    return null
  }

  const exteriorSide = getExteriorWallSide(selectedWall, rooms)
  return getLeanToRotationFromMountingWall(selectedWall, points, exteriorSide)
}

function getUpAndOverRotationFromPlacementPoints(points: Point[]) {
  if (points.length < 2) {
    return null
  }

  const getRotationFromRun = (runAngle: number) => Math.PI / 2 - runAngle

  if (points.length === 2) {
    const dx = points[1].x - points[0].x
    const dy = points[1].y - points[0].y
    const length = Math.hypot(dx, dy)

    return length <= 0.000001 ? null : getRotationFromRun(Math.atan2(dy, dx))
  }

  let bestRightAngleArea = 0
  let bestRightAngleRunAngle: number | null = null

  points.forEach((cornerPoint, cornerIndex) => {
    points.forEach((firstPoint, firstIndex) => {
      if (firstIndex === cornerIndex) {
        return
      }

      points.forEach((secondPoint, secondIndex) => {
        if (secondIndex === cornerIndex || secondIndex <= firstIndex) {
          return
        }

        const firstVector = {
          x: firstPoint.x - cornerPoint.x,
          y: firstPoint.y - cornerPoint.y,
        }
        const secondVector = {
          x: secondPoint.x - cornerPoint.x,
          y: secondPoint.y - cornerPoint.y,
        }
        const firstLength = Math.hypot(firstVector.x, firstVector.y)
        const secondLength = Math.hypot(secondVector.x, secondVector.y)

        if (firstLength <= 0.000001 || secondLength <= 0.000001) {
          return
        }

        const perpendicularError = Math.abs(
          (firstVector.x * secondVector.x + firstVector.y * secondVector.y) /
            (firstLength * secondLength),
        )

        if (perpendicularError > 0.08) {
          return
        }

        const longerVector =
          firstLength >= secondLength ? firstVector : secondVector
        const area = firstLength * secondLength

        if (area > bestRightAngleArea) {
          bestRightAngleArea = area
          bestRightAngleRunAngle = Math.atan2(longerVector.y, longerVector.x)
        }
      })
    })
  })

  if (bestRightAngleRunAngle !== null) {
    return getRotationFromRun(bestRightAngleRunAngle)
  }

  const parallelAngleDistance = (firstAngle: number, secondAngle: number) => {
    const rawDistance = Math.abs(firstAngle - secondAngle) % Math.PI
    return Math.min(rawDistance, Math.PI - rawDistance)
  }
  const pairAngles: Array<{
    angle: number
    length: number
  }> = []

  points.forEach((firstPoint, firstIndex) => {
    points.slice(firstIndex + 1).forEach((secondPoint) => {
      const dx = secondPoint.x - firstPoint.x
      const dy = secondPoint.y - firstPoint.y
      const length = Math.hypot(dx, dy)

      if (length <= 0.000001) {
        return
      }

      pairAngles.push({
        angle: Math.atan2(dy, dx),
        length,
      })
    })
  })

  if (pairAngles.length === 0) {
    return null
  }

  const parallelTolerance = (5 * Math.PI) / 180
  const groupedAngles = pairAngles.reduce<
    Array<{
      angle: number
      count: number
      maxLength: number
      totalLength: number
    }>
  >((groups, pair) => {
    const group = groups.find(
      (candidate) =>
        parallelAngleDistance(candidate.angle, pair.angle) <= parallelTolerance,
    )

    if (!group) {
      groups.push({
        angle: pair.angle,
        count: 1,
        maxLength: pair.length,
        totalLength: pair.length,
      })
      return groups
    }

    group.count += 1
    group.maxLength = Math.max(group.maxLength, pair.length)
    group.totalLength += pair.length
    return groups
  }, [])

  const bestGroup =
    groupedAngles
      .filter((group) => group.count > 1)
      .sort(
        (firstGroup, secondGroup) =>
          secondGroup.totalLength - firstGroup.totalLength ||
          secondGroup.maxLength - firstGroup.maxLength,
      )[0] ?? null
  const fallbackPair = [...pairAngles].sort(
    (firstPair, secondPair) => secondPair.length - firstPair.length,
  )[0]

  return getRotationFromRun(bestGroup?.angle ?? fallbackPair.angle)
}

function getRoofPlacementBounds({
  overhangEnd,
  overhangSide,
  overhangSideNegative,
  overhangSidePositive,
  points,
  roofType,
  rotation,
}: {
  overhangEnd: number
  overhangSide: number
  overhangSideNegative?: number
  overhangSidePositive?: number
  points: Point[]
  roofType: RoofStructure['type']
  rotation: number
}) {
  if (points.length < 2) {
    return null
  }

  const localPoints = points.map((point) => rotateVector(point, rotation))
  const minX = Math.min(...localPoints.map((point) => point.x))
  const maxX = Math.max(...localPoints.map((point) => point.x))
  const minY = Math.min(...localPoints.map((point) => point.y))
  const maxY = Math.max(...localPoints.map((point) => point.y))
  const negativeSideOverhang = Math.max(
    0,
    overhangSideNegative ?? overhangSide,
  )
  const positiveSideOverhang = Math.max(
    0,
    overhangSidePositive ?? overhangSide,
  )
  const expandedMinX =
    roofType === 'lean-to' ? minX - negativeSideOverhang : minX - negativeSideOverhang
  const expandedMaxX =
    roofType === 'lean-to' ? maxX : maxX + positiveSideOverhang
  const expandedMinY = minY - overhangEnd
  const expandedMaxY = maxY + overhangEnd
  const localCenter = {
    x: (expandedMinX + expandedMaxX) / 2,
    y: (expandedMinY + expandedMaxY) / 2,
  }
  const position = rotateVector(localCenter, -rotation)

  return {
    depth: Math.max(0.3, expandedMaxY - expandedMinY),
    position,
    width: Math.max(0.3, expandedMaxX - expandedMinX),
  }
}

function getRoofSupportBounds(points: Point[], rotation: number, measuredLeanTo = false) {
  if (points.length < 2) {
    return null
  }

  const localPoints = points.map((point) => rotateVector(point, rotation))
  const maxX = Math.max(...localPoints.map((point) => point.x))
  const selectedMinX = Math.min(...localPoints.map((point) => point.x))
  // With two mounting points keep the minimum support run on the canopy side.
  const minX = measuredLeanTo ? Math.min(selectedMinX, maxX - 0.3) : selectedMinX
  const minY = Math.min(...localPoints.map((point) => point.y))
  const maxY = Math.max(...localPoints.map((point) => point.y))
  const localCenter = {
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
  }

  return {
    depth: Math.max(0.3, maxY - minY),
    position: rotateVector(localCenter, -rotation),
    width: Math.max(0.3, maxX - minX),
  }
}

function getRoofPlanSupportLocalBounds(roof: RoofStructure) {
  const halfWidth = Math.max(roof.width, 0.3) / 2
  const halfDepth = Math.max(roof.depth, 0.3) / 2

  if (roof.supportPosition && roof.supportWidth && roof.supportDepth) {
    const supportCenterLocal = rotateVector(
      {
        x: roof.supportPosition.x - roof.position.x,
        y: roof.supportPosition.y - roof.position.y,
      },
      roof.rotation,
    )
    const supportHalfWidth = Math.max(roof.supportWidth, 0.3) / 2
    const supportHalfDepth = Math.max(roof.supportDepth, 0.3) / 2

    return {
      maxX: supportCenterLocal.x + supportHalfWidth,
      maxY: supportCenterLocal.y + supportHalfDepth,
      minX: supportCenterLocal.x - supportHalfWidth,
      minY: supportCenterLocal.y - supportHalfDepth,
    }
  }

  if (roof.type === 'hip') {
    return {
      maxX: halfWidth,
      maxY: halfDepth,
      minX: -halfWidth,
      minY: -halfDepth,
    }
  }

  const endOverhang = Math.max(0, roof.overhangEnd ?? 0)
  const negativeSideOverhang = Math.max(
    0,
    roof.overhangSideNegative ?? roof.overhangSide ?? 0,
  )
  const positiveSideOverhang = Math.max(
    0,
    roof.overhangSidePositive ?? roof.overhangSide ?? 0,
  )

  return {
    maxX:
      roof.type === 'lean-to' ? halfWidth : halfWidth - positiveSideOverhang,
    maxY: halfDepth - endOverhang,
    minX: -halfWidth + negativeSideOverhang,
    minY: -halfDepth + endOverhang,
  }
}

function getRoofWorldPointFromLocal(roof: RoofStructure, localPoint: Point) {
  const worldOffset = rotateVector(localPoint, -roof.rotation)

  return {
    x: roof.position.x + worldOffset.x,
    y: roof.position.y + worldOffset.y,
  }
}

function getRoofPlacementSupportPoints({
  points,
  roofType,
  rotation,
  walls,
}: {
  points: Point[]
  roofType: RoofStructure['type']
  rotation: number
  walls: Wall[]
}) {
  if (points.length < 2 || roofType === 'hip' || roofType === 'bay') {
    return points
  }

  const localPoints = points.map((point) => rotateVector(point, rotation))
  const minX = Math.min(...localPoints.map((point) => point.x))
  const maxX = Math.max(...localPoints.map((point) => point.x))
  const minY = Math.min(...localPoints.map((point) => point.y))
  const maxY = Math.max(...localPoints.map((point) => point.y))
  const tolerance = 0.18
  const supportPoints = [...points]
  const addPoint = (point: Point) => {
    if (!supportPoints.some((supportPoint) => pointsMatch(supportPoint, point))) {
      supportPoints.push(point)
    }
  }

  walls
    .filter((wall) => wall.kind === 'external')
    .forEach((wall) => {
      const start = rotateVector(wall.start, rotation)
      const end = rotateVector(wall.end, rotation)
      const wallMinX = Math.min(start.x, end.x)
      const wallMaxX = Math.max(start.x, end.x)
      const wallMinY = Math.min(start.y, end.y)
      const wallMaxY = Math.max(start.y, end.y)
      const runsAlongRoofWidth = Math.abs(end.x - start.x) >= Math.abs(end.y - start.y)
      const runsAlongRoofDepth = !runsAlongRoofWidth
      const overlapsSelectedWidth = wallMaxX >= minX - tolerance &&
        wallMinX <= maxX + tolerance
      const overlapsSelectedDepth = wallMaxY >= minY - tolerance &&
        wallMinY <= maxY + tolerance
      const onSelectedGableLine =
        runsAlongRoofWidth &&
        overlapsSelectedWidth &&
        ((Math.abs(start.y - minY) <= tolerance &&
          Math.abs(end.y - minY) <= tolerance) ||
          (Math.abs(start.y - maxY) <= tolerance &&
            Math.abs(end.y - maxY) <= tolerance))
      const onSelectedLeanToHighLine =
        roofType === 'lean-to' &&
        runsAlongRoofDepth &&
        overlapsSelectedDepth &&
        Math.abs(start.x - maxX) <= tolerance &&
        Math.abs(end.x - maxX) <= tolerance

      const selectedHasWallStart = points.some((point) =>
        pointsMatch(point, wall.start),
      )
      const selectedHasWallEnd = points.some((point) =>
        pointsMatch(point, wall.end),
      )

      if (
        (onSelectedGableLine || onSelectedLeanToHighLine) &&
        selectedHasWallStart &&
        selectedHasWallEnd
      ) {
        addPoint(wall.start)
        addPoint(wall.end)
      }
    })

  if (roofType !== 'lean-to') {
    return supportPoints
  }

  const highSideLocalX = Math.max(
    ...supportPoints.map((point) => rotateVector(point, rotation).x),
  )
  const renderedExternalWalls = getRenderedWalls(walls).filter(
    ({ wall }) => {
      if (wall.kind !== 'external') return false
      const start = rotateVector(wall.start, rotation)
      const end = rotateVector(wall.end, rotation)
      // At a corner, a crossing end wall may be closer than the mounting
      // facade. Only a wall parallel to the high edge can set its side face.
      return Math.abs(end.x - start.x) <= 0.001
    },
  )

  return supportPoints.map((point) => {
    const localPoint = rotateVector(point, rotation)

    if (Math.abs(localPoint.x - highSideLocalX) > tolerance) {
      return point
    }

    const renderedWall = renderedExternalWalls.find(({ wall }) => {
        const closestPoint = getClosestPointOnSegment(
          point,
          wall.start,
          wall.end,
        )

        return distance(point, closestPoint) <= tolerance
      })

    if (!renderedWall) {
      return point
    }

    // The mounting wall is parallel to local Y. Its canopy-facing side is
    // always negative X, including when both points are on the centreline.
    const { wall } = renderedWall
    const highSideFaceX = rotateVector(wall.start, rotation).x - wall.thickness / 2

    return normalizeRoofAnchorPoint(
      rotateVector({ x: highSideFaceX, y: localPoint.y }, -rotation),
    )
  })
}

function getRoofPlacementPointKey(point: Point) {
  return `${point.x.toFixed(3)}:${point.y.toFixed(3)}`
}

function pointsMatch(firstPoint: Point, secondPoint: Point, tolerance = 0.01) {
  return distance(firstPoint, secondPoint) <= tolerance
}

function normalizeRoofAnchorPoint(point: Point) {
  return {
    x: Number(point.x.toFixed(6)),
    y: Number(point.y.toFixed(6)),
  }
}

function getClosestRoofAnchorPoint(point: Point, walls: Wall[]) {
  const cornerCandidates = walls
    .filter((wall) => wall.kind === 'external')
    .flatMap((wall) => [wall.start, wall.end])
    .map((candidatePoint) => ({
      distance: distance(point, candidatePoint),
      point: candidatePoint,
    }))
    .filter((candidate) => candidate.distance <= 0.22)
  const wallCandidate = findRoofPlacementWallAnchor(point, walls)
  const candidates = [
    ...cornerCandidates,
    ...(wallCandidate
      ? [{ distance: distance(point, wallCandidate), point: wallCandidate }]
      : []),
  ].sort((firstCandidate, secondCandidate) => firstCandidate.distance - secondCandidate.distance)

  return candidates[0]?.point ?? null
}

function getDimensionChevron(
  point: Point,
  rotation: number,
  direction: 1 | -1,
  viewportScale: number,
): [Point, Point, Point] {
  const angle = (rotation * Math.PI) / 180
  const axis = {
    x: Math.cos(angle) * direction,
    y: Math.sin(angle) * direction,
  }
  const chevronLengthMeters = Math.min(
    DIMENSION_CHEVRON_LENGTH_METERS,
    DIMENSION_CHEVRON_MAX_SCREEN_PIXELS / viewportScale / METERS_TO_PIXELS,
  )
  const firstArm = rotateVector(axis, DIMENSION_CHEVRON_ANGLE_RADIANS)
  const secondArm = rotateVector(axis, -DIMENSION_CHEVRON_ANGLE_RADIANS)

  return [
    point,
    {
      x: point.x + firstArm.x * chevronLengthMeters,
      y: point.y + firstArm.y * chevronLengthMeters,
    },
    {
      x: point.x + secondArm.x * chevronLengthMeters,
      y: point.y + secondArm.y * chevronLengthMeters,
    },
  ]
}

function getDimensionEndTick(
  point: Point,
  rotation: number,
  viewportScale: number,
): [Point, Point] {
  const angle = (rotation * Math.PI) / 180
  const normal = {
    x: -Math.sin(angle),
    y: Math.cos(angle),
  }
  const tickLengthMeters = Math.min(
    DIMENSION_TICK_METERS,
    DIMENSION_TICK_MAX_SCREEN_PIXELS / viewportScale / METERS_TO_PIXELS,
  )

  return [
    {
      x: point.x - normal.x * tickLengthMeters,
      y: point.y - normal.y * tickLengthMeters,
    },
    {
      x: point.x + normal.x * tickLengthMeters,
      y: point.y + normal.y * tickLengthMeters,
    },
  ]
}

function normalizeAngle(angle: number) {
  return angle < 0 ? angle + Math.PI * 2 : angle
}

function getAngleWidget(start: Point, end: Point): AngleWidget | null {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const wallLength = Math.hypot(dx, dy)

  if (wallLength < MIN_WALL_LENGTH_METERS) {
    return null
  }

  const angle = normalizeAngle(Math.atan2(dy, dx))
  const steps = Math.max(8, Math.ceil((angle / (Math.PI * 2)) * 48))
  const arcPoints = Array.from({ length: steps + 1 }, (_, index) => {
    const stepAngle = (angle * index) / steps
    return [
      (start.x + Math.cos(stepAngle) * ANGLE_WIDGET_RADIUS_METERS) *
        METERS_TO_PIXELS,
      (start.y + Math.sin(stepAngle) * ANGLE_WIDGET_RADIUS_METERS) *
        METERS_TO_PIXELS,
    ]
  }).flat()
  const labelAngle = angle / 2

  return {
    arcPoints,
    baselineEnd: {
      x: start.x + ANGLE_WIDGET_RADIUS_METERS,
      y: start.y,
    },
    labelPoint: {
      x: start.x + Math.cos(labelAngle) * (ANGLE_WIDGET_RADIUS_METERS + 0.28),
      y: start.y + Math.sin(labelAngle) * (ANGLE_WIDGET_RADIUS_METERS + 0.28),
    },
    label: `${Math.round((angle * 180) / Math.PI)}°`,
  }
}

function getClosestPointOnSegment(point: Point, start: Point, end: Point): Point {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lengthSquared = dx * dx + dy * dy

  if (lengthSquared === 0) {
    return start
  }

  const t = Math.max(
    0,
    Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared),
  )

  return {
    x: start.x + t * dx,
    y: start.y + t * dy,
  }
}

function pointTouchesWall(point: Point, wall: Pick<Wall, 'end' | 'start'>) {
  return (
    distance(point, getClosestPointOnSegment(point, wall.start, wall.end)) <=
    WALL_DRAG_CONNECTION_TOLERANCE_METERS
  )
}

function getConnectedWallDragIds(walls: Wall[], seedWallIds: string[], mountedEndpoints: Set<string>) {
  const seedWalls = walls.filter((wall) => seedWallIds.includes(wall.id))
  const movingWallIds = new Set(seedWalls.map((wall) => wall.id))

  walls.forEach((wall) => {
    if (movingWallIds.has(wall.id)) {
      return
    }

    if (
      mountedEndpoints.has(`${wall.id}:start`) || mountedEndpoints.has(`${wall.id}:end`) || seedWalls.some(
        (seedWall) =>
          pointTouchesWall(wall.start, seedWall) ||
          pointTouchesWall(wall.end, seedWall),
      )
    ) {
      movingWallIds.add(wall.id)
    }
  })

  return [...movingWallIds]
}

function getWallTranslationUpdates(
  wallIds: string[],
  startWalls: Record<string, Pick<Wall, 'end' | 'start'>>,
  seedWalls: Array<Pick<Wall, 'id' | 'end' | 'start'>>,
  delta: Point,
  touchesWall = pointTouchesWall,
  mountedEndpoints?: Set<string>,
) {
  const seedWallIds = new Set(seedWalls.map((wall) => wall.id))
  const translate = (point: Point) => ({ x: point.x + delta.x, y: point.y + delta.y })
  const updates = wallIds.flatMap((wallId) => {
    const wall = startWalls[wallId]
    if (!wall) return []

    const isSeed = seedWallIds.has(wallId)
    const moveStart = isSeed || mountedEndpoints?.has(`${wallId}:start`) || seedWalls.some((seed) => touchesWall(wall.start, seed))
    const moveEnd = isSeed || mountedEndpoints?.has(`${wallId}:end`) || seedWalls.some((seed) => touchesWall(wall.end, seed))
    if (!moveStart && !moveEnd) return []

    return [[wallId, {
      start: moveStart ? translate(wall.start) : wall.start,
      end: moveEnd ? translate(wall.end) : wall.end,
    }] as const]
  })
  return Object.fromEntries(updates)
}

function getProjectionOnSegment(point: Point, start: Point, end: Point) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lengthSquared = dx * dx + dy * dy

  if (lengthSquared === 0) {
    return { point: start, t: 0 }
  }

  const rawT = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared
  const t = Math.max(0, Math.min(1, rawT))

  return {
    point: {
      x: start.x + t * dx,
      y: start.y + t * dy,
    },
    t,
  }
}

function getWallLength(wall: Wall) {
  return distance(wall.start, wall.end)
}

function getWallAngle(wall: Wall) {
  return Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x)
}

function getWallMountForPoint(point: Point, walls: Wall[]) {
  const candidates = walls
    .map((wall) => {
      const projection = getProjectionOnSegment(point, wall.start, wall.end)

      return {
        distance: distance(point, projection.point),
        point: projection.point,
        t: projection.t,
        wall,
      }
    })
    .filter((candidate) => candidate.distance <= WALL_MODEL_SNAP_DISTANCE_METERS)
    .sort((firstCandidate, secondCandidate) => firstCandidate.distance - secondCandidate.distance)

  const closest = candidates[0]

  if (!closest) {
    return null
  }

  return {
    position: closest.point,
    rotation: getWallAngle(closest.wall),
    wallAttachment: {
      wallId: closest.wall.id,
      offset: closest.t * getWallLength(closest.wall),
    },
  }
}

function getOffsetSegment(
  wall: Wall,
  offset: number,
  startExtension = 0,
  endExtension = 0,
): SnapSegment {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const length = Math.hypot(dx, dy)

  if (length === 0) {
    return { start: wall.start, end: wall.end }
  }

  const normalX = -dy / length
  const normalY = dx / length
  const unitX = dx / length
  const unitY = dy / length

  return {
    start: {
      x: wall.start.x - unitX * startExtension + normalX * offset,
      y: wall.start.y - unitY * startExtension + normalY * offset,
    },
    end: {
      x: wall.end.x + unitX * endExtension + normalX * offset,
      y: wall.end.y + unitY * endExtension + normalY * offset,
    },
  }
}

function getSnapSegments(
  walls: Wall[],
  wallKind: WallKind,
): SnapSegment[] {
  return getRenderedWalls(walls).flatMap(({ wall, startExtension, endExtension }) => {
    const centerSegment = {
      ...getOffsetSegment(wall, 0, startExtension, endExtension),
      snapWall: wall,
    }

    if (wallKind !== 'internal' || wall.kind !== 'external') {
      return [
        {
          start: wall.start,
          end: wall.start,
          endpointsOnly: true,
          snapPointRole: 'wall-endpoint',
          snapWall: wall,
        },
        {
          start: wall.end,
          end: wall.end,
          endpointsOnly: true,
          snapPointRole: 'wall-endpoint',
          snapWall: wall,
        },
        centerSegment,
      ]
    }

    return [{ ...centerSegment, includeEndpoints: false }]
  })
}

function getEndpointSnapPriority(candidate: SnapTarget) {
  return candidate.snapPointRole === 'wall-endpoint' ? 0 : 1
}

function getSnapTarget(point: Point, segments: SnapSegment[]): SnapTarget | null {
  let closestEndpointTarget: SnapTarget | null = null
  let closestEndpointDistance = CONNECTION_SNAP_METERS
  let closestEndpointPriority = Number.POSITIVE_INFINITY
  let closestJunctionTarget: SnapTarget | null = null
  let closestJunctionDistance = CONNECTION_SNAP_METERS

  for (const segment of segments) {
    if (segment.includeEndpoints !== false) {
      const endpointCandidates: SnapTarget[] = [
        {
          point: segment.start,
          kind: 'endpoint',
          label: segment.label,
          snapPointRole: segment.snapPointRole,
          snapWall: segment.snapWall,
        },
        {
          point: segment.end,
          kind: 'endpoint',
          label: segment.label,
          snapPointRole: segment.snapPointRole,
          snapWall: segment.snapWall,
        },
      ]

      for (const candidate of endpointCandidates) {
        const candidateDistance = distance(point, candidate.point)
        const candidatePriority = getEndpointSnapPriority(candidate)

        if (
          candidateDistance < CONNECTION_SNAP_METERS &&
          (candidatePriority < closestEndpointPriority ||
            (candidatePriority === closestEndpointPriority &&
              candidateDistance < closestEndpointDistance))
        ) {
          closestEndpointDistance = candidateDistance
          closestEndpointPriority = candidatePriority
          closestEndpointTarget = candidate
        }
      }
    }

    if (segment.endpointsOnly) {
      continue
    }

    const junctionCandidate: SnapTarget = {
      point: getClosestPointOnSegment(point, segment.start, segment.end),
      kind: 'junction',
      label: segment.label,
      snapPointRole: segment.snapPointRole,
      snapWall: segment.snapWall,
    }
    const junctionDistance = distance(point, junctionCandidate.point)

    if (junctionDistance < closestJunctionDistance) {
      closestJunctionDistance = junctionDistance
      closestJunctionTarget = junctionCandidate
    }
  }

  return closestEndpointTarget ?? closestJunctionTarget
}

function getDirectionalSnapTarget({
  point,
  rayEnd,
  rayStart,
  segments,
}: {
  point: Point
  rayEnd: Point
  rayStart: Point
  segments: SnapSegment[]
}): SnapTarget | null {
  const rayDx = rayEnd.x - rayStart.x
  const rayDy = rayEnd.y - rayStart.y
  const rayLengthSquared = rayDx * rayDx + rayDy * rayDy

  if (rayLengthSquared <= 0.000001) {
    return getSnapTarget(point, segments)
  }

  let closestEndpointTarget: SnapTarget | null = null
  let closestEndpointDistance = CONNECTION_SNAP_METERS
  let closestEndpointPriority = Number.POSITIVE_INFINITY
  let closestJunctionTarget: SnapTarget | null = null
  let closestJunctionDistance = CONNECTION_SNAP_METERS

  for (const segment of segments) {
    if (segment.includeEndpoints !== false) {
      const endpointCandidates: SnapTarget[] = [
        {
          point: segment.start,
          kind: 'endpoint',
          label: segment.label,
          snapPointRole: segment.snapPointRole,
          snapWall: segment.snapWall,
        },
        {
          point: segment.end,
          kind: 'endpoint',
          label: segment.label,
          snapPointRole: segment.snapPointRole,
          snapWall: segment.snapWall,
        },
      ]

      for (const candidate of endpointCandidates) {
        const candidateRayDistance = getDistanceFromPointToRay(
          candidate.point,
          rayStart,
          rayEnd,
        )
        const candidateDistance = distance(point, candidate.point)
        const candidatePriority = getEndpointSnapPriority(candidate)

        if (
          candidateRayDistance <= WALL_DIRECTION_SNAP_TOLERANCE_METERS &&
          candidateDistance < CONNECTION_SNAP_METERS &&
          (candidatePriority < closestEndpointPriority ||
            (candidatePriority === closestEndpointPriority &&
              candidateDistance < closestEndpointDistance))
        ) {
          closestEndpointDistance = candidateDistance
          closestEndpointPriority = candidatePriority
          closestEndpointTarget = candidate
        }
      }
    }

    if (segment.endpointsOnly) {
      continue
    }

    const segmentDx = segment.end.x - segment.start.x
    const segmentDy = segment.end.y - segment.start.y
    const denominator = rayDx * segmentDy - rayDy * segmentDx

    if (Math.abs(denominator) <= 0.000001) {
      continue
    }

    const startDx = segment.start.x - rayStart.x
    const startDy = segment.start.y - rayStart.y
    const rayT = (startDx * segmentDy - startDy * segmentDx) / denominator
    const segmentT = (startDx * rayDy - startDy * rayDx) / denominator

    if (rayT < 0 || segmentT < 0 || segmentT > 1) {
      continue
    }

    const candidatePoint = {
      x: rayStart.x + rayDx * rayT,
      y: rayStart.y + rayDy * rayT,
    }
    const candidateDistance = distance(point, candidatePoint)

    if (candidateDistance < closestJunctionDistance) {
      closestJunctionDistance = candidateDistance
      closestJunctionTarget = {
        point: candidatePoint,
        kind: 'junction',
        label: segment.label,
        snapPointRole: segment.snapPointRole,
        snapWall: segment.snapWall,
      }
    }
  }

  return closestEndpointTarget ?? closestJunctionTarget
}

function getClosestAlignmentGuide(
  point: Point,
  walls: Wall[],
  preferredAxis?: AlignmentAxis,
): AlignmentGuide | null {
  let closestGuide: AlignmentGuide | null = null
  let closestDistance = ALIGNMENT_GUIDE_TOLERANCE_METERS

  for (const endpoint of walls.flatMap((wall) => [wall.start, wall.end])) {
    const candidates: AlignmentGuide[] = [
      {
        axis: 'x',
        endpoint,
        projection: { x: endpoint.x, y: point.y },
        distance: Math.abs(endpoint.x - point.x),
        crossDistance: Math.abs(endpoint.y - point.y),
      },
      {
        axis: 'y',
        endpoint,
        projection: { x: point.x, y: endpoint.y },
        distance: Math.abs(endpoint.y - point.y),
        crossDistance: Math.abs(endpoint.x - point.x),
      },
    ]

    for (const candidate of candidates) {
      if (preferredAxis && candidate.axis !== preferredAxis) {
        continue
      }

      const closestScore = closestGuide
        ? closestGuide.distance * 2 + closestGuide.crossDistance
        : Number.POSITIVE_INFINITY
      const candidateScore = candidate.distance * 2 + candidate.crossDistance

      if (candidate.distance <= closestDistance && candidateScore < closestScore) {
        closestDistance = candidate.distance
        closestGuide = candidate
      }
    }
  }

  return closestGuide
}

function getClosestDirectionalAlignmentGuide({
  directionEnd,
  directionStart,
  point,
  walls,
}: {
  directionEnd: Point
  directionStart: Point
  point: Point
  walls: Wall[]
}): AlignmentGuide | null {
  const axisGuide = getDiagonalEndpointAlignment(directionStart, directionEnd, walls)
  if (axisGuide) return axisGuide
  const dx = directionEnd.x - directionStart.x
  const dy = directionEnd.y - directionStart.y
  const length = Math.hypot(dx, dy)

  if (length <= 0.000001) {
    return null
  }

  const unit = {
    x: dx / length,
    y: dy / length,
  }
  const axis: AlignmentAxis =
    Math.abs(unit.x) > 0.98
      ? 'x'
      : Math.abs(unit.y) > 0.98
        ? 'y'
        : unit.x * unit.y >= 0
          ? 'diagonal-down'
          : 'diagonal-up'
  let closestGuide: AlignmentGuide | null = null
  let closestDistance = ALIGNMENT_GUIDE_TOLERANCE_METERS

  for (const endpoint of walls.flatMap((wall) => [wall.start, wall.end])) {
    const endpointFromStart = {
      x: endpoint.x - directionStart.x,
      y: endpoint.y - directionStart.y,
    }
    const alongDistance =
      endpointFromStart.x * unit.x + endpointFromStart.y * unit.y
    const projection = {
      x: directionStart.x + unit.x * alongDistance,
      y: directionStart.y + unit.y * alongDistance,
    }
    const guideDistance = distance(point, projection)
    const crossDistance = distance(endpoint, projection)

    if (guideDistance <= closestDistance) {
      const closestScore = closestGuide
        ? closestGuide.distance * 2 + closestGuide.crossDistance
        : Number.POSITIVE_INFINITY
      const candidateScore = guideDistance * 2 + crossDistance

      if (candidateScore < closestScore) {
        closestDistance = guideDistance
        closestGuide = {
          axis,
          crossDistance,
          distance: guideDistance,
          endpoint,
          projection,
        }
      }
    }
  }

  return closestGuide
}

function getDiagonalEndpointAlignment(start: Point, end: Point, walls: Wall[]): AlignmentGuide | null {
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (Math.abs(dx) < 0.000001 || Math.abs(dy) < 0.000001) return null
  const length = Math.hypot(dx, dy)

  let closest: AlignmentGuide | null = null
  for (const endpoint of walls.flatMap(wall => [wall.start, wall.end])) {
    // Intersect the locked wall direction with the horizontal or vertical guide through the endpoint.
    for (const axis of ['x', 'y'] as const) {
      const t = (endpoint[axis] - start[axis]) / (axis === 'x' ? dx : dy)
      if (t * length < MIN_WALL_LENGTH_METERS) continue
      const projection = axis === 'x'
        ? { x: endpoint.x, y: start.y + t * dy }
        : { x: start.x + t * dx, y: endpoint.y }
      const adjustment = distance(end, projection)
      if (adjustment > ALIGNMENT_GUIDE_TOLERANCE_METERS) continue
      const crossDistance = distance(endpoint, projection)
      if (!closest || adjustment < closest.distance ||
        (adjustment === closest.distance && crossDistance < closest.crossDistance)) {
        closest = { axis, endpoint, projection, distance: adjustment, crossDistance }
      }
    }
  }
  return closest
}

function applyAlignmentGuide(point: Point, guide: AlignmentGuide | null): Point {
  return guide?.projection ?? point
}

function KitchenZoneLayer({ zones, view, room, zoom }: {
  zones: NonNullable<FloorplanCanvasProps['kitchenZones']>
  view: { left: number; top: number; right: number; bottom: number }
  room: Point[] | undefined
  zoom: number
}) {
  const start = useRef<{ point: Point; pointerId: number } | null>(null)
  const [draft, setDraft] = useState<Bounds | null>(null)
  const [suggestion, setSuggestion] = useState<Bounds | undefined>()
  const position = (event: KonvaEventObject<PointerEvent>) => {
    const point = event.target.getStage()?.getRelativePointerPosition()
    return point ? toPlanPoint(point) : null
  }
  const dragBox = (event: KonvaEventObject<PointerEvent>) => {
    if (start.current?.pointerId !== event.evt.pointerId) return null
    const end = position(event)
    const point = start.current.point
    return end && { minX: Math.min(point.x, end.x), minY: Math.min(point.y, end.y),
      maxX: Math.max(point.x, end.x), maxY: Math.max(point.y, end.y) }
  }
  function cancel() {
    start.current = null
    setDraft(null)
    setSuggestion(undefined)
  }
  const snapToWall = (point: Point | null) => room && point
    ? kitchenZoneAtWall(room, point, clamp(18 / (METERS_TO_PIXELS * zoom), .18, .38)) : undefined
  const isClick = (box: Bounds) => Math.max(box.maxX - box.minX, box.maxY - box.minY) * METERS_TO_PIXELS * zoom <= 5
  return <Layer name="kitchen-cabinet-zones" listening={zones.drawing}>
    {zones.drawing && <Rect name="kitchen-zone-drawing-surface" x={view.left} y={view.top}
      width={view.right - view.left} height={view.bottom - view.top} fill="transparent"
      onPointerDown={event => {
        if (event.evt.button !== 0) return
        event.cancelBubble = true
        const point = position(event)
        if (point) {
          start.current = { point, pointerId: event.evt.pointerId }
          setSuggestion(undefined)
        }
      }}
      onPointerMove={event => {
        const box = dragBox(event)
        if (box) { event.cancelBubble = true; setDraft(isClick(box) ? null : box) }
        else if (!start.current) setSuggestion(snapToWall(position(event)))
      }}
      onPointerUp={event => {
        const box = dragBox(event)
        if (!box) return
        event.cancelBubble = true
        cancel()
        const picked = isClick(box) ? snapToWall(position(event)) : box
        if (picked && picked.maxX - picked.minX >= .1 && picked.maxY - picked.minY >= .1) zones.onAddBox(picked)
      }}
      onPointerLeave={cancel} onPointerCancel={cancel} />}
    {(draft ? [...zones.boxes, draft] : zones.boxes).map((box, index) => <Rect key={index} name="kitchen-cabinet-zone" listening={false}
      x={box.minX * METERS_TO_PIXELS} y={box.minY * METERS_TO_PIXELS}
      width={(box.maxX - box.minX) * METERS_TO_PIXELS} height={(box.maxY - box.minY) * METERS_TO_PIXELS}
      fill="#05966918" stroke="#047857" strokeWidth={2} strokeScaleEnabled={false} dash={[6, 4]} />)}
    {suggestion && <Rect name="kitchen-zone-suggestion" listening={false}
      x={suggestion.minX * METERS_TO_PIXELS} y={suggestion.minY * METERS_TO_PIXELS}
      width={(suggestion.maxX - suggestion.minX) * METERS_TO_PIXELS} height={(suggestion.maxY - suggestion.minY) * METERS_TO_PIXELS}
      fill="#05966928" stroke="#059669" strokeWidth={1.5} strokeScaleEnabled={false} dash={[4, 4]} />}
  </Layer>
}

function KitchenAreaMarks({ area, view }: { area: KitchenAreaOverlay;
  view: { left: number; top: number; right: number; bottom: number } }) {
  const marks = useRef<Konva.Group>(null)
  const [hoveredRun, setHoveredRun] = useState<number | null>(null)
  const { active, marking, regions, onToggleRun } = area
  useLayoutEffect(() => {
    const stage = marks.current?.getStage()
    if (!active || !marking || !stage) return
    const content = stage.getContent()
    const host = stage.container().parentElement
    let press: { pointerId: number; index: number } | null = null

    // Resolve against the current plan transform. The visible stroke and Konva's
    // hit canvas can represent different frames during a pan or zoom.
    const runAt = (event: PointerEvent) => {
      if (stage.isDragging() || host?.classList.contains('panning')) return
      stage.setPointersPositions(event)
      const screen = stage.getPointerPosition()
      if (!screen || screen.x < 0 || screen.y < 0 || screen.x >= stage.width() || screen.y >= stage.height()) return
      const point = stage.getRelativePointerPosition()
      if (!point) return
      const { x, y } = toPlanPoint(point)
      const contains = ({ box }: (typeof regions)[number], pad: number) =>
        x >= box.minX - pad && x <= box.maxX + pad && y >= box.minY - pad && y <= box.maxY + pad
      return (regions.find(region => contains(region, 0)) ??
        regions.find(region => contains(region, 2 / (METERS_TO_PIXELS * stage.scaleX()))))?.index
    }
    const showHover = (index: number | undefined) => {
      setHoveredRun(index ?? null)
      content.classList.toggle('kitchen-area-hover', index !== undefined)
    }
    const pointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'touch') showHover(runAt(event))
    }
    const pointerLeave = () => showHover(undefined)
    const pointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary || press) return
      const index = runAt(event)
      if (index === undefined) return
      press = { pointerId: event.pointerId, index }
      event.preventDefault()
      event.stopImmediatePropagation()
      content.setPointerCapture(event.pointerId)
    }
    const stopDragStart = (event: Event) => {
      if (press) event.stopImmediatePropagation()
    }
    const pointerUp = (event: PointerEvent) => {
      if (press?.pointerId !== event.pointerId) return
      const { index } = press
      press = null
      event.stopImmediatePropagation()
      const target = content.contains(document.elementFromPoint(event.clientX, event.clientY)) ? runAt(event) : undefined
      if (target === index) onToggleRun(index)
      showHover(event.pointerType === 'touch' ? undefined : target)
    }
    const cancelPress = (event: PointerEvent) => {
      if (press?.pointerId !== event.pointerId) return
      press = null
      pointerLeave()
    }
    const listeners = new AbortController()
    const options = { capture: true, signal: listeners.signal }
    content.addEventListener('pointerdown', pointerDown, options)
    content.addEventListener('pointermove', pointerMove, options)
    content.addEventListener('pointerleave', pointerLeave, options)
    content.addEventListener('pointerup', pointerUp, options)
    content.addEventListener('pointercancel', cancelPress, options)
    content.addEventListener('lostpointercapture', cancelPress, options)
    content.addEventListener('mousedown', stopDragStart, options)
    content.addEventListener('touchstart', stopDragStart, options)
    return () => {
      listeners.abort()
      if (press && content.hasPointerCapture(press.pointerId)) content.releasePointerCapture(press.pointerId)
      content.classList.remove('kitchen-area-hover')
    }
  }, [active, marking, regions, onToggleRun])

  const stopPrimaryPress = (event: KonvaEventObject<MouseEvent | TouchEvent>) => {
    // Konva starts a stage drag from mouse and touch events, separately from pointer events.
    if (!('button' in event.evt) || event.evt.button === 0) event.cancelBubble = true
  }
  const pick = (event: KonvaEventObject<PointerEvent>, action: () => void) => {
    if (event.evt.button !== 0) return
    event.cancelBubble = true
    action()
  }
  const margin = Math.max(view.right - view.left, view.bottom - view.top)
  return <Group ref={marks} name="kitchen-area-picker" listening={active && !marking}
    onPointerDown={stopPrimaryPress} onMouseDown={stopPrimaryPress} onTouchStart={stopPrimaryPress}>
    {marking && <Rect name="kitchen-area-dim" listening={false} fill="#f8fafc66"
      x={view.left - margin} y={view.top - margin}
      width={view.right - view.left + 2 * margin} height={view.bottom - view.top + 2 * margin} />}
    {area.active && !area.marking && area.rooms.filter(room => room.id !== area.roomId).map(room =>
      <Line key={room.id} name="kitchen-area-room" points={room.outline.flatMap(point => {
        const canvas = toCanvasPoint(point)
        return [canvas.x, canvas.y]
      })} closed fill="transparent" onPointerClick={event => pick(event, () => area.onSelectRoom(room.id))} />)}
    {area.regions.map(({ index, box }) => {
      const selected = !area.active || area.selectedRuns.includes(index)
      const hovered = hoveredRun === index
      return <Rect key={`${index}-${box.minX}-${box.minY}`}
        name={selected ? 'kitchen-area-selected' : 'kitchen-area-run'}
        x={box.minX * METERS_TO_PIXELS} y={box.minY * METERS_TO_PIXELS}
        width={(box.maxX - box.minX) * METERS_TO_PIXELS} height={(box.maxY - box.minY) * METERS_TO_PIXELS}
        fill={selected ? '#05966966' : hovered ? '#3b82f61a' : 'transparent'}
        stroke={marking ? selected ? '#047857' : hovered ? '#2563eb' : '#475569' : undefined}
        strokeWidth={selected || hovered ? 2 : 1.5} strokeScaleEnabled={false}
        lineCap="round" dash={selected || hovered ? undefined : [1, 4]} />
    })}
  </Group>
}

function AssistantPlanOverlay({ proposal, floor, scale, originalWalls, stair, modelDefinitions }: {
  proposal: DesignProposal; floor: FloorLevel; scale: number; originalWalls: Wall[]; stair?: ModelDefinition; modelDefinitions?: ModelDefinition[]
}) {
  const units = useMeasurementUnits()
  const points = (outline: Point[]) => outline.flatMap(point => {
    const canvas = toCanvasPoint(point)
    return [canvas.x, canvas.y]
  })
  const extension = proposal.method === 'extension'
  const topology = useMemo(() => buildWallTopology(floor.walls, { detectRooms: extension, floorFootprints: floor.floorFootprints }), [floor.walls, floor.floorFootprints, extension])
  const models = new Map(floor.models.map(model => [model.id, model]))
  const draftDefinitions = new Map(modelDefinitions?.map(definition => [definition.id, definition]))
  if (proposal.method === 'kitchen-layout') return <Layer listening={false} name="assistant-kitchen-preview">
    {floor.models.flatMap(model => {
      const definition = draftDefinitions.get(model.modelId)
      if (!definition) return []
      const attachment = model.wallAttachment
      const wall = attachment && floor.walls.find(item => item.id === attachment.wallId)
      const rear = toCanvasPoint(wall && attachment ? getWallMountedObjectDisplayPoint(wall, attachment, 0) : model.position)
      const width = definition.width * METERS_TO_PIXELS
      const depth = definition.depth * METERS_TO_PIXELS
      return [<Rect key={model.id} name="assistant-kitchen-cabinet" x={rear.x} y={rear.y} offsetX={width / 2}
        width={width} height={depth} rotation={model.rotation * 180 / Math.PI}
        fill={attachment ? '#dbeafe88' : '#81b8ec99'}
        stroke="#225da7" strokeWidth={1.5} strokeScaleEnabled={false} dash={attachment ? [4, 3] : undefined} />]
    })}
  </Layer>
  const partitions = new Set(proposal.operations.flatMap(operation => operation.type === 'create-partition' ? [operation.id]
    : operation.type === 'move-partition' ? [operation.wallId] : []))
  const removedWalls = new Set(proposal.operations.flatMap(operation =>
    operation.type === 'move-partition' || operation.type === 'remove-partition' ? [operation.wallId] : []))
  const newDoors = new Set(proposal.operations.flatMap(operation => operation.type === 'create-doorway' ? [operation.id] : []))
  const replacedModels = new Set(proposal.operations.flatMap(operation => operation.type === 'replace-model-variant' && operation.floorId === floor.id
    ? [operation.instanceId] : []))
  const extensionSignatures = new Set(extension ? floor.rooms.filter(room => room.id.startsWith(`${proposal.id}-`)).map(room => room.signature) : [])
  if (extension || proposal.extensionBasis) {
    const originals = new Set(originalWalls.map(wall => wall.id))
    const openings = new Set(originalWalls.flatMap(wall => wall.openings?.map(opening => opening.id) ?? []))
    floor.walls.forEach(wall => {
      if (!originals.has(wall.id)) partitions.add(wall.id)
      wall.openings?.forEach(opening => { if (opening.bottom <= 0.05 && !openings.has(opening.id)) newDoors.add(opening.id) })
    })
  }
  const newWindows = new Set(proposal.operations.flatMap(operation => operation.type === 'create-window' ? [operation.id] : []))
  const openingIds = new Set(floor.walls.flatMap(wall => (wall.openings ?? []).map(opening => opening.id)))
  const stairDesign = stair?.stairDesign

  return <Layer listening={false} name="assistant-layout-preview">
    {topology.rooms.filter(room => extensionSignatures.has(room.signature)).map(room => <Line key={room.id}
      name="assistant-extension-area" points={points(room.polygon)} closed fill="#93c5fd66" />)}
    {stairDesign && proposal.operations.flatMap(operation => {
      if (operation.type !== 'add-stair') return []
      const point = toCanvasPoint(operation.position)
      return [<Group key={operation.id} name="assistant-staircase" x={point.x} y={point.y} rotation={operation.rotation * 180 / Math.PI}>
        <StairPlanSymbol design={stairDesign} scaleX={METERS_TO_PIXELS} scaleY={METERS_TO_PIXELS} selected />
      </Group>]
    })}
    {proposal.rooms.map(room => <Line key={room.id} points={points(room.polygon)} closed
      fill={room.function === 'landing' ? '#8fd0c666' : room.function === 'bathroom' ? '#a9c6eb66' : '#c2d9f566'} />)}
    {proposal.preserved.stairOpenings.map((opening, index) => <Line key={index} points={points(opening)} closed
      fill="#dce5ec" stroke="#475569" strokeWidth={1.5} strokeScaleEnabled={false} dash={[3, 3]} />)}
    {[...topology.wallPolygonsById].map(([wallId, polygon]) => <Line key={wallId}
      name={partitions.has(wallId) ? 'assistant-partition' : 'assistant-retained-wall'}
      points={points(polygon)} closed fill={partitions.has(wallId) ? '#2563eb' : '#64748b'} />)}
    {[...topology.renderedWallsById.values()].flatMap(({ wall }) => {
      const angle = getWallAngle(wall)
      return (wall.openings ?? []).map(opening => {
        const position = toCanvasPoint({ x: wall.start.x + Math.cos(angle) * opening.center, y: wall.start.y + Math.sin(angle) * opening.center })
        const owner = models.get(opening.id) ?? models.get(opening.id.split(':')[0])
        const definition = draftDefinitions.get(opening.modelId) ?? modelsById.get(opening.modelId)
        const width = opening.width * METERS_TO_PIXELS
        const depth = wall.thickness * METERS_TO_PIXELS
        const newDoor = newDoors.has(opening.id) || !!owner && replacedModels.has(owner.id)
        if (newDoor || owner && definition && isPlanDoor(definition) && opening.bottom <= 0.05) {
          return <Group key={`${wall.id}-${opening.id}`} name={newDoor ? 'assistant-doorway' : 'assistant-retained-doorway'}
            x={position.x} y={position.y} rotation={(owner?.rotation ?? angle) * 180 / Math.PI + (owner?.flipped ? 180 : 0)}
            scaleX={owner?.mirrored ? -1 : 1}>
            <DoorPlanSymbol width={width} wallThickness={depth} leafCount={definition ? getDoorLeafCount(definition) : 1}
              selected={newDoor} design={definition?.doorDesign} garage={!!definition?.doorDesign?.garage} bifold={!!definition?.windowDesign?.bifold} />
          </Group>
        }
        const newWindow = newWindows.has(opening.id)
        return <Group key={`${wall.id}-${opening.id}`} x={position.x} y={position.y} rotation={angle * 180 / Math.PI}>
          <Rect x={-width / 2} y={-depth / 2} width={width} height={depth} fill="#f8fafc" />
          {opening.unfitted ? <Line name="assistant-unfitted-opening" points={[-width / 2, 0, width / 2, 0]}
            stroke="#866534" strokeWidth={2} dash={[4, 3]} strokeScaleEnabled={false} /> :
            <Line name={newWindow ? 'assistant-window' : 'assistant-retained-opening'} points={[-width / 2, 0, width / 2, 0]}
            stroke={newWindow ? '#007d8a' : '#64748b'} strokeWidth={newWindow ? 3 : 1} strokeScaleEnabled={false} />
          }
        </Group>
      })
    })}
    {originalWalls.filter(wall => removedWalls.has(wall.id)).map(wall =>
      <Line key={wall.id} name="assistant-removed-partition" points={points([wall.start, wall.end])}
        stroke="#b91c1c" strokeWidth={2} strokeScaleEnabled={false} dash={[5, 4]} />)}
    {originalWalls.flatMap(wall => (wall.openings ?? []).filter(opening => !openingIds.has(opening.id)).map(opening => {
      const angle = getWallAngle(wall)
      const along = (offset: number) => ({ x: wall.start.x + Math.cos(angle) * offset, y: wall.start.y + Math.sin(angle) * offset })
      return <Line key={`${wall.id}-${opening.id}`} name="assistant-closed-opening"
        points={points([along(opening.center - opening.width / 2), along(opening.center + opening.width / 2)])}
        stroke="#b91c1c" strokeWidth={2.5} strokeScaleEnabled={false} dash={[4, 3]} />
    }))}
    {proposal.rooms.map(room => {
      const label = toCanvasPoint(room.labelPoint)
      return <Text key={room.id} x={label.x} y={label.y} width={110 / scale} offsetX={55 / scale} offsetY={13 / scale}
        align="center" fontSize={12 / scale} lineHeight={1.15} fontStyle="bold" fill="#123f73"
        text={`${room.name}\n${units.formatArea(room.area)}`} />
    })}
  </Layer>
}

export function FloorplanCanvas({
  onSelectFloor,
  projectMenu,
  editControls,
  assistantPanel,
  assistantPreview,
  kitchenZones,
  kitchenArea,
  onGroundImageChange,
  showImages = true,
  onShowImagesChange,
  activeFloor: editingFloor,
  children,
  floors,
  initialViewport,
  internalWallThickness,
  isAddingWall,
  isSplittingWall = false,
  isRoofMode,
  isRoofView = false,
  modelAssetVersion,
  placementModel,
  projectFileName,
  selectedModelId,
  selectedModelIds,
  selectedRoofId: requestedSelectedRoofId,
  selectedRoomSignature,
  selectedWallId,
  selectedWallIds,
  wallHeight,
  wallKind,
  onAddWall,
  onSplitWall,
  onJoinWalls,
  onAddRoof,
  onCancelModelPlacement,
  onDeleteModel,
  onEditModelVariety,
  onDeleteRoof,
  onDeleteWalls,
  onFillOpening,
  onExitAddWall,
  onStopAddingWalls,
  onStartMeasuring,
  onOpenProperties,
  onViewportChange,
  onSelectModel,
  onSelectRoof,
  onSelectRoom,
  onMoveRoomLabel,
  onRenameRoomLabel,
  onSelectWall,
  onRoofPlacementPreviewChange,
  onPlaceModel,
  onUpdateModel,
  modelTransformPreviewRef,
  onUpdateRoof,
  onUpdateWall,
  onUpdateWalls,
  viewportRestoreRevision,
}: FloorplanCanvasProps) {
  const units = useMeasurementUnits()
  const [roofFloorOverride, setRoofFloorOverride] = useState<string | null>(null)
  const roofFloor = floors.find(floor => floor.id === roofFloorOverride) ?? editingFloor
  const activeFloor = isRoofMode ? roofFloor : editingFloor
  const showingRoofs = isRoofMode || isRoofView
  const floorBelow = floors.filter(floor => floor.elevation < activeFloor.elevation)
    .toSorted((a, b) => b.elevation - a.elevation)[0]
  const selectedRoofId = isRoofMode && !activeFloor.roofs?.some(roof => roof.id === requestedSelectedRoofId)
    ? null
    : requestedSelectedRoofId
  useEffect(() => { setRoofFloorOverride(null) }, [editingFloor.id, viewportRestoreRevision])

  const [isMeasuring, setIsMeasuring] = useState(false)
  useEffect(() => { setIsMeasuring(false) }, [activeFloor.id, isRoofView, viewportRestoreRevision])
  useEffect(() => {
    if (isAddingWall || isSplittingWall || isRoofMode || placementModel) setIsMeasuring(false)
  }, [isAddingWall, isSplittingWall, isRoofMode, placementModel])
  const [groundImageEditing, setGroundImageEditing] = useState(false)
  useEffect(() => { setGroundImageEditing(false) }, [activeFloor.id, showingRoofs])
  useEffect(() => { if (!showImages) setGroundImageEditing(false) }, [showImages])
  const previewFloor = !showingRoofs && !groundImageEditing ? assistantPreview?.previewFloors.find(floor => floor.id === activeFloor.id) : null
  const planPreview = useMemo(() => previewFloor && assistantPreview ? { ...assistantPreview, floor: previewFloor } : null, [assistantPreview, previewFloor])
  const importedPlan = planPreview?.proposal.method === 'plan-import' || planPreview?.proposal.method === 'floor-alignment'
  const displayedGroundImage = importedPlan ? planPreview?.floor.groundImage : activeFloor.groundImage
  const previewFloorChoices = assistantPreview && onSelectFloor && !isRoofMode && !groundImageEditing && !isAddingWall && !isSplittingWall
    ? floors.filter(floor => floor.id === assistantPreview.stair?.upperFloorId ||
      assistantPreview.previewFloors.some(preview => preview.id === floor.id)) : []
  const proposedStairOpening = !isRoofMode && !groundImageEditing && assistantPreview?.stair?.upperFloorId === activeFloor.id
    ? assistantPreview.stair.openings : []
  const existingPlanOpacity = showingRoofs ? 0.28 : planPreview && planPreview.proposal.method !== 'kitchen-layout' ? 0.18 : 1
  const walls = activeFloor.walls
  const roofs = activeFloor.roofs ?? []
  const referenceFloors = useMemo(
    () => floors.filter((floor) => floor.id !== activeFloor.id),
    [activeFloor.id, floors],
  )
  const referenceWalls = useMemo(
    () => referenceFloors.flatMap((floor) => floor.walls),
    [referenceFloors],
  )
  const wallTopology = useMemo(
    () => buildWallTopology(walls, { floorFootprints: activeFloor.floorFootprints }),
    [walls, activeFloor.floorFootprints, WALL_TOPOLOGY_VERSION],
  )
  const needsRoofAnchors = isRoofMode || !!selectedRoofId
  const roofAttachmentContext = useMemo(
    () => needsRoofAnchors
      ? buildRoofAttachmentContext(floors, activeFloor.elevation)
      : { rooms: wallTopology.rooms, walls },
    [activeFloor.elevation, floors, needsRoofAnchors, wallTopology.rooms, walls, WALL_TOPOLOGY_VERSION],
  )
  const roofAttachmentWalls = roofAttachmentContext.walls
  const draftWallThickness = getDraftWallThickness(
    wallKind,
    internalWallThickness,
  )
  const floorBoundarySnapSegments = useMemo<SnapSegment[]>(
    () => activeFloor.floorFootprints?.flatMap(ring => ring.map((start, index) => ({
      start, end: ring[(index + 1) % ring.length], label: 'Floor edge',
    }))) ?? [],
    [activeFloor.floorFootprints],
  )
  const activeSnapSegments = useMemo(
    () => [...getSnapSegments(walls, wallKind), ...floorBoundarySnapSegments],
    [walls, wallKind, floorBoundarySnapSegments],
  )
  const roofPlacementSnapPoints = useMemo(() => {
    // Distant wall projections remain available through hover snapping, but
    // showing every intersection permanently obscures the actual wall joins.
    return getRoofPlacementSnapPoints(roofAttachmentWalls, { includeProjected: false })
  }, [roofAttachmentWalls])
  const containerRef = useRef<HTMLDivElement>(null)
  const floorplanMenuRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<CanvasSize>({ width: 600, height: 600 })
  const navigationBounds = useMemo(() => modelCameraBounds(
    planPreview ? [...floors, planPreview.floor] : floors, modelsById, showImages,
  ), [floors, planPreview, modelAssetVersion, showImages])
  const constrainPlan = useCallback((view: FloorplanViewportState) =>
    limitPlanViewport(view, size, METERS_TO_PIXELS, navigationBounds), [size, navigationBounds])
  const [savedViewport, setViewport] = useState<FloorplanViewportState>(() => ({
    ...(initialViewport ?? DEFAULT_FLOORPLAN_VIEWPORT),
  }))
  const viewport = useMemo(() => constrainPlan(savedViewport), [constrainPlan, savedViewport])
  useLayoutEffect(() => {
    if (viewport !== savedViewport) setViewport(viewport)
  }, [savedViewport, viewport])
  const skipNextViewportReportRef = useRef(true)
  const fittedDraftFloor = useRef<string | null>(null)
  const fitAssistantPoints = useCallback((outline: Point[]) => {
    if (!outline.length) return
    const host = containerRef.current
    const panel = host?.parentElement?.querySelector('.design-assistant')
    const clearWidth = host && panel ? panel.getBoundingClientRect().left - host.getBoundingClientRect().left : size.width
    const width = clearWidth >= 180 ? Math.min(clearWidth, size.width) : size.width
    const height = size.height
    const points = outline.map(toCanvasPoint)
    const left = Math.min(...points.map(point => point.x)), right = Math.max(...points.map(point => point.x))
    const top = Math.min(...points.map(point => point.y)), bottom = Math.max(...points.map(point => point.y))
    const padding = 32
    const scale = Math.min(1.25, Math.max(0.1, Math.min(
      (width - padding * 2) / Math.max(1, right - left), (height - padding * 2) / Math.max(1, bottom - top),
    )))
    setViewport({ x: (width - (left + right) * scale) / 2, y: (height - (top + bottom) * scale) / 2, scale })
  }, [size])
  const fitDraft = useCallback(() => {
    if (planPreview) fitAssistantPoints(planPreview.floor.walls.flatMap(wall => [wall.start, wall.end]))
  }, [fitAssistantPoints, planPreview])

  const drawingKitchenZones = kitchenZones?.drawing === true
  const kitchenZoneRoom = wallTopology.rooms.find(room => room.signature === (kitchenZones?.roomSignature ?? selectedRoomSignature)) ??
    (wallTopology.rooms.length === 1 ? wallTopology.rooms[0] : undefined)
  useEffect(() => {
    if (drawingKitchenZones) fitAssistantPoints(kitchenZoneRoom?.polygon ?? walls.flatMap(wall => [wall.start, wall.end]))
  }, [drawingKitchenZones, fitAssistantPoints, kitchenZoneRoom, walls])
  const choosingKitchenArea = kitchenArea?.active === true
  const markingKitchenAreas = choosingKitchenArea && kitchenArea.marking
  const areaRooms = kitchenArea?.rooms
  const areaRoomId = kitchenArea?.roomId
  useEffect(() => {
    if (choosingKitchenArea && areaRooms) fitAssistantPoints(areaRooms.find(room => room.id === areaRoomId)?.outline ??
      areaRooms.flatMap(room => room.outline))
  }, [areaRoomId, areaRooms, choosingKitchenArea, fitAssistantPoints])

  useEffect(() => {
    skipNextViewportReportRef.current = true
    if (wheelZoomRef.current) window.clearTimeout(wheelZoomRef.current.commitTimer)
    wheelZoomRef.current = null
    setViewport({ ...(initialViewport ?? DEFAULT_FLOORPLAN_VIEWPORT) })
    // The revision and floor id deliberately control restoration. The viewport
    // prop also changes when this component reports ordinary pan/zoom updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingFloor.id, viewportRestoreRevision])

  useEffect(() => {
    if (!planPreview) { fittedDraftFloor.current = null; return }
    const fitKey = planPreview.proposal.method === 'extension' ? `${planPreview.floor.id}:${planPreview.proposal.id}` : planPreview.floor.id
    if (fittedDraftFloor.current === fitKey) return
    fittedDraftFloor.current = fitKey
    fitDraft()
  }, [fitDraft, planPreview])

  useEffect(() => {
    if (skipNextViewportReportRef.current) {
      skipNextViewportReportRef.current = false
      return
    }

    onViewportChange(editingFloor.id, viewport)
  }, [editingFloor.id, onViewportChange, viewport])
  const [isRenderMenuOpen, setIsRenderMenuOpen] = useState(false)
  useToolbarMenu(isRenderMenuOpen, setIsRenderMenuOpen, floorplanMenuRef)
  const [renderOptions, setRenderOptions] = useState<FloorplanRenderOptions>({
    externalDimensions: true,
    floorAreaSummary: true,
    internalDimensions: true,
    roomAreas: true,
    roomHighlights: true,
    snapToReferenceFloors: false,
  })
  const snapWalls = useMemo(
    () =>
      renderOptions.snapToReferenceFloors
        ? [...walls, ...referenceWalls]
        : walls,
    [referenceWalls, renderOptions.snapToReferenceFloors, walls],
  )
  const stairSnapWalls = useMemo(() => {
    const floorsByElevation = [...floors].sort(
      (firstFloor, secondFloor) => firstFloor.elevation - secondFloor.elevation,
    )
    const activeFloorIndex = floorsByElevation.findIndex(
      (floor) => floor.id === activeFloor.id,
    )
    const upperFloor =
      activeFloorIndex >= 0 ? floorsByElevation[activeFloorIndex + 1] : undefined

    return upperFloor ? [...walls, ...upperFloor.walls] : walls
  }, [activeFloor.id, floors, walls])
  const referenceSnapSegments = useMemo(
    () =>
      renderOptions.snapToReferenceFloors
        ? getSnapSegments(referenceWalls, wallKind)
        : [],
    [
      referenceWalls,
      renderOptions.snapToReferenceFloors,
      wallKind,
    ],
  )
  const [draftWall, setDraftWall] = useState<{ start: Point; end: Point } | null>(
    null,
  )
  const [wallMeasurementEdit, setWallMeasurementEdit] =
    useState<WallMeasurementEditState | null>(null)
  const [hoverSnapTarget, setHoverSnapTarget] = useState<SnapTarget | null>(null)
  const [hoverAlignmentGuide, setHoverAlignmentGuide] =
    useState<AlignmentGuide | null>(null)
  const [hoverWallStartGuide, setHoverWallStartGuide] = useState<WallStartGuide | null>(null)
  const [hoverWallSplit, setHoverWallSplit] = useState<WallSplitTarget | null>(null)
  const [wallSplitEdit, setWallSplitEdit] = useState<{ guide: WallSplitTarget; value: string } | null>(null)
  const [draftWallStartGuide, setDraftWallStartGuide] = useState<WallStartGuide | null>(null)
  const [wallStartOffsetEdit, setWallStartOffsetEdit] =
    useState<{ guide: WallStartGuide; value: string } | null>(null)
  const [draftLengthText, setDraftLengthInput] = useState<string | null>(null)
  const draftLengthInput = draftLengthText === null ? null : units.inputInMetres(draftLengthText)
  const [draftAngleInput, setDraftAngleInput] = useState<string | null>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [wallSpacingIds, setWallSpacingIds] = useState<{ fixed: string; moving: string } | null>(null)
  useEffect(() => {
    setContextMenu(null)
    setWallSpacingIds(null)
  }, [activeFloor.id, viewportRestoreRevision])
  const [isMiddlePanning, setIsMiddlePanning] = useState(false)
  const [isDraggingModel, setIsDraggingModel] = useState(false)
  const [modelTransformPreview, setModelTransformPreview] = useState<{
    modelId: string; updates: Partial<PlacedModel>
    dimensions?: { width: number; length: number; scaleX: number; scaleY: number; scaleZ: number }
  } | null>(null)
  const [isDraggingRoof, setIsDraggingRoof] = useState(false)
  const [isDraggingWall, setIsDraggingWall] = useState(false)
  const [wallSnapChoices, setWallSnapChoices] = useState<WallSnapChoice[]>([])
  const [mountPick, setMountPick] = useState<{ wallId: string; endpoint: 'start' | 'end'; point?: Point; error?: string } | null>(null)
  const mountWall = !planPreview && !groundImageEditing && !placementModel && !isAddingWall && !isSplittingWall && !isMeasuring && !isRoofMode && selectedWallIds.length <= 1
    ? walls.find(w => w.id === selectedWallId && w.kind === 'internal') : undefined
  const pickingMount = mountPick && mountWall?.id === mountPick.wallId ? mountPick : null
  useEffect(() => { setMountPick(null) }, [selectedWallId, activeFloor.id, isAddingWall, isSplittingWall, isMeasuring, isRoofMode])
  useEffect(() => {
    if (!pickingMount) return
    const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape') setMountPick(null) }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [pickingMount])
  const [roofPlacementDirection, setRoofPlacementDirection] =
    useState<RoofPlacementDirection>('north')
  const [roofPlacementQuarterTurns, setRoofPlacementQuarterTurns] = useState(0)
  const [roofPlacementEndOverhang, setRoofPlacementEndOverhang] = useState(0.15)
  const [roofPlacementSideOverhang, setRoofPlacementSideOverhang] = useState(0.15)
  const [roofPlacementSideNegativeOverhang, setRoofPlacementSideNegativeOverhang] =
    useState(0.15)
  const [roofPlacementSidePositiveOverhang, setRoofPlacementSidePositiveOverhang] =
    useState(0.15)
  const [hoverRoofPlacementPoint, setHoverRoofPlacementPoint] =
    useState<Point | null>(null)
  const [modelPlacementPreview, setModelPlacementPreview] = useState<
    Omit<ModelPlacement, 'floorId'> | null
  >(null)
  const bayPlacementDesign = placementModel?.windowDesign
  const bayPlacementWallId = modelPlacementPreview?.wallAttachment?.wallId
  const bayPlacementPreview = useMemo(() => bayPlacementDesign && bayPlacementWallId && isFittedBayWindow(bayPlacementDesign)
    ? fitBayWindowToWalls(bayPlacementDesign, activeFloor.walls, bayPlacementWallId) : null,
  [activeFloor.walls, bayPlacementDesign, bayPlacementWallId])
  const ceilingMountArea = useMemo(() => placementModel?.placement === 'ceiling-mounted' ||
    activeFloor.models.some(model => modelsById.get(model.modelId)?.placement === 'ceiling-mounted')
    ? getCeilingMountArea(activeFloor, floors, wallTopology.rooms, modelsById) : undefined,
  [activeFloor, floors, modelAssetVersion, placementModel?.placement, wallTopology.rooms])
  const [roofPlacementPitchDegrees, setRoofPlacementPitchDegrees] = useState(35)
  const [leanToProjection, setLeanToProjection] = useState<number>()
  const [roofPlacementThickness, setRoofPlacementThickness] = useState(DEFAULT_ROOF_THICKNESS_METERS)
  const [roofPlacementClipsGeometry, setRoofPlacementClipsGeometry] = useState(true)
  const [roofPlacementHeightOffset, setRoofPlacementHeightOffset] = useState(0)
  const [roofPlacementFitSupportingWalls, setRoofPlacementFitSupportingWalls] = useState(false)
  const [roofPlacementInteriorSkin, setRoofPlacementInteriorSkin] = useState<Pick<RoofStructure, 'allowInteriorSkin' | 'interiorSkinDepth'>>({})
  const [roofPlacementRidgeSettings, setRoofPlacementRidgeSettings] = useState<Pick<RoofStructure, 'asymmetricSides' | 'mountSide' | 'ridgeOffset' | 'ridgeHeight' | 'ridgeHeightTargetRoofId'>>({})
  const [roofPlacementBayRidgeLength, setRoofPlacementBayRidgeLength] = useState(0.5)
  const [roofPlacementBayStyle, setRoofPlacementBayStyle] = useState<RoofStructure['bayRoofStyle']>('fan')
  const [roofPlacementRidgeStartChamfer, setRoofPlacementRidgeStartChamfer] =
    useState<RoofStructure['ridgeStartChamfer']>()
  const [roofPlacementRidgeEndChamfer, setRoofPlacementRidgeEndChamfer] =
    useState<RoofStructure['ridgeEndChamfer']>()
  const [roofPlacementSoffitColor, setRoofPlacementSoffitColor] = useState('#ffffff')
  const [roofPlacementOverhangPitchDegrees, setRoofPlacementOverhangPitchDegrees] = useState<number | undefined>()
  const selectedRoof = floors.flatMap((floor) => floor.roofs ?? []).find((roof) => roof.id === selectedRoofId)
  const selectedRoofCandidate = useMemo(() => selectedRoofId
    ? resolveBuildingRoofs(floors).find((candidate) => candidate.roof.id === selectedRoofId)
    : undefined, [floors, selectedRoofId])
  const selectedRoofGeometry = selectedRoofCandidate?.resolved
  const [roofPlacementPoints, setRoofPlacementPoints] = useState<Point[]>([])
  const [roofPlacementType, setRoofPlacementType] =
    useState<RoofStructure['type']>('up-and-over')
  const bayPlacementLayout = useMemo(() => createBayRoofLayout(roofPlacementPoints), [roofPlacementPoints])
  const bayPlacementRoof = useMemo<RoofStructure | null>(() => roofPlacementType === 'bay' && bayPlacementLayout ? {
    ...bayPlacementLayout, ...roofPlacementInteriorSkin, type: 'bay', id: '__roof-placement-preview__',
    clipsGeometry: roofPlacementClipsGeometry,
    heightOffset: roofPlacementHeightOffset, fitSupportingWalls: roofPlacementFitSupportingWalls,
    bayRidgeLength: roofPlacementBayRidgeLength,
    bayRoofStyle: roofPlacementBayStyle,
    pitchDegrees: roofPlacementPitchDegrees, thickness: roofPlacementThickness, overhangSide: roofPlacementSideOverhang,
    overhangEnd: 0, overhangPitchDegrees: roofPlacementOverhangPitchDegrees, soffitColor: roofPlacementSoffitColor,
  } : null, [bayPlacementLayout, roofPlacementInteriorSkin, roofPlacementType, roofPlacementClipsGeometry, roofPlacementHeightOffset, roofPlacementFitSupportingWalls, roofPlacementBayRidgeLength, roofPlacementBayStyle, roofPlacementPitchDegrees, roofPlacementThickness, roofPlacementSideOverhang, roofPlacementOverhangPitchDegrees, roofPlacementSoffitColor])
  const bayPlacementGeometry = useMemo(() => bayPlacementRoof
    ? getBayRoofWithWallSupport(bayPlacementRoof, walls) : null, [bayPlacementRoof, walls])
  const [transformMode, setTransformMode] =
    useState<TransformMode>('translate')
  const [wallDragPreview, setWallDragPreview] = useState<{
    walls: Record<string, Pick<Wall, 'end' | 'start'>>
  } | null>(null)
  const [isAxisLocked, setIsAxisLocked] = useState(true)
  const [modelBoundsById, setModelBoundsById] = useState<Record<string, ModelBounds>>(
    {},
  )
  const lengthInputRef = useRef<HTMLInputElement>(null)
  const wallStartOffsetInputRef = useRef<HTMLInputElement>(null)
  const wallSplitInputRef = useRef<HTMLInputElement>(null)
  const stageRef = useRef<KonvaStage | null>(null)
  const middlePanRef = useRef<PanState | null>(null)
  const stagePanRef = useRef<StagePanState | null>(null)
  const wheelZoomRef = useRef<WheelZoomState | null>(null)
  const wheelDrawFrameRef = useRef<number | null>(null)
  const wallDragRef = useRef<WallDragState | null>(null)
  const modelMoveAxisRef = useRef<'x' | 'y' | null>(null)
  const modelMoveDragRef = useRef<ModelMoveDragState | null>(null)
  const modelRotateDragRef = useRef<ModelRotateDragState | null>(null)
  const modelScaleDragRef = useRef<ModelScaleDragState | null>(null)
  const modelHandleDragRef = useRef<{
    modelId: string; handle: ResizeHandle; point: Point; position: Point
    rotation: number; widthScale: number; depthScale: number; bounds: HandleBounds
  } | null>(null)
  const roofResizeDragRef = useRef<RoofResizeDragState | null>(null)
  const modelTransformFrameRef = useRef<number | null>(null)
  const pendingModelTransformRef = useRef<typeof modelTransformPreview>(null)
  const previewModelTransform = (modelId: string, updates: Partial<PlacedModel>, dimensions?: {
    width: number; length: number; scaleX: number; scaleY: number; scaleZ: number
  }) => {
    pendingModelTransformRef.current = { modelId, updates, dimensions }
    if (modelTransformFrameRef.current !== null) return
    modelTransformFrameRef.current = window.requestAnimationFrame(() => {
      modelTransformFrameRef.current = null
      if (modelTransformPreviewRef) modelTransformPreviewRef.current = pendingModelTransformRef.current
      setModelTransformPreview(pendingModelTransformRef.current)
    })
  }
  const commitModelTransformPreview = () => {
    if (modelTransformFrameRef.current !== null) {
      window.cancelAnimationFrame(modelTransformFrameRef.current)
      modelTransformFrameRef.current = null
    }
    const preview = pendingModelTransformRef.current
    pendingModelTransformRef.current = null
    if (preview) {
      if (modelTransformPreviewRef) modelTransformPreviewRef.current = { ...preview, committed: true }
      onUpdateModel(preview.modelId, preview.updates)
    }
    setModelTransformPreview(null)
  }

  useEffect(() => () => {
    if (modelTransformFrameRef.current !== null) {
      window.cancelAnimationFrame(modelTransformFrameRef.current)
    }
    if (modelTransformPreviewRef) modelTransformPreviewRef.current = null
    if (wheelZoomRef.current) {
      window.clearTimeout(wheelZoomRef.current.commitTimer)
    }
    if (wheelDrawFrameRef.current !== null) {
      window.cancelAnimationFrame(wheelDrawFrameRef.current)
    }
  }, [modelTransformPreviewRef])
  const wallDragPreviewFrameRef = useRef<number | null>(null)
  const pendingWallDragPreviewRef = useRef<typeof wallDragPreview>(null)
  const scheduleWallDragPreview = useCallback(
    (preview: typeof wallDragPreview) => {
      pendingWallDragPreviewRef.current = preview

      if (wallDragPreviewFrameRef.current !== null) {
        return
      }

      wallDragPreviewFrameRef.current = window.requestAnimationFrame(() => {
        wallDragPreviewFrameRef.current = null
        setWallDragPreview(pendingWallDragPreviewRef.current)
      })
    },
    [],
  )
  useEffect(
    () => () => {
      if (wallDragPreviewFrameRef.current !== null) {
        window.cancelAnimationFrame(wallDragPreviewFrameRef.current)
        wallDragPreviewFrameRef.current = null
      }
    },
    [],
  )

  useEffect(() => {
    if (!isRoofMode) {
      setRoofPlacementPoints([])
      setHoverRoofPlacementPoint(null)
    }
  }, [isRoofMode])

  useEffect(() => {
    setRoofPlacementPoints([])
    setHoverRoofPlacementPoint(null)
  }, [activeFloor.id, editingFloor.id, viewportRestoreRevision])

  useEffect(() => {
    let isMounted = true
    const requiredDefinitions = [
      ...new Map(
        [...activeFloor.models, ...(floorBelow?.models.filter(model => modelsById.get(model.modelId)?.objectType === 'stairs') ?? [])]
          .map((model) => modelsById.get(model.modelId))
          .filter((definition) => definition?.sourceUrl && !isPlanDoor(definition))
          .map((definition) => [definition!.id, definition!] as const),
      ).values(),
    ]
    const cachedBounds = Object.fromEntries(
      requiredDefinitions.flatMap((definition) => {
        const bounds = getModelAssetBounds(getModelAssetUrl(definition.sourceUrl!, modelAssetVersion))
        return bounds ? [[definition.id, bounds] as const] : []
      }),
    ) as Record<string, ModelBounds>
    const missingDefinitions = requiredDefinitions.filter(
      (definition) => !getModelAssetBounds(getModelAssetUrl(definition.sourceUrl!, modelAssetVersion)),
    )

    setModelBoundsById(cachedBounds)

    Promise.allSettled(
      missingDefinitions.map(async (definition) => {
        const bounds = await loadModelBounds(
          getModelAssetUrl(definition.sourceUrl!, modelAssetVersion),
        )
        return [definition.id, bounds] as const
      }),
    ).then((results) => {
      if (!isMounted) {
        return
      }

      const loadedBounds = results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
      )

      if (loadedBounds.length > 0) {
        setModelBoundsById({
          ...cachedBounds,
          ...Object.fromEntries(loadedBounds),
        })
      }
    })

    return () => {
      isMounted = false
    }
  }, [activeFloor.models, floorBelow?.models, modelAssetVersion])

  useEffect(() => {
    if (!import.meta.env.DEV || !selectedWallId) {
      return
    }

    const selectedWall = walls.find((wall) => wall.id === selectedWallId)

    if (!selectedWall) {
      return
    }

    const dimensionGuides = getDimensionGuides(
      selectedWall,
      walls,
      wallTopology,
    )
    const internalEndpointOffsetDecisions: InternalEndpointOffsetDecision[] = []
    const internalBlockers: InternalBlockerDiagnostic[] = []

    if (selectedWall.kind === 'internal') {
      const renderedWall = wallTopology.renderedWallsById.get(selectedWall.id)

      for (const side of [-1, 1] as const) {
        internalBlockers.push({
          side,
          blockers: getFaceBlockers(selectedWall, side, walls, wallTopology),
        })
        getInternalDimensionEndpointOffset(
          selectedWall,
          'start',
          side,
          renderedWall?.startExtension ?? 0,
          walls,
          wallTopology,
          internalEndpointOffsetDecisions,
        )
        getInternalDimensionEndpointOffset(
          selectedWall,
          'end',
          side,
          renderedWall?.endExtension ?? 0,
          walls,
          wallTopology,
          internalEndpointOffsetDecisions,
        )
      }
    }
    const endpointSummaries = (['start', 'end'] as const).map((endpoint) => {
      const node = getWallEndpointNode(wallTopology, selectedWall.id, endpoint)

      return {
        endpoint,
        point: selectedWall[endpoint],
        connections:
          node?.connections.map((connection) => ({
            endpoint: connection.endpoint,
            id: connection.wall.id,
            kind: connection.wall.kind,
            start: connection.wall.start,
            end: connection.wall.end,
          })) ?? [],
      }
    })

    const diagnostic = {
      wall: selectedWall,
      endpointNodes: endpointSummaries,
      internalEndpointOffsetDecisions,
      internalBlockers,
      dimensionGuides: dimensionGuides.map((guide) => ({
        endX: guide.end.x.toFixed(3),
        endY: guide.end.y.toFixed(3),
        faceEndX: guide.faceEnd.x.toFixed(3),
        faceEndY: guide.faceEnd.y.toFixed(3),
        faceStartX: guide.faceStart.x.toFixed(3),
        faceStartY: guide.faceStart.y.toFixed(3),
        length: units.formatLength(guide.length),
        side: 'side' in guide ? guide.side : '',
        startX: guide.start.x.toFixed(3),
        startY: guide.start.y.toFixed(3),
        tickMode: guide.tickMode,
      })),
    }

    console.groupCollapsed(
      `[floorplan geometry] ${selectedWall.kind} wall ${selectedWall.id}`,
    )
    console.log(JSON.stringify(diagnostic, null, 2))
    console.table(diagnostic.dimensionGuides)
    console.groupEnd()
  }, [selectedWallId, wallTopology, walls])

  useLayoutEffect(() => {
    const menu = floorplanMenuRef.current
    const pane = menu?.parentElement
    if (!menu || !pane) return
    // Match the actual menu height, including controls wrapping on narrow panes.
    const updateRoofPanelPosition = () => {
      menu.dataset.compact = String(menu.clientWidth < 600)
      pane.style.setProperty('--floorplan-menu-bottom', `${menu.offsetTop + menu.offsetHeight + 8}px`)
      pane.style.setProperty('--floorplan-menu-left', `${Math.max(48, menu.offsetLeft)}px`)
    }
    updateRoofPanelPosition()
    const observer = new ResizeObserver(updateRoofPanelPosition)
    observer.observe(menu)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const element = containerRef.current
    if (!element) {
      return
    }

    const observer = new ResizeObserver(([entry]) => {
      if (!entry) {
        return
      }

      setSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      })
    })

    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const input = lengthInputRef.current
    if (draftLengthInput !== null && input && document.activeElement !== input) {
      input.focus()
      input.setSelectionRange(input.value.length, input.value.length)
    }
  }, [draftLengthInput])

  const isEditingWallStartOffset = wallStartOffsetEdit !== null
  useEffect(() => {
    if (!isEditingWallStartOffset) return
    const input = wallStartOffsetInputRef.current
    input?.focus()
    input?.setSelectionRange(input.value.length, input.value.length)
  }, [isEditingWallStartOffset])

  useEffect(() => {
    setHoverWallStartGuide(null)
    setDraftWallStartGuide(null)
    setWallStartOffsetEdit(null)
  }, [activeFloor.id, draftWallThickness, viewportRestoreRevision, walls])

  useEffect(() => {
    setHoverWallSplit(null)
    setWallSplitEdit(null)
  }, [isSplittingWall, activeFloor.id, viewportRestoreRevision, walls])

  const isEditingWallSplit = wallSplitEdit !== null
  useLayoutEffect(() => {
    if (!isEditingWallSplit) return
    const input = wallSplitInputRef.current
    input?.focus()
    input?.setSelectionRange(input.value.length, input.value.length)
  }, [isEditingWallSplit])

  useLayoutEffect(() => {
    if (!isSplittingWall || !hoverWallSplit || isEditingWallSplit) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
        !/^[0-9.,]$/.test(event.key) ||
        (event.target instanceof HTMLElement && (event.target.isContentEditable ||
          event.target.matches('input, textarea, select')))) return
      event.preventDefault()
      setWallSplitEdit({ guide: hoverWallSplit, value: event.key })
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isSplittingWall, hoverWallSplit, isEditingWallSplit])

  useEffect(() => {
    if (isSplittingWall) {
      setGroundImageEditing(false)
      setWallMeasurementEdit(null)
      setDraftLengthInput(null)
      setDraftAngleInput(null)
      setWallDragPreview(null)
    }
  }, [isSplittingWall])

  useEffect(() => {
    const typedLength = parseLengthInput(draftLengthInput ?? '')
    const typedAngle = parseAngleInput(draftAngleInput ?? '')
    if (!typedLength && typedAngle === null) {
      return
    }

    setDraftWall((currentDraftWall) =>
      currentDraftWall
        ? {
            ...currentDraftWall,
            end: applyMeasuredLengthAndAngle(
              currentDraftWall.start,
              currentDraftWall.end,
              draftLengthInput,
              draftAngleInput,
              wallKind,
              internalWallThickness,
              wallHeight,
              snapWalls,
            ),
          }
        : currentDraftWall,
    )
  }, [
    draftLengthInput,
    draftAngleInput,
    internalWallThickness,
    snapWalls,
    wallHeight,
    wallKind,
  ])

  useEffect(() => {
    if (!wallMeasurementEdit) {
      return
    }

    if (selectedWallId !== wallMeasurementEdit.wallId) {
      closeWallMeasurementEdit()
      return
    }

    const nextWall = getMeasuredSelectedWall(wallMeasurementEdit)

    setWallDragPreview(
      nextWall
        ? {
            walls: {
              [wallMeasurementEdit.wallId]: nextWall,
            },
          }
        : null,
    )
  }, [draftAngleInput, draftLengthInput, selectedWallId, wallMeasurementEdit, walls])

  useEffect(() => {
    if (!isAddingWall && !isSplittingWall) {
      return
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== 'Escape') {
        return
      }

      event.preventDefault()
      if (isEditingWallStartOffset) {
        setWallStartOffsetEdit(null)
        return
      }
      if (isEditingWallSplit) {
        setWallSplitEdit(null)
        return
      }
      resetDraftWall()
      onExitAddWall()
    }

    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [isAddingWall, isSplittingWall, isEditingWallSplit, isEditingWallStartOffset, onExitAddWall])

  useEffect(() => {
    if (!isAddingWall || (!draftWall && !hoverWallStartGuide)) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
        (event.key === 'Enter' && event.target instanceof HTMLButtonElement) ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement ||
        (event.target instanceof HTMLElement && event.target.isContentEditable)
      ) {
        return
      }

      const isLengthKey = /^\d$/.test(event.key) || event.key === '.'

      if (!draftWall) {
        if (hoverWallStartGuide && !isEditingWallStartOffset && (isLengthKey || event.key === ',')) {
          event.preventDefault()
          setWallStartOffsetEdit({ guide: hoverWallStartGuide, value: event.key })
        }
        return
      }

      if (!isLengthKey && event.key !== 'Backspace' && event.key !== 'Enter' && event.key !== 'Escape') {
        return
      }

      event.preventDefault()

      if (event.key === 'Escape') {
        resetDraftWall()
        onExitAddWall()
        return
      }

      if (event.key === 'Enter') {
        if (
          distance(draftWall.start, draftWall.end) >= MIN_WALL_LENGTH_METERS &&
          wallRespectsMinimumJoinAngles({
            movingWall: {
              id: '__draft-wall__',
              start: draftWall.start,
              end: draftWall.end,
            },
            tolerance: WALL_JOIN_EPSILON_METERS,
            walls: activeFloor.walls,
          })
        ) {
          onAddWall(draftWall)
        }

        resetDraftWall()
        return
      }

      setDraftLengthInput((currentValue) => {
        if (event.key === 'Backspace') {
          return currentValue ? currentValue.slice(0, -1) : ''
        }

        if (event.key === '.' && currentValue?.includes('.')) {
          return currentValue ?? ''
        }

        return `${currentValue ?? ''}${event.key}`
      })
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeFloor.walls, draftWall, hoverWallStartGuide, isAddingWall, isEditingWallStartOffset, onAddWall, onExitAddWall])

  useEffect(() => {
    if (isAddingWall || isSplittingWall || draftWall || isMeasuring) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement ||
        (event.target instanceof HTMLElement && event.target.isContentEditable)
      ) {
        return
      }

      const isLengthKey = /^\d$/.test(event.key) || event.key === '.'
      const selectedWall = selectedWallId
        ? walls.find((wall) => wall.id === selectedWallId)
        : null

      if (!wallMeasurementEdit && (!selectedWall || selectedWallIds.length > 1)) {
        return
      }

      if (
        !isLengthKey &&
        event.key !== 'Backspace' &&
        event.key !== 'Enter' &&
        event.key !== 'Escape'
      ) {
        return
      }

      if (!wallMeasurementEdit && !isLengthKey) {
        return
      }

      event.preventDefault()

      if (event.key === 'Escape') {
        closeWallMeasurementEdit()
        return
      }

      if (event.key === 'Enter') {
        commitWallMeasurementEdit()
        return
      }

      if (!wallMeasurementEdit && selectedWall) {
        const editEndpoints = getWallMeasurementEditEndpoints(selectedWall)

        if (!editEndpoints) {
          return
        }

        setWallMeasurementEdit({
          wallId: selectedWall.id,
          ...editEndpoints,
        })
      }

      setDraftLengthInput((currentValue) => {
        if (event.key === 'Backspace') {
          return currentValue ? currentValue.slice(0, -1) : ''
        }

        if (event.key === '.' && currentValue?.includes('.')) {
          return currentValue ?? ''
        }

        return `${currentValue ?? ''}${event.key}`
      })
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    draftWall,
    isAddingWall,
    isSplittingWall,
    isMeasuring,
    selectedWallId,
    selectedWallIds.length,
    wallMeasurementEdit,
    walls,
  ])

  const getPointerPoint = (
    event: KonvaEventObject<Event>,
  ) => {
    const point = event.target.getStage()?.getPointerPosition()
    return point
      ? toPlanPoint({
          x: (point.x - viewport.x) / viewport.scale,
          y: (point.y - viewport.y) / viewport.scale,
        })
      : null
  }

  function resetDraftWall() {
    setDraftWall(null)
    setWallSnapChoices([])
    setHoverSnapTarget(null)
    setHoverAlignmentGuide(null)
    setHoverWallStartGuide(null)
    setDraftWallStartGuide(null)
    setWallStartOffsetEdit(null)
    setDraftLengthInput(null)
    setDraftAngleInput(null)
    setIsAxisLocked(true)
  }

  function beginDraftWall(start: Point, guide: WallStartGuide | null) {
    setDraftWall({ start, end: start })
    setWallSnapChoices([])
    setDraftWallStartGuide(guide)
    setHoverAlignmentGuide(null)
    setHoverSnapTarget(null)
    setHoverWallStartGuide(null)
    setWallStartOffsetEdit(null)
    setIsAxisLocked(true)
  }

  function commitWallStartOffset(guide: WallStartGuide, offset: number) {
    const start = getWallStartAtOffset(guide, offset)
    const nextGuide = { ...guide, distance: offset }
    if (!draftWall) {
      beginDraftWall(start, nextGuide)
      return
    }
    setDraftWall({
      start,
      end: {
        x: draftWall.end.x + start.x - draftWall.start.x,
        y: draftWall.end.y + start.y - draftWall.start.y,
      },
    })
    setDraftWallStartGuide(nextGuide)
    setWallStartOffsetEdit(null)
  }

  useEffect(() => {
    if (!isAddingWall) {
      resetDraftWall()
    }
  }, [isAddingWall])

  const getDraftEndPoint = (
    start: Point,
    point: Point,
    event: PointerEvent,
    mount?: PartitionMount,
  ) => {
    const basePoint = event.ctrlKey && !event.shiftKey ? point : snapToWallDirection(start, point)

    if (event.ctrlKey || event.shiftKey) {
      return basePoint
    }

    if (mount) return mount.point

    const alignmentGuide = getClosestDirectionalAlignmentGuide({
      directionEnd: basePoint,
      directionStart: start,
      point: basePoint,
      walls: snapWalls,
    })
    const alignedPoint = applyAlignmentGuide(basePoint, alignmentGuide)
    const snap = getPreferredDirectionalSnapTarget({ point: alignedPoint, rayEnd: basePoint, rayStart: start })
    return snap ? snapToWallDirection(start, snap.point) : alignedPoint
  }

  const getPreferredSnapTarget = (point: Point) =>
    getSnapTarget(point, activeSnapSegments) ??
    getSnapTarget(point, referenceSnapSegments)

  const getPreferredDirectionalSnapTarget = ({
    point,
    rayEnd,
    rayStart,
  }: {
    point: Point
    rayEnd: Point
    rayStart: Point
  }) =>
    getDirectionalSnapTarget({
      point,
      rayEnd,
      rayStart,
      segments: activeSnapSegments,
    }) ??
    getDirectionalSnapTarget({
      point,
      rayEnd,
      rayStart,
      segments: referenceSnapSegments,
    })

  const getWallStartTarget = (point: Point, alignment: AlignmentGuide | null) =>
    getPreferredSnapTarget(point) ?? getPreferredSnapTarget(applyAlignmentGuide(point, alignment))

  const getStartGuide = (point: Point, target: SnapTarget | null) => {
    const host = target?.snapWall
    if (target?.kind !== 'junction' || !host || !wallTopology.wallPolygonsById.has(host.id)) return null
    const axis = normalize(host.end.x - host.start.x, host.end.y - host.start.y)
    const sideOfPointer = (point.y - target.point.y) * axis.x - (point.x - target.point.x) * axis.y
    const side = Math.abs(sideOfPointer) > WALL_JOIN_EPSILON_METERS / 4
      ? sideOfPointer > 0 ? 1 : -1
      : host.kind === 'external' && getExternalDimensionSide(host, walls) === 1 ? -1 : 1
    return getWallStartGuide(host, target.point, side, draftWallThickness, wallTopology.wallPolygonsById)
  }

  const getSplitGuide = (point: Point) => {
    const hit = getWallSplitTarget(walls, point, 8 / (METERS_TO_PIXELS * viewport.scale))
    if (!hit) return null
    const { wall, offset } = hit
    const side = hit.side ?? (wall.kind === 'external' && getExternalDimensionSide(wall, walls) === 1 ? -1 : 1)
    return getWallSplitGuide(wall, offset, side, splitDimensionGuides(wall).filter(guide => guide.side === side))
  }

  const wallEndpointSnapIsValid = ({
    activeWalls,
    endpoint,
    oppositeEndpoint,
    snapTarget,
    wall,
  }: {
    activeWalls: Wall[]
    endpoint: 'end' | 'start'
    oppositeEndpoint: Point
    snapTarget: SnapTarget | null
    wall: Wall
  }) =>
    snapTarget?.kind !== 'endpoint' || endpointSnapRespectsMinimumJoinAngle({
      endpoint,
      movingWall: {
        id: wall.id,
        start: endpoint === 'start' ? snapTarget.point : oppositeEndpoint,
        end: endpoint === 'end' ? snapTarget.point : oppositeEndpoint,
      },
      snapPoint: snapTarget.point,
      tolerance: CONNECTION_SNAP_METERS,
      walls: activeWalls,
    })

  const getWallEndpointDirectionalSnapTarget = (
    point: Point,
    rayEnd: Point,
    wall: Wall,
    endpoint: 'end' | 'start',
    oppositeEndpoint: Point,
  ) => {
    const activeWalls = activeFloor.walls.filter(
      (candidateWall) => candidateWall.id !== wall.id,
    )
    const snapTarget = getDirectionalSnapTarget({
      point,
      rayEnd,
      rayStart: oppositeEndpoint,
      segments: [...getSnapSegments(activeWalls, wall.kind), ...floorBoundarySnapSegments],
    }) ?? (renderOptions.snapToReferenceFloors ? getDirectionalSnapTarget({
      point,
      rayEnd,
      rayStart: oppositeEndpoint,
      segments: getSnapSegments(referenceWalls, wall.kind),
    }) : null)

    return wallEndpointSnapIsValid({
      activeWalls,
      endpoint,
      oppositeEndpoint,
      snapTarget,
      wall,
    })
      ? snapTarget
      : null
  }

  const getWallMeasurementEditEndpoints = (wall: Wall) => {
    const startAttached =
      getOtherNodeConnections(wallTopology, wall, 'start').length > 0
    const endAttached =
      getOtherNodeConnections(wallTopology, wall, 'end').length > 0

    if (startAttached && endAttached) {
      return null
    }

    return {
      anchorEndpoint: startAttached ? 'start' : endAttached ? 'end' : 'start',
      movingEndpoint: startAttached ? 'end' : endAttached ? 'start' : 'end',
    } satisfies Omit<WallMeasurementEditState, 'wallId'>
  }

  const wallUpdateRespectsMinimumJoinAngles = (
    wallId: string,
    nextWall: Pick<Wall, 'end' | 'start'>,
  ) => {
    const currentWall = activeFloor.walls.find((wall) => wall.id === wallId)

    if (!currentWall) {
      return true
    }

    return wallRespectsMinimumJoinAngles({
      movingWall: {
        id: wallId,
        start: nextWall.start,
        end: nextWall.end,
      },
      tolerance: WALL_JOIN_EPSILON_METERS,
      walls: activeFloor.walls.filter((wall) => wall.id !== wallId),
    })
  }

  const wallUpdatesRespectMinimumJoinAngles = (
    nextWallsById: Record<string, Pick<Wall, 'end' | 'start'>>,
  ) => {
    const nextWalls = activeFloor.walls.map((wall) =>
      nextWallsById[wall.id] ? { ...wall, ...nextWallsById[wall.id] } : wall,
    )

    return Object.entries(nextWallsById).every(([wallId, nextWall]) =>
      wallRespectsMinimumJoinAngles({
        movingWall: {
          id: wallId,
          start: nextWall.start,
          end: nextWall.end,
        },
        tolerance: WALL_JOIN_EPSILON_METERS,
        walls: nextWalls.filter((wall) => wall.id !== wallId),
      }),
    )
  }

  const draftWallCanBePlaced = (nextWall: Pick<Wall, 'end' | 'start'>) =>
    wallRespectsMinimumJoinAngles({
      movingWall: {
        id: '__draft-wall__',
        start: nextWall.start,
        end: nextWall.end,
      },
      tolerance: WALL_JOIN_EPSILON_METERS,
      walls: activeFloor.walls,
    })

  const commitDraftWall = (nextWall: Pick<Wall, 'end' | 'start'>) => {
    if (
      distance(nextWall.start, nextWall.end) >= MIN_WALL_LENGTH_METERS &&
      draftWallCanBePlaced(nextWall)
    ) {
      onAddWall(nextWall)
    }
  }

  const getMeasuredSelectedWall = (
    editState: WallMeasurementEditState,
    lengthInput = draftLengthInput,
    angleInput = draftAngleInput,
  ) => {
    const wall = walls.find((candidateWall) => candidateWall.id === editState.wallId)

    if (!wall) {
      return null
    }

    const anchor = wall[editState.anchorEndpoint]
    const currentMovingPoint = wall[editState.movingEndpoint]
    const nextMovingPoint = applyMeasuredLengthAndAngleForWall(
      anchor,
      currentMovingPoint,
      lengthInput,
      angleInput,
      wall,
      walls,
    )
    const nextWall =
      editState.movingEndpoint === 'start'
        ? { start: nextMovingPoint, end: anchor }
        : { start: anchor, end: nextMovingPoint }

    return wallUpdateRespectsMinimumJoinAngles(editState.wallId, nextWall)
      ? nextWall
      : null
  }

  const closeWallMeasurementEdit = () => {
    setWallMeasurementEdit(null)
    setDraftLengthInput(null)
    setDraftAngleInput(null)
    setWallDragPreview(null)
  }

  const commitWallMeasurementEdit = () => {
    if (!wallMeasurementEdit) {
      return
    }

    const nextWall = getMeasuredSelectedWall(wallMeasurementEdit)

    if (nextWall && distance(nextWall.start, nextWall.end) >= MIN_WALL_LENGTH_METERS) {
      onUpdateWall(wallMeasurementEdit.wallId, nextWall)
    }

    closeWallMeasurementEdit()
  }

  const closeContextMenu = useCallback(() => setContextMenu(null), [])

  const contextModel = contextMenu?.targetType === 'model'
    ? activeFloor.models.find(model => model.id === contextMenu.targetId) : undefined
  const contextWallIds = contextMenu?.targetType === 'wall'
    ? (selectedWallIds.includes(contextMenu.targetId) ? selectedWallIds : [contextMenu.targetId]) : []
  const canSpaceContextSelection = contextWallIds.length === 2
  const squareAtEnd = (end: 'start' | 'end', branchWallId?: string) => {
    const node = getWallEndpointNode(wallTopology, contextWallIds[0], end)
    const updates = node && squareTJunction(node.connections.map(({ wall, endpoint }) =>
      ({ wall: wallTopology.renderedWallsById.get(wall.id)!.wall, endpoint })), branchWallId)
    return updates && wallUpdatesRespectMinimumJoinAngles(Object.fromEntries(updates.map(u => [u.wallId, u.updates])))
      ? updates : null
  }
  const squareUpdates = contextWallIds.length !== 1 ? null : contextMenu?.wallEndpoint
    ? squareAtEnd(contextMenu.wallEndpoint)
    : squareAtEnd('start', contextWallIds[0]) ?? squareAtEnd('end', contextWallIds[0])
  const contextFixedWall = canSpaceContextSelection ? walls.find((wall) => wall.id === contextWallIds[0]) : undefined
  const contextMovingWall = canSpaceContextSelection ? walls.find((wall) => wall.id === contextWallIds[1]) : undefined
  const spacingMovingWall = wallSpacingIds && walls.find((wall) => wall.id === wallSpacingIds.moving)
  const spacingFixedWall = wallSpacingIds && walls.find((wall) => wall.id === wallSpacingIds.fixed)
  const wallSpacing = spacingFixedWall && spacingMovingWall && getParallelWallSpacing(spacingFixedWall, spacingMovingWall)

  const applyWallSpacing = (gap: number) => {
    if (!spacingMovingWall || !spacingFixedWall || !wallSpacing) return 'Select two parallel walls.'

    const offset = gap - wallSpacing.clearGap
    if (Math.abs(offset) <= WALL_SPACING_EPSILON_METERS) return

    const delta = { x: offset * wallSpacing.direction.x, y: offset * wallSpacing.direction.y }
    const wallIds = walls.filter((wall) => wall.id !== spacingFixedWall.id).map((wall) => wall.id)
    const movingWallPolygon = wallTopology.wallPolygonsById.get(spacingMovingWall.id)
    const nextWalls = getWallTranslationUpdates(
      wallIds, Object.fromEntries(walls.map((wall) => [wall.id, wall])), [spacingMovingWall], delta,
      (point, wall) => pointTouchesWall(point, wall) || Boolean(movingWallPolygon &&
        (pointIsInPolygon(point, movingWallPolygon) ||
          getDistanceToPolygonEdge(point, movingWallPolygon) <= WALL_JOIN_EPSILON_METERS)),
    )
    const updates = Object.entries(nextWalls).map(([wallId, updates]) => ({ wallId, updates }))
    if (!wallUpdatesRespectMinimumJoinAngles(nextWalls) || onUpdateWalls(updates, { separateHistory: true }) === false) {
      return 'That distance would create an invalid wall layout. Try another distance.'
    }
  }

  const toggleRoofPlacementPoint = (point: Point) => {
    setRoofPlacementPoints((currentPoints) =>
      currentPoints.some((currentPoint) => pointsMatch(currentPoint, point))
        ? currentPoints.filter((currentPoint) => !pointsMatch(currentPoint, point))
        : [...currentPoints, point],
    )
  }

  const createRoofFromPlacementPoints = () => {
    if (roofPlacementType === 'bay') {
      if (bayPlacementRoof) {
        onAddRoof({ ...bayPlacementRoof,
          bayRidgeLength: getBayRoofRidge(bayPlacementGeometry ?? bayPlacementRoof).length,
          floorId: activeFloor.id })
        setRoofPlacementPoints([])
      }
      return
    }
    const bounds = roofPlacementBounds
    const supportBounds = roofPlacementSupportBounds
    if (!bounds || !supportBounds) {
      return
    }

    onAddRoof({
      depth: bounds.depth,
      leanToProjection: roofPlacementType === 'lean-to' ? leanToProjection : undefined,
      ...(roofPlacementType === 'up-and-over' ? roofPlacementRidgeSettings : {}),
      clipsGeometry: roofPlacementClipsGeometry,
      ...roofPlacementInteriorSkin,
      heightOffset: roofPlacementHeightOffset, fitSupportingWalls: roofPlacementFitSupportingWalls,
      thickness: roofPlacementThickness,
      floorId: activeFloor.id,
      overhangEnd: roofPlacementEndOverhang,
      overhangSide: roofPlacementSideOverhang,
      overhangSideNegative:
        roofPlacementType === 'up-and-over'
          ? roofPlacementSideNegativeOverhang
          : roofPlacementSideOverhang,
      overhangSidePositive:
        roofPlacementType === 'up-and-over'
          ? roofPlacementSidePositiveOverhang
          : roofPlacementSideOverhang,
      pitchDegrees: roofPlacementPitchDegrees,
      overhangPitchDegrees: roofPlacementOverhangPitchDegrees,
      soffitColor: roofPlacementSoffitColor,
      position: bounds.position,
      ridgeEndChamfer: roofPlacementType === 'up-and-over'
        ? roofPlacementRidgeEndChamfer
        : undefined,
      ridgeStartChamfer: roofPlacementType === 'up-and-over'
        ? roofPlacementRidgeStartChamfer
        : undefined,
      rotation: roofPlacementRotation,
      supportDepth: supportBounds.depth,
      supportPosition: supportBounds.position,
      supportWidth: supportBounds.width,
      type: roofPlacementType,
      width: bounds.width,
    })
    setRoofPlacementPoints([])
  }

  const openContextMenu = useCallback((
    targetType: ContextMenuState['targetType'], targetId: string, event: KonvaEventObject<PointerEvent>, openingId?: string,
    wallEndpoint?: 'start' | 'end',
  ) => {
    event.evt.preventDefault()
    event.cancelBubble = true
    if (isAddingWall || isSplittingWall || placementModel || isMeasuring || groundImageEditing || (targetType === 'room' && !onOpenProperties)) return
    const containerBounds = containerRef.current?.getBoundingClientRect()
    if (!containerBounds) return

    switch (targetType) {
      case 'model':
        if (selectedModelId !== targetId && !selectedModelIds.includes(targetId)) onSelectModel(targetId)
        break
      case 'roof':
        if (selectedRoofId !== targetId) onSelectRoof(targetId)
        break
      case 'room':
        if (selectedRoomSignature !== targetId) onSelectRoom(targetId)
        break
      case 'wall':
        if (selectedWallId !== targetId && !selectedWallIds.includes(targetId)) onSelectWall(targetId)
        break
    }
    setContextMenu({
      wallEndpoint,
      openingId,
      targetId,
      targetType,
      x: event.evt.clientX - containerBounds.left,
      y: event.evt.clientY - containerBounds.top,
    })
  }, [groundImageEditing, isAddingWall, isSplittingWall, isMeasuring, onOpenProperties, onSelectModel, onSelectRoof, onSelectRoom,
    onSelectWall, placementModel, selectedModelId, selectedModelIds, selectedRoofId, selectedRoomSignature, selectedWallId, selectedWallIds])

  const setCompositorPanOffset = (offsetX: number, offsetY: number) => {
    const content = stageRef.current?.getContent()
    if (!content) return

    const transform = `translate3d(${offsetX}px, ${offsetY}px, 0)`
    content.querySelectorAll('canvas').forEach((canvas) => {
      canvas.style.transform = transform
      canvas.style.willChange = 'transform'
    })
  }

  const clearCompositorPanOffset = () => {
    const content = stageRef.current?.getContent()
    if (!content) return

    content.querySelectorAll('canvas').forEach((canvas) => {
      canvas.style.transform = ''
      canvas.style.willChange = ''
    })
  }

  const previewPan = (pan: StagePanState, x: number, y: number) => {
    const limited = constrainPlan({ x, y, scale: viewport.scale })
    pan.offsetX = limited.x - pan.stageX
    pan.offsetY = limited.y - pan.stageY
    setCompositorPanOffset(pan.offsetX, pan.offsetY)
  }

  const commitCompositorPan = (pan: StagePanState) => {
    const stage = stageRef.current
    if (!stage) return

    const x = pan.stageX + pan.offsetX
    const y = pan.stageY + pan.offsetY
    stage.position({ x, y })
    // Draw at the committed coordinates before removing the compositor
    // translation, avoiding a frame that flashes back to the old position.
    stage.draw()
    clearCompositorPanOffset()
    containerRef.current?.classList.remove('panning')
    setViewport((currentViewport) => ({ ...currentViewport, x, y }))
  }

  const stopMiddlePan = () => {
    const pan = middlePanRef.current
    if (pan) commitCompositorPan(pan)
    middlePanRef.current = null
    setIsMiddlePanning(false)
  }

  const getModelPlacementAtPoint = (point: Point | null): Omit<ModelPlacement, 'floorId'> | null => {
    if (!placementModel || !point) return null
    if (placementModel.placement === 'any-surface') {
      const height = getPlanSurfacePlacementHeight(point, placementModel, activeFloor.models, modelsById)
      return height === null ? null : { position: point, height, rotation: 0 }
    }
    if (placementModel.placement === 'ceiling-mounted') return ceilingMountFits(point, ceilingMountArea) ? { position: point, rotation: 0 } : null
    if (placementModel.placement === 'wall-mounted') {
      const mount = getWallMountedObjectPlacement(placementModel, activeFloor.walls, point)
      return resolveWallCabinetPlacement(placementModel, activeFloor, modelsById, mount, {}, { snap: 'horizontal' })
    }
    const mount = placementModel.roofMount === 'dormer'
      ? findDormerPlacement(activeFloor.roofs ?? [], point, placementModel.width, placementModel.depth)?.placement ?? null
      : getPlacementWallMount(point, activeFloor.walls)
    const attachment = mount && 'wallAttachment' in mount ? mount.wallAttachment : undefined
    return mount && doorPlacementFits(placementModel, activeFloor.walls, attachment) ? mount : null
  }

  const handlePointerDown = (event: KonvaEventObject<PointerEvent>) => {
    commitWheelZoom()
    closeContextMenu()

    if (event.evt.button === 1) {
      event.evt.preventDefault()
      const stage = stageRef.current
      middlePanRef.current = {
        offsetX: 0,
        offsetY: 0,
        stageX: stage?.x() ?? viewport.x,
        stageY: stage?.y() ?? viewport.y,
        startClientX: event.evt.clientX,
        startClientY: event.evt.clientY,
      }
      setCompositorPanOffset(0, 0)
      setHoverWallSplit(null)
      setIsMiddlePanning(true)
      return
    }

    if (event.evt.button === 2) {
      event.evt.preventDefault()
      return
    }

    if (isMeasuring) return

    if (groundImageEditing) return

    if (isSplittingWall) {
      if (wallSplitEdit) return
      const point = getPointerPoint(event)
      const target = point && getSplitGuide(point)
      if (target && !target.blocker) onSplitWall?.(target.wallId, target.offset)
      return
    }

    if (placementModel) {
      const placement = getModelPlacementAtPoint(getPointerPoint(event))
      if (placement) {
        onPlaceModel({
          ...placement,
          floorId: activeFloor.id,
        })
      }
      return
    }

    if (!isAddingWall) {
      if (event.target === event.target.getStage()) {
        if (isRoofMode) {
          if (hoverRoofPlacementPoint) {
            toggleRoofPlacementPoint(hoverRoofPlacementPoint)
            return
          }

          onSelectRoof(null)
          return
        }

        onSelectWall(null)
        onSelectModel(null)
      }

      return
    }

    if (wallStartOffsetEdit) {
      setWallStartOffsetEdit(null)
      return
    }

    if (draftWall) {
      const point = getPointerPoint(event)
      const wallToAdd = point
        ? (() => {
            const mount = event.evt.ctrlKey || event.evt.shiftKey ? undefined : getDraftMount(point, draftWall.start)
            const pointerEnd = getDraftEndPoint(draftWall.start, point, event.evt, mount)

            return {
              ...draftWall,
              end: (() => {
                const typedLength = parseLengthInput(draftLengthInput ?? '')
                const typedAngle = parseAngleInput(draftAngleInput ?? '')

                return typedLength || typedAngle !== null
                  ? applyMeasuredLengthAndAngle(
                      draftWall.start,
                      pointerEnd,
                      draftLengthInput,
                      draftAngleInput,
                      wallKind,
                      internalWallThickness,
                      wallHeight,
                      snapWalls,
                    )
                  : pointerEnd
              })(),
            }
          })()
        : draftWall

      commitDraftWall(wallToAdd)

      resetDraftWall()
      return
    }

    const point = getPointerPoint(event)
    if (point) {
      const alignmentGuide = event.evt.ctrlKey
        ? null
        : getClosestAlignmentGuide(point, snapWalls)
      const target = event.evt.ctrlKey ? null : getWallStartTarget(point, alignmentGuide)
      const start = target?.point ?? applyAlignmentGuide(point, alignmentGuide)
      beginDraftWall(start, getStartGuide(point, target))
    }
  }

  const handlePointerMove = (event: KonvaEventObject<PointerEvent>) => {
    if (wallDragRef.current && !isAddingWall) return
    if (middlePanRef.current) {
      event.evt.preventDefault()

      const pan = middlePanRef.current
      previewPan(pan, pan.stageX + event.evt.clientX - pan.startClientX, pan.stageY + event.evt.clientY - pan.startClientY)
      return
    }

    if (isMeasuring) return

    if (isSplittingWall) {
      if (wallSplitEdit) return
      const point = getPointerPoint(event)
      setHoverWallSplit(point && getSplitGuide(point))
      return
    }

    if (placementModel) {
      setModelPlacementPreview(getModelPlacementAtPoint(getPointerPoint(event)))
      setHoverSnapTarget(null)
      setHoverAlignmentGuide(null)
      setHoverRoofPlacementPoint(null)
      return
    }

    if (!isAddingWall) {
      if (isRoofMode) {
        const point = getPointerPoint(event)
        const anchor = roofPlacementPoints.at(-1)
        const delta = point && anchor ? getTransformDragDelta({ x: point.x - anchor.x, y: point.y - anchor.y }, event.evt) : null
        const wallPoint = point && !event.evt.ctrlKey ? findRoofPlacementWallAnchor(point, roofAttachmentWalls) : null
        const alignment = point ? alignRoofPlacementPoint(point, roofPlacementPoints,
          8 / (METERS_TO_PIXELS * viewport.scale)) : null
        const alignedPoint = alignment && (alignment.vertical !== undefined || alignment.horizontal !== undefined)
          ? { x: alignment.vertical ?? wallPoint?.x ?? alignment.point.x,
            y: alignment.horizontal ?? wallPoint?.y ?? alignment.point.y } : wallPoint
        setHoverRoofPlacementPoint(
          point ? event.evt.shiftKey && anchor && delta ? { x: anchor.x + delta.x, y: anchor.y + delta.y }
            : event.evt.ctrlKey ? point : alignedPoint : null,
        )
        setHoverSnapTarget(null)
        setHoverAlignmentGuide(null)
        setIsAxisLocked(true)
        return
      }

      setHoverSnapTarget(null)
      setHoverAlignmentGuide(null)
      setIsAxisLocked(true)
      return
    }

    const point = getPointerPoint(event)
    if (!point) {
      return
    }

    if (wallStartOffsetEdit) return

    const choices = event.evt.ctrlKey || event.evt.shiftKey ? [] : getDraftMountChoices(point, draftWall?.start)
    const mount = closestPartitionMount(choices, point)
    const mountTarget: SnapTarget | null = mount ? { point: mount.point, kind: 'endpoint', label: mount.label } : null
    setWallSnapChoices(choices)
    if (!draftWall) {
      const alignment = event.evt.ctrlKey ? null : getClosestAlignmentGuide(point, snapWalls)
      const target = event.evt.ctrlKey ? null : getWallStartTarget(point, alignment)
      setHoverSnapTarget(target?.kind === 'junction' && distance(point, target.point) < .01 ? null : target)
      setHoverAlignmentGuide(alignment)
      setHoverWallStartGuide(getStartGuide(point, target))
      return
    }

    const pointerEnd = getDraftEndPoint(draftWall.start, point, event.evt, mount)
    const basePoint = event.evt.ctrlKey && !event.evt.shiftKey
      ? point
      : snapToWallDirection(draftWall.start, point)
    const alignmentGuide =
      event.evt.ctrlKey || event.evt.shiftKey
        ? null
        : getClosestDirectionalAlignmentGuide({
            directionEnd: basePoint,
            directionStart: draftWall.start,
            point: basePoint,
            walls: snapWalls,
          })
    const snapPreviewPoint = applyAlignmentGuide(basePoint, alignmentGuide)
    const snapPreviewTarget = event.evt.ctrlKey || event.evt.shiftKey
      ? null
      : getPreferredDirectionalSnapTarget({
          point: snapPreviewPoint,
          rayEnd: basePoint,
          rayStart: draftWall.start,
        })
    setIsAxisLocked(!event.evt.ctrlKey || event.evt.shiftKey)
    setHoverSnapTarget(mountTarget ?? snapPreviewTarget)
    setHoverAlignmentGuide(mount ? null : alignmentGuide)
    setDraftWall({
      ...draftWall,
      end: (() => {
        const typedLength = parseLengthInput(draftLengthInput ?? '')
        const typedAngle = parseAngleInput(draftAngleInput ?? '')

        return typedLength || typedAngle !== null
          ? applyMeasuredLengthAndAngle(
              draftWall.start,
              pointerEnd,
              draftLengthInput,
              draftAngleInput,
              wallKind,
              internalWallThickness,
              activeFloor.roomHeight,
              snapWalls,
            )
          : pointerEnd
      })(),
    })
  }

  const commitWheelZoom = () => {
    const pending = wheelZoomRef.current
    if (!pending) return

    window.clearTimeout(pending.commitTimer)
    if (wheelDrawFrameRef.current !== null) {
      window.cancelAnimationFrame(wheelDrawFrameRef.current)
      wheelDrawFrameRef.current = null
    }
    wheelZoomRef.current = null
    // The stage already has the live zoom transform. React can skip the
    // identical Konva attributes, so redraw the scene and hit canvases here.
    stageRef.current?.draw()
    setViewport({ ...pending.viewport })
  }

  const drawWheelZoomFrame = () => {
    if (wheelDrawFrameRef.current !== null) return

    wheelDrawFrameRef.current = window.requestAnimationFrame(() => {
      wheelDrawFrameRef.current = null
      const stage = stageRef.current
      if (!stage) return
      // The kitchen tools stay interactive during wheel zoom.
      if (choosingKitchenArea || drawingKitchenZones) stage.draw()
      else stage.getLayers().forEach((layer) => layer.drawScene())
    })
  }

  const zoomAroundPoint = (point: Point, nextScale: number) => {
    commitWheelZoom()
    setViewport((previous) => {
      const currentViewport = constrainPlan(previous)
      const minimum = planPreview ? 0.1 : Math.min(MIN_ZOOM, currentViewport.scale)
      const scale = Math.min(MAX_ZOOM, Math.max(minimum, nextScale))
      const logicalPoint = {
        x: (point.x - currentViewport.x) / currentViewport.scale,
        y: (point.y - currentViewport.y) / currentViewport.scale,
      }

      return constrainPlan({
        scale,
        x: point.x - logicalPoint.x * scale,
        y: point.y - logicalPoint.y * scale,
      })
    })
  }

  const zoomAtCenter = (factor: number) => {
    zoomAroundPoint(
      { x: size.width / 2, y: size.height / 2 },
      viewport.scale * factor,
    )
  }

  const handleWheel = (event: KonvaEventObject<WheelEvent>) => {
    event.evt.preventDefault()
    if (middlePanRef.current || stagePanRef.current) return

    const stage = stageRef.current
    const point = event.target.getStage()?.getPointerPosition()
    if (!stage || !point) return

    const currentViewport = wheelZoomRef.current?.viewport ?? {
      x: stage.x(),
      y: stage.y(),
      scale: stage.scaleX(),
    }
    const scale = Math.min(
      MAX_ZOOM,
      Math.max(
        planPreview ? 0.1 : Math.min(MIN_ZOOM, currentViewport.scale),
        event.evt.deltaY > 0
          ? currentViewport.scale / ZOOM_STEP
          : currentViewport.scale * ZOOM_STEP,
      ),
    )
    const logicalPoint = {
      x: (point.x - currentViewport.x) / currentViewport.scale,
      y: (point.y - currentViewport.y) / currentViewport.scale,
    }
    const nextViewport = constrainPlan({
      scale,
      x: point.x - logicalPoint.x * scale,
      y: point.y - logicalPoint.y * scale,
    })
    if (
      nextViewport.scale === currentViewport.scale &&
      nextViewport.x === currentViewport.x &&
      nextViewport.y === currentViewport.y
    ) return

    const previousPending = wheelZoomRef.current
    if (previousPending) window.clearTimeout(previousPending.commitTimer)

    // Updating the Konva stage directly avoids rebuilding the large React
    // floorplan tree for every wheel event. Konva attribute writes normally
    // request a full scene and hit redraw, so coalesce visible redraws here.
    // Screen-space outlines use strokeScaleEnabled={false}; dividing their
    // widths by React's viewport.scale would leave them stale until commit.
    const autoDrawEnabled = Konva.autoDrawEnabled
    try {
      Konva.autoDrawEnabled = false
      stage.position({ x: nextViewport.x, y: nextViewport.y })
      stage.scale({ x: scale, y: scale })
    } finally {
      Konva.autoDrawEnabled = autoDrawEnabled
    }
    drawWheelZoomFrame()

    wheelZoomRef.current = {
      viewport: nextViewport,
      commitTimer: window.setTimeout(commitWheelZoom, 250),
    }
  }

  const syncViewportFromStage = useCallback(() => {
    const stage = stageRef.current

    if (!stage) {
      return
    }

    setViewport((currentViewport) => ({
      ...currentViewport,
      x: stage.x(),
      y: stage.y(),
    }))
  }, [])

  const visibleBounds = {
    left: -viewport.x / viewport.scale,
    top: -viewport.y / viewport.scale,
    right: (size.width - viewport.x) / viewport.scale,
    bottom: (size.height - viewport.y) / viewport.scale,
  }
  const firstGridX =
    Math.floor(visibleBounds.left / METERS_TO_PIXELS) * METERS_TO_PIXELS
  const lastGridX =
    Math.ceil(visibleBounds.right / METERS_TO_PIXELS) * METERS_TO_PIXELS
  const firstGridY =
    Math.floor(visibleBounds.top / METERS_TO_PIXELS) * METERS_TO_PIXELS
  const lastGridY =
    Math.ceil(visibleBounds.bottom / METERS_TO_PIXELS) * METERS_TO_PIXELS
  const verticalGridLines = Array.from(
    { length: Math.max(0, Math.round((lastGridX - firstGridX) / METERS_TO_PIXELS) + 1) },
    (_, index) => firstGridX + index * METERS_TO_PIXELS,
  )
  const horizontalGridLines = Array.from(
    { length: Math.max(0, Math.round((lastGridY - firstGridY) / METERS_TO_PIXELS) + 1) },
    (_, index) => firstGridY + index * METERS_TO_PIXELS,
  )
  const previewWalls = useMemo(
    () =>
      wallDragPreview
        ? walls.map((wall) =>
            wallDragPreview.walls[wall.id]
              ? { ...wall, ...wallDragPreview.walls[wall.id] }
              : wall,
          )
        : walls,
    [wallDragPreview, walls],
  )
  const previewWallTopology = useMemo(
    // Drag previews need current joins and dimension anchors, but room polygon
    // union can wait until the edit is committed. It is the costly part of a
    // complete topology rebuild and used to run on every pointer frame.
    () => wallDragPreview
      ? buildWallTopology(previewWalls, { detectRooms: false })
      : wallTopology,
    [previewWalls, wallDragPreview, wallTopology, WALL_TOPOLOGY_VERSION],
  )
  const renderedWalls = useMemo(
    () => previewWalls.flatMap((wall) => {
      const renderedWall = previewWallTopology.renderedWallsById.get(wall.id)
      return renderedWall ? [renderedWall] : []
    }),
    [previewWalls, previewWallTopology],
  )
  const committedWallPlan = useMemo(() => buildPlanWallBodies(wallTopology), [wallTopology])
  const wallPlan = useMemo(() => previewWallTopology === wallTopology
    ? committedWallPlan : buildPlanWallBodies(previewWallTopology), [committedWallPlan, previewWallTopology, wallTopology])
  const wallPlanPerimeters = wallPlan.perimeters
  const exteriorEnds = useMemo(() => [...wallTopology.renderedWallsById.values()]
    .filter(({ wall }) => wall.kind === 'external'), [wallTopology])
  const mountReach = clamp(12 / (METERS_TO_PIXELS * viewport.scale), 0.06, 0.2)
  const getDraftMountChoices = (point: Point, start?: Point) => start && wallKind === 'internal'
    ? partitionMounts(start, internalWallThickness, exteriorEnds, point, mountReach) : []
  const getDraftMount = (point: Point, start: Point) => closestPartitionMount(getDraftMountChoices(point, start), point)
  const mounts = useMemo(() => {
    if (!pickingMount || !mountWall) return []
    const { point, endpoint } = pickingMount
    const fixedEnd = endpoint === 'start' ? mountWall.end : mountWall.start
    return partitionMounts(fixedEnd, mountWall.thickness, exteriorEnds, point ?? mountWall[endpoint], mountReach)
  }, [mountWall, pickingMount, exteriorEnds, mountReach])
  const snapMarkerScale = mounts.length || wallSnapChoices.length ? viewport.scale : 1
  const pickMountHost = (event: KonvaEventObject<Event>, wall: Wall) => {
    if (!pickingMount || wall.kind !== 'external') return false
    const point = getPointerPoint(event)
    if (point) setMountPick({ ...pickingMount, point, error: undefined })
    event.cancelBubble = true
    return true
  }
  const attachAtMount = (mount: PartitionMount) => {
    if (!pickingMount || !mountWall) return
    setHoverSnapTarget(null)
    const updates = mountPartition(mountWall, pickingMount.endpoint, mount, walls)
    if (!wallUpdatesRespectMinimumJoinAngles(Object.fromEntries(updates.map(u => [u.wallId, u.updates]))) ||
      onUpdateWalls(updates, { separateHistory: true }) === false) {
      setMountPick({ ...pickingMount, error: 'This mount would create an invalid wall join. Choose another point.' })
      return
    }
    setMountPick(null)
  }
  const wallPlanPolygonsById = useMemo(
    () => new Map(wallPlan.wallBodies.map(({ wallId, points }) => [wallId, points])),
    [wallPlan],
  )
  const splitDimensionGuides = useMemo(() => {
    const guides = new Map<string, DimensionGuide[]>()
    return (wall: Wall) => {
      const cached = guides.get(wall.id)
      if (cached) return cached
      const ranges = getDimensionGuides(wall, walls, wallTopology, {
        externalDimensions: true, internalDimensions: true, includeDiagonalInterior: true, wallBodies: wallPlanPolygonsById,
      })
      guides.set(wall.id, ranges)
      return ranges
    }
  }, [walls, wallTopology, wallPlanPolygonsById])
  const dimensionWalls = useMemo(
    () => wallDragPreview
      ? previewWalls.filter((wall) => Boolean(wallDragPreview.walls[wall.id]))
      : previewWalls,
    [previewWalls, wallDragPreview],
  )
  const selectedWallMeasurementPreview =
    wallMeasurementEdit && wallDragPreview?.walls[wallMeasurementEdit.wallId]
      ? wallDragPreview.walls[wallMeasurementEdit.wallId]
      : wallMeasurementEdit
        ? walls.find((wall) => wall.id === wallMeasurementEdit.wallId) ?? null
        : null
  const measurementWall = markingKitchenAreas ? null : draftWall ?? selectedWallMeasurementPreview
  const startOffset = wallStartOffsetEdit
    ? parseWallStartOffset(units.inputInMetres(wallStartOffsetEdit.value), wallStartOffsetEdit.guide)
    : null
  const startGuide = isAddingWall
    ? wallStartOffsetEdit?.guide ?? (draftWall ? null : hoverWallStartGuide)
    : null
  const splitWall = wallSplitEdit && walls.find(wall => wall.id === wallSplitEdit.guide.wallId)
  const typedSplit = splitWall && wallSplitEdit
    ? getWallSplitAtDistance(splitWall, wallSplitEdit.guide, units.inputInMetres(wallSplitEdit.value))
    : null
  const splitGuide = isSplittingWall ? typedSplit ?? wallSplitEdit?.guide ?? hoverWallSplit : null
  const splitBlocker = (wallSplitEdit ? typedSplit : splitGuide)?.blocker
  const rulerGuide = startGuide ?? splitGuide
  const rulerDistance = startOffset ?? rulerGuide?.distance ?? 0
  const rulerColour = splitGuide?.blocker || (wallSplitEdit && !typedSplit) ? '#b91c1c' : '#2563eb'
  const startGuideDisplay = rulerGuide ? (() => {
    const pushOff = rulerGuide.hostHalfThickness + .13
    const reference = toCanvasPoint({
      x: rulerGuide.reference.x + rulerGuide.normal.x * pushOff,
      y: rulerGuide.reference.y + rulerGuide.normal.y * pushOff,
    })
    const end = {
      x: reference.x + rulerGuide.direction.x * rulerDistance * METERS_TO_PIXELS,
      y: reference.y + rulerGuide.direction.y * rulerDistance * METERS_TO_PIXELS,
    }
    return {
      reference,
      end,
      label: { x: (reference.x + end.x) / 2, y: (reference.y + end.y) / 2 },
    }
  })() : null
  const measurementAnchor =
    measurementWall && wallMeasurementEdit && !draftWall
      ? measurementWall[wallMeasurementEdit.anchorEndpoint]
      : measurementWall?.start
  const measurementMovingPoint =
    measurementWall && wallMeasurementEdit && !draftWall
      ? measurementWall[wallMeasurementEdit.movingEndpoint]
      : measurementWall?.end
  const draftWallLength = measurementWall
    ? distance(measurementWall.start, measurementWall.end)
    : null
  const angleWidget =
    measurementAnchor && measurementMovingPoint && !isAxisLocked
      ? getAngleWidget(measurementAnchor, measurementMovingPoint)
      : null
  const draftWallMidpoint = measurementWall
    ? toCanvasPoint({
        x: (measurementWall.start.x + measurementWall.end.x) / 2,
        y: (measurementWall.start.y + measurementWall.end.y) / 2,
      })
    : null
  const draftLengthPanelPosition = draftWallMidpoint
    ? {
        left: draftWallMidpoint.x * viewport.scale + viewport.x,
        top: draftWallMidpoint.y * viewport.scale + viewport.y,
      }
    : null
  const draftAngleDisplay = draftWall
    ? draftAngleInput ?? Math.round(getAngleDegrees(draftWall.start, draftWall.end)).toString()
    : measurementAnchor && measurementMovingPoint
      ? draftAngleInput ??
        Math.round(getAngleDegrees(measurementAnchor, measurementMovingPoint)).toString()
    : ''

  const updateDraftLength = (value: string) => {
    setDraftLengthInput(value)
  }

  const updateDraftAngle = (value: string) => {
    setDraftAngleInput(value)
  }

  const updateRenderOption = (option: keyof FloorplanRenderOptions) => {
    setRenderOptions((currentOptions) => ({
      ...currentOptions,
      [option]: !currentOptions[option],
    }))
  }

  const roomMetadataBySignature = useMemo(
    () =>
      new Map(
        (activeFloor.rooms ?? []).map((room) => [room.signature, room]),
      ),
    [activeFloor.rooms],
  )

  const floorAreaSummaries = useMemo(
    () =>
      floors.map((floor) => {
        const rooms =
          floor.id === activeFloor.id
            ? wallTopology.rooms
            : buildWallTopology(floor.walls, { floorFootprints: floor.floorFootprints }).rooms
        const area = rooms.reduce((total, room) => total + room.area, 0)

        return {
          area,
          id: floor.id,
          name: floor.name,
        }
      }),
    [activeFloor.id, floors, wallTopology.rooms],
  )

  const roomBoundaries = useMemo(() => {
    const { perimeters } = committedWallPlan
    const footprints = activeFloor.floorFootprints
    const boundaries = footprints?.length
      ? footprints.flatMap(footprint => subtractPlanCutouts(footprint, perimeters).map(region => region.outline))
      : perimeters.flatMap(perimeter => perimeter.holes)
    return matchRoomBoundaryPolygons(wallTopology.rooms, boundaries)
  }, [activeFloor.floorFootprints, committedWallPlan, wallTopology.rooms])

  const roomHighlights = useMemo(
    () =>
      renderOptions.roomHighlights
        ? wallTopology.rooms.map((room, index) => {
          const boundary = roomBoundaries.get(room.signature) ?? room.polygon
          const polygonPoints = boundary.flatMap((point) => {
            const canvasPoint = toCanvasPoint(point)
            return [canvasPoint.x, canvasPoint.y]
          })
          const isSelectedRoom = room.signature === selectedRoomSignature
          const highlightColors = getRoomHighlightColors(index)

          return <Line
            key={room.signature}
            points={polygonPoints}
            closed
            fill={highlightColors.fill}
            stroke={isSelectedRoom ? highlightColors.selectedStroke : highlightColors.stroke}
            strokeWidth={isSelectedRoom ? 2 : 1}
            strokeScaleEnabled={false}
            dash={[6, 6]}
            listening={!isSplittingWall}
            onClick={event => { if (event.evt.button === 0) onSelectRoom(room.signature) }}
            onContextMenu={event => openContextMenu('room', room.signature, event)}
            onTap={() => onSelectRoom(room.signature)}
          />
        })
        : [],
    [
      onSelectRoom,
      isSplittingWall,
      openContextMenu,
      renderOptions.roomHighlights,
      roomBoundaries,
      selectedRoomSignature,
      wallTopology.rooms,
    ],
  )
  const canEditRoomLabels = !showingRoofs && !groundImageEditing && !isAddingWall && !isSplittingWall &&
    !isMeasuring && !placementModel && !choosingKitchenArea && !kitchenZones?.drawing && !pickingMount && !planPreview
  const roomLabels = useMemo(() => renderOptions.roomAreas && wallTopology.rooms.map((room, index) => {
    const metadata = roomMetadataBySignature.get(room.signature)
    const savedPosition = metadata?.labelPosition
    const position = savedPosition && Number.isFinite(savedPosition.x) && Number.isFinite(savedPosition.y)
      ? savedPosition : getRoomLabelPoint(roomBoundaries.get(room.signature) ?? room.polygon)
    const center = toCanvasPoint(position)
    const name = metadata?.name ?? `Room ${index + 1}`
    const editable = canEditRoomLabels && !!metadata && !!(onMoveRoomLabel || onRenameRoomLabel)
    return <Text key={room.signature} name="room-label"
      x={center.x} y={center.y} width={90} offsetX={45} offsetY={8}
      align="center" text={markingKitchenAreas ? name : `${name}\n${units.formatArea(room.area)}`}
      fill="#0369a1" fontSize={11} fontStyle="bold" listening={editable} draggable={editable && !!onMoveRoomLabel}
      onClick={event => { if (event.evt.button === 0) onSelectRoom(room.signature) }}
      onTap={() => onSelectRoom(room.signature)}
      onContextMenu={event => openContextMenu('room', room.signature, event)}
      onDblClick={event => {
        if (event.evt.button === 0) onRenameRoomLabel?.(activeFloor.id, room.signature)
      }}
      onDblTap={() => onRenameRoomLabel?.(activeFloor.id, room.signature)}
      onDragStart={event => { event.cancelBubble = true }}
      onDragEnd={event => {
        event.cancelBubble = true
        onMoveRoomLabel?.(activeFloor.id, room.signature, toPlanPoint(event.target.position()))
      }} />
  }), [activeFloor.id, canEditRoomLabels, markingKitchenAreas, onMoveRoomLabel, onRenameRoomLabel, onSelectRoom,
    openContextMenu, renderOptions.roomAreas, roomBoundaries, roomMetadataBySignature, units, wallTopology.rooms])
  const wallOpeningMarkers = useMemo(() => renderedWalls.flatMap((renderedWall) => {
    const { wall } = renderedWall
    const wallLength = getWallLength(wall)

    if (wallLength === 0 || !wall.openings?.length) {
      return []
    }

    const direction = {
      x: (wall.end.x - wall.start.x) / wallLength,
      y: (wall.end.y - wall.start.y) / wallLength,
    }
    const rotation = (getWallAngle(wall) * 180) / Math.PI
    const wallPolygon = wallPlanPolygonsById.get(wall.id) ?? getWallPolygon(renderedWall)
    const bodyDistances = wallPolygon.map(point => dot({ x: point.x - wall.start.x, y: point.y - wall.start.y }, direction))
    const wallStart = Math.min(0, ...bodyDistances)
    const wallEnd = Math.max(wallLength, ...bodyDistances)

    return wall.openings.map((opening) => {
      const definition = modelsById.get(opening.modelId)
      const isDoorOpening = (opening.unfitted || definition && isPlanDoor(definition)) && opening.bottom === 0
      const markerDepth = wall.thickness * METERS_TO_PIXELS
      // Joined openings reach the whole mitred wall body, including beyond the centreline end.
      const openingStart = opening.junctions?.start ? wallStart : opening.center - opening.width / 2
      const openingEnd = opening.junctions?.end ? wallEnd : opening.center + opening.width / 2
      const center = toCanvasPoint({
        x: wall.start.x + direction.x * opening.center,
        y: wall.start.y + direction.y * opening.center,
      })

      return (
        <Group
          key={`${wall.id}-${opening.id}`}
          name="wall-opening-marker"
          clipFunc={context => {
            // Clear only the wall body, including its mitred/chamfered ends.
            // A padded rectangle spills into room colours on angled bay walls.
            wallPolygon.forEach((point, index) => {
              const p = toCanvasPoint(point)
              if (index === 0) context.moveTo(p.x, p.y)
              else context.lineTo(p.x, p.y)
            })
            context.closePath()
          }}
          listening={false}
        >
          <Group
            x={center.x}
            y={center.y}
            rotation={rotation}
            listening={false}
          >
            <Rect
              name="wall-opening-mask"
              x={(openingStart - opening.center) * METERS_TO_PIXELS}
              y={-markerDepth / 2}
              width={(openingEnd - openingStart) * METERS_TO_PIXELS}
              height={markerDepth}
              fill="#f8fafc"
            />
            {opening.unfitted ? <Line name="unfitted-opening" points={[-opening.width * METERS_TO_PIXELS / 2, 0, opening.width * METERS_TO_PIXELS / 2, 0]}
              stroke="#866534" strokeWidth={2} dash={[4, 3]} strokeScaleEnabled={false} /> : !isDoorOpening && !opening.junctions && <Line
              points={[
                (-opening.width * METERS_TO_PIXELS) / 2,
                0,
                (opening.width * METERS_TO_PIXELS) / 2,
                0,
              ]}
              stroke="#38bdf8"
              strokeWidth={1}
              strokeScaleEnabled={false}
            />}
          </Group>
        </Group>
      )
    })
  }), [renderedWalls, wallPlanPolygonsById])
  const transformPanelModels: { model: PlacedModel; bounds: HandleBounds; baseHeight: number; window: boolean }[] = []
  const stairsFromBelow = !showingRoofs && floorBelow?.models.map(model => {
    const definition = modelsById.get(model.modelId)
    if (definition?.objectType !== 'stairs') return null
    const clipped = (model.stairFloorCoverage ?? 0) > 0
      ? getStairSlabOpenings(floorBelow, activeFloor, [{ ...floorBelow, models: [model] }], modelsById) : null
    if (clipped?.length === 0) return null
    const design = definition.stairDesign
    const bounds = getModelTransformBounds(definition, modelBoundsById[definition.id], false)
    const outlines = definition.stairFootprint?.length ? definition.stairFootprint : [[
      { x: bounds.minX, y: bounds.minZ }, { x: bounds.maxX, y: bounds.minZ },
      { x: bounds.maxX, y: bounds.maxZ }, { x: bounds.minX, y: bounds.maxZ },
    ]]
    const scale = model.scale * METERS_TO_PIXELS
    return <Group key={model.id} listening={false} clipFunc={clipped ? ctx => {
      ctx.beginPath()
      for (const ring of clipped) {
        const [start, ...rest] = ring.map(toCanvasPoint)
        ctx.moveTo(start.x, start.y)
        for (const p of rest) ctx.lineTo(p.x, p.y)
        ctx.closePath()
      }
    } : undefined}><Group name="stairs-from-below" {...toCanvasPoint(model.position)}
      rotation={model.rotation * 180 / Math.PI} opacity={0.75} listening={false}>
      <Group rotation={model.flipped ? 180 : 0} scaleX={model.mirrored ? -1 : 1}>
        <Group scaleX={scale * (model.widthScale ?? 1)} scaleY={scale * (model.depthScale ?? 1)}>
          {design ? <StairPlanSymbol design={design} scaleX={1} scaleY={1} selected={false} fromBelow /> :
            outlines.map((polygon, i) => <Line key={i} closed points={polygon.flatMap(p => [p.x, p.y])}
              stroke="#475569" strokeWidth={1.5} dash={[5, 4]} strokeScaleEnabled={false} />)}
        </Group>
      </Group>
    </Group></Group>
  })
  const stairwellGuardrails = floorBelow?.models.map(model => {
    const design = modelsById.get(model.modelId)?.stairDesign
    if (!design?.upperGuardrail) return null
    const scale = (model.scale ?? 1) * METERS_TO_PIXELS
    const paths = getStairGuardrailPaths(design, getStairLayout(design))
    const center = toCanvasPoint(model.position)
    return <Group key={model.id} name="stairwell-guardrails-plan" {...center} rotation={model.rotation * 180 / Math.PI}
      scaleX={scale * (model.widthScale ?? 1)} scaleY={scale * (model.depthScale ?? 1)} listening={false}>
      <Group rotation={model.flipped ? 180 : 0} scaleX={model.mirrored ? -1 : 1}>
        {Object.entries(paths).map(([name, path]) => path.length > 0 && <Line key={name}
          points={path.flatMap(p => [p.x, p.z])} stroke="#334155" strokeWidth={2} strokeScaleEnabled={false} lineJoin="round" />)}
      </Group>
    </Group>
  })
  // Keep wall cabinets visible above base units, and keep lights easy to select.
  const footprintOrder = (model: PlacedModel) => {
    const definition = modelsById.get(model.modelId)
    if (definition?.isLight) return 2
    return Number(definition?.kitchenUnitDesign?.unitType === 'wall')
  }
  const modelFootprints = (activeFloor.models ?? []).toSorted((first, second) =>
    footprintOrder(first) - footprintOrder(second),
  ).flatMap((storedModel) => {
    const model = modelTransformPreview?.modelId === storedModel.id
      ? { ...storedModel, ...modelTransformPreview.updates }
      : storedModel
    const modelDefinition = modelsById.get(model.modelId)

    if (!modelDefinition) {
      return []
    }

    const modelBounds = modelBoundsById[modelDefinition.id]
    const planDoor = isPlanDoor(modelDefinition)
    const planWindow = modelDefinition.wallMount === 'window'
    const wallCabinet = modelDefinition.kitchenUnitDesign?.unitType === 'wall'

    if (modelDefinition.sourceUrl && !modelBounds && !planDoor) {
      return []
    }

    const modelScale = model.scale ?? 1
    const modelWidthScale = model.widthScale ?? 1
    const modelDepthScale = model.depthScale ?? 1
    const bayWindow = modelDefinition.windowDesign?.style === 'bay' ? scaleWindowDesign(modelDefinition.windowDesign,
      modelScale * modelWidthScale, modelScale, modelScale * modelDepthScale) : null
    const bayWall = bayWindow && activeFloor.walls.find(wall => wall.id === model.wallAttachment?.wallId)
    const baySide = (bayWall ? getExteriorWallSide(bayWall, wallTopology.rooms) : 1) * (model.wallAttachment?.side ?? 1) *
      (model.flipped ? -1 : 1)
    const baySill = bayWall ? bayWall.thickness / 2 - WINDOW_WALL_FACE_INSET_METERS : 0
    const mitredWindow = modelDefinition.windowDesign?.frameMitres ? scaleWindowDesign(modelDefinition.windowDesign,
      modelScale * modelWidthScale, modelScale, modelScale * modelDepthScale) : null
    const mitredWall = mitredWindow && activeFloor.walls.find(wall => wall.id === model.wallAttachment?.wallId)
    const mitredPlan = mitredWindow && mitredWall ? (() => {
      const halfWidth = mitredWindow.width / 2
      const depth = mitredWindow.depth
      const back = mitredWall.thickness / 2 - WINDOW_WALL_FACE_INSET_METERS - depth
      const point = (x: number, z: number) => [getWindowMitredX(mitredWindow, x, z) * METERS_TO_PIXELS, (back + z) * METERS_TO_PIXELS]
      return { outline: [...point(-halfWidth, 0), ...point(halfWidth, 0), ...point(halfWidth, depth), ...point(-halfWidth, depth)],
        glazing: [...point(-halfWidth, depth * .6), ...point(halfWidth, depth * .6)] }
    })() : null
    const isWallMountedObject = isWallMountedDecoration(modelDefinition, model)
    const { minX: boundsMinX, maxX: boundsMaxX, minZ: boundsMinZ, maxZ: boundsMaxZ } =
      getModelTransformBounds(modelDefinition, modelBounds, isWallMountedObject)
    const baseWidth = Math.max(boundsMaxX - boundsMinX, 0.1)
    const baseDepth = Math.max(boundsMaxZ - boundsMinZ, planWindow ? 0.001 : 0.1)
    const width = baseWidth * modelScale * modelWidthScale * METERS_TO_PIXELS
    const height = baseDepth * modelScale * modelDepthScale * METERS_TO_PIXELS
    const footprintX =
      boundsMinX * modelScale * modelWidthScale * METERS_TO_PIXELS
    const footprintY =
      boundsMinZ * modelScale * modelDepthScale * METERS_TO_PIXELS
    const rotation = (model.rotation * 180) / Math.PI
    const isCeilingMountedObject = modelDefinition.placement === 'ceiling-mounted'
    const wallObjectDisplayPoint = (placement: Pick<PlacedModel, 'position' | 'wallAttachment'>) => {
      const attachment = placement.wallAttachment
      const wall = attachment && activeFloor.walls.find(wall => wall.id === attachment.wallId)
      return wall && attachment ? getWallMountedObjectDisplayPoint(wall, attachment,
        (model.flipped ? -boundsMaxZ : boundsMinZ) * modelScale * modelDepthScale) : placement.position
    }
    const displayPosition = isWallMountedObject ? wallObjectDisplayPoint(model) : model.position
    const center = toCanvasPoint(displayPosition)
    const isWallMountedModel = Boolean(modelDefinition.wallMount) || isWallMountedObject
    const isRoofMountedModel = Boolean(modelDefinition.roofMount)
    const hasCombinedHandles = !isWallMountedModel && !isRoofMountedModel && !modelDefinition.isLight
    if (model.id === selectedModelId && !model.bayWindow && (hasCombinedHandles || modelDefinition.wallMount === 'window')) {
      transformPanelModels.push({ model, bounds: { minX: boundsMinX, maxX: boundsMaxX, minZ: boundsMinZ, maxZ: boundsMaxZ },
        baseHeight: modelDefinition.height, window: modelDefinition.wallMount === 'window' })
    }
    const handleCenterLocal = hasCombinedHandles && !modelDefinition.kitchenUnitDesign ? {
      x: (boundsMinX + boundsMaxX) / 2 * modelScale * modelWidthScale *
        (model.flipped ? -1 : 1) * (model.mirrored ? -1 : 1),
      y: (boundsMinZ + boundsMaxZ) / 2 * modelScale * modelDepthScale * (model.flipped ? -1 : 1),
    } : { x: 0, y: 0 }
    const handleCenterOffset = rotateVector(handleCenterLocal, model.rotation)
    const handleCenter = { x: model.position.x + handleCenterOffset.x, y: model.position.y + handleCenterOffset.y }
    const isSelectedModel =
      model.id === selectedModelId || selectedModelIds.includes(model.id)
    const canTransformModel = isSelectedModel && !model.bayWindow
    // Use the actual aperture, including openings spanning joined wall segments.
    // Keep its centre fixed while flip/mirror changes only the leaf and swing.
    const doorOpeningEnds = planDoor ? renderedWalls.flatMap(({ wall }) => {
      const length = getWallLength(wall)
      if (!length) return []
      return (wall.openings ?? []).filter(opening => opening.bottom === 0 &&
        (opening.id === model.id || opening.id.startsWith(`${model.id}:`)))
        .flatMap(opening => [-1, 1].map(side => {
          const offset = opening.center + side * opening.width / 2
          return ((wall.start.x + (wall.end.x - wall.start.x) * offset / length) - model.position.x) * Math.cos(model.rotation) +
            ((wall.start.y + (wall.end.y - wall.start.y) * offset / length) - model.position.y) * Math.sin(model.rotation)
        }))
    }) : []
    const doorMin = doorOpeningEnds.length ? Math.min(...doorOpeningEnds) :
      -(modelDefinition.openingWidth ?? modelDefinition.width) * modelScale * modelWidthScale / 2
    const doorMax = doorOpeningEnds.length ? Math.max(...doorOpeningEnds) : -doorMin
    const doorWall = planDoor ? activeFloor.walls.find(wall => wall.id === model.wallAttachment?.wallId) : undefined
    const getDragWallMount = (point: Point) => doorWall && model.wallAttachment
      ? getDoorDragMount(model, modelDefinition, doorWall, activeFloor.walls, point)
      : isWallMountedModel ? getWallMountForPoint(point, activeFloor.walls) : null
    const gizmoScale = 1 / viewport.scale
    const getStairSnap = (
      position: Point,
      nextRotation = model.rotation,
      nextScale = modelScale,
      nextWidthScale = modelWidthScale,
      nextDepthScale = modelDepthScale,
    ) =>
      modelDefinition.objectType === 'stairs'
        ? snapStairApertureToWalls({
            depth: modelDefinition.depth,
            localBounds: {
              maxX: boundsMaxX,
              maxZ: boundsMaxZ,
              minX: boundsMinX,
              minZ: boundsMinZ,
            },
            position,
            rotation: nextRotation + (model.flipped ? Math.PI : 0),
            scale: nextScale,
            widthScale: nextWidthScale,
            depthScale: nextDepthScale,
            mirrored: model.mirrored === true,
            walls: stairSnapWalls,
            width: modelDefinition.width,
          })
        : null
    const getPointerAngleFromModelCenter = (point: Point) =>
      Math.atan2(point.y - handleCenter.y, point.x - handleCenter.x)
    const getPointerScaleDistance = (
      point: Point,
      axis: ModelScaleDragState['axis'],
    ) => {
      const localPoint = rotateVector(
        {
          x: point.x - model.position.x,
          y: point.y - model.position.y,
        },
        -model.rotation,
      )

      if (axis === 'x') {
        return Math.abs(localPoint.x)
      }

      if (axis === 'y') {
        return Math.abs(localPoint.y)
      }

      return Math.hypot(localPoint.x, localPoint.y)
    }
    const beginRotateDrag = (point: Point | null) => {
      modelRotateDragRef.current = point
        ? {
            modelId: model.id,
            startAngle: getPointerAngleFromModelCenter(point),
            startRotation: model.rotation,
            center: handleCenter,
            localCenter: handleCenterLocal,
          }
        : null
    }
    const beginScaleDrag = (
      point: Point | null,
      axis: ModelScaleDragState['axis'],
      event: KonvaEventObject<DragEvent>,
    ) => {
      const fallbackDistance =
        axis === 'x'
          ? baseWidth / 2
          : axis === 'y'
            ? baseDepth / 2
            : Math.hypot(baseWidth / 2, baseDepth / 2)
      const pointerDistance = point
        ? getPointerScaleDistance(point, axis)
        : fallbackDistance * modelScale

      modelScaleDragRef.current = {
        axis,
        modelId: model.id,
        startClientX: event.evt.clientX,
        startClientY: event.evt.clientY,
        startDepthScale: modelDepthScale,
        startDistance: Math.max(pointerDistance, 0.0001),
        startWidthScale: modelWidthScale,
      }
    }
    const updateScaleFromPointer = (
      point: Point | null,
      event: KonvaEventObject<DragEvent>,
    ) => {
      const dragState = modelScaleDragRef.current

      if (!point || !dragState || dragState.modelId !== model.id) {
        return
      }

      const rawScale =
        dragState.axis === null
          ? 1 +
            ((event.evt.clientX - dragState.startClientX) -
              (event.evt.clientY - dragState.startClientY)) /
              120
          : getPointerScaleDistance(point, dragState.axis) /
            dragState.startDistance
      const widthScale =
        dragState.axis === 'y'
          ? dragState.startWidthScale
          : dragState.startWidthScale * rawScale
      const depthScale =
        dragState.axis === 'x'
          ? dragState.startDepthScale
          : dragState.startDepthScale * rawScale
      const proportionalFactor = clamp(rawScale,
        Math.max(MIN_MODEL_SCALE / dragState.startWidthScale, MIN_MODEL_SCALE / dragState.startDepthScale),
        Math.min(MAX_MODEL_SCALE / dragState.startWidthScale, MAX_MODEL_SCALE / dragState.startDepthScale))
      const nextWidthScale = event.evt.shiftKey ? dragState.startWidthScale * proportionalFactor : clamp(widthScale, MIN_MODEL_SCALE, MAX_MODEL_SCALE)
      const nextDepthScale = event.evt.shiftKey ? dragState.startDepthScale * proportionalFactor : clamp(depthScale, MIN_MODEL_SCALE, MAX_MODEL_SCALE)
      previewModelTransform(model.id, {
        position: model.position,
        widthScale: nextWidthScale,
        depthScale: nextDepthScale,
      }, { width: baseWidth * modelScale * nextWidthScale, length: baseDepth * modelScale * nextDepthScale,
        scaleX: modelScale * nextWidthScale, scaleY: modelScale, scaleZ: modelScale * nextDepthScale })
    }

    return (
      <Group
        key={model.id}
        x={center.x}
        y={center.y}
        rotation={rotation}
        draggable={
          canTransformModel &&
          !isAddingWall &&
          !isSplittingWall &&
          !placementModel &&
          !isRoofMountedModel &&
          transformMode === 'translate'
        }
        listening={!isAddingWall && !isSplittingWall && !placementModel}
        onMouseDown={(event) => {
          if (event.evt.button === 0 && !isSelectedModel) event.cancelBubble = true
        }}
        onTouchStart={(event) => {
          if (!isSelectedModel) event.cancelBubble = true
        }}
        onClick={(event) => {
          event.cancelBubble = true
          if (event.evt.button !== 0) return
          onSelectModel(model.id, event.evt.ctrlKey || event.evt.metaKey)
        }}
        onTap={(event) => {
          event.cancelBubble = true
          onSelectModel(model.id)
        }}
        onContextMenu={(event) => openContextMenu('model', model.id, event)}
        onDragMove={(event) => {
          event.cancelBubble = true
          const rawPosition = toPlanPoint({
            x: event.target.x(),
            y: event.target.y(),
          })
          const dragState = modelMoveDragRef.current
          const rawDelta = dragState
            ? {
                x: rawPosition.x - dragState.startPosition.x,
                y: rawPosition.y - dragState.startPosition.y,
              }
            : { x: 0, y: 0 }
          const constrainedDelta = {
            x: dragState?.axis === 'y' ? 0 : rawDelta.x,
            y: dragState?.axis === 'x' ? 0 : rawDelta.y,
          }
          const delta = getTransformDragDelta(constrainedDelta, event.evt)
          const pointerPosition = dragState
            ? {
                x: dragState.startPosition.x + delta.x,
                y: dragState.startPosition.y + delta.y,
              }
            : rawPosition
          if (isCeilingMountedObject && dragState) {
            if (ceilingMountFits(pointerPosition, ceilingMountArea)) dragState.ceilingPosition = pointerPosition
            const position = dragState.ceilingPosition ?? model.position
            event.target.position(toCanvasPoint(position))
            if (modelTransformPreviewRef) modelTransformPreviewRef.current = { modelId: model.id, updates: { position } }
            return
          }
          if (isWallMountedObject && dragState) {
            const mount = getWallMountedObjectPlacement(modelDefinition, activeFloor.walls, pointerPosition, model)
            const host = activeFloor.walls.find(wall => wall.id === model.wallAttachment?.wallId)
            const from = dragState.wallObjectPlacement ?? (host && model.wallAttachment
              ? fitWallMountedObject(modelDefinition, host, model.wallAttachment, model, activeFloor.walls) : null)
            const placement = event.evt.ctrlKey ? mount : resolveWallCabinetPlacement(modelDefinition, activeFloor, modelsById, mount, model,
              { from, snap: event.evt.shiftKey ? undefined : 'horizontal' })
            if (placement) dragState.wallObjectPlacement = placement
            const preview = dragState.wallObjectPlacement
            event.target.position(toCanvasPoint(preview ? wallObjectDisplayPoint(preview) : displayPosition))
            event.target.rotation((preview?.rotation ?? model.rotation) * 180 / Math.PI)
            if (preview && modelTransformPreviewRef) modelTransformPreviewRef.current = { modelId: model.id, updates: preview }
            return
          }
          const wallMount = getDragWallMount(pointerPosition)
          const stairSnap = event.evt.ctrlKey || event.evt.shiftKey ? null : getStairSnap(pointerPosition)

          if (wallMount) {
            event.target.position(toCanvasPoint(wallMount.position))
            event.target.rotation((wallMount.rotation * 180) / Math.PI)
          } else if (stairSnap) {
            event.target.position(toCanvasPoint(stairSnap.position))
          } else {
            event.target.position(toCanvasPoint(pointerPosition))
          }
          if (modelTransformPreviewRef) {
            modelTransformPreviewRef.current = { modelId: model.id, updates: {
              position: wallMount?.position ?? stairSnap?.position ?? pointerPosition,
              rotation: wallMount?.rotation ?? model.rotation,
              ...(doorWall && wallMount ? { wallAttachment: wallMount.wallAttachment } : {}),
            } }
          }
        }}
        onDragStart={(event) => {
          event.cancelBubble = true
          setIsDraggingModel(true)
          modelMoveDragRef.current = {
            axis: modelMoveAxisRef.current,
            modelId: model.id,
            startPosition: { ...displayPosition },
          }
        }}
        onDragEnd={(event) => {
          event.cancelBubble = true
          if (isWallMountedObject || isCeilingMountedObject) {
            const drag = modelMoveDragRef.current
            const updates = isWallMountedObject ? drag?.wallObjectPlacement : drag?.ceilingPosition && { position: drag.ceilingPosition }
            if (updates) {
              onUpdateModel(model.id, updates)
              if (modelTransformPreviewRef) modelTransformPreviewRef.current = { modelId: model.id, updates, committed: true }
            }
            modelMoveDragRef.current = null
            modelMoveAxisRef.current = null
            setIsDraggingModel(false)
            return
          }
          const pointerPosition = toPlanPoint({
            x: event.target.x(),
            y: event.target.y(),
          })
          const wallMount = getDragWallMount(pointerPosition)
          const stairSnap = event.evt.ctrlKey || event.evt.shiftKey ? null : getStairSnap(pointerPosition)
          const nextPosition =
            wallMount?.position ?? stairSnap?.position ?? pointerPosition
          const updates = {
            position: nextPosition,
            rotation: wallMount?.rotation ?? model.rotation,
            wallAttachment: wallMount?.wallAttachment,
          }

          if (wallMount) {
            event.target.position(toCanvasPoint(wallMount.position))
            event.target.rotation((wallMount.rotation * 180) / Math.PI)
          } else if (stairSnap) {
            event.target.position(toCanvasPoint(stairSnap.position))
          }

          onUpdateModel(model.id, updates)
          if (modelTransformPreviewRef) modelTransformPreviewRef.current = { modelId: model.id, updates, committed: true }
          modelMoveDragRef.current = null
          modelMoveAxisRef.current = null
          setIsDraggingModel(false)
        }}
      >
        {planDoor ? <Group x={(doorMin + doorMax) * METERS_TO_PIXELS / 2}>
          <Group rotation={model.flipped ? 180 : 0} scaleX={model.mirrored ? -1 : 1}>
            <DoorPlanSymbol width={(doorMax - doorMin) * METERS_TO_PIXELS}
              wallThickness={(doorWall?.thickness ?? 0.13) * METERS_TO_PIXELS}
              leafCount={getDoorLeafCount(modelDefinition)} selected={isSelectedModel}
              design={modelDefinition.doorDesign} garage={!!modelDefinition.doorDesign?.garage} bifold={!!modelDefinition.windowDesign?.bifold}
              {...(modelDefinition.doorDesign && { angles: normalizeDoorAngles(model.doorLeafAngles),
                hingeSide: getDoorHingeSide(modelDefinition.doorDesign, 0),
                swingDirection: modelDefinition.doorDesign.swing === 'front' ? 1 : -1 })} />
          </Group>
        </Group> : <Group
          rotation={model.flipped ? 180 : 0}
          scaleX={model.mirrored ? -1 : 1}
        >
          {bayWindow ? <Line name="bay-window-plan-symbol"
            points={getBayWindowLayout(bayWindow).outline.flatMap(point =>
              [point.x * METERS_TO_PIXELS, baySide * (baySill + point.z) * METERS_TO_PIXELS])}
            closed fill="#d0e7ee" stroke={isSelectedModel ? '#2563eb' : '#334155'}
            strokeWidth={isSelectedModel ? 2 : 1} strokeScaleEnabled={false} />
          : mitredPlan ? <>
            <Line name="window-frame" points={mitredPlan.outline} closed fill="#d0e7ee"
              stroke={isSelectedModel ? '#2563eb' : '#334155'} strokeWidth={isSelectedModel ? 2 : 1} strokeScaleEnabled={false} />
            <Line name="window-glazing" points={mitredPlan.glazing} stroke="#93c5fd" strokeWidth={1} strokeScaleEnabled={false} listening={false} />
          </>
          : planWindow ? <Group name="window-plan-symbol">
            <Rect name="window-frame" x={footprintX} y={footprintY} width={width} height={height}
              fill={modelDefinition.color} stroke={isSelectedModel ? '#2563eb' : '#334155'}
              strokeWidth={isSelectedModel ? 2 : 1} strokeScaleEnabled={false} />
            <Line name="window-glazing"
              points={[footprintX, footprintY + height / 2, footprintX + width, footprintY + height / 2]}
              stroke="#93c5fd" strokeWidth={1} strokeScaleEnabled={false} listening={false} />
          </Group> : modelDefinition.stairDesign ? <StairPlanSymbol design={modelDefinition.stairDesign}
            scaleX={modelScale * modelWidthScale * METERS_TO_PIXELS} scaleY={modelScale * modelDepthScale * METERS_TO_PIXELS} selected={isSelectedModel} /> : modelDefinition.sourceUrl ? (
            <GLBModelPreview
              height={height}
              opacity={1}
              selected={isSelectedModel}
              sourceUrl={getModelAssetUrl(
                modelDefinition.sourceUrl,
                modelAssetVersion,
              )}
              stroke={isSelectedModel ? '#2563eb' : '#0f172a'}
              strokeWidth={isSelectedModel ? 3 : 1}
              width={width}
              x={footprintX}
              y={footprintY}
            />
          ) : modelDefinition.shape === 'round' || modelDefinition.shape === 'light' ? (
            <Circle
              x={0}
              y={0}
              radius={Math.max(width, height) / 2}
              fill={modelDefinition.color}
              opacity={0.72}
              stroke={isSelectedModel ? '#2563eb' : '#0f172a'}
              strokeWidth={isSelectedModel ? 3 : 1}
              strokeScaleEnabled={false}
            />
          ) : (
            <Rect
              name={modelDefinition.kitchenUnitDesign ? 'kitchen-unit-footprint' : undefined}
              x={modelDefinition.kitchenUnitDesign ? footprintX : -width / 2}
              y={modelDefinition.kitchenUnitDesign ? footprintY : -height / 2}
              width={width}
              height={height}
              fill={wallCabinet ? undefined : modelDefinition.color}
              opacity={0.72}
              stroke={isSelectedModel ? '#2563eb' : '#0f172a'}
              strokeWidth={isSelectedModel ? 3 : 1}
              strokeScaleEnabled={false}
              dash={wallCabinet ? [5, 3] : undefined}
              hitStrokeWidth={wallCabinet ? 14 : 'auto'}
              cornerRadius={4}
            />
          )}
        </Group>}
        {canTransformModel && transformMode === 'translate' ? (
          <Group x={handleCenterLocal.x * METERS_TO_PIXELS} y={handleCenterLocal.y * METERS_TO_PIXELS}
            rotation={-rotation} scaleX={gizmoScale} scaleY={gizmoScale}>
            {!hasCombinedHandles ? <>
            <Line
              points={[0, 0, 52, 0]}
              stroke="#dc2626"
              strokeWidth={3}
              strokeScaleEnabled={false}
              hitStrokeWidth={18}
              onPointerDown={() => {
                modelMoveAxisRef.current = 'x'
              }}
            />
            <Line
              points={[52, 0, 42, -6, 42, 6]}
              closed
              fill="#dc2626"
              stroke="#dc2626"
              strokeScaleEnabled={false}
              onPointerDown={() => {
                modelMoveAxisRef.current = 'x'
              }}
            />
            <Line
              points={[0, 0, 0, -52]}
              stroke="#16a34a"
              strokeWidth={3}
              strokeScaleEnabled={false}
              hitStrokeWidth={18}
              onPointerDown={() => {
                modelMoveAxisRef.current = 'y'
              }}
            />
            <Line
              points={[0, -52, -6, -42, 6, -42]}
              closed
              fill="#16a34a"
              stroke="#16a34a"
              strokeScaleEnabled={false}
              onPointerDown={() => {
                modelMoveAxisRef.current = 'y'
              }}
            />
            </> : null}
            <Rect
              x={-7}
              y={-7}
              width={14}
              height={14}
              fill="#ffffff"
              stroke="#2563eb"
              strokeWidth={2}
              strokeScaleEnabled={false}
              onPointerDown={() => {
                modelMoveAxisRef.current = null
              }}
            />
          </Group>
        ) : null}
        {canTransformModel && (transformMode === 'rotate' || (hasCombinedHandles && transformMode === 'translate')) ? (
          <Group x={handleCenterLocal.x * METERS_TO_PIXELS} y={handleCenterLocal.y * METERS_TO_PIXELS}
            rotation={-rotation} scaleX={gizmoScale} scaleY={gizmoScale}>
            <Circle
              x={0}
              y={0}
              radius={13}
              stroke="#111827"
              strokeWidth={1}
              strokeScaleEnabled={false}
              dash={[3, 3]}
              listening={false}
            />
            <Circle
              x={0}
              y={0}
              radius={28}
              fillEnabled={false}
              stroke="#2563eb"
              strokeWidth={3}
              strokeScaleEnabled={false}
              hitStrokeWidth={18}
              draggable
              onPointerDown={(event) => {
                event.cancelBubble = true
              }}
              onDragStart={(event) => {
                event.cancelBubble = true
                beginRotateDrag(getPointerPoint(event))
                event.target.position({ x: 0, y: 0 })
                setIsDraggingModel(true)
              }}
              onDragMove={(event) => {
                event.cancelBubble = true
                const point = getPointerPoint(event)
                const dragState = modelRotateDragRef.current

                if (!point || !dragState || dragState.modelId !== model.id) {
                  event.target.position({ x: 0, y: 0 })
                  return
                }

                const rotation =
                  dragState.startRotation +
                  Math.atan2(point.y - dragState.center.y, point.x - dragState.center.x) -
                  dragState.startAngle
                const nextRotation = getTransformRotation(rotation, event.evt)

                const centerOffset = rotateVector(dragState.localCenter, nextRotation)
                previewModelTransform(model.id, {
                  rotation: nextRotation,
                  position: { x: dragState.center.x - centerOffset.x, y: dragState.center.y - centerOffset.y },
                })
                event.target.position({ x: 0, y: 0 })
              }}
              onDragEnd={(event) => {
                event.cancelBubble = true
                commitModelTransformPreview()
                modelRotateDragRef.current = null
                event.target.position({ x: 0, y: 0 })
                setIsDraggingModel(false)
              }}
            />
          </Group>
        ) : null}
        {canTransformModel && hasCombinedHandles && transformMode === 'translate' ? (() => {
          const flipX = (model.flipped ? -1 : 1) * (model.mirrored ? -1 : 1)
          const flipZ = model.flipped ? -1 : 1
          const bounds = {
            minX: flipX < 0 ? -boundsMaxX : boundsMinX,
            maxX: flipX < 0 ? -boundsMinX : boundsMaxX,
            minZ: flipZ < 0 ? -boundsMaxZ : boundsMinZ,
            maxZ: flipZ < 0 ? -boundsMinZ : boundsMaxZ,
          }
          const left = bounds.minX * modelScale * modelWidthScale * METERS_TO_PIXELS
          const right = bounds.maxX * modelScale * modelWidthScale * METERS_TO_PIXELS
          const top = bounds.minZ * modelScale * modelDepthScale * METERS_TO_PIXELS
          const bottom = bounds.maxZ * modelScale * modelDepthScale * METERS_TO_PIXELS
          return <Group>
            <Rect x={left} y={top} width={right - left} height={bottom - top}
              stroke="#2563eb" strokeWidth={1.5} strokeScaleEnabled={false} dash={[5, 4]} listening={false} />
            {resizeHandles.map((handle, index) => {
              const x = handle.x < 0 ? left : handle.x > 0 ? right : (left + right) / 2
              const y = handle.z < 0 ? top : handle.z > 0 ? bottom : (top + bottom) / 2
              return <Rect key={index} x={x} y={y} offsetX={4.5} offsetY={4.5}
                width={9} height={9} scaleX={gizmoScale} scaleY={gizmoScale}
                fill="white" stroke="#2563eb" strokeWidth={2} strokeScaleEnabled={false} hitStrokeWidth={16} draggable
                dragBoundFunc={function (this: Konva.Node) { return this.getAbsolutePosition() }}
                onPointerDown={event => {
                  event.cancelBubble = true
                  const point = getPointerPoint(event)
                  modelHandleDragRef.current = point ? {
                    modelId: model.id, handle, point, position: { ...model.position },
                    rotation: model.rotation, widthScale: modelWidthScale, depthScale: modelDepthScale, bounds,
                  } : null
                }}
                onDragStart={event => {
                  event.cancelBubble = true
                  setIsDraggingModel(true)
                }}
                onDragMove={event => {
                  event.cancelBubble = true
                  const state = modelHandleDragRef.current
                  const point = getPointerPoint(event)
                  if (state && point && state.modelId === model.id) {
                    const result = resizeObjectFromHandle({ bounds: state.bounds, handle: state.handle,
                      rotation: -state.rotation, scaleX: modelScale * state.widthScale,
                      scaleZ: modelScale * state.depthScale,
                      deltaX: point.x - state.point.x, deltaZ: point.y - state.point.y,
                      minimumScale: modelScale * MIN_MODEL_SCALE,
                      keepRatio: event.evt.shiftKey })
                    const position = { x: state.position.x + result.offsetX, y: state.position.y + result.offsetZ }
                    const widthScale = result.scaleX / modelScale
                    const depthScale = result.scaleZ / modelScale
                    previewModelTransform(model.id, { position, widthScale, depthScale }, {
                      width: baseWidth * modelScale * widthScale, length: baseDepth * modelScale * depthScale,
                      scaleX: modelScale * widthScale, scaleY: modelScale, scaleZ: modelScale * depthScale,
                    })
                  }
                }}
                onDragEnd={event => {
                  event.cancelBubble = true
                  commitModelTransformPreview()
                  modelHandleDragRef.current = null
                  setIsDraggingModel(false)
                }} />
            })}
          </Group>
        })() : null}
        {canTransformModel && transformMode === 'scale' ? (
          <Group rotation={-rotation} scaleX={gizmoScale} scaleY={gizmoScale}>
            <Line
              points={[0, 0, 52, 0]}
              stroke="#dc2626"
              strokeWidth={3}
              strokeScaleEnabled={false}
              hitStrokeWidth={18}
              draggable
              onPointerDown={(event) => {
                event.cancelBubble = true
              }}
              onDragStart={(event) => {
                event.cancelBubble = true
                beginScaleDrag(getPointerPoint(event), 'x', event)
                event.target.position({ x: 0, y: 0 })
                setIsDraggingModel(true)
              }}
              onDragMove={(event) => {
                event.cancelBubble = true
                updateScaleFromPointer(getPointerPoint(event), event)
                event.target.position({ x: 0, y: 0 })
              }}
              onDragEnd={(event) => {
                event.cancelBubble = true
                commitModelTransformPreview()
                modelScaleDragRef.current = null
                event.target.position({ x: 0, y: 0 })
                setIsDraggingModel(false)
              }}
            />
            <Line
              points={[52, 0, 42, -6, 42, 6]}
              closed
              fill="#dc2626"
              stroke="#dc2626"
              strokeScaleEnabled={false}
              draggable
              onPointerDown={(event) => {
                event.cancelBubble = true
              }}
              onDragStart={(event) => {
                event.cancelBubble = true
                beginScaleDrag(getPointerPoint(event), 'x', event)
                event.target.position({ x: 0, y: 0 })
                setIsDraggingModel(true)
              }}
              onDragMove={(event) => {
                event.cancelBubble = true
                updateScaleFromPointer(getPointerPoint(event), event)
                event.target.position({ x: 0, y: 0 })
              }}
              onDragEnd={(event) => {
                event.cancelBubble = true
                commitModelTransformPreview()
                modelScaleDragRef.current = null
                event.target.position({ x: 0, y: 0 })
                setIsDraggingModel(false)
              }}
            />
            <Line
              points={[0, 0, 0, -52]}
              stroke="#16a34a"
              strokeWidth={3}
              strokeScaleEnabled={false}
              hitStrokeWidth={18}
              draggable
              onPointerDown={(event) => {
                event.cancelBubble = true
              }}
              onDragStart={(event) => {
                event.cancelBubble = true
                beginScaleDrag(getPointerPoint(event), 'y', event)
                event.target.position({ x: 0, y: 0 })
                setIsDraggingModel(true)
              }}
              onDragMove={(event) => {
                event.cancelBubble = true
                updateScaleFromPointer(getPointerPoint(event), event)
                event.target.position({ x: 0, y: 0 })
              }}
              onDragEnd={(event) => {
                event.cancelBubble = true
                commitModelTransformPreview()
                modelScaleDragRef.current = null
                event.target.position({ x: 0, y: 0 })
                setIsDraggingModel(false)
              }}
            />
            <Line
              points={[0, -52, -6, -42, 6, -42]}
              closed
              fill="#16a34a"
              stroke="#16a34a"
              strokeScaleEnabled={false}
              draggable
              onPointerDown={(event) => {
                event.cancelBubble = true
              }}
              onDragStart={(event) => {
                event.cancelBubble = true
                beginScaleDrag(getPointerPoint(event), 'y', event)
                event.target.position({ x: 0, y: 0 })
                setIsDraggingModel(true)
              }}
              onDragMove={(event) => {
                event.cancelBubble = true
                updateScaleFromPointer(getPointerPoint(event), event)
                event.target.position({ x: 0, y: 0 })
              }}
              onDragEnd={(event) => {
                event.cancelBubble = true
                commitModelTransformPreview()
                modelScaleDragRef.current = null
                event.target.position({ x: 0, y: 0 })
                setIsDraggingModel(false)
              }}
            />
            <Rect
              x={-7}
              y={-7}
              width={14}
              height={14}
              fill="#ffffff"
              stroke="#2563eb"
              strokeWidth={2}
              strokeScaleEnabled={false}
              cornerRadius={3}
              draggable
              onPointerDown={(event) => {
                event.cancelBubble = true
              }}
              onDragStart={(event) => {
                event.cancelBubble = true
                beginScaleDrag(getPointerPoint(event), null, event)
                event.target.position({ x: 0, y: 0 })
                setIsDraggingModel(true)
              }}
              onDragMove={(event) => {
                event.cancelBubble = true
                updateScaleFromPointer(getPointerPoint(event), event)
                event.target.position({ x: 0, y: 0 })
              }}
              onDragEnd={(event) => {
                event.cancelBubble = true
                commitModelTransformPreview()
                modelScaleDragRef.current = null
                event.target.position({ x: 0, y: 0 })
                setIsDraggingModel(false)
              }}
            />
          </Group>
        ) : null}
      </Group>
    )
  })

  const { externalDimensions, internalDimensions } = renderOptions
  const planDimensionGuides = useMemo(() => {
    const wallGuides = dimensionWalls.flatMap(wall => getDimensionGuides(wall, previewWalls, previewWallTopology, {
      externalDimensions,
      internalDimensions,
      wallBodies: wallPlanPolygonsById,
    }))
    if (!internalDimensions) return wallGuides
    const exterior = wallGuides.filter(guide => guide.tickMode === 'cross')
    const interior = getInteriorDimensionGuides(
      wallGuides.filter(guide => guide.tickMode === 'internal'),
      wallDragPreview ? [] : wallPlanPerimeters.flatMap(perimeter => perimeter.holes),
    )
    return [...exterior, ...interior]
  }, [externalDimensions, internalDimensions, dimensionWalls, previewWallTopology, previewWalls, wallDragPreview,
    wallPlanPerimeters, wallPlanPolygonsById])

  const dimensionRulers = useMemo(
    () => planDimensionGuides.map((guide, index) => {
      const measurementTextScale =
        viewport.scale > MEASUREMENT_TEXT_SCALE_THRESHOLD
          ? MEASUREMENT_TEXT_SCALE_THRESHOLD / viewport.scale
          : 1
      const guideLengthMeters = distance(guide.faceStart, guide.faceEnd)
      const availableTextWidth = Math.max(
        24,
        (guideLengthMeters - MEASUREMENT_TEXT_FIT_PADDING_METERS) *
          METERS_TO_PIXELS,
      )
      const fitTextScale = Math.max(
        MIN_MEASUREMENT_TEXT_FIT_SCALE,
        Math.min(1, availableTextWidth / 70),
      )
      const finalTextScale = measurementTextScale * fitTextScale
      const measurementTextWidth = 70 * finalTextScale
      const start = toCanvasPoint(guide.start)
      const end = toCanvasPoint(guide.end)
      const labelPoint = toCanvasPoint(guide.labelPoint)
      const guideDx = guide.end.x - guide.start.x
      const guideDy = guide.end.y - guide.start.y
      const guideLength = Math.hypot(guideDx, guideDy)
      const labelNormal =
        guideLength > 0
          ? {
              x: -guideDy / guideLength,
              y: guideDx / guideLength,
            }
          : { x: 0, y: -1 }
      const labelOffset = MEASUREMENT_TEXT_OFFSET_METERS * METERS_TO_PIXELS
      const offsetLabelPoint = {
        x: labelPoint.x + labelNormal.x * labelOffset,
        y: labelPoint.y + labelNormal.y * labelOffset,
      }
      const [startChevronPoint, startChevronA, startChevronB] = getDimensionChevron(
        guide.start,
        guide.rotation,
        1,
        viewport.scale,
      ).map(toCanvasPoint)
      const [endChevronPoint, endChevronA, endChevronB] = getDimensionChevron(
        guide.end,
        guide.rotation,
        -1,
        viewport.scale,
      ).map(toCanvasPoint)
      const [startTickA, startTickB] = getDimensionEndTick(
        guide.start,
        guide.rotation,
        viewport.scale,
      ).map(toCanvasPoint)
      const [endTickA, endTickB] = getDimensionEndTick(
        guide.end,
        guide.rotation,
        viewport.scale,
      ).map(toCanvasPoint)
      const textRotation =
        guide.rotation > 90 || guide.rotation < -90
          ? guide.rotation + 180
          : guide.rotation
      const showChevrons = guide.tickMode !== 'internal'
      const witnesses = [guide.witnessStart && [guide.faceStart, guide.start], guide.witnessEnd && [guide.faceEnd, guide.end]]

      return (
        <Fragment key={index}>
          {witnesses.map((points, witnessIndex) => points && (
            <Line key={witnessIndex} name="dimension-witness"
              points={points.flatMap(point => { const { x, y } = toCanvasPoint(point); return [x, y] })}
              stroke="#64748b" strokeWidth={1} strokeScaleEnabled={false} opacity={0.5} />
          ))}
          <Line
            points={[start.x, start.y, end.x, end.y]}
            stroke="#64748b"
            strokeWidth={1}
            strokeScaleEnabled={false}
            dash={[4, 5]}
          />
          <Line
            points={[startTickA.x, startTickA.y, startTickB.x, startTickB.y]}
            stroke="#64748b"
            strokeWidth={1}
            strokeScaleEnabled={false}
            lineCap="round"
          />
          {showChevrons ? (
            <Line
              points={[
                startChevronA.x,
                startChevronA.y,
                startChevronPoint.x,
                startChevronPoint.y,
                startChevronB.x,
                startChevronB.y,
              ]}
              stroke="#64748b"
              strokeWidth={1}
              strokeScaleEnabled={false}
              lineCap="round"
              lineJoin="round"
            />
          ) : null}
          <Line
            points={[endTickA.x, endTickA.y, endTickB.x, endTickB.y]}
            stroke="#64748b"
            strokeWidth={1}
            strokeScaleEnabled={false}
            lineCap="round"
          />
          {showChevrons ? (
            <Line
              points={[
                endChevronA.x,
                endChevronA.y,
                endChevronPoint.x,
                endChevronPoint.y,
                endChevronB.x,
                endChevronB.y,
              ]}
              stroke="#64748b"
              strokeWidth={1}
              strokeScaleEnabled={false}
              lineCap="round"
              lineJoin="round"
            />
          ) : null}
          <Text
            x={offsetLabelPoint.x}
            y={offsetLabelPoint.y}
            width={measurementTextWidth}
            offsetX={measurementTextWidth / 2}
            offsetY={8 * finalTextScale}
            align="center"
            text={units.formatLength(guide.length)}
            fill="#475569"
            fontSize={12 * finalTextScale}
            fontStyle="bold"
            rotation={textRotation}
          />
        </Fragment>
      )
    }),
    [planDimensionGuides, viewport.scale, units],
  )
  const projectedRoofFootprints = useMemo(() => new Map(roofs
    .filter(roof => roof.type === 'lean-to' && roof.leanToProjection !== undefined)
    .map(roof => [roof.id, getLeanToPlanFootprint(roof, walls, wallTopology.rooms)])),
  [roofs, walls, wallTopology.rooms])
  const roofFootprints = [...roofs]
    .filter(roof => showingRoofs || roof.id === selectedRoofId)
    .sort((firstRoof, secondRoof) => {
      if (firstRoof.id === selectedRoofId) {
        return 1
      }

      if (secondRoof.id === selectedRoofId) {
        return -1
      }

      return 0
    })
    .map((sourceRoof) => {
    const roof = sourceRoof.type === 'bay' ? getBayRoofWithWallSupport(sourceRoof, walls) : sourceRoof
    const center = toCanvasPoint(roof.position)
    const outline = projectedRoofFootprints.get(roof.id) ?? roof
    const panelOffset = rotateVector({ x: outline.position.x - roof.position.x, y: outline.position.y - roof.position.y }, roof.rotation)
    const width = Math.max(outline.width, 0.3) * METERS_TO_PIXELS
    const depth = Math.max(outline.depth, 0.3) * METERS_TO_PIXELS
    const halfWidth = width / 2
    const halfDepth = depth / 2
    // A positive rotation about 3D Y maps to a negative rotation in plan XY.
    const planRotation = -roof.rotation
    const rotation = (planRotation * 180) / Math.PI
    const isSelectedRoof = roof.id === selectedRoofId
    const resolvedRoof = isSelectedRoof ? selectedRoofGeometry : undefined
    const toRoofGroupPoint = ([x, , z]: [number, number, number]) => {
      const dx = x - roof.position.x, dz = z - roof.position.y
      const c = Math.cos(planRotation), sin = Math.sin(planRotation)
      return [(dx * c + dz * sin) * METERS_TO_PIXELS, (-dx * sin + dz * c) * METERS_TO_PIXELS]
    }
    const handleRadius = Math.max(4, 7 / viewport.scale)
    const supportBounds = getRoofPlanSupportLocalBounds(roof)
    const cornerHandles: Array<{
      corner: RoofResizeCorner
      x: number
      y: number
    }> = [
      { corner: 'top-left', x: supportBounds.minX * METERS_TO_PIXELS, y: supportBounds.minY * METERS_TO_PIXELS },
      { corner: 'top-right', x: supportBounds.maxX * METERS_TO_PIXELS, y: supportBounds.minY * METERS_TO_PIXELS },
      { corner: 'bottom-right', x: supportBounds.maxX * METERS_TO_PIXELS, y: supportBounds.maxY * METERS_TO_PIXELS },
      { corner: 'bottom-left', x: supportBounds.minX * METERS_TO_PIXELS, y: supportBounds.maxY * METERS_TO_PIXELS },
    ]
    const beginResize = (
      corner: RoofResizeCorner,
      event: KonvaEventObject<DragEvent>,
    ) => {
      event.cancelBubble = true
      roofResizeDragRef.current = {
        corner,
        roof: {
          ...roof,
          position: { ...roof.position },
        },
      }
      setIsDraggingRoof(true)
      setHoverRoofPlacementPoint(null)
      onSelectRoof(roof.id)
      event.target.position({
        x: cornerHandles.find((handle) => handle.corner === corner)?.x ?? 0,
        y: cornerHandles.find((handle) => handle.corner === corner)?.y ?? 0,
      })
    }
    const resizeFromPointer = (event: KonvaEventObject<DragEvent>) => {
      event.cancelBubble = true
      const point = getPointerPoint(event)
      const dragState = roofResizeDragRef.current

      if (!point || !dragState || dragState.roof.id !== roof.id) {
        event.target.position({ x: 0, y: 0 })
        return
      }

      const startRoof = dragState.roof
      let snappedPoint = event.evt.ctrlKey || event.evt.shiftKey ? point : getClosestRoofAnchorPoint(
        point,
        roof.type === 'lean-to' ? roofAttachmentWalls :
          Array.from(wallTopology.renderedWallsById.values(), ({ wall }) => wall),
      )

      setHoverRoofPlacementPoint(snappedPoint)

      if (!snappedPoint) {
        event.target.position({ x: 0, y: 0 })
        return
      }

      const startSupportBounds = getRoofPlanSupportLocalBounds(startRoof)
      const cornerSign = {
        x:
          dragState.corner === 'top-right' ||
          dragState.corner === 'bottom-right'
            ? 1
            : -1,
        y:
          dragState.corner === 'bottom-left' ||
          dragState.corner === 'bottom-right'
            ? 1
            : -1,
      }
      const oppositeLocal = {
        x: cornerSign.x > 0 ? startSupportBounds.minX : startSupportBounds.maxX,
        y: cornerSign.y > 0 ? startSupportBounds.minY : startSupportBounds.maxY,
      }
      if (event.evt.shiftKey) {
        const activeLocal = {
          x: cornerSign.x > 0 ? startSupportBounds.maxX : startSupportBounds.minX,
          y: cornerSign.y > 0 ? startSupportBounds.maxY : startSupportBounds.minY,
        }
        const activeWorld = getRoofWorldPointFromLocal(startRoof, activeLocal)
        const resized = resizeObjectFromHandle({
          bounds: { minX: startSupportBounds.minX, maxX: startSupportBounds.maxX,
            minZ: startSupportBounds.minY, maxZ: startSupportBounds.maxY },
          handle: { x: cornerSign.x as -1 | 1, z: cornerSign.y as -1 | 1 },
          rotation: startRoof.rotation, scaleX: 1, scaleZ: 1,
          deltaX: point.x - activeWorld.x, deltaZ: point.y - activeWorld.y, minimumScale: 0.05, keepRatio: true,
        })
        const constrainedLocal = {
          x: oppositeLocal.x + (activeLocal.x - oppositeLocal.x) * resized.scaleX,
          y: oppositeLocal.y + (activeLocal.y - oppositeLocal.y) * resized.scaleZ,
        }
        snappedPoint = getRoofWorldPointFromLocal(startRoof, constrainedLocal)
      }
      const supportPoints = getRoofPlacementSupportPoints({
        points: [
          getRoofWorldPointFromLocal(startRoof, oppositeLocal),
          snappedPoint,
        ],
        roofType: startRoof.type,
        rotation: startRoof.rotation,
        walls: startRoof.type === 'lean-to' ? roofAttachmentWalls : walls,
      })
      const nextSupportBounds = getRoofSupportBounds(
        supportPoints,
        startRoof.rotation,
        startRoof.type === 'lean-to' && startRoof.leanToProjection !== undefined,
      )
      const nextBounds = startRoof.type === 'bay' ? nextSupportBounds : getRoofPlacementBounds({
        overhangEnd: Math.max(0, startRoof.overhangEnd ?? 0),
        overhangSide: Math.max(0, startRoof.overhangSide ?? 0),
        overhangSideNegative: Math.max(
          0,
          startRoof.overhangSideNegative ?? startRoof.overhangSide ?? 0,
        ),
        overhangSidePositive: Math.max(
          0,
          startRoof.overhangSidePositive ?? startRoof.overhangSide ?? 0,
        ),
        points: supportPoints,
        roofType: startRoof.type,
        rotation: startRoof.rotation,
      })

      if (!nextSupportBounds || !nextBounds) {
        event.target.position({ x: 0, y: 0 })
        return
      }

      onUpdateRoof(roof.id, {
        depth: nextBounds.depth,
        position: nextBounds.position,
        supportDepth: nextSupportBounds.depth,
        supportPosition: nextSupportBounds.position,
        supportWidth: nextSupportBounds.width,
        width: nextBounds.width,
      })
      const updatedSupportBounds = getRoofPlanSupportLocalBounds({
        ...startRoof,
        depth: nextBounds.depth,
        position: nextBounds.position,
        supportDepth: nextSupportBounds.depth,
        supportPosition: nextSupportBounds.position,
        supportWidth: nextSupportBounds.width,
        width: nextBounds.width,
      })
      event.target.position({
        x:
          (cornerSign.x > 0
            ? updatedSupportBounds.maxX
            : updatedSupportBounds.minX) * METERS_TO_PIXELS,
        y:
          (cornerSign.y > 0
            ? updatedSupportBounds.maxY
            : updatedSupportBounds.minY) * METERS_TO_PIXELS,
      })
    }
    const endResize = (event: KonvaEventObject<DragEvent>) => {
      event.cancelBubble = true
      roofResizeDragRef.current = null
      event.target.position({ x: 0, y: 0 })
      setIsDraggingRoof(false)
      setHoverRoofPlacementPoint(null)
    }

    const pickRoof = () => onSelectRoof(isSelectedRoof ? null : roof.id)
    const onRoofClick = (event: KonvaEventObject<MouseEvent>) => {
      event.cancelBubble = true
      if (event.evt.button === 0) pickRoof()
    }
    const bayPolygon = roof.type === 'bay' ? getBayRoofPolygon(roof).flatMap(p => toRoofGroupPoint(roofToWorld(roof, 0, [p.x, 0, p.y]))) : null
    return (
      <Group
        key={roof.id}
        name="roof-footprint"
        x={center.x}
        y={center.y}
        rotation={rotation}
        listening={showingRoofs && !isMeasuring}
        onClick={onRoofClick}
        onContextMenu={(event) => openContextMenu('roof', roof.id, event)}
        onTap={(event) => {
          event.cancelBubble = true
          pickRoof()
        }}
      >
        {bayPolygon ? <>
          <Line closed points={bayPolygon}
            fill="#dbeafe" opacity={0.82} stroke={isSelectedRoof ? '#2563eb' : '#475569'} strokeWidth={2} strokeScaleEnabled={false} />
          {buildBayRoofFaces(roof).map((face, index) => <Line key={index} closed
            points={face.flatMap((p) => toRoofGroupPoint(roofToWorld(roof, 0, p)))}
            stroke="#64748b" strokeWidth={1} strokeScaleEnabled={false} listening={false} />)}
        </> : <Rect
          x={panelOffset.x * METERS_TO_PIXELS - halfWidth}
          y={panelOffset.y * METERS_TO_PIXELS - halfDepth}
          width={width}
          height={depth}
          fill={roof.type === 'lean-to' ? '#dbeafe' : '#e2e8f0'}
          opacity={0.82}
          stroke={isSelectedRoof ? '#2563eb' : '#475569'}
          strokeWidth={isSelectedRoof ? 3 : 1.5} strokeScaleEnabled={false}
          dash={roof.type === 'lean-to' ? [10, 5] : undefined}
        />}
        {roof.type === 'hip' ? (
          <>
            <Line
              points={[-halfWidth, -halfDepth, 0, 0, halfWidth, -halfDepth]}
              stroke="#64748b"
              strokeWidth={1.25} strokeScaleEnabled={false}
              listening={false}
            />
            <Line
              points={[-halfWidth, halfDepth, 0, 0, halfWidth, halfDepth]}
              stroke="#64748b"
              strokeWidth={1.25} strokeScaleEnabled={false}
              listening={false}
            />
          </>
        ) : roof.type === 'up-and-over' ? (
          (() => {
            const input = roofJunctionInput(roof, activeFloor.id, 0)
            return buildRoofProfileFaces(roof, input.extents, input.support).map((face, index) =>
              <Line key={`profile-${index}`} name="gable-roof-profile" closed
                points={face.flatMap(p => toRoofGroupPoint(roofToWorld(roof, 0, p)))}
                listening={false} stroke="#64748b" strokeWidth={1.5} strokeScaleEnabled={false} />)
          })()
        ) : roof.type === 'lean-to' ? (
          <Line
            x={panelOffset.x * METERS_TO_PIXELS}
            y={panelOffset.y * METERS_TO_PIXELS}
            points={[-halfWidth, halfDepth, halfWidth, -halfDepth]}
            stroke="#64748b"
            strokeWidth={1.5} strokeScaleEnabled={false}
            listening={false}
          />
        ) : null}
        <Text
          x={panelOffset.x * METERS_TO_PIXELS - halfWidth}
          y={panelOffset.y * METERS_TO_PIXELS - 12 / viewport.scale}
          width={width}
          align="center"
          text={ROOF_TYPE_LABELS[roof.type]}
          fill="#0f172a"
          fontSize={11 / viewport.scale}
          fontStyle="bold"
          listening={false}
        />
        {resolvedRoof ? resolvedRoof.faces.map((face, index) => (
          <Line key={`junction-${index}`} points={face.flatMap(toRoofGroupPoint)} closed
            stroke="#2563eb" strokeWidth={1} strokeScaleEnabled={false} dash={[5, 4]}
            listening={false} />
        )) : null}
        {resolvedRoof && roof.type === 'up-and-over' ? (['A', 'B'] as const).map((label, index) => {
          const [x, y] = toRoofGroupPoint(roofToWorld(resolvedRoof.roof, resolvedRoof.elevation,
            [getGableRidgeX(resolvedRoof.roof, resolvedRoof.support), 0,
              index === 0 ? resolvedRoof.support.minY : resolvedRoof.support.maxY]))
          return <Text key={label} text={label} x={x + 8 / viewport.scale} y={y - 6 / viewport.scale}
            fill="#1d4ed8" fontStyle="bold" fontSize={14 / viewport.scale} listening={false} />
        }) : null}
        {isSelectedRoof && roof.type === 'up-and-over' && roof.asymmetricSides ? (['1', '2'] as const).map((label, index) =>
          <Text key={`side-${label}`} text={`Side ${label}`}
            x={(index === 0 ? supportBounds.minX : supportBounds.maxX) * METERS_TO_PIXELS - (index === 0 ? -8 : 48) / viewport.scale}
            y={18 / viewport.scale} fill="#1d4ed8" fontSize={12 / viewport.scale} listening={false} />) : null}
        {isSelectedRoof
          ? cornerHandles.map((handle) => (
              <Circle
                key={`${roof.id}-${handle.corner}`}
                x={handle.x}
                y={handle.y}
                radius={handleRadius}
                fill="#ffffff"
                stroke="#2563eb"
                strokeWidth={2} strokeScaleEnabled={false}
                draggable
                onDragStart={(event) => beginResize(handle.corner, event)}
                onDragMove={resizeFromPointer}
                onDragEnd={endResize}
              />
            ))
          : null}
      </Group>
    )
  })
  const roofPlacementBaseRotation =
    roofPlacementType === 'lean-to'
      ? getLeanToRotationFromSnappedWall(
          roofPlacementPoints,
          roofAttachmentWalls,
          roofAttachmentContext.rooms,
        )
      : roofPlacementType === 'flat' || roofPlacementType === 'up-and-over'
        ? getUpAndOverRotationFromPlacementPoints(roofPlacementPoints)
        : null
  const roofPlacementRotation = roofPlacementType === 'bay' ? bayPlacementLayout?.rotation ?? 0 :
    (roofPlacementBaseRotation ??
      getRoofPlacementRotation(
        roofPlacementType,
        roofPlacementDirection,
      )) +
    roofPlacementQuarterTurns * (Math.PI / 2)
  const roofPlacementSupportPoints = getRoofPlacementSupportPoints({
    points: roofPlacementPoints,
    roofType: roofPlacementType,
    rotation: roofPlacementRotation,
    walls: roofPlacementType === 'lean-to' ? roofAttachmentWalls : walls,
  })
  const roofPlacementSupportBounds = getRoofSupportBounds(
    roofPlacementSupportPoints,
    roofPlacementRotation,
    roofPlacementType === 'lean-to' && leanToProjection !== undefined,
  )
  const roofPlacementBounds = roofPlacementType === 'bay' ? bayPlacementLayout : getRoofPlacementBounds({
    overhangEnd: roofPlacementEndOverhang,
    overhangSide: roofPlacementSideOverhang,
    overhangSideNegative:
      roofPlacementType === 'up-and-over'
        ? roofPlacementSideNegativeOverhang
        : roofPlacementSideOverhang,
    overhangSidePositive:
      roofPlacementType === 'up-and-over'
        ? roofPlacementSidePositiveOverhang
        : roofPlacementSideOverhang,
    points: roofPlacementSupportPoints,
    roofType: roofPlacementType,
    rotation: roofPlacementRotation,
  })
  const roofPlacementRidgeRoof = useMemo<RoofStructure>(() => ({
        depth: roofPlacementBounds?.depth ?? 4,
        leanToProjection: roofPlacementType === 'lean-to' ? leanToProjection : undefined,
        bayRidgeLength: roofPlacementType === 'bay' ? roofPlacementBayRidgeLength : undefined,
        bayRoofStyle: roofPlacementType === 'bay' ? roofPlacementBayStyle : undefined,
        ...(roofPlacementType === 'up-and-over' ? roofPlacementRidgeSettings : {}),
        clipsGeometry: roofPlacementClipsGeometry,
        ...roofPlacementInteriorSkin,
        heightOffset: roofPlacementHeightOffset, fitSupportingWalls: roofPlacementFitSupportingWalls,
        thickness: roofPlacementThickness,
        id: '__roof-placement-preview__',
        overhangEnd: roofPlacementEndOverhang,
        overhangPitchDegrees: roofPlacementOverhangPitchDegrees,
        overhangSide: roofPlacementSideOverhang,
        overhangSideNegative: roofPlacementType === 'up-and-over'
          ? roofPlacementSideNegativeOverhang
          : roofPlacementSideOverhang,
        overhangSidePositive: roofPlacementType === 'up-and-over'
          ? roofPlacementSidePositiveOverhang
          : roofPlacementSideOverhang,
        pitchDegrees: roofPlacementPitchDegrees,
        position: roofPlacementBounds?.position ?? { x: 0, y: 0 },
        ridgeEndChamfer: roofPlacementType === 'up-and-over'
          ? roofPlacementRidgeEndChamfer
          : undefined,
        ridgeStartChamfer: roofPlacementType === 'up-and-over'
          ? roofPlacementRidgeStartChamfer
          : undefined,
        rotation: roofPlacementRotation,
        soffitColor: roofPlacementSoffitColor,
        supportDepth: roofPlacementSupportBounds?.depth ?? 4,
        supportPosition: roofPlacementSupportBounds?.position,
        supportWidth: roofPlacementSupportBounds?.width ?? 4,
        type: roofPlacementType,
        width: roofPlacementBounds?.width ?? 4,
        ...(bayPlacementRoof ?? {}),
  }), [
    bayPlacementRoof,
    leanToProjection,
    roofPlacementBayRidgeLength,
    roofPlacementBayStyle,
    roofPlacementBounds?.depth,
    roofPlacementBounds?.position.x,
    roofPlacementBounds?.position.y,
    roofPlacementBounds?.width,
    roofPlacementEndOverhang,
    roofPlacementOverhangPitchDegrees,
    roofPlacementPitchDegrees,
    roofPlacementThickness,
    roofPlacementClipsGeometry,
    roofPlacementHeightOffset,
    roofPlacementFitSupportingWalls,
    roofPlacementInteriorSkin,
    roofPlacementRidgeSettings,
    roofPlacementRidgeEndChamfer,
    roofPlacementRidgeStartChamfer,
    roofPlacementRotation,
    roofPlacementSideNegativeOverhang,
    roofPlacementSideOverhang,
    roofPlacementSidePositiveOverhang,
    roofPlacementSoffitColor,
    roofPlacementSupportBounds?.depth,
    roofPlacementSupportBounds?.position.x,
    roofPlacementSupportBounds?.position.y,
    roofPlacementSupportBounds?.width,
    roofPlacementType,
  ])
  const placementFootprint = useMemo(() => roofPlacementRidgeRoof.leanToProjection !== undefined && roofPlacementRidgeRoof.supportPosition
    ? getLeanToPlanFootprint(roofPlacementRidgeRoof, walls, wallTopology.rooms) : roofPlacementRidgeRoof,
  [roofPlacementRidgeRoof, walls, wallTopology.rooms])
  const roofPlacementPreview = roofPlacementBounds ? {
    center: toCanvasPoint(placementFootprint.position), depth: placementFootprint.depth * METERS_TO_PIXELS,
    width: placementFootprint.width * METERS_TO_PIXELS, rotation: (-roofPlacementRotation * 180) / Math.PI,
  } : null
  useEffect(() => {
    onRoofPlacementPreviewChange(isRoofMode && roofPlacementBounds && roofPlacementSupportBounds
      ? { floorId: activeFloor.id, roof: roofPlacementRidgeRoof } : null)
  }, [activeFloor.id, isRoofMode, !!roofPlacementBounds, !!roofPlacementSupportBounds,
    onRoofPlacementPreviewChange, roofPlacementRidgeRoof])
  useEffect(() => () => onRoofPlacementPreviewChange(null), [onRoofPlacementPreviewChange])
  const hasRoofPlacementBounds = Boolean(roofPlacementBounds)
  const roofPlacementCandidate = useMemo(() => isRoofMode && hasRoofPlacementBounds && roofPlacementType === 'up-and-over'
    ? resolveBuildingRoofs(floors.map(floor => floor.id === activeFloor.id
      ? { ...floor, roofs: [...(floor.roofs ?? []), roofPlacementRidgeRoof] } : floor))
      .find(candidate => candidate.roof.id === roofPlacementRidgeRoof.id)
    : undefined, [isRoofMode, hasRoofPlacementBounds, roofPlacementType, floors, activeFloor.id, roofPlacementRidgeRoof])
  const upAndOverRidgeIsHorizontal =
    roofPlacementType === 'up-and-over' &&
    Math.abs(Math.cos(roofPlacementRotation)) <
      Math.abs(Math.sin(roofPlacementRotation))
  const negativeSideOverhangLabel = upAndOverRidgeIsHorizontal
    ? 'Lower overhang'
    : 'Left overhang'
  const positiveSideOverhangLabel = upAndOverRidgeIsHorizontal
    ? 'Upper overhang'
    : 'Right overhang'
  const firstSideOverhangValue = upAndOverRidgeIsHorizontal
    ? roofPlacementSidePositiveOverhang
    : roofPlacementSideNegativeOverhang
  const secondSideOverhangValue = upAndOverRidgeIsHorizontal
    ? roofPlacementSideNegativeOverhang
    : roofPlacementSidePositiveOverhang
  const setFirstSideOverhang = upAndOverRidgeIsHorizontal
    ? setRoofPlacementSidePositiveOverhang
    : setRoofPlacementSideNegativeOverhang
  const setSecondSideOverhang = upAndOverRidgeIsHorizontal
    ? setRoofPlacementSideNegativeOverhang
    : setRoofPlacementSidePositiveOverhang
  const roofSnapAnchorsVisible = !selectedRoofId || isDraggingRoof
  // Grow gently with zoom while keeping a useful screen size at every scale.
  const roofSnapMarkerRadius = Math.min(12, 8 * Math.sqrt(Math.max(1, viewport.scale))) / viewport.scale
  const visibleRoofPlacementSnapPoints = Array.from(new Map(
    [...roofPlacementSnapPoints, ...roofPlacementPoints].map(point => [getRoofPlacementPointKey(point), point]),
  ).values())

  // A 3D selection can belong to another floor without moving the plan. Use
  // metadata already published by that visible 3D model, never load its floor.
  if (!transformPanelModels.length && selectedModelId) {
    const model = floors.flatMap(floor => floor.models).find(model => model.id === selectedModelId)
    const definition = model && modelsById.get(model.modelId)
    const asset = definition?.sourceUrl ? getModelAssetBounds(getModelAssetUrl(definition.sourceUrl, modelAssetVersion)) : undefined
    if (model && !model.bayWindow && definition && (!definition.sourceUrl || asset) &&
      ((!definition.wallMount && !definition.roofMount && !definition.isLight) || definition.wallMount === 'window')) {
      transformPanelModels.push({ model, bounds: getModelTransformBounds(definition, asset),
        baseHeight: definition.height, window: definition.wallMount === 'window' })
    }
  }
  const transformControls = transformPanelModels[0] ? (
        <ObjectTransformPanel key={transformPanelModels[0].model.id}
          values={getModelTransformValues(transformPanelModels[0].model, transformPanelModels[0].bounds, transformPanelModels[0].baseHeight)}
          window={transformPanelModels[0].window}
          wallMounted={modelsById.get(transformPanelModels[0].model.modelId)?.placement === 'wall-mounted'}
          disabled={isDraggingModel}
          side={viewport.x + transformPanelModels[0].model.position.x * METERS_TO_PIXELS * viewport.scale > size.width / 2 ? 'left' : 'right'}
          onCommit={(field, value) => {
            const transformPanelModel = transformPanelModels[0]
            if (!transformPanelModel) return
            const updates = updateModelTransformField(transformPanelModel.model, transformPanelModel.bounds, field, value, transformPanelModel.baseHeight)
            if (modelTransformPreviewRef) modelTransformPreviewRef.current = { modelId: transformPanelModel.model.id, updates, committed: true }
            onUpdateModel(transformPanelModel.model.id, updates)
          }} />
      ) : null

  return (
    <section className="editor-pane">
      {wallSpacing && <WallSpacingDialog currentGap={wallSpacing.clearGap} onApply={applyWallSpacing}
        onClose={() => setWallSpacingIds(null)} />}
      {assistantPanel}
      {typeof children !== 'function' ? transformControls : null}
      <div className="pane-header viewport-toolbar floorplan-toolbar" ref={floorplanMenuRef} aria-label="2D toolbar">
        <div className="render-options viewport-menu-anchor">
          <button type="button" className="viewport-icon-button" aria-label="Project menu" title="Project and 2D settings"
            aria-expanded={isRenderMenuOpen} aria-controls="floorplan-settings-menu"
            onClick={() => setIsRenderMenuOpen(value => !value)}><ToolbarIcon name="menu" /></button>
          {isRenderMenuOpen && <div id="floorplan-settings-menu" className="render-options-menu viewport-menu floorplan-settings-menu">
            {projectMenu?.(() => setIsRenderMenuOpen(false))}
            <div className="viewport-menu-heading">2D view</div>
            <p className="viewport-menu-description">{projectFileName} / {activeFloor.name}</p>
          {onGroundImageChange && !showingRoofs && <GroundImageControls key={activeFloor.id}
            image={activeFloor.groundImage} editing={groundImageEditing}
            maxSize={{ width: size.width * 0.65 / viewport.scale / METERS_TO_PIXELS,
              length: size.height * 0.65 / viewport.scale / METERS_TO_PIXELS }}
            center={{ x: (size.width / 2 - viewport.x) / viewport.scale / METERS_TO_PIXELS,
              y: (size.height / 2 - viewport.y) / viewport.scale / METERS_TO_PIXELS }}
            onChange={onGroundImageChange} onEditingChange={editing => {
              setGroundImageEditing(editing)
              if (editing) { setIsMeasuring(false); onShowImagesChange?.(true) }
              if (editing) { onSelectModel(null); onSelectRoof(null); onSelectWall(null); onSelectRoom(null); onExitAddWall(); onCancelModelPlacement() }
            }} />}
            <div className="viewport-menu-heading">Render settings</div>
                {onShowImagesChange && <label title="Show floor reference images in both 2D and 3D views">
                  <input type="checkbox" aria-label="Images" checked={showImages}
                    onChange={event => onShowImagesChange(event.target.checked)} />
                  Images
                </label>}
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.roomHighlights}
                    onChange={() => updateRenderOption('roomHighlights')}
                  />
                  Highlight rooms
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.roomAreas}
                    onChange={() => updateRenderOption('roomAreas')}
                  />
                  Room areas
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.floorAreaSummary}
                    onChange={() => updateRenderOption('floorAreaSummary')}
                  />
                  Floor area summary
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.externalDimensions}
                    onChange={() => updateRenderOption('externalDimensions')}
                  />
                  External dimensions
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.internalDimensions}
                    onChange={() => updateRenderOption('internalDimensions')}
                  />
                  Internal dimensions
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.snapToReferenceFloors}
                    onChange={() => updateRenderOption('snapToReferenceFloors')}
                  />
                  Snap to other floors
                </label>
          </div>}
        </div>
        <div className="viewport-toolbar-main">
          {onSelectFloor && <label className="viewport-floor-selector">
            <span>Floor</span>
            <PlanFloorSelect floors={floors} floorId={editingFloor.id} roofView={isRoofView} onChange={onSelectFloor} />
          </label>}
          {isRoofView && !isRoofMode && roofs.length > 1 && <label className="viewport-floor-selector">
            <span>Roof</span>
            <select aria-label="Select roof" value={selectedRoofId ?? ''} onChange={event => onSelectRoof(event.target.value || null)}>
              <option value="">Select roof</option>
              {roofs.map((roof, index) => <option key={roof.id} value={roof.id}>{index + 1} · {ROOF_TYPE_LABELS[roof.type]}</option>)}
            </select>
          </label>}
          <span className="viewport-caption" title={`${projectFileName} / ${isRoofMode ? 'Roof on' : 'Editing'} ${activeFloor.name}`}>
            {projectFileName.replace(/(?:\.house)?\.json$/i, '')} / {isRoofMode && activeFloor.id !== editingFloor.id ? `Roof on ${activeFloor.name}` : activeFloor.name}
          </span>
          <div className="viewport-button-group" role="group" aria-label="2D transform mode">
            {([['translate', 'move', 'Move'], ['rotate', 'rotate', 'Rotate'], ['scale', 'scale', 'Scale']] as const).map(([mode, icon, label]) =>
              <button key={mode} type="button" className="viewport-icon-button" aria-label={label} title={label}
                aria-pressed={!isMeasuring && transformMode === mode} onClick={() => { setIsMeasuring(false); setTransformMode(mode) }}><ToolbarIcon name={icon} /></button>)}
          </div>
          <button type="button" className="viewport-icon-button" aria-label="Ruler" title="Ruler: measure between two points (Ctrl: lock angle)"
            aria-pressed={isMeasuring} onClick={() => {
              if (!isMeasuring) {
                onStartMeasuring?.(); onExitAddWall(); onCancelModelPlacement()
                onSelectModel(null); onSelectWall(null); onSelectRoof(null); onSelectRoom(null)
                setGroundImageEditing(false); closeContextMenu(); closeWallMeasurementEdit(); resetDraftWall()
              }
              setIsMeasuring(value => !value)
            }}><ToolbarIcon name="ruler" /></button>
          <div className="zoom-controls" role="group" aria-label="2D zoom controls">
            <button type="button" className="viewport-icon-button" aria-label="Zoom out" title="Zoom out"
              onClick={() => zoomAtCenter(1 / ZOOM_STEP)}><ToolbarIcon name="minus" /></button>
            <button type="button" className="zoom-value" aria-label="Reset zoom" title="Reset zoom to 100%"
              onClick={() => zoomAroundPoint({ x: size.width / 2, y: size.height / 2 }, 1)}>{Math.round(viewport.scale * 100)}%</button>
            <button type="button" className="viewport-icon-button" aria-label="Zoom in" title="Zoom in"
              onClick={() => zoomAtCenter(ZOOM_STEP)}><ToolbarIcon name="plus" /></button>
          </div>
          <button type="button" className="viewport-icon-button" aria-label="Reset 2D camera" title="Reset 2D camera"
            onClick={() => {
              commitWheelZoom()
              if (planPreview?.floor.walls.length) { fitDraft(); return }
              const next = framePlan(modelCameraBounds([activeFloor], modelsById, showImages, navigationBounds), size, METERS_TO_PIXELS)
              stageRef.current?.position(next)
              stageRef.current?.scale({ x: next.scale, y: next.scale })
              setViewport(next)
            }}><ToolbarIcon name="frame" /></button>
          {editControls}
        </div>
      </div>
      {mountWall && !isDraggingWall && !placementModel && !groundImageEditing && !planPreview && <div className="floorplan-tool-hint floorplan-wall-hint">
        <span role="status">{pickingMount ? pickingMount.error ?? 'Choose a green snap point, or click an exterior wall to show its points.' : 'Drag the white endpoint towards a wall, or click it to show snap points.'}</span>
        {pickingMount && <button type="button" onClick={() => setMountPick(null)}>Cancel</button>}
      </div>}
      {isAddingWall && <div className="floorplan-tool-hint floorplan-wall-hint">
        <span role="status">{draftWall
          ? 'CTRL: fine movement / Start typing for manual input'
          : hoverWallStartGuide ? 'Click to start, or type a distance from the nearest wall' : 'Click to start wall'}</span>
        {draftWallStartGuide && !wallStartOffsetEdit && <button type="button" onClick={() =>
          setWallStartOffsetEdit({ guide: draftWallStartGuide, value: units.length(draftWallStartGuide.distance).toFixed(3) })}>
          Distance from nearest wall
        </button>}
      </div>}
      {isSplittingWall && <div className="floorplan-tool-hint floorplan-wall-hint">
        <button type="button" style={{ margin: '0 8px 0 0' }} onClick={onExitAddWall}>Exit split</button>
        <span role="status">{splitBlocker === 'opening'
          ? 'Choose a spot clear of the opening'
          : splitBlocker === 'end' ? 'Move further from the wall end'
          : wallSplitEdit && !typedSplit ? 'Enter a distance along this wall'
          : wallSplitEdit ? 'Press Enter to split the wall'
          : splitGuide ? 'Click to split, or type a distance and press Enter'
          : 'Hover over a wall to choose where to split'}</span>
      </div>}
      {isMeasuring && <div className="floorplan-tool-hint" role="status" style={{ maxWidth: 'calc(100% - 64px)' }}>
        Ruler: click start and end · Ctrl: 45° lock · Esc: exit
      </div>}

      <div
        ref={containerRef}
        className={`canvas-host${isMiddlePanning ? ' panning' : ''}${placementModel || isMeasuring || isSplittingWall || kitchenZones?.drawing ? ' placing-opening' : ''}`}
      >
        {walls.length === 0 && !activeFloor.floorFootprints?.length && activeFloor.models.length === 0 &&
          !activeFloor.roofs?.length && !draftWall && !showingRoofs && !placementModel && !planPreview && (
            <p className="floorplan-empty-hint">
              {isAddingWall
                ? 'Click a start point, then click an end point. Esc to stop.'
                : 'To draw walls, choose Add wall, then click a start and end point.'}
            </p>
          )}
        {isAddingWall && <button type="button" className="floorplan-stop-adding-walls" onClick={onStopAddingWalls ?? onExitAddWall}>
          Stop adding walls
        </button>}
        {placementModel ? (
          <div className="model-placement-hint" role="status">
            <strong>Place {placementModel.name}</strong>
            <span>
              {isFittedBayWindow(placementModel.windowDesign)
                ? bayPlacementWallId && !bayPlacementPreview ? 'Choose a bay front with two side walls and room for all three windows.'
                  : 'Click the front wall of an existing bay in 2D · Esc to cancel'
                : placementModel.roofMount === 'dormer'
                ? 'Hover over an up-and-over or hip roof, then click to install · Esc to cancel'
                : placementModel.placement === 'wall-mounted' ? 'Click the side of the wall you want to use · Esc to cancel'
                : placementModel.placement === 'ceiling-mounted' ? 'Click inside a room with a flat ceiling · Esc to cancel'
                : placementModel.placement === 'any-surface' ? 'Click the floor or a worktop. Use 3D to place on other surfaces.'
                : 'Hover over a wall, then click to install · Esc to cancel'}
            </span>
            <button type="button" onClick={onCancelModelPlacement}>Cancel</button>
          </div>
        ) : null}
        <Stage
          ref={stageRef}
          width={size.width}
          height={size.height}
          x={viewport.x}
          y={viewport.y}
          scaleX={viewport.scale}
          scaleY={viewport.scale}
          dragBoundFunc={(position) => {
            const pan = stagePanRef.current
            if (!pan) return constrainPlan({ ...position, scale: viewport.scale })

            previewPan(pan, position.x, position.y)
            // Keep Konva's logical stage fixed during the gesture. Moving the
            // already painted canvases avoids redrawing the full plan and hit
            // buffers for every pointer sample.
            return { x: pan.stageX, y: pan.stageY }
          }}
          draggable={
            !isMeasuring &&
            !isAddingWall &&
            !isSplittingWall &&
            !draftWall &&
            !isMiddlePanning &&
            !isDraggingModel &&
            !isDraggingRoof &&
            !isDraggingWall &&
            !placementModel &&
            !kitchenZones?.drawing
          }
          onPointerDown={handlePointerDown}
          onContextMenu={event => event.evt.preventDefault()}
          onPointerMove={handlePointerMove}
          onDragStart={(event) => {
            if (event.target !== event.target.getStage()) return
            const stage = stageRef.current
            if (!stage) return

            stagePanRef.current = {
              offsetX: 0,
              offsetY: 0,
              stageX: stage.x(),
              stageY: stage.y(),
            }
            containerRef.current?.classList.add('panning')
            setCompositorPanOffset(0, 0)
          }}
          onPointerUp={(event) => {
            if (event.evt.button === 1 || middlePanRef.current) {
              stopMiddlePan()
            }
          }}
          onDragEnd={(event) => {
            if (event.target === event.target.getStage() && stagePanRef.current) {
              commitCompositorPan(stagePanRef.current)
              stagePanRef.current = null
              return
            }
            syncViewportFromStage()
          }}
          onWheel={handleWheel}
          onPointerLeave={() => {
            if (middlePanRef.current) {
              stopMiddlePan()
            }

            setHoverAlignmentGuide(null)
            setWallSnapChoices([])
            setHoverRoofPlacementPoint(null)
            setModelPlacementPreview(null)
            setHoverWallSplit(null)

            if (!draftWall) {
              setHoverSnapTarget(null)
              setHoverWallStartGuide(null)
            }
          }}
        >
          <Layer>
            <Rect
              x={visibleBounds.left}
              y={visibleBounds.top}
              width={visibleBounds.right - visibleBounds.left}
              height={visibleBounds.bottom - visibleBounds.top}
              fill="#f8fafc"
            />
            {verticalGridLines.map((position) => (
              <Line
                key={`vertical-${position}`}
                points={[position, visibleBounds.top, position, visibleBounds.bottom]}
                stroke="#e2e8f0"
                strokeWidth={1} strokeScaleEnabled={false}
              />
            ))}
            {horizontalGridLines.map((position) => (
              <Line
                key={`horizontal-${position}`}
                points={[visibleBounds.left, position, visibleBounds.right, position]}
                stroke="#e2e8f0"
                strokeWidth={1} strokeScaleEnabled={false}
              />
            ))}
          </Layer>

          <Layer name="existing-plan-rooms" opacity={existingPlanOpacity}
            listening={!showingRoofs && !groundImageEditing && !markingKitchenAreas}>
            {activeFloor.floorFootprints?.map((ring, index) => (
              <Line key={`floor-boundary-${index}`} closed
                points={ring.flatMap(point => {
                  const canvasPoint = toCanvasPoint(point)
                  return [canvasPoint.x, canvasPoint.y]
                })}
                stroke="#64748b" strokeWidth={1.5} strokeScaleEnabled={false}
                dash={[6, 4]} listening={false} />
            ))}
            {roomHighlights}
          </Layer>

          {(showImages || importedPlan) && displayedGroundImage && !groundImageEditing && <GroundImageLayer key={`ground-${activeFloor.id}`}
            image={displayedGroundImage} editing={false} zoom={viewport.scale} opacityMultiplier={planPreview && !importedPlan ? existingPlanOpacity : 1}
            onChange={image => onGroundImageChange?.(image)} />}

          <Layer name="existing-plan-geometry" opacity={existingPlanOpacity}
            listening={!showingRoofs && !groundImageEditing && !markingKitchenAreas}>

            {referenceFloors.map(floor => <ReferenceFloorWalls key={floor.id} walls={floor.walls} />)}
            {stairsFromBelow}

            {renderedWalls.map((renderedWall) => {
              const polygon = (wallPlanPolygonsById.get(renderedWall.wall.id) ?? getWallPolygon(renderedWall)).flatMap((point) => {
                const canvasPoint = toCanvasPoint(point)
                return [canvasPoint.x, canvasPoint.y]
              })
              return (
                <Line
                  key={renderedWall.wall.id}
                  points={polygon}
                  closed
                  draggable={!isAddingWall && !isSplittingWall && !pickingMount}
                  fill={wallPlanPerimeters.length === 0 ? '#aab4bf' : 'rgba(0, 0, 0, 0)'}
                  stroke={wallPlanPerimeters.length === 0 ? '#334155' : undefined}
                  strokeWidth={1.5} strokeScaleEnabled={false}
                  lineJoin="miter"
                  onClick={(event) => {
                    if (isAddingWall || isSplittingWall || event.evt.button !== 0) return
                    if (pickMountHost(event, renderedWall.wall)) return
                    onSelectWall(
                      renderedWall.wall.id,
                      event.evt.ctrlKey || event.evt.metaKey,
                    )
                  }}
                  onContextMenu={event => {
                    const wall = renderedWall.wall
                    const point = getPointerPoint(event)
                    const offset = point && getProjectionOnSegment(point, wall.start, wall.end).t * getWallLength(wall)
                    const opening = offset !== null && wall.openings?.find(o => o.unfitted && Math.abs(o.center - offset) <= o.width / 2)
                    const near = point && (distance(point, wall.start) <= distance(point, wall.end) ? 'start' : 'end')
                    openContextMenu('wall', wall.id, event, onFillOpening && opening ? opening.id : undefined,
                      near && point && distance(point, wall[near]) <= Math.max(wall.thickness, 0.3) ? near : undefined)
                  }}
                  onTap={event => {
                    if (!isAddingWall && !isSplittingWall && !pickMountHost(event, renderedWall.wall)) onSelectWall(renderedWall.wall.id)
                  }}
                  onDragStart={(event) => {
                    event.cancelBubble = true
                    setHoverSnapTarget(null)
                    setHoverAlignmentGuide(null)
                    const pointerPoint = getPointerPoint(event)
                    const seedWallIds = selectedWallIds.includes(renderedWall.wall.id)
                      ? selectedWallIds
                      : [renderedWall.wall.id]
                    const exteriorIds = new Set(walls.filter(wall => wall.kind === 'external' && seedWallIds.includes(wall.id)).map(wall => wall.id))
                    const mountedEndpoints = new Set<string>()
                    if (exteriorIds.size) {
                      for (const { targetWallId, attachedEndpoint } of buildWallGraph(walls).sideAttachments) {
                        if (exteriorIds.has(targetWallId) && walls.some(wall => wall.id === attachedEndpoint.wallId && wall.kind === 'internal')) {
                          mountedEndpoints.add(`${attachedEndpoint.wallId}:${attachedEndpoint.endpoint}`)
                        }
                      }
                    }
                    const wallIds = getConnectedWallDragIds(walls, seedWallIds, mountedEndpoints)
                    const startWalls = Object.fromEntries(
                      wallIds.flatMap((wallId) => {
                        const wall = walls.find(
                          (candidateWall) => candidateWall.id === wallId,
                        )

                        return wall
                          ? [[
                              wallId,
                              {
                                start: { ...wall.start },
                                end: { ...wall.end },
                              },
                            ]]
                          : []
                      }),
                    )
                    wallDragRef.current = pointerPoint
                      ? {
                          type: 'wall',
                          wallId: renderedWall.wall.id,
                          wallIds,
                          pendingWalls: startWalls,
                          seedWallIds,
                          mountedEndpoints,
                          startPointer: pointerPoint,
                          startWall: {
                            start: { ...renderedWall.wall.start },
                            end: { ...renderedWall.wall.end },
                          },
                          startWalls,
                        }
                      : null
                    setWallDragPreview(
                      pointerPoint
                        ? {
                            walls: startWalls,
                          }
                        : null,
                    )
                    setIsDraggingWall(true)
                    if (!selectedWallIds.includes(renderedWall.wall.id)) {
                      onSelectWall(renderedWall.wall.id)
                    }
                  }}
                  onDragMove={(event) => {
                    event.cancelBubble = true
                    const dragState = wallDragRef.current
                    const pointerPoint = getPointerPoint(event)

                    if (
                      !dragState ||
                      dragState.type !== 'wall' ||
                      dragState.wallId !== renderedWall.wall.id ||
                      !pointerPoint
                    ) {
                      event.target.position({ x: 0, y: 0 })
                      return
                    }

                    const rawDelta = {
                      x: pointerPoint.x - dragState.startPointer.x,
                      y: pointerPoint.y - dragState.startPointer.y,
                    }
                    const steppedDelta = getWallDragDelta(rawDelta, event.evt, MODEL_TRANSLATION_STEP_METERS)
                    const seedWalls = dragState.seedWallIds.flatMap((wallId) => {
                      const startWall = dragState.startWalls[wallId]

                      return startWall ? [{ id: wallId, ...startWall }] : []
                    })
                    const referenceSnap = renderOptions.snapToReferenceFloors && !event.evt.ctrlKey && !event.evt.shiftKey
                      ? snapWallTranslationToReferences(seedWalls, steppedDelta, referenceWalls,
                          Math.min(CONNECTION_SNAP_METERS, Math.max(MODEL_TRANSLATION_STEP_METERS / 2, 10 / (METERS_TO_PIXELS * viewport.scale))))
                      : null
                    const delta = referenceSnap?.delta ?? steppedDelta
                    setHoverAlignmentGuide(referenceSnap ? {
                      axis: 'x', endpoint: referenceSnap.reference.start, projection: referenceSnap.reference.end,
                      distance: referenceSnap.distance, crossDistance: 0,
                    } : null)
                    setHoverSnapTarget(referenceSnap ? { kind: 'junction', point: referenceSnap.point } : null)
                    const nextWalls = getWallTranslationUpdates(
                      dragState.wallIds, dragState.startWalls, seedWalls, delta, pointTouchesWall, dragState.mountedEndpoints,
                    )
                    const nextWall = nextWalls[dragState.wallId]

                    if (
                      !nextWall ||
                      !wallUpdatesRespectMinimumJoinAngles(nextWalls)
                    ) {
                      setHoverSnapTarget(null)
                      setHoverAlignmentGuide(null)
                      event.target.position({ x: 0, y: 0 })
                      return
                    }

                    dragState.pendingWall = nextWall
                    dragState.pendingWalls = nextWalls
                    event.target.position({ x: 0, y: 0 })
                    scheduleWallDragPreview({
                      walls: nextWalls,
                    })
                  }}
                  onDragEnd={(event) => {
                    event.cancelBubble = true
                    const dragState = wallDragRef.current

                    if (
                      dragState?.type === 'wall' &&
                      dragState.pendingWalls &&
                      wallUpdatesRespectMinimumJoinAngles(dragState.pendingWalls)
                    ) {
                      onUpdateWalls(
                        Object.entries(dragState.pendingWalls).map(
                          ([wallId, updates]) => ({ wallId, updates }),
                        ),
                      )
                    }

                    wallDragRef.current = null
                    setHoverSnapTarget(null)
                    setHoverAlignmentGuide(null)
                    event.target.position({ x: 0, y: 0 })
                    if (wallDragPreviewFrameRef.current !== null) {
                      window.cancelAnimationFrame(wallDragPreviewFrameRef.current)
                      wallDragPreviewFrameRef.current = null
                    }
                    pendingWallDragPreviewRef.current = null
                    setWallDragPreview(null)
                    setIsDraggingWall(false)
                  }}
                />
              )
            })}

            {wallPlanPerimeters.map((perimeter, index) => (
              <WallPerimeterShape key={`${perimeter.componentId}:${index}`} perimeter={perimeter} />
            ))}

            {renderedWalls.filter(({ wall }) =>
              wall.id === selectedWallId || selectedWallIds.includes(wall.id),
            ).map((renderedWall) => (
              <Line
                key={`${renderedWall.wall.id}-selection`}
                name="selected-wall-outline"
                points={(wallPlanPolygonsById.get(renderedWall.wall.id) ?? getWallPolygon(renderedWall)).flatMap((point) => {
                  const canvasPoint = toCanvasPoint(point)
                  return [canvasPoint.x, canvasPoint.y]
                })}
                closed
                fill="rgba(37, 99, 235, 0.12)"
                stroke="#2563eb"
                strokeWidth={2.5} strokeScaleEnabled={false}
                listening={false}
              />
            ))}

            {renderedWalls.flatMap((renderedWall) => {
              const isSelectedWall =
                renderedWall.wall.id === selectedWallId ||
                selectedWallIds.includes(renderedWall.wall.id)

              if (!isSelectedWall || isAddingWall || isSplittingWall) {
                return []
              }

              return (['start', 'end'] as const).map((endpoint) => {
                const point = toCanvasPoint(renderedWall.wall[endpoint])

                return (
                  <Circle
                    key={`${renderedWall.wall.id}-${endpoint}-handle`}
                    name={`wall-${endpoint}-handle`}
                    onContextMenu={event => openContextMenu('wall', renderedWall.wall.id, event, undefined, endpoint)}
                    onClick={event => {
                      if (event.evt.button === 0 && mountWall?.id === renderedWall.wall.id) {
                        event.cancelBubble = true
                        setMountPick({ wallId: mountWall.id, endpoint })
                      }
                    }}
                    onTap={event => {
                      if (mountWall?.id === renderedWall.wall.id) {
                        event.cancelBubble = true
                        setMountPick({ wallId: mountWall.id, endpoint })
                      }
                    }}
                    x={point.x}
                    y={point.y}
                    radius={7 / viewport.scale}
                    fill="#ffffff"
                    stroke="#2563eb"
                    strokeWidth={2}
                    strokeScaleEnabled={false}
                    draggable
                    onDragStart={(event) => {
                      event.cancelBubble = true
                      setMountPick(null)
                      setWallSnapChoices([])
                      setHoverSnapTarget(null)
                      setHoverAlignmentGuide(null)
                      const pointerPoint = getPointerPoint(event)
                      wallDragRef.current = pointerPoint
                        ? {
                            type: 'endpoint',
                            endpoint,
                            wallId: renderedWall.wall.id,
                            pendingWall: {
                              start: { ...renderedWall.wall.start },
                              end: { ...renderedWall.wall.end },
                            },
                            startWall: {
                              start: { ...renderedWall.wall.start },
                              end: { ...renderedWall.wall.end },
                            },
                          }
                        : null
                      setWallDragPreview(
                        pointerPoint
                          ? {
                              walls: {
                                [renderedWall.wall.id]: {
                                  start: { ...renderedWall.wall.start },
                                  end: { ...renderedWall.wall.end },
                                },
                              },
                            }
                          : null,
                      )
                      setIsDraggingWall(true)
                    }}
                    onDragMove={(event) => {
                      event.cancelBubble = true
                      const dragState = wallDragRef.current

                      if (
                        !dragState ||
                        dragState.type !== 'endpoint' ||
                        dragState.wallId !== renderedWall.wall.id ||
                        dragState.endpoint !== endpoint
                      ) {
                        event.target.position(point)
                        return
                      }

                      const rawPoint = toPlanPoint(event.target.position())
                      const oppositeEndpoint =
                        endpoint === 'start'
                          ? dragState.startWall.end
                          : dragState.startWall.start
                      const pointer = getPointerPoint(event) ?? rawPoint
                      if (mountWall?.id === dragState.wallId && !event.evt.ctrlKey && !event.evt.shiftKey) {
                        const choices = partitionMounts(oppositeEndpoint, mountWall.thickness, exteriorEnds, pointer, mountReach).map(target => {
                          const changes = mountPartition(mountWall, endpoint, target, walls)
                          const nextWalls = Object.fromEntries(changes.map(change => [change.wallId, change.updates]))
                          return { target: { ...target, blocked: !wallUpdatesRespectMinimumJoinAngles(nextWalls) }, changes, nextWalls }
                        })
                        const targets = choices.map(choice => choice.target)
                        setWallSnapChoices(targets)
                        const hit = closestPartitionMount(targets, pointer)
                        const choice = choices.find(candidate => candidate.target === hit)
                        if (choice) {
                          if (choice.target.blocked) {
                            setHoverSnapTarget(null)
                            setHoverAlignmentGuide(null)
                            event.target.position(point)
                            return
                          }
                          dragState.mountUpdates = choice.changes
                          dragState.pendingWall = choice.nextWalls[mountWall.id]
                          setHoverSnapTarget({ point: choice.target.point, kind: 'endpoint', label: choice.target.label })
                          setHoverAlignmentGuide(null)
                          event.target.position(toCanvasPoint(choice.target.point))
                          scheduleWallDragPreview({ walls: choice.nextWalls })
                          return
                        }
                      } else {
                        setWallSnapChoices([])
                      }
                      const lockedPoint = event.evt.ctrlKey && !event.evt.shiftKey
                        ? rawPoint
                        : snapToWallDirection(oppositeEndpoint, rawPoint)
                      const alignmentGuide = event.evt.ctrlKey || event.evt.shiftKey
                        ? null
                        : getClosestDirectionalAlignmentGuide({
                            directionEnd: lockedPoint,
                            directionStart: oppositeEndpoint,
                            point: lockedPoint,
                            walls: [
                              ...activeFloor.walls.filter(wall => wall.id !== renderedWall.wall.id),
                              ...(renderOptions.snapToReferenceFloors ? referenceWalls : []),
                            ],
                          })
                      const alignedPoint = applyAlignmentGuide(
                        lockedPoint,
                        alignmentGuide,
                      )
                      const snapTarget = event.evt.ctrlKey || event.evt.shiftKey
                        ? null
                        : getWallEndpointDirectionalSnapTarget(
                            alignedPoint,
                            alignedPoint,
                            renderedWall.wall,
                            endpoint,
                            oppositeEndpoint,
                          )
                      const nextPoint =
                        snapTarget?.point ?? alignedPoint
                      const nextWall = {
                        start:
                          endpoint === 'start'
                            ? nextPoint
                            : dragState.startWall.start,
                        end:
                          endpoint === 'end' ? nextPoint : dragState.startWall.end,
                      }

                      if (
                        !wallUpdateRespectsMinimumJoinAngles(
                          dragState.wallId,
                          nextWall,
                        )
                      ) {
                        setHoverSnapTarget(null)
                        setHoverAlignmentGuide(null)
                        event.target.position(
                          toCanvasPoint(renderedWall.wall[endpoint]),
                        )
                        return
                      }

                      setHoverSnapTarget(snapTarget)
                      setHoverAlignmentGuide(alignmentGuide)
                      dragState.mountUpdates = undefined
                      dragState.pendingWall = nextWall
                      event.target.position(toCanvasPoint(nextPoint))
                      scheduleWallDragPreview({
                        walls: {
                          [dragState.wallId]: nextWall,
                        },
                      })
                    }}
                    onDragEnd={(event) => {
                      event.cancelBubble = true
                      const dragState = wallDragRef.current

                      setMountPick(null)
                      setWallSnapChoices([])
                      if (dragState?.type === 'endpoint' && dragState.mountUpdates) {
                        onUpdateWalls(dragState.mountUpdates, { separateHistory: true })
                      } else if (dragState?.type === 'endpoint' && dragState.pendingWall) {
                        onUpdateWall(dragState.wallId, dragState.pendingWall)
                      }

                      wallDragRef.current = null
                      setHoverSnapTarget(null)
                      setHoverAlignmentGuide(null)
                      if (wallDragPreviewFrameRef.current !== null) {
                        window.cancelAnimationFrame(wallDragPreviewFrameRef.current)
                        wallDragPreviewFrameRef.current = null
                      }
                      pendingWallDragPreviewRef.current = null
                      setWallDragPreview(null)
                      setIsDraggingWall(false)
                    }}
                  />
                )
              })
            })}

            {wallOpeningMarkers}

            {modelFootprints}
            {roomLabels}
            {stairwellGuardrails}
            {(pickingMount ? mounts : wallSnapChoices).map((mount: WallSnapChoice, index) => {
              const { x, y } = toCanvasPoint(mount.point)
              const isActive = hoverSnapTarget?.label === mount.label && pointsMatch(hoverSnapTarget.point, mount.point)
              const isCentre = mount.label === 'Centre'
              return <Group key={index} x={x} y={y} listening={!!pickingMount} opacity={mount.blocked ? 0.35 : 1}>
                <Circle name={pickingMount ? 'partition-mount' : 'wall-snap-choice'} radius={(isActive ? 4 : 3) / viewport.scale}
                  fill={isCentre ? '#064e3b' : '#16a34a'} stroke="white" strokeWidth={1} strokeScaleEnabled={false}
                  onMouseEnter={() => setHoverSnapTarget({ point: mount.point, kind: 'endpoint', label: mount.label })}
                  onMouseLeave={() => setHoverSnapTarget(null)}
                  onClick={event => { event.cancelBubble = true; if (event.evt.button === 0) attachAtMount(mount) }}
                  onTap={event => { event.cancelBubble = true; attachAtMount(mount) }} />
                {!isActive && <Text name="wall-snap-choice-label" text={mount.label} listening={false}
                  x={(isCentre ? -36 : 6) / viewport.scale} width={44 / viewport.scale}
                  y={(isCentre || index % 2 ? -13 : 4) / viewport.scale}
                  fontSize={10 / viewport.scale} fontStyle="bold" fill="#15803d" />}
              </Group>
            })}

            {placementModel && modelPlacementPreview ? (() => {
              const attachment = modelPlacementPreview.wallAttachment
              if (isFittedBayWindow(placementModel.windowDesign)) {
                return bayPlacementPreview?.map(({ face, design, position, rotation, wallAttachment }) => {
                  const host = activeFloor.walls.find(wall => wall.id === wallAttachment.wallId)
                  const inset = host ? host.thickness / 2 - WINDOW_WALL_FACE_INSET_METERS - design.depth / 2 : 0
                  const center = toCanvasPoint({ x: position.x - Math.sin(rotation) * inset, y: position.y + Math.cos(rotation) * inset })
                  const width = design.width * METERS_TO_PIXELS
                  return <Line key={face} name="fitted-bay-window-preview" listening={false} x={center.x} y={center.y}
                    points={[-width / 2, 0, width / 2, 0]} rotation={rotation * 180 / Math.PI}
                    stroke="#0284c7" strokeWidth={5} strokeScaleEnabled={false} />
                })
              }
              const wall = attachment && activeFloor.walls.find(wall => wall.id === attachment.wallId)
              const center = toCanvasPoint(placementModel.placement === 'wall-mounted' && wall && attachment
                ? getWallMountedObjectDisplayPoint(wall, attachment, -placementModel.depth / 2)
                : modelPlacementPreview.position)
              const width = Math.max(placementModel.width, 0.2) * METERS_TO_PIXELS
              const depth = Math.max(placementModel.depth, placementModel.wallMount === 'window' ? 0.001 : 0.16) * METERS_TO_PIXELS

              return (
                <Group
                  x={center.x}
                  y={center.y}
                  rotation={(modelPlacementPreview.rotation * 180) / Math.PI}
                  listening={false}
                >
                  {isPlanDoor(placementModel) ? <DoorPlanSymbol
                    width={(placementModel.openingWidth ?? placementModel.width) * METERS_TO_PIXELS}
                    wallThickness={(activeFloor.walls.find(wall => wall.id === modelPlacementPreview.wallAttachment?.wallId)?.thickness ?? 0.13) * METERS_TO_PIXELS}
                    leafCount={getDoorLeafCount(placementModel)} garage={!!placementModel.doorDesign?.garage}
                    design={placementModel.doorDesign} bifold={!!placementModel.windowDesign?.bifold} selected /> : <><Rect
                    x={-width / 2}
                    y={placementModel.roofMount === 'dormer' ? -depth : -depth / 2}
                    width={width}
                    height={depth}
                    fill="#38bdf8"
                    opacity={0.42}
                    stroke="#0369a1"
                    strokeWidth={2} strokeScaleEnabled={false}
                    dash={[8, 5]}
                    cornerRadius={placementModel.wallMount === 'window' ? 0 : 3 / viewport.scale}
                  />
                  <Line
                    points={[-width / 2, 0, width / 2, 0]}
                    stroke="#0284c7"
                    strokeWidth={placementModel.wallMount === 'window' ? 1 : 4} strokeScaleEnabled={false}
                  />
                  </>}
                </Group>
              )
            })() : null}

            {!markingKitchenAreas && <Group name="dimension-rulers" listening={false}>{dimensionRulers}</Group>}

            {startGuideDisplay && <Group name={splitGuide ? 'wall-split-guide' : 'wall-start-guide'} listening={false}>
              {splitGuide && <Line points={[-1, 1].flatMap(sign => {
                const reach = (splitGuide.hostHalfThickness + .04) * sign
                const point = toCanvasPoint({ x: splitGuide.point.x + splitGuide.normal.x * reach, y: splitGuide.point.y + splitGuide.normal.y * reach })
                return [point.x, point.y]
              })} stroke={rulerColour} strokeWidth={2} strokeScaleEnabled={false} />}
              {rulerDistance > 0 && <Arrow
                points={[startGuideDisplay.reference.x, startGuideDisplay.reference.y, startGuideDisplay.end.x, startGuideDisplay.end.y]}
                stroke={rulerColour} fill={rulerColour} strokeWidth={1.5} strokeScaleEnabled={false}
                pointerAtBeginning pointerLength={Math.min(6 / viewport.scale, rulerDistance * METERS_TO_PIXELS / 3)}
                pointerWidth={5 / viewport.scale}
              />}
              {!wallStartOffsetEdit && <Group x={startGuideDisplay.label.x} y={startGuideDisplay.label.y}
                scaleX={1 / viewport.scale} scaleY={1 / viewport.scale}>
                <Rect x={-33} y={-10} width={66} height={20} cornerRadius={4} fill="#eff6ff" stroke="#bfdbfe" />
                <Text x={-33} y={-6} width={66} align="center" fontSize={12} fontStyle="bold"
                  text={units.formatLength(rulerDistance)} fill={rulerColour} />
              </Group>}
            </Group>}

            {measurementWall ? (
              <Line
                points={[
                  toCanvasPoint(measurementWall.start).x,
                  toCanvasPoint(measurementWall.start).y,
                  toCanvasPoint(measurementWall.end).x,
                  toCanvasPoint(measurementWall.end).y,
                ]}
                stroke={draftWall ? '#248cff' : '#2563eb'}
                strokeWidth={0.3 * METERS_TO_PIXELS}
                dash={draftWall ? undefined : [10, 8]}
                lineCap="butt"
              />
            ) : null}

            {angleWidget && measurementAnchor ? (
              <>
                <Line
                  points={[
                    toCanvasPoint(measurementAnchor).x,
                    toCanvasPoint(measurementAnchor).y,
                    toCanvasPoint(angleWidget.baselineEnd).x,
                    toCanvasPoint(angleWidget.baselineEnd).y,
                  ]}
                  stroke="#f97316"
                  strokeWidth={1.25} strokeScaleEnabled={false}
                  dash={[4, 4]}
                />
                <Line
                  points={angleWidget.arcPoints}
                  stroke="#f97316"
                  strokeWidth={2} strokeScaleEnabled={false}
                />
                <Circle
                  x={toCanvasPoint(measurementAnchor).x}
                  y={toCanvasPoint(measurementAnchor).y}
                  radius={4}
                  fill="#ffffff"
                  stroke="#f97316"
                  strokeWidth={2} strokeScaleEnabled={false}
                />
                <Rect
                  x={toCanvasPoint(angleWidget.labelPoint).x - 22}
                  y={toCanvasPoint(angleWidget.labelPoint).y - 12}
                  width={44}
                  height={24}
                  fill="#ffffff"
                  stroke="#fed7aa"
                  strokeWidth={1} strokeScaleEnabled={false}
                  cornerRadius={4}
                  shadowColor="#0f172a"
                  shadowOpacity={0.1}
                  shadowBlur={6}
                  shadowOffsetY={2}
                />
                <Text
                  x={toCanvasPoint(angleWidget.labelPoint).x - 20}
                  y={toCanvasPoint(angleWidget.labelPoint).y - 7}
                  width={40}
                  align="center"
                  text={angleWidget.label}
                  fill="#c2410c"
                  fontSize={12}
                  fontStyle="bold"
                />
              </>
            ) : null}

            {draftWallLength !== null && draftWallMidpoint ? (
              <>
                <Rect
                  x={draftWallMidpoint.x + 10}
                  y={draftWallMidpoint.y - 27}
                  width={76}
                  height={24}
                  fill="#ffffff"
                  stroke="#bfdbfe"
                  strokeWidth={1} strokeScaleEnabled={false}
                  cornerRadius={4}
                  shadowColor="#0f172a"
                  shadowOpacity={0.12}
                  shadowBlur={8}
                  shadowOffsetY={2}
                />
                <Text
                  x={draftWallMidpoint.x + 18}
                  y={draftWallMidpoint.y - 21}
                  width={60}
                  align="center"
                  text={units.formatLength(draftWallLength)}
                  fill="#1d4ed8"
                  fontSize={13}
                  fontStyle="bold"
                />
              </>
            ) : null}

            {hoverAlignmentGuide ? (
              <Line
                points={[
                  toCanvasPoint(hoverAlignmentGuide.endpoint).x,
                  toCanvasPoint(hoverAlignmentGuide.endpoint).y,
                  toCanvasPoint(hoverAlignmentGuide.projection).x,
                  toCanvasPoint(hoverAlignmentGuide.projection).y,
                ]}
                stroke="#16a34a"
                strokeWidth={1.5} strokeScaleEnabled={false}
                dash={[5, 6]}
              />
            ) : null}

            {hoverSnapTarget ? (
              <>
                {[
                  [-1, -1],
                  [1, -1],
                  [1, 1],
                  [-1, 1],
                ].map(([xDirection, yDirection]) => {
                  const snapPoint = toCanvasPoint(hoverSnapTarget.point)
                  const markerColor =
                    hoverSnapTarget.label || hoverSnapTarget.kind === 'endpoint'
                      ? '#16a34a'
                      : '#f97316'

                  return (
                    <Line
                      key={`${xDirection}-${yDirection}`}
                      points={[
                        snapPoint.x + xDirection * SNAP_MARKER_INNER_RADIUS / snapMarkerScale,
                        snapPoint.y + yDirection * SNAP_MARKER_INNER_RADIUS / snapMarkerScale,
                        snapPoint.x + xDirection * SNAP_MARKER_OUTER_RADIUS / snapMarkerScale,
                        snapPoint.y + yDirection * SNAP_MARKER_OUTER_RADIUS / snapMarkerScale,
                      ]}
                      stroke={markerColor}
                      strokeWidth={2} strokeScaleEnabled={false}
                      lineCap="round"
                      listening={false}
                    />
                  )
                })}
                {hoverSnapTarget.label ? (
                  <Text
                    name="active-wall-snap-label"
                    x={toCanvasPoint(hoverSnapTarget.point).x - 24 / snapMarkerScale}
                    y={toCanvasPoint(hoverSnapTarget.point).y - 23 / snapMarkerScale}
                    width={48 / snapMarkerScale}
                    align="center"
                    text={hoverSnapTarget.label}
                    fill="#15803d"
                    fontSize={10 / snapMarkerScale}
                    fontStyle="bold"
                    listening={false}
                  />
                ) : null}
              </>
            ) : null}

            {placementModel ? (
              <Rect
                x={visibleBounds.left}
                y={visibleBounds.top}
                width={visibleBounds.right - visibleBounds.left}
                height={visibleBounds.bottom - visibleBounds.top}
                fill="rgba(0, 0, 0, 0.001)"
              />
            ) : null}
            {kitchenArea && !showingRoofs && !groundImageEditing && <KitchenAreaMarks area={kitchenArea} view={visibleBounds}
              key={`${kitchenArea.roomId}:${kitchenArea.marking}:${kitchenArea.active}`} />}
          </Layer>
          {isRoofMode ? (
            <Layer>
              {selectedRoofId ? null : roofFootprints}
              {roofSnapAnchorsVisible ? <Group listening={false}>
                {Array.from(new Set(roofPlacementPoints.map(point => point.x))).map(x => {
                  const active = hoverRoofPlacementPoint && Math.abs(hoverRoofPlacementPoint.x - x) < 1e-6
                  return <Line key={`roof-guide-x-${x}`} name="roof-placement-guide-vertical"
                    points={[x * METERS_TO_PIXELS, visibleBounds.top, x * METERS_TO_PIXELS, visibleBounds.bottom]}
                    stroke="#248cff" opacity={active ? 0.9 : 0.45} strokeWidth={active ? 1.5 : 1} strokeScaleEnabled={false}
                    dash={active ? undefined : [6, 5]} />
                })}
                {Array.from(new Set(roofPlacementPoints.map(point => point.y))).map(y => {
                  const active = hoverRoofPlacementPoint && Math.abs(hoverRoofPlacementPoint.y - y) < 1e-6
                  return <Line key={`roof-guide-y-${y}`} name="roof-placement-guide-horizontal"
                    points={[visibleBounds.left, y * METERS_TO_PIXELS, visibleBounds.right, y * METERS_TO_PIXELS]}
                    stroke="#248cff" opacity={active ? 0.9 : 0.45} strokeWidth={active ? 1.5 : 1} strokeScaleEnabled={false}
                    dash={active ? undefined : [6, 5]} />
                })}
              </Group> : null}
              {bayPlacementRoof && bayPlacementGeometry ? <Group listening={false}>
                {buildBayRoofFaces(bayPlacementGeometry).map((face, index) => <Line key={index} closed
                  points={face.flatMap((p) => { const [x, , y] = roofToWorld(bayPlacementRoof, 0, p); const c = toCanvasPoint({ x, y }); return [c.x, c.y] })}
                  fill="#bfdbfe" opacity={0.6} stroke="#2563eb" strokeWidth={1.5} strokeScaleEnabled={false} />)}
              </Group> : roofPlacementPreview ? (
                <Group
                  x={roofPlacementPreview.center.x}
                  y={roofPlacementPreview.center.y}
                  rotation={roofPlacementPreview.rotation}
                  listening={false}
                >
                  <Rect
                    x={-roofPlacementPreview.width / 2}
                    y={-roofPlacementPreview.depth / 2}
                    width={roofPlacementPreview.width}
                    height={roofPlacementPreview.depth}
                    fill="#bfdbfe"
                    opacity={0.22}
                    stroke="#2563eb"
                    strokeWidth={2} strokeScaleEnabled={false}
                    dash={[10, 6]}
                  />
                  {roofPlacementType === 'up-and-over' ? (() => {
                    const input = roofJunctionInput(roofPlacementRidgeRoof, activeFloor.id, 0)
                    const toGroup = (p: [number, number, number]) => {
                      const [x, , z] = roofToWorld(roofPlacementRidgeRoof, 0, p)
                      const dx = x - roofPlacementRidgeRoof.position.x, dz = z - roofPlacementRidgeRoof.position.y
                      const c = Math.cos(-roofPlacementRotation), sin = Math.sin(-roofPlacementRotation)
                      return [(dx * c + dz * sin) * METERS_TO_PIXELS, (-dx * sin + dz * c) * METERS_TO_PIXELS]
                    }
                    const ridgeX = getGableRidgeX(roofPlacementRidgeRoof, input.support)
                    return <>
                      {buildRoofProfileFaces(roofPlacementRidgeRoof, input.extents, input.support).map((face, index) =>
                        <Line key={index} name="gable-roof-profile" closed points={face.flatMap(toGroup)}
                          stroke="#1d4ed8" strokeWidth={1.5} strokeScaleEnabled={false} />)}
                      {(['A', 'B'] as const).map((label, index) => {
                        const [x, y] = toGroup([ridgeX, 0, index === 0 ? input.support.minY : input.support.maxY])
                        return <Text key={label} text={label} x={x + 8 / viewport.scale} y={y - 6 / viewport.scale}
                          fill="#1d4ed8" fontStyle="bold" fontSize={14 / viewport.scale} />
                      })}
                      {roofPlacementRidgeRoof.asymmetricSides ? (['1', '2'] as const).map((label, index) => {
                        const [x, y] = toGroup([index === 0 ? input.support.minX : input.support.maxX, 0, 0])
                        return <Text key={label} text={`Side ${label}`} x={x - (index === 0 ? -8 : 48) / viewport.scale}
                          y={y + 18 / viewport.scale} fill="#1d4ed8" fontSize={12 / viewport.scale} />
                      }) : null}
                    </>
                  })() : null}
                  {roofPlacementType === 'lean-to' ? (
                    <Line
                      points={[
                        roofPlacementPreview.width * 0.3,
                        0,
                        -roofPlacementPreview.width * 0.3,
                        0,
                      ]}
                      stroke="#1d4ed8"
                      strokeWidth={2} strokeScaleEnabled={false}
                      pointerAtEnding
                      pointerLength={Math.max(8, 10 / viewport.scale)}
                      pointerWidth={Math.max(7, 9 / viewport.scale)}
                    />
                  ) : null}
                </Group>
              ) : null}
              {roofPlacementType === 'bay' ? roofPlacementPoints.map((point, index) => {
                const p = toCanvasPoint(point)
                return <Text key={`bay-label-${index}`} x={p.x + 9 / viewport.scale} y={p.y - 18 / viewport.scale}
                  text={index < 2 ? `Mount ${index + 1}` : `${index + 1}`} fontSize={12 / viewport.scale}
                  fill={index < 2 ? '#b45309' : '#1d4ed8'} fontStyle="bold" listening={false} />
              }) : null}
              {bayPlacementRoof && bayPlacementRoof.bayRoofStyle !== 'classic-lean-to' ? (() => {
                const ridge = getBayRoofRidge(bayPlacementGeometry ?? bayPlacementRoof)
                const toPoints = (vertices: Point[]) => vertices.flatMap((p) => {
                  const [x, , y] = roofToWorld(bayPlacementRoof, 0, [p.x, 0, p.y])
                  const c = toCanvasPoint({ x, y }); return [c.x, c.y]
                })
                const arrowLength = Math.min(0.5, ridge.maxLength - ridge.length + 0.05)
                return <Group listening={false}>
                  {ridge.length > 0 ? <Line name="bay-roof-ridge" points={toPoints([ridge.start, ridge.end])}
                    stroke="#248cff" strokeWidth={2.5} strokeScaleEnabled={false} /> : null}
                  {arrowLength >= 0.15 ? <Arrow points={toPoints([ridge.end, { x: ridge.end.x, y: ridge.end.y + arrowLength }])}
                    stroke="#b45309" fill="#b45309" strokeWidth={2} strokeScaleEnabled={false}
                    pointerLength={10 / viewport.scale} pointerWidth={8 / viewport.scale} /> : null}
                </Group>
              })() : null}
              {roofPlacementPoints.length > 1 && roofPlacementType !== 'bay' ? (
                <Line
                  points={roofPlacementPoints.flatMap((point) => {
                    const canvasPoint = toCanvasPoint(point)
                    return [canvasPoint.x, canvasPoint.y]
                  })}
                  stroke="#2563eb"
                  strokeWidth={1.5} strokeScaleEnabled={false}
                  dash={[6, 5]}
                  listening={false}
                />
              ) : null}
              {roofSnapAnchorsVisible
                ? visibleRoofPlacementSnapPoints.map((point) => {
                    const canvasPoint = toCanvasPoint(point)
                    const isSelectedPoint = roofPlacementPoints.some(
                      (selectedPoint) => pointsMatch(selectedPoint, point),
                    )

                    return (
                      <Circle
                        key={`roof-snap-${getRoofPlacementPointKey(point)}`}
                        x={canvasPoint.x}
                        y={canvasPoint.y}
                        radius={roofSnapMarkerRadius}
                        fill={isSelectedPoint ? '#22c55e' : '#ffffff'}
                        stroke={isSelectedPoint ? '#15803d' : '#0f172a'}
                        strokeWidth={1.5} strokeScaleEnabled={false}
                        hitStrokeWidth={10}
                        onClick={(event) => {
                          event.cancelBubble = true
                          toggleRoofPlacementPoint(point)
                        }}
                        onTap={(event) => {
                          event.cancelBubble = true
                          toggleRoofPlacementPoint(point)
                        }}
                      />
                    )
                  })
                : null}
              {roofSnapAnchorsVisible && hoverRoofPlacementPoint ? (() => {
                const canvasPoint = toCanvasPoint(hoverRoofPlacementPoint)
                const isSelectedPoint = roofPlacementPoints.some(
                  (selectedPoint) =>
                    pointsMatch(selectedPoint, hoverRoofPlacementPoint),
                )

                return (
                  <Circle
                    key="roof-hover-wall-anchor"
                    name="roof-hover-wall-anchor"
                    x={canvasPoint.x}
                    y={canvasPoint.y}
                    radius={roofSnapMarkerRadius}
                    fill={isSelectedPoint ? '#22c55e' : '#fff7ed'}
                    opacity={0.92}
                    stroke={isSelectedPoint ? '#15803d' : '#f97316'}
                    strokeWidth={2} strokeScaleEnabled={false}
                    hitStrokeWidth={10}
                    onClick={(event) => {
                      event.cancelBubble = true
                      toggleRoofPlacementPoint(hoverRoofPlacementPoint)
                    }}
                    onTap={(event) => {
                      event.cancelBubble = true
                      toggleRoofPlacementPoint(hoverRoofPlacementPoint)
                    }}
                  />
                )
              })() : null}
              {selectedRoofId ? roofFootprints : null}
            </Layer>
          ) : null}
          {!isRoofMode && (isRoofView || selectedRoofId) ? <Layer listening={isRoofView && !isMeasuring}>{roofFootprints}</Layer> : null}
          {planPreview ? <AssistantPlanOverlay proposal={{ ...planPreview.proposal, ...planPreview.overlays?.[activeFloor.id] }} floor={planPreview.floor}
            scale={viewport.scale} originalWalls={walls} stair={planPreview.stair?.definition} modelDefinitions={planPreview.modelDefinitions} /> : null}
          {!!proposedStairOpening.length && <Layer listening={false} name="assistant-stair-opening">
            {proposedStairOpening.map((outline, index) => <Line key={index} closed points={outline.flatMap(point => {
              const canvas = toCanvasPoint(point)
              return [canvas.x, canvas.y]
            })} fill="#93c5fd55" stroke="#2563eb" strokeWidth={2} strokeScaleEnabled={false} dash={[5, 4]} />)}
          </Layer>}
          {showImages && activeFloor.groundImage && groundImageEditing && <GroundImageLayer key={`editing-ground-${activeFloor.id}`}
            image={activeFloor.groundImage} editing zoom={viewport.scale}
            onChange={image => onGroundImageChange?.(image)} />}
          {isMeasuring && <PlanRuler perimeters={wallPlanPerimeters} viewport={viewport} size={size}
            onExit={() => setIsMeasuring(false)} />}
          {kitchenZones && !showingRoofs && !groundImageEditing && <KitchenZoneLayer
            key={`${activeFloor.id}:${kitchenZones.drawing}`} zones={kitchenZones} view={visibleBounds}
            room={kitchenZoneRoom?.polygon} zoom={viewport.scale} />}
        </Stage>
        {planPreview && <button type="button" className="assistant-fit-draft" onClick={fitDraft}>Fit draft</button>}
        {previewFloorChoices.length > 1 && <div className="assistant-preview-floors" role="group" aria-label="Preview floor">
          {previewFloorChoices.map(floor => <button key={floor.id} type="button" aria-pressed={activeFloor.id === floor.id}
            onClick={() => onSelectFloor?.(floor.id)}>{floor.name}</button>)}
        </div>}

        {!isRoofMode && selectedRoof ? (
          <div className="roof-placement-panel roof-settings-panel" aria-label="Selected roof settings">
            <RoofSettingsFields key={selectedRoof.id} roof={selectedRoof} floors={floors}
              floorId={selectedRoofCandidate?.floorId ?? activeFloor.id} candidate={selectedRoofCandidate}
              bayRidgeMaxLength={selectedRoof.type === 'bay' ? getBayRoofRidge(selectedRoofGeometry?.roof ?? selectedRoof).maxLength : undefined}
              onChange={(updates) => onUpdateRoof(selectedRoof.id, updates)} />
          </div>
        ) : null}

        {isRoofMode ? (
          <div
            className="roof-placement-panel roof-tool-flyout roof-settings-panel"
            aria-label="Roof tools"
          >
            <RoofSettingsFields roof={roofPlacementRidgeRoof} floors={floors} floorId={activeFloor.id}
              creating candidate={roofPlacementCandidate}
              onPlacementFloorChange={floorId => {
                setRoofFloorOverride(floorId === editingFloor.id ? null : floorId)
                setRoofPlacementPoints([])
                setHoverRoofPlacementPoint(null)
                if (requestedSelectedRoofId) onSelectRoof(null)
              }}
              bayRidgeMaxLength={bayPlacementGeometry ? getBayRoofRidge(bayPlacementGeometry).maxLength : undefined}
              shapeControls={<>
            <label>
              <span>Shape</span>
              <select
                aria-label="Roof shape"
                value={roofPlacementType}
                onChange={(event) =>
                  setRoofPlacementType(event.target.value as RoofStructure['type'])
                }
                >
                <option value="flat">Flat</option>
                <option value="up-and-over">Gable (two slopes)</option>
                <option value="hip">Hipped</option>
                <option value="lean-to">Lean-to</option>
                <option value="bay">Bay roof</option>
              </select>
            </label>
            {roofPlacementType === 'bay' ? <p>
              {roofPlacementPoints.length < 2 ? 'Choose mounting points 1 and 2.' : roofPlacementPoints.length < 3 ? 'Choose the outer corners to set the outward direction.' : !bayPlacementRoof ? 'The mounting points must form the rear edge, with all other points on one side.' : 'Direction: away from the mounting edge.'}
            </p> : roofPlacementType === 'hip' ? (
              <label>
                <span>Direction</span>
                <select
                  value={roofPlacementDirection}
                  onChange={(event) =>
                    setRoofPlacementDirection(
                      event.target.value as RoofPlacementDirection,
                    )
                  }
                >
                  <option value="north">North</option>
                  <option value="east">East</option>
                  <option value="south">South</option>
                  <option value="west">West</option>
                </select>
              </label>
            ) : (
              <label>
                <span>Direction</span>
                <button
                  type="button"
                  onClick={() =>
                    setRoofPlacementQuarterTurns((value) => (value + 1) % 4)
                  }
                >
                  Rotate 90
                </button>
              </label>
            )}
              </>}
              onChange={(updates) => {
                if ('leanToProjection' in updates) setLeanToProjection(updates.leanToProjection)
                if (updates.clipsGeometry !== undefined) setRoofPlacementClipsGeometry(updates.clipsGeometry)
                if (updates.heightOffset !== undefined) setRoofPlacementHeightOffset(updates.heightOffset)
                if (updates.fitSupportingWalls !== undefined) setRoofPlacementFitSupportingWalls(updates.fitSupportingWalls)
                if ('allowInteriorSkin' in updates || 'interiorSkinDepth' in updates) setRoofPlacementInteriorSkin(current => ({
                  ...current,
                  ...('allowInteriorSkin' in updates ? { allowInteriorSkin: updates.allowInteriorSkin } : {}),
                  ...('interiorSkinDepth' in updates ? { interiorSkinDepth: updates.interiorSkinDepth } : {}),
                }))
                if (updates.bayRidgeLength !== undefined) setRoofPlacementBayRidgeLength(updates.bayRidgeLength)
                if (updates.bayRoofStyle !== undefined) setRoofPlacementBayStyle(updates.bayRoofStyle)
                if (updates.thickness !== undefined) setRoofPlacementThickness(updates.thickness)
                if (updates.pitchDegrees !== undefined) setRoofPlacementPitchDegrees(updates.pitchDegrees)
                if (updates.soffitColor !== undefined) setRoofPlacementSoffitColor(updates.soffitColor)
                if ('overhangPitchDegrees' in updates) setRoofPlacementOverhangPitchDegrees(updates.overhangPitchDegrees)
                if ('ridgeStartChamfer' in updates) setRoofPlacementRidgeStartChamfer(updates.ridgeStartChamfer)
                if ('ridgeEndChamfer' in updates) setRoofPlacementRidgeEndChamfer(updates.ridgeEndChamfer)
                setRoofPlacementRidgeSettings(current => ({ ...current,
                  ...('asymmetricSides' in updates ? { asymmetricSides: updates.asymmetricSides } : {}),
                  ...('mountSide' in updates ? { mountSide: updates.mountSide } : {}),
                  ...('ridgeOffset' in updates ? { ridgeOffset: updates.ridgeOffset } : {}),
                  ...('ridgeHeight' in updates ? { ridgeHeight: updates.ridgeHeight } : {}),
                  ...('ridgeHeightTargetRoofId' in updates ? { ridgeHeightTargetRoofId: updates.ridgeHeightTargetRoofId } : {}),
                }))
              }}
              overhangControls={<div className="roof-overhang-grid">
            {roofPlacementType !== 'bay' ? <label>
              <span>End overhang</span>
              <input
                type="number"
                min="0"
                step="0.05"
                value={roofPlacementEndOverhang}
                onChange={(event) => {
                  const parsedValue = Number.parseFloat(event.target.value)

                  if (Number.isFinite(parsedValue)) {
                    setRoofPlacementEndOverhang(Math.max(0, parsedValue))
                  }
                }}
              />
            </label> : null}
            {roofPlacementType === 'up-and-over' ? (
              <>
                <label>
                  <span>{negativeSideOverhangLabel}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.05"
                    value={firstSideOverhangValue}
                    onChange={(event) => {
                      const parsedValue = Number.parseFloat(event.target.value)

                      if (Number.isFinite(parsedValue)) {
                        setFirstSideOverhang(Math.max(0, parsedValue))
                      }
                    }}
                  />
                </label>
                <label>
                  <span>{positiveSideOverhangLabel}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.05"
                    value={secondSideOverhangValue}
                    onChange={(event) => {
                      const parsedValue = Number.parseFloat(event.target.value)

                      if (Number.isFinite(parsedValue)) {
                        setSecondSideOverhang(Math.max(0, parsedValue))
                      }
                    }}
                  />
                </label>
              </>
            ) : roofPlacementType === 'lean-to' && leanToProjection !== undefined ? null : (
              <label>
                <span>{roofPlacementType === 'bay' ? 'Eaves overhang' : 'Side overhang'}</span>
                <input
                  type="number"
                  min="0"
                  step="0.05"
                  value={roofPlacementSideOverhang}
                  onChange={(event) => {
                    const parsedValue = Number.parseFloat(event.target.value)

                    if (Number.isFinite(parsedValue)) {
                      setRoofPlacementSideOverhang(Math.max(0, parsedValue))
                    }
                  }}
                />
              </label>
            )}
              </div>}
              actions={<div className="roof-placement-actions">
              <button
                type="button"
                disabled={roofPlacementPoints.length === 0}
                onClick={() => setRoofPlacementPoints([])}
              >
                Clear
              </button>
              <button
                type="button"
                disabled={!roofPlacementBounds}
                onClick={createRoofFromPlacementPoints}
              >
                Create
              </button>
            </div>}
            />
          </div>
        ) : null}

        {renderOptions.floorAreaSummary && !markingKitchenAreas ? (
          <div className="floor-area-summary">
            {floorAreaSummaries.map((floor) => (
              <div key={floor.id}>
                {floor.name} internal area:{' '}
                {units.formatArea(floor.area, floor.area >= 10 ? 0 : 1)}
              </div>
            ))}
          </div>
        ) : null}

        {wallStartOffsetEdit && startGuideDisplay ? (
          <div className="draft-length-panel wall-start-offset-panel"
            style={{
              left: clamp(startGuideDisplay.label.x * viewport.scale + viewport.x, 106, Math.max(106, size.width - 106)),
              top: clamp(startGuideDisplay.label.y * viewport.scale + viewport.y - 42, 42, Math.max(42, size.height - 42)),
            }}>
            <label>
              <span>Distance from nearest wall</span>
              <input ref={wallStartOffsetInputRef}
                aria-label="Distance from nearest wall" aria-invalid={startOffset === null}
                value={wallStartOffsetEdit.value} inputMode="decimal"
                onChange={event => {
                  const value = event.target.value
                  setWallStartOffsetEdit(current => current && { ...current, value })
                }}
                onBlur={() => setWallStartOffsetEdit(null)}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                  }
                  if (event.key === 'Escape') setWallStartOffsetEdit(null)
                  if (event.key === 'Enter' && startOffset !== null) {
                    commitWallStartOffset(wallStartOffsetEdit.guide, startOffset)
                  }
                }}
              />
              <span>{units.symbol}</span>
            </label>
            {startOffset === null && wallStartOffsetEdit.value.trim() !== '' && <span role="status">
              Use 0 to {units.formatLength(wallStartOffsetEdit.guide.maxDistance, 3)}.
            </span>}
          </div>
        ) : null}

        {isSplittingWall && wallSplitEdit && startGuideDisplay ? (
          <div className="draft-length-panel wall-start-offset-panel"
            style={{
              left: clamp(startGuideDisplay.label.x * viewport.scale + viewport.x, 106, Math.max(106, size.width - 106)),
              top: clamp(startGuideDisplay.label.y * viewport.scale + viewport.y - 42, 42, Math.max(42, size.height - 42)),
            }}>
            <label>
              <span>Split distance</span>
              <input ref={wallSplitInputRef} aria-label="Split distance" aria-invalid={!typedSplit || !!typedSplit.blocker}
                value={wallSplitEdit.value} inputMode="decimal"
                onChange={event => {
                  const value = event.target.value
                  setWallSplitEdit(current => current && { ...current, value })
                }}
                onBlur={() => setWallSplitEdit(null)}
                onKeyDown={event => {
                  if (event.key !== 'Enter' && event.key !== 'Escape') return
                  event.preventDefault()
                  event.stopPropagation()
                  if (event.key === 'Escape') setWallSplitEdit(null)
                  else if (typedSplit && !typedSplit.blocker) onSplitWall?.(typedSplit.wallId, typedSplit.offset)
                }}
              />
              <span>{units.symbol}</span>
            </label>
          </div>
        ) : null}

        {!wallStartOffsetEdit && (draftLengthInput !== null || draftAngleInput !== null) &&
        draftLengthPanelPosition ? (
          <div
            className="draft-length-panel"
            style={{
              left: draftLengthPanelPosition.left,
              top: draftLengthPanelPosition.top,
            }}
          >
            <label>
              <span>Length</span>
              <input
                ref={lengthInputRef}
                value={draftLengthText ?? ''}
                inputMode="decimal"
                onChange={(event) => updateDraftLength(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    if (draftWall) {
                      if (
                        distance(draftWall.start, draftWall.end) >=
                          MIN_WALL_LENGTH_METERS
                      ) {
                        commitDraftWall(draftWall)
                      }
                      resetDraftWall()
                    } else {
                      commitWallMeasurementEdit()
                    }
                  }

                  if (event.key === 'Escape') {
                    event.preventDefault()
                    if (draftWall) {
                      resetDraftWall()
                      onExitAddWall()
                    } else {
                      closeWallMeasurementEdit()
                    }
                  }
                }}
              />
              <span>{units.symbol}</span>
            </label>

            <label>
              <span>Angle</span>
              <input
                value={draftAngleDisplay}
                inputMode="decimal"
                onChange={(event) => updateDraftAngle(event.target.value)}
                onFocus={() => {
                  if (
                    draftAngleInput === null &&
                    measurementAnchor &&
                    measurementMovingPoint
                  ) {
                    setDraftAngleInput(
                      Math.round(
                        getAngleDegrees(measurementAnchor, measurementMovingPoint),
                      ).toString(),
                    )
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    if (draftWall) {
                      if (
                        distance(draftWall.start, draftWall.end) >=
                          MIN_WALL_LENGTH_METERS
                      ) {
                        commitDraftWall(draftWall)
                      }
                      resetDraftWall()
                    } else {
                      commitWallMeasurementEdit()
                    }
                  }

                  if (event.key === 'Escape') {
                    event.preventDefault()
                    if (draftWall) {
                      resetDraftWall()
                      onExitAddWall()
                    } else {
                      closeWallMeasurementEdit()
                    }
                  }
                }}
              />
              <span>deg</span>
            </label>
          </div>
        ) : null}

        {contextMenu ? (
          <ViewportContextMenu position={contextMenu} onDismiss={closeContextMenu}>
            {squareUpdates && !contextMenu.openingId && <button type="button"
              onClick={() => {
                onUpdateWalls(squareUpdates, { separateHistory: true })
                closeContextMenu()
              }}>{contextMenu.wallEndpoint ? 'Square T-junction' : 'Straighten wall'}</button>}
            {contextMenu.openingId && <button type="button" onClick={() => {
              onFillOpening?.(contextMenu.targetId, contextMenu.openingId!)
              closeContextMenu()
            }}>Fill opening</button>}
            {onOpenProperties && <button type="button" onClick={() => {
              onOpenProperties()
              closeContextMenu()
            }}>Properties</button>}
            {contextModel && onEditModelVariety && getModelBuilderType(modelsById.get(contextModel.modelId)) && <button type="button" onClick={() => {
              closeContextMenu()
              onEditModelVariety(contextModel.id)
            }}>Edit variety</button>}
            {onJoinWalls && contextMenu.targetType === 'wall' && selectedWallIds.includes(contextMenu.targetId) &&
              getWallJoinChain(walls, selectedWallIds, wallTopology) && <button type="button" onClick={() => {
                onJoinWalls(selectedWallIds)
                closeContextMenu()
              }}>Join walls</button>}
            {contextFixedWall && contextMovingWall && getParallelWallSpacing(contextFixedWall, contextMovingWall) &&
              <button type="button" onClick={() => {
                setWallSpacingIds({ fixed: contextFixedWall.id, moving: contextMovingWall.id })
                closeContextMenu()
              }}>Space walls</button>}
            {contextMenu.targetType !== 'room' && !contextMenu.openingId && <button
              type="button" className="context-danger-action"
              onClick={() => {
                if (contextMenu.targetType === 'model') {
                  onDeleteModel(contextMenu.targetId)
                } else if (contextMenu.targetType === 'roof') {
                  onDeleteRoof(contextMenu.targetId)
                } else {
                  onDeleteWalls(contextWallIds)
                }
                closeContextMenu()
              }}
            >
              Delete object(s)
            </button>}
          </ViewportContextMenu>
        ) : null}
      </div>
      {typeof children === 'function' ? children(transformControls) : children}
    </section>
  )
}
