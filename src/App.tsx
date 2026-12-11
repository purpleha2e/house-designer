import { EditorSettingsContext, readEditorSettings, settingsStorageKey } from './editorSettings'
import { EditorSettingsDialog } from './components/EditorSettingsDialog'
import { ModelPreferencesDialog } from './components/ModelPreferencesDialog'
import { normalizeModelPreferences, type ModelPreferences } from './modelPreferences'
import { replaceRoofMaterialAssignment, roofSurfaceTargetsMatch } from './roofMaterialAssignments'
import { browserProjectOpenFile, browserProjectSaveFile, writeProjectFile, type ProjectDeviceFile } from './projectDeviceSave'
import { getSelectionContextFloor } from './surfaceSelection'
import { mergeProjectModelDefinitions, retainProjectModels } from './models/projectModelCatalog'
import { readRecentProject, rememberRecentProject, useRecentProjects, type LoadedProjectFile } from './recentProjects'
import { EditorDialog, type EditorDecision, type EditorDialogOptions } from './components/EditorDialog'
import { indirectProjectKey, indirectContentKey, indirectAssetIdentity, savedIndirectLightingMatches, type SavedIndirectLighting } from './indirectLightingPersistence'
import { normalizeDiffuseProbeResolution, type DiffuseProbeResolution } from './indirectProbeResolution'
import { ambientLightingPreferences } from './ambientLighting'
import { normalizeSunStrength } from './sunStrength'
import type { ModelTransformPreview } from './modelTransformPreview'
import { createLocalLightControl } from './localLightControl'
import { pairNewLightSwitches } from './lightSwitchPlacement'
import { installViewportInputPriority } from './viewportScheduling'
import { editorPreparationTime, traceEditorPreparation } from './editorPreparationTrace'
import {
  useCallback,
  startTransition,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { createPortal } from 'react-dom'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { ContextPanel } from './components/ContextPanel'
import {
  FloorplanCanvas,
  clearFloorplanModelAssetCaches,
  type RoofCreateOptions,
  type RoofPlacementPreview,
} from './components/FloorplanCanvas'
import { LeftToolRail, EditToolbar, type RailPanel } from './components/LeftToolRail'
import { DesignAssistant } from './components/DesignAssistant'
import type { ViewportFrameCapture } from './components/SceneRenderer'
import { kitchenReviewImageSize } from './assistant/kitchenAi'
import type { KitchenAreaOverlay, KitchenZoneSketch } from './assistant/kitchenLayout'
import { makeSceneSource } from './assistant/scene'
import { isFloorPlanImportModel } from './assistant/floorPlanOpeningDefaults.ts'
import { materializeProposalFloors, type DesignOption, type DesignProposal, type FloorEdits } from './assistant/proposal'
import { MaterialEditor } from './components/MaterialEditor'
import { PortalAccountDialog } from './components/PortalAccountDialog'
import { usePortalSession } from './components/usePortalSession'
import { MaterialCatalogueContext } from './materials/materialCatalogueContext'
import { emptyMaterialCatalogue, type MaterialCatalogueChange, type MaterialCatalogueLayout } from './materials/materialCatalogueLayout'
import { AccountDialog } from './components/AccountDialog'
import { formatWorkspaceDesignDate, workspaceClient, workspaceEnabled, WorkspaceRequestError, type WorkspaceAsset } from './workspace/workspaceClient'
import { collectLocalMaterialDefinitions, isLocalMaterial, loadPersonalMaterialLibrary, readLocalMaterial, removeLocalMaterial, remapHouseMaterialReferences,
  equalMaterialData, restoreHouseMaterials, saveLocalMaterial, subscribeLocalMaterials } from './materials/localMaterials'
import { ModelSelector } from './components/ModelSelector'
import { CatalogueBuilderContext } from './components/ObjectBuilder'
import { WindowBuilder } from './components/WindowBuilder'
import { StairBuilder } from './components/StairBuilder'
import { portalRequest, readPortalToken, setPortalToken } from './assetPortalClient'
import { applyCataloguePlacement, catalogueDesignPrefix, getModelBuilderType, localModelIdPrefix, personalCatalogueKey, readObjectCatalogue, type ObjectBuilderType, type ObjectCatalogue,
  type ObjectCatalogueEntry } from './models/objectCatalogue'
import { PictureFrameBuilder } from './components/PictureFrameBuilder'
import { KitchenUnitBuilder } from './components/KitchenUnitBuilder'
import { KitchenDesigner } from './components/KitchenDesigner'
import { DoorBuilder } from './components/DoorBuilder'
import { GarageDoorBuilder } from './components/GarageDoorBuilder'
import { getDoorMaterialIds, validateDoorDesign } from './doorDesign'
import { loadDoorLibrary, registerDoorModels, removeDoorsFromLibrary, saveDoorToLibrary } from './doorLibrary'
import { validatePictureFrameDesign } from './pictureFrameDesign'
import { validateKitchenUnitDesign } from './kitchenUnitDesign'
import { kitchenStylesFromUnits, saveKitchenStyle, updateUnitsUsingKitchenStyle, type KitchenStyle } from './kitchenUnitTemplates'
import { loadPictureFrameLibrary, registerPictureFrameModels, removePictureFramesFromLibrary,
  savePictureFrameToLibrary } from './pictureFrameLibrary'
import { loadKitchenUnitLibrary, registerKitchenUnitModels, removeKitchenUnitsFromLibrary,
  saveKitchenUnitToLibrary } from './kitchenUnitLibrary'
import { loadStairLibrary, registerStairModels, removeStairsFromLibrary, saveStairToLibrary } from './stairLibrary'
import { stairGeometryKey } from './stairGeometry'
import { validateStairDesign } from './stairDesign'
import { loadWindowLibrary, removeWindowsFromLibrary, saveWindowToLibrary } from './windowLibrary'
import { isFittedBayWindow, scaleWindowDesign, validateWindowDesign } from './windowDesign'
import { clearFittedBayOpenings, fitBayWindowToWalls, getBaySillRange, linkSavedBayWindows, makeFittedBayParts, refitBayVariety, repairSavedBayFaceWidths } from './bayWindowPlacement'
import { Toolbar } from './components/Toolbar'
import { ThreeDView, clearThreeDModelAssetCaches } from './components/ThreeDView'
import { isModelMaterialUpdate } from './liveLightingEdits'
import type {
  FloorLevel,
  FloorplanViewportState,
  PlacedModel,
  Point,
  RoofStructure,
  Room,
  SavedThreeDViewState,
  SavedTwoDViewState,
  SelectableSurface,
  SunPosition,
  SurfaceMaterialAssignment,
  SurfaceMaterialProduct,
  SurfaceWallSide,
  Wall,
  WallKind,
  WallSurfaceFragmentReference,
  ThreeDViewCameraState,
} from './types'
import {
  registerRuntimeSurfaceMaterials,
  registerLocalSurfaceMaterials,
  surfaceMaterialCatalog,
  surfaceMaterialsById,
} from './materials/materialCatalog'
import {
  modelLibrary,
  modelsById,
  registerRuntimeModels,
  registerWindowModels,
  type ModelDefinition,
} from './models/modelLibrary'
import {
  isOpeningModel,
  getModelCatalogueFolder,
  getModelLibraryRoot,
  type ModelLibraryRoot,
} from './models/modelLibrarySections'
import { addRecentObjectId, readRecentObjectIds, saveRecentObjectIds } from './models/objectBrowserPreferences'
import { loadPortalCatalog, portalAssetToModel, type PortalCatalogAsset } from './portalCatalog'
import { loadLocalModelLibrary, saveLocalModel } from './models/localModelLibrary'
import { addGeneratedModelPreview, importPersonalModel } from './models/modelUpload'
import { registerParametricModels } from './parametricObjectLibrary'
import {
  buildWallTopology,
  preserveRoomMetadataAfterWallMove,
  wallEditCollapsesGeometry,
  WALL_TOPOLOGY_VERSION,
  type DetectedRoom,
} from './wallTopology'
import { getFloorEnvelopeWalls } from './floorEnvelope'
import { createCeilingLoftFloor, getAddLoftFloorDisabledReason } from './loftFloor'
import { createDormerWindow, syncDormerWindows, updateDormerWindow } from './dormerWindows'
import { DEFAULT_EXTERNAL_WALL_THICKNESS_METERS, MAX_WALL_HEIGHT_METERS } from './wallGeometry'
import { remapSplitWallFinishes, splitFloorWall } from './wallSplit'
import { getWallJoinChain, joinFloorWalls, preserveJoinedWallRooms, remapJoinedWallFinishes } from './wallJoin'
import {
  ALL_FLOORS_VIEW_ID,
  normalizeExposureStops,
  normalizeSavedThreeDViewState,
  normalizeSavedTwoDViewState,
} from './projectViewState'
import {
  constrainDoorUpdate,
  createPlacedModel,
  doorPlacementFits,
  getDoorWallOffset,
  getModelPositionInView,
  getWallMountForPoint,
  fitWallMountedObject,
  getWallMountedObjectPlacement,
  isWallMountedDecoration,
  normalizeFloor,
  resolveWallCabinetPlacement,
  syncWallOpenings,
  updateWallAttachedModels,
  type ModelPlacement,
} from './modelPlacement'
import { isPlanDoor } from './doorPlan'
import {
  findDormerPlacement,
  getAttachedDormerPlacement,
} from './dormerPlacement'
//import springfield12Project from '../springfield_14.json'
//import springfield12Project from '../red_house_3.json'
import { deleteProjectObjects, type ObjectDeletion } from './deleteObjects'
import './App.css'

const DEFAULT_THICKNESS = DEFAULT_EXTERNAL_WALL_THICKNESS_METERS
const DEFAULT_INTERNAL_THICKNESS = 0.15
const DEFAULT_ROOM_HEIGHT = 2.4
const DEFAULT_SLAB_THICKNESS = 0.3
const PROJECT_FILE_EXTENSION = '.house.json'
const PROJECT_FILE_NAME = `house-design${PROJECT_FILE_EXTENSION}`
const PROJECT_FILE_MIME_TYPE = 'application/json'
const staticEditor = import.meta.env.VITE_STATIC_EDITOR === '1'
const DEFAULT_SUN_POSITION: SunPosition = {
  azimuth: Math.atan2(6, 4),
  elevation: 0.78,
}
const MIN_COMMITTED_WALL_LENGTH_METERS = 0.01
const WALL_COORDINATE_EPSILON_METERS = 0.001

type ModelAlignDirection = 'bottom' | 'left' | 'right' | 'top'

function createId() {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  if (typeof crypto.getRandomValues === 'function') {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'))

    return [
      hex.slice(0, 4).join(''),
      hex.slice(4, 6).join(''),
      hex.slice(6, 8).join(''),
      hex.slice(8, 10).join(''),
      hex.slice(10, 16).join(''),
    ].join('-')
  }

  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function getPointDistance(first: Point, second: Point) {
  return Math.hypot(first.x - second.x, first.y - second.y)
}

function pointHasFiniteCoordinates(point: Point) {
  return Number.isFinite(point.x) && Number.isFinite(point.y)
}

function wallHasValidGeometry(wall: Pick<Wall, 'end' | 'start'>) {
  return (
    pointHasFiniteCoordinates(wall.start) &&
    pointHasFiniteCoordinates(wall.end) &&
    getPointDistance(wall.start, wall.end) >= MIN_COMMITTED_WALL_LENGTH_METERS
  )
}

function pointsMatchWithinEpsilon(first: Point, second: Point) {
  return getPointDistance(first, second) <= WALL_COORDINATE_EPSILON_METERS
}

function wallMatchesExistingSegment(
  candidateWall: Pick<Wall, 'end' | 'start'>,
  existingWall: Pick<Wall, 'end' | 'start'>,
) {
  return (
    (pointsMatchWithinEpsilon(candidateWall.start, existingWall.start) &&
      pointsMatchWithinEpsilon(candidateWall.end, existingWall.end)) ||
    (pointsMatchWithinEpsilon(candidateWall.start, existingWall.end) &&
      pointsMatchWithinEpsilon(candidateWall.end, existingWall.start))
  )
}

function wallDuplicatesExistingSegment(
  candidateWall: Pick<Wall, 'end' | 'start'>,
  walls: Wall[],
  ignoredWallId?: string,
) {
  return walls.some(
    (wall) =>
      wall.id !== ignoredWallId && wallMatchesExistingSegment(candidateWall, wall),
  )
}

type SavedProject = {
  indirectLighting?: SavedIndirectLighting
  activeFloorId: string
  floors: FloorLevel[]
  modelDefinitions?: ModelDefinition[]
  modelPreferences?: ModelPreferences
  materialDefinitions?: SurfaceMaterialProduct[]
  sunPosition?: SunPosition
  surfaceAssignments?: SurfaceMaterialAssignment[]
  threeDView?: SavedThreeDViewState
  twoDView?: SavedTwoDViewState
  wallKind: WallKind
}

type ProjectSaveDestination = { kind: 'device'; handle?: ProjectDeviceFile } | { kind: 'cloud'; assetId: string; name: string }

type ProjectSnapshot = SavedProject & {
  threeDNavigationFloorId: string
  selectedFloorViewId: string
  selectedModelId: string | null
  selectedModelIds: string[]
  selectedRoofId: string | null
  selectedRoomSignature: string | null
  selectedSurface: SelectableSurface | null
  selectedWallId: string | null
  selectedWallIds: string[]
}

type ClipboardItem =
  | {
      type: 'model'
      models: PlacedModel[]
    }
  | {
      type: 'wall'
      walls: Wall[]
    }

type SelectedRoom = {
  detectedRoom: DetectedRoom
  metadata: Room
}

type SelectedModel = {
  definition: ModelDefinition
  model: PlacedModel
}

function selectableSurfacesMatch(
  firstSurface: SelectableSurface | null,
  secondSurface: SelectableSurface,
) {
  if (!firstSurface || firstSurface.type !== secondSurface.type) {
    return false
  }

  if (firstSurface.type === 'wall-face' && secondSurface.type === 'wall-face') {
    return (
      firstSurface.floorId === secondSurface.floorId &&
      firstSurface.wallId === secondSurface.wallId &&
      firstSurface.side === secondSurface.side
    )
  }

  if (
    firstSurface.type === 'wall-surface-fragment' &&
    secondSurface.type === 'wall-surface-fragment'
  ) {
    return (
      firstSurface.floorId === secondSurface.floorId &&
      firstSurface.wallId === secondSurface.wallId &&
      firstSurface.side === secondSurface.side &&
      firstSurface.fragmentId === secondSurface.fragmentId
    )
  }

  if (
    firstSurface.type === 'floor-slab-edge' &&
    secondSurface.type === 'floor-slab-edge'
  ) {
    return firstSurface.floorId === secondSurface.floorId
  }

  if (
    firstSurface.type === 'wall-face' ||
    secondSurface.type === 'wall-face' ||
    firstSurface.type === 'wall-surface-fragment' ||
    secondSurface.type === 'wall-surface-fragment'
  ) {
    return false
  }

  if (
    firstSurface.type === 'floor-slab-edge' ||
    secondSurface.type === 'floor-slab-edge'
  ) {
    return false
  }

  if (
    firstSurface.type === 'portal-floor' &&
    secondSurface.type === 'portal-floor'
  ) {
    return (
      firstSurface.floorId === secondSurface.floorId &&
      firstSurface.wallId === secondSurface.wallId &&
      firstSurface.openingId === secondSurface.openingId
    )
  }

  if (firstSurface.type === 'roof' && secondSurface.type === 'roof') {
    return roofSurfaceTargetsMatch(firstSurface, secondSurface)
  }

  if (
    firstSurface.type === 'portal-floor' ||
    secondSurface.type === 'portal-floor' ||
    firstSurface.type === 'roof' ||
    secondSurface.type === 'roof'
  ) {
    return false
  }

  return (
    firstSurface.floorId === secondSurface.floorId &&
    firstSurface.roomSignature === secondSurface.roomSignature
  )
}

function isSavedProject(value: unknown): value is SavedProject {
  if (!value || typeof value !== 'object') {
    return false
  }

  const project = value as Partial<SavedProject>

  return (
    typeof project.activeFloorId === 'string' &&
    Array.isArray(project.floors) &&
    project.floors.length > 0 &&
    (project.wallKind === 'external' || project.wallKind === 'internal') &&
    (!Array.isArray(project.modelDefinitions) || project.modelDefinitions.every(model =>
      (!model?.doorDesign || !validateDoorDesign(model.doorDesign)) &&
      (!model?.stairDesign || !validateStairDesign(model.stairDesign)) &&
      (!model?.pictureFrameDesign || !validatePictureFrameDesign(model.pictureFrameDesign)) &&
      (!model?.kitchenUnitDesign || !validateKitchenUnitDesign(model.kitchenUnitDesign))))
  )
}

function downloadProjectCopy(fileName: string, contents: string) {
  const blob = new Blob([contents], { type: PROJECT_FILE_MIME_TYPE })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = fileName
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
  // The browser can start the download after this click handler returns.
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}

function readTextFromInputFile() {
  return new Promise<LoadedProjectFile | null>((resolve, reject) => {
    const input = document.createElement('input')

    input.type = 'file'
    input.hidden = true
    input.accept = `${PROJECT_FILE_EXTENSION},.json,${PROJECT_FILE_MIME_TYPE}`
    let settled = false
    input.onchange = () => {
      if (settled) return
      settled = true
      const file = input.files?.[0]
      input.remove()

      if (!file) {
        resolve(null)
        return
      }

      file.text().then(
        (contents) => resolve({ contents, fileName: file.name }),
        reject,
      )
    }
    input.oncancel = () => {
      if (settled) return
      // Some chooser implementations report cancel when reselecting a file.
      if (input.files?.length) { input.onchange?.call(input, new Event('change')); return }
      settled = true; input.remove(); resolve(null)
    }
    // Keep the input owned by the document while the menu that opened it unmounts.
    document.body.append(input)
    try { input.click() } catch (error) { input.remove(); reject(error) }
  })
}

async function readProjectFromDevice(onNativePicker: () => void): Promise<LoadedProjectFile | null> {
  let handles: ProjectDeviceFile[]
  try {
    const selection = browserProjectOpenFile()
    if (!selection) return readTextFromInputFile()
    onNativePicker()
    handles = await selection
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return null
    if (error instanceof Error && error.name === 'SecurityError') return readTextFromInputFile()
    throw error
  }
  const [handle] = handles
  if (!handle) return null
  const file = await handle.getFile()
  return { contents: await file.text(), fileName: file.name, handle }
}

function cloneProjectSnapshot(snapshot: ProjectSnapshot): ProjectSnapshot {
  // The catalog replaces material records on edit. Keep that revision in undo
  // history without copying the embedded images for every wall movement.
  const { materialDefinitions, ...state } = snapshot
  return { ...structuredClone(state), materialDefinitions: materialDefinitions?.slice() }
}

function getCleanProjectState(project: SavedProject) {
  // Personal libraries arrive asynchronously and include designs which have
  // never been placed in this house. Saving can still carry that library, but
  // loading it is not an edit to the project (nor is navigating either view).
  const modelIds = new Set(project.floors.flatMap(floor => (floor.models ?? [])
    .flatMap(model => [model.modelId, model.dormerWindowModelId].filter(Boolean))))
  const modelDefinitions = (project.modelDefinitions ?? []).filter(model => modelIds.has(model.id))
  const materialDefinitions = collectLocalMaterialDefinitions(
    { floors: project.floors, surfaceAssignments: project.surfaceAssignments, modelDefinitions }, project.materialDefinitions ?? [])
  const layout = JSON.stringify({
    ...Object.fromEntries(Object.entries(project).filter(([key]) => !['indirectLighting', 'activeFloorId', 'twoDView'].includes(key))),
    modelDefinitions,
    materialDefinitions: undefined,
    threeDView: project.threeDView && {
      diffuseProbeResolution: project.threeDView.diffuseProbeResolution,
      exposureStops: project.threeDView.exposureStops,
      ambientLighting: project.threeDView.ambientLighting,
    },
  })
  return { layout, materialDefinitions }
}

function matchesCleanProject(project: SavedProject, previous: ReturnType<typeof getCleanProjectState> | null) {
  const current = getCleanProjectState(project)
  return current.layout === previous?.layout && equalMaterialData(current.materialDefinitions, previous.materialDefinitions)
}

function getSavedProjectModelDefinitions(floors: FloorLevel[]) {
  const modelIds = new Set(
    floors.flatMap(floor => (floor.models ?? []).flatMap(model =>
      [model.modelId, model.bayWindow?.varietyId, model.dormerWindowModelId].filter((id): id is string => !!id))),
  )
  modelLibrary.filter(model => !model.id.startsWith(catalogueDesignPrefix) && !isFloorPlanImportModel(model.id) &&
    (model.windowDesign || model.doorDesign || model.stairDesign || model.pictureFrameDesign ||
      model.kitchenUnitDesign && !model.kitchenUnitDesign.styleId))
    .forEach(model => modelIds.add(model.id))

  return Array.from(modelIds)
    .flatMap((modelId) => {
      const definition = modelsById.get(modelId)

      return definition && (modelId.startsWith('portal-model-') || modelId.startsWith(localModelIdPrefix) || definition.windowDesign || definition.doorDesign ||
        definition.stairDesign || definition.pictureFrameDesign || definition.kitchenUnitDesign || definition.placement === 'any-surface')
        ? [definition]
        : []
    })
    .sort((firstDefinition, secondDefinition) =>
      firstDefinition.id.localeCompare(secondDefinition.id),
    )
}

function normalizeSunPosition(sunPosition?: SunPosition): SunPosition {
  if (
    !sunPosition ||
    !Number.isFinite(sunPosition.azimuth) ||
    !Number.isFinite(sunPosition.elevation)
  ) {
    return DEFAULT_SUN_POSITION
  }

  return {
    azimuth: sunPosition.azimuth,
    elevation: Math.max(0.08, Math.min(1.2, sunPosition.elevation)),
    ...(sunPosition.strength === undefined ? {} : { strength: normalizeSunStrength(sunPosition.strength) }),
  }
}

function normalizeSavedProject(project: SavedProject) {
  if (Array.isArray(project.materialDefinitions)) {
    registerLocalSurfaceMaterials(project.materialDefinitions.map(readLocalMaterial))
  }
  if (Array.isArray(project.modelDefinitions)) {
    registerRuntimeModels(project.modelDefinitions)
  }

  // Light switches are authored state; GPU light/shadow budgets belong to the
  // renderer and must never switch lamps off in the saved project.
  const floors = normalizeLoadedFloors(project.floors)
  const activeFloorId = floors.some((floor) => floor.id === project.activeFloorId)
    ? project.activeFloorId
    : floors[0].id
  const restoredThreeDView = normalizeSavedThreeDViewState(
    project.threeDView,
    floors.map((floor) => floor.id),
  )
  const threeDView = { ...restoredThreeDView, ambientLighting: restoredThreeDView.ambientLighting ?? ambientLightingPreferences(project.indirectLighting?.settings) }
  const twoDView = normalizeSavedTwoDViewState(
    project.twoDView,
    floors.map((floor) => floor.id),
  )

  return {
    activeFloorId,
    floors,
    modelDefinitions: getSavedProjectModelDefinitions(floors),
    modelPreferences: normalizeModelPreferences(project.modelPreferences),
    materialDefinitions: collectLocalMaterialDefinitions({ floors, surfaceAssignments: project.surfaceAssignments, modelDefinitions: getSavedProjectModelDefinitions(floors) }, surfaceMaterialCatalog),
    sunPosition: normalizeSunPosition(project.sunPosition),
    surfaceAssignments: Array.isArray(project.surfaceAssignments)
      ? project.surfaceAssignments
      : [],
    threeDView,
    twoDView,
    wallKind: project.wallKind,
    indirectLighting: project.indirectLighting,
  }
}

function normalizeLoadedFloor(input: FloorLevel): FloorLevel {
  const floor = linkSavedBayWindows(normalizeFloor(input, modelsById), modelsById)
  const existingRooms = new Map((floor.rooms ?? []).map(room => [room.signature, room]))
  // Migrate derived topology before taking the clean snapshot, rather than
  // letting the room reconciliation effect make a freshly loaded house dirty.
  const rooms = buildWallTopology(floor.walls, { floorFootprints: floor.floorFootprints }).rooms
    .map((room, index) => existingRooms.get(room.signature) ?? {
      id: createId(), name: `Room ${index + 1}`, signature: room.signature,
    })
  return { ...floor, rooms }
}

function normalizeLoadedFloors(inputs: FloorLevel[]) {
  const floors = inputs.map(normalizeLoadedFloor)
  const repaired = repairSavedBayFaceWidths(floors, modelsById)
  if (repaired.length) registerWindowModels(repaired)
  return floors
}

function createFallbackProject(): SavedProject {
  const initialFloorId = createId()

  return {
    activeFloorId: initialFloorId,
    floors: [
      {
        id: initialFloorId,
        name: 'Floor 0',
        elevation: 0,
        models: [],
        roofs: [],
        rooms: [],
        roomHeight: DEFAULT_ROOM_HEIGHT,
        slabThickness: DEFAULT_SLAB_THICKNESS,
        walls: [],
      },
    ],
    sunPosition: DEFAULT_SUN_POSITION,
    surfaceAssignments: [],
    wallKind: 'external',
  }
}

function createInitialProject(defaultProject: unknown) {
  if (isSavedProject(defaultProject)) {
    return normalizeSavedProject(defaultProject)
  }

  return normalizeSavedProject(createFallbackProject())
}

function isTextEntryElement(target: EventTarget | null) {
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement
  ) {
    return true
  }

  return target instanceof HTMLElement && target.isContentEditable
}

function getFloorWallBounds(floor: FloorLevel) {
  const points = [...floor.walls.flatMap((wall) => [wall.start, wall.end]), ...(floor.floorFootprints?.flat() ?? [])]

  if (points.length === 0) {
    return null
  }

  const minX = Math.min(...points.map((point) => point.x))
  const maxX = Math.max(...points.map((point) => point.x))
  const minY = Math.min(...points.map((point) => point.y))
  const maxY = Math.max(...points.map((point) => point.y))

  return {
    center: {
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
    },
    depth: Math.max(maxY - minY, 0.3),
    width: Math.max(maxX - minX, 0.3),
  }
}

function rotatePlanOffset(offset: Point, rotation: number): Point {
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)

  return {
    x: offset.x * cos + offset.y * sin,
    y: -offset.x * sin + offset.y * cos,
  }
}

function readPersonalObjectCatalogue() {
  try { return readObjectCatalogue(JSON.parse(localStorage.getItem(personalCatalogueKey) ?? '{}')) }
  catch { return {} }
}

export function App({ initialProjectSource }: { initialProjectSource: unknown }) {
  const recentProjects = useRecentProjects()
  const [localLightControl] = useState(createLocalLightControl)
  const [initialProject] = useState(() => createInitialProject(initialProjectSource))
  const [modelPreferences, setModelPreferences] = useState(initialProject.modelPreferences)
  const [modelPreferencesOpen, setModelPreferencesOpen] = useState(false)
  const [loadedLightingCache, setLoadedLightingCache] = useState(initialProject.indirectLighting)
  const bakedLightingRef = useRef(initialProject.indirectLighting)
  const projectGeneration = useRef(0)
  const projectLoadRequest = useRef(0)
  const pendingDecision = useRef<((decision: EditorDecision) => void) | null>(null)
  const dialogSequence = useRef(0)
  const [editorDialog, setEditorDialog] = useState<{ id: number; options: EditorDialogOptions } | null>(null)
  const closeEditorDialog = (decision: EditorDecision) => {
    pendingDecision.current?.(decision)
    pendingDecision.current = null
    setEditorDialog(null)
  }
  const askEditor = (options: EditorDialogOptions) => new Promise<EditorDecision>(resolve => {
    pendingDecision.current?.({ action: 'cancel' })
    pendingDecision.current = resolve
    setEditorDialog({ id: ++dialogSequence.current, options })
  })
  useEffect(() => () => { pendingDecision.current?.({ action: 'cancel' }) }, [])
  const [loadFeedback, setLoadFeedback] = useState<{ error: boolean; message: string; offerFileInput?: boolean } | null>(null)
  const [floors, restoreFloors] = useState<FloorLevel[]>(initialProject.floors)
  const setFloors = useCallback((edit: FloorLevel[] | ((previous: FloorLevel[]) => FloorLevel[])) => {
    restoreFloors(previous => pairNewLightSwitches(previous, typeof edit === 'function' ? edit(previous) : edit, modelsById, createId))
  }, [])
  const currentFloorsRef = useRef(floors)
  useLayoutEffect(() => { currentFloorsRef.current = floors }, [floors])
  // ThreeDView already coalesces reconciliation after the controls paint.
  // Keep its incoming floors current: another deferred copy here can strand
  // undo/removal on an old snapshot after the plan and saved state have changed.
  const [projectLoadRevision, setProjectLoadRevision] = useState(0)
  const updateBakedLighting = useCallback((cache: SavedIndirectLighting | undefined) => {
    // A queued completion from the outgoing Canvas must not replace the new
    // project's portable cache, including before passive unmount cleanup runs.
    if (projectGeneration.current === projectLoadRevision) bakedLightingRef.current = cache
  }, [projectLoadRevision])
  useEffect(() => { traceEditorPreparation('plan-commit', projectLoadRevision, { walls: floors.reduce((sum, floor) => sum + floor.walls.length, 0) }) }, [floors, projectLoadRevision])
  const modelTransformPreviewRef = useRef<ModelTransformPreview | null>(null)
  useEffect(() => {
    // The view's live-floor ref now owns the committed transform while its
    // coalesced scene props catch up.
    if (modelTransformPreviewRef.current?.committed) modelTransformPreviewRef.current = null
  }, [floors])
  const [sunPosition, setSunPosition] = useState<SunPosition>(
    initialProject.sunPosition,
  )
  const [activeFloorId, setActiveFloorId] = useState<string>(
    initialProject.activeFloorId,
  )
  const [selectedFloorViewId, setSelectedFloorViewId] =
    useState<string>(initialProject.threeDView.floorViewId)
  // Keep 3D navigation independent of the floor being edited in the plan.
  const [threeDNavigationFloorId, setThreeDNavigationFloorId] = useState(initialProject.activeFloorId)
  const [diffuseProbeResolution, setDiffuseProbeResolution] = useState<DiffuseProbeResolution>(
    normalizeDiffuseProbeResolution(initialProject.threeDView.diffuseProbeResolution ?? initialProject.indirectLighting?.settings.diffuseProbeResolution),
  )
  const [exposureStops, setExposureStops] = useState(() => normalizeExposureStops(initialProject.threeDView.exposureStops))
  const [ambientLighting, setAmbientLighting] = useState(() => initialProject.threeDView.ambientLighting ?? ambientLightingPreferences(initialProject.indirectLighting?.settings))
  const [showImages, setShowImages] = useState(false)
  const threeDViewCameraRef = useRef<ThreeDViewCameraState>(
    initialProject.threeDView.camera,
  )
  const kitchenFrameCapture = useRef<ViewportFrameCapture | null>(null)
  const [cameraRestoreRequest, setCameraRestoreRequest] = useState({
    revision: 0,
    state: initialProject.threeDView.camera,
  })
  const floorplanViewportsRef = useRef(
    initialProject.twoDView.viewportsByFloorId,
  )
  const [floorplanRestoreRevision, setFloorplanRestoreRevision] = useState(0)
  const [wallKind, setWallKind] = useState<WallKind>(initialProject.wallKind)
  const [internalWallThickness, setInternalWallThickness] = useState(
    DEFAULT_INTERNAL_THICKNESS,
  )
  const [newWallHeight, setNewWallHeight] = useState(DEFAULT_ROOM_HEIGHT)
  const [wallTool, setWallTool] = useState<'add' | 'split' | null>(null)
  const [railPanel, setRailPanel] = useState<RailPanel | null>(null)
  const isAddingWall = wallTool === 'add'
  const isSplittingWall = wallTool === 'split'
  const exitWallTool = useCallback(() => setWallTool(null), [])
  const stopAddingWalls = useCallback(() => {
    setWallTool(null)
    setRailPanel('wall')
  }, [])
  const [isRoofMode, setIsRoofMode] = useState(false)
  const [roofViewFloorId, setRoofViewFloorId] = useState<string | null>(null)
  const [projectFileName, setProjectFileName] = useState(initialProjectSource === undefined ? PROJECT_FILE_NAME : 'colin_house_v2.json')
  //const [projectFileName, setProjectFileName] = useState('sharrose_road_2.json')
  //const [projectFileName, setProjectFileName] = useState('red_house_3.json')
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null)
  const [selectedRoomSignature, setSelectedRoomSignature] = useState<string | null>(
    null,
  )
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null)
  const [isPropertiesOpen, setIsPropertiesOpen] = useState(false)
  const [propertiesFullscreenHost, setPropertiesFullscreenHost] = useState<Element | null>(null)
  const openProperties = useCallback(() => setIsPropertiesOpen(true), [])
  useEffect(() => {
    const update = () => {
      const fullscreen = document.fullscreenElement
      setPropertiesFullscreenHost(fullscreen?.classList.contains('three-editor-pane') ? fullscreen : null)
    }
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  const [selectedRoofId, setSelectedRoofId] = useState<string | null>(null)
  const [roofPlacementPreview, setRoofPlacementPreview] =
    useState<RoofPlacementPreview | null>(null)
  const [selectedSurface, setSelectedSurface] =
    useState<SelectableSurface | null>(null)
  const [selectedWallIds, setSelectedWallIds] = useState<string[]>([])
  const [selectedModelIds, setSelectedModelIds] = useState<string[]>([])
  const editorGridRef = useRef<HTMLElement>(null)
  const historyPastRef = useRef<ProjectSnapshot[]>([])
  const historyFutureRef = useRef<ProjectSnapshot[]>([])
  const historyCoalesceRef = useRef<{ key: string; time: number } | null>(null)
  const [historyAvailability, setHistoryAvailability] = useState({
    canRedo: false,
    canUndo: false,
  })
  const [splitPercent, setSplitPercent] = useState(50)
  const [isResizingSplit, setIsResizingSplit] = useState(false)
  const [isModelSelectorOpen, setIsModelSelectorOpen] = useState(false)
  type BuilderRequest = { definition: ModelDefinition | null; folder?: string; catalogue?: boolean }
  const [windowBuilder, setWindowBuilder] = useState<(BuilderRequest & { fromPlacement?: true }) | null>(null)
  const [doorBuilder, setDoorBuilder] = useState<(BuilderRequest & { garage?: boolean }) | null>(null)
  const ActiveDoorBuilder = doorBuilder?.garage || doorBuilder?.definition?.doorDesign?.garage ? GarageDoorBuilder : DoorBuilder
  const [stairBuilder, setStairBuilder] = useState<(BuilderRequest & { placement?: { floorId: string; model: PlacedModel } }) | null>(null)
  const [pictureFrameBuilder, setPictureFrameBuilder] = useState<BuilderRequest | null>(null)
  const [kitchenUnitBuilder, setKitchenUnitBuilder] = useState<BuilderRequest | null>(null)
  const [kitchenDesignerOpen, setKitchenDesignerOpen] = useState(false)
  const objectBuilderOpen = Boolean(windowBuilder || doorBuilder || stairBuilder || pictureFrameBuilder || kitchenUnitBuilder || kitchenDesignerOpen)
  const catalogueBuilder = !!(windowBuilder ?? doorBuilder ?? stairBuilder ?? pictureFrameBuilder ?? kitchenUnitBuilder)?.catalogue
  type ModelSelectorOptions = { folder?: string }
  const [modelSelectorLocation, setModelSelectorLocation] =
    useState<{ root?: ModelLibraryRoot } & ModelSelectorOptions>({})
  const [recentObjectIds, setRecentObjectIds] = useState(readRecentObjectIds)
  useEffect(() => saveRecentObjectIds(recentObjectIds), [recentObjectIds])
  const [publicCatalogue, setPublicCatalogue] = useState<ObjectCatalogue>({})
  const [publicObjectFolders, setPublicObjectFolders] = useState<string[]>([])
  const [materialCatalogue, setMaterialCatalogue] = useState(emptyMaterialCatalogue)
  const [personalCatalogue, setPersonalCatalogue] = useState<ObjectCatalogue>(readPersonalObjectCatalogue)
  const [pendingModelId, setPendingModelId] = useState<string | null>(null)
  const [catalogueAccountOpen, setCatalogueAccountOpen] = useState(false)
  const [isMaterialEditorOpen, setIsMaterialEditorOpen] = useState(false)
  const { session: portalSession, checking: checkingPortal } = usePortalSession(catalogueAccountOpen)
  const portalAdminToken = portalSession?.user.role === 'admin' ? portalSession.token : null
  const objectBrowserVisible = isModelSelectorOpen && !catalogueAccountOpen
  const [workspaceDialog, setWorkspaceDialog] = useState<'account' | 'open' | null>(null)
  const isAccountOpen = workspaceDialog !== null
  const workspaceSignedIn = useRef(false)
  useEffect(() => {
    if (!workspaceEnabled) return
    const controller = new AbortController()
    void workspaceClient.session(controller.signal).then(session => {
      if (!controller.signal.aborted) workspaceSignedIn.current = !!session.user
    }).catch(() => {})
    return () => controller.abort()
  }, [])
  const [saveDestination, setSaveDestination] = useState<ProjectSaveDestination | null>(null)
  const [isSavingProject, setIsSavingProject] = useState(false)
  const deviceSavePickerRef = useRef<AbortController | null>(null)
  const [cloudSaveRequested, setCloudSaveRequested] = useState(false)
  const [isEngineConsoleOpen, setIsEngineConsoleOpen] = useState(false)
  const [clipboardItem, setClipboardItem] = useState<ClipboardItem | null>(null)
  const [historyVersion, setHistoryVersion] = useState(0)
  const [editorSettings, setEditorSettings] = useState(readEditorSettings)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [kitchenAreaOverlay, setKitchenAreaOverlay] = useState<KitchenAreaOverlay | null>(null)
  const [kitchenZoneDraft, setKitchenZoneDraft] = useState<{
    floorId: string; project: number; sketch: KitchenZoneSketch
  } | null>(null)
  const [assistantPreview, setAssistantPreview] = useState<{ proposal: DesignProposal; previewFloors: FloorLevel[]; floors: FloorLevel[]; revision: string;
    stair?: FloorEdits['stair']; overlays?: FloorEdits['overlays']; modelDefinitions?: ModelDefinition[] } | null>(null)
  const [modelAssetVersion, setModelAssetVersion] = useState(0)
  const [sceneRevision, setSceneRevision] = useState(0)
  const [availableMaterials, setAvailableMaterials] = useState(
    () => [...surfaceMaterialCatalog],
  )
  const [personalLibrary, setPersonalLibrary] = useState(() => ({ materials: [] as SurfaceMaterialProduct[], removedIds: new Set<string>() }))
  const personalMaterials = personalLibrary.materials
  const [personalLibraryStatus, setPersonalLibraryStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const personalLibraryRead = useRef(0)
  const materialBrowserItems = useMemo(() => [
    ...availableMaterials.filter(material => !isLocalMaterial(material)), ...personalMaterials,
  ], [availableMaterials, personalMaterials])
  const selectableMaterials = useMemo(() => availableMaterials.filter(material => !personalLibrary.removedIds.has(material.id)), [availableMaterials, personalLibrary.removedIds])
  const stillMaterials = useMemo(() => selectableMaterials.filter(material => !material.videoClip), [selectableMaterials])
  const builderMaterials = catalogueBuilder ? stillMaterials.filter(material => !isLocalMaterial(material)) : stillMaterials
  const doorMaterials = useMemo(() => {
    const choices = new Map(stillMaterials.map(material => [material.id, material]))
    for (const material of personalMaterials) {
      if (material.videoClip) choices.delete(material.id)
      else choices.set(material.id, material)
    }
    for (const copy of doorBuilder?.definition?.catalogueFinishes ?? []) choices.set(copy.id, copy)
    return [...choices.values()]
  }, [stillMaterials, personalMaterials, doorBuilder?.definition])
  const [availableModels, setAvailableModels] = useState(() => [...modelLibrary])
  const browsableModels = useMemo(() => availableModels.filter(model => !isFloorPlanImportModel(model.id) &&
    !model.windowDesign?.rebatedSashes && !model.kitchenUnitDesign?.styleId).map(model => {
      const entry = (getModelLibraryRoot(model) === 'public' ? publicCatalogue : personalCatalogue)[model.id]
      const source = applyCataloguePlacement(entry?.model ?? model, entry)
      return entry?.name || entry?.tags ? { ...source, name: entry.name ?? source.name, tags: entry.tags ?? source.tags } : source
    }), [availableModels, publicCatalogue, personalCatalogue])
  const portalModelsRef = useRef<ModelDefinition[]>([])
  const [surfaceAssignments, setSurfaceAssignments] = useState<
    SurfaceMaterialAssignment[]
  >(initialProject.surfaceAssignments)
  const lastCleanProjectRef = useRef<ReturnType<typeof getCleanProjectState> | null>(null)
  // useRef evaluates its argument on every render. Serialising the embedded
  // house there blocked selection/menu updates even though the value was ignored.
  if (lastCleanProjectRef.current === null) {
    lastCleanProjectRef.current = getCleanProjectState(initialProject)
  }
  useEffect(() => installViewportInputPriority(window), [])

  const updateThreeDViewCameraState = useCallback(
    (cameraState: ThreeDViewCameraState) => {
      threeDViewCameraRef.current = cameraState
    },
    [],
  )

  const restoreThreeDViewCameraState = (cameraState: ThreeDViewCameraState) => {
    threeDViewCameraRef.current = cameraState
    setCameraRestoreRequest((currentRequest) => ({
      revision: currentRequest.revision + 1,
      state: cameraState,
    }))
  }

  const updateFloorplanViewport = useCallback(
    (floorId: string, viewport: FloorplanViewportState) => {
      floorplanViewportsRef.current = {
        ...floorplanViewportsRef.current,
        [floorId]: viewport,
      }
    },
    [],
  )

  const restoreTwoDViewState = (twoDView: SavedTwoDViewState) => {
    floorplanViewportsRef.current = structuredClone(twoDView.viewportsByFloorId)
    setFloorplanRestoreRevision((revision) => revision + 1)
  }

  const refreshPortalCatalog = useCallback(async (preserveSavedDefinitions = false) => {
    try {
      const catalog = await loadPortalCatalog()
      console.info(
        `[HouseDesigner] Loaded portal catalog: ${catalog.models.length} models, ${catalog.materials.length} materials`,
      )
      registerRuntimeSurfaceMaterials(catalog.materials)
      setPublicCatalogue(catalog.catalogueLayout ?? {})
      setPublicObjectFolders(catalog.catalogueFolders ?? [])
      setMaterialCatalogue(catalog.materialCatalogue ?? emptyMaterialCatalogue)
      portalModelsRef.current = catalog.models
      registerRuntimeModels(retainProjectModels(catalog.models, currentFloorsRef.current, modelsById, preserveSavedDefinitions))
      const overrides = modelLibrary.flatMap(model => {
        const next = applyCataloguePlacement(model, catalog.catalogueLayout?.[model.id])
        return next === model ? [] : [next]
      })
      registerParametricModels(overrides)
      setFloors(current => current.some(floor => floor.models.some(m => m.awaitingLightSwitch)) ? [...current] : current)
      setAvailableMaterials([...surfaceMaterialCatalog])
      setAvailableModels([...modelLibrary])
      setModelAssetVersion((version) => version + 1)
    } catch (error) {
      console.warn(
        error instanceof Error ? error.message : 'Could not load uploaded assets',
      )
    }
  }, [])

  useEffect(() => {
    void refreshPortalCatalog(true)
  }, [refreshPortalCatalog])

  const refreshPersonalLibrary = useCallback(async () => {
    const request = ++personalLibraryRead.current
    setPersonalLibraryStatus('loading')
    try {
      const library = await loadPersonalMaterialLibrary()
      const materials = library.materials
      if (request !== personalLibraryRead.current) return
      setPersonalLibrary(library)
      setPersonalLibraryStatus('ready')
      // Pickers can use new library items without changing a finish already rendered by this house.
      const missing = materials.filter(material => !surfaceMaterialsById.has(material.id))
      if (missing.length) {
        registerLocalSurfaceMaterials(missing)
        setAvailableMaterials([...surfaceMaterialCatalog])
      }
    } catch (error) {
      if (request !== personalLibraryRead.current) return
      console.warn('Could not read My materials:', error)
      setPersonalLibraryStatus('error')
    }
  }, [])

  useEffect(() => {
    const unsubscribe = subscribeLocalMaterials(refreshPersonalLibrary)
    void refreshPersonalLibrary()
    return () => { unsubscribe(); personalLibraryRead.current++ }
  }, [refreshPersonalLibrary])

  const openMaterialEditor = () => {
    void refreshPersonalLibrary()
    setIsMaterialEditorOpen(true)
  }

  useEffect(() => {
    let cancelled = false
    void loadLocalModelLibrary().then(models => {
      if (cancelled) return
      const catalogue = readPersonalObjectCatalogue()
      registerParametricModels(models.flatMap(model => {
        const existing = modelsById.get(model.id)
        const next = applyCataloguePlacement(existing ?? model, catalogue[model.id])
        return next === existing ? [] : [next]
      }))
      setAvailableModels([...modelLibrary])
    }).catch(error => console.warn('Could not read My objects:', error))
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    void loadWindowLibrary().then(windows => {
      if (cancelled) return
      // A design embedded in the currently loaded project takes precedence.
      registerWindowModels(windows.filter(model => !modelsById.has(model.id)))
      setAvailableModels([...modelLibrary])
    }).catch(error => console.warn('Could not read My windows:', error))
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    void loadStairLibrary().then(stairs => {
      if (cancelled) return
      registerStairModels(stairs.filter(model => !modelsById.has(model.id)))
      setAvailableModels([...modelLibrary])
    }).catch(error => console.warn('Could not read My stairs:', error))
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    void loadPictureFrameLibrary().then(frames => {
      if (cancelled) return
      registerPictureFrameModels(frames.filter(model => !modelsById.has(model.id)))
      setAvailableModels([...modelLibrary])
    }).catch(error => console.warn('Could not read saved picture frames:', error))
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    void loadDoorLibrary().then(doors => {
      if (cancelled) return
      registerDoorModels(doors.filter(model => !modelsById.has(model.id)))
      setAvailableModels([...modelLibrary])
    }).catch(error => console.warn('Could not read saved doors:', error))
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    void loadKitchenUnitLibrary().then(units => {
      if (cancelled) return
      registerKitchenUnitModels(units.filter(model => !modelsById.has(model.id)))
      setAvailableModels([...modelLibrary])
    }).catch(error => console.warn('Could not read saved kitchen units:', error))
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (modelAssetVersion <= 0) {
      return
    }

    setFloors((currentFloors) =>
      currentFloors.map((floor) => normalizeFloor(floor, modelsById)),
    )
    setSceneRevision((currentRevision) => currentRevision + 1)
  }, [modelAssetVersion])

  const getProjectSnapshot = (): ProjectSnapshot => ({
    threeDNavigationFloorId,
    activeFloorId,
    floors,
    modelDefinitions: getSavedProjectModelDefinitions(floors),
    modelPreferences,
    materialDefinitions: collectLocalMaterialDefinitions({ floors, surfaceAssignments, modelDefinitions: getSavedProjectModelDefinitions(floors) }, surfaceMaterialCatalog),
    selectedFloorViewId,
    selectedModelId,
    selectedModelIds,
    selectedRoofId,
    selectedRoomSignature,
    selectedSurface,
    selectedWallId,
    selectedWallIds,
    sunPosition,
    surfaceAssignments,
    threeDView: {
      camera: structuredClone(threeDViewCameraRef.current),
      floorViewId: selectedFloorViewId,
      diffuseProbeResolution,
      exposureStops,
      ambientLighting,
    },
    twoDView: normalizeSavedTwoDViewState(
      { viewportsByFloorId: floorplanViewportsRef.current },
      floors.map((floor) => floor.id),
    ),
    wallKind,
  })

  const getCurrentSavedProject = (): SavedProject => {
    const normalizedFloors = floors.map((floor) =>
      normalizeFloor(floor, modelsById),
    )

    return {
      activeFloorId,
      floors: normalizedFloors,
      modelDefinitions: getSavedProjectModelDefinitions(normalizedFloors),
      modelPreferences,
      materialDefinitions: collectLocalMaterialDefinitions({ floors: normalizedFloors, surfaceAssignments, modelDefinitions: getSavedProjectModelDefinitions(normalizedFloors) }, surfaceMaterialCatalog),
      sunPosition,
      surfaceAssignments,
      threeDView: {
        camera: structuredClone(threeDViewCameraRef.current),
        floorViewId: selectedFloorViewId,
        diffuseProbeResolution,
        exposureStops,
        ambientLighting,
      },
      twoDView: normalizeSavedTwoDViewState(
        { viewportsByFloorId: floorplanViewportsRef.current },
        normalizedFloors.map((floor) => floor.id),
      ),
      wallKind,
    }
  }

  const restoreProjectSnapshot = (snapshot: ProjectSnapshot) => {
    if (snapshot.materialDefinitions) {
      registerLocalSurfaceMaterials(snapshot.materialDefinitions)
      setAvailableMaterials([...surfaceMaterialCatalog])
    }
    if (snapshot.modelDefinitions) {
      const personalDefinitions = snapshot.modelDefinitions.filter(model => getModelLibraryRoot(model) === 'mine')
      const personalModels = modelLibrary.filter(model => getModelLibraryRoot(model) === 'mine')
      const restoredIds = new Set(personalDefinitions.map(model => model.id))
      const removedWindows = personalModels.filter(model => model.windowDesign && !restoredIds.has(model.id)).map(model => model.id)
      void removeWindowsFromLibrary(removedWindows).catch(error => console.warn('Could not undo local window:', error))
      const removedStairs = personalModels.filter(model => model.stairDesign && !restoredIds.has(model.id)).map(model => model.id)
      void removeStairsFromLibrary(removedStairs).catch(error => console.warn('Could not undo local stairs:', error))
      const removedFrames = personalModels.filter(model => model.pictureFrameDesign && !restoredIds.has(model.id)).map(model => model.id)
      void removePictureFramesFromLibrary(removedFrames).catch(error => console.warn('Could not undo local picture frames:', error))
      const removedUnits = personalModels.filter(model => model.kitchenUnitDesign && !restoredIds.has(model.id)).map(model => model.id)
      void removeKitchenUnitsFromLibrary(removedUnits).catch(error => console.warn('Could not undo local kitchen units:', error))
      const removedDoors = personalModels.filter(model => model.doorDesign && !restoredIds.has(model.id)).map(model => model.id)
      void removeDoorsFromLibrary(removedDoors).catch(error => console.warn('Could not undo local doors:', error))
      registerWindowModels(personalDefinitions.filter(model => model.windowDesign), true)
      registerDoorModels(personalDefinitions.filter(model => model.doorDesign), true)
      registerStairModels(personalDefinitions.filter(model => model.stairDesign), true)
      registerPictureFrameModels(personalDefinitions.filter(model => model.pictureFrameDesign), true)
      registerKitchenUnitModels(personalDefinitions.filter(model => model.kitchenUnitDesign), true)
      registerRuntimeModels(mergeProjectModelDefinitions(portalModelsRef.current,
        snapshot.modelDefinitions.filter(model => model.id.startsWith(catalogueDesignPrefix) || !getModelBuilderType(model))))
      setAvailableModels([...modelLibrary])
      setSceneRevision(revision => revision + 1)
      for (const model of personalDefinitions.filter(model => model.windowDesign)) {
        void saveWindowToLibrary(model).catch(error => console.warn('Could not restore local window:', error))
      }
      for (const model of personalDefinitions.filter(model => model.doorDesign)) {
        void saveDoorToLibrary(model).catch(error => console.warn('Could not restore local door:', error))
      }
      for (const model of personalDefinitions.filter(model => model.stairDesign)) {
        void saveStairToLibrary(model).catch(error => console.warn('Could not restore local stairs:', error))
      }
      for (const model of personalDefinitions.filter(model => model.pictureFrameDesign)) {
        void savePictureFrameToLibrary(model).catch(error => console.warn('Could not restore local picture frames:', error))
      }
      for (const model of personalDefinitions.filter(model => model.kitchenUnitDesign)) {
        void saveKitchenUnitToLibrary(model).catch(error => console.warn('Could not restore local kitchen units:', error))
      }
    }
    localLightControl.restore(snapshot.floors.flatMap(floor => floor.models.filter(model => modelsById.get(model.modelId)?.isLight)
      .map(model => [model.id, model.lightEnabled !== false] as const)))
    restoreFloors(snapshot.floors.map((floor) => normalizeFloor(floor, modelsById)))
    setActiveFloorId(snapshot.activeFloorId)
    setThreeDNavigationFloorId(snapshot.threeDNavigationFloorId)
    setSelectedFloorViewId(snapshot.selectedFloorViewId)
    if (snapshot.threeDView) {
      restoreThreeDViewCameraState(snapshot.threeDView.camera)
      setDiffuseProbeResolution(normalizeDiffuseProbeResolution(snapshot.threeDView.diffuseProbeResolution))
      setExposureStops(normalizeExposureStops(snapshot.threeDView.exposureStops))
      setAmbientLighting(snapshot.threeDView.ambientLighting ?? ambientLightingPreferences())
    }
    if (snapshot.twoDView) {
      restoreTwoDViewState(
        normalizeSavedTwoDViewState(
          snapshot.twoDView,
          snapshot.floors.map((floor) => floor.id),
        ),
      )
    }
    setSelectedModelId(snapshot.selectedModelId)
    setSelectedModelIds(snapshot.selectedModelIds)
    setSelectedRoofId(snapshot.selectedRoofId ?? null)
    setSelectedRoomSignature(snapshot.selectedRoomSignature)
    setSelectedSurface(snapshot.selectedSurface ?? null)
    setSelectedWallId(snapshot.selectedWallId)
    setSelectedWallIds(snapshot.selectedWallIds)
    setSunPosition(normalizeSunPosition(snapshot.sunPosition))
    setSurfaceAssignments(snapshot.surfaceAssignments ?? [])
    setWallKind(snapshot.wallKind)
    setModelPreferences(normalizeModelPreferences(snapshot.modelPreferences))
    setWallTool(null)
  }

  const updateHistoryAvailability = () => {
    setHistoryAvailability({
      canRedo: historyFutureRef.current.length > 0,
      canUndo: historyPastRef.current.length > 0,
    })
  }

  const syncWallOpeningsForModelIfNeeded = (
    floor: FloorLevel,
    modelId: string,
  ) => {
    const definition = modelsById.get(modelId)

    return definition?.wallMount ? syncWallOpenings(floor, modelsById) : syncDormerWindows(floor, modelsById)
  }

  const recordHistory = (coalesceKey?: string) => {
    // This helper is only invoked from event/update handlers, not during render.
    // eslint-disable-next-line react-hooks/purity
    const now = Date.now()
    const previousCoalesce = historyCoalesceRef.current

    if (
      coalesceKey &&
      previousCoalesce?.key === coalesceKey &&
      now - previousCoalesce.time < 600
    ) {
      historyCoalesceRef.current = { key: coalesceKey, time: now }
      return
    }

    historyPastRef.current = [
      ...historyPastRef.current.slice(-79),
      cloneProjectSnapshot(getProjectSnapshot()),
    ]
    historyFutureRef.current = []
    historyCoalesceRef.current = coalesceKey ? { key: coalesceKey, time: now } : null
    updateHistoryAvailability()
    setHistoryVersion((version) => version + 1)
  }

  const undo = () => {
    const previousSnapshot = historyPastRef.current.at(-1)

    if (!previousSnapshot) {
      return
    }

    historyPastRef.current = historyPastRef.current.slice(0, -1)
    historyFutureRef.current = [
      cloneProjectSnapshot(getProjectSnapshot()),
      ...historyFutureRef.current,
    ]
    historyCoalesceRef.current = null
    restoreProjectSnapshot(previousSnapshot)
    updateHistoryAvailability()
    setHistoryVersion((version) => version + 1)
  }

  const redo = () => {
    const nextSnapshot = historyFutureRef.current[0]

    if (!nextSnapshot) {
      return
    }

    historyFutureRef.current = historyFutureRef.current.slice(1)
    historyPastRef.current = [
      ...historyPastRef.current,
      cloneProjectSnapshot(getProjectSnapshot()),
    ]
    historyCoalesceRef.current = null
    restoreProjectSnapshot(nextSnapshot)
    updateHistoryAvailability()
    setHistoryVersion((version) => version + 1)
  }

  const updateRoomLabel = (floorId: string, signature: string, updates: { name?: string; labelPosition?: Point }) => {
    const room = currentFloorsRef.current.find(floor => floor.id === floorId)?.rooms.find(item => item.signature === signature)
    if (!room || (updates.name ?? room.name) === room.name &&
      (!updates.labelPosition || room.labelPosition?.x === updates.labelPosition.x && room.labelPosition.y === updates.labelPosition.y)) return
    recordHistory()
    setFloors(current => current.map(floor => floor.id === floorId ? {
      ...floor, rooms: floor.rooms.map(item => item.signature === signature ? { ...item, ...updates } : item),
    } : floor))
  }

  const renameRoomFromPlan = async (floorId: string, signature: string) => {
    const room = currentFloorsRef.current.find(floor => floor.id === floorId)?.rooms.find(item => item.signature === signature)
    if (!room) return
    const generation = projectGeneration.current
    const decision = await askEditor({
      title: 'Rename room', message: 'Enter the name to show on the floor plan.',
      input: { label: 'Room name', initialValue: room.name }, cancelLabel: 'Cancel', acceptLabel: 'Rename',
    })
    if (decision.action === 'accept' && generation === projectGeneration.current) {
      updateRoomLabel(floorId, signature, { name: decision.value })
    }
  }

  useEffect(() => {
    // Room labels are user metadata attached to the detected room.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFloors((currentFloors) => {
      let changed = false

      const nextFloors = currentFloors.map((inputFloor) => {
        const floor = syncDormerWindows(inputFloor, modelsById)
        if (floor !== inputFloor) changed = true
        const detectedRooms = buildWallTopology(floor.walls, { floorFootprints: floor.floorFootprints }).rooms
        const roomMetadataBySignature = new Map(
          (floor.rooms ?? []).map((room) => [room.signature, room]),
        )
        const rooms = detectedRooms.map((detectedRoom, index) => {
          const existingRoom = roomMetadataBySignature.get(detectedRoom.signature)

          return (
            existingRoom ?? {
              id: createId(),
              name: `Room ${index + 1}`,
              signature: detectedRoom.signature,
            }
          )
        })

        const roomSignaturesChanged =
          rooms.length !== (floor.rooms ?? []).length ||
          rooms.some((room, index) => room.signature !== floor.rooms?.[index]?.signature)

        if (roomSignaturesChanged) {
          changed = true
          return {
            ...floor,
            rooms,
          }
        }

        return floor
      })

      return changed ? nextFloors : currentFloors
    })
  }, [floors])

  useEffect(() => {
    if (!isResizingSplit) {
      return
    }

    const handlePointerMove = (event: PointerEvent) => {
      const editorGrid = editorGridRef.current

      if (!editorGrid) {
        return
      }

      const bounds = editorGrid.getBoundingClientRect()
      const nextPercent = ((event.clientX - bounds.left) / bounds.width) * 100

      setSplitPercent(Math.min(75, Math.max(25, nextPercent)))
    }
    const stopResizing = () => setIsResizingSplit(false)

    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', stopResizing)
    window.addEventListener('pointercancel', stopResizing)

    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', stopResizing)
      window.removeEventListener('pointercancel', stopResizing)
    }
  }, [isResizingSplit])

  const addWall = (wall: Pick<Wall, 'start' | 'end'>) => {
    const targetFloor =
      floors.find((floor) => floor.id === activeFloorId) ?? floors[0]
    const id = createId()
    const nextWall: Wall = {
      ...wall,
      id,
      kind: wallKind,
      allowRoofClipHeight: targetFloor.floorFootprints?.length ? true : undefined,
      thickness: wallKind === 'external' ? DEFAULT_THICKNESS : internalWallThickness,
      height: Math.min(newWallHeight, MAX_WALL_HEIGHT_METERS),
    }

    if (
      !wallHasValidGeometry(wall) ||
      wallDuplicatesExistingSegment(wall, targetFloor.walls) ||
      wallEditCollapsesGeometry(targetFloor.walls, [...targetFloor.walls, nextWall])
    ) {
      console.warn('[HouseDesigner] Ignored invalid wall geometry.', wall)
      return
    }

    recordHistory()

    setFloors((currentFloors) =>
      currentFloors.map((floor) =>
        floor.id === activeFloorId
          ? {
              ...floor,
              walls: [...floor.walls, nextWall],
            }
          : floor,
      ),
    )
    setSelectedWallId(id)
    setSelectedWallIds([id])
    setSelectedRoomSignature(null)
    setSelectedModelId(null)
    setSelectedModelIds([])
    setSelectedRoofId(null)
  }

  const splitWall = (wallId: string, offset: number) => {
    const floor = floors.find(candidate => candidate.id === activeFloorId) ?? floors[0]
    const split = splitFloorWall(floor, wallId, offset, createId())
    if (!split || wallEditCollapsesGeometry(floor.walls, split.floor.walls)) return

    const nextFloor = syncWallOpenings(split.floor, modelsById)
    const nextAssignments = remapSplitWallFinishes(surfaceAssignments, split, nextFloor, createId)
    recordHistory()
    setFloors(current => current.map(candidate => candidate.id === floor.id ? nextFloor : candidate))
    setSurfaceAssignments(nextAssignments)
    setSelectedWallId(split.second.id)
    setSelectedWallIds([split.second.id])
    setSelectedRoomSignature(null)
    setSelectedModelId(null)
    setSelectedModelIds([])
    setSelectedRoofId(null)
    setSelectedSurface(null)
  }

  const joinWalls = (wallIds: string[]) => {
    const floor = floors.find(candidate => candidate.id === activeFloorId) ?? floors[0]
    const chain = getWallJoinChain(floor.walls, wallIds, buildWallTopology(floor.walls, { detectRooms: false }))
    if (!chain) return

    const result = joinFloorWalls(floor, chain, createId())
    if (!wallHasValidGeometry(result.joined) ||
      wallDuplicatesExistingSegment(result.joined, result.floor.walls, result.joined.id) ||
      wallEditCollapsesGeometry(floor.walls, result.floor.walls)) return

    const nextModels = updateWallAttachedModels(result.floor.models, result.joined, { walls: result.floor.walls, definitions: modelsById })
    const nextFloor = syncWallOpenings({ ...result.floor, models: nextModels }, modelsById)
    const nextAssignments = remapJoinedWallFinishes(surfaceAssignments, result, nextFloor)
    const preserved = preserveJoinedWallRooms(floor, nextFloor, nextAssignments)
    recordHistory()
    setFloors(current => current.map(candidate => candidate.id === floor.id ? preserved.floor : candidate))
    setSurfaceAssignments(preserved.assignments)
    selectWall(result.joined.id)
  }

  const deleteObjects = (selection: ObjectDeletion) => {
    const next = deleteProjectObjects(floors, surfaceAssignments, selection, modelsById)
    if (!next) return
    recordHistory()
    setFloors(next.floors)
    setSurfaceAssignments(next.assignments)
    clearThreeDSelection()
  }

  const fillUnfittedOpening = (wallId: string, openingId: string) => {
    const wall = activeFloor.walls.find(w => w.id === wallId)
    if (!wall?.openings?.some(o => o.id === openingId && o.unfitted)) return
    recordHistory()
    setFloors(current => current.map(floor => floor.id !== activeFloor.id ? floor : {
      ...floor, walls: floor.walls.map(w => w.id !== wallId ? w : {
        ...w, openings: w.openings?.filter(o => o.id !== openingId || !o.unfitted),
      }),
    }))
    setSurfaceAssignments(current => current.filter(({ target }) => !(target.type === 'portal-floor' &&
      target.floorId === activeFloor.id && target.wallId === wallId && target.openingId === openingId)))
  }

  const deleteModelSelection = (targetId: string) => {
    deleteObjects({ modelIds: selectedModelIds.includes(targetId) ? selectedModelIds : [targetId] })
  }

  const addFloor = ({ copyExternalWalls }: { copyExternalWalls: boolean }) => {
    recordHistory()
    const floorNumber = floors.length
    const id = createId()
    const previousFloor = floors[floors.length - 1]
    const previousElevation = previousFloor
      ? previousFloor.elevation + previousFloor.roomHeight + previousFloor.slabThickness
      : 0

    setFloors((currentFloors) => [
      ...currentFloors,
      {
        id,
        name: `Floor ${floorNumber}`,
        elevation: previousElevation,
        models: [],
        roofs: [],
        rooms: [],
        roomHeight: DEFAULT_ROOM_HEIGHT,
        slabThickness: DEFAULT_SLAB_THICKNESS,
        walls:
          copyExternalWalls && previousFloor
            ? getFloorEnvelopeWalls(previousFloor.walls)
                .map((wall) => ({
                  ...wall,
                  id: createId(),
                  height: DEFAULT_ROOM_HEIGHT,
                  kind: 'external' as const,
                  openings: undefined,
                }))
            : [],
      },
    ])
    setActiveFloorId(id)
    setSelectedFloorViewId(ALL_FLOORS_VIEW_ID)
    setSelectedWallId(null)
    setSelectedWallIds([])
    setSelectedRoomSignature(null)
    setSelectedModelId(null)
    setSelectedModelIds([])
    setSelectedRoofId(null)
    setWallTool(null)
  }

  const addCeilingLoftFloor = () => {
    const loft = createCeilingLoftFloor(floors, activeFloorId, createId())
    if (!loft) return
    recordHistory()
    const sourceViewport = floorplanViewportsRef.current[activeFloorId]
    if (sourceViewport) {
      floorplanViewportsRef.current = {
        ...floorplanViewportsRef.current,
        [loft.id]: { ...sourceViewport },
      }
    }
    setFloors(currentFloors => [...currentFloors, loft])
    setActiveFloorId(loft.id)
    setSelectedFloorViewId(ALL_FLOORS_VIEW_ID)
    setSelectedWallId(null)
    setSelectedWallIds([])
    setSelectedRoomSignature(null)
    setSelectedSurface(null)
    setSelectedModelId(null)
    setSelectedModelIds([])
    setSelectedRoofId(null)
    setWallTool(null)
    setIsRoofMode(false)
  }

  const updateActiveFloorSlabThickness = (slabThickness: number) => {
    const targetFloor = floors.find((floor) => floor.id === activeFloorId)

    if (!targetFloor || Math.abs(targetFloor.slabThickness - slabThickness) <= 0.000001) {
      return
    }

    const elevationDelta = slabThickness - targetFloor.slabThickness
    recordHistory()
    setFloors((currentFloors) =>
      currentFloors.map((floor) => {
        if (floor.id === targetFloor.id) {
          return {
            ...floor,
            slabThickness,
          }
        }

        return floor.elevation > targetFloor.elevation
          ? {
              ...floor,
              elevation: floor.elevation + elevationDelta,
            }
          : floor
      }),
    )
  }

  const updateActiveFloorCeilingMode = (ceilingMode: NonNullable<FloorLevel['ceilingMode']>) => {
    const target = floors.find(floor => floor.id === activeFloorId)
    if (!target || (target.ceilingMode ?? 'horizontal') === ceilingMode) return
    recordHistory()
    setFloors(current => current.map(floor => floor.id === activeFloorId ? { ...floor, ceilingMode } : floor))
    setSelectedSurface(null)
  }

  const deleteActiveFloor = async () => {
    if (floors.length <= 1) {
      return
    }

    const activeFloorIndex = floors.findIndex((floor) => floor.id === activeFloorId)
    const floorToDelete =
      activeFloorIndex >= 0 ? floors[activeFloorIndex] : activeFloor
    const generation = projectGeneration.current
    const decision = await askEditor({
      title: `Delete ${floorToDelete.name}?`,
      message: 'This removes the floor and everything on it. You can undo this change.',
      cancelLabel: 'Cancel', acceptLabel: 'Delete floor', destructive: true,
    })
    if (decision.action !== 'accept' || generation !== projectGeneration.current) return

    recordHistory()
    const fallbackFloor =
      floors[activeFloorIndex - 1] ??
      floors[activeFloorIndex + 1] ??
      floors.find((floor) => floor.id !== floorToDelete.id)

    if (!fallbackFloor) {
      return
    }

    setFloors((currentFloors) =>
      currentFloors.filter((floor) => floor.id !== floorToDelete.id),
    )
    setActiveFloorId(fallbackFloor.id)
    setSelectedFloorViewId(current => current === floorToDelete.id ? ALL_FLOORS_VIEW_ID : current)
    setThreeDNavigationFloorId(current => current === floorToDelete.id ? fallbackFloor.id : current)
    setSelectedWallId(null)
    setSelectedWallIds([])
    setSelectedRoomSignature(null)
    setSelectedModelId(null)
    setSelectedModelIds([])
    setSelectedRoofId(null)
    setWallTool(null)
  }

  const addRoof = ({
    leanToProjection,
    asymmetricSides,
    mountSide,
    ridgeOffset,
    ridgeHeight,
    ridgeHeightTargetRoofId,
    heightOffset,
    fitSupportingWalls,
    clipsGeometry,
    allowInteriorSkin,
    interiorSkinDepth,
    thickness,
    bayOutline,
    bayRoofStyle,
    bayRidgeLength,
    depth,
    floorId,
    overhangEnd,
    overhangPitchDegrees,
    soffitColor,
    overhangSide,
    overhangSideNegative,
    overhangSidePositive,
    pitchDegrees,
    position,
    ridgeEndChamfer,
    ridgeStartChamfer,
    rotation,
    supportDepth,
    supportPosition,
    supportWidth,
    type,
    width,
  }: RoofCreateOptions) => {
    const targetFloor = floors.find((floor) => floor.id === floorId)
    if (!targetFloor) return
    const bounds = getFloorWallBounds(targetFloor)
    const roofWidth = Math.max(0.3, width)
    const roofDepth = Math.max(depth ?? bounds?.depth ?? roofWidth, 0.3)
    const endOverhang = Math.max(0, overhangEnd ?? 0)
    const sideOverhang = Math.max(0, overhangSide ?? 0)
    const negativeSideOverhang = Math.max(
      0,
      overhangSideNegative ?? overhangSide ?? 0,
    )
    const positiveSideOverhang = Math.max(
      0,
      overhangSidePositive ?? overhangSide ?? 0,
    )
    const roofRotation = rotation ?? 0
    const roofPosition = position ?? bounds?.center ?? { x: 0, y: 0 }
    const supportWidthFallback =
      type === 'hip'
        ? undefined
        : Math.max(
            0.3,
            roofWidth -
              negativeSideOverhang -
              (type === 'lean-to' ? 0 : positiveSideOverhang),
          )
    const supportDepthFallback =
      type === 'hip'
        ? undefined
        : Math.max(0.3, roofDepth - endOverhang * 2)
    const fallbackSupportLocalOffset =
      type === 'hip'
        ? { x: 0, y: 0 }
        : {
            x:
              type === 'lean-to'
                ? negativeSideOverhang / 2
                : (negativeSideOverhang - positiveSideOverhang) / 2,
            y: 0,
          }
    const fallbackSupportOffset = rotatePlanOffset(
      fallbackSupportLocalOffset,
      roofRotation,
    )
    const supportPositionFallback =
      type === 'hip'
        ? undefined
        : {
            x: roofPosition.x + fallbackSupportOffset.x,
            y: roofPosition.y + fallbackSupportOffset.y,
          }
    const roof: RoofStructure = {
      leanToProjection: type === 'lean-to' ? leanToProjection : undefined,
      asymmetricSides: type === 'up-and-over' && asymmetricSides === true,
      mountSide: type === 'up-and-over' ? mountSide : undefined,
      ridgeOffset: type === 'up-and-over' ? ridgeOffset : undefined,
      ridgeHeight: type === 'up-and-over' ? ridgeHeight : undefined,
      ridgeHeightTargetRoofId: type === 'up-and-over' ? ridgeHeightTargetRoofId : undefined,
      fitSupportingWalls: fitSupportingWalls === true,
      clipsGeometry: clipsGeometry !== false,
      allowInteriorSkin: allowInteriorSkin === true,
      interiorSkinDepth,
      thickness,
      bayOutline: type === 'bay' ? bayOutline : undefined,
      bayRoofStyle: type === 'bay' ? bayRoofStyle : undefined,
      bayRidgeLength: type === 'bay' ? bayRidgeLength : undefined,
      depth: roofDepth,
      heightOffset: heightOffset ?? 0,
      id: createId(),
      overhangEnd: endOverhang,
      overhangPitchDegrees,
      soffitColor,
      overhangSide: sideOverhang,
      overhangSideNegative: negativeSideOverhang,
      overhangSidePositive: positiveSideOverhang,
      pitchDegrees: Math.min(75, Math.max(1, pitchDegrees)),
      position: roofPosition,
      ridgeEndChamfer: type === 'up-and-over' ? ridgeEndChamfer : undefined,
      ridgeStartChamfer: type === 'up-and-over' ? ridgeStartChamfer : undefined,
      rotation: roofRotation,
      supportDepth: supportDepth ?? supportDepthFallback,
      supportPosition: supportPosition ?? supportPositionFallback,
      supportWidth: supportWidth ?? supportWidthFallback,
      type,
      width: roofWidth,
    }

    recordHistory()
    setFloors((currentFloors) =>
      currentFloors.map((floor) =>
        floor.id === targetFloor.id
          ? {
              ...floor,
              roofs: [...(floor.roofs ?? []), roof],
            }
          : floor,
      ),
    )
    setSelectedWallId(null)
    setSelectedWallIds([])
    setSelectedRoomSignature(null)
    setSelectedModelId(null)
    setSelectedModelIds([])
    setSelectedRoofId(roof.id)
    setSelectedSurface({
      floorId: targetFloor.id,
      roofId: roof.id,
      type: 'roof',
    })
    setIsRoofMode(false)
    setRoofPlacementPreview(null)
    setWallTool(null)
  }

  const addModel = (modelId: string, placement?: ModelPlacement) => {
    const definition = modelsById.get(modelId)
    const shownFloorId = selectedFloorViewId === ALL_FLOORS_VIEW_ID ? activeFloorId : selectedFloorViewId
    const activeFloorForPlacement = floors.find(floor => floor.id === (placement?.floorId ?? shownFloorId)) ?? floors[0]
    const windowDesign = definition?.windowDesign
    const fittedBay = isFittedBayWindow(windowDesign)
    const fittedFaces = windowDesign && placement?.wallAttachment && fittedBay
      ? fitBayWindowToWalls(windowDesign, activeFloorForPlacement.walls, placement.wallAttachment.wallId) : null
    if (fittedBay && !fittedFaces) return
    const baseModel = createPlacedModel({
      id: createId(),
      modelId,
      modelsById,
      position: !placement && definition
        ? getModelPositionInView(threeDViewCameraRef.current, activeFloorForPlacement.elevation, definition)
        : undefined,
      walls: activeFloorForPlacement.walls,
    })
    const model = placement
      ? {
          ...baseModel,
          position: placement.position,
          height: placement.height ?? baseModel.height,
          roofAttachment: placement.roofAttachment,
          rotation: placement.rotation,
          wallAttachment: placement.wallAttachment,
          wallOpeningBottom: placement.wallOpeningBottom,
        }
      : baseModel
    if (definition && ((definition.placement === 'wall-mounted' && !model.wallAttachment) ||
      !doorPlacementFits(definition, activeFloorForPlacement.walls, model.wallAttachment, model))) return
    const bayFaces = definition && fittedFaces ? makeFittedBayParts(definition, fittedFaces, createId(), createId) : null
    const placedModels = bayFaces?.map(face => face.instance) ?? [model]
    recordHistory()
    if (bayFaces) {
      registerWindowModels(bayFaces.map(face => face.definition))
      setAvailableModels([...modelLibrary])
    }
    if (definition) setRecentObjectIds(ids => addRecentObjectId(ids, modelId))
    const targetFloorId = activeFloorForPlacement.id
    setRoofViewFloorId(null)

    setFloors((currentFloors) =>
      currentFloors.map((floor) => {
        if (floor.id !== targetFloorId) return floor
        const next = { ...floor, models: [...(floor.models ?? []), ...placedModels] }
        return bayFaces ? syncWallOpenings(next, modelsById) : syncWallOpeningsForModelIfNeeded(next, model.modelId)
      }),
    )
    setActiveFloorId(targetFloorId)
    setSelectedWallId(null)
    setSelectedWallIds([])
    setSelectedRoomSignature(null)
    setSelectedModelId(bayFaces?.find(face => face.face === 'centre')?.instance.id ?? model.id)
    setSelectedModelIds(placedModels.map(placed => placed.id))
    setSelectedRoofId(null)
    setWallTool(null)
    setPendingModelId(null)
    setIsModelSelectorOpen(false)
  }

  const chooseModel = (modelId: string) => {
    const definition = modelsById.get(modelId)
    const dormer = activeFloor.models.find(model => model.id === selectedModelId &&
      modelsById.get(model.modelId)?.roofMount === 'dormer')
    if (definition?.wallMount === 'window' && dormer && !isFittedBayWindow(definition.windowDesign)) {
      addWindowToDormer(dormer.id, modelId)
      return
    }

    if (definition && (isOpeningModel(definition) || definition.placement === 'wall-mounted' ||
      definition.placement === 'ceiling-mounted' || definition.placement === 'any-surface')) {
      setPendingModelId(modelId)
      setRoofViewFloorId(null)
      setWallTool(null)
      setIsRoofMode(false)
      setIsModelSelectorOpen(false)
      return
    }

    addModel(modelId)
  }

  const openObjectBrowser = (root?: ModelLibraryRoot, options?: ModelSelectorOptions) => {
    setRailPanel(panel => panel === 'objects' ? null : panel)
    setModelSelectorLocation({ root, ...options })
    setIsModelSelectorOpen(true)
  }

  const openKitchenDesigner = () => {
    setRailPanel(null)
    setIsModelSelectorOpen(false)
    setKitchenDesignerOpen(true)
  }
  const getProjectKitchenUnits = () =>
    [...new Set(floors.flatMap(floor => floor.models.map(model => model.modelId)))].flatMap(id => {
      const definition = modelsById.get(id)
      return definition?.kitchenUnitDesign ? [definition] : []
    })
  const saveDesignerStyle = (style: KitchenStyle) => {
    const saved = saveKitchenStyle(style)
    const updates = updateUnitsUsingKitchenStyle(getProjectKitchenUnits(), saved)
    if (updates.length) {
      recordHistory()
      registerKitchenUnitModels(updates)
      setAvailableModels([...modelLibrary])
      setSceneRevision(revision => revision + 1)
    }
    const updatedIds = new Set(updates.map(definition => definition.id))
    const updatedCount = floors.reduce((count, floor) => count + floor.models.filter(model => updatedIds.has(model.modelId)).length, 0)
    return { saved, updatedCount }
  }

  const reopenPortalSignIn = (expiredToken: string) => {
    if (readPortalToken() === expiredToken) setPortalToken(null)
    setIsModelSelectorOpen(false)
    setCatalogueAccountOpen(true)
  }

  const openModelBuilder = (type: ObjectBuilderType, definition: ModelDefinition | null, folder?: string, root: ModelLibraryRoot = 'mine') => {
    if (root === 'public' && !portalAdminToken) return
    const request = { definition, folder, catalogue: root === 'public' }
    if (!definition && root === 'mine') setIsModelSelectorOpen(false)
    switch (type) {
      case 'stairs': setStairBuilder(request); break
      case 'windows': setWindowBuilder(request); break
      case 'doors': setDoorBuilder(request); break
      case 'garage-door': setDoorBuilder({ ...request, garage: true }); break
      case 'picture-frame': setPictureFrameBuilder(request); break
      case 'kitchen-unit': setKitchenUnitBuilder(request); break
    }
  }

  const editModelVariety = (definition: ModelDefinition, root: ModelLibraryRoot = 'mine') => {
    const type = getModelBuilderType(definition)
    if (type) openModelBuilder(type, definition, getModelCatalogueFolder(definition,
      (root === 'public' ? publicCatalogue : personalCatalogue)[definition.id]), root)
  }

  const editPlacedModelVariety = (modelId: string) => {
    const floor = floors.find(candidate => candidate.models.some(model => model.id === modelId))
    const model = floor?.models.find(candidate => candidate.id === modelId)
    const definition = model && modelsById.get(model.bayWindow?.varietyId ?? model.modelId)
    if (!floor || !model || !definition) return
    if (definition.stairDesign) {
      setStairBuilder({ definition, placement: { floorId: floor.id, model } })
    } else if (definition.windowDesign) {
      setWindowBuilder({ definition, fromPlacement: true, folder: getModelCatalogueFolder(definition, personalCatalogue[definition.id]) })
    } else {
      editModelVariety(definition)
    }
  }

  const updatePersonalCatalogue = (id: string, entry: ObjectCatalogueEntry) => {
    const next = { ...personalCatalogue, [id]: { ...personalCatalogue[id], ...entry } }
    localStorage.setItem(personalCatalogueKey, JSON.stringify(next))
    setPersonalCatalogue(next)
    const model = modelsById.get(id)
    if (model && entry.placement) registerImportedModel(applyCataloguePlacement(model, entry))
  }

  const updatePublicCatalogue = async (id: string, entry: ObjectCatalogueEntry, token: string, finishes?: SurfaceMaterialProduct[]) => {
    const result = await portalRequest<{ entry: ObjectCatalogueEntry }>('/api/portal/catalogue-layout', {
      method: 'PATCH', token, body: JSON.stringify({ id, entry, finishes }),
    })
    setPublicCatalogue(current => ({ ...current, [id]: result.entry }))
    const model = modelsById.get(id)
    if (model && result.entry.placement) {
      const next = registerImportedModel(applyCataloguePlacement(model, result.entry))
      portalModelsRef.current = portalModelsRef.current.map(item => item.id === id ? next : item)
    }
    return result.entry
  }

  const createPublicObjectFolder = async (path: string, token: string) => {
    const { catalogueFolders } = await portalRequest<{ catalogueFolders: string[] }>('/api/portal/catalogue-folders', {
      method: 'POST', token, body: JSON.stringify({ path }),
    })
    setPublicObjectFolders(catalogueFolders)
  }

  const saveBuilderDefinition = async (definition: ModelDefinition, request: BuilderRequest,
    savePersonal: (value: ModelDefinition) => Promise<unknown>) => {
    if (!request.catalogue) {
      if (definition.doorDesign && request.definition?.catalogueFinishes) {
        const used = new Set(Object.values(getDoorMaterialIds(definition.doorDesign)))
        definition = { ...definition, catalogueFinishes: request.definition.catalogueFinishes.filter(copy => used.has(copy.id)) }
      }
      if (!definition.id.startsWith(catalogueDesignPrefix)) await savePersonal(definition)
      return definition
    }
    if (!portalAdminToken) throw new Error('Sign in as a catalogue administrator to save this object.')
    const id = definition.id.startsWith(catalogueDesignPrefix) ? definition.id : catalogueDesignPrefix + definition.id
    const used = new Set(definition.doorDesign ? Object.values(getDoorMaterialIds(definition.doorDesign)) : [])
    const finishes = doorMaterials.filter(material => used.has(material.id) && isLocalMaterial(material))
      .map(({ id, category, productName, pbr }) => ({ id, category, productName, pbr, manufacturer: 'My materials' }))
    const result = await updatePublicCatalogue(id, { model: { ...definition, id },
      ...(request.definition?.id !== id && { folder: request.folder || getModelCatalogueFolder(definition) }) }, portalAdminToken, finishes.length ? finishes : undefined)
    if (!result.model) throw new Error('Restart the asset portal to save objects built in the catalogue.')
    portalModelsRef.current = [...portalModelsRef.current.filter(model => model.id !== id), result.model]
    return result.model
  }

  const registerImportedModel = (model: ModelDefinition) => {
    registerParametricModels([model])
    setAvailableModels([...modelLibrary])
    return model
  }

  const uploadPublicModel = async (data: FormData, token: string) => {
    await addGeneratedModelPreview(data)
    const { asset } = await portalRequest<{ asset: PortalCatalogAsset }>('/api/portal/models/publish', { method: 'POST', body: data, token })
    const model = portalAssetToModel(asset)
    if (!model) throw new Error('The portal did not return the uploaded model. Refresh the catalogue to check the upload.')
    portalModelsRef.current = [...portalModelsRef.current.filter(entry => entry.id !== model.id), model]
    return registerImportedModel(model)
  }

  const saveImportedPersonalModel = async (data: FormData) => {
    const model = await importPersonalModel(data, `${localModelIdPrefix}${createId()}`)
    await saveLocalModel(model)
    return registerImportedModel(model)
  }

  const updateMaterialCatalogue = async (change: MaterialCatalogueChange, token: string) => {
    const { materialCatalogue: next } = await portalRequest<{ materialCatalogue: MaterialCatalogueLayout }>('/api/portal/material-catalogue', {
      method: 'PATCH', token, body: JSON.stringify(change),
    })
    setMaterialCatalogue(next)
  }

  const finishObjectSave = (definition: ModelDefinition, place: boolean, folder?: string) => {
    const publicObject = definition.id.startsWith(catalogueDesignPrefix)
    if (folder && !publicObject) updatePersonalCatalogue(definition.id, { folder })
    if (place) chooseModel(definition.id)
    else if (!isModelSelectorOpen) openObjectBrowser(publicObject ? 'public' : 'mine', { folder: folder ??
      getModelCatalogueFolder(definition, (publicObject ? publicCatalogue : personalCatalogue)[definition.id]) })
  }

  const pendingModel = pendingModelId
    ? modelsById.get(pendingModelId) ?? null
    : null

  const addWindowToDormer = (dormerId: string, modelId: string) => {
    const floor = floors.find(floor => floor.models.some(model => model.id === dormerId))
    if (!floor) return
    const existing = floor.models.find(model => model.dormerAttachment?.dormerId === dormerId)
    const window = existing ? updateDormerWindow(floor, existing, { modelId, materialOverrides: undefined, materialTextureTransforms: undefined }, modelsById)
      : createDormerWindow(floor, dormerId, modelId, createId(), modelsById)
    if (!window) return
    recordHistory()
    setRecentObjectIds(ids => addRecentObjectId(ids, modelId))
    setFloors(current => current.map(candidate => candidate.id === floor.id
      ? syncDormerWindows({ ...candidate, models: [...candidate.models.filter(model => model.id !== window.id), window] }, modelsById) : candidate))
    setActiveFloorId(floor.id)
    setSelectedModelId(window.id)
    setSelectedModelIds([window.id])
    setSelectedSurface(null)
    setSelectedWallId(null)
    setSelectedWallIds([])
    setSelectedRoofId(null)
    setPendingModelId(null)
    setIsModelSelectorOpen(false)
  }

  const updateRoof = (roofId: string, updates: Partial<RoofStructure>) => {
    recordHistory(`roof:${roofId}`)
    setFloors((currentFloors) =>
      currentFloors.map((floor) =>
        (floor.roofs ?? []).some((roof) => roof.id === roofId)
          ? (() => {
              const roofs = (floor.roofs ?? []).map((roof) =>
                roof.id === roofId ? { ...roof, ...updates, id: roof.id } : roof,
              )
              const updatedRoof = roofs.find((roof) => roof.id === roofId)
              return {
                ...floor,
                roofs,
                models: (floor.models ?? []).map((model) => {
                  if (!updatedRoof || model.roofAttachment?.roofId !== roofId) return model
                  const placement = getAttachedDormerPlacement(updatedRoof, model.roofAttachment)
                  return placement ? {
                    ...model,
                    position: placement.position,
                    rotation: placement.rotation,
                  } : model
                }),
              }
            })()
          : floor,
      ),
    )
  }

  const refreshModelAssets = () => {
    clearFloorplanModelAssetCaches()
    clearThreeDModelAssetCaches()
    void refreshPortalCatalog()
    setModelAssetVersion((currentVersion) => currentVersion + 1)
    setSceneRevision((currentRevision) => currentRevision + 1)
  }

  const updateModel = (modelId: string, updates: Partial<PlacedModel>) => {
    const bayFloor = floors.find(floor => floor.models.some(model => model.id === modelId && model.bayWindow))
    if (bayFloor) {
      const part = bayFloor.models.find(model => model.id === modelId)!
      const bayId = part.bayWindow!.id
      const requested = updates.wallOpeningBottom
      if (requested === undefined || !Number.isFinite(requested)) return
      const range = getBaySillRange(bayId, bayFloor.models, bayFloor.walls, modelsById)
      if (!range) return
      const bottom = Math.max(range.min, Math.min(range.max, requested))
      if (bottom === part.wallOpeningBottom) return
      recordHistory()
      modelTransformPreviewRef.current = { modelId, bayId, updates: { wallOpeningBottom: bottom }, committed: true }
      setFloors(current => current.map(floor => floor.id === bayFloor.id
        ? syncWallOpenings({ ...floor, models: floor.models.map(model => model.bayWindow?.id === bayId
          ? { ...model, wallOpeningBottom: bottom, bayWindow: { ...model.bayWindow, customSillHeight: true } } : model) }, modelsById)
        : floor))
      return
    }
    if (['position', 'wallAttachment', 'scale', 'widthScale', 'modelId'].some(key => key in updates)) {
      const floor = floors.find(candidate => candidate.models.some(model => model.id === modelId))
      const model = floor?.models.find(candidate => candidate.id === modelId)
      const definition = model && modelsById.get(updates.modelId ?? model.modelId)
      if (floor && model && definition && isPlanDoor(definition)) {
        const constrained = constrainDoorUpdate(model, definition, floor.walls, updates)
        if (!constrained) return
        updates = constrained
      }
    }
    if (['position', 'rotation', 'scale', 'widthScale', 'depthScale', 'wallAttachment', 'wallOpeningBottom', 'height'].some(key => key in updates)) {
      modelTransformPreviewRef.current = { modelId, updates, committed: true }
    }
    if (typeof updates.lightEnabled === 'boolean') {
      localLightControl.setEnabled(modelId, updates.lightEnabled)
      startTransition(() => commitModelUpdate(modelId, updates))
    } else commitModelUpdate(modelId, updates)
  }
  const commitModelUpdate = (modelId: string, updates: Partial<PlacedModel>) => {
    recordHistory(`model:${modelId}`)
    if (isModelMaterialUpdate(updates) ||
        ((updates.doorLeafAngles || typeof updates.lightEnabled === 'boolean' || 'linkedLightId' in updates) &&
          Object.keys(updates).length === 1)) {
      // Finishes, lamp switches and swinging leaves preserve the fitting and its wall cutout.
      setFloors(current => current.map(floor => floor.models.some(model => model.id === modelId)
        ? { ...floor, models: floor.models.map(model => model.id === modelId ? { ...model, ...updates } : model) }
        : floor))
      return
    }
    setFloors((currentFloors) => {
      const nextFloors = currentFloors.map((floor) => {
        const modelOnFloor = (floor.models ?? []).find((model) => model.id === modelId)

        if (!modelOnFloor) {
          return floor
        }

        return syncWallOpeningsForModelIfNeeded(
          {
            ...floor,
            models: (floor.models ?? []).map((model) => {
              if (model.id !== modelId) {
                return model
              }

              const nextModel = { ...model, ...updates, id: model.id }
              const windowDesign = modelsById.get(model.modelId)?.windowDesign
              const nextScale = nextModel.scale ?? 1
              if (windowDesign && validateWindowDesign(scaleWindowDesign(windowDesign,
                nextScale * (nextModel.widthScale ?? 1), nextScale, nextScale * (nextModel.depthScale ?? 1)))) return model
              if (model.dormerAttachment) return updateDormerWindow(floor, model, updates, modelsById)
              const definition = modelsById.get(model.modelId)
              if (definition && nextModel.wallAttachment && isWallMountedDecoration(definition, nextModel)) {
                const wall = floor.walls.find(wall => wall.id === nextModel.wallAttachment?.wallId)
                const mount = wall && fitWallMountedObject(definition, wall, nextModel.wallAttachment, nextModel, floor.walls)
                return mount ? { ...nextModel, ...mount } : model
              }
              const wallMount =
                definition?.wallMount && updates.position && !updates.wallAttachment
                  ? getWallMountForPoint(updates.position, floor.walls)
                  : null

              return wallMount
                ? {
                    ...nextModel,
                    position: wallMount.position,
                    rotation: wallMount.rotation,
                    wallAttachment: wallMount.wallAttachment,
                  }
                : definition?.wallMount && updates.position
                  ? updates.wallAttachment
                    ? nextModel
                    : {
                        ...nextModel,
                        wallAttachment: undefined,
                      }
                  : nextModel
            }),
          },
          modelOnFloor.modelId,
        )
      })

      return nextFloors
    })
  }

  const updateWallGeometry = (
    wallId: string,
    updates: Partial<Pick<Wall, 'allowRoofClipHeight' | 'end' | 'height' | 'start' | 'thickness'>>,
  ) => {
    const targetFloor =
      floors.find((floor) => floor.id === activeFloorId) ?? floors[0]
    const previousWall = targetFloor.walls.find((wall) => wall.id === wallId)

    if (!previousWall) {
      return
    }

    const nextWall = {
      ...previousWall,
      ...updates,
    }

    if (
      !wallHasValidGeometry(nextWall) ||
      !Number.isFinite(nextWall.thickness) ||
      nextWall.thickness <= 0 ||
      (updates.height !== undefined &&
        (!Number.isFinite(updates.height) ||
          updates.height <= 0 ||
          updates.height > MAX_WALL_HEIGHT_METERS)) ||
      wallDuplicatesExistingSegment(nextWall, targetFloor.walls, wallId) ||
      ((updates.start !== undefined || updates.end !== undefined) && wallEditCollapsesGeometry(
        targetFloor.walls,
        targetFloor.walls.map(wall => wall.id === wallId ? nextWall : wall),
      ))
    ) {
      console.warn('[HouseDesigner] Ignored invalid wall update.', {
        previousWall,
        updates,
      })
      return
    }

    recordHistory(`wall:${wallId}`)
    setFloors((currentFloors) =>
      currentFloors.map((floor) => {
        if (floor.id !== activeFloorId) {
          return floor
        }

        const previousWall = floor.walls.find((wall) => wall.id === wallId)

        if (!previousWall) {
          return floor
        }

        const nextWall = {
          ...previousWall,
          ...updates,
        }
        const walls = floor.walls.map((wall) => (wall.id === wallId ? nextWall : wall))
        const nextModels = updateWallAttachedModels(floor.models ?? [], nextWall, { walls, definitions: modelsById })
        const updatedFloor = syncWallOpenings(
          {
            ...floor,
            models: nextModels,
            walls,
          },
          modelsById,
        )
        return updates.start !== undefined || updates.end !== undefined || updates.thickness !== undefined
          ? preserveRoomMetadataAfterWallMove(floor, updatedFloor)
          : updatedFloor
      }),
    )
  }

  const updateWallGeometries = (
    wallUpdates: Array<{
      wallId: string
      updates: Pick<Wall, 'end' | 'start'>
    }>,
    { separateHistory = false }: { separateHistory?: boolean } = {},
  ) => {
    if (wallUpdates.length === 0) {
      return false
    }

    const targetFloor =
      floors.find((floor) => floor.id === activeFloorId) ?? floors[0]
    const updatesByWallId = new Map(
      wallUpdates.map(({ wallId, updates }) => [wallId, updates]),
    )
    const nextWalls = targetFloor.walls.map((wall) => {
      const updates = updatesByWallId.get(wall.id)

      return updates ? { ...wall, ...updates } : wall
    })
    const invalidWall = nextWalls.find((wall) => {
      const wasUpdated = updatesByWallId.has(wall.id)

      return (
        wasUpdated &&
        (!wallHasValidGeometry(wall) ||
          !Number.isFinite(wall.thickness) ||
          wall.thickness <= 0 ||
          wallDuplicatesExistingSegment(wall, nextWalls, wall.id))
      )
    })

    if (invalidWall || wallEditCollapsesGeometry(targetFloor.walls, nextWalls)) {
      console.warn('[HouseDesigner] Ignored invalid wall batch update.', {
        invalidWall,
        wallUpdates,
      })
      return false
    }

    recordHistory(
      !separateHistory && wallUpdates.length === 1 ? `wall:${wallUpdates[0].wallId}` : undefined,
    )
    setFloors((currentFloors) =>
      currentFloors.map((floor) => {
        if (floor.id !== activeFloorId) {
          return floor
        }

        const nextWalls = floor.walls.map((wall) => {
          const updates = updatesByWallId.get(wall.id)

          return updates ? { ...wall, ...updates } : wall
        })
        const nextModels = nextWalls.reduce(
          (models, wall) =>
            updatesByWallId.has(wall.id)
              ? updateWallAttachedModels(models, wall, { walls: nextWalls, definitions: modelsById })
              : models,
          floor.models ?? [],
        )

        const updatedFloor = syncWallOpenings(
          {
            ...floor,
            models: nextModels,
            walls: nextWalls,
          },
          modelsById,
        )
        return preserveRoomMetadataAfterWallMove(floor, updatedFloor)
      }),
    )
    return true
  }

  const assignRoomFloorMaterial = (
    floorId: string,
    roomSignature: string,
    materialId: string | null,
    textureScale = 1,
    textureRotation = 0,
    customColor?: string,
  ) => {
    recordHistory()
    setSurfaceAssignments((currentAssignments) => {
      const nextAssignments = currentAssignments.filter(
        (assignment) =>
          !(
            assignment.target.type === 'room-floor' &&
            assignment.target.floorId === floorId &&
            assignment.target.roomSignature === roomSignature
          ),
      )

      if (!materialId) {
        return nextAssignments
      }

      return [
        ...nextAssignments,
        {
          customColor,
          id: createId(),
          materialId,
          target: {
            type: 'room-floor',
            floorId,
            roomSignature,
          },
          textureRotation,
          textureScale,
        },
      ]
    })
  }

  const assignRoomCeilingMaterial = (
    floorId: string,
    roomSignature: string,
    materialId: string | null,
    textureScale = 1,
    textureRotation = 0,
    customColor?: string,
  ) => {
    recordHistory()
    setSurfaceAssignments((currentAssignments) => {
      const nextAssignments = currentAssignments.filter(
        (assignment) =>
          !(
            assignment.target.type === 'ceiling' &&
            assignment.target.floorId === floorId &&
            assignment.target.roomSignature === roomSignature
          ),
      )

      if (!materialId) {
        return nextAssignments
      }

      return [
        ...nextAssignments,
        {
          customColor,
          id: createId(),
          materialId,
          target: {
            type: 'ceiling',
            floorId,
            roomSignature,
          },
          textureRotation,
          textureScale,
        },
      ]
    })
  }

  const assignFloorSlabEdgeMaterial = (
    floorId: string,
    materialId: string | null,
    textureScale = 1,
    textureRotation = 0,
    customColor?: string,
  ) => {
    recordHistory()
    setSurfaceAssignments((currentAssignments) => {
      const nextAssignments = currentAssignments.filter(
        (assignment) =>
          !(
            assignment.target.type === 'floor-slab-edge' &&
            assignment.target.floorId === floorId
          ),
      )

      if (!materialId) {
        return nextAssignments
      }

      return [
        ...nextAssignments,
        {
          customColor,
          id: createId(),
          materialId,
          target: {
            type: 'floor-slab-edge',
            floorId,
          },
          textureRotation,
          textureScale,
        },
      ]
    })
  }

  const assignPortalFloorMaterial = (
    floorId: string,
    wallId: string,
    openingId: string,
    materialId: string | null,
    textureScale = 1,
    textureRotation = 0,
    customColor?: string,
  ) => {
    recordHistory()
    setSurfaceAssignments((currentAssignments) => {
      const nextAssignments = currentAssignments.filter(
        (assignment) =>
          !(
            assignment.target.type === 'portal-floor' &&
            assignment.target.floorId === floorId &&
            assignment.target.wallId === wallId &&
            assignment.target.openingId === openingId
          ),
      )

      return materialId
        ? [
            ...nextAssignments,
            {
              customColor,
              id: createId(),
              materialId,
              target: {
                type: 'portal-floor' as const,
                floorId,
                openingId,
                wallId,
              },
              textureRotation,
              textureScale,
            },
          ]
        : nextAssignments
    })
  }

  const assignRoofMaterial = (
    target: Extract<SelectableSurface, { type: 'roof' }>,
    materialId: string | null,
    textureScale = 1,
    textureRotation = 0,
    customColor?: string,
  ) => {
    recordHistory()
    setSurfaceAssignments(currentAssignments => replaceRoofMaterialAssignment(
      currentAssignments,
      target,
      materialId ? { id: createId(), materialId, customColor, textureRotation, textureScale } : null,
    ))
  }

  const assignWallMaterials = (
    wallFaces: Array<{ side: -1 | 1; wallId: string }>,
    materialId: string | null,
    coverageHeight: number,
    side: SurfaceWallSide,
    textureScale = 1,
    textureRotation = 0,
    customColor?: string,
  ) => {
    recordHistory()
    setSurfaceAssignments((currentAssignments) => {
      const nextAssignments = currentAssignments.filter(
        (assignment) =>
          !(
            assignment.target.type === 'wall-face' &&
            wallFaces.some(
              (wallFace) =>
                assignment.target.type === 'wall-face' &&
                assignment.target.wallId === wallFace.wallId &&
                (side === 'both' ||
                  assignment.target.side === 'both' ||
                  assignment.target.side === wallFace.side),
            )
          ),
      )

      if (!materialId) {
        return nextAssignments
      }

      return [
        ...nextAssignments,
        ...wallFaces.map((wallFace) => ({
          coverageHeight,
          customColor,
          id: createId(),
          materialId,
          target: {
            type: 'wall-face',
            side: side === 'both' ? 'both' : wallFace.side,
            wallId: wallFace.wallId,
          },
          textureRotation,
          textureScale,
        } satisfies SurfaceMaterialAssignment)),
      ]
    })
  }
  const assignWallMaterial = (
    wallId: string,
    materialId: string | null,
    coverageHeight: number,
    side: SurfaceWallSide,
    textureScale = 1,
    textureRotation = 0,
    customColor?: string,
  ) =>
    assignWallMaterials(
      [{ side: side === 'both' ? 1 : side, wallId }],
      materialId,
      coverageHeight,
      side,
      textureScale,
      textureRotation,
      customColor,
    )

  const assignWallFragmentMaterials = (
    fragments: WallSurfaceFragmentReference[],
    materialId: string | null,
    coverageHeight: number,
    side: SurfaceWallSide,
    textureScale = 1,
    textureRotation = 0,
    customColor?: string,
  ) => {
    recordHistory()
    setSurfaceAssignments((currentAssignments) => {
      const fragmentSidesByKey = new Map(
        fragments.map((fragment) => [
          `${fragment.wallId}:${fragment.fragmentId}`,
          fragment.side,
        ]),
      )
      const nextAssignments = currentAssignments.filter(
        (assignment) => {
          if (assignment.target.type !== 'wall-surface-fragment') {
            return true
          }

          const fragmentSide = fragmentSidesByKey.get(
            `${assignment.target.wallId}:${assignment.target.fragmentId}`,
          )

          return !(
            fragmentSide &&
            (side === 'both' ||
              assignment.target.side === 'both' ||
              assignment.target.side === fragmentSide)
          )
        },
      )

      if (!materialId) {
        return nextAssignments
      }

      return [
        ...nextAssignments,
        ...fragments.map((fragment) => ({
          coverageHeight,
          customColor,
          id: createId(),
          materialId,
          target: {
            type: 'wall-surface-fragment',
            fragmentId: fragment.fragmentId,
            side: side === 'both' ? 'both' : fragment.side,
            wallId: fragment.wallId,
          },
          textureRotation,
          textureScale,
        } satisfies SurfaceMaterialAssignment)),
      ]
    })
  }

  const saveProject = async (destination: 'last' | 'device' | 'cloud' | 'download' = 'last') => {
    if (isSavingProject) return false
    const savingGeneration = projectGeneration.current
    let pickingDeviceFile = false
    try {
      setIsSavingProject(true)
      setLoadFeedback(null)
      if (destination === 'last' && !saveDestination) {
        // Native file pickers need the Save click's transient activation.
        destination = workspaceSignedIn.current ? 'cloud' : 'device'
      }
      const savingToDevice = destination === 'device' || (destination === 'last' && saveDestination?.kind === 'device')
      let deviceHandle = destination === 'last' && saveDestination?.kind === 'device' ? saveDestination.handle : undefined
      if (deviceHandle?.requestPermission) {
        const permission = await deviceHandle.requestPermission({ mode: 'readwrite' })
        if (permission !== 'granted') throw new Error('Write access to this file was declined. Use Save to device to choose another file.')
        if (projectGeneration.current !== savingGeneration) return false
      }
      if (savingToDevice && !deviceHandle) {
        pickingDeviceFile = true
        deviceSavePickerRef.current = new AbortController()
        setLoadFeedback({ error: false, message: 'Choose a folder and filename in the Save As dialog…' })
        deviceHandle = await browserProjectSaveFile(projectFileName, deviceSavePickerRef.current.signal)
        deviceSavePickerRef.current = null
        pickingDeviceFile = false
        // A different model may have been opened while the dialog was pending.
        if (projectGeneration.current !== savingGeneration) return false
      }
      setLoadFeedback({ error: false, message: 'Saving model…' })
      const project = getCurrentSavedProject()
      if (savedIndirectLightingMatches(bakedLightingRef.current, indirectProjectKey(project)) &&
        normalizeDiffuseProbeResolution(bakedLightingRef.current?.settings.diffuseProbeResolution) === diffuseProbeResolution) {
        project.indirectLighting = bakedLightingRef.current
      }
      const contents = `${JSON.stringify(project, null, 2)}\n`
      let savedName = projectFileName
      const downloaded = destination === 'download'
      if (downloaded) {
        downloadProjectCopy(projectFileName, contents)
      } else if (savingToDevice && deviceHandle) {
        await writeProjectFile(deviceHandle, contents)
        savedName = deviceHandle.name
        if (projectGeneration.current === savingGeneration) {
          setSaveDestination({ kind: 'device', handle: deviceHandle })
          setProjectFileName(savedName)
        }
        await rememberRecentProject({ fileName: savedName, contents, handle: deviceHandle })
          .catch(error => console.warn('Could not update recent models after saving:', error))
      } else if (destination === 'cloud' || saveDestination?.kind === 'cloud') {
        const session = await workspaceClient.session()
        workspaceSignedIn.current = !!session.user
        if (projectGeneration.current !== savingGeneration) return false
        if (!session.user) {
          setCloudSaveRequested(true); setWorkspaceDialog('account'); setLoadFeedback(null)
          return false
        }
        let asset: WorkspaceAsset
        if (saveDestination?.kind === 'cloud') {
          const file = new File([contents], saveDestination.name, { type: PROJECT_FILE_MIME_TYPE })
          const saved = await workspaceClient.replaceProject(saveDestination.assetId, file)
          asset = saved.asset
        } else {
          let initialValue = projectFileName
          let message = 'Choose a name for this design in your workspace.'
          let chooseName = true
          for (;;) {
            setLoadFeedback(null)
            if (chooseName) {
              const decision = await askEditor({
                title: 'Save to cloud', message, input: { label: 'Design name', initialValue },
                cancelLabel: 'Cancel', acceptLabel: 'Save design',
              })
              if (decision.action !== 'accept' || projectGeneration.current !== savingGeneration) return false
              initialValue = decision.value
            }
            const fileName = /\.json$/i.test(initialValue) ? initialValue : `${initialValue}.json`
            const { assets } = await workspaceClient.list()
            if (projectGeneration.current !== savingGeneration) return false
            const matches = assets.filter(item => item.kind === 'project' && item.name.toLowerCase() === fileName.toLowerCase())
            if (!chooseName && !matches.length) {
              chooseName = true
              continue
            }
            let overwrite: WorkspaceAsset | undefined
            if (matches.length) {
              const prompt = matches.length === 1
                ? `Replace ${matches[0].name}, created ${formatWorkspaceDesignDate(matches[0].createdAt)}, with the current design?`
                : 'More than one design has this name. Choose the copy to replace.'
              const confirmation = await askEditor({
                title: 'Overwrite existing?',
                message: chooseName ? prompt : `${message} ${prompt}`,
                choice: matches.length > 1 ? {
                  label: 'Design to replace',
                  options: matches.map(item => ({ value: item.id, label: `Created ${formatWorkspaceDesignDate(item.createdAt)}` })),
                } : undefined,
                cancelLabel: 'Cancel', discardLabel: 'Use another name', acceptLabel: 'Overwrite', destructive: true,
              })
              if (confirmation.action === 'cancel' || projectGeneration.current !== savingGeneration) return false
              if (confirmation.action === 'discard') {
                message = 'Choose a different name to save a separate design.'
                chooseName = true
                continue
              }
              if (confirmation.action !== 'accept') return false
              const selectedId = confirmation.value
              overwrite = matches.length === 1 ? matches[0] : matches.find(item => item.id === selectedId)
              if (!overwrite) return false
            }
            const file = new File([contents], overwrite?.name ?? fileName, { type: PROJECT_FILE_MIME_TYPE })
            setLoadFeedback({ error: false, message: 'Saving model…' })
            try {
              const saved = overwrite ? await workspaceClient.replaceProject(overwrite.id, file, overwrite.sha256)
                : await workspaceClient.upload(file, 'project')
              asset = saved.asset
              break
            } catch (error) {
              if (!(error instanceof WorkspaceRequestError) || ![409, 412].includes(error.status)) throw error
              if (projectGeneration.current !== savingGeneration) return false
              message = !overwrite && error.status === 409 ? 'A design with this name was just saved.' : error.message
              chooseName = false
            }
          }
        }
        savedName = asset.name
        if (projectGeneration.current === savingGeneration) {
          setSaveDestination({ kind: 'cloud', assetId: asset.id, name: asset.name }); setProjectFileName(asset.name)
        }
      }
      // A download request cannot confirm that the browser wrote a file.
      if (!downloaded && projectGeneration.current === savingGeneration) lastCleanProjectRef.current = getCleanProjectState(project)
      setLoadFeedback({ error: false, message: downloaded
        ? `Download requested for ${savedName}. Check your browser’s downloads.` : `Saved ${savedName}.` })
      // Native writes are complete only after close(); downloads remain unconfirmed.
      return !downloaded
    } catch (error) {
      if (pickingDeviceFile && error instanceof Error && error.name === 'AbortError') {
        setLoadFeedback(null)
        return false
      }
      const message = error instanceof Error ? `The house design could not be saved: ${error.message}` : 'The house design could not be saved.'
      setLoadFeedback(null)
      await askEditor({ title: 'Could not save model', message: `${message} Your model is still open. You can use Download copy from the project menu.`, acceptLabel: 'Close' })
      return false
    } finally { deviceSavePickerRef.current = null; setIsSavingProject(false) }
  }

  const loadProject = async (readFile?: () => Promise<LoadedProjectFile | null>, recentId?: string, cloudProject?: WorkspaceAsset) => {
    closeEditorDialog({ action: 'cancel' })
    const request = ++projectLoadRequest.current
    setLoadFeedback({ error: false, message: 'Opening model…' })
    const selectedAt = editorPreparationTime()
    traceEditorPreparation('file-selection', projectGeneration.current + 1, { request })
    try {
      const loadedFile = await (readFile ? readFile() : readProjectFromDevice(() =>
        setLoadFeedback({ error: false, message: 'Choose a model to open.', offerFileInput: true })))

      if (!loadedFile || request !== projectLoadRequest.current) {
        return
      }

      traceEditorPreparation('file-read', projectGeneration.current + 1, { request, elapsedMs: editorPreparationTime() - selectedAt, bytes: loadedFile.contents.length })
      const parseAt = editorPreparationTime()
      const parsedProject: unknown = JSON.parse(loadedFile.contents)
      traceEditorPreparation('json-parse', projectGeneration.current + 1, { request, cpuMs: editorPreparationTime() - parseAt })

      if (!isSavedProject(parsedProject)) {
        setLoadFeedback(null)
        await askEditor({ title: 'Could not open model', message: `${loadedFile.fileName} is not a supported Habreno project.`, acceptLabel: 'Close' })
        return
      }

      if (Array.isArray(parsedProject.materialDefinitions)) {
        parsedProject.materialDefinitions = parsedProject.materialDefinitions.map(readLocalMaterial)
      }
      if (!matchesCleanProject(getCurrentSavedProject(), lastCleanProjectRef.current)) {
        setLoadFeedback(null)
        const decision = await askEditor({
          title: 'Unsaved changes',
          message: `Opening ${loadedFile.fileName} will discard changes to the current model.`,
          cancelLabel: 'Cancel', acceptLabel: 'Discard changes and open', destructive: true,
        })
        if (decision.action !== 'accept') return
      }
      if (request !== projectLoadRequest.current) return
      if (Array.isArray(parsedProject.materialDefinitions)) {
        const { definitions, replacements, storageError } = await restoreHouseMaterials(parsedProject.materialDefinitions, surfaceMaterialsById)
        if (request !== projectLoadRequest.current) return
        parsedProject.materialDefinitions = definitions
        for (const references of [parsedProject.floors, parsedProject.surfaceAssignments, parsedProject.modelDefinitions]) {
          remapHouseMaterialReferences(references, replacements)
        }
        if (storageError) setLoadFeedback({ error: true, message: 'The house materials are available for this session. The browser could not save them to My materials.' })
      }
      recordHistory()
      if (parsedProject.materialDefinitions) {
        registerLocalSurfaceMaterials(parsedProject.materialDefinitions)
        setAvailableMaterials([...surfaceMaterialCatalog])
      }

      if (Array.isArray(parsedProject.modelDefinitions)) {
        registerRuntimeModels(mergeProjectModelDefinitions(portalModelsRef.current, parsedProject.modelDefinitions.map(model =>
          applyCataloguePlacement(model, (getModelLibraryRoot(model) === 'mine' ? personalCatalogue : publicCatalogue)[model.id]))))
      }

      const loadedFloors = normalizeLoadedFloors(parsedProject.floors)
      setAvailableModels([...modelLibrary])

      localLightControl.restore(loadedFloors.flatMap(floor => floor.models.filter(model => modelsById.get(model.modelId)?.isLight)
        .map(model => [model.id, model.lightEnabled !== false] as const)))
      restoreFloors(loadedFloors)
      setProjectLoadRevision(++projectGeneration.current)
      traceEditorPreparation('project-replacement', projectGeneration.current, { request, floors: loadedFloors.length })
      setLoadedLightingCache(parsedProject.indirectLighting)
      bakedLightingRef.current = parsedProject.indirectLighting
      const loadedActiveFloorId = loadedFloors.some(
        (floor) => floor.id === parsedProject.activeFloorId,
      )
        ? parsedProject.activeFloorId
        : loadedFloors[0].id
      const restoredThreeDView = normalizeSavedThreeDViewState(
        parsedProject.threeDView,
        loadedFloors.map((floor) => floor.id),
      )
      const loadedThreeDView = { ...restoredThreeDView, ambientLighting: restoredThreeDView.ambientLighting ?? ambientLightingPreferences(parsedProject.indirectLighting?.settings) }
      const loadedTwoDView = normalizeSavedTwoDViewState(
        parsedProject.twoDView,
        loadedFloors.map((floor) => floor.id),
      )

      setActiveFloorId(loadedActiveFloorId)
      setRoofViewFloorId(null)
      setIsRoofMode(false)
      setThreeDNavigationFloorId(loadedActiveFloorId)
      setSelectedFloorViewId(loadedThreeDView.floorViewId)
      setDiffuseProbeResolution(normalizeDiffuseProbeResolution(loadedThreeDView.diffuseProbeResolution ?? parsedProject.indirectLighting?.settings.diffuseProbeResolution))
      setExposureStops(normalizeExposureStops(loadedThreeDView.exposureStops))
      setAmbientLighting(loadedThreeDView.ambientLighting ?? ambientLightingPreferences(parsedProject.indirectLighting?.settings))
      restoreThreeDViewCameraState(loadedThreeDView.camera)
      restoreTwoDViewState(loadedTwoDView)
      setSunPosition(normalizeSunPosition(parsedProject.sunPosition))
      setSurfaceAssignments(
        Array.isArray(parsedProject.surfaceAssignments)
          ? parsedProject.surfaceAssignments
          : [],
      )
      setWallKind(parsedProject.wallKind)
      const loadedModelPreferences = normalizeModelPreferences(parsedProject.modelPreferences)
      setModelPreferences(loadedModelPreferences)
      lastCleanProjectRef.current = getCleanProjectState({
        activeFloorId: loadedActiveFloorId,
        floors: loadedFloors,
        modelDefinitions: getSavedProjectModelDefinitions(loadedFloors),
        modelPreferences: loadedModelPreferences,
        materialDefinitions: collectLocalMaterialDefinitions({ floors: loadedFloors, surfaceAssignments: parsedProject.surfaceAssignments, modelDefinitions: getSavedProjectModelDefinitions(loadedFloors) }, surfaceMaterialCatalog),
        sunPosition: normalizeSunPosition(parsedProject.sunPosition),
        surfaceAssignments: Array.isArray(parsedProject.surfaceAssignments)
          ? parsedProject.surfaceAssignments
          : [],
        threeDView: loadedThreeDView,
        twoDView: loadedTwoDView,
        wallKind: parsedProject.wallKind,
      })
      setSelectedWallId(null)
      setSelectedWallIds([])
      setSelectedRoomSignature(null)
      setSelectedModelId(null)
      setSelectedModelIds([])
      setSelectedRoofId(null)
      setWallTool(null)
      setProjectFileName(loadedFile.fileName)
      setSaveDestination(cloudProject
        ? { kind: 'cloud', assetId: cloudProject.id, name: cloudProject.name }
        : { kind: 'device', handle: loadedFile.handle })
      setSceneRevision((currentRevision) => currentRevision + 1)
      if (!cloudProject) void rememberRecentProject(loadedFile, recentId).catch(error => console.warn('Could not save recent models:', error))
    } catch (error) {
      if (request !== projectLoadRequest.current) return
      setLoadFeedback(null)
      await askEditor({ title: 'Could not open model', message: error instanceof Error ? error.message : 'The selected house design could not be loaded.', acceptLabel: 'Close' })
    } finally {
      if (request === projectLoadRequest.current) setLoadFeedback(current => current?.error ? current : null)
    }
  }

  const newProject = async () => {
    const generation = projectGeneration.current
    const currentProject = getCurrentSavedProject()
    const hasUnsavedChanges =
      !matchesCleanProject(currentProject, lastCleanProjectRef.current)

    if (hasUnsavedChanges) {
      const decision = await askEditor({
        title: 'Unsaved changes', message: 'Save changes to the current model before starting a new project?',
        cancelLabel: 'Cancel', discardLabel: 'Discard changes', acceptLabel: 'Save and continue',
      })
      if (decision.action === 'cancel' || generation !== projectGeneration.current) return
      if (decision.action === 'accept') {
        const saved = await saveProject()

        if (!saved || generation !== projectGeneration.current) {
          return
        }
      }
    }

    const project = normalizeSavedProject(createFallbackProject())

    projectLoadRequest.current++
    closeEditorDialog({ action: 'cancel' })
    setLoadFeedback(null)
    localLightControl.restore([])
    restoreFloors(project.floors)
    setProjectLoadRevision(++projectGeneration.current)
    traceEditorPreparation('new-project', projectGeneration.current)
    setLoadedLightingCache(undefined)
    bakedLightingRef.current = undefined
    setActiveFloorId(project.activeFloorId)
    setRoofViewFloorId(null)
    setIsRoofMode(false)
    setThreeDNavigationFloorId(project.activeFloorId)
    setSelectedFloorViewId(project.threeDView.floorViewId)
    setDiffuseProbeResolution(normalizeDiffuseProbeResolution(project.threeDView.diffuseProbeResolution))
    setExposureStops(normalizeExposureStops(project.threeDView.exposureStops))
    setAmbientLighting(project.threeDView.ambientLighting ?? ambientLightingPreferences())
    restoreThreeDViewCameraState(project.threeDView.camera)
    restoreTwoDViewState(project.twoDView)
    setSunPosition(project.sunPosition)
    setSurfaceAssignments(project.surfaceAssignments)
    setWallKind(project.wallKind)
    setModelPreferences(project.modelPreferences)
    setNewWallHeight(DEFAULT_ROOM_HEIGHT)
    setSelectedWallId(null)
    setSelectedWallIds([])
    setSelectedRoomSignature(null)
    setSelectedModelId(null)
    setSelectedModelIds([])
    setSelectedRoofId(null)
    setSelectedSurface(null)
    setClipboardItem(null)
    setWallTool(null)
    setProjectFileName(PROJECT_FILE_NAME)
    setSaveDestination(null)
    historyPastRef.current = []
    historyFutureRef.current = []
    historyCoalesceRef.current = null
    updateHistoryAvailability()
    lastCleanProjectRef.current = getCleanProjectState(project)
    setSceneRevision((currentRevision) => currentRevision + 1)
  }

  const activeFloor =
    floors.find((floor) => floor.id === activeFloorId) ?? floors[0]
  const isRoofView = roofViewFloorId === activeFloor.id && !!activeFloor.roofs?.length
  const contextFloor = getSelectionContextFloor(floors, activeFloor, {
    modelId: selectedModelId, wallId: selectedWallId, roofId: selectedRoofId, surface: selectedSurface,
  })
  const selectedWall = floors
    .flatMap((floor) => floor.walls)
    .find((wall) => wall.id === selectedWallId)
  const selectedModel: SelectedModel | null = selectedModelId
    ? (() => {
        const model = contextFloor.models.find(
          (candidateModel) => candidateModel.id === selectedModelId,
        )
        const definition = model ? modelsById.get(model.modelId) : null
        const bayVariety = model?.bayWindow && modelsById.get(model.bayWindow.varietyId)

        return model && definition ? { definition: bayVariety ? { ...definition, name: bayVariety.name } : definition, model } : null
      })()
    : null
  const hasSelectedFittedBay = selectedModelIds.length > 0 && floors.some(floor => floor.models.some(model =>
    model.bayWindow && selectedModelIds.includes(model.id)))
  const selectedModelCount = hasSelectedFittedBay ? 1 : selectedModelIds.length
  const contextDetectedRooms = useMemo(
    () => buildWallTopology(contextFloor.walls, { floorFootprints: contextFloor.floorFootprints }).rooms,
    [contextFloor.walls, contextFloor.floorFootprints, WALL_TOPOLOGY_VERSION],
  )
  const addLoftFloorDisabledReason = useMemo(
    () => getAddLoftFloorDisabledReason(floors, activeFloorId),
    [floors, activeFloorId],
  )
  const selectedRoom: SelectedRoom | null = selectedRoomSignature
    ? (() => {
        const detectedRoom = contextDetectedRooms.find(
          (room) => room.signature === selectedRoomSignature,
        )
        const metadata = (contextFloor.rooms ?? []).find(
          (room) => room.signature === selectedRoomSignature,
        )

        return detectedRoom && metadata ? { detectedRoom, metadata } : null
      })()
    : null
  const selectedSurfaceWall =
    selectedSurface?.type === 'wall-face' ||
    selectedSurface?.type === 'wall-surface-fragment'
    ? contextFloor.walls.find((wall) => wall.id === selectedSurface.wallId) ?? null
    : null
  const applyMaterialToSelectedSurface = ({
    coverageHeight,
    customColor,
    materialId,
    textureRotation,
    textureScale,
    wallMode,
    wallSide,
  }: {
    coverageHeight?: number
    customColor?: string
    materialId: string
    textureRotation: number
    textureScale: number
    wallMode?: 'full' | 'lower'
    wallSide?: SurfaceWallSide
  }) => {
    if (!selectedSurface) {
      return
    }

    if (selectedSurface.type === 'room-floor') {
      assignRoomFloorMaterial(
        selectedSurface.floorId,
        selectedSurface.roomSignature,
        materialId,
        textureScale,
        textureRotation,
        customColor,
      )
      return
    }

    if (selectedSurface.type === 'ceiling') {
      assignRoomCeilingMaterial(
        selectedSurface.floorId,
        selectedSurface.roomSignature,
        materialId,
        textureScale,
        textureRotation,
        customColor,
      )
      return
    }

    if (selectedSurface.type === 'floor-slab-edge') {
      assignFloorSlabEdgeMaterial(
        selectedSurface.floorId,
        materialId,
        textureScale,
        textureRotation,
        customColor,
      )
      return
    }

    if (selectedSurface.type === 'portal-floor') {
      assignPortalFloorMaterial(
        selectedSurface.floorId,
        selectedSurface.wallId,
        selectedSurface.openingId,
        materialId,
        textureScale,
        textureRotation,
        customColor,
      )
      return
    }

    if (selectedSurface.type === 'roof') {
      assignRoofMaterial(
        selectedSurface,
        materialId,
        textureScale,
        textureRotation,
        customColor,
      )
      return
    }

    const wall = contextFloor.walls.find(
      (candidateWall) => candidateWall.id === selectedSurface.wallId,
    )

    if (selectedSurface.type === 'wall-surface-fragment') {
      assignWallFragmentMaterials(
        selectedSurface.fragments ?? [selectedSurface],
        materialId,
        wallMode === 'lower' ? coverageHeight ?? 1.2 : wall?.height ?? contextFloor.roomHeight,
        wallSide ?? 'both',
        textureScale,
        textureRotation,
        customColor,
      )
      return
    }

    if (selectedSurface.wallFaces && selectedSurface.wallFaces.length > 0) {
      assignWallMaterials(
        selectedSurface.wallFaces,
        materialId,
        wallMode === 'lower' ? coverageHeight ?? 1.2 : wall?.height ?? contextFloor.roomHeight,
        wallSide ?? selectedSurface.side,
        textureScale,
        textureRotation,
        customColor,
      )
      return
    }

    assignWallMaterial(
      selectedSurface.wallId,
      materialId,
      wallMode === 'lower' ? coverageHeight ?? 1.2 : wall?.height ?? contextFloor.roomHeight,
      wallSide ?? 'both',
      textureScale,
      textureRotation,
      customColor,
    )
  }
  const totalWallCount = floors.reduce(
    (wallCount, floor) => wallCount + floor.walls.length,
    0,
  )
  const canUndo = historyAvailability.canUndo
  const canRedo = historyAvailability.canRedo
  const canCopy = Boolean((selectedModel && !selectedModel.model.bayWindow && !hasSelectedFittedBay) || selectedWall)
  const canPaste = Boolean(clipboardItem)

  const getModelPlanHorizontalBounds = (
    model: PlacedModel,
    definition: ModelDefinition,
  ) => {
    const scale = model.scale ?? 1
    const width = definition.width * scale * (model.widthScale ?? 1)
    const depth = definition.depth * scale * (model.depthScale ?? 1)
    const rotation = model.rotation ?? 0

    const halfWidth = Math.abs(Math.cos(rotation)) * width / 2 + Math.abs(Math.sin(rotation)) * depth / 2
    const originToCentre = model.kitchenUnitOrigin === 'back' ? depth / 2 * (model.flipped ? -1 : 1) : 0
    const centreX = model.position.x - Math.sin(rotation) * originToCentre
    return { left: centreX - halfWidth, right: centreX + halfWidth }
  }

  const getModelVerticalBounds = (
    model: PlacedModel,
    definition: ModelDefinition,
  ) => {
    const scale = model.scale ?? 1
    const height = definition.height * scale
    const bottom =
      definition.wallMount === 'window'
        ? model.wallOpeningBottom ?? 0.9
        : definition.isLight
          ? model.height ?? definition.height
          : 0

    return {
      bottom,
      top: bottom + height,
    }
  }

  const alignSelectedModels = (direction: ModelAlignDirection) => {
    if (selectedModelIds.length < 2 || hasSelectedFittedBay) {
      return
    }

    recordHistory(`align:${direction}`)
    setFloors((currentFloors) =>
      currentFloors.map((floor) => {
        if (floor.id !== activeFloor.id) {
          return floor
        }

        const models = floor.models ?? []
        const selectedModels = selectedModelIds
          .map((modelId) => models.find((model) => model.id === modelId) ?? null)
          .filter((model): model is PlacedModel => Boolean(model))
        const referenceModel = selectedModels[0]
        const referenceDefinition = referenceModel
          ? modelsById.get(referenceModel.modelId)
          : undefined

        if (!referenceModel || !referenceDefinition) {
          return floor
        }

        const referenceBounds = getModelPlanHorizontalBounds(
          referenceModel,
          referenceDefinition,
        )
        const referenceVerticalBounds = getModelVerticalBounds(
          referenceModel,
          referenceDefinition,
        )
        const selectedIdSet = new Set(selectedModelIds.slice(1))
        const nextModels = models.map((model) => {
          if (!selectedIdSet.has(model.id)) {
            return model
          }

          const definition = modelsById.get(model.modelId)

          if (!definition) {
            return model
          }

          if (direction === 'left' || direction === 'right') {
            const currentEdge = getModelPlanHorizontalBounds(model, definition)[direction]
            const targetEdge = referenceBounds[direction]
            const deltaX = targetEdge - currentEdge

            if (Math.abs(deltaX) <= 0.000001) {
              return model
            }

            if (model.wallAttachment) {
              const wall = floor.walls.find(
                (candidateWall) =>
                  candidateWall.id === model.wallAttachment?.wallId,
              )
              const wallLength = wall
                ? Math.hypot(
                    wall.end.x - wall.start.x,
                    wall.end.y - wall.start.y,
                  )
                : 0
              const wallUnitX = wallLength > 0 && wall
                ? (wall.end.x - wall.start.x) / wallLength
                : 0

              if (!wall || Math.abs(wallUnitX) <= 0.000001) {
                return model
              }

              const requested = model.wallAttachment.offset + deltaX / wallUnitX
              const nextOffset = isPlanDoor(definition)
                ? getDoorWallOffset(wall, floor.walls, definition, requested, { model, fromOffset: model.wallAttachment.offset })
                : Math.max(
                0,
                Math.min(wallLength, requested),
              )
              if (nextOffset === null) return model
              const nextPosition = {
                x: wall.start.x + (wall.end.x - wall.start.x) * (nextOffset / wallLength),
                y: wall.start.y + (wall.end.y - wall.start.y) * (nextOffset / wallLength),
              }

              return {
                ...model,
                position: nextPosition,
                wallAttachment: {
                  ...model.wallAttachment,
                  offset: nextOffset,
                },
              }
            }

            return {
              ...model,
              position: {
                ...model.position,
                x: model.position.x + deltaX,
              },
            }
          }

          const verticalBounds = getModelVerticalBounds(model, definition)
          const targetBottom =
            direction === 'bottom'
              ? referenceVerticalBounds.bottom
              : referenceVerticalBounds.top -
                (verticalBounds.top - verticalBounds.bottom)

          if (definition.wallMount === 'window') {
            return {
              ...model,
              wallOpeningBottom: Math.max(0, targetBottom),
            }
          }

          if (definition.isLight) {
            return {
              ...model,
              height: Math.max(0.05, targetBottom),
            }
          }

          return model
        })

        return syncWallOpenings(
          {
            ...floor,
            models: nextModels,
          },
          modelsById,
        )
      }),
    )
  }

  const copySelection = () => {
    if (selectedModel && !hasSelectedFittedBay && !selectedModel.model.bayWindow) {
      const ids = new Set([...selectedModelIds, selectedModel.model.id])
      const models = floors.flatMap(floor => floor.models.filter(model => ids.has(model.id) ||
        (model.dormerAttachment && ids.has(model.dormerAttachment.dormerId))))
      setClipboardItem({ type: 'model', models: structuredClone(models) })
      return { modelIds: [...ids] }
    }
    if (selectedWall) {
      const ids = new Set([...selectedWallIds, selectedWall.id])
      const walls = floors.flatMap(floor => floor.walls.filter(wall => ids.has(wall.id)))
      setClipboardItem({ type: 'wall', walls: structuredClone(walls.map(wall => ({ ...wall, openings: undefined }))) })
      return { wallIds: [...ids] }
    }
  }

  const cutSelection = () => {
    const copied = copySelection()
    if (copied) deleteObjects(copied)
  }

  const preparePastedModel = (source: PlacedModel, id: string, floor: FloorLevel) => {
    const definition = modelsById.get(source.modelId)
    const pastedPosition = {
      x: source.position.x + 0.35,
      y: source.position.y + 0.35,
    }
    const wallObject = definition && isWallMountedDecoration(definition, source)
    const originalAttachment = source.wallAttachment
    const originalWall = floor.walls.find(wall => wall.id === originalAttachment?.wallId)
    const proposedWallMount = wallObject ? getWallMountedObjectPlacement(definition, floor.walls, pastedPosition, source) ??
      (originalWall && originalAttachment ? fitWallMountedObject(definition, originalWall,
        { ...originalAttachment, offset: originalAttachment.offset + 0.35 }, source, floor.walls) : null)
      : null
    const wallMount: Omit<ModelPlacement, 'floorId'> | null = wallObject
      ? resolveWallCabinetPlacement(definition, floor, modelsById, proposedWallMount, { ...source, id }) ??
        resolveWallCabinetPlacement(definition, floor, modelsById, proposedWallMount, { ...source, id },
          { snap: 'horizontal', snapDistance: Infinity })
      : definition?.wallMount ? getWallMountForPoint(pastedPosition, floor.walls) : null
    if (wallObject && !wallMount) return
    const dormerPlacement = definition?.roofMount === 'dormer'
      ? findDormerPlacement(
          floor.roofs ?? [],
          pastedPosition,
          definition.width,
          definition.depth,
        )?.placement ?? null
      : null
    const modelToPaste: PlacedModel = {
      ...source,
      id,
      height: wallMount?.height ?? source.height,
      position: dormerPlacement?.position ?? wallMount?.position ?? pastedPosition,
      roofAttachment: dormerPlacement?.roofAttachment,
      rotation:
        dormerPlacement?.rotation ?? wallMount?.rotation ?? source.rotation,
      wallAttachment: wallMount?.wallAttachment,
    }
    if (definition && !doorPlacementFits(definition, floor.walls, modelToPaste.wallAttachment, modelToPaste)) return
    return modelToPaste
  }

  const pasteClipboard = () => {
    if (!clipboardItem) return
    if (clipboardItem.type === 'wall') {
      const copies = clipboardItem.walls.map(wall => ({
        ...wall, id: createId(),
        start: { x: wall.start.x + 0.35, y: wall.start.y + 0.35 },
        end: { x: wall.end.x + 0.35, y: wall.end.y + 0.35 },
      }))
      const walls = [...activeFloor.walls, ...copies]
      if (wallEditCollapsesGeometry(activeFloor.walls, walls)) return
      recordHistory()
      setFloors(current => current.map(floor => floor.id === activeFloor.id ? { ...floor, walls } : floor))
      clearThreeDSelection()
      setSelectedWallIds(copies.map(wall => wall.id))
      setSelectedWallId(copies.at(-1)!.id)
      return
    }

    const ids = new Map(clipboardItem.models.map(model => [model.id, createId()]))
    const models = [...activeFloor.models]
    for (const source of clipboardItem.models) {
      const copy = preparePastedModel(source, ids.get(source.id)!, { ...activeFloor, models })
      if (!copy) return
      if (copy.linkedLightId) copy.linkedLightId = ids.get(copy.linkedLightId) ?? copy.linkedLightId
      if (copy.dormerAttachment) {
        const parent = copy.dormerAttachment.dormerId
        if (!ids.has(parent) && !activeFloor.models.some(model => model.id === parent)) return
        copy.dormerAttachment = { ...copy.dormerAttachment, dormerId: ids.get(parent) ?? parent }
      }
      models.push(copy)
    }
    const pastedFloor = { ...activeFloor, models }
    const nextFloor = clipboardItem.models.some(model => modelsById.get(model.modelId)?.wallMount)
      ? syncWallOpenings(pastedFloor, modelsById) : syncDormerWindows(pastedFloor, modelsById)
    recordHistory()
    setFloors(current => current.map(floor => floor.id === activeFloor.id ? nextFloor : floor))
    clearThreeDSelection()
    const pastedIds = [...ids.values()]
    setSelectedModelIds(pastedIds)
    setSelectedModelId(pastedIds.at(-1)!)
  }

  const getModelSelectionIds = (modelId: string) => {
    const floor = floors.find(floor => floor.models.some(model => model.id === modelId))
    const bay = floor?.models.find(model => model.id === modelId)?.bayWindow
    if (!floor || !bay) return [modelId]
    const models = floor.models.filter(model => model.bayWindow?.id === bay.id)
    const centre = models.find(model => model.bayWindow?.face === 'centre')?.id ?? modelId
    return [...models.filter(model => model.id !== centre).map(model => model.id), centre]
  }

  const selectModel = (modelId: string | null, additive = false, keepSelected = false) => {
    if (!modelId) {
      setSelectedModelId(null)
      setSelectedModelIds([])
      setSelectedRoofId(null)
      return
    }

    const group = getModelSelectionIds(modelId)
    const primary = group.at(-1)!
    // A 3D pick can finish after the next selection has already been queued.
    setSelectedModelIds(current => {
      const alreadySelected = current.includes(primary)
      if (keepSelected && alreadySelected) return current
      let next = group
      if (additive) {
        next = alreadySelected ? current.filter(id => !group.includes(id)) : [...current, ...group]
      } else if (alreadySelected && current.length === group.length) {
        next = []
      }
      setSelectedModelId(next.at(-1) ?? null)
      return next
    })

    setSelectedWallId(null)
    setSelectedWallIds([])
    setSelectedRoomSignature(null)
    setSelectedSurface(null)
    setSelectedRoofId(null)
    setWallTool(null)
  }

  const selectModelFromThreeD = (modelId: string, _floorId: string, keepSelected = false, additive = false) =>
    selectModel(modelId, additive, keepSelected)

  // The 3D scene can still have an older pick handler while a new frame is
  // being prepared. Toggle against the selection currently shown in the editor.
  const latestSelection = useRef({ selectedRoofId, selectedSurface })
  useLayoutEffect(() => {
    latestSelection.current = { selectedRoofId, selectedSurface }
  }, [selectedRoofId, selectedSurface])
  const selectRoofFromThreeD = (roofId: string, floorId: string, keepSelected = false) => {
    setIsRoofMode(false)
    const current = latestSelection.current
    const shouldDeselect = !keepSelected && current.selectedRoofId === roofId && current.selectedSurface?.type === 'roof' && !current.selectedSurface.part

    setSelectedRoofId(shouldDeselect ? null : roofId)
    setSelectedModelId(null)
    setSelectedModelIds([])
    setSelectedWallId(null)
    setSelectedWallIds([])
    setSelectedRoomSignature(null)
    setSelectedSurface(
      shouldDeselect
        ? null
        : {
            floorId,
            roofId,
            type: 'roof',
          },
    )
    setWallTool(null)
  }

  const selectRoofFromFloorplan = (roofId: string | null) => {
    if (roofId) setIsRoofMode(false)
    const roofFloor = roofId ? floors.find(floor => floor.roofs?.some(roof => roof.id === roofId)) : undefined
    if (roofFloor) {
      setRoofViewFloorId(roofFloor.id)
      setActiveFloorId(roofFloor.id)
    }
    setSelectedRoofId(roofId)
    setSelectedModelId(null)
    setSelectedModelIds([])
    setSelectedWallId(null)
    setSelectedWallIds([])
    setSelectedRoomSignature(null)
    setSelectedSurface(
      roofId && roofFloor
        ? {
            floorId: roofFloor.id,
            roofId,
            type: 'roof',
          }
        : null,
    )
    setWallTool(null)
  }

  const clearThreeDSelection = () => {
    setSelectedModelId(null)
    setSelectedModelIds([])
    setSelectedRoofId(null)
    setSelectedWallId(null)
    setSelectedWallIds([])
    setSelectedRoomSignature(null)
    setSelectedSurface(null)
    setWallTool(null)
  }

  const selectEditingFloor = (floorId: string, roofView = false) => {
    setActiveFloorId(floorId)
    setKitchenZoneDraft(draft => draft?.floorId === floorId && !roofView ? draft : null)
    setAssistantPreview(preview => preview?.proposal.method === 'kitchen-layout' && preview.proposal.floorId !== floorId ? null : preview)
    setRoofViewFloorId(roofView ? floorId : null)
    setIsRoofMode(false)
    if (roofView) setPendingModelId(null)
    clearThreeDSelection()
    setRoofPlacementPreview(null)
  }

  const assistantProjectId = `${projectLoadRevision}:${initialProject.floors[0].id}`
  const activeKitchenZoneDraft = kitchenZoneDraft?.floorId === activeFloor.id && kitchenZoneDraft.project === projectLoadRevision
    ? kitchenZoneDraft.sketch : null
  const activeKitchenArea = assistantOpen && !activeKitchenZoneDraft && kitchenAreaOverlay?.floorId === activeFloor.id
    ? kitchenAreaOverlay : undefined
  const kitchenZoneSketch = activeKitchenZoneDraft ?? (assistantOpen && !activeKitchenArea && activeFloor.kitchenZones?.length
    ? { drawing: false, boxes: activeFloor.kitchenZones } : null)
  const showKitchenArea = useCallback((overlay: KitchenAreaOverlay | null) => {
    setKitchenAreaOverlay(overlay)
    if (overlay?.active) {
      setWallTool(null)
      setIsRoofMode(false)
      setRoofViewFloorId(null)
      setPendingModelId(null)
      setRoofPlacementPreview(null)
    }
  }, [])
  const startKitchenZones = (roomSignature?: string) => {
    setKitchenZoneDraft({ floorId: activeFloor.id, project: projectLoadRevision,
      sketch: { drawing: true, boxes: activeFloor.kitchenZones ?? [], roomSignature: roomSignature ?? selectedRoomSignature ?? undefined } })
    setWallTool(null)
    setIsRoofMode(false)
    setRoofViewFloorId(null)
    setPendingModelId(null)
    setRoofPlacementPreview(null)
  }
  const saveKitchenZones = () => {
    setKitchenZoneDraft(null)
    if (!activeKitchenZoneDraft || JSON.stringify(activeKitchenZoneDraft.boxes) === JSON.stringify(activeFloor.kitchenZones ?? [])) return
    recordHistory()
    const boxes = activeKitchenZoneDraft.boxes
    setFloors(current => current.map(floor => floor.id === activeFloor.id ? { ...floor, kitchenZones: boxes.length ? boxes : undefined } : floor))
  }
  const assistantRevision = `${projectLoadRevision}:${historyVersion}:${modelAssetVersion}:${internalWallThickness}`
  const currentAssistantPreview = !activeKitchenZoneDraft && !activeKitchenArea?.active && assistantPreview?.floors === floors && assistantPreview.revision === assistantRevision &&
    (assistantPreview.proposal.method !== 'kitchen-layout' || assistantPreview.proposal.floorId === activeFloor.id) ? assistantPreview : null
  const kitchenLayoutPreview = useMemo(() => {
    if (currentAssistantPreview?.proposal.method !== 'kitchen-layout') return undefined
    const floor = currentAssistantPreview.previewFloors.find(floor => floor.id === currentAssistantPreview.proposal.floorId)
    if (!floor) return undefined
    const definitions = new Map(currentAssistantPreview.modelDefinitions?.map(definition => [definition.id, definition]))
    return { floorId: floor.id, units: floor.models.flatMap(model => {
      const definition = definitions.get(model.modelId)
      return definition ? [{ model, definition }] : []
    }) }
  }, [currentAssistantPreview])
  const modelPreviewFloors = useMemo(() => {
    if (!currentAssistantPreview || !['model-variants', 'floor-alignment', 'plan-import'].includes(currentAssistantPreview.proposal.method ?? '')) return floors
    const replacements = new Map(currentAssistantPreview.previewFloors.map(floor => [floor.id, floor]))
    return floors.map(floor => replacements.get(floor.id) ?? floor)
  }, [currentAssistantPreview, floors])
  const captureAssistantSource = () => makeSceneSource({
    floors, models: modelsById, projectId: assistantProjectId, revision: assistantRevision,
    wallMaterials: surfaceAssignments.flatMap(assignment => assignment.target.type === 'wall-face' || assignment.target.type === 'wall-surface-fragment'
      ? [{ wallId: assignment.target.wallId, materialId: assignment.materialId }] : []),
    selection: { floorId: activeFloor.id, roomSignature: selectedRoomSignature, wallIds: selectedWallIds,
      modelIds: selectedModelIds, roofId: selectedRoofId }, partitionThickness: internalWallThickness,
  })

  const previewAssistantLayout = (option: DesignOption | null, sourceFloors: FloorLevel[], revision: string) => {
    if (sourceFloors !== floors || currentFloorsRef.current !== floors || projectGeneration.current !== projectLoadRevision || revision !== assistantRevision) return
    if (!option) { setAssistantPreview(null); return }
    const { proposal, edits } = option
    const nextFloors = materializeProposalFloors(floors, proposal.floorId, edits)
    if (!nextFloors) return
    const previewFloors = nextFloors.filter((floor, index) => floor !== floors[index])
    setAssistantPreview({ proposal, previewFloors, floors, revision, stair: edits.stair, overlays: edits.overlays,
      modelDefinitions: edits.modelDefinitions })
    if (activeFloorId !== proposal.floorId) selectEditingFloor(proposal.floorId)
    setRoofViewFloorId(null)
    if (isRoofMode) setIsRoofMode(false)
    if (proposal.method === 'kitchen-layout') setPendingModelId(null)
  }

  const focusKitchenPreview = (floor: FloorLevel, eye: Point, target: Point) => {
    const position = new Vector3(eye.x, floor.elevation + Math.min(1.65, floor.roomHeight - .1), eye.y)
    const lookAt = new Vector3(target.x, floor.elevation + Math.min(1.12, floor.roomHeight - .15), target.y)
    const quaternion = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(position, lookAt, new Vector3(0, 1, 0)))
    setThreeDNavigationFloorId(floor.id)
    setSelectedFloorViewId(floor.id)
    restoreThreeDViewCameraState({ position, quaternion })
  }

  const captureKitchenPreview = (modelId: string, signal: AbortSignal) => new Promise<string>((resolve, reject) => {
    const unavailable = 'The kitchen is not ready in the 3D view. Choose View in 3D and try again.'
    if (signal.aborted) { reject(signal.reason); return }
    const timeout = window.setTimeout(() => { cleanup(); reject(new Error(unavailable)) }, 8000)
    const cancel = () => { cleanup(); reject(signal.reason) }
    const cleanup = () => {
      window.clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      if (kitchenFrameCapture.current === capture) kitchenFrameCapture.current = null
    }
    const capture: ViewportFrameCapture = (canvas, scene) => {
      const group = scene.getObjectByName('assistant-kitchen-preview')
      if (!group?.visible || group.userData.kitchenPreviewId !== modelId || !canvas.width || !canvas.height) return
      cleanup()
      try {
        const width = Math.min(canvas.width, canvas.height * 4 / 3)
        const height = width * 3 / 4
        const image = document.createElement('canvas')
        image.width = kitchenReviewImageSize
        image.height = kitchenReviewImageSize * 3 / 4
        const context = image.getContext('2d', { alpha: false })
        if (!context) throw new Error(unavailable)
        context.drawImage(canvas, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height,
          0, 0, image.width, image.height)
        resolve(image.toDataURL('image/jpeg', .82))
      } catch { reject(new Error('The 3D view could not be captured.')) }
    }
    signal.addEventListener('abort', cancel, { once: true })
    kitchenFrameCapture.current = capture
  })

  const applyAssistantLayout = (proposal: DesignProposal, edits: FloorEdits, sourceFloors: FloorLevel[]) => {
    if (!proposal.validation.passed || sourceFloors !== floors || currentFloorsRef.current !== floors || projectGeneration.current !== projectLoadRevision ||
      proposal.projectId !== assistantProjectId || proposal.sourceRevision !== assistantRevision) return false
    const nextFloors = materializeProposalFloors(floors, proposal.floorId, edits)
    if (!nextFloors) return false
    const removedWalls = new Set([edits, ...(edits.additionalFloors ?? []).map(item => item.edits)].flatMap(change => change.removedWallIds ?? []))
    const removedOpenings = new Map(nextFloors.flatMap((next, index) => {
      if (next === floors[index]) return []
      const kept = new Set(next.walls.flatMap(wall => wall.openings?.map(opening => opening.id) ?? []))
      const removed = floors[index].walls.flatMap(wall => wall.openings?.filter(opening => !kept.has(opening.id)).map(opening => opening.id) ?? [])
      return removed.length ? [[next.id, new Set(removed)] as const] : []
    }))
    recordHistory()
    if (edits.stair) {
      registerStairModels([edits.stair.definition])
    }
    if (edits.modelDefinitions?.length) registerParametricModels(edits.modelDefinitions)
    if (edits.stair || edits.modelDefinitions?.length) {
      setAvailableModels([...modelLibrary])
      setSceneRevision(value => value + 1)
    }
    setFloors(nextFloors)
    if (proposal.method === 'floor-alignment') {
      const originalRooms = floors.find(f => f.id === proposal.floorId)!.rooms
      const updated = new Map(edits.rooms.map(r => [r.id, r.signature]))
      const signatures = new Map(originalRooms.map(r => [r.signature, updated.get(r.id)]))
      setSurfaceAssignments(current => current.map(assignment => {
        const target = assignment.target
        if ((target.type !== 'room-floor' && target.type !== 'ceiling') || target.floorId !== proposal.floorId || !target.roomSignature) return assignment
        const roomSignature = signatures.get(target.roomSignature)
        return roomSignature ? { ...assignment, target: { ...target, roomSignature } } : assignment
      }))
    }
    if (proposal.method === 'plan-import') setShowImages(true)
    if (removedWalls.size || removedOpenings.size) setSurfaceAssignments(assignments => assignments.filter(({ target: surface }) =>
      !('wallId' in surface && removedWalls.has(surface.wallId)) &&
      !(surface.type === 'portal-floor' && removedOpenings.get(surface.floorId)?.has(surface.openingId))))
    if (!edits.additionalFloors?.some(floor => floor.floorId === activeFloorId)) selectEditingFloor(proposal.floorId)
    setAssistantPreview(null)
    setIsRoofMode(false)
    setPendingModelId(null)
    return true
  }

  const selectSurfaceFromThreeD = (surface: SelectableSurface, keepSelected = false) => {
    if (surface.type === 'roof') setIsRoofMode(false)
    if (selectableSurfacesMatch(latestSelection.current.selectedSurface, surface)) {
      if (!keepSelected) clearThreeDSelection()
      return
    }

    setSelectedSurface(surface)
    setSelectedModelId(null)
    setSelectedModelIds([])
    setSelectedRoofId(surface.type === 'roof' ? surface.roofId : null)
    setSelectedWallIds([])

    if (surface.type === 'wall-face') {
      setSelectedWallId(surface.wallId)
      setSelectedWallIds([surface.wallId])
      setSelectedRoomSignature(null)
      return
    }

    if (surface.type === 'wall-surface-fragment') {
      setSelectedWallId(null)
      setSelectedWallIds([])
      setSelectedRoomSignature(null)
      return
    }

    setSelectedWallId(null)
    setSelectedRoomSignature(
      surface.type === 'floor-slab-edge' ||
        surface.type === 'portal-floor' ||
        surface.type === 'roof'
        ? null
        : surface.roomSignature,
    )
  }

  const selectWall = (wallId: string | null, additive = false) => {
    if (!wallId) {
      setSelectedWallId(null)
      setSelectedWallIds([])
      setSelectedRoofId(null)
      setSelectedSurface(null)
      return
    }

    if (additive) {
      setSelectedWallIds((currentSelectedIds) => {
        const nextSelectedIds = currentSelectedIds.includes(wallId)
          ? currentSelectedIds.filter((selectedId) => selectedId !== wallId)
          : [...currentSelectedIds, wallId]

        setSelectedWallId(nextSelectedIds.at(-1) ?? null)
        return nextSelectedIds
      })
    } else {
      setSelectedWallId(wallId)
      setSelectedWallIds([wallId])
    }

    setSelectedModelId(null)
    setSelectedModelIds([])
    setSelectedRoofId(null)
    setSelectedRoomSignature(null)
    setSelectedSurface(null)
    setWallTool(null)
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isMaterialEditorOpen || isAccountOpen || catalogueAccountOpen || editorDialog ||
          isTextEntryElement(event.target) || event.target instanceof Element && event.target.closest('.design-assistant')) {
        return
      }

      const key = event.key.toLowerCase()

      if (key === 'escape' && pendingModelId) {
        event.preventDefault()
        setPendingModelId(null)
        return
      }

      if (key === 'delete' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey &&
          !pendingModelId && !wallTool && !isModelSelectorOpen && !currentAssistantPreview &&
          !document.querySelector('dialog[open], [role="dialog"], .canvas-context-menu') &&
          (event.target === document.body || event.target instanceof Element && event.target.closest('.editor-pane'))) {
        const modelIds = selectedModelIds.length ? selectedModelIds : selectedModelId ? [selectedModelId] : []
        const wallIds = !selectedSurface ? selectedWallIds : []
        const roofIds = selectedRoofId && (!selectedSurface || selectedSurface.type === 'roof' && !selectedSurface.part)
          ? [selectedRoofId] : []
        if (modelIds.length || wallIds.length || roofIds.length) {
          event.preventDefault()
          deleteObjects({ modelIds, wallIds, roofIds })
        }
        return
      }

      if (!(event.ctrlKey || event.metaKey)) {
        return
      }

      if (key === 'z' && event.shiftKey) {
        event.preventDefault()
        redo()
        return
      }

      if (key === 'z') {
        event.preventDefault()
        undo()
        return
      }

      if (key === 'y') {
        event.preventDefault()
        redo()
        return
      }

      if (key === 'c') {
        if (window.getSelection()?.isCollapsed === false) return
        event.preventDefault()
        copySelection()
        return
      }

      if (key === 'x') {
        event.preventDefault()
        cutSelection()
        return
      }

      if (key === 'v') {
        event.preventDefault()
        pasteClipboard()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
          isMaterialEditorOpen,
          isAccountOpen,
          catalogueAccountOpen,
          editorDialog,
          activeFloor,
          activeFloorId,
          clipboardItem,
          floors,
          selectedFloorViewId,
          selectedModel,
          selectedModelId,
          selectedModelIds,
          pendingModelId,
          wallTool,
          isModelSelectorOpen,
          currentAssistantPreview,
          selectedRoofId,
          selectedSurface,
          surfaceAssignments,
          selectedRoomSignature,
          selectedWall,
          selectedWallId,
          selectedWallIds,
          wallKind,
          historyVersion,
  ])

  return (
    <EditorSettingsContext.Provider value={editorSettings}><MaterialCatalogueContext.Provider value={materialCatalogue}><main className="app-shell">
      {modelPreferencesOpen && <ModelPreferencesDialog preferences={modelPreferences}
        onClose={() => setModelPreferencesOpen(false)} onApply={preferences => {
          if (preferences.skirtingProfile !== modelPreferences.skirtingProfile) {
            recordHistory()
            setModelPreferences(preferences)
          }
          setModelPreferencesOpen(false)
        }} />}
      {settingsOpen && <EditorSettingsDialog materials={selectableMaterials} onClose={() => setSettingsOpen(false)} onSave={settings => {
        try { localStorage.setItem(settingsStorageKey, JSON.stringify(settings)) } catch {
          setLoadFeedback({ error: true, message: 'Settings apply for this session. Browser storage is unavailable.' })
        }
        setEditorSettings(settings)
        setSettingsOpen(false)
      }} />}
      {editorDialog && <EditorDialog key={editorDialog.id} {...editorDialog.options} onDecision={closeEditorDialog} />}
      {loadFeedback && <div className="project-load-feedback" role={loadFeedback.error ? 'alert' : 'status'}>
        <span>{loadFeedback.message}</span>
        {loadFeedback.offerFileInput && <button type="button" onClick={() => { void loadProject(readTextFromInputFile) }}>Use standard file chooser</button>}
        {isSavingProject && deviceSavePickerRef.current && <button type="button" onClick={() => deviceSavePickerRef.current?.abort()}>Cancel save</button>}
        <button type="button" onClick={() => setLoadFeedback(null)}>Dismiss</button>
      </div>}
      {isAccountOpen && <AccountDialog onClose={() => { setWorkspaceDialog(null); setCloudSaveRequested(false) }}
        onOpenFromDevice={workspaceDialog === 'open' ? () => { setWorkspaceDialog(null); void loadProject() } : undefined}
        onSessionChange={signedIn => { workspaceSignedIn.current = signedIn }}
        onSignedIn={cloudSaveRequested ? () => { setWorkspaceDialog(null); setCloudSaveRequested(false); void saveProject('cloud') } : undefined}
        onOpenProject={cloudSaveRequested ? undefined : project => {
          setWorkspaceDialog(null)
          void loadProject(async () => ({ fileName: project.name, contents: await workspaceClient.readProject(project.id) }), undefined, project)
        }} />}
      {isMaterialEditorOpen ? <MaterialEditor materials={materialBrowserItems} onRemove={removeLocalMaterial}
        libraryStatus={personalLibraryStatus} onRetryLibrary={refreshPersonalLibrary}
        onClose={() => setIsMaterialEditorOpen(false)}
        catalogue={{ token: portalAdminToken, onPublished: refreshPortalCatalog, onUpdate: updateMaterialCatalogue,
          onSaved: material => {
            const previous = surfaceMaterialsById.get(material.id)
            const appearanceChanged = previous?.category !== material.category ||
              indirectContentKey(indirectAssetIdentity(previous?.pbr)) !== indirectContentKey(indirectAssetIdentity(material.pbr))
            registerLocalSurfaceMaterials([material])
            setAvailableMaterials([...surfaceMaterialCatalog])
            if (appearanceChanged) {
              setSceneRevision(revision => revision + 1)
              bakedLightingRef.current = undefined
              setLoadedLightingCache(undefined)
            }
          },
        }}
        onImported={materials => {
          registerLocalSurfaceMaterials(materials.filter(material => !surfaceMaterialsById.has(material.id)))
          setAvailableMaterials([...surfaceMaterialCatalog])
        }}
        onSave={async material => {
          let storageError: unknown
          try { await saveLocalMaterial(material) } catch (error) { storageError = error }
          const used = collectLocalMaterialDefinitions({ floors, surfaceAssignments, modelDefinitions: getSavedProjectModelDefinitions(floors) }, [material]).length > 0
          const previousMaterial = surfaceMaterialsById.get(material.id)
          const appearanceChanged = used && previousMaterial !== material &&
            indirectContentKey(indirectAssetIdentity(previousMaterial)) !== indirectContentKey(indirectAssetIdentity(material))
          if (used) recordHistory()
          registerLocalSurfaceMaterials([material])
          setAvailableMaterials([...surfaceMaterialCatalog])
          if (appearanceChanged) {
            setSceneRevision(revision => revision + 1)
            bakedLightingRef.current = undefined
            setLoadedLightingCache(undefined)
          }
          if (storageError) throw storageError
        }} /> : null}
      {catalogueAccountOpen && <PortalAccountDialog session={portalSession} checking={checkingPortal}
        onClose={() => setCatalogueAccountOpen(false)} onSignedIn={() => setCatalogueAccountOpen(false)} />}
      <LeftToolRail
        activeFloorId={activeFloor.id}
        isRoofView={isRoofView}
        floors={floors}
        internalWallThickness={internalWallThickness}
        isAddingWall={isAddingWall}
        isSplittingWall={isSplittingWall}
        isRoofMode={isRoofMode}
        materials={stillMaterials}
        objectLibrary={{ models: browsableModels, modelAssetVersion, publicCatalogue, personalCatalogue }}
        openPanel={isAddingWall && railPanel === 'wall' ? null : railPanel}
        onOpenMaterialEditor={openMaterialEditor}
        onPanelChange={setRailPanel}
        selectedSurface={selectedSurface}
        selectedModelCount={selectedModelCount}
        selectedWallHeight={selectedSurfaceWall?.height ?? null}
        wallCount={totalWallCount}
        wallHeight={Math.min(newWallHeight, MAX_WALL_HEIGHT_METERS)}
        wallKind={wallKind}
        onAddEmptyFloor={() => addFloor({ copyExternalWalls: false })}
        onAddFloor={() => addFloor({ copyExternalWalls: true })}
        onAddCeilingLoftFloor={addCeilingLoftFloor}
        onAddObject={id => {
          setRailPanel(null)
          chooseModel(id)
        }}
        addLoftFloorDisabledReason={addLoftFloorDisabledReason}
        onAlignModels={alignSelectedModels}
        onApplyMaterial={applyMaterialToSelectedSurface}
        onDeleteFloor={deleteActiveFloor}
        onOpenModelSelector={() => openObjectBrowser()}
        onOpenKitchenDesigner={openKitchenDesigner}
        onRoofModeChange={(nextIsRoofMode) => {
          setIsRoofMode(nextIsRoofMode)

          if (nextIsRoofMode) {
            setSelectedRoofId(null)
            setSelectedSurface(current => current?.type === 'roof' ? null : current)
            setWallTool(null)
            setPendingModelId(null)
          }
        }}
        onSelectFloor={selectEditingFloor}
        onSlabThicknessChange={updateActiveFloorSlabThickness}
        onCeilingModeChange={updateActiveFloorCeilingMode}
        onToggleAddWall={() => {
          setRoofViewFloorId(null)
          setIsRoofMode(false)
          setWallTool(value => value === 'add' ? null : 'add')
        }}
        onToggleSplitWall={() => {
          setRoofViewFloorId(null)
          setIsRoofMode(false)
          setPendingModelId(null)
          setWallTool(value => value === 'split' ? null : 'split')
        }}
        onInternalWallThicknessChange={setInternalWallThickness}
        onWallHeightChange={setNewWallHeight}
        onWallKindChange={(nextWallKind) => {
          recordHistory()
          setWallKind(nextWallKind)
        }}
      />

      <section
        ref={editorGridRef}
        className={isResizingSplit ? 'editor-grid resizing' : 'editor-grid'}
        aria-label="House floorplan editor"
        style={{
          '--split-left': `${splitPercent}fr`,
          '--split-right': `${100 - splitPercent}fr`,
        } as CSSProperties}
      >
        <FloorplanCanvas
          assistantPreview={currentAssistantPreview}
          kitchenArea={activeKitchenArea}
          kitchenZones={kitchenZoneSketch ? { ...kitchenZoneSketch, onAddBox: box => {
            setKitchenZoneDraft(current => current?.floorId === activeFloor.id && current.project === projectLoadRevision && current.sketch.drawing
              && current.sketch.boxes.length < 64 && !current.sketch.boxes.some(existing => existing.minX === box.minX &&
                existing.minY === box.minY && existing.maxX === box.maxX && existing.maxY === box.maxY)
              ? { ...current, sketch: { ...current.sketch, boxes: [...current.sketch.boxes, box] } } : current)
          } } : undefined}
          assistantPanel={<>
            {activeKitchenZoneDraft && <aside className="design-assistant" aria-label="Cabinet zones">
              <header className="design-assistant-header"><div><h2>Mark cabinet areas</h2><p>{activeFloor.name}</p></div></header>
              <div className="design-assistant-proposal">
                <p>Click a wall to mark space for a cabinet run. For part of a wall, drag from the wall into the room to draw a box.</p>
                <p role="status">{activeKitchenZoneDraft.boxes.length} {activeKitchenZoneDraft.boxes.length === 1 ? 'area' : 'areas'} marked on this floor</p>
                <div className="design-assistant-actions">
                  <button type="button" disabled={!activeKitchenZoneDraft.boxes.length} onClick={() => setKitchenZoneDraft(current =>
                    current && { ...current, sketch: { ...current.sketch, boxes: current.sketch.boxes.slice(0, -1) } })}>Remove last area</button>
                  <button type="button" onClick={() => setKitchenZoneDraft(null)}>Cancel</button>
                  <button type="button" className="design-assistant-primary" onClick={saveKitchenZones}>Done drawing</button>
                </div>
              </div>
            </aside>}
            <DesignAssistant key={projectLoadRevision} open={assistantOpen} onClose={() => setAssistantOpen(false)}
              floors={floors} activeFloorId={activeFloor.id} revision={assistantRevision} captureSource={captureAssistantSource}
              onPreview={previewAssistantLayout} onApply={applyAssistantLayout}
              kitchen={{ projectId: assistantProjectId, selectedRoomSignature, onOpenDesigner: openKitchenDesigner, onSelectFloor: selectEditingFloor,
                onDrawZones: startKitchenZones, drawingZones: !!activeKitchenZoneDraft, onAreaOverlay: showKitchenArea,
                getProjectStyles: () => kitchenStylesFromUnits(getProjectKitchenUnits()), onFocus: focusKitchenPreview,
                onCapture: captureKitchenPreview }} />
          </>}
          showImages={showImages}
          onShowImagesChange={setShowImages}
          projectMenu={onClose => (
            <Toolbar onClose={onClose} onOpenSettings={() => setSettingsOpen(true)}
              onOpenModelPreferences={() => setModelPreferencesOpen(true)}
              isEngineConsoleOpen={isEngineConsoleOpen}
              onEngineConsoleOpenChange={setIsEngineConsoleOpen}
              onLoadProject={() => { void loadProject() }}
              onOpenWorkspaceProjects={workspaceEnabled ? () => setWorkspaceDialog('open') : undefined}
              recentProjects={recentProjects}
              onLoadRecentProject={id => {
                const entry = recentProjects.find(project => project.id === id)
                if (entry) void loadProject(() => readRecentProject(entry), id)
              }}
              onNewProject={newProject}
              onOpenMaterialEditor={openMaterialEditor}
              onOpenObjectBrowser={() => openObjectBrowser()}
              onOpenKitchenDesigner={openKitchenDesigner}
              onOpenPortalAccount={staticEditor ? undefined : () => setCatalogueAccountOpen(true)}
              isPortalSignedIn={!!portalSession}
              onOpenAccount={workspaceEnabled ? () => setWorkspaceDialog('account') : undefined}
              onOpenDesignAssistant={() => setAssistantOpen(true)}
              onSaveProject={() => { void saveProject() }}
              onSaveToDevice={() => { void saveProject('device') }}
              onDownloadCopy={() => { void saveProject('download') }}
              onSaveToCloud={workspaceEnabled ? () => { void saveProject('cloud') } : undefined}
              canSave={!isSavingProject}
              saveToDevice={saveDestination?.kind === 'device' || (!saveDestination && !workspaceEnabled)}
              isSaving={isSavingProject}
            />
          )}
          editControls={<EditToolbar
            canAlign={selectedModelCount >= 2}
            canCopy={canCopy}
            canPaste={canPaste}
            canRedo={canRedo}
            canUndo={canUndo}
            isAlignOpen={railPanel === 'align'}
            onCopy={copySelection}
            onCut={cutSelection}
            onPaste={pasteClipboard}
            onRedo={redo}
            onToggleAlign={() => {
              setIsRoofMode(false)
              setRailPanel(panel => panel === 'align' ? null : 'align')
            }}
            onUndo={undo}
          />}
          onGroundImageChange={image => {
            recordHistory()
            setFloors(current => current.map(floor => floor.id === activeFloor.id ? { ...floor, groundImage: image } : floor))
          }}
          modelTransformPreviewRef={modelTransformPreviewRef}
          activeFloor={activeFloor}
          onSelectFloor={selectEditingFloor}
          isRoofView={isRoofView}
          floors={floors}
          initialViewport={floorplanViewportsRef.current[activeFloor.id]}
          internalWallThickness={internalWallThickness}
          isAddingWall={isAddingWall}
          isSplittingWall={isSplittingWall}
          isRoofMode={isRoofMode}
          modelAssetVersion={modelAssetVersion}
          placementModel={pendingModel}
          projectFileName={projectFileName}
          selectedModelId={selectedModelId}
          selectedModelIds={selectedModelIds}
          selectedRoofId={selectedRoofId}
          selectedWallId={selectedWallId}
          selectedWallIds={selectedWallIds}
          wallHeight={Math.min(newWallHeight, MAX_WALL_HEIGHT_METERS)}
          wallKind={wallKind}
          onAddWall={addWall}
          onSplitWall={splitWall}
          onJoinWalls={joinWalls}
          onAddRoof={addRoof}
          onCancelModelPlacement={() => setPendingModelId(null)}
          onDeleteModel={deleteModelSelection}
          onEditModelVariety={editPlacedModelVariety}
          onDeleteRoof={id => deleteObjects({ roofIds: [id] })}
          onDeleteWalls={wallIds => deleteObjects({ wallIds })}
          onFillOpening={fillUnfittedOpening}
          onExitAddWall={exitWallTool}
          onStopAddingWalls={stopAddingWalls}
          onStartMeasuring={() => setIsRoofMode(false)}
          onOpenProperties={openProperties}
          onViewportChange={updateFloorplanViewport}
          onSelectModel={selectModel}
          onSelectRoof={selectRoofFromFloorplan}
          onRoofPlacementPreviewChange={setRoofPlacementPreview}
          onPlaceModel={(placement) => {
            if (pendingModelId) addModel(pendingModelId, placement)
          }}
          selectedRoomSignature={selectedRoomSignature}
          onMoveRoomLabel={(floorId, signature, labelPosition) => updateRoomLabel(floorId, signature, { labelPosition })}
          onRenameRoomLabel={renameRoomFromPlan}
          onSelectRoom={(roomSignature) => {
            setSelectedRoomSignature(roomSignature)
            setSelectedWallId(null)
            setSelectedWallIds([])
            setSelectedModelId(null)
            setSelectedModelIds([])
            setSelectedRoofId(null)
            setSelectedSurface(null)
          }}
          onSelectWall={selectWall}
          onUpdateModel={updateModel}
          onUpdateRoof={updateRoof}
          onUpdateWall={updateWallGeometry}
          onUpdateWalls={updateWallGeometries}
          viewportRestoreRevision={floorplanRestoreRevision}
        >
          {transformControls => {
            if (!isPropertiesOpen) return null
            const panel = (
              <ContextPanel
                lightControl={localLightControl}
                transformControls={transformControls}
                activeFloor={contextFloor}
                floors={floors}
                canVaultRoom={!floors.some(floor => floor.elevation > contextFloor.elevation)}
                selectedModel={selectedModel}
                selectedRoom={selectedRoom}
                selectedSurface={selectedSurface}
                selectedWall={selectedWall ?? selectedSurfaceWall ?? undefined}
                surfaceAssignments={surfaceAssignments}
                surfaceMaterials={selectedModel?.definition?.catalogueFinishes?.length
                  ? [...selectableMaterials, ...selectedModel.definition.catalogueFinishes] : selectableMaterials}
                onClose={() => setIsPropertiesOpen(false)}
                onDeleteModel={deleteModelSelection}
                onAddDormerWindow={addWindowToDormer}
                onSelectDormerWindow={modelId => {
                  setSelectedModelId(modelId)
                  setSelectedModelIds([modelId])
                }}
                onRenameRoom={(signature, name) => updateRoomLabel(contextFloor.id, signature, { name })}
                onUpdateRoomCeilingMode={(roomSignature, ceilingMode) => {
                  const room = contextFloor.rooms.find(candidate => candidate.signature === roomSignature)
                  if (!room || (room.ceilingMode ?? contextFloor.ceilingMode ?? 'horizontal') === ceilingMode) return
                  recordHistory()
                  setFloors(currentFloors => currentFloors.map(floor =>
                    floor.id === contextFloor.id
                      ? { ...floor, rooms: floor.rooms.map(candidate =>
                        candidate.signature === roomSignature ? { ...candidate, ceilingMode } : candidate) }
                      : floor,
                  ))
                }}
                onUpdateModel={updateModel}
                onUpdateWall={updateWallGeometry}
              />
            )
            return propertiesFullscreenHost ? createPortal(panel, propertiesFullscreenHost) : panel
          }}
        </FloorplanCanvas>
        <div
          className="view-splitter"
          role="separator"
          aria-label="Resize 2D and 3D views"
          aria-orientation="vertical"
          tabIndex={0}
          onPointerDown={(event) => {
            event.preventDefault()
            setIsResizingSplit(true)
          }}
          onDoubleClick={() => setSplitPercent(50)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              event.preventDefault()
              setSplitPercent((currentPercent) => Math.max(25, currentPercent - 5))
            }

            if (event.key === 'ArrowRight') {
              event.preventDefault()
              setSplitPercent((currentPercent) => Math.min(75, currentPercent + 5))
            }

            if (event.key === 'Home') {
              event.preventDefault()
              setSplitPercent(25)
            }

            if (event.key === 'End') {
              event.preventDefault()
              setSplitPercent(75)
            }

            if (event.key === 'Enter') {
              event.preventDefault()
              setSplitPercent(50)
            }
          }}
        />
        <ThreeDView
          skirtingProfile={modelPreferences.skirtingProfile}
          suspended={isMaterialEditorOpen || isAccountOpen || catalogueAccountOpen || objectBrowserVisible}
          lightControl={localLightControl}
          savedIndirectLighting={loadedLightingCache}
          lightingResetRevision={projectLoadRevision}
          ambientLighting={ambientLighting}
          onAmbientLightingChange={setAmbientLighting}
          diffuseProbeResolution={diffuseProbeResolution}
          onDiffuseProbeResolutionChange={setDiffuseProbeResolution}
          exposureStops={exposureStops}
          onExposureStopsChange={setExposureStops}
          onIndirectLightingReady={updateBakedLighting}
          modelTransformPreviewRef={modelTransformPreviewRef}
          activeFloorId={selectedFloorViewId === ALL_FLOORS_VIEW_ID
            ? threeDNavigationFloorId : selectedFloorViewId}
          onFloorViewChange={setSelectedFloorViewId}
          cameraRestoreRevision={cameraRestoreRequest.revision}
          cameraViewState={cameraRestoreRequest.state}
          floors={modelPreviewFloors}
          kitchenLayoutPreview={kitchenLayoutPreview}
          kitchenFrameCapture={kitchenFrameCapture}
          isEngineConsoleOpen={isEngineConsoleOpen}
          lightDirection={sunPosition}
          modelAssetVersion={modelAssetVersion}
          placementModel={isFittedBayWindow(pendingModel?.windowDesign) ? null : pendingModel}
          roofPlacementPreview={roofPlacementPreview}
          onClearSelection={clearThreeDSelection}
          onDeleteModel={deleteModelSelection}
          onEditModelVariety={editPlacedModelVariety}
          onCameraViewStateChange={updateThreeDViewCameraState}
          onEngineConsoleOpenChange={setIsEngineConsoleOpen}
          onSelectFloor={(floorId) => {
            setThreeDNavigationFloorId(floorId)
            setSelectedFloorViewId((currentFloorViewId) =>
              currentFloorViewId === ALL_FLOORS_VIEW_ID
                ? currentFloorViewId
                : floorId,
            )
            clearThreeDSelection()
          }}
          onSelectModel={selectModelFromThreeD}
          onOpenProperties={openProperties}
          onSelectRoof={selectRoofFromThreeD}
          onSelectSurface={selectSurfaceFromThreeD}
          onLightDirectionChange={setSunPosition}
          onCancelModelPlacement={() => setPendingModelId(null)}
          onPlaceModel={(placement) => {
            if (pendingModelId) addModel(pendingModelId, placement)
          }}
          onUpdateModel={updateModel}
          selectedModelIds={selectedModelIds}
          selectedModelId={selectedModelId}
          selectedRoofId={selectedRoofId}
          selectedSurface={selectedSurface}
          selectedWallId={selectedWallId}
          sceneRevision={sceneRevision}
          showAllFloors={selectedFloorViewId === ALL_FLOORS_VIEW_ID}
          showImages={showImages}
          surfaceAssignments={surfaceAssignments}
        />
      </section>
      {objectBrowserVisible ? (
        <ModelSelector
          inert={objectBuilderOpen}
          initialRoot={modelSelectorLocation.root}
          initialFolder={modelSelectorLocation.folder}
          adminToken={portalAdminToken ?? undefined}
          modelAssetVersion={modelAssetVersion}
          models={browsableModels}
          recentObjectIds={recentObjectIds}
          publicCatalogue={publicCatalogue}
          publicObjectFolders={publicObjectFolders}
          personalCatalogue={personalCatalogue}
          onClose={() => setIsModelSelectorOpen(false)}
          onRefreshModels={refreshModelAssets}
          onSelectModel={chooseModel}
          onBuild={(type, folder, root) => openModelBuilder(type, null, folder, root)}
          onEdit={model => editModelVariety(model, getModelLibraryRoot(model))}
          onUploadPublicModel={uploadPublicModel}
          onImportPersonalModel={saveImportedPersonalModel}
          onSignIn={reopenPortalSignIn}
          onUpdatePublic={updatePublicCatalogue}
          onCreatePublicFolder={createPublicObjectFolder}
          onUpdatePersonal={updatePersonalCatalogue}
        />
      ) : null}
      {!objectBuilderOpen && selectedModelId && (() => {
        const instance = floors.flatMap(floor => floor.models ?? []).find(model => model.id === selectedModelId)
        const definition = instance && modelsById.get(instance.modelId)
        const type = getModelBuilderType(definition)
        if (!type) return null
        const labels = { stairs: 'Edit stair variety', windows: definition?.windowDesign?.bifold ? 'Edit bifold door' : 'Edit window variety',
          doors: 'Edit door', 'garage-door': 'Edit garage door', 'picture-frame': 'Edit picture frame', 'kitchen-unit': 'Edit kitchen unit' }
        return <button type="button" className="window-variety-edit" onClick={() => editPlacedModelVariety(selectedModelId)}>{instance?.bayWindow ? 'Edit bay variety' : labels[type]}</button>
      })()}
      <CatalogueBuilderContext.Provider value={catalogueBuilder}>
      {kitchenDesignerOpen && <KitchenDesigner
        drawingZones={!!activeKitchenZoneDraft}
        zoneCount={activeFloor.kitchenZones?.length ?? 0}
        canDrawZones={activeFloor.walls.length > 0}
        onDrawZones={() => startKitchenZones()}
        materials={stillMaterials}
        projectStyles={kitchenStylesFromUnits(getProjectKitchenUnits())}
        sourceUnits={availableModels.filter(model => model.kitchenUnitDesign && !model.kitchenUnitDesign.styleId)}
        onClose={() => setKitchenDesignerOpen(false)}
        onSaveStyle={saveDesignerStyle}
        onAddUnit={definition => {
          registerKitchenUnitModels([definition])
          setAvailableModels([...modelLibrary])
          setKitchenDesignerOpen(false)
          chooseModel(definition.id)
        }}
      />}
      {pictureFrameBuilder && <PictureFrameBuilder definition={pictureFrameBuilder.definition}
        onClose={() => setPictureFrameBuilder(null)} onSave={async (definition, place) => {
          for (const floor of floors) for (const model of floor.models) {
            if (model.modelId !== definition.id || !model.wallAttachment) continue
            const wall = floor.walls.find(wall => wall.id === model.wallAttachment?.wallId)
            if (wall && !fitWallMountedObject(definition, wall, model.wallAttachment, model)) {
              throw new Error(`The frame is too large for its wall on ${floor.name}.`)
            }
          }
          definition = await saveBuilderDefinition(definition, pictureFrameBuilder, savePictureFrameToLibrary)
          recordHistory()
          registerPictureFrameModels([definition])
          setAvailableModels([...modelLibrary])
          setFloors(current => current.map(floor => floor.models.some(model => model.modelId === definition.id)
            ? { ...floor, models: floor.models.map(model => {
              if (model.modelId !== definition.id || !model.wallAttachment) return model
              const wall = floor.walls.find(wall => wall.id === model.wallAttachment?.wallId)
              const mount = wall && fitWallMountedObject(definition, wall, model.wallAttachment, model)
              return mount ? { ...model, ...mount } : model
            }) } : floor))
          setSceneRevision(revision => revision + 1)
          setPictureFrameBuilder(null)
          finishObjectSave(definition, place, pictureFrameBuilder.folder)
        }} />}
      {kitchenUnitBuilder && <KitchenUnitBuilder definition={kitchenUnitBuilder.definition} materials={builderMaterials}
        models={catalogueBuilder ? browsableModels.filter(model => getModelLibraryRoot(model) === 'public') : availableModels}
        onClose={() => setKitchenUnitBuilder(null)} onSave={async (definition, place) => {
          const refitUnit = (floor: FloorLevel, model: PlacedModel) => {
            if (model.modelId !== definition.id || !model.wallAttachment) return undefined
            const wall = floor.walls.find(wall => wall.id === model.wallAttachment?.wallId)
            return wall ? fitWallMountedObject(definition, wall, model.wallAttachment, model, floor.walls) : undefined
          }
          if (definition.placement === 'wall-mounted') {
            for (const floor of floors) {
              if (floor.models.some(model => refitUnit(floor, model) === null)) {
                throw new Error(`The cabinet is too large for its wall on ${floor.name}.`)
              }
            }
          }
          definition = await saveBuilderDefinition(definition, kitchenUnitBuilder, saveKitchenUnitToLibrary)
          recordHistory()
          registerKitchenUnitModels([definition])
          setAvailableModels([...modelLibrary])
          if (kitchenUnitBuilder.definition?.id === definition.id) {
            setFloors(current => current.map(floor => floor.models.some(model => model.modelId === definition.id)
              ? { ...floor, models: floor.models.map(model => {
                const mount = definition.placement === 'wall-mounted' && refitUnit(floor, model)
                return mount ? { ...model, ...mount } : model
              }) } : floor))
            setSceneRevision(revision => revision + 1)
          }
          setKitchenUnitBuilder(null)
          finishObjectSave(definition, place, kitchenUnitBuilder.folder)
        }} />}
      {stairBuilder ? <StairBuilder definition={stairBuilder.definition} placement={stairBuilder.placement?.model}
        instanceCount={floors.flatMap(floor => floor.models ?? []).filter(model => model.modelId === stairBuilder.definition?.id).length}
        floorRise={(() => {
          const floor = floors.find(floor => floor.id === (stairBuilder.placement?.floorId ?? activeFloorId)) ?? floors[0]
          const above = floors.filter(candidate => candidate.elevation > floor.elevation).sort((a, b) => a.elevation - b.elevation)[0]
          return above ? above.elevation - floor.elevation : floor.roomHeight + floor.slabThickness
        })()}
        materials={builderMaterials} onClose={() => setStairBuilder(null)}
        onSave={async (definition, place) => {
          definition = await saveBuilderDefinition(definition, stairBuilder, saveStairToLibrary)
          recordHistory()
          const previous = modelsById.get(definition.id)?.stairDesign
          const geometryChanged = previous && stairGeometryKey(previous) !== stairGeometryKey(definition.stairDesign!)
          registerStairModels([definition])
          setAvailableModels([...modelLibrary])
          setFloors(current => current.map(floor => floor.models.some(model => model.modelId === definition.id)
            ? { ...floor, models: [...floor.models] } : floor))
          if (geometryChanged) setSceneRevision(revision => revision + 1)
          setStairBuilder(null)
          if (!stairBuilder.placement || place || definition.id !== stairBuilder.definition?.id) {
            finishObjectSave(definition, place, stairBuilder.folder)
          }
        }} /> : null}
      {doorBuilder && <ActiveDoorBuilder definition={doorBuilder.definition} materials={doorMaterials}
        onClose={() => setDoorBuilder(null)} onSave={async (definition, place) => {
          for (const floor of floors) for (const model of floor.models) {
            if (model.modelId === definition.id && !doorPlacementFits(definition, floor.walls, model.wallAttachment, model)) {
              throw new Error(`The resized door would not fit its existing position on ${floor.name}.`)
            }
          }
          definition = await saveBuilderDefinition(definition, doorBuilder, saveDoorToLibrary)
          recordHistory()
          registerDoorModels([definition])
          setAvailableModels([...modelLibrary])
          if (doorBuilder.definition) {
            setFloors(current => current.map(floor => syncWallOpenings(floor, modelsById)))
            setSceneRevision(revision => revision + 1)
          }
          setDoorBuilder(null)
          finishObjectSave(definition, place, doorBuilder.folder)
        }} />}
      {windowBuilder ? <WindowBuilder definition={windowBuilder.definition} materials={builderMaterials}
        instanceCount={floors.flatMap(floor => floor.models ?? []).filter(model => model.modelId === windowBuilder.definition?.id ||
          (model.bayWindow?.face === 'centre' && model.bayWindow.varietyId === windowBuilder.definition?.id)).length}
        onClose={() => setWindowBuilder(null)}
        onSave={async (definition, place) => {
          // Persist successfully before changing the house, so a storage failure leaves the editor open.
          for (const floor of floors) for (const instance of floor.models ?? []) {
            if (instance.modelId !== definition.id || !definition.windowDesign) continue
            const design = definition.windowDesign
            if (isFittedBayWindow(design)) throw new Error('Save as a new variety to fit this bay into three walls.')
            const scale = instance.scale ?? 1
            const error = validateWindowDesign(scaleWindowDesign(design,
              scale * (instance.widthScale ?? 1), scale, scale * (instance.depthScale ?? 1)))
            if (error) throw new Error(`A resized instance on ${floor.name} would be too small for this layout. ${error}`)
          }
          const bays = floors.flatMap(floor => refitBayVariety(floor, definition, createId))
          const replacements = new Map(bays.map(({ instance }) => [instance.id, instance]))
          definition = await saveBuilderDefinition(definition, windowBuilder, saveWindowToLibrary)
          recordHistory()
          registerWindowModels([definition, ...bays.map(part => part.definition)])
          setAvailableModels([...modelLibrary])
          setFloors(current => current.map(floor => {
            const movedIds = new Set(floor.models.filter(model => replacements.has(model.id)).map(model => model.id))
            return syncWallOpenings(movedIds.size ? { ...floor, walls: clearFittedBayOpenings(floor.walls, movedIds),
              models: floor.models.map(model => replacements.get(model.id) ?? model) } : floor, modelsById)
          }))
          setSceneRevision(revision => revision + 1)
          setWindowBuilder(null)
          if (!windowBuilder.fromPlacement || place || definition.id !== windowBuilder.definition?.id) {
            finishObjectSave(definition, place, windowBuilder.folder)
          }
        }} /> : null}
      </CatalogueBuilderContext.Provider>
    </main></MaterialCatalogueContext.Provider></EditorSettingsContext.Provider>
  )
}

export default function AppBootstrap() {
  return <App initialProjectSource={undefined} />
}
