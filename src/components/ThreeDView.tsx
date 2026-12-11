import { useEditorSettings, type EditorSettings } from '../editorSettings'
import { carveRoofInfillByRooms, createRoofInfillGeometry, getRoofInfillWallRole } from '../roofInfillGeometry'
import { roofSurfaceHighlightMaterialParameters } from '../roofSelection'
import { wallSelectionMaterialParameters } from '../viewportSelection'
import { basicSceneDiagnostic, opaqueMaterialDiagnostic, pbrMaterialDiagnostic } from '../basicSceneDiagnostic'
import { BasicSceneRenderer } from './BasicSceneRenderer'
import { BricklayingProgress } from './BricklayingProgress'
import { ToolbarIcon } from './ToolbarIcon'
import { useToolbarMenu } from './useToolbarMenu'
import { normalizeExposureStops } from '../projectViewState'
import { ViewerCameraControls } from '../viewer/ViewerCameraControls'
import { ViewerTouchControls } from '../viewer/ViewerTouchControls'
import { createViewerTouchInput } from '../viewer/viewerTouchInput'
import { useViewerTouchDevice } from '../viewer/useViewerTouchDevice'
import { ViewerAdaptiveResolution } from '../viewer/ViewerAdaptiveResolution'
import { GamepadCameraControls } from './GamepadCameraControls'
import { framePerspectiveCamera, limitCameraPosition, modelCameraBounds } from '../editorCameraBounds'
import { ViewerStairs } from '../viewer/ViewerStairs'
import { createStairOcclusionQuery } from '../viewer/viewerStairOcclusion'
import { VIEWER_HEAD_HEIGHT, type ViewerNavigationMode } from '../viewer/viewerNavigation'
import { resolveBuildingRoofs, resolveLinkedRoofFloors, serializeRoofGeometryInput, getRoofRidgeHeight, getRoofWorldPointFromLocal, getRoofRenderPosition, getRoofSupportBoundsInRoofSpace, getRoofWithExternalWallSupportExtents, getWallSideAwayFromRoof, type BuildingRoof as WallClippingRoof } from '../roofBuildingGeometry'
/* eslint-disable react-hooks/immutability */
import {
  Edges,
  Html,
  TransformControls,
  useGLTF,
  useProgress,
} from '@react-three/drei'
import { Canvas, invalidate as invalidateThree, useFrame, useThree } from '@react-three/fiber'
import { createPortal } from 'react-dom'
import { ViewportContextMenu } from './ViewportContextMenu'
import { TransformControls as TransformControlsImpl } from 'three-stdlib'
import { ModelSelectionHighlight } from './ModelSelectionHighlight'
import { WindowClearanceRulers } from './WindowClearanceRulers'
import { ExteriorSkyOcclusion } from './ExteriorSkyOcclusion'
import { applyCameraLook } from '../cameraLook'
import { createSelectionHighlightMaterial, updateSelectionHighlightMaterial } from '../modelSelectionHighlight'
import { isSelectionOnlyPublication } from '../selectionPublication'
import { GroundImage3D } from './GroundImage3D'
import { WindowMesh } from './WindowMesh'
import { CatalogueWindowSills } from './CatalogueWindowSills'
import { CatalogueWindowGlazing } from './CatalogueWindowGlazing'
import { doubleGlazingGeometry } from '../windowGlazing'
import { getWindowMaterialAssignments, stoneLedgeFootprint, stoneLedgeRegion, type StoneLedge } from '../windowDesign'
import { stoneLedgeGeometry } from '../windowSillGeometry'
import { PictureFrameMesh } from './PictureFrameMesh'
import { KitchenUnitMesh } from './KitchenUnitMesh'
import { DoorMesh } from './DoorMesh'
import { doorControls, doorRenderMaterialRegions, getDoorHandleHeight, getDoorMaterialIds, getFittedPatioDoorFrameDepth, normalizeDoorAngles, type DoorDesign } from '../doorDesign'
import { getKitchenUnitMaterialIds, getKitchenUnitSize } from '../kitchenUnitDesign'
import { StairMesh } from './StairMesh'
import { VideoObjectMaterial } from './VideoObjectMaterial'
import { parametricStairMaterialRegions } from '../stairLibrary'
import { getStairFinish, type StairDesign, type StairRailPoint } from '../stairDesign'
import { getOpenStairwellGuardrails, usesAutomaticStairwellGuardrails } from '../stairwellGuardrails'
import { getSpatialDragDelta, getTransformRotation } from '../transformModifiers'
import { constrainModelDrag, MODEL_CONTACT_EPSILON, planAabbsOverlap, translatePlanBounds, type PlanAabb } from '../modelDragCollision'
import { EffectComposer, N8AO, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { RoomExposure } from './RoomExposure'
import { DESIGN_CONTACT_AO_RADIUS, DESIGN_CONTACT_AO_STRENGTH, ROOM_SURFACE_SHADE_STRENGTH, withRoomWallShading, type RoomWallShading } from '../materials/roomWallShading'
import { createCeilingShadeMap, withCeilingShading } from '../materials/ceilingShading'
import { ROOM_EXPOSURE_STORAGE } from '../roomExposure'
import {EDITOR_LIGHTING_VIEWS,editorLightingDisplay,editorLightingOverrides,type EditorLightingView} from '../editorViewLighting'
import { initialViewportLightingModel, normalizeViewportLightingModel, type ViewportLightingModel } from '../viewportLightingModel'
import { publishViewportLightingMode, recordViewportLightingWork } from '../viewportLightingWork'
import { DesignLighting, designSunLight } from './DesignLighting'
import { SkyboxBackground } from './SkyboxBackground'
import { openHouseLightingLab } from '../lightingLab/houseBridge'
import type { EffectComposer as EffectComposerImpl } from 'postprocessing'
import { SceneRenderer, type ViewportFrameCapture } from './SceneRenderer'
import { getFloorSurfaceBatchKey } from '../floorDisplayBatching'
import { AmbientOcclusionToggle } from './AmbientOcclusionToggle'
import { WallOpeningPreview } from './WallOpeningPreview'
import { applyWallOpeningPreviewShader } from '../wallOpeningPreview'
import { registerViewportSurfaceVisibility } from '../viewportSurfaceVisibility'
import { useBuildingRooms, useBuildingGables, useBuildingStoreys, useLightingCacheKeys } from './useBuildingPreparation'
import { CameraInputTiming, markViewportNavigation, isViewportNavigating, yieldToViewport, runViewportPreparation, publishViewportUpdate, isViewportPreparationPending, subscribeViewportPreparation } from '../viewportScheduling'
import { getImportedModelTransform } from '../importedModelTransform'
import { rememberModelAssetBounds } from '../modelAssetBounds'
import { attachWallMountedLighting } from '../wallMountedLighting'
import {attachIndirectReceiverSafety} from '../indirectReceiverSafety'
import {requestedIndirectContacts} from '../indirectContactProbes'
import { getLocalLightLimits, localLightPoolCapacities, prioritizeEmittingLights, selectLocalLightIds } from '../localLightBudget'
import { useLocalShadowAtlas } from './useLocalShadowAtlas'
import { INDIRECT_MAX_LOCAL_LIGHTS } from '../indirectLighting'
import { createIndirectLiveInput, type IndirectLiveInput } from '../indirectLiveInput'
import { createLocalLightControl, type LocalLightControl } from '../localLightControl'
import { getSharedSurfaceKtx2Loader as getSharedKtx2Loader } from '../materials/surfaceKtx2Loader'
import { getCanonicalWallUvDistance, getWallGridOriginU } from '../wallEngine/wallUv'
import { defaultFloorFinishId } from '../materials/defaultFloorFinishes'
import { getTextureTileRepeat } from '../materials/textureTileSize'
import { getDefaultWallGridTexture } from '../materials/defaultWallGrid'
import { invertRoughnessTexture } from '../materials/invertRoughnessTexture'
import { PbrEnvironmentProvider } from './PbrEnvironment'
import { IndirectLighting } from './IndirectLighting'
import { ExperimentalHybridControls, type EditorGIBackend } from './ExperimentalHybridControls'
import { LumenOptions, LumenViewport, type LumenTraceMethod } from './LumenGI'
import { VxgiViewport } from './VxgiViewport'
import { NearbyLightSwitches } from './NearbyLightSwitches'
import { PathTracedViewport } from './PathTracedViewport'
import { classifyVoxelFloorChange, canRelightModelPlacement } from '../liveLightingEdits'
import { fitLumenRegion } from '../lumenRegion'
import { isSixRayMode } from '../sixRaySampling'
import type { SixRayOptions } from '../sixRayLighting'
import { FurnitureLightingExperiment } from './FurnitureLightingExperiment'
import { formatIndirectLightingEngineStatus, formatIndirectLightingProgress, formatViewportPreparationStatus } from '../indirectLightingProgress'
import { formatFastGIProgress } from '../fastGIProgress'
import { formatViewerStatus } from '../viewer/viewerStatus'
import { DIFFUSE_PROBE_RESOLUTIONS, normalizeDiffuseProbeResolution, type DiffuseProbeResolution } from '../indirectProbeResolution'
import { indirectProjectAssets, validIndirectLightingSettings, type IndirectLightingSettings, type SavedIndirectLighting } from '../indirectLightingPersistence'
import { PbrEnvironmentContext } from '../pbrEnvironmentContext'
import { applyWindowFrameFinish } from '../windowFrameMaterial'
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js'
import { XRHandModelFactory } from 'three/examples/jsm/webxr/XRHandModelFactory.js'
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js'
import {
  BackSide,
  ACESFilmicToneMapping,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  FrontSide,
  AdditiveBlending,
  Material,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  NearestFilter,
  NoColorSpace,
  Object3D,
  Plane,
  Path,
  PointLight,
  PropertyBinding,
  Raycaster,
  RawShaderMaterial,
  RepeatWrapping,
  Shape,
  ShapeUtils,
  Box3,
  PerspectiveCamera,
  SRGBColorSpace,
  Spherical,
  SpotLight,
  FileLoader,
  LoadingManager,
  TextureLoader,
  RGBAFormat,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type Camera,
  Light,
  type Scene,
  MeshStandardMaterial,
  type Side,
  type Texture,
  type WebGLRenderer,
  type AmbientLight,
  type HemisphereLight,
} from 'three'
import {
  Component,
  Suspense,
  createContext,
  useContext,
  useDeferredValue,
  useCallback,
  startTransition,
  useEffect,
  useLayoutEffect,
  memo,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ErrorInfo,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import type {
  FloorLevel,
  PlacedModel,
  MaterialTextureTransform,
  Point,
  RoofStructure,
  SelectableSurface,
  SunPosition,
  SurfaceMaterialAssignment,
  SurfaceMaterialProduct,
  SurfaceWallSide,
  ThreeDViewCameraState,
  Wall,
  WallKind,
} from '../types'
import { surfaceMaterialsById } from '../materials/materialCatalog'
import { ImportedModelBatching, isBatchedModelSource } from '../importedModelBatching'
import type { ModelTransformPreview, ModelTransformPreviewRef } from '../modelTransformPreview'
import { getBaySillRange } from '../bayWindowPlacement'
import { pickTargetFromColorBuffer } from '../pickNeighborhood'
import { participatesInColorPick } from '../colorPickPolicy'
import { colorPickSampleFrustum } from '../colorPickFrustum'
import { createRoomLightMask } from '../roomLightMask'
import { createLightPortalTexture, type LightPortalPlane } from '../roomLightPortals'
import { useRoomLightOcclusion } from './useRoomLightOcclusion'
import { indirectLightingStructureKey, sameIndirectFloorStructure } from '../indirectContinuousLighting'
import {
  applyRoomLightShader,
  createRoomLightMaskTexture,
  createRoomLightShaderUniforms,
  resizeRoomLightShaderUniforms,
} from '../roomLightShader'
import { findClosestWallFace } from '../wallPickFallback'
import { WallViewFadeContext, isFadedWallSurface, useWallViewFade } from './WallViewFade'
import { isProximityFadedObject, RoofViewFadeContext, RoofVisibilityContext, useProximityViewFade } from './ProximityViewFade'
import { LOCAL_LIGHT_SHADOW_BIAS, LOCAL_LIGHT_SHADOW_NORMAL_BIAS, LOCAL_LIGHT_SHADOW_RADIUS,
  releaseLightShadowResources, setLightShadowEnabled, createLightShadowControl, combineLightShadowControls, type LightShadowControl, type LightShadowState } from '../lightShadowResources'
import { SUN_SHADOW_NORMAL_BIAS_METERS, SunShadowCache } from '../sunShadowCache'
import { SunCascades } from '../sunCascades'
import { rendererShadowMode, rendererShadowSize, rendererContextRecoveryEnabled } from '../rendererRecovery'
import { normalizeSunStrength } from '../sunStrength'
import { withWallShadowReceiver } from '../materials/wallShadowReceiver'
import { withGroundShadowContrast } from '../materials/groundShadowContrast'
import { daylightSkyBase, daylightSunAppearance, type DaylightSkyMode } from '../daylightSky'
import { buildDoorwayFloorPatches, doorwayFloorKey } from '../doorwayFloors'
import { configureAmbientOcclusionPass, preparePostprocessingShaders } from '../ambientOcclusionResources'
import { completeShaderWarmup, failShaderWarmup, finishShaderWarmup, requestShaderWarmup, shaderWarmupGeneration, subscribeShaderWarmup } from '../shaderWarmupState'
import { installRendererHealth } from '../rendererHealth'
import { installViewportShaderAudit } from '../viewportShaderAudit'
import { createViewportScanScheduler } from '../viewportScan'
import { activeAmbientTerm, ambientLightingPreferences, normalizeAmbientLightingPreferences, normalizeSkyStrength, restoreAmbientSettings, viewportAmbientFillIntensity, type AmbientLightingPreferences } from '../ambientLighting'
import {LocalSunPreview} from './LocalSunPreview'
import {LIGHTING_REFINEMENT,LIGHTING_REFINEMENT_LEVELS,LIGHTING_REFINEMENT_STORAGE,normalizeLightingRefinement,createLightingRefinementStatus,type LightingRefinementQuality} from '../lightingRefinement'
import {LightingRefinementStatus} from './LightingRefinementStatus'
import { installNonBlockingShaderDiagnostics } from '../shaderDiagnostics'
import { installNonBlockingReadbackChecks } from '../readbackCapabilities'
import { prepareShaderWarmupResourceRevision, compileShaderWarmup, createShaderWarmupSnapshot, prepareShaderWarmupSnapshot, prepareShaderWarmupResources, prepareShaderWarmupSceneRevision, isSelectionDecoration, shaderWarmupRevisionIsCovered } from '../shaderWarmup'
import {
  applyImportedPbrEnvironment,
  normalizeImportedPbrMaterial,
} from '../importedPbrMaterials'
import {
  getModelAssetUrl,
  isBundledWindow,
  modelsById,
  type ModelDefinition,
  type ModelMaterialRegion,
} from '../models/modelLibrary'
import { getModelBuilderType } from '../models/objectCatalogue'
import { canMountObjectOnWall, ceilingMountFits, doorPlacementFits, fitWallMountedObject, getCeilingMountArea, getDoorWallOffset,
  getSurfacePlacementFootprint, getWallFaceHit, getWallMountedObjectDisplayPoint, getWallMountedObjectPlacement, getWallMountedObjectPlacementAlongRay, isWallMountedDecoration,
  resolveWallCabinetPlacement,
  type CeilingMountArea, type ModelPlacement } from '../modelPlacement'
import { isPlanDoor } from '../doorPlan'
import {
  createDormerStructuralAssembly,
  getAttachedDormerPlacement,
  getDormerOpeningPolygon,
  getDormerPlacementOnRoof,
  getMovedDormerPlacement,
  roofSupportsDormers,
} from '../dormerPlacement'
import type { SolidPlane } from '../convexSolid'
import { createDormerGeometries } from '../dormerGeometry'
import { prepareDormerInteriors, type DormerWallContact, type DormerFloorRecess } from '../dormerInterior'
import { getDormerCeilingAssignment, getDormerWallAssignment } from '../dormerMaterials'
import { getModelMaterialOverrideId, getModelMaterialTextureTransform } from '../modelMaterialOverrides'
import {
  createBoxProjectedUvGeometry,
  hasUsableTextureUvs,
} from '../modelMaterialUvs'
import {
  getWallMountedRevealDepth,
  WALL_MOUNT_FRAME_DEPTH_METERS,
  WINDOW_WALL_FACE_INSET_METERS,
} from '../wallMountedReveal'
import { subtractPlanCutouts, type PlanCutout, type PlanFootprint } from '../planarCutouts'
import { getSlabOpeningRevealEdges, getSlabOpeningRevealHeights, splitSlabOpeningRevealsAtWalls, trimSlabRevealsAtStairs } from '../slabOpeningReveals'
import { STAIR_OPENING_WALL_FIT_DISTANCE } from '../stairOpeningFit'
import { clipSkirtingAtOpenings } from '../skirtingOpenings'
import { skirtingProfiles, type SkirtingProfile, type SkirtingProfileId } from '../modelPreferences'
import { createSkirtingGeometry } from '../skirtingGeometry'
import { batchSkirtingByMaterial, DEFAULT_SKIRTING_MATERIAL, type SkirtingGeometryPart } from '../skirtingBatching'
import { snapStairApertureToWalls } from '../stairPlacement'
import { getStairLandingPosition } from '../stairLandings'
import { getStairWallCutFaces, type StairWallCutFace } from '../stairWallCut'
import {
  CEILING_VERTICAL_OVERLAP_METERS,
  getStairCeilingProfile,
  getStairSlabOpenings,
} from '../stairSlabOpenings'
import type { StairCoverBevel } from '../stairFloorCoverage'
import { getStairCoverLining } from '../stairCoverChamfer'
import {
  createCeilingSlabGeometry,
} from '../ceilingSlabGeometry'
import {
  type WallFootprintRenderGroup,
  type WallUnionFootprint,
} from '../wallBooleanGeometry'
import {
  getWallPolygon,
  type RenderedWall,
} from '../wallGeometry'
import { buildWallTopology, type DetectedRoom } from '../wallTopology'
import {
  createMaterialVariationShader,
  isMaterialVariationActive,
  normalizeMaterialVariation,
} from '../materials/proceduralVariation'
import { withSpecularOnlyImageBasedLighting } from '../materials/imageBasedLighting'
import { createSurfaceFinishShader, updateSurfaceMaterialShader } from '../materials/surfaceMaterialShader'
import { createDesignSurfaceWarmup } from '../materials/designSurfaceWarmup'
import { buildWallBufferGeometryPayload } from '../wallEngine/wallBuffer'
import { hasWallMaterialTextures, resolvedWallMaterialBatchKey } from '../wallEngine/wallMaterialBatchKey'
import { batchWallSurfaces, type WallSurfaceBatchPart } from '../wallSurfaceBatching'
import { prepareWallRenderingInWorker, prepareWallFacesForRoofsInWorker, isWallClippingPending, subscribeWallClipping } from '../wallEngine/wallRoofClipClient'
import { createWallRoofClipInputJob } from '../wallEngine/wallRoofClipJob'
import { getExposedAssemblyEdges, type StoreyGeometry } from '../storeyGeometry'
import { getFloorSlabFootprints } from '../ceilingSlabFootprint'
import { getRoofCeilingCutouts, getRoomCeilingCutouts } from '../roofCeilingClipping'
import { getBaySupportPolygon } from '../bayRoof'
import {
} from '../roofProfile'
import { prepareRoofAssembly, isRoofAssemblyPending, subscribeRoofAssembly } from '../roofAssemblyClient'
import { clipRoofGeometryByVolumes, getRoofAbutmentPlanes, type RoofAbuttingWall } from '../roofAbutmentGeometry'
import { roofFacePlanes, type ClipPlane } from '../wallEngine/wallRoofClip'
import { getWallSurfaceMaterialAssignments, getWallFaceMaterialAssignmentForSide, getWallMaterialAssignmentForSide, getExternalWallSlabEdgeMaterialAssignment, wallMaterialAssignmentsMatch, resolveWallEngineFinish } from '../wallEngine/wallRenderPreparation'
import { roofToLocal, roofBoundsPolygon, getRoofCoverageUndersideFaces, getRoofRenderableOuterFaces, type ResolvedRoof } from '../roofJunctions'
import { createSolidRoofGeometryFromFaces, type RoofGeometries, type RoofVertex } from '../roofSolidGeometry'
import type { RoomRoofCut } from '../roofRoomCsg'
import { getRoomRoofCeilingFaces } from '../roomRoofCeiling'
import type { BuildingRoomVolumes } from '../buildingRoomVolumes'
import { getRoofThickness } from '../roofThickness'
import type { RoofGable, RoofGableFace } from '../roofGableGeometry'
import { getGableSurface } from '../gableSurfaces'
import { getDormerWindowHost, updateDormerWindow } from '../dormerWindows'
import { roofSurfaceTargetsMatch } from '../roofMaterialAssignments'
import { buildWallGeometryPlans } from '../wallEngine/wallPlan'
import {
  buildRoomWallSurfacePlans,
  buildRoomSurfaceWallFaces,
  type RoomWallSurfacePlan,
} from '../wallEngine/roomSurfaceMesh'
import type { FloorWallSurfaceFace } from '../wallEngine/floorWallSurfaceMesh'
import { createWallBufferGeometry } from '../wallEngine/wallThreeGeometry'
import { buildWallGraph, type WallSide } from '../wallEngine/wallGraph'
import {
  buildRoomWallFaceGroups,
  getAdjoiningWallSurfaceSelection,
} from '../wallAdjoiningSurfaces'
import {
  buildWallBodyPerimeters,
  type WallBodyPerimeter,
} from '../wallEngine/wallBodyPerimeter'
import type {
  RenderedFloorData,
  RoomPortal,
  WallBodyOccluder,
} from '../threeDLevelPreparation'
import { refreshRenderedFloorOpenings, serializeWallGeometryInput } from '../threeDLevelPreparation'
import { traceEditorPreparation } from '../editorPreparationTrace'
import type { RoofPlacementPreview } from './FloorplanCanvas'
import {
  prepareRenderedFloorsInWorkers,
  prepareRenderedFloorsSync,
} from '../threeDLevelPreparationClient'

export function clearThreeDModelAssetCaches() {
  ;(useGLTF as unknown as { clear?: () => void }).clear?.()
}

const WALL_ENGINE_RENDERER_ENABLED = true
const WALL_BODY_PERIMETER_MESH_ENABLED = true
const ROOM_SURFACE_WALL_RENDERER_ENABLED = true
const ROOM_SURFACE_DEBUG_OVERLAY_ENABLED = false
const ROOM_BOUNDARY_DEBUG_OVERLAY_ENABLED = false
const SHADER_WARMUP_ENABLED = true
const CEILING_SLAB_CAP_INSET_METERS = 0.001
const CEILING_VISUAL_OVERLAP_METERS = 0.035

type WallEngineFace = FloorWallSurfaceFace

type ThreeDViewProps = {
  lightingUpdateMode?: 'preview' | 'automatic'
  suspended?: boolean
  lightControl?: LocalLightControl
  diffuseProbeResolution?: DiffuseProbeResolution
  onDiffuseProbeResolutionChange?: (resolution: DiffuseProbeResolution) => void
  exposureStops?: number
  onExposureStopsChange?: (stops: number) => void
  savedIndirectLighting?: SavedIndirectLighting
  lightingResetRevision?: number
  ambientLighting?: AmbientLightingPreferences
  onAmbientLightingChange?: (preferences: AmbientLightingPreferences) => void
  onIndirectLightingReady?: (cache: SavedIndirectLighting | undefined) => void
  readOnly?: boolean
  viewerTouchDevice?: boolean
  viewerRenderQuality?: 'auto' | 'full'
  viewerMode?: ViewerNavigationMode
  viewerToolbar?: (aspectControls: ReactNode) => ReactNode
  onViewerStairs?: (floorId: string, position: Point) => void
  modelTransformPreviewRef?: ModelTransformPreviewRef
  activeFloorId: string
  cameraRestoreRevision: number
  cameraViewState: ThreeDViewCameraState
  floors: FloorLevel[]
  kitchenLayoutPreview?: { floorId: string; units: Array<{ model: PlacedModel; definition: ModelDefinition }> }
  kitchenFrameCapture?: { current: ViewportFrameCapture | null }
  isEngineConsoleOpen: boolean
  lightDirection: SunPosition
  modelAssetVersion: number
  placementModel: ModelDefinition | null
  roofPlacementPreview: RoofPlacementPreview | null
  onCancelModelPlacement: () => void
  onClearSelection: () => void
  onDeleteModel?: (modelId: string) => void
  onEditModelVariety?: (modelId: string) => void
  onCameraViewStateChange: (cameraState: ThreeDViewCameraState) => void
  onEngineConsoleOpenChange: (isOpen: boolean) => void
  onLightDirectionChange: (lightDirection: SunPosition) => void
  onPlaceModel: (placement: ModelPlacement) => void
  onSelectFloor: (floorId: string) => void
  onFloorViewChange?: (floorId: string) => void
  onOpenProperties?: () => void
  onSelectModel: (modelId: string, floorId: string, keepSelected?: boolean, additive?: boolean) => void
  onSelectRoof: (roofId: string, floorId: string, keepSelected?: boolean) => void
  onSelectSurface: (surface: SelectableSurface, keepSelected?: boolean) => void
  onUpdateModel: (modelId: string, updates: Partial<PlacedModel>) => void
  selectedModelId: string | null
  selectedModelIds?: string[]
  selectedRoofId: string | null
  selectedSurface: SelectableSurface | null
  selectedWallId: string | null
  sceneRevision: number
  skirtingProfile?: SkirtingProfileId
  showAllFloors: boolean
  showImages?: boolean
  surfaceAssignments: SurfaceMaterialAssignment[]
}

type RenderOptions = {
  fadeObstructingRoofs: boolean
  fadeObstructingWalls: boolean
  ambientOcclusion: boolean
  ambientOcclusionIntensity: number
  exteriorSkyOcclusion: boolean
  exteriorSkyOcclusionStrength: number
  exteriorSkyFill: number
  ambientTerm: number
  nightAmbientTerm: number
  daylightBounceStrength: number
  skyMode:'clear'|'overcast'
  skyStrength:number
  diffuseBounces:number
  softAmbientShading: boolean
  softAmbientStrength: number
  bakedLightmaps: boolean
  daylight: boolean
  floorSlabs: boolean
  frontFaceOnly: boolean
  groundPlane: boolean
  giProbes: boolean
  giInspector: boolean
  indirectLighting: boolean
  fastGI: boolean
  roomReflections: boolean
  lightMarkers: boolean
  lightShadows: boolean
  lights: boolean
  occlusionCulling: boolean
  referenceFloors: boolean
  rearFaceOnly: boolean
  roofsOnly: boolean
  hideRoofs: boolean
  shadows: boolean
  skybox: boolean
  wallPerimeter: boolean
  wireframe: boolean
  whiteModel: boolean
  wireframeHiddenSurfaces: boolean
}

type RenderToggleOption = Exclude<
  keyof RenderOptions,
  'ambientOcclusionIntensity' | 'exteriorSkyOcclusionStrength' | 'exteriorSkyFill' | 'ambientTerm' | 'nightAmbientTerm' | 'softAmbientStrength' | 'daylightBounceStrength' | 'skyMode' | 'skyStrength' | 'diffuseBounces'
>

type PortalFloorGeometry = {
  footprints: PlanFootprint[]
  openingId: string
  wall: Wall
  exteriorSide?: -1 | 1
}

type FloorVisibilityState = {
  currentRoomSignature: string | null
  floorId: string
  visibleRoomSignatures: string[]
}

type LocalLightSlot = {
  enabledPower?: number
  diameter?: number
  angle: number
  color: string
  distance: number
  falloff: number
  id: string
  kind: 'point' | 'spot'
  penumbra: number
  position: [number, number, number]
  power: number
  target: [number, number, number]
}

type RendererStats = {
  calls: number
  geometries: number
  programs: number
  textures: number
  triangles: number
}

type EngineActivityMessage = {
  message: string
  minimumVisibleMs?: number
}

type EngineLogEntry = {
  detail?: string
  index: number
  snapshot?: string
  timeMs: number
  type: string
}

type EngineConsoleLine = {
  entry: EngineLogEntry
  text: string
}

type SceneObjectDebugEntry = {
  geometryGroups?: number
  materialCount: number
  name: string
  positionCount?: number
  renderOrder: number
  role?: string
  type: string
  visible: boolean
}

type SceneObjectDebugSummary = {
  meshCount: number
  visibleMeshCount: number
  wallLikeMeshes: SceneObjectDebugEntry[]
}

type CeilingSlabDebugEntry = {
  floorId: string
  highestWallTop: number | null
  lowestWallTop: number | null
  slabBottom: number
  slabTop: number
  upperFloorElevation: number | null
  upperFloorId: string | null
  upperFloorGap: number | null
  wallGap: number | null
}

type CeilingSlabEdgeDebugEntry = {
  lowerFragmentId?: string
  upperFragmentId?: string
  edgeIndex: number
  floorId: string
  lowerPlaneError: number | null
  lowerWallId: string | null
  upperPlaneError: number | null
  upperWallId: string | null
  x1: number
  x2: number
  z1: number
  z2: number
}

type HouseDesignerEngineLogApi = {
  clear: () => void
  current?: () => EngineLogEntry[]
  entries: EngineLogEntry[]
  footprintFaces?: (floorId?: string) => FootprintFaceDebugEntry[]
  footprintEdges?: (floorId?: string) => FootprintEdgeDebugEntry[]
  geometryDump?: (floorId?: string) => WallGeometryDumpEntry[]
  recent: (count?: number) => EngineLogEntry[]
  roomPlans?: () => RoomWallSurfacePlanDebugEntry[]
  roomPlanProblemDetails?: () => RoomWallSurfacePlanProblemDetailEntry[]
  roomPlanProblems?: () => RoomWallSurfacePlanProblemEntry[]
  roomPlanSummary?: () => RoomWallSurfacePlanSummaryEntry[]
  roomSurfaceFaces?: () => RoomSurfaceFaceDebugEntry[]
  roomSurfaceFaceSummary?: () => RoomSurfaceFaceSummaryEntry[]
  wallFaces?: () => WallFaceDebugEntry[]
  routes?: () => WallRenderRouteDebugEntry[]
  sceneObjects?: () => SceneObjectDebugSummary | null
  ceilingSlabs?: () => CeilingSlabDebugEntry[]
  ceilingSlabEdges?: () => CeilingSlabEdgeDebugEntry[]
  summary?: () => Array<{ detail?: string; type: string }>
  tableCurrent?: () => void
  tableFootprintFaces?: (floorId?: string) => void
  tableFootprintEdges?: (floorId?: string) => void
  tableGeometryDump?: (floorId?: string) => void
  tableRoomSurfaceFaces?: () => void
  tableRoomSurfaceFaceSummary?: () => void
  tableWallFaces?: () => void
  tableRoomPlanProblemDetails?: () => void
  tableRoomPlans?: () => void
  tableRoomPlanProblems?: () => void
  tableRoomPlanSummary?: () => void
  tableRoutes?: () => void
  tableSceneObjects?: () => void
  tableCeilingSlabs?: () => void
  tableCeilingSlabEdges?: () => void
  setRoleVisible?: (role: string, visible: boolean) => number
  table: (count?: number) => void
}

type HouseDesignerWallRenderDebugApi = HouseDesignerEngineLogApi

type FootprintEdgeDebugEntry = {
  edgeIndex: number
  floorId: string
  isHole: boolean
  kind: WallKind
  length: number
  matchSide?: WallSide
  matchWallId?: string
  normalX: number
  normalY: number
  ringIndex: number
  sourceWalls: string
  startX: number
  startY: number
  endX: number
  endY: number
}

type FootprintFaceDebugEntry = {
  count: number
  floorId: string
  kind: WallKind
  materialIndex: number
  maxX: number
  maxY: number
  maxZ: number
  minX: number
  minY: number
  minZ: number
  source: string
  start: number
}

type WallRenderRouteDebugEntry = {
  engineExclusionReasons?: string[]
  floorId?: string
  kind?: WallKind
  route: string
  wallId: string
}

type WallGeometryDumpEntry = {
  faceCount: number
  faces: Array<{
    bounds: {
      max: [number, number, number]
      min: [number, number, number]
    }
    faceId: string
    kind: string
    materialSource: {
      fragmentId?: string
      role?: string
      side?: WallSide
      wallId: string
    }
    pickSource: {
      fragmentId?: string
      role?: string
      side?: WallSide
      wallId: string
    }
    wallId: string
  }>
  floorId: string
  graph: {
    crossings: Array<{
      id: string
      leaderWallId: string
      point: [number, number]
      wallIds: string[]
    }>
    endpointNodes: Array<{
      endpoints: Array<{ endpoint: string; wallId: string }>
      id: string
      point: [number, number]
    }>
    sideAttachments: Array<{
      attachedEndpoint: { endpoint: string; wallId: string }
      id: string
      point: [number, number]
      side: WallSide
      targetDistance: number
      targetWallId: string
    }>
  }
  plans: Array<{
    crossings: Array<{ distance: number; leaderWallId: string; role: string }>
    end: Record<string, unknown>
    faces: Array<{ intervals: Array<{ end: number; start: number }>; side: WallSide }>
    length: number
    start: Record<string, unknown>
    wallId: string
  }>
  rooms: Array<{
    area: number
    id: string
    polygon: Array<[number, number]>
    signature: string
    touchedWallIds: string[]
  }>
  walls: Array<{
    end: [number, number]
    endExtension: number
    height: number
    id: string
    kind: WallKind
    length: number
    start: [number, number]
    startExtension: number
    thickness: number
  }>
}

type RoomWallSurfacePlanDebugEntry = {
  floorId: string
  gapCount: number
  gaps: Array<{
    edgeIndex: number
    end: number
    endPoint: [number, number]
    reason: string
    start: number
    startPoint: [number, number]
  }>
  roomId: string
  roomSignature: string
  segmentCount: number
  segments: Array<{
    edgeIndex: number
    end: number
    endPoint: [number, number]
    side: WallSide
    start: number
    startPoint: [number, number]
    wallId: string
  }>
}

type RoomWallSurfacePlanSummaryEntry = {
  cornerGaps: number
  duplicateGaps: number
  floorId: string
  roomId: string
  segmentCount: number
  unmatchedGaps: number
}

type RoomWallSurfacePlanProblemEntry = {
  edgeIndex: number
  end: number
  floorId: string
  reason: string
  roomId: string
  start: number
}

type RoomWallSurfacePlanProblemDetailEntry = RoomWallSurfacePlanProblemEntry & {
  endX: number
  endY: number
  nextSegment?: string
  previousSegment?: string
  startX: number
  startY: number
}

type RoomSurfaceFaceDebugEntry = {
  faceId: string
  floorId: string
  materialRole?: string
  materialSide?: WallSide
  materialWallId: string
  maxX: number
  maxY: number
  minX: number
  minY: number
  pickSide?: WallSide
  pickWallId: string
  uvEnd: number
  uvStart: number
  wallId: string
}

type RoomSurfaceFaceSummaryEntry = {
  faceCount: number
  floorId: string
  materialRole?: string
  materialSide?: WallSide
  materialWallId: string
  pickSide?: WallSide
  pickWallId: string
}

type WallFaceDebugEntry = {
  faceId: string
  floorId: string
  kind: string
  materialRole?: string
  materialSide?: WallSide
  materialWallId: string
  maxX: number
  maxY: number
  minX: number
  minY: number
  normalX: number
  normalY: number
  normalZ: number
  pickSide?: WallSide
  pickWallId: string
  uvEnd: number
  uvStart: number
  wallId: string
}

const ambientOcclusionColor = new Color('black')
const AMBIENT_OCCLUSION_SETTINGS = {
  aoSamples: 6,
  denoiseRadius: 3,
  denoiseSamples: 3,
  halfRes: true,
  resolutionScale: 0.75,
} as const
const FLOOR_PLANE_MARGIN = 5
const SHADOW_MARGIN = 8
const FOOTPRINT_EPSILON = 0.04
const WALK_CAMERA_SPEED = 4.2
const WALK_CAMERA_SHIFT_MULTIPLIER = 2
const WALK_HEAD_HEIGHT_METERS = 1.8
const WALK_LOOK_SENSITIVITY = 0.002
const WALK_MAX_PITCH_RADIANS = Math.PI / 2 - 0.05
const XR_STEP_DISTANCE_METERS = 0.45
const XR_SNAP_TURN_RADIANS = Math.PI / 12
const XR_STICK_DEADZONE = 0.35
const XR_FRAMEBUFFER_SCALE_FACTOR = 0.65
const XR_FOVEATION = 1
const XR_MAX_REALTIME_LOCAL_LIGHTS = 2
const XR_SUN_SHADOW_MAP_SIZE = 1024
const XR_EXIT_BUTTON_INDEX = 5
const XR_STAIRS_BUTTON_INSET_METERS = 0.35
const XR_STAIRS_BUTTON_HEIGHT_METERS = 1
const XR_PUSH_BUTTON_RADIUS_METERS = 0.025
const XR_PUSH_BUTTON_CONTACT_RADIUS_METERS = 0.045
const XR_PUSH_BUTTON_PRESS_DEPTH_METERS = 0.03
const XR_PUSH_BUTTON_RELEASE_DEPTH_METERS = 0.07
const FAKE_AO_FLOOR_DEPTH_METERS = 0.18
const FAKE_AO_WALL_HEIGHT_METERS = 0.28
const FAKE_AO_SURFACE_OFFSET_METERS = 0.008
const FAKE_AO_FLOOR_Y_OFFSET_METERS = 0.012
const BAKED_FLOOR_LIGHTMAP_SIZE = 512
const BAKED_FLOOR_CONTACT_SHADOW_ALPHA = 0.28
const BAKED_FLOOR_LIGHT_MAX_ALPHA = 0.36
const WINDOW_SILL_HEIGHT_METERS = 0.9
const SUN_MIN_ELEVATION = 0.08
const SUN_MAX_ELEVATION = 1.2
const LIGHT_GIMBAL_KNOB_RADIUS = 42
const MODEL_OUTLINE_COLOR = '#f97316'
const MODEL_BOUNDS_SCALE = 1.035
const MODEL_BOUNDS_LINE_THICKNESS = 0.010
const MODEL_WALL_SNAP_DISTANCE_METERS = 0.75
const MODEL_EDGE_SNAP_DISTANCE_METERS = 0.28
const MODEL_EDGE_SNAP_OVERLAP_METERS = 0.35
const MODEL_EDGE_SNAP_MIN_OVERLAP_METERS = 0.05
const WINDOW_WALL_OFFSET_SNAP_DISTANCE_METERS = 0.18
const WINDOW_WALL_OFFSET_STEP_METERS = 0.05
const FALLBACK_REALTIME_LOCAL_LIGHTS = 8
const LOCAL_LIGHT_RENDER_POWER_SCALE = 0.08
const DEFAULT_LOCAL_LIGHT_DISTANCE = 10
const DEFAULT_LOCAL_LIGHT_FALLOFF = 1.15
const POINT_LIGHT_CEILING_CLEARANCE_METERS = 0.55
const PICK_CLICK_TOLERANCE_PIXELS = 3
const PICK_COLOR_TOLERANCE_PIXELS = 3
const MAIN_THREAD_STALL_THRESHOLD_MS = 450
const MAIN_THREAD_STALL_STATUS_COOLDOWN_MS = 6000
const SCENE_PREPARATION_TIMEOUT_MS = 15000
const SHADER_WARMUP_TIMEOUT_MS = 10000
const SKIRTING_MIN_SEGMENT_METERS = 0.05
const SKIRTING_OPENING_FLOOR_TOLERANCE_METERS = 0.03
const SKIRTING_OPENING_EDGE_CLEARANCE_METERS = 0
const SKIRTING_DOOR_PROJECTION_TOLERANCE_METERS = 0.18
const SKIRTING_MITER_LIMIT_METERS = 0.12

type AspectRatioMode = 'normal' | 'super-wide' | 'wide'
type TransformMode = 'rotate' | 'translate'

type LightDirection = SunPosition

type WalkNavigationMode = 'look' | 'orbit'

type PickGesture = {
  additive?: boolean
  moved?: boolean
  pointerId: number
  shiftKey?: boolean
  x: number
  y: number
}

type LookGesture = Pick<PickGesture, 'pointerId' | 'x' | 'y'> & { ctrlKey: boolean }

type PickTarget =
  | {
      blocksCollision: boolean
      floorId: string
      kind: 'model'
      modelId: string
      object: Object3D
    }
  | {
      blocksCollision: false
      floorId: string
      kind: 'roof'
      object: Object3D
      roofId: string
    }
  | {
      blocksCollision: false
      floorId: string
      groupTargets: Map<number, SelectableSurface>
      kind: 'material-groups'
      object: Object3D
      pickOnly?: boolean
      resolveFallbackSurface?: (point: Vector3) => SelectableSurface | null
    }
  | {
      blocksCollision: false
      floorId: string
      kind: 'surface'
      object: Object3D
      pickSide?: Side
      surface: SelectableSurface
    }
  | {
      blocksCollision: false
      floorId: string
      kind: 'room-surface-area'
      object: Object3D
      pickSide: Side
      roomSurfacePolygonsBySignature?: Map<string, Point[]>
      rooms: DetectedRoom[]
      surfaceType: 'ceiling' | 'room-floor'
    }

type ModelHorizontalBounds = {
  maxX: number
  maxZ: number
  minX: number
  minZ: number
}

type ObjectTransformSnapshot = {
  position: Vector3
  rotationY: number
  scale: Vector3
}

type WallRenderSegment = {
  leftCapAssignment?: SurfaceMaterialAssignment
  leftCapUvProjector?: WallCapUvProjector
  center: number
  height: number
  length: number
  rightCapAssignment?: SurfaceMaterialAssignment
  rightCapUvProjector?: WallCapUvProjector
  revealBottom: boolean
  revealLeft: boolean
  revealRight: boolean
  skipLeftEndCap: boolean
  skipRightEndCap: boolean
  revealTop: boolean
  y: number
}

type WallCapUvProjector = {
  renderedWall: RenderedWall
}

type OpeningRectangle = {
  bottom: number
  id?: string
  left: number
  modelId?: string
  right: number
  top: number
}

type OpeningBoundarySegment =
  | {
      bottom: number
      edge: 'left' | 'right'
      id: string
      openingId?: string
      top: number
      x: number
    }
  | {
      edge: 'bottom' | 'top'
      id: string
      left: number
      openingId?: string
      right: number
      y: number
    }

class ModelLoadBoundary extends Component<
  { children: ReactNode; modelId: string },
  { hasError: boolean }
> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    console.warn('Failed to render model in 3D view.', error, errorInfo)
    recordEngineLog(
      'model-load-failed',
      `${this.props.modelId}: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  render() {
    return this.state.hasError ? null : this.props.children
  }
}

class FloorRenderBoundary extends Component<
  { children: ReactNode; floorId: string; resetKey: string },
  { hasError: boolean }
> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch(error: unknown, errorInfo: ErrorInfo) {
    console.warn(
      `Failed to render floor ${this.props.floorId} in 3D view.`,
      error,
      errorInfo,
    )
  }

  componentDidUpdate(previousProps: { resetKey: string }) {
    if (this.state.hasError && previousProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false })
    }
  }

  render() {
    return this.state.hasError ? null : this.props.children
  }
}

function getFloorRenderResetKey(
  floor: FloorLevel,
  surfaceAssignments: SurfaceMaterialAssignment[],
) {
  const topology = buildWallTopology(floor.walls, { floorFootprints: floor.floorFootprints })
  const wallKey = floor.walls
    .map((wall) => {
      const renderedWall = topology.renderedWallsById.get(wall.id)
      const topologyWall = renderedWall?.wall ?? wall

      return [
        topologyWall.id,
        topologyWall.start.x,
        topologyWall.start.y,
        topologyWall.end.x,
        topologyWall.end.y,
        topologyWall.thickness,
        topologyWall.height,
        renderedWall?.startExtension ?? '',
        renderedWall?.endExtension ?? '',
        topologyWall.openings
          ?.map((opening) =>
            [
              opening.id,
              opening.modelId,
              opening.center,
              opening.width,
              opening.height,
              opening.bottom,
            ].join(':'),
          )
          .join(';') ?? '',
      ].join(',')
    })
    .join('|')
  const modelKey = (floor.models ?? [])
    .map((model) =>
      [
        model.id,
        model.modelId,
        model.position.x,
        model.position.y,
        model.rotation ?? '',
        model.scale ?? '',
        model.wallOpeningBottom ?? '',
        model.widthScale ?? '',
        model.depthScale ?? '',
        model.stairFloorCoverage ?? '',
        model.flipped ?? '',
        model.mirrored ?? '',
        model.height ?? '',
        model.wallAttachment?.wallId ?? '',
        model.wallAttachment?.offset ?? '',
        model.lightEnabled ?? '',
        model.lightPower ?? '',
        model.lightColor ?? '',
        model.lightDistance ?? '',
        model.lightSpread ?? '',
        model.lightFalloff ?? '',
      ].join(','),
    )
    .join('|')
  const roofKey = (floor.roofs ?? [])
    .map((roof) =>
      [
        roof.id,
        roof.type,
        roof.position.x,
        roof.position.y,
        roof.heightOffset ?? '',
        roof.leanToProjection ?? '',
        roof.overhangEnd ?? '',
        roof.overhangSide ?? '',
        roof.overhangSideNegative ?? '',
        roof.overhangSidePositive ?? '',
        roof.rotation,
        roof.supportDepth ?? '',
        roof.supportPosition?.x ?? '',
        roof.supportPosition?.y ?? '',
        roof.supportWidth ?? '',
        roof.width,
        roof.depth,
        roof.pitchDegrees,
        roof.thickness ?? '',
        roof.clipsGeometry ?? true,
        roof.fitSupportingWalls ?? false,
        roof.allowInteriorSkin ?? false,
        roof.interiorSkinDepth ?? 0.02,
        roof.asymmetricSides ?? false,
        roof.ridgeOffset ?? '',
        roof.ridgeHeight ?? '',
        roof.ridgeHeightTargetRoofId ?? '',
        JSON.stringify(roof.heightAlignment ?? null),
        JSON.stringify(roof.ridgeStartChamfer ?? null),
        JSON.stringify(roof.ridgeEndChamfer ?? null),
        roof.overhangPitchDegrees ?? '',
        roof.soffitColor ?? '',
        JSON.stringify(roof.bayOutline ?? []),
        roof.bayRoofStyle ?? 'fan',
        roof.bayRidgeLength ?? 0,
      ].join(','),
    )
    .join('|')
  const materialKey = surfaceAssignments
    .filter(
      (assignment) =>
        assignment.target.type !== 'room-floor' ||
        assignment.target.floorId === floor.id,
    )
    .map((assignment) =>
      [
        assignment.id,
        assignment.materialId,
        assignment.coverageHeight ?? '',
        assignment.customColor ?? '',
        assignment.textureScale ?? '',
        assignment.textureRotation ?? '',
      ].join(','),
    )
    .join('|')

  return `${floor.id}:${wallKey}:${modelKey}:${roofKey}:${materialKey}`
}

function getCameraFov(aspectRatioMode: AspectRatioMode) {
  if (aspectRatioMode === 'super-wide') {
    return 78
  }

  if (aspectRatioMode === 'wide') {
    return 62
  }

  return 45
}

function createCountrysideSkyTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 1024

  const context = canvas.getContext('2d')

  if (!context) {
    return null
  }

  const skyGradient = context.createLinearGradient(0, 0, 0, canvas.height)
  skyGradient.addColorStop(0, '#7cb7f2')
  skyGradient.addColorStop(0.42, '#c7e3ff')
  skyGradient.addColorStop(0.58, '#eef7ff')
  skyGradient.addColorStop(1, '#bfdc9b')
  context.fillStyle = skyGradient
  context.fillRect(0, 0, canvas.width, canvas.height)

  context.fillStyle = 'rgba(255, 255, 255, 0.72)'
  for (const cloud of [
    [220, 190, 72],
    [720, 140, 58],
    [1220, 210, 86],
    [1720, 165, 66],
  ] as const) {
    const [x, y, radius] = cloud
    context.beginPath()
    context.ellipse(x, y, radius * 1.35, radius * 0.55, 0, 0, Math.PI * 2)
    context.ellipse(x + radius * 0.8, y + 8, radius, radius * 0.48, 0, 0, Math.PI * 2)
    context.ellipse(x - radius * 0.9, y + 12, radius * 0.95, radius * 0.42, 0, 0, Math.PI * 2)
    context.fill()
  }

  const drawHills = (color: string, baseline: number, amplitude: number, phase: number) => {
    context.beginPath()
    context.moveTo(0, canvas.height)

    for (let x = 0; x <= canvas.width; x += 32) {
      const wave =
        Math.sin(x / 170 + phase) * amplitude +
        Math.sin(x / 83 + phase * 0.7) * amplitude * 0.35
      context.lineTo(x, baseline + wave)
    }

    context.lineTo(canvas.width, canvas.height)
    context.closePath()
    context.fillStyle = color
    context.fill()
  }

  drawHills('#8ebf73', 590, 34, 0.6)
  drawHills('#6aa85e', 650, 42, 2.1)
  drawHills('#4d8f49', 730, 30, 4.4)

  const texture = new CanvasTexture(canvas)
  texture.needsUpdate = true
  return texture
}


function getFloorPlaneBounds(floor: FloorLevel) {
  if (floor.walls.length === 0) {
    return null
  }

  const points = floor.walls.flatMap((wall) => [wall.start, wall.end])
  const minX = Math.min(...points.map((point) => point.x))
  const maxX = Math.max(...points.map((point) => point.x))
  const minZ = Math.min(...points.map((point) => point.y))
  const maxZ = Math.max(...points.map((point) => point.y))
  const width = maxX - minX + FLOOR_PLANE_MARGIN * 2
  const depth = maxZ - minZ + FLOOR_PLANE_MARGIN * 2
  const size = Math.max(width, depth, FLOOR_PLANE_MARGIN * 2)

  return {
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    size,
  }
}

function getFloorsPlaneBounds(floors: FloorLevel[]) {
  const walls = floors.flatMap((floor) => floor.walls)

  if (walls.length === 0) {
    return null
  }

  const points = walls.flatMap((wall) => [wall.start, wall.end])
  const minX = Math.min(...points.map((point) => point.x))
  const maxX = Math.max(...points.map((point) => point.x))
  const minZ = Math.min(...points.map((point) => point.y))
  const maxZ = Math.max(...points.map((point) => point.y))
  const width = maxX - minX + FLOOR_PLANE_MARGIN * 2
  const depth = maxZ - minZ + FLOOR_PLANE_MARGIN * 2
  const size = Math.max(width, depth, FLOOR_PLANE_MARGIN * 2)

  return {
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    size,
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

function pointIsOnSegment(point: Point, start: Point, end: Point) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const lengthSquared = dx * dx + dy * dy

  if (lengthSquared === 0) {
    return Math.hypot(point.x - start.x, point.y - start.y) <= FOOTPRINT_EPSILON
  }

  const t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared

  if (t < -FOOTPRINT_EPSILON || t > 1 + FOOTPRINT_EPSILON) {
    return false
  }

  const projectedPoint = {
    x: start.x + dx * t,
    y: start.y + dy * t,
  }

  return Math.hypot(point.x - projectedPoint.x, point.y - projectedPoint.y) <= FOOTPRINT_EPSILON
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


function getLineIntersection(
  firstStart: Point,
  firstEnd: Point,
  secondStart: Point,
  secondEnd: Point,
) {
  const x1 = firstStart.x
  const y1 = firstStart.y
  const x2 = firstEnd.x
  const y2 = firstEnd.y
  const x3 = secondStart.x
  const y3 = secondStart.y
  const x4 = secondEnd.x
  const y4 = secondEnd.y
  const denominator = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)

  if (Math.abs(denominator) < 0.0001) {
    return null
  }

  const firstDeterminant = x1 * y2 - y1 * x2
  const secondDeterminant = x3 * y4 - y3 * x4

  return {
    x:
      (firstDeterminant * (x3 - x4) - (x1 - x2) * secondDeterminant) /
      denominator,
    y:
      (firstDeterminant * (y3 - y4) - (y1 - y2) * secondDeterminant) /
      denominator,
  }
}




function getOffsetFootprint(loop: Point[], offset: number) {
  const isCounterClockwise = getSignedArea(loop) > 0

  return loop.map((point, index) => {
    const previousPoint = loop[(index - 1 + loop.length) % loop.length]
    const nextPoint = loop[(index + 1) % loop.length]
    const previousDirection = {
      x: point.x - previousPoint.x,
      y: point.y - previousPoint.y,
    }
    const nextDirection = {
      x: nextPoint.x - point.x,
      y: nextPoint.y - point.y,
    }
    const previousLength = Math.hypot(previousDirection.x, previousDirection.y)
    const nextLength = Math.hypot(nextDirection.x, nextDirection.y)

    if (previousLength === 0 || nextLength === 0) {
      return point
    }

    const previousUnit = {
      x: previousDirection.x / previousLength,
      y: previousDirection.y / previousLength,
    }
    const nextUnit = {
      x: nextDirection.x / nextLength,
      y: nextDirection.y / nextLength,
    }
    const getOutwardNormal = (unit: Point) =>
      isCounterClockwise
        ? { x: unit.y, y: -unit.x }
        : { x: -unit.y, y: unit.x }
    const previousNormal = getOutwardNormal(previousUnit)
    const nextNormal = getOutwardNormal(nextUnit)
    const previousOffsetStart = {
      x: previousPoint.x + previousNormal.x * offset,
      y: previousPoint.y + previousNormal.y * offset,
    }
    const previousOffsetEnd = {
      x: point.x + previousNormal.x * offset,
      y: point.y + previousNormal.y * offset,
    }
    const nextOffsetStart = {
      x: point.x + nextNormal.x * offset,
      y: point.y + nextNormal.y * offset,
    }
    const nextOffsetEnd = {
      x: nextPoint.x + nextNormal.x * offset,
      y: nextPoint.y + nextNormal.y * offset,
    }

    return (
      getLineIntersection(
        previousOffsetStart,
        previousOffsetEnd,
        nextOffsetStart,
        nextOffsetEnd,
      ) ?? {
        x: point.x + (previousNormal.x + nextNormal.x) * offset,
        y: point.y + (previousNormal.y + nextNormal.y) * offset,
      }
    )
  })
}

function getWallClipSegmentIntersection(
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

  if (Math.abs(denominator) <= 0.000001) {
    return null
  }

  const startDx = secondStart.x - firstStart.x
  const startDy = secondStart.y - firstStart.y
  const firstT = (startDx * secondDy - startDy * secondDx) / denominator
  const secondT = (startDx * firstDy - startDy * firstDx) / denominator

  if (
    firstT < -FOOTPRINT_EPSILON ||
    firstT > 1 + FOOTPRINT_EPSILON ||
    secondT < -FOOTPRINT_EPSILON ||
    secondT > 1 + FOOTPRINT_EPSILON
  ) {
    return null
  }

  return {
    x: firstStart.x + firstDx * firstT,
    y: firstStart.y + firstDy * firstT,
  }
}

function getPolygonIntersectionCandidates(firstPolygon: Point[], secondPolygon: Point[]) {
  const candidates: Point[] = [
    ...firstPolygon.filter((point) => pointIsInPolygon(point, secondPolygon)),
    ...secondPolygon.filter((point) => pointIsInPolygon(point, firstPolygon)),
  ]

  for (let firstIndex = 0; firstIndex < firstPolygon.length; firstIndex += 1) {
    const firstStart = firstPolygon[firstIndex]
    const firstEnd = firstPolygon[(firstIndex + 1) % firstPolygon.length]

    for (let secondIndex = 0; secondIndex < secondPolygon.length; secondIndex += 1) {
      const secondStart = secondPolygon[secondIndex]
      const secondEnd = secondPolygon[(secondIndex + 1) % secondPolygon.length]
      const intersection = getWallClipSegmentIntersection(
        firstStart,
        firstEnd,
        secondStart,
        secondEnd,
      )

      if (intersection) {
        candidates.push(intersection)
      }
    }
  }

  return candidates.reduce<Point[]>((uniquePoints, point) => {
    if (
      !uniquePoints.some(
        (uniquePoint) =>
          Math.hypot(uniquePoint.x - point.x, uniquePoint.y - point.y) <=
          FOOTPRINT_EPSILON,
      )
    ) {
      uniquePoints.push(point)
    }

    return uniquePoints
  }, [])
}

function getConvexHull(points: Point[]) {
  if (points.length <= 3) {
    return points
  }

  const sortedPoints = [...points].sort(
    (firstPoint, secondPoint) =>
      firstPoint.x - secondPoint.x || firstPoint.y - secondPoint.y,
  )
  const cross = (origin: Point, firstPoint: Point, secondPoint: Point) =>
    (firstPoint.x - origin.x) * (secondPoint.y - origin.y) -
    (firstPoint.y - origin.y) * (secondPoint.x - origin.x)
  const lowerHull: Point[] = []
  const upperHull: Point[] = []

  for (const point of sortedPoints) {
    while (
      lowerHull.length >= 2 &&
      cross(lowerHull[lowerHull.length - 2], lowerHull[lowerHull.length - 1], point) <= 0
    ) {
      lowerHull.pop()
    }

    lowerHull.push(point)
  }

  for (const point of [...sortedPoints].reverse()) {
    while (
      upperHull.length >= 2 &&
      cross(upperHull[upperHull.length - 2], upperHull[upperHull.length - 1], point) <= 0
    ) {
      upperHull.pop()
    }

    upperHull.push(point)
  }

  return [...lowerHull.slice(0, -1), ...upperHull.slice(0, -1)]
}

function getIntersectionFootprint(firstFootprint: Point[], secondFootprint: Point[]) {
  if (secondFootprint.every((point) => pointIsInPolygon(point, firstFootprint))) {
    return secondFootprint
  }

  if (firstFootprint.every((point) => pointIsInPolygon(point, secondFootprint))) {
    return firstFootprint
  }

  const intersectionPoints = getPolygonIntersectionCandidates(
    firstFootprint,
    secondFootprint,
  )

  return intersectionPoints.length >= 3 ? getConvexHull(intersectionPoints) : null
}

function getCeilingSlabFootprints(
  upperFloor: FloorLevel | null,
  supportingFloor?: FloorLevel,
) {
  if (!upperFloor) {
    return []
  }

  return getFloorSlabFootprints(upperFloor, supportingFloor)
}

function getSceneBounds(floors: FloorLevel[]) {
  const walls = floors.flatMap((floor) => floor.walls)

  if (walls.length === 0) {
    return {
      centerX: 0,
      centerZ: 0,
      size: 20,
      maxElevation: 8,
    }
  }

  const points = walls.flatMap((wall) => [wall.start, wall.end])
  const maxWallTop = Math.max(
    ...floors.flatMap((floor) =>
      floor.walls.map((wall) => floor.elevation + wall.height),
    ),
  )
  const maxTop = Math.max(maxWallTop, 8)
  const minX = Math.min(...points.map((point) => point.x))
  const maxX = Math.max(...points.map((point) => point.x))
  const minZ = Math.min(...points.map((point) => point.y))
  const maxZ = Math.max(...points.map((point) => point.y))
  const size = Math.max(maxX - minX, maxZ - minZ, maxTop) + SHADOW_MARGIN * 2

  return {
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    size,
    maxElevation: maxTop,
    lumenCenter: fitLumenRegion([minX,Math.min(...floors.map(floor=>floor.elevation)),minZ], [maxX,maxWallTop,maxZ]),
  }
}

function AmbientFillLight({ ambientTerm, daylight, strength, skyMode, lightDirection, previewDirectionRef, exteriorTint }: {
  ambientTerm: number; daylight: boolean; strength: number
  skyMode: DaylightSkyMode; lightDirection: LightDirection
  previewDirectionRef: MutableRefObject<LightDirection | null>
  exteriorTint: { value: Vector3 }
}) {
  const ambient = useRef<AmbientLight>(null), sky = useRef<HemisphereLight>(null)
  const skyColour = useMemo(() => new Vector3(), [])
  const { scene, invalidate } = useThree()
  const intensity = viewportAmbientFillIntensity(ambientTerm, daylight, false)
  useFrame(() => {
    const uniforms = scene.userData.getIndirectUniforms?.()
    const exteriorSkyReady = daylight && uniforms?.hdGIEnabled.value > .5 &&
      uniforms?.hdGIFloorCount.value > 0 && uniforms?.hdSkyMode.value > .5
    const budget = viewportAmbientFillIntensity(ambientTerm, daylight, exteriorSkyReady)
    const constant = budget * (1 - .55 * strength), hemisphere = budget * 1.05 * strength
    if (daylight) daylightSkyBase(skyMode, (previewDirectionRef.current ?? lightDirection).elevation, skyColour).divideScalar(.72)
    else skyColour.setScalar(1)
    if (!exteriorTint.value.equals(skyColour)) { exteriorTint.value.copy(skyColour); invalidate() }
    if (ambient.current && sky.current && (ambient.current.intensity !== constant || sky.current.intensity !== hemisphere ||
      ambient.current.color.r !== 1 || ambient.current.color.g !== 1 || ambient.current.color.b !== 1)) {
      ambient.current.intensity = constant; sky.current.intensity = hemisphere
      ambient.current.color.setRGB(1, 1, 1)
      sky.current.color.copy(ambient.current.color)
      sky.current.groundColor.set('#404040')
      scene.userData.liveLightRevision = (scene.userData.liveLightRevision ?? 0) + 1
      invalidate()
    }
    const previous = scene.userData.ambientFillBudget
    if (previous?.requested !== ambientTerm || previous?.applied !== budget || previous?.exteriorSkyReady !== !!exteriorSkyReady)
      scene.userData.ambientFillBudget = { requested: ambientTerm, applied: budget, exteriorSkyReady: !!exteriorSkyReady }
  })
  // Split the existing ambient budget into a constant fill and tilted sky
  // hemisphere. Unequal horizontal components separate perpendicular walls;
  // both stay neutral indoors. Exterior shaders apply the weather palette to
  // their own fill; neither light casts shadows or uses sampled AO.
  return <>
    <ambientLight ref={ambient} intensity={intensity * (1 - 0.55 * strength)}
      userData={{ houseDesignerRole: 'ambient-fill' }} />
    <hemisphereLight ref={sky} color="#ffffff" groundColor="#404040" position={[1, 2, 3]}
      intensity={intensity * 1.05 * strength}
      userData={{ houseDesignerRole: 'ambient-sky-fill' }} />
  </>
}

function SunLight({
  enabled,
  lightDirection,
  previewDirectionRef,
  sceneBounds,
  shadowMapSize = 2048,
  shadows,
  shadowControl,
  skyMode,
  skyStrength = 1,
  design = false,
}: {
  enabled: boolean
  lightDirection: LightDirection
  previewDirectionRef: MutableRefObject<LightDirection | null>
  sceneBounds: ReturnType<typeof getSceneBounds>
  shadowMapSize?: number
  shadows: boolean
  shadowControl?: LightShadowState
  skyMode: DaylightSkyMode
  skyStrength?: number
  design?: boolean
}) {
  const lightRef = useRef<DirectionalLight>(null)
  const targetRef = useRef<Object3D>(null)
  const { scene, invalidate } = useThree()
  useLayoutEffect(() => {
    const update = () => {
      const shadow = lightRef.current?.shadow
      if (!shadow) return
      shadow.intensity = shadows && (shadowControl?.get() ?? true) ? 1 : 0
      shadow.autoUpdate = false
      shadow.needsUpdate = !shadow.map || shadow.intensity > 0
      scene.userData.liveLightRevision = (scene.userData.liveLightRevision ?? 0) + 1
      invalidate()
    }
    update()
    return shadowControl?.subscribe(update)
  }, [shadowControl, shadows, scene, invalidate])

  useEffect(() => {
    if (lightRef.current && targetRef.current) {
      lightRef.current.target = targetRef.current
      lightRef.current.target.updateMatrixWorld()
    }
  }, [sceneBounds])
  const horizontalDistance = Math.max(sceneBounds.size * 0.9, 12)
  const verticalDistance = Math.max(sceneBounds.maxElevation + 8, 8)
  const lastApplied = useRef<{
    azimuth: number; elevation: number; strength: number; enabled: boolean; bounds: typeof sceneBounds; skyMode: DaylightSkyMode
  } | null>(null)
  useFrame(() => {
    const light = lightRef.current
    if (!light) return
    light.userData.indirectPreview = !!previewDirectionRef.current
    const direction = previewDirectionRef.current ?? lightDirection
    const strength = normalizeSunStrength(direction.strength ?? lightDirection.strength)
    const previous = lastApplied.current
    if (previous?.azimuth === direction.azimuth && previous.elevation === direction.elevation &&
      previous.strength === strength && previous.enabled === enabled && previous.bounds === sceneBounds && previous.skyMode === skyMode) return
    // A drag changes only the existing light. Persisted scene state (including
    // baked lighting) is updated once when the control is released.
    const radius = horizontalDistance * Math.max(0.08, Math.cos(direction.elevation))
    light.position.set(
      sceneBounds.centerX + Math.cos(direction.azimuth) * radius,
      Math.max(0.8, Math.sin(direction.elevation) * (design ? horizontalDistance : verticalDistance)),
      sceneBounds.centerZ + Math.sin(direction.azimuth) * radius,
    )
    const appearance = design ? designSunLight : daylightSunAppearance(direction.elevation, skyMode)
    light.color.set(appearance.color)
    light.intensity = enabled ? appearance.intensity * (design ? 1 : strength) : 0
    light.userData.daylightElevation = direction.elevation
    if(!previous || previous.azimuth!==direction.azimuth || previous.elevation!==direction.elevation || previous.bounds!==sceneBounds){
      light.shadow.needsUpdate=light.castShadow
    }
    scene.userData.liveLightRevision=(scene.userData.liveLightRevision??0)+1
    lastApplied.current = { ...direction, strength, enabled, bounds: sceneBounds, skyMode }
  })
  const shadowCameraFar =
    horizontalDistance + verticalDistance + sceneBounds.size + sceneBounds.maxElevation

  return (
    <>
      <object3D
        ref={targetRef}
        position={[sceneBounds.centerX, 0, sceneBounds.centerZ]}
      />
      <directionalLight
        ref={lightRef}
        userData-houseDesignerRole="sun-light"
        userData-daylightSkyMode={skyMode}
        userData-daylightSkyStrength={skyStrength}
        userData-daylightEnabled={enabled}
        userData-daylightElevation={lightDirection.elevation}
        castShadow={shadows}
        shadow-autoUpdate={false}
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-left={-sceneBounds.size / 2}
        shadow-camera-right={sceneBounds.size / 2}
        shadow-camera-top={sceneBounds.size / 2}
        shadow-camera-bottom={-sceneBounds.size / 2}
        shadow-camera-near={0.5}
        shadow-camera-far={shadowCameraFar}
        // Positive depth bias pushes receivers inside adjoining solids and
        // draws false shadow seams. Normal bias provides the separation.
        shadow-bias={0}
        shadow-normalBias={SUN_SHADOW_NORMAL_BIAS_METERS}
      />
    </>
  )
}

function DefaultWallMaterial({
  attach,
  roomShading,
  openingPreview = false,
  wallShadowReceiver = false,
  shadowSide = FrontSide,
  side,
  wireframe,
}: {
  attach?: string
  roomShading?: RoomWallShading | null
  openingPreview?: boolean
  wallShadowReceiver?: boolean
  shadowSide?: Side
  side?: Side
  wireframe: boolean
}) {
  const shader = useMemo(() => withRoomWallShading(wallShadowReceiver ? withWallShadowReceiver() : {}, roomShading), [wallShadowReceiver, roomShading])
  const materialRef = useRef<MeshStandardMaterial>(null)
  const scene = useThree(state => state.scene)
  useLayoutEffect(() => {
    if (!materialRef.current) return
    updateSurfaceMaterialShader(materialRef.current, shader)
    if (openingPreview) applyWallOpeningPreviewShader(materialRef.current, scene)
    materialRef.current.needsUpdate = true
  }, [openingPreview, scene, shader])
  return (
    <meshStandardMaterial
      ref={materialRef}
      attach={attach}
      map={getDefaultWallGridTexture()}
      roughness={0.82}
      shadowSide={shadowSide}
      side={side}
      wireframe={wireframe}
    />
  )
}

function isPointOnSegment(
  point: Point,
  segmentStart: Point,
  segmentEnd: Point,
  tolerance = 0.0001,
) {
  const segmentDx = segmentEnd.x - segmentStart.x
  const segmentDy = segmentEnd.y - segmentStart.y
  const segmentLength = Math.hypot(segmentDx, segmentDy)

  if (segmentLength < tolerance) {
    return Math.hypot(point.x - segmentStart.x, point.y - segmentStart.y) <= tolerance
  }

  const cross =
    (point.x - segmentStart.x) * segmentDy -
    (point.y - segmentStart.y) * segmentDx

  if (Math.abs(cross) > tolerance * segmentLength) {
    return false
  }

  const dot =
    (point.x - segmentStart.x) * segmentDx +
    (point.y - segmentStart.y) * segmentDy

  return dot >= -tolerance && dot <= segmentLength * segmentLength + tolerance
}

function isPointInsidePolygon(point: Point, polygon: Point[]) {
  let inside = false

  for (
    let index = 0, previousIndex = polygon.length - 1;
    index < polygon.length;
    previousIndex = index, index += 1
  ) {
    const current = polygon[index]
    const previous = polygon[previousIndex]
    const intersects =
      current.y > point.y !== previous.y > point.y &&
      point.x <
        ((previous.x - current.x) * (point.y - current.y)) /
          (previous.y - current.y) +
          current.x

    if (intersects) {
      inside = !inside
    }
  }

  return inside
}

function isPointInsideOrOnPolygon(point: Point, polygon: Point[]) {
  return (
    polygon.some((polygonPoint, index) =>
      isPointOnSegment(
        point,
        polygonPoint,
        polygon[(index + 1) % polygon.length],
      ),
    ) || isPointInsidePolygon(point, polygon)
  )
}

function getRoomContainingPoint(rooms: DetectedRoom[], point: Point) {
  return (
    rooms.find((room) => isPointInsideOrOnPolygon(point, room.polygon)) ?? null
  )
}

function getRenderableRoomContainingPoint(
  rooms: DetectedRoom[],
  point: Point,
  roomSurfacePolygonsBySignature?: Map<string, Point[]>,
) {
  const containingRooms = rooms
    .flatMap((room) => {
      const polygon = getRenderableRoomPolygon(
        room,
        roomSurfacePolygonsBySignature,
      )

      return polygon && isPointInsideOrOnPolygon(point, polygon)
        ? [{ polygon, room }]
        : []
    })
    .sort(
      (first, second) =>
        Math.abs(getSignedArea(first.polygon)) -
        Math.abs(getSignedArea(second.polygon)),
    )

  return containingRooms[0]?.room ?? getRoomContainingPoint(rooms, point)
}

function getWallPointAtDistance(wall: Wall, distanceAlongWall: number) {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const wallLength = Math.hypot(dx, dy)

  if (wallLength === 0) {
    return wall.start
  }

  const t = Math.max(0, Math.min(1, distanceAlongWall / wallLength))

  return {
    x: wall.start.x + dx * t,
    y: wall.start.y + dy * t,
  }
}

function getVisibleRoomSignatures(
  currentRoomSignature: string | null,
  rooms: DetectedRoom[],
  roomPortals: RoomPortal[],
) {
  if (!currentRoomSignature) {
    return new Set(rooms.map((room) => room.signature))
  }

  const visibleRoomSignatures = new Set([currentRoomSignature])
  const frontier = [currentRoomSignature]

  while (frontier.length > 0) {
    const roomSignature = frontier.shift()!

    for (const portal of roomPortals) {
      if (portal.fromRoomSignature !== roomSignature) {
        continue
      }

      if (!visibleRoomSignatures.has(portal.toRoomSignature)) {
        visibleRoomSignatures.add(portal.toRoomSignature)
        frontier.push(portal.toRoomSignature)
      }
    }
  }

  return visibleRoomSignatures
}

function modelIsInVisibleRooms(
  model: PlacedModel,
  rooms: DetectedRoom[],
  visibleRoomSignatures: ReadonlySet<string> | null | undefined,
) {
  if (!visibleRoomSignatures) {
    return true
  }

  const room = getRoomContainingPoint(rooms, model.position)

  return !room || visibleRoomSignatures.has(room.signature)
}


function getRenderedWallLocalPoint(
  { wall, startExtension }: RenderedWall,
  distanceAlongWall: number,
) {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const length = Math.hypot(dx, dy)

  if (length === 0) {
    return wall.start
  }

  const unit = {
    x: dx / length,
    y: dy / length,
  }

  return {
    x: wall.start.x + unit.x * (distanceAlongWall - startExtension),
    y: wall.start.y + unit.y * (distanceAlongWall - startExtension),
  }
}

function getDistanceAlongRenderedWall(renderedWall: RenderedWall, point: Point) {
  const { wall, startExtension } = renderedWall
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const length = Math.hypot(dx, dy)

  if (length === 0) {
    return 0
  }

  const unit = {
    x: dx / length,
    y: dy / length,
  }
  const renderedStart = {
    x: wall.start.x - unit.x * startExtension,
    y: wall.start.y - unit.y * startExtension,
  }

  return (point.x - renderedStart.x) * unit.x + (point.y - renderedStart.y) * unit.y
}

function pointTouchesWallBodyForOverlap(point: Point, wall: Wall) {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const lengthSquared = dx * dx + dy * dy

  if (lengthSquared === 0) {
    return Math.hypot(point.x - wall.start.x, point.y - wall.start.y) <=
      wall.thickness / 2 + 0.02
  }

  const rawT =
    ((point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy) /
    lengthSquared
  const t = Math.max(0, Math.min(1, rawT))
  const projection = {
    x: wall.start.x + dx * t,
    y: wall.start.y + dy * t,
  }

  return (
    rawT >= -0.02 &&
    rawT <= 1 + 0.02 &&
    Math.hypot(point.x - projection.x, point.y - projection.y) <=
      wall.thickness / 2 + 0.02
  )
}

function getDistanceToPolygonBoundary(point: Point, polygon: Point[]) {
  if (polygon.length === 0) {
    return Number.POSITIVE_INFINITY
  }

  return polygon.reduce((bestDistance, segmentStart, index) => {
    const segmentEnd = polygon[(index + 1) % polygon.length]

    return Math.min(
      bestDistance,
      getDistanceToSegment(point, segmentStart, segmentEnd),
    )
  }, Number.POSITIVE_INFINITY)
}

function internalWallOwnsOverlap(ownerWall: Wall, clippedWall: Wall) {
  const clippedEndpointTouchesOwner =
    pointTouchesWallBodyForOverlap(clippedWall.start, ownerWall) ||
    pointTouchesWallBodyForOverlap(clippedWall.end, ownerWall)
  const ownerEndpointTouchesClipped =
    pointTouchesWallBodyForOverlap(ownerWall.start, clippedWall) ||
    pointTouchesWallBodyForOverlap(ownerWall.end, clippedWall)

  if (clippedEndpointTouchesOwner !== ownerEndpointTouchesClipped) {
    return clippedEndpointTouchesOwner
  }

  return ownerWall.id.localeCompare(clippedWall.id) < 0
}

function wallBodyOccluderOwnsOverlap(wall: Wall, occluder: WallBodyOccluder) {
  if (wall.kind !== 'internal' && occluder.kind !== 'internal') {
    return false
  }

  if (wall.kind !== 'internal' && occluder.kind === 'internal') {
    return false
  }

  if (wall.kind === 'internal' && occluder.kind !== 'internal') {
    return true
  }

  return internalWallOwnsOverlap(occluder.renderedWall.wall, wall)
}

function getRenderedWallDirection({ wall }: RenderedWall) {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const length = Math.hypot(dx, dy)

  return length === 0 ? { x: 1, y: 0 } : { x: dx / length, y: dy / length }
}

function getWallFaceNormal(renderedWall: RenderedWall, side: Exclude<SurfaceWallSide, 'both'>) {
  const direction = getRenderedWallDirection(renderedWall)
  const sideOneNormal = {
    x: -direction.y,
    y: direction.x,
  }

  return side === 1
    ? sideOneNormal
    : {
        x: -sideOneNormal.x,
        y: -sideOneNormal.y,
      }
}

function getWallSideFacingDirection(
  renderedWall: RenderedWall,
  direction: Point,
): Exclude<SurfaceWallSide, 'both'> {
  const sideOneNormal = getWallFaceNormal(renderedWall, 1)
  const sideTwoNormal = getWallFaceNormal(renderedWall, -1)
  const sideOneDot = sideOneNormal.x * direction.x + sideOneNormal.y * direction.y
  const sideTwoDot = sideTwoNormal.x * direction.x + sideTwoNormal.y * direction.y

  return sideOneDot >= sideTwoDot ? 1 : -1
}

function getWallBodyOcclusionBreaks(
  renderedWall: RenderedWall,
  renderedLength: number,
  wallBodyOccluders: WallBodyOccluder[],
) {
  const wallPolygon = getWallPolygon(renderedWall)

  return wallBodyOccluders.flatMap((occluder) => {
    if (
      occluder.wallId === renderedWall.wall.id ||
      !wallBodyOccluderOwnsOverlap(renderedWall.wall, occluder)
    ) {
      return []
    }

    const intersectionFootprint = getIntersectionFootprint(
      wallPolygon,
      occluder.polygon,
    )

    if (!intersectionFootprint) {
      return []
    }

    return intersectionFootprint
      .map((point) => getDistanceAlongRenderedWall(renderedWall, point))
      .filter(
        (distanceAlongWall) =>
          distanceAlongWall > 0 && distanceAlongWall < renderedLength,
      )
  })
}

function isWallSegmentOccluded(
  renderedWall: RenderedWall,
  midpoint: number,
  wallBodyOccluders: WallBodyOccluder[],
) {
  const midpointWorld = getRenderedWallLocalPoint(renderedWall, midpoint)

  return wallBodyOccluders.some(
    (occluder) =>
      occluder.wallId !== renderedWall.wall.id &&
      wallBodyOccluderOwnsOverlap(renderedWall.wall, occluder) &&
      isPointInsideOrOnPolygon(midpointWorld, occluder.polygon),
  )
}

function createWallSegmentGeometry({
  centerX,
  centerZ,
  rotationY,
  segment,
  assignedFinishSlots,
  verticalUvOffset,
  wallTopMaterialSlot,
  wallHeight,
  wallThickness,
}: {
  centerX: number
  centerZ: number
  rotationY: number
  assignedFinishSlots: boolean[]
  segment: WallRenderSegment
  verticalUvOffset: number
  wallTopMaterialSlot: 0 | 1 | 2
  wallHeight: number
  wallThickness: number
}) {
  const geometry = new BufferGeometry()
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const halfLength = segment.length / 2
  const halfHeight = segment.height / 2
  const halfThickness = wallThickness / 2
  const segmentLocalStart = segment.center - halfLength
  const materialIndex = {
    base: 0,
    leftCap: 3,
    rightCap: 4,
    sideOne: 1,
    sideTwo: 2,
  } as const
  const addQuad = (
    corners: Array<[number, number, number]>,
    normal: [number, number, number],
    materialSlot: number,
    uvCorners: Array<[number, number]>,
  ) => {
    const startVertex = positions.length / 3
    const indices = [0, 1, 2, 0, 2, 3]

    indices.forEach((cornerIndex) => {
      positions.push(...corners[cornerIndex])
      normals.push(...normal)
      const [u, v] = uvCorners[cornerIndex]
      if (!assignedFinishSlots[materialSlot] && normal[1] > 0.99) uvs.push(0.5, 0.5)
      else uvs.push(u, normal[1] === 0 && !assignedFinishSlots[materialSlot] ? v - verticalUvOffset : v)
    })
    geometry.addGroup(startVertex, 6, materialSlot)
  }
  const xToWallDistance = (x: number) => segmentLocalStart + x + halfLength
  const yToWallHeight = (y: number) => segment.y + y
  const yToWallUvHeight = (y: number) => yToWallHeight(y) + verticalUvOffset
  const zToDepth = (z: number) => z + halfThickness
  const localToWorldPlan = (x: number, z: number) => {
    const groupLocalX = segment.center - halfLength + x
    const cos = Math.cos(rotationY)
    const sin = Math.sin(rotationY)

    return {
      x: centerX + groupLocalX * cos + z * sin,
      y: centerZ - groupLocalX * sin + z * cos,
    }
  }
  const getWallProjectedUv = (
    projector: WallCapUvProjector | undefined,
    localX: number,
    localY: number,
    localZ: number,
    fallbackUv: [number, number],
  ): [number, number] => {
    if (!projector) {
      return fallbackUv
    }

    return [
      getDistanceAlongRenderedWall(
        projector.renderedWall,
        localToWorldPlan(localX, localZ),
      ),
      yToWallUvHeight(localY),
    ]
  }
  const addRightFace = (zMin: number, zMax: number, materialSlot: number) =>
    addQuad(
      [
        [halfLength, -halfHeight, zMax],
        [halfLength, -halfHeight, zMin],
        [halfLength, halfHeight, zMin],
        [halfLength, halfHeight, zMax],
      ],
      [1, 0, 0],
      materialSlot,
      [
        getWallProjectedUv(segment.rightCapUvProjector, halfLength, -halfHeight, zMax, [
          zToDepth(zMax),
          yToWallUvHeight(-halfHeight),
        ]),
        getWallProjectedUv(segment.rightCapUvProjector, halfLength, -halfHeight, zMin, [
          zToDepth(zMin),
          yToWallUvHeight(-halfHeight),
        ]),
        getWallProjectedUv(segment.rightCapUvProjector, halfLength, halfHeight, zMin, [
          zToDepth(zMin),
          yToWallUvHeight(halfHeight),
        ]),
        getWallProjectedUv(segment.rightCapUvProjector, halfLength, halfHeight, zMax, [
          zToDepth(zMax),
          yToWallUvHeight(halfHeight),
        ]),
      ],
    )
  const addLeftFace = (zMin: number, zMax: number, materialSlot: number) =>
    addQuad(
      [
        [-halfLength, -halfHeight, zMin],
        [-halfLength, -halfHeight, zMax],
        [-halfLength, halfHeight, zMax],
        [-halfLength, halfHeight, zMin],
      ],
      [-1, 0, 0],
      materialSlot,
      [
        getWallProjectedUv(segment.leftCapUvProjector, -halfLength, -halfHeight, zMin, [
          zToDepth(zMin),
          yToWallUvHeight(-halfHeight),
        ]),
        getWallProjectedUv(segment.leftCapUvProjector, -halfLength, -halfHeight, zMax, [
          zToDepth(zMax),
          yToWallUvHeight(-halfHeight),
        ]),
        getWallProjectedUv(segment.leftCapUvProjector, -halfLength, halfHeight, zMax, [
          zToDepth(zMax),
          yToWallUvHeight(halfHeight),
        ]),
        getWallProjectedUv(segment.leftCapUvProjector, -halfLength, halfHeight, zMin, [
          zToDepth(zMin),
          yToWallUvHeight(halfHeight),
        ]),
      ],
    )
  const addTopFace = (zMin: number, zMax: number, materialSlot: number) =>
    addQuad(
      [
        [-halfLength, halfHeight, zMax],
        [halfLength, halfHeight, zMax],
        [halfLength, halfHeight, zMin],
        [-halfLength, halfHeight, zMin],
      ],
      [0, 1, 0],
      materialSlot,
      [
        [xToWallDistance(-halfLength), zToDepth(zMax)],
        [xToWallDistance(halfLength), zToDepth(zMax)],
        [xToWallDistance(halfLength), zToDepth(zMin)],
        [xToWallDistance(-halfLength), zToDepth(zMin)],
      ],
    )
  const addBottomFace = (zMin: number, zMax: number, materialSlot: number) =>
    addQuad(
      [
        [-halfLength, -halfHeight, zMin],
        [halfLength, -halfHeight, zMin],
        [halfLength, -halfHeight, zMax],
        [-halfLength, -halfHeight, zMax],
      ],
      [0, -1, 0],
      materialSlot,
      [
        [xToWallDistance(-halfLength), zToDepth(zMin)],
        [xToWallDistance(halfLength), zToDepth(zMin)],
        [xToWallDistance(halfLength), zToDepth(zMax)],
        [xToWallDistance(-halfLength), zToDepth(zMax)],
      ],
    )
  const addZSplitFace = (
    addFace: (zMin: number, zMax: number, materialSlot: number) => void,
    positiveMaterialSlot: number,
    negativeMaterialSlot: number,
  ) => {
    addFace(0, halfThickness, positiveMaterialSlot)
    addFace(-halfThickness, 0, negativeMaterialSlot)
  }

  if (segment.skipRightEndCap) {
    // Artificial clip boundary: the adjacent wall owns this volume.
  } else if (segment.revealRight) {
    addZSplitFace(addRightFace, materialIndex.sideOne, materialIndex.sideTwo)
  } else {
    addRightFace(-halfThickness, halfThickness, materialIndex.rightCap)
  }

  if (segment.skipLeftEndCap) {
    // Artificial clip boundary: the adjacent wall owns this volume.
  } else if (segment.revealLeft) {
    addZSplitFace(addLeftFace, materialIndex.sideOne, materialIndex.sideTwo)
  } else {
    addLeftFace(-halfThickness, halfThickness, materialIndex.leftCap)
  }

  const segmentTop = segment.y + halfHeight

  if (segment.revealBottom) {
    addZSplitFace(addTopFace, materialIndex.sideOne, materialIndex.sideTwo)
  } else if (segmentTop >= wallHeight - 0.001) {
    addTopFace(
      -halfThickness,
      halfThickness,
      wallTopMaterialSlot,
    )
  } else {
    addTopFace(-halfThickness, halfThickness, materialIndex.base)
  }

  if (segment.revealTop) {
    addZSplitFace(addBottomFace, materialIndex.sideOne, materialIndex.sideTwo)
  } else {
    addBottomFace(-halfThickness, halfThickness, materialIndex.base)
  }

  addQuad(
    [
      [-halfLength, -halfHeight, halfThickness],
      [halfLength, -halfHeight, halfThickness],
      [halfLength, halfHeight, halfThickness],
      [-halfLength, halfHeight, halfThickness],
    ],
    [0, 0, 1],
    materialIndex.sideOne,
    [
      [xToWallDistance(-halfLength), yToWallUvHeight(-halfHeight)],
      [xToWallDistance(halfLength), yToWallUvHeight(-halfHeight)],
      [xToWallDistance(halfLength), yToWallUvHeight(halfHeight)],
      [xToWallDistance(-halfLength), yToWallUvHeight(halfHeight)],
    ],
  )
  addQuad(
    [
      [halfLength, -halfHeight, -halfThickness],
      [-halfLength, -halfHeight, -halfThickness],
      [-halfLength, halfHeight, -halfThickness],
      [halfLength, halfHeight, -halfThickness],
    ],
    [0, 0, -1],
    materialIndex.sideTwo,
    [
      [xToWallDistance(halfLength), yToWallUvHeight(-halfHeight)],
      [xToWallDistance(-halfLength), yToWallUvHeight(-halfHeight)],
      [xToWallDistance(-halfLength), yToWallUvHeight(halfHeight)],
      [xToWallDistance(halfLength), yToWallUvHeight(halfHeight)],
    ],
  )

  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()

  return geometry
}

function WallSegmentMesh({
  castsShadow,
  centerX,
  centerZ,
  floorId,
  onRegisterPickTarget,
  selectedWallId,
  selectedSurface,
  verticalUvOffset,
  wallMaterialAssignments,
  renderedLength,
  rotationY,
  segment,
  wallId,
  wallHeight,
  wallKind,
  wallThickness,
  wireframe,
}: {
  castsShadow: boolean
  centerX: number
  centerZ: number
  floorId: string
  onRegisterPickTarget: (target: PickTarget) => () => void
  selectedWallId: string | null
  selectedSurface: SelectableSurface | null
  verticalUvOffset: number
  wallMaterialAssignments: SurfaceMaterialAssignment[]
  renderedLength: number
  rotationY: number
  segment: WallRenderSegment
  wall: Wall
  wallId: string
  wallHeight: number
  wallKind: WallKind
  wallThickness: number
  wireframe: boolean
}) {
  const meshRef = useRef<Object3D>(null!)
  const segmentTop = segment.y + segment.height / 2
  const sideOneAssignment = getWallFaceMaterialAssignmentForSide(
    wallMaterialAssignments,
    1,
    segmentTop,
  )
  const sideTwoAssignment = getWallFaceMaterialAssignmentForSide(
    wallMaterialAssignments,
    -1,
    segmentTop,
  )
  const leftCapAssignment =
    segment.leftCapAssignment ?? sideOneAssignment ?? sideTwoAssignment
  const rightCapAssignment =
    segment.rightCapAssignment ?? sideOneAssignment ?? sideTwoAssignment
  const sideAssignmentsMatch = Boolean(
    sideOneAssignment &&
      sideTwoAssignment &&
      wallMaterialAssignmentsMatch(sideOneAssignment, sideTwoAssignment),
  )
  const sideOneMaterial = sideOneAssignment
    ? surfaceMaterialsById.get(sideOneAssignment.materialId)
    : null
  const sideTwoMaterial = sideTwoAssignment
    ? surfaceMaterialsById.get(sideTwoAssignment.materialId)
    : null
  const leftCapMaterial = leftCapAssignment
    ? surfaceMaterialsById.get(leftCapAssignment.materialId)
    : null
  const rightCapMaterial = rightCapAssignment
    ? surfaceMaterialsById.get(rightCapAssignment.materialId)
    : null
  const wallTopMaterialSlot = sideAssignmentsMatch ? 1 : 0
  const geometry = useMemo(
    () =>
      createWallSegmentGeometry({
        centerX,
        centerZ,
        rotationY,
        segment,
        assignedFinishSlots: [false, !!sideOneMaterial, !!sideTwoMaterial, !!leftCapMaterial, !!rightCapMaterial],
        verticalUvOffset,
        wallTopMaterialSlot,
        wallHeight,
        wallThickness,
      }),
    [
      centerX,
      centerZ,
      rotationY,
      segment,
      verticalUvOffset,
      wallHeight,
      wallThickness,
      sideOneMaterial, sideTwoMaterial, leftCapMaterial, rightCapMaterial,
      wallTopMaterialSlot,
    ],
  )

  useEffect(() => () => geometry.dispose(), [geometry])
  const pickGroupTargets = useMemo(
    () =>
      new Map<number, SelectableSurface>([
        [
          1,
          {
            floorId,
            side: 1,
            type: 'wall-face',
            wallId,
          },
        ],
        [
          2,
          {
            floorId,
            side: -1,
            type: 'wall-face',
            wallId,
          },
        ],
        [
          3,
          {
            floorId,
            side: 1,
            type: 'wall-face',
            wallId,
          },
        ],
        [
          4,
          {
            floorId,
            side: -1,
            type: 'wall-face',
            wallId,
          },
        ],
      ]),
    [floorId, wallId],
  )

  useEffect(() => {
    const object = meshRef.current

    if (!object) {
      return undefined
    }

    return onRegisterPickTarget({
      blocksCollision: false,
      floorId,
      groupTargets: pickGroupTargets,
      kind: 'material-groups',
      object,
    })
  }, [floorId, onRegisterPickTarget, pickGroupTargets])

  const renderBaseMaterial = (attach: string) =>
    <DefaultWallMaterial attach={attach} wireframe={wireframe} />
  const renderSurfaceMaterial = (
    attach: string,
    assignment: SurfaceMaterialAssignment | undefined,
    material: SurfaceMaterialProduct | null | undefined,
  ) =>
    assignment && material ? (
      <SurfaceMeshStandardMaterial
        attach={attach}
        assignment={assignment}
        material={material}
        polygonOffsetFactor={0}
        polygonOffsetUnits={0}
        side={DoubleSide}
        textureQuality={getWallSurfaceTextureQuality(material)}
        wireframe={wireframe}
      />
    ) : (
      renderBaseMaterial(attach)
    )

  const meshPosition = [
    segment.center - renderedLength / 2,
    segment.y - wallHeight / 2,
    0,
  ] as const
  const selectedWallSide = (() => {
    if (selectedSurface?.type !== 'wall-face' || selectedWallId) {
      return null
    }

    return (
      selectedSurface.wallFaces?.find((wallFace) => wallFace.wallId === wallId)
        ?.side ??
      (selectedSurface.wallId === wallId ? selectedSurface.side : null)
    )
  })()
  const wallIsSelected = selectedWallSide !== null || selectedWallId === wallId

  if (wireframe) {
    return (
      <mesh
        ref={meshRef}
        castShadow={false}
        geometry={geometry}
        position={meshPosition}
        receiveShadow={false}
      >
        <meshBasicMaterial
          color={wallKind === 'external' ? '#94a3b8' : '#cbd5e1'}
          depthWrite={false}
          opacity={0.02}
          transparent
        />
        <Edges color="#334155" threshold={15} />
      </mesh>
    )
  }

  return (
    <>
      <mesh
        ref={meshRef}
        castShadow={castsShadow}
        geometry={geometry}
        position={meshPosition}
        receiveShadow={castsShadow}
      >
        {renderBaseMaterial('material-0')}
        {renderSurfaceMaterial('material-1', sideOneAssignment, sideOneMaterial)}
        {renderSurfaceMaterial('material-2', sideTwoAssignment, sideTwoMaterial)}
        {renderSurfaceMaterial('material-3', leftCapAssignment, leftCapMaterial)}
        {renderSurfaceMaterial('material-4', rightCapAssignment, rightCapMaterial)}
      </mesh>
      {wallIsSelected ? (
        <mesh geometry={geometry} position={meshPosition} renderOrder={9}
          userData={{ houseDesignerRole: 'wall-segment-highlight', selectionDecoration: true }}>
          <FootprintMaterialGroupHighlight
            materialCount={5}
            selectedMaterialIndices={
              selectedWallSide === 1
                ? [1, 3]
                : selectedWallSide === -1
                  ? [2, 4]
                  : [1, 2, 3, 4]
            }
          />
        </mesh>
      ) : null}
    </>
  )
}

const DormerRoomClipContext = createContext<ReadonlyMap<string, SolidPlane[]>>(new Map())
const DormerWallJunctionContext = createContext<ReadonlyMap<string, SolidPlane[][]>>(new Map())
const DormerWallContactsContext = createContext<ReadonlyMap<string, DormerWallContact[]>>(new Map())
const DormerBaseElevationsContext = createContext<ReadonlyMap<string, number>>(new Map())
const StoreyGeometryContext = createContext<ReadonlyMap<string, StoreyGeometry>>(new Map())
const CeilingMountContext = createContext<ReadonlyMap<string, CeilingMountArea>>(new Map())
const StairWallCutContext = createContext<ReadonlyMap<string, StairWallCutFace[]>>(new Map())
const RoofGableContext = createContext<RoofGable[]>([])
const GableClipContext = createContext(new Map<string, { gableWallIds: string[]; gableCeilingFaces: [number,number,number][][] }>())
const BuildingRoomCutsContext = createContext<RoomRoofCut[]>([])

// Store worker results with the assembly that owns them. The two visibility
// modes can remount a floor without rebuilding its render and pick buffers.
type CompleteWallPreparation = Awaited<ReturnType<typeof prepareWallFacesForRoofsInWorker>> & {
  rendering: Awaited<ReturnType<typeof prepareWallRenderingInWorker>>
}
const fullStoreyWallCache = new WeakMap<StoreyGeometry, {
  input: string; clip: string; finish: string; facesKey: string; result: CompleteWallPreparation
}>()

const WallEngineWallMeshes = memo(function WallEngineWallMeshes({
  authoredWalls,
  castsShadow,
  onlyStoreyBoundary = false,
  clipToInheritedRoofs = false,
  elevation,
  externalFootprintWallIds: incomingExternalFootprintWallIds,
  floorId,
  onRegisterPickTarget,
  renderedWalls: incomingRenderedWalls,
  roomSurfaceDebugRenderedWalls: incomingContextWalls,
  rooms: incomingRooms,
  selectedSurface,
  selectedWallId,
  showWallPerimeter,
  surfaceAssignments,
  wallClippingRoofs,
  wireframe,
}: {
  authoredWalls: Wall[]
  castsShadow: boolean
  onlyStoreyBoundary?: boolean
  clipToInheritedRoofs?: boolean
  elevation: number
  externalFootprintWallIds?: ReadonlySet<string>
  floorId: string
  onRegisterPickTarget: (target: PickTarget) => () => void
  renderedWalls: RenderedWall[]
  roomSurfaceDebugRenderedWalls?: RenderedWall[]
  rooms: DetectedRoom[]
  selectedSurface: SelectableSurface | null
  selectedWallId: string | null
  showWallPerimeter: boolean
  surfaceAssignments: SurfaceMaterialAssignment[]
  wallClippingRoofs: WallClippingRoof[]
  wireframe: boolean
}) {
  // Visibility filters in the parent allocate new arrays/sets on selection and
  // status updates. Keep geometric inputs stable so these do not rebuild walls
  // or repeatedly cancel an in-flight clipping job.
  const wallInputKey = JSON.stringify([incomingRenderedWalls, incomingContextWalls,
    incomingRooms, incomingExternalFootprintWallIds ? [...incomingExternalFootprintWallIds].sort() : null])
  const { renderedWalls, roomSurfaceDebugRenderedWalls, rooms } = useMemo(() => {
    const [rendered, context, detectedRooms, externalIds] = JSON.parse(wallInputKey) as
      [RenderedWall[], RenderedWall[] | null, DetectedRoom[], string[] | null]
    return { renderedWalls: rendered, roomSurfaceDebugRenderedWalls: context ?? undefined,
      rooms: detectedRooms, externalFootprintWallIds: externalIds ? new Set(externalIds) : undefined }
  }, [wallInputKey])
  const meshRef = useRef<Object3D>(null!)
  const pickMeshRef = useRef<Object3D>(null!)
  const walls = useMemo(
    () =>
      (roomSurfaceDebugRenderedWalls ?? renderedWalls).map(
        (renderedWall) => renderedWall.wall,
      ),
    [renderedWalls, roomSurfaceDebugRenderedWalls],
  )
  const wallsById = useMemo(
    () => new Map(walls.map((wall) => [wall.id, wall])),
    [walls],
  )
  const exteriorWallSidesByWallId = useMemo(
    () => getExteriorWallSidesByWallId(walls, rooms),
    [rooms, walls],
  )
  const storeys = useContext(StoreyGeometryContext)
  const stairSoffits = useContext(StairWallCutContext).get(floorId)
  const gables = useContext(RoofGableContext)
  const gableClipData = useContext(GableClipContext).get(floorId)
  const storeyGeometry = storeys.get(floorId)
  // Opening edits replace the storey map but do not change these outlines.
  // Keep roof clipping on untouched floors stable when only that map changes.
  const roofFootprintsKey = JSON.stringify([...new Set(wallClippingRoofs.map(roof => roof.floorId))]
    .map(id => [id, storeys.get(id)?.footprints ?? null]))
  const roofFootprints = useMemo(() => new Map<string, Point[][] | null>(JSON.parse(roofFootprintsKey)), [roofFootprintsKey])
  const uncutFaces = useMemo(() => {
    if (storeyGeometry) {
      const ids = new Set(renderedWalls.map(rendered => rendered.wall.id))
      return storeyGeometry.wallFaces.filter(face => onlyStoreyBoundary
        ? face.storeyBoundary : ids.has(face.wallId) || face.storeyBoundary)
    }
    // Source wall construction belongs to the storey worker. At startup its
    // empty result is held behind the preparation gate, never rebuilt in React.
    return []
  }, [renderedWalls, storeyGeometry, onlyStoreyBoundary])
  // The storey assembly can produce new arrays with identical faces when an
  // opening on another floor changes. Compare only when those inputs change,
  // so equivalent assemblies do not restart expensive roof clipping jobs.
  const uncutFacesKey = useMemo(() => JSON.stringify(uncutFaces), [uncutFaces])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableUncutFaces = useMemo(() => uncutFaces, [uncutFacesKey])
  const roofClipOptions = useMemo(() => ({
      ...gableClipData,
      clipToInheritedRoofs,
      gableWallVolumes: clipToInheritedRoofs ? gables.filter(gable => wallClippingRoofs.some(candidate =>
        candidate.roof.id === gable.roofId && candidate.roof.clipsGeometry !== false))
        .flatMap(gable => gable.solids.map(solid => solid.planes)) : [],
      floorElevation: elevation,
      floorId,
      stairSoffits,
      roomPolygons: rooms.map(room => room.polygon),
      roofs: wallClippingRoofs.map((candidate) => {
        const bounds = getRoofSupportBoundsInRoofSpace(candidate.roof)
        return {
          clipsGeometry: candidate.roof.clipsGeometry,
          fitSupportingWallIds: candidate.roof.fitSupportingWalls ? candidate.supportingWallIds : [],
          roofId: candidate.roof.id,
          surfaceFaces: getRoofRenderableOuterFaces(candidate.resolved),
          enclosedFootprints: roofFootprints.get(candidate.floorId) ?? undefined,
          floorId: candidate.floorId,
          abutmentPlanes: getRoofAbutmentPlanes(candidate.abuttingWalls, getRoofRenderPosition(candidate.roof)),
          supportPolygon: (candidate.roof.type === 'bay' ? getBaySupportPolygon(candidate.roof) : [
            { x: bounds.minX, y: bounds.minY },
            { x: bounds.maxX, y: bounds.minY },
            { x: bounds.maxX, y: bounds.maxY },
            { x: bounds.minX, y: bounds.maxY },
          ]).map((point) => getRoofWorldPointFromLocal(candidate.roof, point)),
          undersideFaces: getRoofCoverageUndersideFaces(candidate.resolved).map((face) => face.map(([x, y, z]) =>
            [x, y + 0.005, z] as [number, number, number])),
          heightClipUndersideFaces: (candidate.roof.fitSupportingWalls
            ? getRoofCoverageUndersideFaces(candidate.resolved)
            : getRoofRenderableOuterFaces(candidate.resolved).map(face => face.map(([x, y, z]) =>
              [x, y - getRoofThickness(candidate.roof), z] as [number, number, number])))
            .map(face => face.map(([x, y, z]) => [x, y + 0.005, z] as [number, number, number])),
        }
      }),
      walls,
      wallFaces: stableUncutFaces,
    }), [elevation, floorId, rooms, wallClippingRoofs, walls, stableUncutFaces, roofFootprints, gableClipData, clipToInheritedRoofs, gables, stairSoffits])
  const clippedInput = useRef<typeof stableRoofClipOptions | undefined>(undefined)
  const renderedSource = useRef<{ faces: WallEngineFace[]; key: string } | undefined>(undefined)
  const availableMaterialKey = JSON.stringify([...new Set(surfaceAssignments.map(a => a.materialId).filter(id => surfaceMaterialsById.has(id)))].sort()
    .map(id => [id, hasWallMaterialTextures(surfaceMaterialsById.get(id)!)]))
  const { availableMaterialIds, untexturedMaterialIds } = useMemo(() => {
    const entries = JSON.parse(availableMaterialKey) as [string, boolean][]
    return { availableMaterialIds: entries.map(([id]) => id), untexturedMaterialIds: entries.filter(([, textured]) => !textured).map(([id]) => id) }
  }, [availableMaterialKey])
  const wallFinishKey = JSON.stringify([walls, authoredWalls, surfaceAssignments, floorId, elevation, storeyGeometry?.assembly, availableMaterialKey])
  // Roof/gable calculations can recreate equivalent plane closures after an
  // opening edit on another floor. Compare the actual clipping coefficients.
  // Faces already have a memoized identity. Serializing every vertex on every
  // React update can itself exceed the input frame budget.
  const roofClipKey = useMemo(() => JSON.stringify(createWallRoofClipInputJob([], {
    ...roofClipOptions, wallFaces: [],
  })), [roofClipOptions])
  // The numeric key includes every coefficient; equivalent worker closures
  // should not restart a job, while a new face array must be used immediately.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableRoofClipOptions = useMemo(() => roofClipOptions, [roofClipKey, stableUncutFaces])
  const entry = storeyGeometry && !onlyStoreyBoundary ? fullStoreyWallCache.get(storeyGeometry) : undefined
  const cached = entry && entry.input === wallInputKey && entry.clip === roofClipKey &&
    entry.finish === wallFinishKey && entry.facesKey === uncutFacesKey ? entry.result : undefined
  const [{ faces, pickPayload }, setPreparedWalls] = useState(() => cached ?? ({
    faces: [] as WallEngineFace[], pickPayload: buildWallBufferGeometryPayload([], { floorId, groupBy: 'face' }),
  }))
  useLayoutEffect(() => {
    if (cached) {
      clippedInput.current = stableRoofClipOptions
      renderedSource.current = { faces: cached.faces, key: wallFinishKey }
      setPreparedWalls(cached)
      setWallRendering({ ...cached.rendering, preparedWalls: authoredWalls })
      return
    }
    const controller = new AbortController()
    const startedAt = performance.now()
    emitEngineActivity({ message: 'Updating wall / roof geometry in background...', minimumVisibleMs: 700 })
    prepareWallFacesForRoofsInWorker(stableUncutFaces, stableRoofClipOptions, {
      floorId, walls, rooms, exteriorWallSidesByWallId,
      roofSupports: wallClippingRoofs.filter(candidate => candidate.roof.clipsGeometry !== false).map(candidate => ({
        roofId: candidate.roof.id, supportPolygon: roofBoundsPolygon(candidate.resolved, candidate.resolved.support),
      })),
    }, controller.signal, { walls, surfaceAssignments, floorId, elevation, assembly: storeyGeometry?.assembly, availableMaterialIds, untexturedMaterialIds }).then(async (prepared) => {
      if (controller.signal.aborted) return
      await publishViewportUpdate(() => startTransition(() => {
        clippedInput.current = stableRoofClipOptions
        setPreparedWalls(prepared)
        if (prepared.rendering) {
          if (storeyGeometry && !onlyStoreyBoundary) fullStoreyWallCache.set(storeyGeometry, {
            input: wallInputKey, clip: roofClipKey, finish: wallFinishKey, facesKey: uncutFacesKey,
            result: { ...prepared, rendering: prepared.rendering },
          })
          renderedSource.current = { faces: prepared.faces, key: wallFinishKey }
          setWallRendering({ ...prepared.rendering, preparedWalls: authoredWalls })
        }
      }), () => controller.signal.aborted)
      recordEngineLog('wall-roof-clipping-complete', `${floorId}: ${Math.round(performance.now() - startedAt)}ms in worker`)
    }).catch((error) => {
      if (controller.signal.aborted) return
      console.error('Wall / roof geometry update failed; retaining the previous geometry.', error)
      recordEngineLog(
        'wall-roof-clipping-failed',
        `${floorId}: ${error instanceof Error ? error.message : String(error)}`,
      )
      emitEngineActivity({ message: 'Wall / roof update failed. Previous geometry retained.', minimumVisibleMs: 5000 })
    })
    return () => controller.abort()
    // The stable clipping input includes these wall, room and roof coefficients.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floorId, stableRoofClipOptions, stableUncutFaces])
  const roomSurfaceDebugFaces = useMemo(
    () =>
      ROOM_SURFACE_DEBUG_OVERLAY_ENABLED
        ? buildRoomSurfaceWallFaces({
            includeWallsWithOpenings: true,
            renderedWalls: roomSurfaceDebugRenderedWalls ?? renderedWalls,
            rooms,
          })
        : [],
    [renderedWalls, roomSurfaceDebugRenderedWalls, rooms],
  )
  const roomSurfaceDebugPlans = useMemo(
    () =>
      WALL_RENDER_DEBUG_ENABLED
        ? buildRoomWallSurfacePlans({
            includeWallsWithOpenings: true,
            renderedWalls: roomSurfaceDebugRenderedWalls ?? renderedWalls,
            rooms,
          })
        : [],
    [renderedWalls, roomSurfaceDebugRenderedWalls, rooms],
  )
  useEffect(() => {
    if (!WALL_RENDER_DEBUG_ENABLED) {
      return
    }

    recordRoomWallSurfacePlans(floorId, roomSurfaceDebugPlans)
  }, [floorId, roomSurfaceDebugPlans])
  useEffect(() => {
    if (!WALL_RENDER_DEBUG_ENABLED) {
      return
    }

    recordRoomSurfaceFaces(floorId, faces)
  }, [faces, floorId])
  useEffect(() => {
    if (!WALL_RENDER_DEBUG_ENABLED) {
      return
    }

    recordWallFaces(floorId, faces)
  }, [faces, floorId])
  useEffect(() => {
    if (!WALL_RENDER_DEBUG_ENABLED) {
      return
    }

    recordWallGeometryDump({
      faces,
      floorId,
      renderedWalls,
      rooms,
    })
  }, [faces, floorId, renderedWalls, rooms])
  const [{renderFaces,payload,preparedWalls},setWallRendering]=useState(()=>cached
    ? { ...cached.rendering, preparedWalls: authoredWalls }
    : {renderFaces:[] as WallEngineFace[],payload:buildWallBufferGeometryPayload([],{floorId}),preparedWalls:[] as Wall[]})
  useLayoutEffect(()=>{
    if (clippedInput.current !== stableRoofClipOptions ||
      (renderedSource.current?.faces === faces && renderedSource.current.key === wallFinishKey)) return
    const controller=new AbortController()
    void prepareWallRenderingInWorker({kind:'render',faces,walls,surfaceAssignments,floorId,elevation,assembly:storeyGeometry?.assembly,availableMaterialIds,untexturedMaterialIds},controller.signal)
      .then(result=>publishViewportUpdate(()=>startTransition(()=>{
        // Preview edits against the authored inputs that produced this mesh.
        // Topology can extend/snap endpoints to close joins; those solved walls
        // differ from the project even when no edit is pending.
        const previous = storeyGeometry && !onlyStoreyBoundary ? fullStoreyWallCache.get(storeyGeometry) : undefined
        if (storeyGeometry && previous?.result.faces === faces) fullStoreyWallCache.set(storeyGeometry, {
          ...previous, finish: wallFinishKey, result: { ...previous.result, rendering: result },
        })
        renderedSource.current={faces,key:wallFinishKey};setWallRendering({...result,preparedWalls:authoredWalls})
      }),()=>controller.signal.aborted))
      .catch(error=>{if(!controller.signal.aborted)console.error('Wall finish preparation failed; retaining previous geometry.',error)})
    return()=>controller.abort()
  },[faces,walls,authoredWalls,surfaceAssignments,floorId,elevation,storeyGeometry?.assembly,stableRoofClipOptions,wallFinishKey,availableMaterialIds,untexturedMaterialIds])
  const geometry = useMemo(() => createWallBufferGeometry(payload, true), [payload])
  const wallScene = useThree(state => state.scene)
  useLayoutEffect(() => { requestShaderWarmup(wallScene) }, [geometry, wallScene])
  const hasRenderGeometry = payload.materialSlots.length > 0
  const paletteKey = JSON.stringify(payload.materialSlots.map(slot => {
    const finish = resolveWallEngineMaterial({ source: slot.source, surfaceAssignments, wallsById })
    return resolvedWallMaterialBatchKey(finish.assignment, finish.fallback, !!finish.material, !!finish.material && hasWallMaterialTextures(finish.material))
  }))
  const pickGeometry = useMemo(
    () => createWallBufferGeometry(pickPayload),
    [pickPayload],
  )
  const resolveFallbackPickSurface = useMemo(
    () => (point: Vector3) => {
      const wallFace = findClosestWallFace({ x: point.x, y: point.z }, walls)
      if (!wallFace) return null
      return Array.from(pickPayload.pickTargets.values()).find((surface) =>
        (surface.type === 'wall-face' || surface.type === 'wall-surface-fragment') &&
        surface.wallId === wallFace.wallId &&
        surface.side === wallFace.side,
      ) ?? null
    },
    [pickPayload.pickTargets, walls],
  )
  useWallViewFade({ meshRef, pickMeshRef, geometry, payload, faces: renderFaces,
    elevation, walls })
  const selectedFaces = useMemo(() => {
    if (selectedSurface?.type === 'wall-surface-fragment') {
      const selectedFragmentKeys = new Set(
        (selectedSurface.fragments ?? [selectedSurface]).map(
          (fragment) =>
            `${fragment.wallId}:${fragment.side}:${fragment.fragmentId}`,
        ),
      )

      return faces.filter(
        (face) =>
          typeof face.pickSource.side === 'number' &&
          selectedFragmentKeys.has(
            `${face.pickSource.wallId}:${face.pickSource.side}:${face.faceId}`,
          ),
      )
    }

    if (selectedSurface?.type === 'wall-face') {
      const selectedWallFaces =
        selectedSurface.wallFaces ?? [
          { side: selectedSurface.side, wallId: selectedSurface.wallId },
        ]

      return faces.filter(
        (face) =>
          selectedWallFaces.some(
            (wallFace) =>
              face.pickSource.wallId === wallFace.wallId &&
              face.pickSource.side === wallFace.side,
          ),
      )
    }

    if (selectedWallId) {
      return faces.filter((face) => face.pickSource.wallId === selectedWallId)
    }

    return []
  }, [faces, selectedSurface, selectedWallId])
  const selectedGeometry = useMemo(() => {
    if (selectedFaces.length === 0) {
      return null
    }

    return createWallBufferGeometry(
      buildWallBufferGeometryPayload(selectedFaces, {
        floorId,
      }),
    )
  }, [floorId, selectedFaces])

  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => pickGeometry.dispose(), [pickGeometry])
  useEffect(() => () => selectedGeometry?.dispose(), [selectedGeometry])
  useEffect(() => {
    recordWallRenderDebug(
      'wall-renderer:engine',
      `floor=${floorId} walls=${walls.map((wall) => wall.id).join(',')}`,
      WALL_RENDER_DEBUG_SNAPSHOTS_ENABLED
        ? JSON.stringify({
            faceCount: faces.length,
            faces: faces.map((face) => ({
              id: face.faceId,
              kind: face.kind,
              wallId: face.wallId,
              vertices: face.vertices.map((vertex) =>
                vertex.position.map((value) => Number(value.toFixed(3))),
              ),
            })),
            materialSlots: payload.materialSlots.map((slot) => slot.source),
          })
        : JSON.stringify({
            faceCount: faces.length,
            materialSlotCount: payload.materialSlots.length,
            pickMaterialSlotCount: pickPayload.materialSlots.length,
            wallCount: walls.length,
          }),
    )
  }, [faces, floorId, payload.materialSlots, pickPayload.materialSlots, walls])
  useEffect(() => {
    const object = pickMeshRef.current

    if (!object || pickPayload.pickTargets.size === 0) {
      return undefined
    }

    return onRegisterPickTarget({
      blocksCollision: false,
      floorId,
      groupTargets: pickPayload.pickTargets,
      kind: 'material-groups',
      object,
      pickOnly: true,
      resolveFallbackSurface: resolveFallbackPickSurface,
    })
  }, [
    floorId,
    // The picking payload can arrive before the render worker finishes. The
    // mesh ref is still null until that first render payload mounts the meshes.
    hasRenderGeometry,
    onRegisterPickTarget,
    pickGeometry,
    pickPayload.pickTargets,
    resolveFallbackPickSurface,
  ])

  if (!hasRenderGeometry) {
    return null
  }

  // Keep loaded materials and their programs when only the opening moves.
  // A changed palette still owns a new mesh so fade cleanup cannot overwrite
  // newly attached slots with the previous palette.
  return (
    <>
      <mesh
        key={paletteKey}
        ref={meshRef}
        castShadow={castsShadow}
        frustumCulled={false}
        geometry={geometry}
        position={[0, elevation, 0]}
        receiveShadow={castsShadow}
        renderOrder={2}
        userData={{ houseDesignerRole: 'wall-engine-render', floorId, wallOpeningPreviewEligible: !onlyStoreyBoundary,
          wallPreparedWalls: preparedWalls, wallMaterialKeys: JSON.parse(paletteKey) }}
      >
        {payload.materialSlots.map((slot) => (
          <WallEngineMaterialSlot
            key={slot.index}
            attach={`material-${slot.index}`}
            source={slot.source}
            surfaceAssignments={surfaceAssignments}
            wallsById={wallsById}
            wireframe={wireframe}
          />
        ))}
      </mesh>
      <mesh
        ref={pickMeshRef}
        frustumCulled={false}
        geometry={pickGeometry}
        position={[0, elevation, 0]}
        renderOrder={1}
        userData={{ houseDesignerRole: 'wall-engine-pick' }}
      >
        <meshBasicMaterial
          color="#000000"
          side={DoubleSide}
          visible={false}
        />
      </mesh>
      {selectedGeometry && !wireframe ? (
        <mesh
          frustumCulled={false}
          geometry={selectedGeometry}
          position={[0, elevation, 0]}
          renderOrder={9}
          userData={{ houseDesignerRole: 'wall-engine-highlight', selectionDecoration: true }}
        >
          <meshBasicMaterial
            color={MODEL_OUTLINE_COLOR}
            {...wallSelectionMaterialParameters}
            side={DoubleSide}
          />
        </mesh>
      ) : null}
      {ROOM_SURFACE_DEBUG_OVERLAY_ENABLED ? (
        <RoomSurfaceDebugOverlay
          elevation={elevation}
          faces={roomSurfaceDebugFaces}
        />
      ) : null}
      {ROOM_BOUNDARY_DEBUG_OVERLAY_ENABLED ? (
        <RoomBoundaryDebugOverlay elevation={elevation} rooms={rooms} />
      ) : null}
      {showWallPerimeter ? (
        <WallPerimeterDebugOverlay
          elevation={elevation}
          height={Math.max(...walls.map((wall) => wall.height), 0)}
          walls={walls}
        />
      ) : null}
      {ROOM_SURFACE_DEBUG_OVERLAY_ENABLED ? (
        <RoomSurfaceGapDebugOverlay
          elevation={elevation}
          reason="unmatched"
          renderOrder={15}
          y={0.095}
          plans={roomSurfaceDebugPlans}
        />
      ) : null}
      {ROOM_SURFACE_DEBUG_OVERLAY_ENABLED ? (
        <RoomSurfaceGapDebugOverlay
          color="#d946ef"
          elevation={elevation}
          reason="corner"
          renderOrder={14}
          y={0.075}
          plans={roomSurfaceDebugPlans}
        />
      ) : null}
    </>
  )
}, (previous, next) => Object.keys({ ...previous, ...next }).every(key => {
  const a = previous[key as keyof typeof previous], b = next[key as keyof typeof next]
  if (a === b) return true
  // Visibility filters allocate equivalent arrays/sets on status updates.
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, index) => value === b[index])
  if (a instanceof Set && b instanceof Set) return a.size === b.size && [...a].every(value => b.has(value))
  return false
}))

function createRoomSurfaceDebugGeometry(faces: ReturnType<typeof buildRoomSurfaceWallFaces>) {
  const positions: number[] = []

  faces.forEach((face) => {
    const offset = {
      x: face.normal[0] * 0.012,
      z: face.normal[2] * 0.012,
    }
    const vertices = face.vertices.map((vertex) => [
      vertex.position[0] + offset.x,
      vertex.position[1],
      vertex.position[2] + offset.z,
    ])
    const edgeIndices = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
    ]

    edgeIndices.forEach(([startIndex, endIndex]) => {
      positions.push(...vertices[startIndex], ...vertices[endIndex])
    })
  })

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()

  return geometry
}

function RoomSurfaceDebugOverlay({
  elevation,
  faces,
}: {
  elevation: number
  faces: ReturnType<typeof buildRoomSurfaceWallFaces>
}) {
  const geometry = useMemo(() => createRoomSurfaceDebugGeometry(faces), [faces])

  useEffect(() => () => geometry.dispose(), [geometry])

  if (faces.length === 0) {
    return null
  }

  return (
    <lineSegments geometry={geometry} position={[0, elevation, 0]} renderOrder={12}>
      <lineBasicMaterial
        color="#06b6d4"
        depthTest={false}
        depthWrite={false}
        transparent
        opacity={0.95}
      />
    </lineSegments>
  )
}

function createRoomBoundaryDebugGeometry(rooms: DetectedRoom[]) {
  const positions: number[] = []
  const y = 0.035

  rooms.forEach((room) => {
    room.polygon.forEach((start, index) => {
      const end = room.polygon[(index + 1) % room.polygon.length]

      positions.push(start.x, y, start.y, end.x, y, end.y)
    })
  })

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()

  return geometry
}

function RoomBoundaryDebugOverlay({
  elevation,
  rooms,
}: {
  elevation: number
  rooms: DetectedRoom[]
}) {
  const geometry = useMemo(() => createRoomBoundaryDebugGeometry(rooms), [rooms])

  useEffect(() => () => geometry.dispose(), [geometry])

  if (rooms.length === 0) {
    return null
  }

  return (
    <lineSegments geometry={geometry} position={[0, elevation, 0]} renderOrder={13}>
      <lineBasicMaterial
        color="#facc15"
        depthTest={false}
        depthWrite={false}
        transparent
        opacity={0.95}
      />
    </lineSegments>
  )
}

function createWallPerimeterDebugGeometry(
  footprints: Pick<WallBodyPerimeter, 'holes' | 'outline'>[],
  y: number,
) {
  const positions: number[] = []
  const addRing = (ring: Point[]) => {
    if (ring.length < 2) {
      return
    }

    ring.forEach((start, index) => {
      const end = ring[(index + 1) % ring.length]

      positions.push(start.x, y, start.y, end.x, y, end.y)
    })
  }

  footprints.forEach((footprint) => {
    addRing(footprint.outline)
    footprint.holes.forEach(addRing)
  })

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()

  return geometry
}

function WallPerimeterDebugOverlay({
  elevation,
  height,
  walls,
}: {
  elevation: number
  height: number
  walls: Wall[]
}) {
  const plan = useMemo(() => buildWallBodyPerimeters(walls), [walls])
  const geometry = useMemo(
    () => createWallPerimeterDebugGeometry(plan.perimeters, height + 0.08),
    [height, plan.perimeters],
  )

  useEffect(() => () => geometry.dispose(), [geometry])

  if (plan.perimeters.length === 0) {
    return null
  }

  return (
    <lineSegments geometry={geometry} position={[0, elevation, 0]} renderOrder={16}>
      <lineBasicMaterial
        color="#facc15"
        depthTest={false}
        depthWrite={false}
        transparent
        opacity={0.95}
      />
    </lineSegments>
  )
}

function createRoomSurfaceGapDebugGeometry(
  plans: ReturnType<typeof buildRoomWallSurfacePlans>,
  reason: 'corner' | 'unmatched',
  y: number,
) {
  const positions: number[] = []

  plans.forEach((plan) => {
    plan.gaps
      .filter((gap) => gap.reason === reason)
      .forEach((gap) => {
        positions.push(
          gap.startPoint.x,
          y,
          gap.startPoint.y,
          gap.endPoint.x,
          y,
          gap.endPoint.y,
        )
      })
  })

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()

  return geometry
}

function RoomSurfaceGapDebugOverlay({
  color = '#ef4444',
  elevation,
  plans,
  reason,
  renderOrder,
  y,
}: {
  color?: string
  elevation: number
  plans: ReturnType<typeof buildRoomWallSurfacePlans>
  reason: 'corner' | 'unmatched'
  renderOrder: number
  y: number
}) {
  const geometry = useMemo(
    () => createRoomSurfaceGapDebugGeometry(plans, reason, y),
    [plans, reason, y],
  )
  const gapCount = plans.reduce(
    (count, plan) =>
      count + plan.gaps.filter((gap) => gap.reason === reason).length,
    0,
  )

  useEffect(() => () => geometry.dispose(), [geometry])

  if (gapCount === 0) {
    return null
  }

  return (
    <lineSegments geometry={geometry} position={[0, elevation, 0]} renderOrder={renderOrder}>
      <lineBasicMaterial
        color={color}
        depthTest={false}
        depthWrite={false}
        transparent
        opacity={0.95}
      />
    </lineSegments>
  )
}

function resolveWallEngineMaterial(input: Parameters<typeof resolveWallEngineFinish>[0]) {
  const finish=resolveWallEngineFinish(input)
  return {...finish,material:finish.assignment?surfaceMaterialsById.get(finish.assignment.materialId):undefined}
}

function WallEngineMaterialSlot({
  attach, source, surfaceAssignments, wallsById, wireframe,
}: Parameters<typeof resolveWallEngineMaterial>[0] & { attach: string; wireframe: boolean }) {
  const { assignment, material } = resolveWallEngineMaterial({ source, surfaceAssignments, wallsById })
  const roomShading = useContext(RoomWallShadingContext)

  // Block sunlight at the outside of the wall, before it reaches interior
  // trim. Back-face-only shadows leak through the filter footprint where
  // skirting meets the inside skin. Receiver-plane filtering avoids acne
  // without moving receivers away from those contacts.

  if (assignment && material) {
    return (
      <SurfaceMeshStandardMaterial
        attach={attach}
        assignment={assignment}
        roomShading={roomShading}
        openingPreview
        wallShadowReceiver
        material={material}
        polygonOffsetFactor={0}
        polygonOffsetUnits={0}
        shadowSide={DoubleSide}
        side={DoubleSide}
        textureQuality={getWallSurfaceTextureQuality(material)}
        wireframe={wireframe}
      />
    )
  }

  return (
    <DefaultWallMaterial attach={attach} roomShading={roomShading} openingPreview wallShadowReceiver shadowSide={DoubleSide} side={DoubleSide} wireframe={wireframe} />
  )
}

function getWallMaterialAssignments(
  surfaceAssignments: SurfaceMaterialAssignment[],
  wallId: string,
) {
  return surfaceAssignments.filter(
    (assignment) =>
      assignment.target.type === 'wall-face' && assignment.target.wallId === wallId,
  )
}





function getRoofInfillMaterialAssignment(
  surfaceAssignments: SurfaceMaterialAssignment[],
  wall: Wall,
  side: Exclude<SurfaceWallSide, 'both'>,
) {
  const wallAssignments = getWallSurfaceMaterialAssignments(
    surfaceAssignments,
    wall.id,
  )

  return getWallMaterialAssignmentForSide(wallAssignments, wall.height, side)
}





type LoadedSurfaceTextures = {
  aoMap?: Texture
  map?: Texture
  metalnessMap?: Texture
  normalMap?: Texture
  roughnessMap?: Texture
}

type SurfaceTextureQuality = 'base-only' | 'pbr'
const DesignMaterialContext = createContext(false)
const RoomWallShadingContext = createContext<RoomWallShading | null>(null)

type SurfaceTextureEntry = readonly [
  keyof LoadedSurfaceTextures,
  string | undefined,
  boolean,
]
type LoadedSurfaceTextureEntry = readonly [
  keyof LoadedSurfaceTextures,
  string,
  boolean,
]

type SurfaceTextureRequest = {
  entriesToLoad: LoadedSurfaceTextureEntry[]
  invertRoughness?: boolean
  maxTextureSize?: number
  repeatX: number
  repeatY: number
  rotationRadians: number
  textureCacheKey: string
}

// The canvas owns its decoded pixels and transforms. An export has its own
// short-lived owner, so closing either releases its references to embedded maps.
class SurfaceTextureCache {
  readonly textures = new Map<string, LoadedSurfaceTextures>()
  readonly pending = new Map<string, Promise<LoadedSurfaceTextures>>()
  readonly pendingColor = new Map<string, Promise<Texture | undefined>>()
  readonly sources = new Map<string, Promise<Texture | undefined>>()
  private urlIds = new Map<string, number>()

  urlId(url: string) {
    let id = this.urlIds.get(url)
    if (id === undefined) {
      id = this.urlIds.size + 1
      this.urlIds.set(url, id)
    }
    return id
  }
}
const surfaceTextureCaches = new WeakMap<object, SurfaceTextureCache>()
function getSurfaceTextureCache(owner: object) {
  let cache = surfaceTextureCaches.get(owner)
  if (!cache) {
    cache = new SurfaceTextureCache()
    surfaceTextureCaches.set(owner, cache)
  }
  return cache
}
const sharedSurfaceTextureLoader = new TextureLoader()
// Fine detail can stream while an assigned colour map is already on screen.
// Keep those transfers out of the global model/scene loading gate.
const detailManager = new LoadingManager()
const detailImages = new TextureLoader(detailManager)
const detailBuffers = new FileLoader<ArrayBuffer>(detailManager).setResponseType('arraybuffer')
function isKtx2Url(url: string) {
  return !url.startsWith('data:') && url.toLowerCase().includes('.ktx2')
}
const emptySurfaceTextureRequest: SurfaceTextureRequest = {
  entriesToLoad: [],
  repeatX: 1,
  repeatY: 1,
  rotationRadians: 0,
  textureCacheKey: '__no-surface-material__',
}
const WALL_TEXTURE_MAX_SIZE = 1024
const engineActivityListeners = new Set<
  (activity: EngineActivityMessage) => void
>()
const ENGINE_LOG_LIMIT = 600
const WALL_RENDER_DEBUG_LIMIT = 300
const WALL_RENDER_DEBUG_ENABLED = false
const WALL_RENDER_DEBUG_SNAPSHOTS_ENABLED = false
const ENGINE_CONSOLE_LINE_LIMIT = 200
const engineLogEntries: EngineLogEntry[] = []
const engineLogListeners = new Set<(entry: EngineLogEntry) => void>()
const wallRenderDebugEntries: EngineLogEntry[] = []
const wallRenderDebugCurrentEntries = new Map<string, EngineLogEntry>()
const roomWallSurfacePlanDebugEntries = new Map<
  string,
  RoomWallSurfacePlanDebugEntry
>()
const roomSurfaceFaceDebugEntries = new Map<string, RoomSurfaceFaceDebugEntry[]>()
const wallFaceDebugEntries = new Map<string, WallFaceDebugEntry[]>()
const wallGeometryDebugEntries = new Map<string, WallGeometryDumpEntry>()
const footprintFaceDebugEntries = new Map<string, FootprintFaceDebugEntry[]>()
const footprintEdgeDebugEntries = new Map<string, FootprintEdgeDebugEntry[]>()
const ceilingSlabDebugEntries = new Map<string, CeilingSlabDebugEntry>()
const ceilingSlabEdgeDebugEntries = new Map<string, CeilingSlabEdgeDebugEntry[]>()
let engineLogSequence = 0

function setGltfKtx2Loader(
  loader: { setKTX2Loader: (ktx2Loader: never) => unknown },
  gl: WebGLRenderer,
) {
  loader.setKTX2Loader(getSharedKtx2Loader(gl) as never)
}
let surfaceTextureLoadsInFlight = 0
let sceneObjectDebugProvider: (() => SceneObjectDebugSummary) | null = null
let sceneRoleVisibilityController:
  | ((role: string, visible: boolean) => number)
  | null = null

declare global {
  interface Window {
    houseDesignerEngineLog?: HouseDesignerEngineLogApi
    houseDesignerWallRenderDebug?: HouseDesignerWallRenderDebugApi
    houseDesignerLastPickPng?: string
  }
}

function getEngineLogApi(): HouseDesignerEngineLogApi {
  return {
    clear: () => {
      engineLogEntries.length = 0
    },
    entries: engineLogEntries,
    recent: (count = 80) => engineLogEntries.slice(-count),
    table: (count = 80) => {
      console.table(engineLogEntries.slice(-count))
    },
  }
}

function getDebugDetailValue(detail: string | undefined, key: string) {
  return detail
    ?.split(' ')
    .find((part) => part.startsWith(`${key}=`))
    ?.slice(key.length + 1)
}

function getWallRenderRouteEntries(): WallRenderRouteDebugEntry[] {
  const routeEntries = new Map<string, WallRenderRouteDebugEntry>()
  const exclusionEntries = new Map<
    string,
    {
      kind?: WallKind
      reasons: string[]
    }
  >()

  Array.from(wallRenderDebugCurrentEntries.values()).forEach((entry) => {
    const floorId = getDebugDetailValue(entry.detail, 'floor')
    const wallId = getDebugDetailValue(entry.detail, 'wall')
    const wallIds =
      getDebugDetailValue(entry.detail, 'walls') ??
      getDebugDetailValue(entry.detail, 'sourceWalls')
    const route = entry.type.replace(/^wall-renderer:/, '')
    const addRouteEntry = (candidateWallId: string) => {
      routeEntries.set(`${floorId ?? ''}:${candidateWallId}`, {
        floorId,
        route,
        wallId: candidateWallId,
      })
    }

    if (wallId) {
      if (route === 'engine-excluded') {
        const snapshot =
          entry.snapshot
            ? JSON.parse(entry.snapshot) as {
                kind?: WallKind
                reasons?: string[]
              }
            : {}

        exclusionEntries.set(`${floorId ?? ''}:${wallId}`, {
          kind: snapshot.kind,
          reasons: snapshot.reasons ?? [],
        })
      } else {
        addRouteEntry(wallId)
      }

      return
    }

    if (wallIds) {
      wallIds.split(',').filter(Boolean).forEach(addRouteEntry)
    }
  })

  exclusionEntries.forEach((exclusion, key) => {
    const existingEntry = routeEntries.get(key)

    if (!existingEntry) {
      const [, wallId] = key.split(':')

      routeEntries.set(key, {
        engineExclusionReasons: exclusion.reasons,
        floorId: key.split(':')[0] || undefined,
        kind: exclusion.kind,
        route: 'not-rendered',
        wallId,
      })
      return
    }

    existingEntry.engineExclusionReasons = exclusion.reasons
    existingEntry.kind = exclusion.kind
  })

  return Array.from(routeEntries.values()).sort(
    (first, second) =>
      (first.floorId ?? '').localeCompare(second.floorId ?? '') ||
      first.wallId.localeCompare(second.wallId) ||
      first.route.localeCompare(second.route),
  )
}

function roundDebugMeters(value: number) {
  return Number(value.toFixed(3))
}

function roundDebugPoint(point: Point): [number, number] {
  return [roundDebugMeters(point.x), roundDebugMeters(point.y)]
}

function simplifyEndpointPlanForDebug(
  plan: ReturnType<typeof buildWallGeometryPlans>[number]['start'],
) {
  if (plan.type === 'side-attachment') {
    return {
      endpoint: plan.endpoint,
      sidePoints: plan.sidePoints.map((sidePoint) => ({
        distanceFromEndpoint: roundDebugMeters(sidePoint.distanceFromEndpoint),
        point: roundDebugPoint(sidePoint.point),
        side: sidePoint.side,
        type: sidePoint.type,
      })),
      targetDistance: roundDebugMeters(plan.targetDistance),
      targetWallId: plan.targetWallId,
      trimDistance: roundDebugMeters(plan.trimDistance),
      type: plan.type,
    }
  }

  if (plan.type === 'endpoint-join') {
    return {
      endpoint: plan.endpoint,
      joinNodeId: plan.joinNodeId,
      point: roundDebugPoint(plan.point),
      sidePlans: plan.sidePlans.map((sidePlan) => ({
        distanceFromEndpoint: roundDebugMeters(sidePlan.distanceFromEndpoint),
        point: roundDebugPoint(sidePlan.point),
        side: sidePlan.side,
        type: sidePlan.type,
      })),
      type: plan.type,
    }
  }

  return {
    endpoint: plan.endpoint,
    type: plan.type,
  }
}

function getFaceBoundsForDebug(
  vertices: Array<{ position: [number, number, number] }>,
) {
  const xs = vertices.map((vertex) => vertex.position[0])
  const ys = vertices.map((vertex) => vertex.position[1])
  const zs = vertices.map((vertex) => vertex.position[2])

  return {
    max: [
      roundDebugMeters(Math.max(...xs)),
      roundDebugMeters(Math.max(...ys)),
      roundDebugMeters(Math.max(...zs)),
    ] as [number, number, number],
    min: [
      roundDebugMeters(Math.min(...xs)),
      roundDebugMeters(Math.min(...ys)),
      roundDebugMeters(Math.min(...zs)),
    ] as [number, number, number],
  }
}

function getRoomTouchedWallIdsForDebug(
  room: DetectedRoom,
  renderedWalls: RenderedWall[],
) {
  const wallIds = new Set<string>()
  const edgeTolerance = 0.04

  room.polygon.forEach((start, index) => {
    const end = room.polygon[(index + 1) % room.polygon.length]
    const midpoint = {
      x: (start.x + end.x) / 2,
      y: (start.y + end.y) / 2,
    }

    renderedWalls.forEach((renderedWall) => {
      const polygon = getWallPolygon(renderedWall)
      const touchesWall = polygon.some((polygonStart, polygonIndex) => {
        const polygonEnd = polygon[(polygonIndex + 1) % polygon.length]

        return (
          getDistanceToSegment(midpoint, polygonStart, polygonEnd) <= edgeTolerance
        )
      })

      if (touchesWall) {
        wallIds.add(renderedWall.wall.id)
      }
    })
  })

  return Array.from(wallIds).sort()
}

function recordWallGeometryDump({
  faces,
  floorId,
  renderedWalls,
  rooms,
}: {
  faces: WallEngineFace[]
  floorId: string
  renderedWalls: RenderedWall[]
  rooms: DetectedRoom[]
}) {
  const walls = renderedWalls.map((renderedWall) => renderedWall.wall)
  const graph = buildWallGraph(walls)
  const plans = buildWallGeometryPlans(walls, { graph })

  wallGeometryDebugEntries.set(floorId, {
    faceCount: faces.length,
    faces: faces.map((face) => ({
      bounds: getFaceBoundsForDebug(face.vertices),
      faceId: face.faceId,
      kind: face.kind,
      materialSource: face.materialSource,
      pickSource: face.pickSource,
      wallId: face.wallId,
    })),
    floorId,
    graph: {
      crossings: graph.crossings.map((crossing) => ({
        id: crossing.id,
        leaderWallId: crossing.leaderWallId,
        point: roundDebugPoint(crossing.point),
        wallIds: crossing.wallIds,
      })),
      endpointNodes: graph.endpointNodes.map((node) => ({
        endpoints: node.endpoints,
        id: node.id,
        point: roundDebugPoint(node.point),
      })),
      sideAttachments: graph.sideAttachments.map((attachment) => ({
        attachedEndpoint: attachment.attachedEndpoint,
        id: attachment.id,
        point: roundDebugPoint(attachment.point),
        side: attachment.side,
        targetDistance: roundDebugMeters(attachment.targetDistance),
        targetWallId: attachment.targetWallId,
      })),
    },
    plans: plans.map((plan) => ({
      crossings: plan.crossings.map((crossing) => ({
        distance: roundDebugMeters(crossing.distance),
        leaderWallId: crossing.leaderWallId,
        role: crossing.role,
      })),
      end: simplifyEndpointPlanForDebug(plan.end),
      faces: plan.faces.map((face) => ({
        intervals: face.intervals.map((interval) => ({
          end: roundDebugMeters(interval.end),
          start: roundDebugMeters(interval.start),
        })),
        side: face.side,
      })),
      length: roundDebugMeters(plan.length),
      start: simplifyEndpointPlanForDebug(plan.start),
      wallId: plan.wallId,
    })),
    rooms: rooms.map((room) => ({
      area: roundDebugMeters(room.area),
      id: room.id,
      polygon: room.polygon.map(roundDebugPoint),
      signature: room.signature,
      touchedWallIds: getRoomTouchedWallIdsForDebug(room, renderedWalls),
    })),
    walls: renderedWalls.map((renderedWall) => ({
      end: roundDebugPoint(renderedWall.wall.end),
      endExtension: roundDebugMeters(renderedWall.endExtension),
      height: roundDebugMeters(renderedWall.wall.height),
      id: renderedWall.wall.id,
      kind: renderedWall.wall.kind,
      length: roundDebugMeters(
        Math.hypot(
          renderedWall.wall.end.x - renderedWall.wall.start.x,
          renderedWall.wall.end.y - renderedWall.wall.start.y,
        ),
      ),
      start: roundDebugPoint(renderedWall.wall.start),
      startExtension: roundDebugMeters(renderedWall.startExtension),
      thickness: roundDebugMeters(renderedWall.wall.thickness),
    })),
  })
}

function getWallGeometryDumpEntries(floorId?: string) {
  const entries = Array.from(wallGeometryDebugEntries.values())

  return floorId
    ? entries.filter((entry) => entry.floorId === floorId)
    : entries
}

function serializeRoomWallSurfacePlan(
  floorId: string,
  plan: RoomWallSurfacePlan,
): RoomWallSurfacePlanDebugEntry {
  return {
    floorId,
    gapCount: plan.gaps.length,
    gaps: plan.gaps.map((gap) => ({
      edgeIndex: gap.edgeIndex,
      end: roundDebugMeters(gap.edgeEndDistance),
      endPoint: [
        roundDebugMeters(gap.endPoint.x),
        roundDebugMeters(gap.endPoint.y),
      ],
      reason: gap.reason,
      start: roundDebugMeters(gap.edgeStartDistance),
      startPoint: [
        roundDebugMeters(gap.startPoint.x),
        roundDebugMeters(gap.startPoint.y),
      ],
    })),
    roomId: plan.room.id,
    roomSignature: plan.room.signature,
    segmentCount: plan.segments.length,
    segments: plan.segments.map((segment) => ({
      edgeIndex: segment.edgeIndex,
      end: roundDebugMeters(segment.edgeEndDistance),
      endPoint: [
        roundDebugMeters(segment.endPoint.x),
        roundDebugMeters(segment.endPoint.y),
      ],
      side: segment.side,
      start: roundDebugMeters(segment.edgeStartDistance),
      startPoint: [
        roundDebugMeters(segment.startPoint.x),
        roundDebugMeters(segment.startPoint.y),
      ],
      wallId: segment.wall.id,
    })),
  }
}

function recordRoomWallSurfacePlans(
  floorId: string,
  plans: RoomWallSurfacePlan[],
) {
  Array.from(roomWallSurfacePlanDebugEntries.keys())
    .filter((key) => key.startsWith(`${floorId}:`))
    .forEach((key) => {
      roomWallSurfacePlanDebugEntries.delete(key)
    })

  plans.forEach((plan) => {
    roomWallSurfacePlanDebugEntries.set(
      `${floorId}:${plan.room.signature}`,
      serializeRoomWallSurfacePlan(floorId, plan),
    )
  })
}

function serializeRoomSurfaceFace(
  floorId: string,
  face: ReturnType<typeof buildRoomSurfaceWallFaces>[number],
): RoomSurfaceFaceDebugEntry {
  const xs = face.vertices.map((vertex) => vertex.position[0])
  const ys = face.vertices.map((vertex) => vertex.position[2])
  const us = face.vertices.map((vertex) => vertex.uv[0])

  return {
    faceId: face.faceId,
    floorId,
    materialRole: face.materialSource.role,
    materialSide: face.materialSource.side,
    materialWallId: face.materialSource.wallId,
    maxX: roundDebugMeters(Math.max(...xs)),
    maxY: roundDebugMeters(Math.max(...ys)),
    minX: roundDebugMeters(Math.min(...xs)),
    minY: roundDebugMeters(Math.min(...ys)),
    pickSide: face.pickSource.side,
    pickWallId: face.pickSource.wallId,
    uvEnd: roundDebugMeters(Math.max(...us)),
    uvStart: roundDebugMeters(Math.min(...us)),
    wallId: face.wallId,
  }
}

function recordRoomSurfaceFaces(
  floorId: string,
  faces: ReturnType<typeof buildRoomSurfaceWallFaces>,
) {
  roomSurfaceFaceDebugEntries.set(
    floorId,
    faces
      .filter((face) => face.materialSource.role === 'room-surface')
      .map((face) => serializeRoomSurfaceFace(floorId, face)),
  )
}

function serializeWallFace(
  floorId: string,
  face: WallEngineFace,
): WallFaceDebugEntry {
  const xs = face.vertices.map((vertex) => vertex.position[0])
  const ys = face.vertices.map((vertex) => vertex.position[2])
  const us = face.vertices.map((vertex) => vertex.uv[0])

  return {
    faceId: face.faceId,
    floorId,
    kind: face.kind,
    materialRole: face.materialSource.role,
    materialSide: face.materialSource.side,
    materialWallId: face.materialSource.wallId,
    maxX: roundDebugMeters(Math.max(...xs)),
    maxY: roundDebugMeters(Math.max(...ys)),
    minX: roundDebugMeters(Math.min(...xs)),
    minY: roundDebugMeters(Math.min(...ys)),
    normalX: roundDebugMeters(face.normal[0]),
    normalY: roundDebugMeters(face.normal[1]),
    normalZ: roundDebugMeters(face.normal[2]),
    pickSide: face.pickSource.side,
    pickWallId: face.pickSource.wallId,
    uvEnd: roundDebugMeters(Math.max(...us)),
    uvStart: roundDebugMeters(Math.min(...us)),
    wallId: face.wallId,
  }
}

function recordWallFaces(floorId: string, faces: WallEngineFace[]) {
  wallFaceDebugEntries.set(
    floorId,
    faces.map((face) => serializeWallFace(floorId, face)),
  )
}

function getRoomWallSurfacePlanDebugEntries() {
  return Array.from(roomWallSurfacePlanDebugEntries.values()).sort(
    (first, second) =>
      first.floorId.localeCompare(second.floorId) ||
      first.roomId.localeCompare(second.roomId),
  )
}

function getRoomWallSurfacePlanSummaryEntries(): RoomWallSurfacePlanSummaryEntry[] {
  return getRoomWallSurfacePlanDebugEntries().map((entry) => ({
    cornerGaps: entry.gaps.filter((gap) => gap.reason === 'corner').length,
    duplicateGaps: entry.gaps.filter((gap) => gap.reason === 'duplicate').length,
    floorId: entry.floorId,
    roomId: entry.roomId,
    segmentCount: entry.segmentCount,
    unmatchedGaps: entry.gaps.filter((gap) => gap.reason === 'unmatched').length,
  }))
}

function getRoomSurfaceFaceDebugEntries() {
  return Array.from(roomSurfaceFaceDebugEntries.values())
    .flat()
    .sort(
      (first, second) =>
        first.floorId.localeCompare(second.floorId) ||
        first.pickWallId.localeCompare(second.pickWallId) ||
        (first.pickSide ?? 0) - (second.pickSide ?? 0) ||
        first.uvStart - second.uvStart ||
      first.faceId.localeCompare(second.faceId),
    )
}

function getWallFaceDebugEntries() {
  return Array.from(wallFaceDebugEntries.values())
    .flat()
    .sort(
      (first, second) =>
        first.floorId.localeCompare(second.floorId) ||
        first.wallId.localeCompare(second.wallId) ||
        first.kind.localeCompare(second.kind) ||
        first.uvStart - second.uvStart ||
        first.faceId.localeCompare(second.faceId),
    )
}

function getFootprintEdgeDebugEntries(floorId?: string) {
  return Array.from(footprintEdgeDebugEntries.values())
    .flat()
    .filter((entry) => !floorId || entry.floorId === floorId)
    .sort(
      (first, second) =>
        first.floorId.localeCompare(second.floorId) ||
        first.kind.localeCompare(second.kind) ||
        first.sourceWalls.localeCompare(second.sourceWalls) ||
        first.ringIndex - second.ringIndex ||
        first.edgeIndex - second.edgeIndex ||
        first.startX - second.startX ||
        first.startY - second.startY,
    )
}

function getFootprintFaceDebugEntries(floorId?: string) {
  return Array.from(footprintFaceDebugEntries.values())
    .flat()
    .filter((entry) => !floorId || entry.floorId === floorId)
    .sort(
      (first, second) =>
        first.floorId.localeCompare(second.floorId) ||
        first.kind.localeCompare(second.kind) ||
        first.minX - second.minX ||
        first.minZ - second.minZ ||
        first.start - second.start,
    )
}

function getRoomSurfaceFaceSummaryEntries(): RoomSurfaceFaceSummaryEntry[] {
  const summaries = new Map<string, RoomSurfaceFaceSummaryEntry>()

  getRoomSurfaceFaceDebugEntries().forEach((face) => {
    const key = [
      face.floorId,
      face.materialWallId,
      face.materialSide ?? 'body',
      face.materialRole ?? 'surface',
      face.pickWallId,
      face.pickSide ?? 'body',
    ].join(':')
    const existing = summaries.get(key)

    if (existing) {
      existing.faceCount += 1
      return
    }

    summaries.set(key, {
      faceCount: 1,
      floorId: face.floorId,
      materialRole: face.materialRole,
      materialSide: face.materialSide,
      materialWallId: face.materialWallId,
      pickSide: face.pickSide,
      pickWallId: face.pickWallId,
    })
  })

  return Array.from(summaries.values()).sort(
    (first, second) =>
      first.floorId.localeCompare(second.floorId) ||
      first.pickWallId.localeCompare(second.pickWallId) ||
      (first.pickSide ?? 0) - (second.pickSide ?? 0),
  )
}

function getRoomWallSurfacePlanProblemEntries(): RoomWallSurfacePlanProblemEntry[] {
  return getRoomWallSurfacePlanDebugEntries()
    .flatMap((entry) =>
      entry.gaps
        .filter((gap) => gap.reason === 'unmatched' || gap.reason === 'duplicate')
        .map((gap) => ({
          edgeIndex: gap.edgeIndex,
          end: gap.end,
          floorId: entry.floorId,
          reason: gap.reason,
          roomId: entry.roomId,
          start: gap.start,
        })),
    )
    .sort(
      (first, second) =>
        first.floorId.localeCompare(second.floorId) ||
        first.roomId.localeCompare(second.roomId) ||
        first.edgeIndex - second.edgeIndex ||
        first.start - second.start ||
        first.reason.localeCompare(second.reason),
    )
}

function segmentDebugLabel(
  segment: RoomWallSurfacePlanDebugEntry['segments'][number] | undefined,
) {
  return segment
    ? `${segment.wallId}:${segment.side} edge=${segment.edgeIndex} ${segment.start}-${segment.end}`
    : undefined
}

function findPreviousRoomPlanSegment(
  entry: RoomWallSurfacePlanDebugEntry,
  gap: RoomWallSurfacePlanDebugEntry['gaps'][number],
) {
  return (
    entry.segments
      .filter(
        (segment) =>
          segment.edgeIndex === gap.edgeIndex &&
          segment.end <= gap.start + 0.001,
      )
      .sort((first, second) => second.end - first.end)[0] ??
    entry.segments
      .filter((segment) => segment.edgeIndex < gap.edgeIndex)
      .sort(
        (first, second) =>
          second.edgeIndex - first.edgeIndex || second.end - first.end,
      )[0]
  )
}

function findNextRoomPlanSegment(
  entry: RoomWallSurfacePlanDebugEntry,
  gap: RoomWallSurfacePlanDebugEntry['gaps'][number],
) {
  return (
    entry.segments
      .filter(
        (segment) =>
          segment.edgeIndex === gap.edgeIndex &&
          segment.start >= gap.end - 0.001,
      )
      .sort((first, second) => first.start - second.start)[0] ??
    entry.segments
      .filter((segment) => segment.edgeIndex > gap.edgeIndex)
      .sort(
        (first, second) =>
          first.edgeIndex - second.edgeIndex || first.start - second.start,
      )[0]
  )
}

function getRoomWallSurfacePlanProblemDetailEntries(): RoomWallSurfacePlanProblemDetailEntry[] {
  return getRoomWallSurfacePlanDebugEntries()
    .flatMap((entry) =>
      entry.gaps
        .filter((gap) => gap.reason === 'unmatched' || gap.reason === 'duplicate')
        .map((gap) => ({
          edgeIndex: gap.edgeIndex,
          end: gap.end,
          endX: gap.endPoint[0],
          endY: gap.endPoint[1],
          floorId: entry.floorId,
          nextSegment: segmentDebugLabel(findNextRoomPlanSegment(entry, gap)),
          previousSegment: segmentDebugLabel(findPreviousRoomPlanSegment(entry, gap)),
          reason: gap.reason,
          roomId: entry.roomId,
          start: gap.start,
          startX: gap.startPoint[0],
          startY: gap.startPoint[1],
        })),
    )
    .sort(
      (first, second) =>
        first.floorId.localeCompare(second.floorId) ||
        first.roomId.localeCompare(second.roomId) ||
        first.edgeIndex - second.edgeIndex ||
        first.start - second.start ||
        first.reason.localeCompare(second.reason),
    )
}

function getWallRenderDebugApi(): HouseDesignerWallRenderDebugApi {
  return {
    clear: () => {
      wallRenderDebugEntries.length = 0
      wallRenderDebugCurrentEntries.clear()
      roomWallSurfacePlanDebugEntries.clear()
      roomSurfaceFaceDebugEntries.clear()
      wallFaceDebugEntries.clear()
      footprintFaceDebugEntries.clear()
      footprintEdgeDebugEntries.clear()
    },
    current: () => Array.from(wallRenderDebugCurrentEntries.values()),
    entries: wallRenderDebugEntries,
    footprintFaces: getFootprintFaceDebugEntries,
    footprintEdges: getFootprintEdgeDebugEntries,
    geometryDump: getWallGeometryDumpEntries,
    recent: (count = 80) => wallRenderDebugEntries.slice(-count),
    roomPlans: getRoomWallSurfacePlanDebugEntries,
    roomPlanProblemDetails: getRoomWallSurfacePlanProblemDetailEntries,
    roomPlanProblems: getRoomWallSurfacePlanProblemEntries,
    roomPlanSummary: getRoomWallSurfacePlanSummaryEntries,
    roomSurfaceFaces: getRoomSurfaceFaceDebugEntries,
    roomSurfaceFaceSummary: getRoomSurfaceFaceSummaryEntries,
    wallFaces: getWallFaceDebugEntries,
    routes: getWallRenderRouteEntries,
    sceneObjects: () => sceneObjectDebugProvider?.() ?? null,
    ceilingSlabs: () => Array.from(ceilingSlabDebugEntries.values()),
    ceilingSlabEdges: () =>
      Array.from(ceilingSlabEdgeDebugEntries.values()).flat(),
    summary: () =>
      Array.from(wallRenderDebugCurrentEntries.values()).map((entry) => ({
        detail: entry.detail,
        type: entry.type,
      })),
    tableCurrent: () => {
      console.table(Array.from(wallRenderDebugCurrentEntries.values()))
    },
    tableFootprintFaces: (floorId?: string) => {
      console.table(getFootprintFaceDebugEntries(floorId))
    },
    tableFootprintEdges: (floorId?: string) => {
      console.table(getFootprintEdgeDebugEntries(floorId))
    },
    tableGeometryDump: (floorId?: string) => {
      console.table(
        getWallGeometryDumpEntries(floorId).flatMap((entry) =>
          entry.walls.map((wall) => ({
            end: wall.end.join(','),
            endExtension: wall.endExtension,
            floorId: entry.floorId,
            graphCrossings: entry.graph.crossings.length,
            graphEndpoints: entry.graph.endpointNodes.length,
            graphSideAttachments: entry.graph.sideAttachments.length,
            id: wall.id,
            kind: wall.kind,
            length: wall.length,
            planEnd:
              entry.plans.find((plan) => plan.wallId === wall.id)?.end.type,
            planStart:
              entry.plans.find((plan) => plan.wallId === wall.id)?.start.type,
            start: wall.start.join(','),
            startExtension: wall.startExtension,
            thickness: wall.thickness,
          })),
        ),
      )
    },
    tableRoomSurfaceFaces: () => {
      console.table(getRoomSurfaceFaceDebugEntries())
    },
    tableRoomSurfaceFaceSummary: () => {
      console.table(getRoomSurfaceFaceSummaryEntries())
    },
    tableWallFaces: () => {
      console.table(getWallFaceDebugEntries())
    },
    tableRoomPlans: () => {
      console.table(getRoomWallSurfacePlanDebugEntries())
    },
    tableRoomPlanProblemDetails: () => {
      console.table(getRoomWallSurfacePlanProblemDetailEntries())
    },
    tableRoomPlanProblems: () => {
      console.table(getRoomWallSurfacePlanProblemEntries())
    },
    tableRoomPlanSummary: () => {
      console.table(getRoomWallSurfacePlanSummaryEntries())
    },
    tableRoutes: () => {
      console.table(getWallRenderRouteEntries())
    },
    tableSceneObjects: () => {
      const summary = sceneObjectDebugProvider?.()

      console.table(summary?.wallLikeMeshes ?? [])
      return summary
    },
    tableCeilingSlabs: () => {
      console.table(Array.from(ceilingSlabDebugEntries.values()))
    },
    tableCeilingSlabEdges: () => {
      console.table(Array.from(ceilingSlabEdgeDebugEntries.values()).flat())
    },
    setRoleVisible: (role, visible) =>
      sceneRoleVisibilityController?.(role, visible) ?? 0,
    table: (count = 80) => {
      console.table(wallRenderDebugEntries.slice(-count))
    },
  }
}

function ensureEngineLogApi() {
  if (typeof window === 'undefined') {
    return
  }

  if (!window.houseDesignerEngineLog) {
    window.houseDesignerEngineLog = getEngineLogApi()
  }

  if (
    !window.houseDesignerWallRenderDebug ||
    typeof window.houseDesignerWallRenderDebug.geometryDump !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.summary !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.tableGeometryDump !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.footprintFaces !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.tableFootprintFaces !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.footprintEdges !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.tableFootprintEdges !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.routes !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.roomSurfaceFaces !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.roomSurfaceFaceSummary !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.wallFaces !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.ceilingSlabs !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.ceilingSlabEdges !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.sceneObjects !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.tableRoomSurfaceFaces !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.tableRoomSurfaceFaceSummary !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.tableWallFaces !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.tableCeilingSlabs !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.tableCeilingSlabEdges !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.setRoleVisible !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.roomPlanProblemDetails !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.roomPlanProblems !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.tableRoomPlanProblemDetails !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.tableRoomPlanProblems !== 'function' ||
    typeof window.houseDesignerWallRenderDebug.tableSceneObjects !== 'function'
  ) {
    window.houseDesignerWallRenderDebug = getWallRenderDebugApi()
  }
}

function recordEngineLog(
  type: string,
  detail?: string,
  snapshot?: string,
) {
  const entry: EngineLogEntry = {
    detail,
    index: ++engineLogSequence,
    snapshot,
    timeMs: Math.round(performance.now()),
    type,
  }

  engineLogEntries.push(entry)

  if (engineLogEntries.length > ENGINE_LOG_LIMIT) {
    engineLogEntries.splice(0, engineLogEntries.length - ENGINE_LOG_LIMIT)
  }

  engineLogListeners.forEach((listener) => listener(entry))

  return entry
}

function subscribeEngineLog(listener: (entry: EngineLogEntry) => void) {
  engineLogListeners.add(listener)

  return () => {
    engineLogListeners.delete(listener)
  }
}

function formatEngineLogTime(timeMs: number) {
  return `${(timeMs / 1000).toFixed(1)}s`
}

function formatEngineConsoleLine(entry: EngineLogEntry) {
  const detail = entry.detail ? ` ${entry.detail}` : ''

  if (entry.type === 'renderer-stats') {
    return `[${formatEngineLogTime(entry.timeMs)}] renderer:${detail}`
  }

  if (entry.type === 'shader-programs-added') {
    return `[${formatEngineLogTime(entry.timeMs)}] shaders:${detail}`
  }

  if (entry.type === 'model-loaded') {
    return `[${formatEngineLogTime(entry.timeMs)}] model:${detail}`
  }

  if (entry.type === 'texture-loaded' || entry.type === 'texture-load-failed') {
    return `[${formatEngineLogTime(entry.timeMs)}] texture:${detail}`
  }

  if (entry.type === 'shader-warmup-start') {
    return `[${formatEngineLogTime(entry.timeMs)}] shaders: compiling scene`
  }

  if (entry.type === 'shader-warmup-complete') {
    return `[${formatEngineLogTime(entry.timeMs)}] shaders: scene ready`
  }

  if (entry.type === 'shader-warmup-timeout') {
    return `[${formatEngineLogTime(entry.timeMs)}] shaders: warmup timeout${detail}`
  }

  if (entry.type === 'activity') {
    return `[${formatEngineLogTime(entry.timeMs)}]${detail}`
  }

  return `[${formatEngineLogTime(entry.timeMs)}] ${entry.type}:${detail}`
}

function getAssetFileName(assetUrl: string) {
  // Embedded images have no filename. Parsing/splitting a multi-MB data URI
  // just to label a preparation event was measurable foreground work.
  if (assetUrl.startsWith('data:')) return assetUrl.startsWith('data:model/') ? 'Embedded model' : 'Embedded image'
  try {
    return new URL(assetUrl, window.location.href).pathname.split('/').pop() ??
      assetUrl
  } catch {
    return assetUrl.split(/[\\/]/).pop() ?? assetUrl
  }
}

function formatMeters(value: number) {
  return `${value.toFixed(value >= 10 ? 1 : 2)}m`
}

function formatDimensions(width: number, height: number, depth: number) {
  return `${formatMeters(width)} x ${formatMeters(height)} x ${formatMeters(depth)}`
}

function getPlacedPortalModelIds(floors: FloorLevel[]) {
  return Array.from(
    new Set(
      floors.flatMap((floor) =>
        (floor.models ?? [])
          .map((model) => model.modelId)
          .filter((modelId) => modelId.startsWith('portal-model-')),
      ),
    ),
  ).sort()
}

function getRegisteredPortalModelCount() {
  return Array.from(modelsById.keys()).filter((modelId) =>
    modelId.startsWith('portal-model-'),
  ).length
}

function recordWallRenderDebug(
  type: string,
  detail?: string,
  snapshot?: string,
) {
  if (!WALL_RENDER_DEBUG_ENABLED) {
    return null
  }

  ensureEngineLogApi()
  const entry = recordEngineLog(type, detail, snapshot)

  wallRenderDebugCurrentEntries.set(`${type}:${detail ?? ''}`, entry)
  wallRenderDebugEntries.push(entry)

  if (wallRenderDebugEntries.length > WALL_RENDER_DEBUG_LIMIT) {
    wallRenderDebugEntries.splice(
      0,
      wallRenderDebugEntries.length - WALL_RENDER_DEBUG_LIMIT,
    )
  }

  return entry
}

function emitEngineActivity(activity: EngineActivityMessage) {
  recordEngineLog('activity', activity.message)
  engineActivityListeners.forEach((listener) => listener(activity))
}

function subscribeEngineActivity(
  listener: (activity: EngineActivityMessage) => void,
) {
  engineActivityListeners.add(listener)

  return () => {
    engineActivityListeners.delete(listener)
  }
}

function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`
}

function getWallSurfaceTextureQuality(material: SurfaceMaterialProduct) {
  const detailedWallCategories = new Set<SurfaceMaterialProduct['category']>([
    'tile',
    'wall-covering',
  ])
  const detailedWallTypes = ['brick', 'wallpaper']
  const materialType = material.materialType?.toLowerCase() ?? ''

  return detailedWallCategories.has(material.category) ||
    detailedWallTypes.some((type) => materialType.includes(type))
    ? 'pbr'
    : 'base-only'
}

function getTextureImageSize(image: unknown) {
  if (
    image &&
    typeof image === 'object' &&
    'width' in image &&
    'height' in image &&
    typeof image.width === 'number' &&
    typeof image.height === 'number'
  ) {
    return {
      height: image.height,
      width: image.width,
    }
  }

  return null
}

function downscaleTextureImage(texture: Texture, maxSize: number | undefined) {
  if (!maxSize || typeof document === 'undefined') {
    return
  }

  // KTX2 payloads are GPU blocks (or typed pixels after transcoding), not
  // CanvasImageSource objects. drawImage throws and the loader then discards
  // the texture as a failed load. Keep their supplied mip chain instead.
  if (('isCompressedTexture' in texture && texture.isCompressedTexture) ||
      ('isDataTexture' in texture && texture.isDataTexture)) return

  const size = getTextureImageSize(texture.image)

  if (!size || Math.max(size.width, size.height) <= maxSize) {
    return
  }

  const scale = maxSize / Math.max(size.width, size.height)
  const canvas = document.createElement('canvas')

  canvas.width = Math.max(1, Math.round(size.width * scale))
  canvas.height = Math.max(1, Math.round(size.height * scale))
  canvas
    .getContext('2d')
    ?.drawImage(texture.image as CanvasImageSource, 0, 0, canvas.width, canvas.height)
  texture.image = canvas
}

function configureSurfaceTexture(
  texture: Texture,
  {
    isColorMap = false,
    maxSize,
    repeatX,
    repeatY,
    rotationRadians,
  }: {
    isColorMap?: boolean
    maxSize?: number
    repeatX: number
    repeatY: number
    rotationRadians: number
  },
) {
  downscaleTextureImage(texture, maxSize)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.repeat.set(repeatX, repeatY)
  texture.center.set(0.5, 0.5)
  texture.rotation = rotationRadians

  if (isColorMap) {
    texture.colorSpace = SRGBColorSpace
  }

  texture.needsUpdate = true
  return texture
}

function loadSurfaceTexture(
  textureUrl: string,
  {
    gl,
    backgroundDetail,
    invertRoughness,
    isColorMap,
    maxSize,
    repeatX,
    repeatY,
    rotationRadians,
  }: {
    gl?: WebGLRenderer
    backgroundDetail: boolean
    invertRoughness?: boolean
    isColorMap: boolean
    maxSize?: number
    repeatX: number
    repeatY: number
    rotationRadians: number
  },
) {
  return new Promise<Texture | undefined>((resolve) => {
    const isKtx2 = isKtx2Url(textureUrl)

    if (isKtx2 && !gl) {
      resolve(undefined)
      return
    }

    const fail = () => {
      recordEngineLog('texture-load-failed', getAssetFileName(textureUrl))
      resolve(undefined)
    }
    try {
      const loaded = (source: Texture) => {
        let texture: Texture = source
        if (invertRoughness) {
          try {
            texture = invertRoughnessTexture(source)
          } catch {
            fail()
            return
          }
        }
        texture.anisotropy = Math.max(1, Math.min(4, gl?.capabilities.getMaxAnisotropy() ?? 1))
        const configuredTexture = configureSurfaceTexture(texture, {
          isColorMap,
          maxSize,
          repeatX,
          repeatY,
          rotationRadians,
        })
        const size = getTextureImageSize(configuredTexture.image)
        const sizeDetail = size ? ` ${size.width}x${size.height}` : ''

        recordEngineLog(
          'texture-loaded',
          `${getAssetFileName(textureUrl)}${sizeDetail}`,
        )
        resolve(configuredTexture)
      }
      if (isKtx2 && gl) {
        const loader = getSharedKtx2Loader(gl)
        if (backgroundDetail) {
          detailBuffers.load(textureUrl, buffer => loader.parse(buffer, loaded, fail), undefined, fail)
        } else {
          loader.load(textureUrl, loaded, undefined, fail)
        }
      } else {
        (backgroundDetail ? detailImages : sharedSurfaceTextureLoader).load(textureUrl, loaded, undefined, fail)
      }
    } catch {
      fail()
    }
  })
}

type SurfaceMapping = Pick<SurfaceMaterialAssignment, 'textureScale' | 'textureRotation' | 'customColor'>
const defaultSurfaceMapping: SurfaceMapping = {}

function getSurfaceTextureRequest(
  cache: SurfaceTextureCache,
  material: SurfaceMaterialProduct,
  assignment: SurfaceMapping,
  textureQuality: SurfaceTextureQuality,
  repeatOverride?: { repeatX: number; repeatY: number },
): SurfaceTextureRequest {
  const {
    ambientOcclusionTextureUrl,
    baseColorTextureUrl,
    metalnessTextureUrl,
    normalTextureUrl,
    roughnessTextureUrl,
  } = material.pbr
  const textureScale = assignment.textureScale ?? 1
  const rotationRadians = (((assignment.textureRotation ?? 0) + (material.pbr.rotation ?? 0)) * Math.PI) / 180
  const { repeatX, repeatY } = repeatOverride ?? getTextureTileRepeat(material.pbr)
  const effectiveRepeatX = repeatX / textureScale
  const effectiveRepeatY = repeatY / textureScale
  const activeAmbientOcclusionTextureUrl =
    textureQuality === 'pbr' ? ambientOcclusionTextureUrl : undefined
  const activeMetalnessTextureUrl =
    textureQuality === 'pbr' ? metalnessTextureUrl : undefined
  const activeNormalTextureUrl =
    textureQuality === 'pbr' ? normalTextureUrl : undefined
  const activeRoughnessTextureUrl =
    textureQuality === 'pbr' ? roughnessTextureUrl : undefined
  const invertRoughness = Boolean(activeRoughnessTextureUrl && material.pbr.roughnessInvert)
  const maxTextureSize =
    textureQuality === 'base-only' ? WALL_TEXTURE_MAX_SIZE : undefined
  const textureEntries: SurfaceTextureEntry[] = [
    ['map', baseColorTextureUrl, true],
    ['normalMap', activeNormalTextureUrl, false],
    ['roughnessMap', activeRoughnessTextureUrl, false],
    ['metalnessMap', activeMetalnessTextureUrl, false],
    ['aoMap', activeAmbientOcclusionTextureUrl, false],
  ]
  const entriesToLoad = textureEntries.filter(
    (entry): entry is LoadedSurfaceTextureEntry => Boolean(entry[1]),
  )
  const textureCacheKey = [
    ...textureEntries.map(([, url]) => url ? cache.urlId(url) : 0),
    invertRoughness,
    effectiveRepeatX,
    effectiveRepeatY,
    maxTextureSize ?? '',
    rotationRadians,
  ].join('|')

  return {
    entriesToLoad,
    invertRoughness,
    maxTextureSize,
    repeatX: effectiveRepeatX,
    repeatY: effectiveRepeatY,
    rotationRadians,
    textureCacheKey,
  }
}

function getOrLoadSurfaceTextures(
  cache: SurfaceTextureCache,
  request: SurfaceTextureRequest,
  gl?: WebGLRenderer,
) {
  const cachedTextures = cache.textures.get(request.textureCacheKey)

  if (cachedTextures) {
    return Promise.resolve(cachedTextures)
  }

  const cachedTexturePromise = cache.pending.get(request.textureCacheKey)

  if (cachedTexturePromise) {
    return cachedTexturePromise
  }

  const hasColor = request.entriesToLoad.some(([key]) => key === 'map')
  const entries = request.entriesToLoad.map(([key, textureUrl, isColorMap]) => {
    const invertRoughness = key === 'roughnessMap' && !!request.invertRoughness
    const sourceKey = [cache.urlId(textureUrl), invertRoughness, isColorMap, request.maxTextureSize].join('|')
    let loading = cache.sources.get(sourceKey)
    if (!loading) {
      loading = loadSurfaceTexture(textureUrl, { gl, backgroundDetail: hasColor && key !== 'map', invertRoughness, isColorMap,
        maxSize: request.maxTextureSize, repeatX: 1, repeatY: 1, rotationRadians: 0 })
      cache.sources.set(sourceKey, loading)
      void loading.then(source => { if (!source) cache.sources.delete(sourceKey) })
    }
    // UV transforms belong to the assignment. Decoded pixels and their
    // WebGL upload can be shared across all the rooms using those pixels.
    const mapped = loading.then(source => {
      const texture = source?.clone()
      if (texture) {
        texture.repeat.set(request.repeatX, request.repeatY)
        texture.rotation = request.rotationRadians
      }
      return texture
    })
    if (key === 'map' && request.entriesToLoad.length > 1) cache.pendingColor.set(request.textureCacheKey, mapped)
    return mapped.then(texture => [key, texture] as const)
  })
  const texturePromise = Promise.all(entries).then((loadedTextureEntries) => {
    const nextTextures: LoadedSurfaceTextures = {}

    loadedTextureEntries.forEach(([key, texture]) => {
      if (texture) {
        nextTextures[key] = texture
      }
    })
    cache.textures.set(request.textureCacheKey, nextTextures)
    cache.pending.delete(request.textureCacheKey)
    cache.pendingColor.delete(request.textureCacheKey)
    return nextTextures
  })

  cache.pending.set(request.textureCacheKey, texturePromise)
  return texturePromise
}

function useSurfaceMaterialTextures(
  material: SurfaceMaterialProduct | undefined,
  assignment: SurfaceMapping | undefined,
  textureQuality: SurfaceTextureQuality,
  repeatOverride?: { repeatX: number; repeatY: number },
) {
  const { gl } = useThree()
  const cache = getSurfaceTextureCache(gl)
  const designMaterials = useContext(DesignMaterialContext)
  const textureRequest = useMemo(
    () =>
      (!basicSceneDiagnostic || opaqueMaterialDiagnostic) && material && assignment
        ? getSurfaceTextureRequest(
            cache,
            material,
            assignment,
            designMaterials || pbrMaterialDiagnostic ? 'pbr' : opaqueMaterialDiagnostic ? 'base-only' : textureQuality,
            repeatOverride,
          )
        : emptySurfaceTextureRequest,
    [
      assignment,
      cache,
      designMaterials,
      material,
      repeatOverride,
      textureQuality,
    ],
  )
  const [textureState, setTextureState] = useState<{
    key: string
    textures: LoadedSurfaceTextures
  }>(() => {
    const cachedTextures = cache.textures.get(textureRequest.textureCacheKey)

    if (cachedTextures) {
      return {
        key: textureRequest.textureCacheKey,
        textures: cachedTextures,
      }
    }

    if (textureRequest.entriesToLoad.length === 0) {
      return {
        key: textureRequest.textureCacheKey,
        textures: {},
      }
    }

    return { key: '', textures: {} }
  })

  useEffect(() => {
    let cancelled = false

    if (textureRequest.entriesToLoad.length === 0) {
      queueMicrotask(() => {
        if (!cancelled) {
          setTextureState({
            key: textureRequest.textureCacheKey,
            textures: {},
          })
        }
      })
      return
    }

    const cachedTextures = cache.textures.get(textureRequest.textureCacheKey)

    if (cachedTextures) {
      queueMicrotask(() => {
        if (!cancelled) {
          setTextureState({
            key: textureRequest.textureCacheKey,
            textures: cachedTextures,
          })
        }
      })
      return
    }

    const cachedTexturePromise = cache.pending.get(
      textureRequest.textureCacheKey,
    )
    const texturePromise = getOrLoadSurfaceTextures(cache, textureRequest, gl)
    cache.pendingColor.get(textureRequest.textureCacheKey)?.then(map => {
      if (map && !cancelled && !cache.textures.has(textureRequest.textureCacheKey)) {
        setTextureState({ key: textureRequest.textureCacheKey, textures: { map } })
      }
    })

    if (!cachedTexturePromise) {
      surfaceTextureLoadsInFlight += textureRequest.entriesToLoad.length
      emitEngineActivity({
        message: `Loading ${pluralize(surfaceTextureLoadsInFlight, 'texture')}...`,
      })
      texturePromise.finally(() => {
        surfaceTextureLoadsInFlight = Math.max(
          0,
          surfaceTextureLoadsInFlight - textureRequest.entriesToLoad.length,
        )

        if (surfaceTextureLoadsInFlight > 0) {
          emitEngineActivity({
            message: `Loading ${pluralize(surfaceTextureLoadsInFlight, 'texture')}...`,
          })
        }
      })
      cache.pending.set(textureRequest.textureCacheKey, texturePromise)
    }

    texturePromise.then((nextTextures) => {
      if (!cancelled) {
        setTextureState({
          key: textureRequest.textureCacheKey,
          textures: nextTextures,
        })
      }
    })

    return () => {
      cancelled = true
    }
  }, [
    cache,
    gl,
    textureRequest,
  ])

  // Assignment changes can reuse an already loaded texture set. Returning an
  // empty set until the effect commits briefly removes every map, inventing a
  // new untextured shader variant and delaying an otherwise cached finish.
  return cache.textures.get(textureRequest.textureCacheKey) ??
    (textureState.key === textureRequest.textureCacheKey ? textureState.textures : {})
}

const MaterialVariationVrContext = createContext(false)

function SurfaceMeshStandardMaterial({
  ceilingShade,
  attach,
  roomShading,
  depthWrite,
  material,
  assignment = defaultSurfaceMapping,
  groundShader,
  normalScale,
  openingPreview = false,
  polygonOffsetFactor,
  polygonOffsetUnits,
  repeatOverride,
  shadowSide = FrontSide,
  wallShadowReceiver = false,
  side,
  textureQuality = 'pbr',
  wireframe,
}: {
  ceilingShade?: { map: Texture; strength: RoomWallShading } | null
  attach?: string
  depthWrite?: boolean
  roomShading?: RoomWallShading | null
  material: SurfaceMaterialProduct
  assignment?: SurfaceMapping
  groundShader?: ReturnType<typeof withGroundShadowContrast>
  normalScale?: Vector2
  openingPreview?: boolean
  polygonOffsetFactor?: number
  polygonOffsetUnits?: number
  repeatOverride?: { repeatX: number; repeatY: number }
  shadowSide?: Side
  wallShadowReceiver?: boolean
  side?: Side
  textureQuality?: SurfaceTextureQuality
  wireframe: boolean
}) {
  const materialRef = useRef<MeshStandardMaterial>(null)
  const { scene, invalidate } = useThree()
  const textures = useSurfaceMaterialTextures(
    material,
    assignment,
    textureQuality,
    repeatOverride,
  )
  const baseColor = assignment.customColor ?? material.pbr.baseColor ?? '#e2e8f0'
  const effectiveNormalScale = useMemo(() => {
    const strength = material.pbr.normalStrength ?? 1
    return new Vector2((normalScale?.x ?? 1) * strength,
      (normalScale?.y ?? 1) * strength * (material.pbr.normalFlipY ? -1 : 1))
  }, [normalScale, material.pbr.normalStrength, material.pbr.normalFlipY])
  const isVr = useContext(MaterialVariationVrContext)
  const pbrEnvironment = useContext(PbrEnvironmentContext)
  const imageBasedLightingEnabled = material.pbr.imageBasedLighting === true
  const environmentMap = imageBasedLightingEnabled
    ? pbrEnvironment.map
    : null
  const environmentProps = imageBasedLightingEnabled
    ? {
        envMap: environmentMap,
        envMapIntensity: pbrEnvironment.intensity,
      }
    : {}
  const variationSettings = material.pbr.proceduralVariation
  const variationKey = isMaterialVariationActive(variationSettings, isVr)
    ? JSON.stringify(normalizeMaterialVariation(variationSettings))
    : ''
  const surfaceMaterialShader = useMemo(
    () => {
      const finish = withRoomWallShading(createSurfaceFinishShader(variationKey, imageBasedLightingEnabled, wallShadowReceiver), roomShading)
      if (ceilingShade) return withCeilingShading(finish, ceilingShade.strength)
      if (!groundShader) return finish
      return {
        customProgramCacheKey: () => (finish.customProgramCacheKey?.() ?? '') + groundShader.customProgramCacheKey(),
        onBeforeCompile: (shader, renderer) => {
          finish.onBeforeCompile?.(shader, renderer)
          groundShader.onBeforeCompile(shader, renderer)
        },
      } satisfies Pick<Material, 'onBeforeCompile' | 'customProgramCacheKey'>
    },
    [imageBasedLightingEnabled, variationKey, wallShadowReceiver, groundShader, roomShading, ceilingShade],
  )
  useLayoutEffect(() => {
    // Maps arrive asynchronously after an untextured shader may have compiled.
    // Assigning a Three material's map alone does not rebuild that shader.
    if (materialRef.current) {
      // Reordering batched meshes reapplies JSX properties to their subtree.
      // Keep shader hooks out of those properties so GI/White mode and room
      // lighting wrappers survive reattachment as well as finish updates.
      updateSurfaceMaterialShader(materialRef.current, surfaceMaterialShader)
      if (openingPreview) applyWallOpeningPreviewShader(materialRef.current, scene)
      materialRef.current.needsUpdate = true
      scene.userData.vxgiFinishRevision = (scene.userData.vxgiFinishRevision ?? 0) + 1
      // Hold the prepared view before this new finish can reach a display draw.
      // The cooperative lighting scans must attach all hooks first; otherwise
      // Three reflects an unprepared temporary shader synchronously here.
      requestShaderWarmup(scene)
      invalidate()
    }
  }, [scene, invalidate, openingPreview, textures.map, textures.normalMap, textures.roughnessMap,
    textures.metalnessMap, textures.aoMap, variationKey,
    environmentMap, surfaceMaterialShader])
  useLayoutEffect(() => {
    // A colour texture can arrive after the geometry preview was copied. Its
    // appearance must update even while the final lighting shaders prepare.
    scene.userData.viewportMaterialRevision = (scene.userData.viewportMaterialRevision ?? 0) + 1
    invalidate()
  }, [scene, invalidate, textures.map])

  return (
    <meshStandardMaterial
      // Remount when the mode/settings change, including XR entry/exit, so
      // disabled materials use the ordinary shader with no variation work.
      key={`${variationKey || 'standard'}-${
        imageBasedLightingEnabled ? 'ibl-reflections-v1' : 'direct-lighting-v1'
      }`}
      ref={materialRef}
      {...environmentProps}
      attach={attach}
      aoMap={textures.aoMap ?? null}
      lightMap={ceilingShade?.map ?? null}
      lightMapIntensity={ceilingShade ? 0 : 1}
      color={baseColor}
      depthWrite={depthWrite}
      map={textures.map ?? null}
      metalness={material.pbr.metalness ?? 0}
      metalnessMap={textures.metalnessMap ?? null}
      normalMap={textures.normalMap ?? null}
      normalScale={effectiveNormalScale}
      polygonOffset={
        polygonOffsetFactor !== undefined || polygonOffsetUnits !== undefined
      }
      polygonOffsetFactor={polygonOffsetFactor}
      polygonOffsetUnits={polygonOffsetUnits}
      roughness={material.pbr.roughness ?? 0.7}
      roughnessMap={textures.roughnessMap ?? null}
      shadowSide={shadowSide}
      side={side}
      wireframe={wireframe}
    />
  )
}

function getSurfaceRepeatForDimensions(
  material: SurfaceMaterialProduct,
  width: number,
  height: number,
) {
  const realWorldWidth = material.pbr.realWorldWidthMeters
  const realWorldHeight = material.pbr.realWorldHeightMeters

  if (!realWorldWidth && !realWorldHeight) {
    return undefined
  }

  return getTextureTileRepeat(material.pbr, realWorldWidth ? width : 1, realWorldHeight ? height : 1)
}

function SceneResourcePreloader({
  floors,
  modelAssetVersion,
  onPendingChange,
  renderedFloors,
  surfaceAssignments,
}: {
  floors: FloorLevel[]
  modelAssetVersion: number
  onPendingChange: (isPending: boolean) => void
  renderedFloors: RenderedFloorData[]
  surfaceAssignments: SurfaceMaterialAssignment[]
}) {
  const { gl } = useThree()
  const cache = getSurfaceTextureCache(gl)
  const designMaterials = useContext(DesignMaterialContext)

  useEffect(() => {
    const modelUrls = new Set(
      floors.flatMap((floor) =>
        (floor.models ?? []).flatMap((model) => {
          const sourceUrl = modelsById.get(model.modelId)?.sourceUrl

          return sourceUrl ? [getModelAssetUrl(sourceUrl, modelAssetVersion)] : []
        }),
      ),
    )

    modelUrls.forEach((sourceUrl) => {
      useGLTF.preload(sourceUrl, true, true, (loader) => {
        setGltfKtx2Loader(loader, gl)
      })
    })
  }, [floors, gl, modelAssetVersion])

  useEffect(() => {
    const textureRequests = new Map<string, SurfaceTextureRequest>()
    const addRequest = (
      assignment: SurfaceMaterialAssignment,
      material: SurfaceMaterialProduct | undefined,
      {
        repeatOverride,
        textureQuality,
      }: {
        repeatOverride?: { repeatX: number; repeatY: number }
        textureQuality: SurfaceTextureQuality
      },
    ) => {
      if (!material) {
        return
      }

      const request = getSurfaceTextureRequest(
        cache,
        material,
        assignment,
        designMaterials ? 'pbr' : textureQuality,
        repeatOverride,
      )

      if (
        request.entriesToLoad.length > 0 &&
        !cache.textures.has(request.textureCacheKey)
      ) {
        textureRequests.set(request.textureCacheKey, request)
      }
    }

    surfaceAssignments.forEach((assignment) => {
      const material = surfaceMaterialsById.get(assignment.materialId)

      if (!material) {
        return
      }

      if (
        assignment.target.type === 'wall-face' ||
        assignment.target.type === 'wall-surface-fragment'
      ) {
        addRequest(assignment, material, {
          textureQuality: getWallSurfaceTextureQuality(material),
        })
        return
      }

      if (
        assignment.target.type === 'room-floor' ||
        assignment.target.type === 'ceiling' ||
        assignment.target.type === 'portal-floor' ||
        assignment.target.type === 'roof'
      ) {
        addRequest(assignment, material, {
          textureQuality: 'pbr',
        })
        return
      }

      if (assignment.target.type === 'floor-slab-edge') {
        const floorSlabEdgeTarget = assignment.target

        addRequest(assignment, material, {
          textureQuality: getWallSurfaceTextureQuality(material),
        })

        const renderedFloor = renderedFloors.find(
          ({ floor }) => floor.id === floorSlabEdgeTarget.floorId,
        )

        if (!renderedFloor) {
          return
        }

        const upperFloor = renderedFloors
          .map(({ floor }) => floor)
          .filter((floor) => floor.elevation > renderedFloor.floor.elevation)
          .sort((first, second) => first.elevation - second.elevation)[0]
        const slabFootprints = getCeilingSlabFootprints(upperFloor ?? null)

        slabFootprints.forEach((footprint) => {
          footprint.forEach((point, pointIndex) => {
            const nextPoint = footprint[(pointIndex + 1) % footprint.length]
            const length = Math.hypot(nextPoint.x - point.x, nextPoint.y - point.y)

            addRequest(assignment, material, {
              repeatOverride: getSurfaceRepeatForDimensions(
                material,
                length,
                renderedFloor.floor.slabThickness,
              ),
              textureQuality: getWallSurfaceTextureQuality(material),
            })
          })
        })
      }
    })

    renderedFloors.forEach((renderedFloor) => {
      ;(renderedFloor.floor.roofs ?? []).forEach((roof) => {
        const renderRoof = getRoofWithExternalWallSupportExtents(
          roof,
          renderedFloor.floor.walls,
        )

        renderedFloor.renderedWalls.forEach((renderedWall) => {
          const roomExteriorSide = getExteriorWallSide(
            renderedWall.wall,
            renderedFloor.rooms,
          )
          const infillRole = getRoofInfillWallRole(renderRoof, renderedWall.wall)
          if (!infillRole) return
          const exteriorSide = infillRole === 'gable'
            ? getWallSideAwayFromRoof(renderRoof, renderedWall.wall)
            : roomExteriorSide

          const assignment = getRoofInfillMaterialAssignment(
            surfaceAssignments,
            renderedWall.wall,
            exteriorSide,
          )
          const material = assignment
            ? surfaceMaterialsById.get(assignment.materialId)
            : undefined

          if (!assignment || !material) {
            return
          }

          addRequest(assignment, material, {
            textureQuality: getWallSurfaceTextureQuality(material),
          })
        })
      })
    })

    const uncachedRequests = [...textureRequests.values()]
    const textureCount = uncachedRequests.reduce(
      (count, request) => count + request.entriesToLoad.length,
      0,
    )

    if (textureCount === 0) {
      onPendingChange(false)
      return
    }

    let cancelled = false
    onPendingChange(true)
    emitEngineActivity({
      message: `Preloading ${pluralize(textureCount, 'texture')}...`,
      minimumVisibleMs: 1400,
    })
    Promise.all(
      uncachedRequests.map(request => {
        const complete = getOrLoadSurfaceTextures(cache, request, gl)
        return (designMaterials && cache.pendingColor.get(request.textureCacheKey)) || complete
      }),
    )
      .catch((error) => {
        recordEngineLog(
          'texture-preload-failed',
          error instanceof Error ? error.message : String(error),
        )
      })
      .finally(() => {
        if (cancelled) {
          return
        }

        onPendingChange(false)
        emitEngineActivity({
          message: 'Scene textures ready',
          minimumVisibleMs: 900,
        })
      })

    return () => {
      cancelled = true
      onPendingChange(false)
    }
  }, [cache, designMaterials, floors, gl, onPendingChange, renderedFloors, surfaceAssignments])

  return null
}

const WallMesh = memo(function WallMesh({
  castsShadow,
  elevation,
  floorId,
  isActive,
  onRegisterPickTarget,
  renderedWall,
  selectedWallId,
  selectedSurface,
  surfaceAssignments,
  wallBodyOccluders,
  wireframe,
}: {
  castsShadow: boolean
  elevation: number
  floorId: string
  isActive: boolean
  onRegisterPickTarget: (target: PickTarget) => () => void
  renderedWall: RenderedWall
  selectedWallId: string | null
  selectedSurface: SelectableSurface | null
  surfaceAssignments: SurfaceMaterialAssignment[]
  wallBodyOccluders: WallBodyOccluder[]
  wireframe: boolean
}) {
  const { wall, startExtension, endExtension } = renderedWall
  const dx = wall.end.x - wall.start.x
  const dz = wall.end.y - wall.start.y
  const length = Math.hypot(dx, dz)
  const renderedLength = Math.max(0.01, length + startExtension + endExtension)
  const unitX = length === 0 ? 0 : dx / length
  const unitZ = length === 0 ? 0 : dz / length
  const centerX =
    (wall.start.x + wall.end.x) / 2 + unitX * ((endExtension - startExtension) / 2)
  const centerZ =
    (wall.start.y + wall.end.y) / 2 + unitZ * ((endExtension - startExtension) / 2)
  const rotationY = -Math.atan2(dz, dx)
  const openings = (wall.openings ?? [])
    .map((opening) => {
      const center = startExtension + opening.center
      const left = Math.max(0, center - opening.width / 2)
      const right = Math.min(renderedLength, center + opening.width / 2)
      const bottom = Math.max(0, Math.min(wall.height, opening.bottom))
      const top = Math.max(bottom, Math.min(wall.height, opening.bottom + opening.height))

      return right > left && top > bottom
        ? {
            bottom,
            left,
            right,
            top,
          }
        : null
    })
    .filter(
      (
        opening,
      ): opening is { bottom: number; left: number; right: number; top: number } =>
        Boolean(opening),
    )
  const wallMaterialAssignments = getWallMaterialAssignments(
    surfaceAssignments,
    wall.id,
  )
  useEffect(() => {
    if (!WALL_RENDER_DEBUG_ENABLED) {
      return
    }

    recordWallRenderDebug(
      'wall-renderer:legacy-wall',
      `floor=${floorId} wall=${wall.id}`,
      JSON.stringify({
        center: [Number(centerX.toFixed(3)), Number(centerZ.toFixed(3))],
        end: [
          Number(wall.end.x.toFixed(3)),
          Number(wall.end.y.toFixed(3)),
        ],
        endExtension: Number(endExtension.toFixed(3)),
        kind: wall.kind,
        openings: openings.length,
        renderedLength: Number(renderedLength.toFixed(3)),
        start: [
          Number(wall.start.x.toFixed(3)),
          Number(wall.start.y.toFixed(3)),
        ],
        startExtension: Number(startExtension.toFixed(3)),
      }),
    )
  }, [
    centerX,
    centerZ,
    endExtension,
    floorId,
    openings.length,
    renderedLength,
    startExtension,
    wall.end.x,
    wall.end.y,
    wall.id,
    wall.kind,
    wall.start.x,
    wall.start.y,
  ])
  const getCapMaterialReference = (
    distanceAlongWall: number,
    capDirection: Point,
    height: number,
  ) => {
    const capPoint = getRenderedWallLocalPoint(renderedWall, distanceAlongWall)
    const adjoiningWall = wallBodyOccluders
      .filter((occluder) => occluder.wallId !== wall.id)
      .map((occluder) => {
        const inside = isPointInsideOrOnPolygon(capPoint, occluder.polygon)
        const boundaryDistance = getDistanceToPolygonBoundary(
          capPoint,
          occluder.polygon,
        )
        const touchTolerance = Math.max(
          0.03,
          Math.min(wall.thickness, occluder.renderedWall.wall.thickness) * 0.35,
        )

        return {
          boundaryDistance,
          inside,
          occluder,
          touches: inside || boundaryDistance <= touchTolerance,
        }
      })
      .filter((candidate) => candidate.touches)
      .sort(
        (first, second) =>
          Number(second.inside) - Number(first.inside) ||
          first.boundaryDistance - second.boundaryDistance ||
          first.occluder.wallId.localeCompare(second.occluder.wallId),
      )[0]?.occluder

    if (!adjoiningWall) {
      return undefined
    }

    const adjoiningSide = getWallSideFacingDirection(
      adjoiningWall.renderedWall,
      capDirection,
    )

    return {
      assignment: getWallFaceMaterialAssignmentForSide(
        getWallMaterialAssignments(surfaceAssignments, adjoiningWall.wallId),
        adjoiningSide,
        height,
      ),
      uvProjector: {
        renderedWall: adjoiningWall.renderedWall,
      },
    }
  }
  const activeWallSegments = (() => {
    const tolerance = 0.001
    const occlusionBreaks = getWallBodyOcclusionBreaks(
      renderedWall,
      renderedLength,
      wallBodyOccluders,
    )
    const isOcclusionBreak = (position: number) =>
      occlusionBreaks.some(
        (occlusionBreak) => Math.abs(occlusionBreak - position) <= tolerance,
      )
    const xBreaks = [
      0,
      renderedLength,
      ...occlusionBreaks,
      ...openings.flatMap((opening) => [opening.left, opening.right]),
    ]
      .filter((position) => position >= 0 && position <= renderedLength)
      .sort((firstPosition, secondPosition) => firstPosition - secondPosition)
    const uniqueBreaks = xBreaks.filter(
      (position, index) => index === 0 || Math.abs(position - xBreaks[index - 1]) > 0.001,
    )
    const yBreaks = [
      0,
      wall.height,
      ...openings.flatMap((opening) => [opening.bottom, opening.top]),
      ...wallMaterialAssignments.flatMap((assignment) => {
        const coverageHeight = assignment.coverageHeight ?? wall.height

        return coverageHeight > tolerance && coverageHeight < wall.height - tolerance
          ? [coverageHeight]
          : []
      }),
    ]
      .filter((position) => position >= 0 && position <= wall.height)
      .sort((firstPosition, secondPosition) => firstPosition - secondPosition)
    const uniqueYBreaks = yBreaks.filter(
      (position, index) =>
        index === 0 || Math.abs(position - yBreaks[index - 1]) > tolerance,
    )
    const overlaps = (
      firstStart: number,
      firstEnd: number,
      secondStart: number,
      secondEnd: number,
    ) => firstStart < secondEnd - tolerance && firstEnd > secondStart + tolerance
    const equals = (first: number, second: number) =>
      Math.abs(first - second) <= tolerance

    return uniqueBreaks.slice(0, -1).flatMap((start, xIndex) => {
      const end = uniqueBreaks[xIndex + 1]
      const segmentLength = end - start

      if (segmentLength <= 0.001) {
        return []
      }

      const midpoint = (start + end) / 2

      if (isWallSegmentOccluded(renderedWall, midpoint, wallBodyOccluders)) {
        return []
      }

      const skipLeftEndCap =
        start > tolerance &&
        (isOcclusionBreak(start) ||
          isWallSegmentOccluded(
            renderedWall,
            Math.max(0, start - tolerance * 2),
            wallBodyOccluders,
          ))
      const skipRightEndCap =
        end < renderedLength - tolerance &&
        (isOcclusionBreak(end) ||
          isWallSegmentOccluded(
            renderedWall,
            Math.min(renderedLength, end + tolerance * 2),
            wallBodyOccluders,
          ))
      const leftCapReference = getCapMaterialReference(start, {
        x: -unitX,
        y: -unitZ,
      }, wall.height)
      const rightCapReference = getCapMaterialReference(end, {
        x: unitX,
        y: unitZ,
      }, wall.height)

      return uniqueYBreaks.slice(0, -1).flatMap((bottom, yIndex) => {
        const top = uniqueYBreaks[yIndex + 1]
        const segmentHeight = top - bottom

        if (segmentHeight <= tolerance) {
          return []
        }

        const verticalMidpoint = (bottom + top) / 2
        const segmentTop = bottom + segmentHeight
        const isOpeningVoid = openings.some(
          (opening) =>
            midpoint > opening.left + tolerance &&
            midpoint < opening.right - tolerance &&
            verticalMidpoint > opening.bottom + tolerance &&
            verticalMidpoint < opening.top - tolerance,
        )

        if (isOpeningVoid) {
          return []
        }

        return [
          {
            center: midpoint,
            height: segmentHeight,
            leftCapAssignment:
              leftCapReference?.assignment &&
              (leftCapReference.assignment.coverageHeight ?? wall.height) >=
                segmentTop - tolerance
                ? leftCapReference.assignment
                : undefined,
            leftCapUvProjector: leftCapReference?.uvProjector,
            length: segmentLength,
            rightCapAssignment:
              rightCapReference?.assignment &&
              (rightCapReference.assignment.coverageHeight ?? wall.height) >=
                segmentTop - tolerance
                ? rightCapReference.assignment
                : undefined,
            rightCapUvProjector: rightCapReference?.uvProjector,
            revealBottom: openings.some(
              (opening) =>
                equals(top, opening.bottom) &&
                overlaps(start, end, opening.left, opening.right),
            ),
            revealLeft: openings.some(
              (opening) =>
                equals(start, opening.right) &&
                overlaps(bottom, top, opening.bottom, opening.top),
            ),
            revealRight: openings.some(
              (opening) =>
                equals(end, opening.left) &&
                overlaps(bottom, top, opening.bottom, opening.top),
            ),
            skipLeftEndCap,
            skipRightEndCap,
            revealTop: openings.some(
              (opening) =>
                equals(bottom, opening.top) &&
                overlaps(start, end, opening.left, opening.right),
            ),
            y: bottom + segmentHeight / 2,
          },
        ]
      })
    })
  })()
  const visibleWallSegments: WallRenderSegment[] =
    activeWallSegments.length > 0
      ? activeWallSegments
      : [
          {
            center: renderedLength / 2,
            height: wall.height,
            length: renderedLength,
            revealBottom: false,
            revealLeft: false,
            revealRight: false,
            revealTop: false,
            skipLeftEndCap: false,
            skipRightEndCap: false,
            y: wall.height / 2,
          },
        ]
  return (
    <>
      <group
        position={[centerX, elevation + wall.height / 2, centerZ]}
        rotation={[0, rotationY, 0]}
        renderOrder={isActive ? 2 : 1}
      >
        {isActive ? (
          <>
            {visibleWallSegments.map((segment, index) => (
              <WallSegmentMesh
                key={index}
                castsShadow={castsShadow}
                centerX={centerX}
                centerZ={centerZ}
                floorId={floorId}
                onRegisterPickTarget={onRegisterPickTarget}
                renderedLength={renderedLength}
                rotationY={rotationY}
                selectedWallId={selectedWallId}
                selectedSurface={selectedSurface}
                segment={segment}
                verticalUvOffset={elevation}
                wall={wall}
                wallId={wall.id}
                wallMaterialAssignments={wallMaterialAssignments}
                wallHeight={wall.height}
                wallKind={wall.kind}
                wallThickness={wall.thickness}
                wireframe={wireframe}
              />
            ))}
          </>
        ) : (
          <mesh castShadow={castsShadow} receiveShadow={castsShadow}>
            <boxGeometry args={[renderedLength, wall.height, wall.thickness]} />
            <meshBasicMaterial
              color="#94a3b8"
              depthWrite={false}
              opacity={0.015}
              polygonOffset
              polygonOffsetFactor={1}
              polygonOffsetUnits={1}
              transparent
              wireframe={wireframe}
            />
            <Edges color="#64748b" threshold={15} />
          </mesh>
        )}
      </group>
    </>
  )
})

function getDistanceToSegment(point: Point, segmentStart: Point, segmentEnd: Point) {
  const dx = segmentEnd.x - segmentStart.x
  const dy = segmentEnd.y - segmentStart.y
  const lengthSquared = dx * dx + dy * dy

  if (lengthSquared === 0) {
    return Math.hypot(point.x - segmentStart.x, point.y - segmentStart.y)
  }

  const t = Math.max(
    0,
    Math.min(
      1,
      ((point.x - segmentStart.x) * dx + (point.y - segmentStart.y) * dy) /
        lengthSquared,
    ),
  )
  const projection = {
    x: segmentStart.x + dx * t,
    y: segmentStart.y + dy * t,
  }

  return Math.hypot(point.x - projection.x, point.y - projection.y)
}

function getPointAtSegmentDistance(start: Point, unit: Point, distance: number) {
  return {
    x: start.x + unit.x * distance,
    y: start.y + unit.y * distance,
  }
}

function getDistanceAlongSegment(start: Point, unit: Point, point: Point) {
  return (point.x - start.x) * unit.x + (point.y - start.y) * unit.y
}

function getProjectedModelOffsetOnWall(model: PlacedModel, wall: Wall) {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const lengthSquared = dx * dx + dy * dy

  if (lengthSquared <= 0.000001) {
    return 0
  }

  const t = Math.max(
    0,
    Math.min(
      1,
      ((model.position.x - wall.start.x) * dx +
        (model.position.y - wall.start.y) * dy) /
        lengthSquared,
    ),
  )

  return Math.sqrt(lengthSquared) * t
}

function getDoorwayClipIntervalsForSkirtingSegment(
  segmentStart: Point,
  segmentEnd: Point,
  renderedWalls: RenderedWall[],
  models: PlacedModel[],
  skirtingHeight: number,
) {
  const segmentDx = segmentEnd.x - segmentStart.x
  const segmentDy = segmentEnd.y - segmentStart.y
  const segmentLength = Math.hypot(segmentDx, segmentDy)

  if (segmentLength < SKIRTING_MIN_SEGMENT_METERS) {
    return []
  }

  const segmentUnit = {
    x: segmentDx / segmentLength,
    y: segmentDy / segmentLength,
  }
  const getProjectedInterval = (
    wall: Wall,
    centerDistance: number,
    width: number,
  ) => {
    const wallLength = Math.hypot(
      wall.end.x - wall.start.x,
      wall.end.y - wall.start.y,
    )

    if (wallLength < SKIRTING_MIN_SEGMENT_METERS) {
      return null
    }

    const wallUnit = {
      x: (wall.end.x - wall.start.x) / wallLength,
      y: (wall.end.y - wall.start.y) / wallLength,
    }
    const parallel = Math.abs(
      wallUnit.x * segmentUnit.x + wallUnit.y * segmentUnit.y,
    )

    if (parallel < 0.94) {
      return null
    }

    const centerPoint = getPointAtSegmentDistance(
      wall.start,
      wallUnit,
      centerDistance,
    )
    const maxDistanceFromWallFace =
      wall.thickness / 2 + SKIRTING_DOOR_PROJECTION_TOLERANCE_METERS

    if (
      getDistanceToSegment(centerPoint, segmentStart, segmentEnd) >
      maxDistanceFromWallFace
    ) {
      return null
    }

    const openingStart = getPointAtSegmentDistance(
      wall.start,
      wallUnit,
      centerDistance - width / 2 - SKIRTING_OPENING_EDGE_CLEARANCE_METERS,
    )
    const openingEnd = getPointAtSegmentDistance(
      wall.start,
      wallUnit,
      centerDistance + width / 2 + SKIRTING_OPENING_EDGE_CLEARANCE_METERS,
    )
    const firstDistance = getDistanceAlongSegment(
      segmentStart,
      segmentUnit,
      openingStart,
    )
    const secondDistance = getDistanceAlongSegment(
      segmentStart,
      segmentUnit,
      openingEnd,
    )

    return {
      end: Math.min(segmentLength, Math.max(firstDistance, secondDistance)),
      start: Math.max(0, Math.min(firstDistance, secondDistance)),
    }
  }
  const openingIntervals = renderedWalls.flatMap((renderedWall) =>
    (renderedWall.wall.openings ?? []).flatMap((opening) => {
      if (
        opening.bottom > SKIRTING_OPENING_FLOOR_TOLERANCE_METERS ||
        opening.height <= skirtingHeight
      ) {
        return []
      }

      const interval = getProjectedInterval(
        renderedWall.wall,
        opening.center,
        opening.width,
      )

      return interval ? [interval] : []
    }),
  )
  const modelIntervals = models.flatMap((model) => {
    const definition = modelsById.get(model.modelId)

    if (!definition?.wallMount || definition.wallMount === 'window') {
      return []
    }

    const renderedWall = renderedWalls.find(
      (candidateWall) =>
        candidateWall.wall.id === model.wallAttachment?.wallId,
    )

    if (!renderedWall || !model.wallAttachment) {
      return []
    }

    const scale = model.scale ?? 1
    const widthScale = model.widthScale ?? 1
    const width = Math.max(
      (definition.openingWidth ?? definition.width) * scale * widthScale,
      0.3,
    )
    const interval = getProjectedInterval(
      renderedWall.wall,
      getProjectedModelOffsetOnWall(model, renderedWall.wall) +
        (definition.openingCenterOffset ?? 0) * scale * widthScale,
      width,
    )

    return interval ? [interval] : []
  })

  return [...openingIntervals, ...modelIntervals]
    .filter((interval) => interval.end - interval.start >= SKIRTING_MIN_SEGMENT_METERS)
    .sort((firstInterval, secondInterval) => firstInterval.start - secondInterval.start)
}

type SkirtingSegment = {
  chamferEnd?: boolean
  chamferStart?: boolean
  end: Point
  start: Point
}

function clipSkirtingSegmentsForDoorways(
  segments: SkirtingSegment[],
  renderedWalls: RenderedWall[],
  models: PlacedModel[],
  skirtingHeight: number,
) {
  return segments.flatMap((segment) => {
    const segmentDx = segment.end.x - segment.start.x
    const segmentDy = segment.end.y - segment.start.y
    const segmentLength = Math.hypot(segmentDx, segmentDy)

    if (segmentLength < SKIRTING_MIN_SEGMENT_METERS) {
      return []
    }

    const unit = {
      x: segmentDx / segmentLength,
      y: segmentDy / segmentLength,
    }
    const intervals = getDoorwayClipIntervalsForSkirtingSegment(
      segment.start,
      segment.end,
      renderedWalls,
      models,
      skirtingHeight,
    )

    if (intervals.length === 0) {
      return [segment]
    }

    const clippedSegments: SkirtingSegment[] = []
    let cursor = 0

    for (const interval of intervals) {
      if (interval.start - cursor >= SKIRTING_MIN_SEGMENT_METERS) {
        clippedSegments.push({
          chamferEnd: true,
          chamferStart: cursor === 0 ? segment.chamferStart : true,
          end: getPointAtSegmentDistance(segment.start, unit, interval.start),
          start: getPointAtSegmentDistance(segment.start, unit, cursor),
        })
      }

      cursor = Math.max(cursor, interval.end)
    }

    if (segmentLength - cursor >= SKIRTING_MIN_SEGMENT_METERS) {
      clippedSegments.push({
        chamferEnd: segment.chamferEnd,
        chamferStart: true,
        end: getPointAtSegmentDistance(segment.start, unit, segmentLength),
        start: getPointAtSegmentDistance(segment.start, unit, cursor),
      })
    }

    return clippedSegments
  })
}

function getSkirtingOffsetEdge({
  end,
  inwardNormal,
  start,
}: {
  end: Point
  inwardNormal: { x: number; z: number }
  start: Point
}, offset: number) {

  return {
    end: {
      x: end.x + inwardNormal.x * offset,
      y: end.y + inwardNormal.z * offset,
    },
    start: {
      x: start.x + inwardNormal.x * offset,
      y: start.y + inwardNormal.z * offset,
    },
  }
}

function getSkirtingMiterPoint(
  currentRun: {
    end: Point
    inwardNormal: { x: number; z: number }
    start: Point
  },
  adjacentRun: {
    end: Point
    inwardNormal: { x: number; z: number }
    start: Point
  },
  endpoint: 'end' | 'start',
  depth: number,
) {
  const currentOffset = getSkirtingOffsetEdge(currentRun, depth)
  const adjacentOffset = getSkirtingOffsetEdge(adjacentRun, depth)
  const intersection = getLineIntersection(
    currentOffset.start,
    currentOffset.end,
    adjacentOffset.start,
    adjacentOffset.end,
  )

  if (!intersection) {
    return null
  }

  const corner = endpoint === 'start' ? currentRun.start : currentRun.end

  return getPointDistance(corner, intersection) <= SKIRTING_MITER_LIMIT_METERS
    ? intersection
    : null
}

type SkirtingRun = {
  chamferEnd?: boolean
  chamferStart?: boolean
  edgeIndex: number
  end: Point
  inwardNormal: { x: number; z: number }
  key: string
  polygon: Point[]
  segmentCount: number
  segmentIndex: number
  start: Point
}

function createSkirtingRunGeometry(elevation: number, roofClipVolumes: ClipPlane[][], run: SkirtingRun, skirtingRuns: SkirtingRun[], profile: SkirtingProfile) {
    const offsetEdge = getSkirtingOffsetEdge(run, profile.depth)
    const runDx = run.end.x - run.start.x
    const runDy = run.end.y - run.start.y
    const runLength = Math.hypot(runDx, runDy)
    const chamferDistance = Math.min(
      profile.depth,
      Math.max(0, runLength / 2 - 0.001),
    )
    const runUnit =
      runLength > 0
        ? {
            x: runDx / runLength,
            y: runDy / runLength,
          }
        : { x: 1, y: 0 }
    const previousRun = [...skirtingRuns].reverse().find(
      (candidateRun) =>
        candidateRun.polygon === run.polygon &&
        candidateRun.edgeIndex ===
          (run.edgeIndex - 1 + run.polygon.length) % run.polygon.length,
    )
    const nextRun = skirtingRuns.find(
      (candidateRun) =>
        candidateRun.polygon === run.polygon &&
        candidateRun.edgeIndex === (run.edgeIndex + 1) % run.polygon.length,
    )
    const startInner =
      run.chamferStart
        ? {
            x: offsetEdge.start.x + runUnit.x * chamferDistance,
            y: offsetEdge.start.y + runUnit.y * chamferDistance,
          }
        : run.segmentIndex === 0 && previousRun
        ? getSkirtingMiterPoint(run, previousRun, 'start', profile.depth) ?? offsetEdge.start
        : offsetEdge.start
    const endInner =
      run.chamferEnd
        ? {
            x: offsetEdge.end.x - runUnit.x * chamferDistance,
            y: offsetEdge.end.y - runUnit.y * chamferDistance,
          }
        : nextRun && run.segmentIndex === run.segmentCount - 1
        ? getSkirtingMiterPoint(run, nextRun, 'end', profile.depth) ?? offsetEdge.end
        : offsetEdge.end

    const source = createSkirtingGeometry({
      elevation,
      profile,
      end: run.end,
      endInner,
      start: run.start,
      startInner,
    })
    const clipped = clipRoofGeometryByVolumes(source, roofClipVolumes, point => point)
    if (clipped !== source) source.dispose()
    return clipped
}

const SkirtingBoards = memo(function SkirtingBoards({
  elevation,
  floorId,
  geometryContextWalls,
  models,
  profile,
  renderedWalls,
  roomSurfacePolygonsBySignature,
  stairOpenings = [],
  rooms,
  wallClippingRoofs,
  wireframe,
}: {
  elevation: number
  floorId: string
  geometryContextWalls: Wall[]
  models: PlacedModel[]
  profile: SkirtingProfile
  renderedWalls: RenderedWall[]
  roomSurfacePolygonsBySignature?: Map<string, Point[]>
  stairOpenings?: Point[][]
  rooms: DetectedRoom[]
  wallClippingRoofs: WallClippingRoof[]
  wireframe: boolean
}) {
  const gables = useContext(RoofGableContext)
  const stairSoffits = useContext(StairWallCutContext).get(floorId)
  const roofClipVolumes = useMemo(() => [
    ...wallClippingRoofs.filter(candidate => candidate.roof.clipsGeometry !== false).flatMap(candidate =>
      getRoofCoverageUndersideFaces(candidate.resolved).map(roofFacePlanes)
        .filter(planes => planes.length > 0)),
    // Skirting belongs inside the gable too, including at a partition whose
    // authored endpoint is snapped all the way to the exterior boundary.
    ...gables.filter(gable => wallClippingRoofs.some(candidate =>
      candidate.roof.id === gable.roofId && candidate.roof.clipsGeometry !== false))
      .flatMap(gable => gable.solids.map(solid => solid.planes.map(
      // Skirting vertices have already been rounded to Float32. Expand the
      // buried cut by 0.1 mm so rounding cannot leave an exterior sliver.
      ([a, b, c, d]): ClipPlane => ([x, y, z]) => a * x + b * y + c * z + d + 0.0001 * Math.hypot(a, b, c)))),
    ...(stairSoffits ?? []).filter(face => face.some(vertex => vertex[1] <= elevation + profile.height))
      .map(roofFacePlanes).filter(planes => planes.length > 0),
  ], [wallClippingRoofs, gables, stairSoffits, elevation, profile.height])
  const wallBodyPerimeters = useMemo(
    () => buildWallBodyPerimeters(geometryContextWalls).perimeters,
    [geometryContextWalls],
  )
  const roomPolygons = useMemo(
    () =>
      rooms
        .map((room) =>
          getRenderableRoomPolygon(room, roomSurfacePolygonsBySignature),
        )
        .filter((polygon): polygon is Point[] => Boolean(polygon)),
    [roomSurfacePolygonsBySignature, rooms],
  )
  const skirtingRuns = useMemo(
    () => {
      const renderedSideKeys = new Set<string>()
      const getSideNormal = (wall: Wall, side: Exclude<SurfaceWallSide, 'both'>) => {
        const { normal } = getWallBasis(wall)

        return {
          x: normal.x * side,
          y: normal.y * side,
        }
      }
      const sideFacesRoom = (
        wall: Wall,
        side: Exclude<SurfaceWallSide, 'both'>,
        start: Point,
        end: Point,
      ) => {
        if (wall.kind === 'internal') {
          return true
        }

        const sideNormal = getSideNormal(wall, side)
        const sample = {
          x: (start.x + end.x) / 2 + sideNormal.x * Math.max(0.04, wall.thickness * 0.15),
          y: (start.y + end.y) / 2 + sideNormal.y * Math.max(0.04, wall.thickness * 0.15),
        }

        return roomPolygons.some((polygon) => isPointInsideOrOnPolygon(sample, polygon))
      }
      const getBestWallSideMatch = (start: Point, end: Point) =>
        geometryContextWalls
          .flatMap((wall) =>
            ([-1, 1] as const).flatMap((side) => {
              const match = getFootprintEdgeWallSideMatch(
                { end, start },
                wall,
                side,
                0.2,
              )

              if (!match || !sideFacesRoom(wall, side, start, end)) {
                return []
              }

              return [match]
            }),
          )
          .sort(
            (first, second) =>
              second.coverage - first.coverage ||
              first.offsetError - second.offsetError ||
              first.wall.id.localeCompare(second.wall.id) ||
              first.side - second.side,
          )[0] ?? null
      const createRunsForSegment = ({
        edgeIndex,
        keyPrefix,
        polygon,
        segmentEnd,
        segmentStart,
        side,
        wall,
      }: {
        edgeIndex: number
        keyPrefix: string
        polygon: Point[]
        segmentEnd: Point
        segmentStart: Point
        side: Exclude<SurfaceWallSide, 'both'>
        wall: Wall
      }) => {
        const sideNormal = getSideNormal(wall, side)
        const segments = clipSkirtingAtOpenings(clipSkirtingSegmentsForDoorways(
          [{ end: segmentEnd, start: segmentStart }],
          renderedWalls,
          models,
          profile.height,
        ), stairOpenings, sideNormal, Math.max(profile.depth, STAIR_OPENING_WALL_FIT_DISTANCE))
        const sideKey = `${wall.id}:${side}`

        return segments
          .filter(
            (segment) =>
              Math.hypot(
                segment.end.x - segment.start.x,
                segment.end.y - segment.start.y,
              ) >= SKIRTING_MIN_SEGMENT_METERS,
          )
          .map((segment, segmentIndex, segmentList) => {
            renderedSideKeys.add(sideKey)

            return {
              chamferEnd: segment.chamferEnd,
              chamferStart: segment.chamferStart,
              edgeIndex,
              end: segment.end,
              inwardNormal: { x: sideNormal.x, z: sideNormal.y },
              key: `${keyPrefix}-${segmentIndex}`,
              polygon,
              segmentCount: segmentList.length,
              segmentIndex,
              start: segment.start,
            }
          })
      }
      const perimeterRuns = wallBodyPerimeters.flatMap((perimeter) => {
        const rings = [
          { kind: 'outline', points: perimeter.outline },
          ...perimeter.holes.map((points, index) => ({
            kind: `hole-${index}`,
            points,
          })),
        ]

        return rings.flatMap((ring) =>
          ring.points.flatMap((start, edgeIndex) => {
            const end = ring.points[(edgeIndex + 1) % ring.points.length]
            const match = getBestWallSideMatch(start, end)

            if (!match) {
              return []
            }

            return createRunsForSegment({
              edgeIndex,
              keyPrefix: `${perimeter.componentId}-${ring.kind}-${edgeIndex}`,
              polygon: ring.points,
              segmentEnd: end,
              segmentStart: start,
              side: match.side,
              wall: match.wall,
            })
          }),
        )
      })
      const fallbackRuns = geometryContextWalls.flatMap((wall, wallIndex) =>
        ([-1, 1] as const).flatMap((side) => {
          const sideKey = `${wall.id}:${side}`
          const { normal } = getWallBasis(wall)
          const start = {
            x: wall.start.x + normal.x * wall.thickness * side / 2,
            y: wall.start.y + normal.y * wall.thickness * side / 2,
          }
          const end = {
            x: wall.end.x + normal.x * wall.thickness * side / 2,
            y: wall.end.y + normal.y * wall.thickness * side / 2,
          }
          const length = Math.hypot(end.x - start.x, end.y - start.y)

          if (
            renderedSideKeys.has(sideKey) ||
            length < SKIRTING_MIN_SEGMENT_METERS ||
            !sideFacesRoom(wall, side, start, end)
          ) {
            return []
          }

          return createRunsForSegment({
            edgeIndex: wallIndex * 2 + (side === 1 ? 1 : 0),
            keyPrefix: `fallback-${wall.id}-${side}`,
            polygon: [start, end],
            segmentEnd: end,
            segmentStart: start,
            side,
            wall,
          })
        }),
      )

      return [...perimeterRuns, ...fallbackRuns]
    },
    [
      geometryContextWalls,
      models,
      profile,
      renderedWalls,
      roomPolygons,
      wallBodyPerimeters,
      stairOpenings,
    ],
  )

  const [geometries, setGeometries] = useState(new Map<string, BufferGeometry>())
  const skirtingGeometryKey = JSON.stringify([elevation, profile.label, skirtingRuns,
    roofClipVolumes.map(planes => planes.map(plane => {
      const d=plane([0,0,0])
      return [plane([1,0,0])-d,plane([0,1,0])-d,plane([0,0,1])-d,d]
    }))])
  useLayoutEffect(() => {
    let cancelled = false
    void runViewportPreparation((function* () {
      const parts: SkirtingGeometryPart[] = []
      try {
        for (const run of skirtingRuns) {
          const geometry = createSkirtingRunGeometry(elevation, roofClipVolumes, run, skirtingRuns, profile)
          const roomSide = new Float32Array((geometry.getAttribute('position')?.count ?? 0) * 2)
          for (let i = 0; i < roomSide.length; i += 2) {
            roomSide[i] = run.inwardNormal.x
            roomSide[i + 1] = run.inwardNormal.z
          }
          // The curved and horizontal faces share the room side of this run.
          geometry.setAttribute('hdSkirtingRoomNormal', new Float32BufferAttribute(roomSide, 2))
          parts.push({
            geometry,
            materialKey: DEFAULT_SKIRTING_MATERIAL.key,
          })
          yield
        }
        const batches = batchSkirtingByMaterial(parts)
        for (const geometry of batches.values()) {
          const floorY = new Float32Array(geometry.attributes.position.count).fill(elevation)
          geometry.setAttribute('hdSkirtingFloorY', new Float32BufferAttribute(floorY, 1))
        }
        setGeometries(batches)
      } finally {
        parts.forEach(({ geometry }) => geometry.dispose())
      }
    })(), () => cancelled).catch(error => { if (!cancelled) console.error('Skirting preparation failed:', error) })
    return () => { cancelled = true }
    // Visibility filtering recreates arrays; only changed numeric geometry
    // should restart the job, including when its pending flag flips.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skirtingGeometryKey])
  useEffect(() => () => { geometries.forEach(geometry => geometry.dispose()) }, [geometries])
  return (
    <group renderOrder={3}>
      {[...geometries].map(([key, geometry]) => (
        <mesh key={key} geometry={geometry} receiveShadow userData={{ houseDesignerRole: 'skirting', floorId, materialKey: key }}>
          <meshStandardMaterial color={DEFAULT_SKIRTING_MATERIAL.color} flatShading roughness={DEFAULT_SKIRTING_MATERIAL.roughness} wireframe={wireframe} />
        </mesh>
      ))}
    </group>
  )
})

function createFakeAmbientOcclusionGeometry({
  depth,
  elevation,
  geometryContextWalls,
  roomPolygons,
  wallHeight,
}: {
  depth: number
  elevation: number
  geometryContextWalls: Wall[]
  roomPolygons: Point[][]
  wallHeight: number
}) {
  const floorGeometry = new BufferGeometry()
  const wallGeometry = new BufferGeometry()
  const floorPositions: number[] = []
  const wallPositions: number[] = []
  const floorY = elevation + FAKE_AO_FLOOR_Y_OFFSET_METERS
  const wallBottomY = elevation + FAKE_AO_FLOOR_Y_OFFSET_METERS
  const wallTopY = elevation + wallHeight
  const sideFacesRoom = (
    wall: Wall,
    side: Exclude<SurfaceWallSide, 'both'>,
    start: Point,
    end: Point,
  ) => {
    if (wall.kind === 'internal') {
      return true
    }

    const { normal } = getWallBasis(wall)
    const sideNormal = {
      x: normal.x * side,
      y: normal.y * side,
    }
    const sample = {
      x: (start.x + end.x) / 2 + sideNormal.x * Math.max(0.04, wall.thickness * 0.15),
      y: (start.y + end.y) / 2 + sideNormal.y * Math.max(0.04, wall.thickness * 0.15),
    }

    return roomPolygons.some((polygon) => isPointInsideOrOnPolygon(sample, polygon))
  }

  geometryContextWalls.forEach((wall) => {
    const { length, normal } = getWallBasis(wall)

    if (length < SKIRTING_MIN_SEGMENT_METERS) {
      return
    }

    ;([-1, 1] as const).forEach((side) => {
      const sideNormal = {
        x: normal.x * side,
        y: normal.y * side,
      }
      const start = {
        x: wall.start.x + sideNormal.x * wall.thickness / 2,
        y: wall.start.y + sideNormal.y * wall.thickness / 2,
      }
      const end = {
        x: wall.end.x + sideNormal.x * wall.thickness / 2,
        y: wall.end.y + sideNormal.y * wall.thickness / 2,
      }

      if (!sideFacesRoom(wall, side, start, end)) {
        return
      }

      const outerStart = {
        x: start.x + sideNormal.x * depth,
        y: start.y + sideNormal.y * depth,
      }
      const outerEnd = {
        x: end.x + sideNormal.x * depth,
        y: end.y + sideNormal.y * depth,
      }
      const wallStart = {
        x: start.x + sideNormal.x * FAKE_AO_SURFACE_OFFSET_METERS,
        y: start.y + sideNormal.y * FAKE_AO_SURFACE_OFFSET_METERS,
      }
      const wallEnd = {
        x: end.x + sideNormal.x * FAKE_AO_SURFACE_OFFSET_METERS,
        y: end.y + sideNormal.y * FAKE_AO_SURFACE_OFFSET_METERS,
      }

      floorPositions.push(
        start.x,
        floorY,
        start.y,
        end.x,
        floorY,
        end.y,
        outerEnd.x,
        floorY,
        outerEnd.y,
        start.x,
        floorY,
        start.y,
        outerEnd.x,
        floorY,
        outerEnd.y,
        outerStart.x,
        floorY,
        outerStart.y,
      )
      wallPositions.push(
        wallStart.x,
        wallBottomY,
        wallStart.y,
        wallEnd.x,
        wallBottomY,
        wallEnd.y,
        wallEnd.x,
        wallTopY,
        wallEnd.y,
        wallStart.x,
        wallBottomY,
        wallStart.y,
        wallEnd.x,
        wallTopY,
        wallEnd.y,
        wallStart.x,
        wallTopY,
        wallStart.y,
      )
    })
  })

  floorGeometry.setAttribute(
    'position',
    new Float32BufferAttribute(floorPositions, 3),
  )
  wallGeometry.setAttribute(
    'position',
    new Float32BufferAttribute(wallPositions, 3),
  )

  return { floorGeometry, wallGeometry }
}

const FakeAmbientOcclusion = memo(function FakeAmbientOcclusion({
  depth = FAKE_AO_FLOOR_DEPTH_METERS,
  elevation,
  geometryContextWalls,
  intensity,
  roomSurfacePolygonsBySignature,
  rooms,
  visible,
  wallHeight = FAKE_AO_WALL_HEIGHT_METERS,
}: {
  depth?: number
  elevation: number
  geometryContextWalls: Wall[]
  intensity: number
  roomSurfacePolygonsBySignature?: Map<string, Point[]>
  rooms: DetectedRoom[]
  visible: boolean
  wallHeight?: number
}) {
  const roomPolygons = useMemo(
    () =>
      rooms
        .map((room) =>
          getRenderableRoomPolygon(room, roomSurfacePolygonsBySignature),
        )
        .filter((polygon): polygon is Point[] => Boolean(polygon)),
    [roomSurfacePolygonsBySignature, rooms],
  )
  const { floorGeometry, wallGeometry } = useMemo(
    () =>
      createFakeAmbientOcclusionGeometry({
        depth,
        elevation,
        geometryContextWalls,
        roomPolygons,
        wallHeight,
      }),
    [depth, elevation, geometryContextWalls, roomPolygons, wallHeight],
  )
  const floorOpacity = Math.min(0.16, 0.075 * intensity)
  const wallOpacity = Math.min(0.11, 0.052 * intensity)

  useEffect(
    () => () => {
      floorGeometry.dispose()
      wallGeometry.dispose()
    },
    [floorGeometry, wallGeometry],
  )

  if (!visible || roomPolygons.length === 0) {
    return null
  }

  return (
    <>
      <mesh
        frustumCulled={false}
        geometry={floorGeometry}
        renderOrder={4}
        userData={{ houseDesignerRole: 'fake-ambient-occlusion-floor' }}
      >
        <meshBasicMaterial
          color="#020617"
          depthWrite={false}
          opacity={floorOpacity}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
          side={DoubleSide}
          toneMapped={false}
          transparent
        />
      </mesh>
      <mesh
        frustumCulled={false}
        geometry={wallGeometry}
        renderOrder={4}
        userData={{ houseDesignerRole: 'fake-ambient-occlusion-wall' }}
      >
        <meshBasicMaterial
          color="#020617"
          depthWrite={false}
          opacity={wallOpacity}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
          side={DoubleSide}
          toneMapped={false}
          transparent
        />
      </mesh>
    </>
  )
})

function createFloorSlabEdgeUvGeometry({
  faceHeight,
  length,
  normalSign,
  uvBottom,
  uvEnd,
  uvStart,
}: {
  faceHeight: number
  length: number
  normalSign: -1 | 1
  uvBottom: number
  uvEnd: number
  uvStart: number
}) {
  const halfLength = length / 2
  const halfHeight = faceHeight / 2
  const geometry = new BufferGeometry()
  const vertices = [
    { position: [-halfLength, -halfHeight, 0], uv: [uvStart, uvBottom] },
    { position: [halfLength, -halfHeight, 0], uv: [uvEnd, uvBottom] },
    {
      position: [halfLength, halfHeight, 0],
      uv: [uvEnd, uvBottom + faceHeight],
    },
    {
      position: [-halfLength, halfHeight, 0],
      uv: [uvStart, uvBottom + faceHeight],
    },
  ]
  const triangleIndices =
    normalSign === 1 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]

  geometry.setAttribute(
    'position',
    new Float32BufferAttribute(
      triangleIndices.flatMap((index) => vertices[index].position),
      3,
    ),
  )
  geometry.setAttribute(
    'uv',
    new Float32BufferAttribute(
      triangleIndices.flatMap((index) => vertices[index].uv),
      2,
    ),
  )
  geometry.computeVertexNormals()
  return geometry
}

const FLOOR_SLAB_EDGE_WALL_OVERLAP_METERS = CEILING_VERTICAL_OVERLAP_METERS

function FloorSlabEdgeFace({
  assignment,
  centerY,
  edgeIndex,
  height,
  floorId,
  floor,
  isSelected,
  material,
  onRegisterPickTarget,
  point,
  pickOnly = false,
  showDefaultSurface = false,
  openingReveal = false,
  nextPoint,
  uvFrame,
  wireframe,
}: {
  assignment?: SurfaceMaterialAssignment
  centerY?: number
  edgeIndex: number
  height?: number
  floorId: string
  floor: FloorLevel
  isSelected: boolean
  material?: SurfaceMaterialProduct
  nextPoint: Point
  onRegisterPickTarget?: (target: PickTarget) => () => void
  point: Point
  pickOnly?: boolean
  showDefaultSurface?: boolean
  openingReveal?: boolean
  uvFrame?: {
    bottom: number
    end: number
    normalSign: -1 | 1
    start: number
  }
  wireframe: boolean
}) {
  const meshRef = useRef<Object3D>(null!)
  const dx = nextPoint.x - point.x
  const dz = nextPoint.y - point.y
  const length = Math.hypot(dx, dz)
  const centerX = (point.x + nextPoint.x) / 2
  const centerZ = (point.y + nextPoint.y) / 2
  const rotationY = -Math.atan2(dz, dx)
  const lowerWallOverlap = uvFrame ? FLOOR_SLAB_EDGE_WALL_OVERLAP_METERS : 0
  const upperWallOverlap = 0
  const faceHeight =
    (height ?? floor.slabThickness) + lowerWallOverlap + upperWallOverlap
  const y =
    (centerY ?? floor.elevation + floor.roomHeight + floor.slabThickness / 2) +
    (upperWallOverlap - lowerWallOverlap) / 2
  const uvGeometry = useMemo(
    () =>
      uvFrame
        ? createFloorSlabEdgeUvGeometry({
            faceHeight,
            length,
            normalSign: uvFrame.normalSign,
            uvBottom: uvFrame.bottom - lowerWallOverlap,
            uvEnd: uvFrame.end,
            uvStart: uvFrame.start,
          })
        : null,
    [faceHeight, length, lowerWallOverlap, uvFrame],
  )
  const surface: SelectableSurface = useMemo(
    () => ({
      floorId,
      type: 'floor-slab-edge',
    }),
    [floorId],
  )

  useEffect(() => {
    const object = meshRef.current

    if (!object || !onRegisterPickTarget) {
      return undefined
    }

    return onRegisterPickTarget({
      blocksCollision: false,
      floorId,
      kind: 'surface',
      object,
      surface,
      pickSide: DoubleSide,
    })
  }, [floorId, onRegisterPickTarget, surface])
  useEffect(() => () => uvGeometry?.dispose(), [uvGeometry])

  if (length <= 0.001) {
    return null
  }

  return (
    <group
      key={edgeIndex}
      position={[centerX, y, centerZ]}
      rotation={[0, rotationY, 0]}
      renderOrder={isSelected ? 7 : assignment ? 4 : -1}
    >
      <mesh
        castShadow={!pickOnly && (showDefaultSurface || Boolean(assignment))}
        receiveShadow={!pickOnly && (showDefaultSurface || Boolean(assignment))}
        ref={meshRef}
        userData={{ houseDesignerRole: 'ceiling-slab-edge', houseDesignerOpeningReveal: openingReveal }}
      >
        {uvGeometry ? (
          <primitive attach="geometry" object={uvGeometry} />
        ) : (
          <planeGeometry args={[length, faceHeight]} />
        )}
        {pickOnly ? (
          <meshBasicMaterial
            colorWrite={false}
            depthWrite={false}
            side={DoubleSide}
          />
        ) : assignment && material ? (
          <SurfaceMeshStandardMaterial
            assignment={assignment}
            material={material}
            polygonOffsetFactor={openingReveal ? 0 : -2}
            polygonOffsetUnits={openingReveal ? 0 : -2}
            repeatOverride={
              uvFrame
                ? undefined
                : getSurfaceRepeatForDimensions(material, length, faceHeight)
            }
            side={DoubleSide}
            textureQuality={getWallSurfaceTextureQuality(material)}
            wireframe={wireframe}
          />
        ) : showDefaultSurface ? (
          <meshStandardMaterial
            color="#cbd5e1"
            polygonOffset={!openingReveal}
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
            roughness={0.82}
            side={DoubleSide}
            wireframe={wireframe}
          />
        ) : (
          <meshBasicMaterial
            color="#f97316"
            depthTest={false}
            depthWrite={false}
            opacity={isSelected ? 0.3 : 0}
            side={DoubleSide}
            transparent
          />
        )}
      </mesh>
      {(pickOnly || showDefaultSurface || (assignment && material)) &&
      isSelected ? (
        <mesh position={[0, 0, 0.004]}>
          <planeGeometry args={[length, faceHeight]} />
          <meshBasicMaterial
            color="#f97316"
            depthTest={false}
            depthWrite={false}
            opacity={0.22}
            side={DoubleSide}
            transparent
          />
        </mesh>
      ) : null}
    </group>
  )
}

type CeilingSlabOuterEdge = {
  assignment?: SurfaceMaterialAssignment
  material?: SurfaceMaterialProduct
  nextPoint: Point
  point: Point

}

function CeilingSlabSolid({
  castsShadow,
  depth,
  edges,
  shape,
  topShapes,
  topY,
  wireframe,
}: {
  castsShadow: boolean
  depth: number
  edges: readonly CeilingSlabOuterEdge[]
  shape: Shape
  topShapes: Shape[]
  topY: number
  wireframe: boolean
}) {
  const capMaterialRef = useRef<MeshStandardMaterial>(null!)
  const capFootprint = useMemo(
    () => shape.getPoints().map(point => ({ x: point.x, y: -point.y })),
    [shape],
  )
  const geometry = useMemo(
    () =>
      createCeilingSlabGeometry(
        topShapes,
        depth,
        edges.map((edge, edgeIndex) => {
          const dx = edge.nextPoint.x - edge.point.x
          const dz = edge.nextPoint.y - edge.point.y
          const length = Math.hypot(dx, dz)

          return {
            materialIndex: edgeIndex + 1,
            nextPoint: edge.nextPoint,
            normalSign: 1 as const,
            point: edge.point,
            uvBottom: 0,
            uvEnd: length,
            uvStart: 0,
          }
        }),
        0,
        'top',
      ),
    [depth, edges, topShapes],
  )

  useEffect(() => () => geometry.dispose(), [geometry])
  useHorizontalSurfaceVisibility(capMaterialRef, topY, 'above', capFootprint)

  return (
    <>
    {/* Keep the solid boundary in local shadow maps when its visual cap is
        hidden from the camera on the floor below. Shape holes stay open. */}
    {castsShadow ? <mesh castShadow position={[0, Math.max(depth - CEILING_SLAB_CAP_INSET_METERS, depth / 2), 0]}
      rotation={[-Math.PI / 2, 0, 0]} userData={{ houseDesignerRole: 'slab-shadow-cap' }}>
      <shapeGeometry args={[shape]} />
      <meshBasicMaterial colorWrite={false} depthWrite={false} side={DoubleSide} shadowSide={DoubleSide} />
    </mesh> : null}
    <mesh
      castShadow={castsShadow && edges.length > 0}
      receiveShadow
      rotation={[-Math.PI / 2, 0, 0]}
      renderOrder={0}
      userData={{ houseDesignerRole: 'ceiling-slab-solid' }}
    >
      <primitive attach="geometry" object={geometry} />
      <meshStandardMaterial
        attach="material-0"
        color="#cbd5e1"
        roughness={0.82}
        shadowSide={DoubleSide}
        side={DoubleSide}
        ref={capMaterialRef}
        wireframe={wireframe}
      />
      {edges.map((edge, edgeIndex) =>
        edge.assignment && edge.material ? (
          <SurfaceMeshStandardMaterial
            key={edgeIndex}
            assignment={edge.assignment}
            attach={`material-${edgeIndex + 1}`}
            material={edge.material}
            polygonOffsetFactor={0}
            polygonOffsetUnits={0}
            side={DoubleSide}
            textureQuality={getWallSurfaceTextureQuality(edge.material)}
            wireframe={wireframe}
          />
        ) : (
          <meshStandardMaterial
            key={edgeIndex}
            attach={`material-${edgeIndex + 1}`}
            color="#cbd5e1"
            roughness={0.82}
            shadowSide={DoubleSide}
            side={DoubleSide}
            wireframe={wireframe}
          />
        ),
      )}
    </mesh>
    </>
  )
}

const SUN_SHADOW_BLOCKER_USER_DATA = 'houseDesignerSunShadowBlocker'

function CeilingSlab({
  bevels,
  ceilingOpenings,
  stairFloors,
  castsShadow,
  floor,
  isSolid,
  onRegisterPickTarget,
  openings,
  roofCutouts = [],
  roomCeilingCoverage,
  undersideRoofCutouts = [],
  selectedSurface,
  sunShadowBlocker,
  surfaceAssignments,
  topCoverage,
  upperFloor,
  wireframe,
}: {
  bevels: StairCoverBevel[]
  ceilingOpenings: Point[][]
  stairFloors: FloorLevel[]
  castsShadow: boolean
  floor: FloorLevel
  isSolid: boolean
  onRegisterPickTarget?: (target: PickTarget) => () => void
  openings: Point[][]
  roofCutouts?: PlanCutout[]
  roomCeilingCoverage?: PlanFootprint[]
  undersideRoofCutouts?: PlanCutout[]
  selectedSurface?: SelectableSurface | null
  sunShadowBlocker?: boolean
  surfaceAssignments?: SurfaceMaterialAssignment[]
  topCoverage?: PlanCutout[]
  upperFloor: FloorLevel | null
  wireframe: boolean
}) {
  const assembly = useContext(StoreyGeometryContext).get(floor.id)?.assembly
  // A solid inter-storey slab occupies this floor's ceiling zone, but follows
  // the footprint of the storey it supports. An invisible ceiling shadow
  // blocker follows the current floor and is not structural slab geometry.
  const footprints = useMemo(
    () => isSolid
      ? assembly?.footprints ?? []
      : getFloorSlabFootprints(floor),
    [assembly, floor, isSolid],
  )
  const slabBottom =
    floor.elevation +
    floor.roomHeight -
    (isSolid ? CEILING_VERTICAL_OVERLAP_METERS : 0)
  const slabTop = assembly?.top ?? floor.elevation + floor.roomHeight
  useEffect(() => {
    if (!isSolid) {
      return undefined
    }

    const wallTops = floor.walls.map(
      (wall) => floor.elevation + wall.height,
    )
    const highestWallTop = wallTops.length > 0 ? Math.max(...wallTops) : null
    const lowestWallTop = wallTops.length > 0 ? Math.min(...wallTops) : null

    ceilingSlabDebugEntries.set(floor.id, {
      floorId: floor.id,
      highestWallTop,
      lowestWallTop,
      slabBottom,
      slabTop,
      upperFloorElevation: upperFloor?.elevation ?? null,
      upperFloorGap: upperFloor ? upperFloor.elevation - slabTop : null,
      upperFloorId: upperFloor?.id ?? null,
      wallGap: highestWallTop === null ? null : slabBottom - highestWallTop,
    })

    return () => {
      ceilingSlabDebugEntries.delete(floor.id)
    }
  }, [floor.elevation, floor.id, floor.roomHeight, floor.slabThickness, floor.walls, isSolid, slabBottom, slabTop, upperFloor])
  const edgeAssignment = getFloorSlabEdgeMaterialAssignment(
    surfaceAssignments ?? [],
    floor.id,
  )
  const edgeMaterial = edgeAssignment
    ? surfaceMaterialsById.get(edgeAssignment.materialId)
    : undefined
  const edgeSurface = useMemo<SelectableSurface>(
    () => ({
      floorId: floor.id,
      type: 'floor-slab-edge',
    }),
    [floor.id],
  )
  const edgeIsSelected = surfacesMatch(selectedSurface ?? null, edgeSurface)
  const slabFootprints = useMemo(
    () =>
      footprints.flatMap((footprint) =>
        subtractPlanCutouts(footprint, [...openings, ...roofCutouts]),
      ),
    [footprints, openings, roofCutouts],
  )
  const slabShapes = useMemo(
    () => slabFootprints.map(createPlanShapeWithHoles),
    [slabFootprints],
  )
  const slabTopShapes = useMemo(
    () => isSolid ? slabFootprints.map(footprint =>
      (topCoverage?.length ? subtractPlanCutouts(footprint, topCoverage) : [footprint]).map(createPlanShapeWithHoles)) : [],
    [isSolid, slabFootprints, topCoverage],
  )
  const undersideShapes = useMemo(() => {
    const cutouts = [...ceilingOpenings, ...undersideRoofCutouts]
    // In VXGI, the room finish supplies the surface wherever it covers the
    // slab. Keep exposed soffits, stair openings and the slab's shadow cap.
    if (isSolid && roomCeilingCoverage) cutouts.push(...roomCeilingCoverage)
    return footprints.flatMap(footprint => subtractPlanCutouts(footprint, cutouts)).map(createPlanShapeWithHoles)
  }, [footprints, isSolid, ceilingOpenings, roomCeilingCoverage, undersideRoofCutouts])
  const slabOuterEdges = useMemo(() => slabShapes.map(shape =>
    (assembly ? getExposedAssemblyEdges(assembly, shape.getPoints().map(p => ({ x: p.x, y: -p.y }))) : [])
      .map(edge => ({ ...edge, assignment: edgeAssignment, material: edgeMaterial }))),
    [assembly, slabShapes, edgeAssignment, edgeMaterial])
  useEffect(() => {
    ceilingSlabEdgeDebugEntries.set(floor.id, (assembly?.edges ?? []).map((edge, edgeIndex) => ({
      edgeIndex, floorId: floor.id,
      lowerPlaneError: edge.wallFloorId === floor.id ? 0 : null,
      upperPlaneError: edge.wallFloorId === upperFloor?.id ? 0 : null,
      lowerWallId: edge.wallFloorId === floor.id ? edge.wallFace?.wallId ?? null : null,
      upperWallId: edge.wallFloorId === upperFloor?.id ? edge.wallFace?.wallId ?? null : null,
      lowerFragmentId: edge.wallFloorId === floor.id ? edge.wallFace?.faceId : undefined,
      upperFragmentId: edge.wallFloorId === upperFloor?.id ? edge.wallFace?.faceId : undefined,
      x1: edge.point.x, x2: edge.nextPoint.x, z1: edge.point.y, z2: edge.nextPoint.y,
    })))
    return () => { ceilingSlabEdgeDebugEntries.delete(floor.id) }
  }, [assembly, floor.id, upperFloor?.id])
  const openingRevealEdges = useMemo(
    () => splitSlabOpeningRevealsAtWalls(getSlabOpeningRevealEdges(slabFootprints, openings, 0), [...floor.walls, ...(upperFloor?.walls ?? [])]),
    [slabFootprints, openings, floor.walls, upperFloor?.walls],
  )
  const openingRevealBottomY =
    floor.elevation + floor.roomHeight - CEILING_VERTICAL_OVERLAP_METERS
  const openingRevealTopY =
    upperFloor?.elevation ??
      floor.elevation + floor.roomHeight + floor.slabThickness

  const openingRevealPanels = useMemo(() => trimSlabRevealsAtStairs(openingRevealEdges.map(edge => ({
    ...edge, ...getSlabOpeningRevealHeights(edge, floor, upperFloor, openingRevealBottomY, openingRevealTopY),
  })).filter(panel => panel.top > panel.bottom + .000001), stairFloors, modelsById),
  [openingRevealEdges, floor, upperFloor, openingRevealBottomY, openingRevealTopY, stairFloors])

  const lining = useMemo(() => getStairCoverLining(bevels, slabFootprints, openingRevealPanels, openingRevealBottomY, openingRevealTopY),
    [bevels, slabFootprints, openingRevealPanels, openingRevealBottomY, openingRevealTopY])
  const liningRef = useRef<Mesh>(null)
  useEffect(() => () => lining.geometry?.dispose(), [lining.geometry])
  useEffect(() => {
    if (lining.geometry && liningRef.current) return onRegisterPickTarget?.({
      object: liningRef.current, floorId: floor.id, kind: 'surface', blocksCollision: false, surface: edgeSurface, pickSide: DoubleSide,
    })
  }, [lining.geometry, floor.id, edgeSurface, onRegisterPickTarget])

  if (slabShapes.length === 0 && (!isSolid || undersideShapes.length === 0)) {
    return null
  }

  return (
    <group>
      {(isSolid || !bevels.length ? slabShapes : undersideShapes).map((slabShape, index) => (
        <group key={index}>
          {isSolid ? (
            <group
              position={[
                0,
                floor.elevation +
                  floor.roomHeight -
                  CEILING_VERTICAL_OVERLAP_METERS,
                0,
              ]}
            >
              <CeilingSlabSolid
                castsShadow={castsShadow}
                depth={slabTop - slabBottom}
                edges={slabOuterEdges[index]}
                shape={slabShape}
                topShapes={slabTopShapes[index]}
                topY={slabTop}
                wireframe={wireframe}
              />
            </group>
          ) : (
            <mesh
              castShadow={castsShadow && Boolean(sunShadowBlocker)}
              position={[0, floor.elevation + floor.roomHeight, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              userData={{
                [SUN_SHADOW_BLOCKER_USER_DATA]: Boolean(sunShadowBlocker),
                houseDesignerRole: 'ceiling-shadow-blocker',
              }}
            >
              {/* A cutaway ceiling blocks sunlight at wall-top height only.
                  An invisible extrusion above it casts phantom wall-top and
                  ground shadows from a storey that is not being shown. */}
              <shapeGeometry args={[slabShape]} />
              <meshStandardMaterial
                colorWrite={false}
                depthWrite={false}
                shadowSide={DoubleSide}
                wireframe={wireframe}
              />
            </mesh>
          )}
          {isSolid
            ? slabOuterEdges[index].map((edge, edgeIndex) => (
                <FloorSlabEdgeFace
                  key={edgeIndex}
                  assignment={edge.assignment}
                  edgeIndex={edgeIndex}
                  floor={floor}
                  floorId={floor.id}
                  isSelected={edgeIsSelected}
                  height={slabTop - (floor.elevation + floor.roomHeight)}
                  centerY={(slabTop + floor.elevation + floor.roomHeight) / 2}
                  material={edge.material}
                  nextPoint={edge.nextPoint}
                  onRegisterPickTarget={onRegisterPickTarget}
                  pickOnly
                  point={edge.point}
                  wireframe={wireframe}
                />
              ))
            : null}
        </group>
      ))}
      {isSolid ? undersideShapes.map((shape, index) => (
        <mesh key={`underside:${index}`} position={[0, floor.elevation + floor.roomHeight - 0.002, 0]}
          receiveShadow rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}
          userData={{ houseDesignerRole: 'ceiling-slab-underside' }}>
          <shapeGeometry args={[shape]} />
          <meshStandardMaterial color="#ffffff" roughness={0.82} side={BackSide} wireframe={wireframe} />
        </mesh>
      )) : null}
      {lining.geometry && <mesh ref={liningRef} geometry={lining.geometry} castShadow={castsShadow} receiveShadow
        userData={{ houseDesignerRole: 'ceiling-slab-edge', houseDesignerStairCoverChamfer: true }}>
        {edgeAssignment && edgeMaterial ? <SurfaceMeshStandardMaterial assignment={edgeAssignment} material={edgeMaterial}
          side={DoubleSide} textureQuality={getWallSurfaceTextureQuality(edgeMaterial)} wireframe={wireframe} />
          : <meshStandardMaterial color={edgeIsSelected ? '#93c5fd' : '#cbd5e1'} roughness={0.82} side={DoubleSide} wireframe={wireframe} />}
      </mesh>}
      {isSolid
        ? lining.panels.map((revealEdge, edgeIndex) => {
            const { bottom, top } = revealEdge
            if (top <= bottom + .000001) return null
            return (
                <FloorSlabEdgeFace
                  key={`opening:${edgeIndex}`}
                  assignment={edgeAssignment}
                  centerY={(bottom + top) / 2}
                  edgeIndex={edgeIndex}
                  floor={floor}
                  floorId={floor.id}
                  height={top - bottom}
                  isSelected={edgeIsSelected}
                  material={edgeMaterial}
                  nextPoint={revealEdge.nextPoint}
                  onRegisterPickTarget={onRegisterPickTarget}
                  point={revealEdge.point}
                  openingReveal
                  showDefaultSurface
                  wireframe={wireframe}
                />
              )})
        : null}
    </group>
  )
}

function createPlanShape(points: Point[]) {
  const [firstPoint, ...remainingPoints] = points
  const shape = new Shape()

  if (!firstPoint) {
    return shape
  }

  shape.moveTo(firstPoint.x, -firstPoint.y)

  for (const point of remainingPoints) {
    shape.lineTo(point.x, -point.y)
  }

  shape.closePath()
  return shape
}

function hasRenderablePlanPolygon(polygon: Point[]) {
  if (polygon.length < 3) {
    return false
  }

  return Math.abs(getSignedArea(polygon)) > 0.000001
}

function getRenderableRoomPolygon(
  room: DetectedRoom,
  roomSurfacePolygonsBySignature?: Map<string, Point[]>,
) {
  const composedPolygon = roomSurfacePolygonsBySignature?.get(room.signature)

  if (composedPolygon && hasRenderablePlanPolygon(composedPolygon)) {
    return composedPolygon
  }

  return hasRenderablePlanPolygon(room.polygon) ? room.polygon : null
}

function createPlanShapeWithHoles({ holes, outline }: WallUnionFootprint) {
  const shape = createPlanShape(outline)

  for (const hole of holes) {
    const [firstPoint, ...remainingPoints] = hole

    if (!firstPoint) {
      continue
    }

    const path = new Path()
    path.moveTo(firstPoint.x, -firstPoint.y)

    for (const point of remainingPoints) {
      path.lineTo(point.x, -point.y)
    }

    path.closePath()
    shape.holes.push(path)
  }

  return shape
}

function createPlanShapesWithCutouts(outline: Point[], cutouts: PlanCutout[]) {
  return subtractPlanCutouts(outline, cutouts).map((footprint) =>
    createPlanShapeWithHoles(footprint),
  )
}

function hasWallOpenings(wall: Wall) {
  return (wall.openings ?? []).length > 0
}

function getWallEngineCandidateRenderedWalls(
  renderedWalls: RenderedWall[],
  surfaceAssignments: SurfaceMaterialAssignment[],
) {
  if (!WALL_ENGINE_RENDERER_ENABLED) {
    return []
  }

  return renderedWalls.filter(
    (renderedWall) =>
      (renderedWall.wall.kind === 'internal' ||
        renderedWall.wall.kind === 'external') &&
      getBaseWallEngineExclusionReasons(
        renderedWall.wall,
        surfaceAssignments,
      ).length === 0,
  )
}

function getUnsupportedWallEngineMaterialAssignments(
  wall: Wall,
  surfaceAssignments: SurfaceMaterialAssignment[],
) {
  return getWallMaterialAssignments(surfaceAssignments, wall.id).filter(
    (assignment) => (assignment.coverageHeight ?? wall.height) < wall.height - 0.001,
  )
}

function getBaseWallEngineExclusionReasons(
  wall: Wall,
  surfaceAssignments: SurfaceMaterialAssignment[],
) {
  const reasons: string[] = []

  if (!WALL_ENGINE_RENDERER_ENABLED) {
    reasons.push('engine-disabled')
  }

  if (
    getUnsupportedWallEngineMaterialAssignments(wall, surfaceAssignments).length > 0
  ) {
    reasons.push('has-partial-material-assignments')
  }

  return reasons
}

function getWallIdsForEngineHandledInternalFootprintGroups(
  internalWallFootprintGroups: WallFootprintRenderGroup[],
  wallEngineCandidateWallIds: Set<string>,
) {
  return new Set(
    internalWallFootprintGroups.flatMap((group) => {
      const wallIds = group.wallIds && group.wallIds.length > 1 ? group.wallIds : []

      return wallIds.length > 0 &&
        wallIds.every((wallId) => wallEngineCandidateWallIds.has(wallId))
        ? wallIds
        : []
    }),
  )
}

function getWallIdsForLegacyInternalFootprintGroups(
  internalWallFootprintGroups: WallFootprintRenderGroup[],
  wallEngineCandidateWallIds: Set<string>,
) {
  return new Set(
    internalWallFootprintGroups.flatMap((group) => {
      const wallIds = group.wallIds && group.wallIds.length > 1 ? group.wallIds : []

      return wallIds.length > 0 &&
        !wallIds.every((wallId) => wallEngineCandidateWallIds.has(wallId))
        ? wallIds
        : []
    }),
  )
}

function internalFootprintGroupUsesWallEngine(
  group: WallFootprintRenderGroup,
  wallEngineHandledInternalFootprintWallIds: Set<string>,
) {
  const wallIds = group.wallIds && group.wallIds.length > 1 ? group.wallIds : []

  return (
    wallIds.length > 0 &&
    wallIds.every((wallId) =>
      wallEngineHandledInternalFootprintWallIds.has(wallId),
    )
  )
}

function getPointDistance(firstPoint: Point, secondPoint: Point) {
  return Math.hypot(firstPoint.x - secondPoint.x, firstPoint.y - secondPoint.y)
}

function createUnionFootprintEdgeGeometry(
  footprint: WallUnionFootprint,
  elevation: number,
  height: number,
) {
  const geometry = new BufferGeometry()
  const positions: number[] = []
  const addSegment = (start: [number, number, number], end: [number, number, number]) => {
    positions.push(...start, ...end)
  }
  const addRing = (ring: Point[]) => {
    if (ring.length < 2) {
      return
    }

    ring.forEach((point, index) => {
      const nextPoint = ring[(index + 1) % ring.length]
      const bottom: [number, number, number] = [point.x, elevation, point.y]
      const nextBottom: [number, number, number] = [
        nextPoint.x,
        elevation,
        nextPoint.y,
      ]
      const top: [number, number, number] = [point.x, elevation + height, point.y]
      const nextTop: [number, number, number] = [
        nextPoint.x,
        elevation + height,
        nextPoint.y,
      ]

      addSegment(bottom, nextBottom)
      addSegment(top, nextTop)
      addSegment(bottom, top)
    })
  }

  addRing(footprint.outline)
  footprint.holes.forEach(addRing)
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  return geometry
}

function getWallBasis(wall: Wall) {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const length = Math.hypot(dx, dy)
  const unit = length > 0 ? { x: dx / length, y: dy / length } : { x: 1, y: 0 }
  const normal = { x: -unit.y, y: unit.x }

  return { length, normal, unit }
}

function getDistanceAlongWall(wall: Wall, point: Point) {
  const { unit } = getWallBasis(wall)

  return (
    (point.x - wall.start.x) * unit.x +
    (point.y - wall.start.y) * unit.y
  )
}

function getOpeningRectanglesForEdge({
  edge,
  edgeLength,
  edgeUnit,
  height,
  wall,
}: {
  edge: PlanFootprintEdge
  edgeLength: number
  edgeUnit: Point
  height: number
  wall: Wall
}) {
  const wallBasis = getWallBasis(wall)
  const edgeStartWallDistance =
    (edge.start.x - wall.start.x) * wallBasis.unit.x +
    (edge.start.y - wall.start.y) * wallBasis.unit.y
  const edgeEndWallDistance =
    (edge.end.x - wall.start.x) * wallBasis.unit.x +
    (edge.end.y - wall.start.y) * wallBasis.unit.y
  const edgeWallDistanceDelta = edgeEndWallDistance - edgeStartWallDistance
  const edgeRunsWithWall = edgeUnit.x * wallBasis.unit.x + edgeUnit.y * wallBasis.unit.y >= 0
  const wallDistanceToEdgeDistance = (wallDistance: number) => {
    if (Math.abs(edgeWallDistanceDelta) > 0.001) {
      return (
        ((wallDistance - edgeStartWallDistance) / edgeWallDistanceDelta) *
        edgeLength
      )
    }

    return edgeRunsWithWall
      ? wallDistance - edgeStartWallDistance
      : edgeStartWallDistance - wallDistance
  }
  const edgeWallMin = Math.min(edgeStartWallDistance, edgeEndWallDistance)
  const edgeWallMax = Math.max(edgeStartWallDistance, edgeEndWallDistance)
  const openings = (wall.openings ?? [])
    .flatMap((opening) => {
      const openingWallLeft = opening.center - opening.width / 2
      const openingWallRight = opening.center + opening.width / 2
      const clippedWallLeft = Math.max(edgeWallMin, openingWallLeft)
      const clippedWallRight = Math.min(edgeWallMax, openingWallRight)

      if (clippedWallRight <= clippedWallLeft) {
        return []
      }

      const leftDistance = wallDistanceToEdgeDistance(clippedWallLeft)
      const rightDistance = wallDistanceToEdgeDistance(clippedWallRight)
      const bottom = Math.max(0, Math.min(height, opening.bottom))
      const top = Math.max(
        bottom,
        Math.min(height, opening.bottom + opening.height),
      )

      const rectangle = {
        bottom,
        id: opening.id,
        left: Math.max(0, Math.min(leftDistance, rightDistance)),
        modelId: opening.modelId,
        right: Math.min(edgeLength, Math.max(leftDistance, rightDistance)),
        top,
      }

      return rectangle.right - rectangle.left > 0.001 &&
        rectangle.top - rectangle.bottom > 0.001
        ? [rectangle]
        : []
    })

  if (openings.length === 0) {
    return [{ bottom: 0, left: 0, right: edgeLength, top: height }]
  }

  const xBreaks = [
    0,
    edgeLength,
    ...openings.flatMap((opening) => [opening.left, opening.right]),
  ]
    .filter((value) => value >= 0 && value <= edgeLength)
    .sort((first, second) => first - second)
  const yBreaks = [
    0,
    height,
    ...openings.flatMap((opening) => [opening.bottom, opening.top]),
  ]
    .filter((value) => value >= 0 && value <= height)
    .sort((first, second) => first - second)
  const uniqueXBreaks = xBreaks.filter(
    (value, index) => index === 0 || Math.abs(value - xBreaks[index - 1]) > 0.001,
  )
  const uniqueYBreaks = yBreaks.filter(
    (value, index) => index === 0 || Math.abs(value - yBreaks[index - 1]) > 0.001,
  )

  return uniqueXBreaks.slice(0, -1).flatMap((left, xIndex) => {
    const right = uniqueXBreaks[xIndex + 1]
    const centerX = (left + right) / 2

    return uniqueYBreaks.slice(0, -1).flatMap((bottom, yIndex) => {
      const top = uniqueYBreaks[yIndex + 1]
      const centerY = (bottom + top) / 2
      const insideOpening = openings.some(
        (opening) =>
          centerX > opening.left + 0.001 &&
          centerX < opening.right - 0.001 &&
          centerY > opening.bottom + 0.001 &&
          centerY < opening.top - 0.001,
      )

      return insideOpening ? [] : [{ bottom, left, right, top }]
    })
  })
}

function getUniqueSortedOpeningBreaks(values: number[]) {
  const sortedValues = [...values].sort((first, second) => first - second)

  return sortedValues.filter(
    (value, index) =>
      index === 0 || Math.abs(value - sortedValues[index - 1]) > 0.0001,
  )
}

function openingRectanglesContainPoint(
  openings: OpeningRectangle[],
  x: number,
  y: number,
) {
  return openings.some(
    (opening) =>
      x > opening.left + 0.0001 &&
      x < opening.right - 0.0001 &&
      y > opening.bottom + 0.0001 &&
      y < opening.top - 0.0001,
  )
}

function getOpeningBoundarySegmentOpeningId(
  openings: OpeningRectangle[],
  edge: OpeningBoundarySegment['edge'],
  primary: number,
  rangeStart: number,
  rangeEnd: number,
) {
  const matches = openings.filter((opening) => {
    if (edge === 'left') {
      return (
        Math.abs(opening.left - primary) <= 0.0001 &&
        rangeStart >= opening.bottom - 0.0001 &&
        rangeEnd <= opening.top + 0.0001
      )
    }

    if (edge === 'right') {
      return (
        Math.abs(opening.right - primary) <= 0.0001 &&
        rangeStart >= opening.bottom - 0.0001 &&
        rangeEnd <= opening.top + 0.0001
      )
    }

    if (edge === 'bottom') {
      return (
        Math.abs(opening.bottom - primary) <= 0.0001 &&
        rangeStart >= opening.left - 0.0001 &&
        rangeEnd <= opening.right + 0.0001
      )
    }

    return (
      Math.abs(opening.top - primary) <= 0.0001 &&
      rangeStart >= opening.left - 0.0001 &&
      rangeEnd <= opening.right + 0.0001
    )
  })

  return matches.length === 1 ? matches[0].id : undefined
}

function getMergedOpeningBoundarySegments(
  openings: OpeningRectangle[],
  wallHeight: number,
): OpeningBoundarySegment[] {
  const xBreaks = getUniqueSortedOpeningBreaks(
    openings.flatMap((opening) => [opening.left, opening.right]),
  )
  const yBreaks = getUniqueSortedOpeningBreaks(
    openings.flatMap((opening) => [opening.bottom, opening.top]),
  )
  const segments: OpeningBoundarySegment[] = []

  xBreaks.slice(0, -1).forEach((left, xIndex) => {
    const right = xBreaks[xIndex + 1]

    if (right <= left + 0.0001) {
      return
    }

    yBreaks.slice(0, -1).forEach((bottom, yIndex) => {
      const top = yBreaks[yIndex + 1]

      if (top <= bottom + 0.0001) {
        return
      }

      const centerX = (left + right) / 2
      const centerY = (bottom + top) / 2

      if (!openingRectanglesContainPoint(openings, centerX, centerY)) {
        return
      }

      if (!openingRectanglesContainPoint(openings, left - 0.0002, centerY)) {
        segments.push({
          bottom,
          edge: 'left',
          id: `left:${left}:${bottom}:${top}`,
          openingId: getOpeningBoundarySegmentOpeningId(
            openings,
            'left',
            left,
            bottom,
            top,
          ),
          top,
          x: left,
        })
      }

      if (!openingRectanglesContainPoint(openings, right + 0.0002, centerY)) {
        segments.push({
          bottom,
          edge: 'right',
          id: `right:${right}:${bottom}:${top}`,
          openingId: getOpeningBoundarySegmentOpeningId(
            openings,
            'right',
            right,
            bottom,
            top,
          ),
          top,
          x: right,
        })
      }

      if (
        bottom > 0.0001 &&
        !openingRectanglesContainPoint(openings, centerX, bottom - 0.0002)
      ) {
        segments.push({
          edge: 'bottom',
          id: `bottom:${left}:${right}:${bottom}`,
          left,
          openingId: getOpeningBoundarySegmentOpeningId(
            openings,
            'bottom',
            bottom,
            left,
            right,
          ),
          right,
          y: bottom,
        })
      }

      if (
        top < wallHeight - 0.0001 &&
        !openingRectanglesContainPoint(openings, centerX, top + 0.0002)
      ) {
        segments.push({
          edge: 'top',
          id: `top:${left}:${right}:${top}`,
          left,
          openingId: getOpeningBoundarySegmentOpeningId(
            openings,
            'top',
            top,
            left,
            right,
          ),
          right,
          y: top,
        })
      }
    })
  })

  return segments
}

function UnionFootprintWireframe({
  elevation,
  footprint,
  height,
}: {
  elevation: number
  footprint: WallUnionFootprint
  height: number
}) {
  const geometry = useMemo(
    () => createUnionFootprintEdgeGeometry(footprint, elevation, height),
    [elevation, footprint, height],
  )

  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <lineSegments geometry={geometry} renderOrder={8}>
      <lineBasicMaterial color="#334155" depthTest={false} depthWrite={false} />
    </lineSegments>
  )
}

function WallFootprintMeshes({
  castsShadow,
  elevation,
  floorId,
  footprints,
  geometryContextRenderedWalls,
  geometryContextWalls,
  height,
  includeVerticalFaces,
  onRegisterPickTarget,
  rooms,
  selectedWallId,
  selectedSurface,
  sourceWalls,
  surfaceAssignments = [],
  wallKind,
  wireframe,
}: {
  castsShadow: boolean
  elevation: number
  floorId: string
  footprints: WallUnionFootprint[]
  geometryContextRenderedWalls?: RenderedWall[]
  geometryContextWalls?: Wall[]
  height: number
  includeVerticalFaces?: boolean
  onRegisterPickTarget: (target: PickTarget) => () => void
  rooms: DetectedRoom[]
  selectedWallId: string | null
  selectedSurface: SelectableSurface | null
  sourceWalls?: Wall[]
  surfaceAssignments?: SurfaceMaterialAssignment[]
  wallKind: WallKind
  wireframe: boolean
}) {
  const explicitMeshRef = useRef<Object3D>(null!)
  const contextWalls = useMemo(
    () => geometryContextWalls ?? sourceWalls ?? [],
    [geometryContextWalls, sourceWalls],
  )
  const contextRenderedWallsById = useMemo(
    () =>
      new Map(
        (geometryContextRenderedWalls ?? []).map((renderedWall) => [
          renderedWall.wall.id,
          renderedWall,
        ]),
      ),
    [geometryContextRenderedWalls],
  )
  const revealContextWalls = useMemo(() => sourceWalls ?? [], [sourceWalls])
  const exteriorWallSidesByWallId = useMemo(
    () => getExteriorWallSidesByWallId(revealContextWalls, rooms),
    [revealContextWalls, rooms],
  )
  const wallOpeningDepthsByModelId = useMemo(
    () => getWallOpeningDepthsByModelId(revealContextWalls),
    [revealContextWalls],
  )
  const wallFaceMaterialIndices = useMemo(() => {
    const materialIndices = new Map<string, number>()

    contextWalls.forEach((wall) => {
      ;([1, -1] as const).forEach((side) => {
        materialIndices.set(`${wall.id}:${side}`, materialIndices.size + 1)
      })
    })

    return materialIndices
  }, [contextWalls])
  const wallFaceMaterialSlots = useMemo(
    () =>
      Array.from(wallFaceMaterialIndices.entries())
        .map(([slotKey, materialIndex]) => {
          const [wallId, sideText] = slotKey.split(':')
          const side = Number(sideText) as Exclude<SurfaceWallSide, 'both'>
          const wall = contextWalls.find(
            (candidateWall) => candidateWall.id === wallId,
          )
          const assignment = wall
            ? wallKind === 'external'
              ? getExternalWallSlabEdgeMaterialAssignment(
                  surfaceAssignments,
                  wall,
                  side,
                )
              : getWallFaceMaterialAssignmentForSide(
                  getWallMaterialAssignments(surfaceAssignments, wall.id),
                  side,
                  wall.height,
                )
            : undefined
          const material = assignment
            ? surfaceMaterialsById.get(assignment.materialId)
            : undefined

          return {
            assignment,
            key: slotKey,
            material,
            materialIndex,
          }
        })
        .sort(
          (firstSlot, secondSlot) =>
            firstSlot.materialIndex - secondSlot.materialIndex,
        ),
    [contextWalls, wallFaceMaterialIndices, surfaceAssignments],
  )
  const pickGroupTargets = useMemo(() => {
    const targets = new Map<number, SelectableSurface>()
    const adjoiningWallFaceGroups = buildRoomWallFaceGroups(
      contextWalls.flatMap((wall) => {
        const dx = wall.end.x - wall.start.x
        const dy = wall.end.y - wall.start.y
        const length = Math.hypot(dx, dy)

        if (length <= 0.000001) {
          return []
        }

        const normal = { x: -dy / length, y: dx / length }

        return ([1, -1] as const).flatMap((side) => {
          const roomSignatures = new Set(
            [0.2, 0.5, 0.8].flatMap((amount) => {
              const room = getRenderableRoomContainingPoint(rooms, {
                x:
                  wall.start.x + dx * amount +
                  normal.x * side * (wall.thickness / 2 + 0.08),
                y:
                  wall.start.y + dy * amount +
                  normal.y * side * (wall.thickness / 2 + 0.08),
              })

              return room ? [room.signature] : []
            }),
          )

          return roomSignatures.size === 1
            ? [{
                roomSignature: [...roomSignatures][0],
                wallFace: { side, wallId: wall.id },
              }]
            : []
        })
      }),
    )

    wallFaceMaterialIndices.forEach((materialIndex, slotKey) => {
      const [wallId, sideText] = slotKey.split(':')
      const side = Number(sideText) as Exclude<SurfaceWallSide, 'both'>

      targets.set(materialIndex, {
        adjoiningWallFaces: adjoiningWallFaceGroups.get(`${wallId}:${side}`),
        floorId,
        side,
        type: 'wall-face',
        wallId,
      })
    })

    return targets
  }, [contextWalls, floorId, rooms, wallFaceMaterialIndices])
  const resolveFallbackPickSurface = useMemo(
    () => (point: Vector3) => {
      const wallFace = findClosestWallFace({ x: point.x, y: point.z }, contextWalls)
      if (!wallFace) return null
      const materialIndex = wallFaceMaterialIndices.get(
        `${wallFace.wallId}:${wallFace.side}`,
      )
      return materialIndex === undefined
        ? null
        : pickGroupTargets.get(materialIndex) ?? null
    },
    [contextWalls, pickGroupTargets, wallFaceMaterialIndices],
  )
  const selectedWallForHighlight =
    selectedWallId
      ? contextWalls.find((wall) => wall.id === selectedWallId) ?? null
      : selectedSurface?.type === 'wall-face'
        ? contextWalls.find((wall) => wall.id === selectedSurface.wallId) ?? null
        : null
  const materialGroupCount = Math.max(1, 1 + Math.max(0, ...wallFaceMaterialIndices.values()))
  const hasExternalWallFaceAssignments =
    wallKind === 'external' &&
    (sourceWalls ?? []).some((wall) =>
      getWallMaterialAssignments(surfaceAssignments, wall.id).length > 0,
    )
  const useExplicitGeometry =
    wallKind === 'internal' ||
    (wallKind === 'external' &&
      ((sourceWalls ?? []).some(hasWallOpenings) || hasExternalWallFaceAssignments))
  const explicitGeometry = useMemo(
    () =>
      useExplicitGeometry
        ? createWallFootprintGeometryWithOpenings(
            footprints,
            height,
            contextWalls,
            contextRenderedWallsById,
            wallFaceMaterialIndices,
            surfaceAssignments,
            revealContextWalls,
            includeVerticalFaces ?? wallKind !== 'internal',
            wallKind !== 'external',
            exteriorWallSidesByWallId,
            wallOpeningDepthsByModelId,
            new Set(wallFaceMaterialSlots.filter(slot => !slot.material).map(slot => slot.materialIndex)),
          )
        : null,
    [
      footprints,
      height,
      contextWalls,
      contextRenderedWallsById,
      revealContextWalls,
      surfaceAssignments,
      includeVerticalFaces,
      useExplicitGeometry,
      wallFaceMaterialIndices,
      wallFaceMaterialSlots,
      exteriorWallSidesByWallId,
      wallOpeningDepthsByModelId,
    ],
  )
  const selectedHighlightMaterialIndices = useMemo(() => {
    const presentMaterialIndices = new Set(
      explicitGeometry?.groups.map((group) => group.materialIndex ?? 0) ?? [],
    )

    if (
      selectedSurface?.type === 'wall-face' &&
      !selectedWallId
    ) {
      return (
        selectedSurface.wallFaces ?? [
          { side: selectedSurface.side, wallId: selectedSurface.wallId },
        ]
      ).flatMap((wallFace) => {
        const materialIndex = wallFaceMaterialIndices.get(
          `${wallFace.wallId}:${wallFace.side}`,
        )

        return materialIndex !== undefined &&
          presentMaterialIndices.has(materialIndex)
          ? [materialIndex]
          : []
      })
    }

    const wallId =
      selectedWallId ??
      (selectedSurface?.type === 'wall-face' ? selectedSurface.wallId : null)

    if (!wallId) {
      return []
    }

    return Array.from(wallFaceMaterialIndices.entries())
      .filter(
        ([slotKey, materialIndex]) =>
          slotKey.startsWith(`${wallId}:`) &&
          presentMaterialIndices.has(materialIndex),
      )
      .map(([, materialIndex]) => materialIndex)
  }, [
    explicitGeometry,
    selectedSurface,
    selectedWallId,
    wallFaceMaterialIndices,
  ])
  const unionMeshes = useMemo(
    () =>
      footprints
        .filter((footprint) => footprint.outline.length >= 3)
        .map((footprint) => ({
          footprint,
          shape: createPlanShapeWithHoles(footprint),
        })),
    [footprints],
  )

  useEffect(
    () => () => {
      explicitGeometry?.dispose()
    },
    [explicitGeometry],
  )
  useEffect(() => {
    if (!WALL_RENDER_DEBUG_ENABLED) {
      return
    }

    const footprintEdges = buildFootprintEdgeDebugEntries({
      floorId,
      footprints,
      sourceWalls: sourceWalls ?? [],
      wallKind,
      walls: contextWalls,
    })
    const materialSources = [
      { materialIndex: 0, source: 'generic' },
      ...Array.from(wallFaceMaterialIndices.entries()).map(
        ([slotKey, materialIndex]) => ({
          materialIndex,
          source: slotKey,
        }),
      ),
    ].sort(
      (firstSource, secondSource) =>
        firstSource.materialIndex - secondSource.materialIndex,
    )
    const footprintFaces = buildFootprintFaceDebugEntries({
      floorId,
      geometry: explicitGeometry,
      kind: wallKind,
      materialSources,
    })
    const positionAttribute = explicitGeometry?.getAttribute('position')
    const geometryGroups =
      explicitGeometry && positionAttribute instanceof Float32BufferAttribute
        ? explicitGeometry.groups.slice(0, 80).map((group) => {
            const vertices = Array.from(
              { length: Math.min(group.count, 6) },
              (_, vertexOffset) => {
                const index = group.start + vertexOffset

                return [
                  Number(positionAttribute.getX(index).toFixed(3)),
                  Number(positionAttribute.getY(index).toFixed(3)),
                  Number(positionAttribute.getZ(index).toFixed(3)),
                ]
              },
            )

            return {
              count: group.count,
              materialIndex: group.materialIndex ?? 0,
              source:
                materialSources.find(
                  (candidateSource) =>
                    candidateSource.materialIndex === (group.materialIndex ?? 0),
                )?.source ?? 'unknown',
              start: group.start,
              vertices,
            }
          })
        : []

    footprintFaceDebugEntries.set(
      `${floorId}:${wallKind}:${(sourceWalls ?? []).map((wall) => wall.id).join(',')}`,
      footprintFaces,
    )
    footprintEdgeDebugEntries.set(
      `${floorId}:${wallKind}:${(sourceWalls ?? []).map((wall) => wall.id).join(',')}`,
      footprintEdges,
    )
    recordWallRenderDebug(
      'wall-renderer:footprint',
      `floor=${floorId} kind=${wallKind} sourceWalls=${(sourceWalls ?? []).map((wall) => wall.id).join(',')}`,
      JSON.stringify({
        edgeCount: footprintEdges.length,
        groupCount: explicitGeometry?.groups.length ?? 0,
        groups: geometryGroups,
        includeHoleVerticalFaces: wallKind !== 'external',
        includeVerticalFaces: includeVerticalFaces ?? wallKind !== 'internal',
        materialSources,
        materialGroupCount,
        outlines: footprints.map((footprint) =>
          footprint.outline.map((point) => [
            Number(point.x.toFixed(3)),
            Number(point.y.toFixed(3)),
          ]),
        ),
        useExplicitGeometry,
      }),
    )
  }, [
    contextWalls,
    explicitGeometry,
    floorId,
    footprints,
    includeVerticalFaces,
    materialGroupCount,
    sourceWalls,
    useExplicitGeometry,
    wallFaceMaterialIndices,
    wallKind,
  ])
  useEffect(() => {
    const object = explicitMeshRef.current

    if (!useExplicitGeometry || !explicitGeometry || pickGroupTargets.size === 0) {
      return undefined
    }

    return onRegisterPickTarget({
      blocksCollision: false,
      floorId,
      groupTargets: pickGroupTargets,
      kind: 'material-groups',
      object,
      resolveFallbackSurface: resolveFallbackPickSurface,
    })
  }, [
    explicitGeometry,
    floorId,
    onRegisterPickTarget,
    pickGroupTargets,
    resolveFallbackPickSurface,
    useExplicitGeometry,
  ])

  if (useExplicitGeometry && explicitGeometry) {
    return (
      <group>
        <mesh
          ref={explicitMeshRef}
          castShadow={castsShadow}
          frustumCulled={false}
          geometry={explicitGeometry}
          position={[0, elevation, 0]}
          receiveShadow={castsShadow}
          renderOrder={2}
          userData={{ houseDesignerRole: `wall-footprint-${wallKind}` }}
        >
          {wireframe ? (
            <meshBasicMaterial
              color="#94a3b8"
              depthWrite={false}
              opacity={0.02}
              transparent
            />
          ) : (
            <>
              <DefaultWallMaterial
                attach="material-0"
                side={DoubleSide}
                wireframe={false}
              />
              {wallFaceMaterialSlots.map((slot) =>
                slot.assignment && slot.material ? (
                  <SurfaceMeshStandardMaterial
                    key={slot.key}
                    attach={`material-${slot.materialIndex}`}
                    assignment={slot.assignment}
                    material={slot.material}
                    polygonOffsetFactor={0}
                    polygonOffsetUnits={0}
                    side={DoubleSide}
                    textureQuality={getWallSurfaceTextureQuality(slot.material)}
                    wireframe={wireframe}
                  />
                ) : (
                  <DefaultWallMaterial
                    key={slot.key}
                    attach={`material-${slot.materialIndex}`}
                    side={DoubleSide}
                    wireframe={false}
                  />
                ),
              )}
            </>
          )}
        </mesh>
        {selectedWallForHighlight && selectedHighlightMaterialIndices.length > 0 ? (
          <mesh
            frustumCulled={false}
            geometry={explicitGeometry}
            position={[0, elevation, 0]}
            renderOrder={9}
            userData={{ houseDesignerRole: `wall-footprint-highlight-${wallKind}`, selectionDecoration: true }}
          >
            <FootprintMaterialGroupHighlight
              materialCount={materialGroupCount}
              selectedMaterialIndices={selectedHighlightMaterialIndices}
            />
          </mesh>
        ) : null}
        {wireframe
          ? footprints.map((footprint, index) => (
              <UnionFootprintWireframe
                key={index}
                elevation={elevation}
                footprint={footprint}
                height={height}
              />
            ))
          : null}
      </group>
    )
  }

  if (unionMeshes.length === 0) {
    return null
  }

  return (
    <group>
      {unionMeshes.map(({ footprint, shape }, index) => (
        <group key={index}>
          <mesh
            castShadow={castsShadow}
            frustumCulled={false}
            position={[0, elevation, 0]}
            receiveShadow={castsShadow}
            rotation={[-Math.PI / 2, 0, 0]}
            renderOrder={2}
            userData={{ houseDesignerRole: `wall-footprint-extrude-${wallKind}` }}
          >
            <extrudeGeometry
              args={[
                shape,
                {
                  bevelEnabled: false,
                  depth: height,
                },
              ]}
            />
            {wireframe ? (
              <meshBasicMaterial
                color="#94a3b8"
                depthWrite={false}
                opacity={0.02}
                transparent
              />
            ) : (
              <DefaultWallMaterial wireframe={false} />
            )}
          </mesh>
          {wireframe ? (
            <UnionFootprintWireframe
              elevation={elevation}
              footprint={footprint}
              height={height}
            />
          ) : null}
        </group>
      ))}
    </group>
  )
}

type PlanFootprintEdge = {
  end: Point
  start: Point
}

type FootprintEdgeWallSideMatch = {
  coverage: number
  offsetError: number
  projectUvFromWall?: boolean
  side: Exclude<SurfaceWallSide, 'both'>
  wall: Wall
}

type FootprintEdgeWallSideSegment = {
  left: number
  match: FootprintEdgeWallSideMatch | null
  right: number
}

function FootprintMaterialGroupHighlight({
  materialCount,
  selectedMaterialIndices,
}: {
  materialCount: number
  selectedMaterialIndices: number[]
}) {
  const selectedMaterialIndexSet = new Set(selectedMaterialIndices)

  return (
    <>
      {Array.from({ length: materialCount }).map((_, index) =>
        selectedMaterialIndexSet.has(index) ? (
          <meshBasicMaterial
            key={index}
            attach={`material-${index}`}
            color={MODEL_OUTLINE_COLOR}
            colorWrite
            depthWrite={false}
            opacity={0.26}
            polygonOffset
            polygonOffsetFactor={-4}
            polygonOffsetUnits={-4}
            side={DoubleSide}
            transparent
          />
        ) : (
          <meshBasicMaterial
            key={index}
            attach={`material-${index}`}
            color="#000000"
            colorWrite={false}
            depthWrite={false}
            opacity={0}
            side={DoubleSide}
            transparent
          />
        ),
      )}
    </>
  )
}

function getEdgeMetrics(edge: PlanFootprintEdge) {
  const dx = edge.end.x - edge.start.x
  const dy = edge.end.y - edge.start.y
  const length = Math.hypot(dx, dy)

  return length > 0
    ? {
        dx,
        dy,
        length,
        unit: {
          x: dx / length,
          y: dy / length,
        },
      }
    : null
}

function getFootprintEdgeWallSideMatch(
  edge: PlanFootprintEdge,
  wall: Wall,
  side: Exclude<SurfaceWallSide, 'both'>,
  minimumCoverage = 0.55,
) {
  const metrics = getEdgeMetrics(edge)
  const { length: wallLength, normal, unit } = getWallBasis(wall)

  if (!metrics || wallLength < 0.001) {
    return null
  }

  const parallel = Math.abs(metrics.unit.x * unit.x + metrics.unit.y * unit.y)

  if (parallel < 0.94) {
    return null
  }

  const midpoint = {
    x: (edge.start.x + edge.end.x) / 2,
    y: (edge.start.y + edge.end.y) / 2,
  }
  const sideOffset =
    (midpoint.x - wall.start.x) * normal.x +
    (midpoint.y - wall.start.y) * normal.y
  const targetSideOffset = side * wall.thickness / 2
  const offsetError = Math.abs(sideOffset - targetSideOffset)

  if (offsetError > Math.max(0.02, wall.thickness * 0.2)) {
    return null
  }

  const startDistance =
    (edge.start.x - wall.start.x) * unit.x +
    (edge.start.y - wall.start.y) * unit.y
  const endDistance =
    (edge.end.x - wall.start.x) * unit.x +
    (edge.end.y - wall.start.y) * unit.y
  const minDistance = Math.min(startDistance, endDistance)
  const maxDistance = Math.max(startDistance, endDistance)
  const extensionTolerance = Math.max(0.02, wall.thickness * 1.5)
  const overlapStart = Math.max(minDistance, -extensionTolerance)
  const overlapEnd = Math.min(maxDistance, wallLength + extensionTolerance)
  const overlapLength = Math.max(0, overlapEnd - overlapStart)
  const coverage = overlapLength / metrics.length

  if (coverage < minimumCoverage) {
    return null
  }

  return {
    coverage,
    offsetError,
    side,
    wall,
  }
}

function footprintEdgeMatchesWallSide(
  edge: PlanFootprintEdge,
  wall: Wall,
  side: Exclude<SurfaceWallSide, 'both'>,
) {
  return Boolean(getFootprintEdgeWallSideMatch(edge, wall, side))
}

function getFootprintEdgeOpeningContext(
  edge: PlanFootprintEdge,
  walls: Wall[],
) {
  for (const wall of walls) {
    if (!hasWallOpenings(wall)) {
      continue
    }

    for (const side of [1, -1] as const) {
      if (footprintEdgeMatchesWallSide(edge, wall, side)) {
        return { side, wall }
      }
    }
  }

  return null
}

function getFootprintEdgeWallSideContext(
  edge: PlanFootprintEdge,
  walls: Wall[],
) {
  let bestMatch: FootprintEdgeWallSideMatch | null = null

  for (const wall of walls) {
    for (const side of [1, -1] as const) {
      const match = getFootprintEdgeWallSideMatch(edge, wall, side)

      if (!match) {
        continue
      }

      if (
        !bestMatch ||
        match.coverage > bestMatch.coverage + 0.001 ||
        (Math.abs(match.coverage - bestMatch.coverage) <= 0.001 &&
          match.offsetError < bestMatch.offsetError)
      ) {
        bestMatch = match
      }
    }
  }

  return bestMatch
}

function getShortFootprintEdgeAdjacentWallSideContext(
  edge: PlanFootprintEdge,
  walls: Wall[],
  options: { shortOnly?: boolean } = {},
): FootprintEdgeWallSideMatch | null {
  const metrics = getEdgeMetrics(edge)

  if (!metrics || metrics.length < 0.001) {
    return null
  }

  const maxThickness = Math.max(0, ...walls.map((wall) => wall.thickness))

  if (options.shortOnly !== false && metrics.length > Math.max(0.04, maxThickness * 1.35)) {
    return null
  }

  const midpoint = {
    x: (edge.start.x + edge.end.x) / 2,
    y: (edge.start.y + edge.end.y) / 2,
  }
  let bestMatch: FootprintEdgeWallSideMatch | null = null

  walls.forEach((wall) => {
    const { length, normal, unit } = getWallBasis(wall)

    if (length < 0.001) {
      return
    }

    ;([1, -1] as const).forEach((side) => {
      const sideOffset = side * wall.thickness / 2
      const sideStart = {
        x: wall.start.x + normal.x * sideOffset,
        y: wall.start.y + normal.y * sideOffset,
      }
      const sideEnd = {
        x: wall.end.x + normal.x * sideOffset,
        y: wall.end.y + normal.y * sideOffset,
      }
      const distanceToSide = getDistanceToSegment(midpoint, sideStart, sideEnd)
      const distanceAlongSide =
        (midpoint.x - sideStart.x) * unit.x +
        (midpoint.y - sideStart.y) * unit.y
      const tolerance = Math.max(0.025, wall.thickness * 0.75)

      if (
        distanceToSide > tolerance ||
        distanceAlongSide < -wall.thickness ||
        distanceAlongSide > length + wall.thickness
      ) {
        return
      }

      const match: FootprintEdgeWallSideMatch = {
        coverage: 1,
        offsetError: distanceToSide,
        projectUvFromWall: true,
        side,
        wall,
      }

      if (
        !bestMatch ||
        match.offsetError < bestMatch.offsetError ||
        (Math.abs(match.offsetError - bestMatch.offsetError) <= 0.001 &&
          match.wall.id.localeCompare(bestMatch.wall.id) < 0)
      ) {
        bestMatch = match
      }
    })
  })

  return bestMatch
}

function getFootprintEdgeWallSideSegments(
  edge: PlanFootprintEdge,
  walls: Wall[],
): FootprintEdgeWallSideSegment[] {
  const metrics = getEdgeMetrics(edge)

  if (!metrics || metrics.length < 0.001) {
    return []
  }

  const edgeNormal = { x: -metrics.unit.y, y: metrics.unit.x }
  const candidates: Array<FootprintEdgeWallSideMatch & {
    left: number
    right: number
  }> = []

  const collectCandidates = (allowAbuttingEndpointExtension: boolean) => {
    for (const wall of walls) {
      const { length: wallLength, normal, unit } = getWallBasis(wall)

      if (wallLength < 0.001) {
        continue
      }

      const parallel = Math.abs(metrics.unit.x * unit.x + metrics.unit.y * unit.y)

      if (parallel < 0.94) {
        continue
      }

      for (const side of [1, -1] as const) {
        const sideOffset = side * wall.thickness / 2
        const sideStart = {
          x: wall.start.x + normal.x * sideOffset,
          y: wall.start.y + normal.y * sideOffset,
        }
        const sideEnd = {
          x: wall.end.x + normal.x * sideOffset,
          y: wall.end.y + normal.y * sideOffset,
        }
        const offsetError = Math.abs(
          (sideStart.x - edge.start.x) * edgeNormal.x +
            (sideStart.y - edge.start.y) * edgeNormal.y,
        )

        if (offsetError > Math.max(0.02, wall.thickness * 0.2)) {
          continue
        }

        const startDistance =
          (sideStart.x - edge.start.x) * metrics.unit.x +
          (sideStart.y - edge.start.y) * metrics.unit.y
        const endDistance =
          (sideEnd.x - edge.start.x) * metrics.unit.x +
          (sideEnd.y - edge.start.y) * metrics.unit.y
        const endpointDistances = [sideStart, sideEnd].map((point) => ({
          along:
            (point.x - edge.start.x) * metrics.unit.x +
            (point.y - edge.start.y) * metrics.unit.y,
          offset: Math.abs(
            (point.x - edge.start.x) * edgeNormal.x +
              (point.y - edge.start.y) * edgeNormal.y,
          ),
        }))
        const endpointTouchesEdge = endpointDistances.some(
          (endpointDistance) =>
            endpointDistance.offset <= Math.max(0.02, wall.thickness * 0.2) &&
            endpointDistance.along >= -wall.thickness &&
            endpointDistance.along <= metrics.length + wall.thickness,
        )
        const extensionTolerance =
          allowAbuttingEndpointExtension && endpointTouchesEdge
            ? Math.max(0.02, wall.thickness)
            : Math.max(0.005, wall.thickness * 0.05)
        const left = Math.max(
          0,
          Math.min(startDistance, endDistance) - extensionTolerance,
        )
        const right = Math.min(
          metrics.length,
          Math.max(startDistance, endDistance) + extensionTolerance,
        )
        const overlapLength = right - left

        if (overlapLength <= 0.001) {
          continue
        }

        candidates.push({
          coverage: overlapLength / metrics.length,
          left,
          offsetError,
          projectUvFromWall: allowAbuttingEndpointExtension && endpointTouchesEdge,
          right,
          side,
          wall,
        })
      }
    }
  }

  collectCandidates(false)

  if (candidates.length === 0) {
    collectCandidates(true)
  }

  if (candidates.length === 0) {
    return [
      {
        left: 0,
        match: null,
        right: metrics.length,
      },
    ]
  }

  const breaks = [0, metrics.length, ...candidates.flatMap((candidate) => [
    candidate.left,
    candidate.right,
  ])]
    .filter((value) => value >= 0 && value <= metrics.length)
    .sort((first, second) => first - second)
  const uniqueBreaks = breaks.filter(
    (value, index) => index === 0 || Math.abs(value - breaks[index - 1]) > 0.001,
  )

  return uniqueBreaks.slice(0, -1).flatMap((left, index) => {
    const right = uniqueBreaks[index + 1]

    if (right - left <= 0.001) {
      return []
    }

    const midpoint = (left + right) / 2
    const match =
      candidates
        .filter(
          (candidate) =>
            midpoint >= candidate.left - 0.001 &&
            midpoint <= candidate.right + 0.001,
        )
        .sort(
          (first, second) =>
            first.offsetError - second.offsetError ||
            second.coverage - first.coverage ||
            first.wall.id.localeCompare(second.wall.id),
        )[0] ?? null

    return [
      {
        left,
        match,
        right,
      },
    ]
  })
}

function buildFootprintFaceDebugEntries({
  floorId,
  geometry,
  kind,
  materialSources,
}: {
  floorId: string
  geometry: BufferGeometry | null
  kind: WallKind
  materialSources: Array<{ materialIndex: number; source: string }>
}): FootprintFaceDebugEntry[] {
  const positionAttribute = geometry?.getAttribute('position')

  if (!(positionAttribute instanceof Float32BufferAttribute)) {
    return []
  }

  const groups = geometry?.groups ?? []

  return groups.map((group) => {
    const bounds = {
      maxX: -Infinity,
      maxY: -Infinity,
      maxZ: -Infinity,
      minX: Infinity,
      minY: Infinity,
      minZ: Infinity,
    }

    for (let index = group.start; index < group.start + group.count; index += 1) {
      const x = positionAttribute.getX(index)
      const y = positionAttribute.getY(index)
      const z = positionAttribute.getZ(index)

      bounds.minX = Math.min(bounds.minX, x)
      bounds.minY = Math.min(bounds.minY, y)
      bounds.minZ = Math.min(bounds.minZ, z)
      bounds.maxX = Math.max(bounds.maxX, x)
      bounds.maxY = Math.max(bounds.maxY, y)
      bounds.maxZ = Math.max(bounds.maxZ, z)
    }

    const materialIndex = group.materialIndex ?? 0

    return {
      count: group.count,
      floorId,
      kind,
      materialIndex,
      maxX: roundDebugMeters(bounds.maxX),
      maxY: roundDebugMeters(bounds.maxY),
      maxZ: roundDebugMeters(bounds.maxZ),
      minX: roundDebugMeters(bounds.minX),
      minY: roundDebugMeters(bounds.minY),
      minZ: roundDebugMeters(bounds.minZ),
      source:
        materialSources.find(
          (candidateSource) => candidateSource.materialIndex === materialIndex,
        )?.source ?? 'unknown',
      start: group.start,
    }
  })
}

function buildFootprintEdgeDebugEntries({
  floorId,
  footprints,
  sourceWalls,
  wallKind,
  walls,
}: {
  floorId: string
  footprints: WallUnionFootprint[]
  sourceWalls: Wall[]
  wallKind: WallKind
  walls: Wall[]
}): FootprintEdgeDebugEntry[] {
  const sourceWallIds = sourceWalls.map((wall) => wall.id).join(',')
  const matchingWalls = sourceWalls.length > 0 ? sourceWalls : walls

  return footprints.flatMap((footprint, footprintIndex) =>
    [footprint.outline, ...footprint.holes].flatMap((ring, ringIndex) =>
      ring.flatMap((start, edgeIndex) => {
        const end = ring[(edgeIndex + 1) % ring.length]
        const edge = { end, start }
        const metrics = getEdgeMetrics(edge)

        if (!metrics || metrics.length < 0.001) {
          return []
        }

        const outward = getFootprintEdgeOutwardNormal(edge, metrics, footprint)
        const edgeSegments = getFootprintEdgeWallSideSegments(edge, matchingWalls)

        return edgeSegments.map((segment) => {
          const segmentStart = {
            x: start.x + metrics.unit.x * segment.left,
            y: start.y + metrics.unit.y * segment.left,
          }
          const segmentEnd = {
            x: start.x + metrics.unit.x * segment.right,
            y: start.y + metrics.unit.y * segment.right,
          }
          const segmentEdge = {
            end: segmentEnd,
            start: segmentStart,
          }
          const match =
            segment.match ??
            getFootprintEdgeWallSideContext(segmentEdge, matchingWalls) ??
            getShortFootprintEdgeAdjacentWallSideContext(segmentEdge, matchingWalls, {
              shortOnly: false,
            })

          return {
            edgeIndex,
            endX: roundDebugMeters(segmentEnd.x),
            endY: roundDebugMeters(segmentEnd.y),
            floorId,
            isHole: ringIndex > 0,
            kind: wallKind,
            length: roundDebugMeters(segment.right - segment.left),
            matchSide: match?.side,
            matchWallId: match?.wall.id,
            normalX: roundDebugMeters(outward.x),
            normalY: roundDebugMeters(outward.y),
            ringIndex,
            sourceWalls: sourceWallIds,
            startX: roundDebugMeters(segmentStart.x),
            startY: roundDebugMeters(segmentStart.y),
          } satisfies FootprintEdgeDebugEntry
        })
      }),
    ).map((entry) => ({
      ...entry,
      edgeIndex: footprintIndex * 1000 + entry.ringIndex * 100 + entry.edgeIndex,
    })),
  )
}

function isPointInsideFootprintSolid(point: Point, footprint: WallUnionFootprint) {
  return (
    isPointInsidePolygon(point, footprint.outline) &&
    !footprint.holes.some((hole) => isPointInsidePolygon(point, hole))
  )
}

function getFootprintEdgeOutwardNormal(
  edge: PlanFootprintEdge,
  metrics: NonNullable<ReturnType<typeof getEdgeMetrics>>,
  footprint: WallUnionFootprint,
) {
  const leftNormal = { x: -metrics.unit.y, y: metrics.unit.x }
  const rightNormal = { x: metrics.unit.y, y: -metrics.unit.x }
  const midpoint = {
    x: (edge.start.x + edge.end.x) / 2,
    y: (edge.start.y + edge.end.y) / 2,
  }
  const sampleDistance = 0.02
  const leftSample = {
    x: midpoint.x + leftNormal.x * sampleDistance,
    y: midpoint.y + leftNormal.y * sampleDistance,
  }

  return isPointInsideFootprintSolid(leftSample, footprint)
    ? rightNormal
    : leftNormal
}

function createWallFootprintGeometryWithOpenings(
  footprints: WallUnionFootprint[],
  height: number,
  walls: Wall[],
  renderedWallsById = new Map<string, RenderedWall>(),
  wallFaceMaterialIndices = new Map<string, number>(),
  surfaceAssignments: SurfaceMaterialAssignment[] = [],
  revealWalls = walls,
  includeVerticalFaces = true,
  includeHoleVerticalFaces = true,
  exteriorWallSidesByWallId = new Map<string, WallSide>(),
  wallOpeningDepthsByModelId = new Map<string, number>(),
  gridSlots = new Set<number>(),
) {
  const geometry = new BufferGeometry()
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const addVertex = (
    position: [number, number, number],
    normal: [number, number, number],
    uv: [number, number],
  ) => {
    positions.push(...position)
    normals.push(...normal)
    uvs.push(...uv)
  }
  const addQuad = (
    corners: Array<[number, number, number]>,
    normal: [number, number, number],
    uvCorners: Array<[number, number]>,
    materialIndex = 0,
  ) => {
    const firstEdge = [
      corners[1][0] - corners[0][0],
      corners[1][1] - corners[0][1],
      corners[1][2] - corners[0][2],
    ]
    const secondEdge = [
      corners[2][0] - corners[0][0],
      corners[2][1] - corners[0][1],
      corners[2][2] - corners[0][2],
    ]
    const geometricNormal = [
      firstEdge[1] * secondEdge[2] - firstEdge[2] * secondEdge[1],
      firstEdge[2] * secondEdge[0] - firstEdge[0] * secondEdge[2],
      firstEdge[0] * secondEdge[1] - firstEdge[1] * secondEdge[0],
    ]
    const normalDot =
      geometricNormal[0] * normal[0] +
      geometricNormal[1] * normal[1] +
      geometricNormal[2] * normal[2]
    const indices = normalDot >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]
    const startVertex = positions.length / 3

    indices.forEach((cornerIndex) =>
      addVertex(corners[cornerIndex], normal, uvCorners[cornerIndex]),
    )
    geometry.addGroup(startVertex, indices.length, materialIndex)
  }
  const addTriangle = (
    corners: Array<[number, number, number]>,
    normal: [number, number, number],
    uvCorners: Array<[number, number]>,
    materialIndex = 0,
  ) => {
    const firstEdge = [
      corners[1][0] - corners[0][0],
      corners[1][1] - corners[0][1],
      corners[1][2] - corners[0][2],
    ]
    const secondEdge = [
      corners[2][0] - corners[0][0],
      corners[2][1] - corners[0][1],
      corners[2][2] - corners[0][2],
    ]
    const geometricNormal = [
      firstEdge[1] * secondEdge[2] - firstEdge[2] * secondEdge[1],
      firstEdge[2] * secondEdge[0] - firstEdge[0] * secondEdge[2],
      firstEdge[0] * secondEdge[1] - firstEdge[1] * secondEdge[0],
    ]
    const normalDot =
      geometricNormal[0] * normal[0] +
      geometricNormal[1] * normal[1] +
      geometricNormal[2] * normal[2]
    const indices = normalDot >= 0 ? [0, 1, 2] : [0, 2, 1]
    const startVertex = positions.length / 3

    indices.forEach((cornerIndex) =>
      addVertex(corners[cornerIndex], normal, uvCorners[cornerIndex]),
    )
    geometry.addGroup(startVertex, indices.length, materialIndex)
  }
  const matchingWalls = revealWalls.length > 0 ? revealWalls : walls

  for (const footprint of footprints) {
    const holes = footprint.holes.map((hole) =>
      hole.map((point) => new Vector2(point.x, point.y)),
    )
    const capPoints = [
      ...footprint.outline,
      ...footprint.holes.flatMap((hole) => hole),
    ]
    const triangles = ShapeUtils.triangulateShape(
      footprint.outline.map((point) => new Vector2(point.x, point.y)),
      holes,
    )

    triangles.forEach(([firstIndex, secondIndex, thirdIndex]) => {
      const first = capPoints[firstIndex]
      const second = capPoints[secondIndex]
      const third = capPoints[thirdIndex]

      addTriangle(
        [
          [first.x, height, first.y],
          [second.x, height, second.y],
          [third.x, height, third.y],
        ],
        [0, 1, 0],
        [[.5, .5], [.5, .5], [.5, .5]],
      )
    })

    if (includeVerticalFaces) {
      const verticalRings = includeHoleVerticalFaces
        ? [footprint.outline, ...footprint.holes]
        : [footprint.outline]

      verticalRings.forEach((ring) => {
        ring.forEach((start, index) => {
          const end = ring[(index + 1) % ring.length]
          const edge = { end, start }
          const metrics = getEdgeMetrics(edge)

          if (!metrics || metrics.length < 0.001) {
            return
          }

          const outward = getFootprintEdgeOutwardNormal(edge, metrics, footprint)
          const edgeSegments = getFootprintEdgeWallSideSegments(edge, matchingWalls)

          edgeSegments.forEach((edgeSegment) => {
            const segmentLength = edgeSegment.right - edgeSegment.left

            if (segmentLength <= 0.001) {
              return
            }

            const segmentEdge = {
              start: {
                x: start.x + metrics.unit.x * edgeSegment.left,
                y: start.y + metrics.unit.y * edgeSegment.left,
              },
              end: {
                x: start.x + metrics.unit.x * edgeSegment.right,
                y: start.y + metrics.unit.y * edgeSegment.right,
              },
            }
            const wallSideContext =
              edgeSegment.match ??
              getFootprintEdgeWallSideContext(segmentEdge, matchingWalls) ??
              getShortFootprintEdgeAdjacentWallSideContext(segmentEdge, matchingWalls, {
                shortOnly: false,
              })
            const openingContext =
              wallSideContext && hasWallOpenings(wallSideContext.wall)
                ? { side: wallSideContext.side, wall: wallSideContext.wall }
                : getFootprintEdgeOpeningContext(segmentEdge, matchingWalls)
            const rectangles = openingContext
              ? getOpeningRectanglesForEdge({
                  edge: segmentEdge,
                  edgeLength: segmentLength,
                  edgeUnit: metrics.unit,
                  height,
                  wall: openingContext.wall,
                })
              : [{ bottom: 0, left: 0, right: segmentLength, top: height }]
            const wallMaterialAssignments = wallSideContext
              ? getWallMaterialAssignments(surfaceAssignments, wallSideContext.wall.id)
              : []

            rectangles.forEach((rectangle) => {
              const yBreaks = [
                rectangle.bottom,
                rectangle.top,
                ...wallMaterialAssignments.flatMap((assignment) => {
                  const coverageHeight = assignment.coverageHeight ?? height

                  return coverageHeight > rectangle.bottom + 0.001 &&
                    coverageHeight < rectangle.top - 0.001
                    ? [coverageHeight]
                    : []
                }),
              ].sort((firstBreak, secondBreak) => firstBreak - secondBreak)
              const uniqueYBreaks = yBreaks.filter(
                (value, valueIndex) =>
                  valueIndex === 0 ||
                  Math.abs(value - yBreaks[valueIndex - 1]) > 0.001,
              )

              uniqueYBreaks.slice(0, -1).forEach((bottom, yIndex) => {
                const top = uniqueYBreaks[yIndex + 1]
                const materialIndex = wallSideContext
                  ? wallFaceMaterialIndices.get(
                      `${wallSideContext.wall.id}:${wallSideContext.side}`,
                    ) ?? 0
                  : 0
                const uvLeft = edgeSegment.left + rectangle.left
                const uvRight = edgeSegment.left + rectangle.right
                const leftBottom = {
                  x: start.x + metrics.unit.x * uvLeft,
                  y: start.y + metrics.unit.y * uvLeft,
                }
                const rightBottom = {
                  x: start.x + metrics.unit.x * uvRight,
                  y: start.y + metrics.unit.y * uvRight,
                }
                const getWallSideUvCoordinate = (
                  point: Point,
                  fallbackUv: number,
                ) => {
                  if (!wallSideContext) {
                    return fallbackUv
                  }
                  if (edgeSegment.match && gridSlots.has(materialIndex)) {
                    const { wall, side } = wallSideContext
                    return getCanonicalWallUvDistance(wall, point) - getWallGridOriginU(walls, wall, side)
                  }

                  const renderedWall = renderedWallsById.get(
                    wallSideContext.wall.id,
                  )

                  return renderedWall
                    ? getDistanceAlongRenderedWall(renderedWall, point)
                    : getDistanceAlongWall(wallSideContext.wall, point)
                }
                const uvLeftCoordinate = getWallSideUvCoordinate(leftBottom, uvLeft)
                const uvRightCoordinate = getWallSideUvCoordinate(rightBottom, uvRight)

                addQuad(
                  [
                    [leftBottom.x, bottom, leftBottom.y],
                    [rightBottom.x, bottom, rightBottom.y],
                    [rightBottom.x, top, rightBottom.y],
                    [leftBottom.x, top, leftBottom.y],
                  ],
                  [outward.x, 0, outward.y],
                  [
                    [uvLeftCoordinate, bottom],
                    [uvRightCoordinate, bottom],
                    [uvRightCoordinate, top],
                    [uvLeftCoordinate, top],
                  ],
                  materialIndex,
                )
              })
            })
          })
        })
      })
    }
  }

  ;(includeVerticalFaces ? revealWalls.filter(hasWallOpenings) : [])
    .forEach((wall) => {
      const { normal, unit } = getWallBasis(wall)
      const halfThickness = wall.thickness / 2
      const exteriorSide =
        wall.kind === 'external' ? exteriorWallSidesByWallId.get(wall.id) : undefined
      const toPosition = (
        distanceAlongWall: number,
        y: number,
        sideOffset: number,
      ): [number, number, number] => [
        wall.start.x + unit.x * distanceAlongWall + normal.x * sideOffset,
        y,
        wall.start.y + unit.y * distanceAlongWall + normal.y * sideOffset,
      ]

      const openingRectangles = (wall.openings ?? [])
        .flatMap((opening) => {
          const left = opening.center - opening.width / 2
          const right = opening.center + opening.width / 2
          const bottom = Math.max(0, Math.min(height, opening.bottom))
          const top = Math.max(
            bottom,
            Math.min(height, opening.bottom + opening.height),
          )

          return right > left && top > bottom
            ? [{
                bottom,
                id: opening.id,
                left,
                modelId: opening.modelId,
                right,
                top,
              }]
            : []
        })
      const getRevealSplitOffset = (openingId?: string) => {
        if (!exteriorSide) {
          return 0
        }

        const opening = openingId
          ? openingRectangles.find(
              (candidateOpening) => candidateOpening.id === openingId,
            )
          : undefined
        const openingDepth = opening?.modelId
          ? wallOpeningDepthsByModelId.get(opening.modelId)
          : undefined
        const revealDepth =
          typeof openingDepth === 'number' && Number.isFinite(openingDepth)
            ? openingDepth
            : WALL_MOUNT_FRAME_DEPTH_METERS

        return Math.max(
          -halfThickness,
          Math.min(
            halfThickness,
            exteriorSide *
              (halfThickness -
                WINDOW_WALL_FACE_INSET_METERS -
                revealDepth / 2),
          ),
        )
      }

      getMergedOpeningBoundarySegments(openingRectangles, height).forEach(
        (segment) => {
          const splitOffset = getRevealSplitOffset(segment.openingId)
          ;([-1, 1] as const).forEach((side) => {
            const depthStart = side === 1 ? splitOffset : -halfThickness
            const depthEnd = side === 1 ? halfThickness : splitOffset
            const revealDepth = Math.abs(depthEnd - depthStart)
            const materialIndex =
              wallFaceMaterialIndices.get(`${wall.id}:${side}`) ?? 0

            if (segment.edge === 'left') {
              addQuad(
                [
                  toPosition(segment.x, segment.bottom, depthStart),
                  toPosition(segment.x, segment.bottom, depthEnd),
                  toPosition(segment.x, segment.top, depthEnd),
                  toPosition(segment.x, segment.top, depthStart),
                ],
                [unit.x, 0, unit.y],
                [
                  [0, segment.bottom],
                  [revealDepth, segment.bottom],
                  [revealDepth, segment.top],
                  [0, segment.top],
                ],
                materialIndex,
              )
              return
            }

            if (segment.edge === 'right') {
              addQuad(
                [
                  toPosition(segment.x, segment.bottom, depthEnd),
                  toPosition(segment.x, segment.bottom, depthStart),
                  toPosition(segment.x, segment.top, depthStart),
                  toPosition(segment.x, segment.top, depthEnd),
                ],
                [-unit.x, 0, -unit.y],
                [
                  [0, segment.bottom],
                  [revealDepth, segment.bottom],
                  [revealDepth, segment.top],
                  [0, segment.top],
                ],
                materialIndex,
              )
              return
            }

            if (segment.edge === 'top') {
              addQuad(
                [
                  toPosition(segment.left, segment.y, depthEnd),
                  toPosition(segment.right, segment.y, depthEnd),
                  toPosition(segment.right, segment.y, depthStart),
                  toPosition(segment.left, segment.y, depthStart),
                ],
                [0, -1, 0],
                [
                  [segment.left, 0],
                  [segment.right, 0],
                  [segment.right, revealDepth],
                  [segment.left, revealDepth],
                ],
                materialIndex,
              )
              return
            }

            if (
              segment.edge === 'bottom' &&
              segment.y > SKIRTING_OPENING_FLOOR_TOLERANCE_METERS
            ) {
              addQuad(
                [
                  toPosition(segment.left, segment.y, depthStart),
                  toPosition(segment.right, segment.y, depthStart),
                  toPosition(segment.right, segment.y, depthEnd),
                  toPosition(segment.left, segment.y, depthEnd),
                ],
                [0, 1, 0],
                [
                  [segment.left, 0],
                  [segment.right, 0],
                  [segment.right, revealDepth],
                  [segment.left, revealDepth],
                ],
                materialIndex,
              )
            }
          })
        },
      )
    })

  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}

function getRoomFloorMaterialAssignment(
  surfaceAssignments: SurfaceMaterialAssignment[],
  floorId: string,
  roomSignature: string,
  roomPolygon?: Point[] | null,
  rooms?: DetectedRoom[],
) {
  const exactAssignment = surfaceAssignments.find(
    (assignment) =>
      assignment.target.type === 'room-floor' &&
      assignment.target.floorId === floorId &&
      assignment.target.roomSignature === roomSignature,
  )

  if (exactAssignment || !roomPolygon || !rooms) {
    return exactAssignment
  }

  const currentRoomSignatures = new Set(rooms.map((room) => room.signature))

  return surfaceAssignments.findLast(
    (assignment) =>
      assignment.target.type === 'room-floor' &&
      assignment.target.floorId === floorId &&
      !currentRoomSignatures.has(assignment.target.roomSignature) &&
      roomSignatureCentroidIsInsidePolygon(
        assignment.target.roomSignature,
        roomPolygon,
      ),
  )
}

function getRoomCeilingMaterialAssignment(
  surfaceAssignments: SurfaceMaterialAssignment[],
  floorId: string,
  roomSignature: string,
  roomPolygon?: Point[] | null,
  rooms?: DetectedRoom[],
) {
  const exactAssignment = surfaceAssignments.find(
    (assignment) =>
      assignment.target.type === 'ceiling' &&
      assignment.target.floorId === floorId &&
      assignment.target.roomSignature === roomSignature,
  )

  if (exactAssignment || !roomPolygon || !rooms) {
    return exactAssignment
  }

  const currentRoomSignatures = new Set(rooms.map((room) => room.signature))

  return surfaceAssignments.findLast(
    (assignment) =>
      assignment.target.type === 'ceiling' &&
      assignment.target.floorId === floorId &&
      Boolean(assignment.target.roomSignature) &&
      !currentRoomSignatures.has(assignment.target.roomSignature!) &&
      roomSignatureCentroidIsInsidePolygon(
        assignment.target.roomSignature!,
        roomPolygon,
      ),
  )
}

function getPointFromRoomSignaturePart(part: string): Point | null {
  const [xKey, yKey] = part.split(':').map((value) => Number(value))

  if (!Number.isFinite(xKey) || !Number.isFinite(yKey)) {
    return null
  }

  return {
    x: xKey * FOOTPRINT_EPSILON,
    y: yKey * FOOTPRINT_EPSILON,
  }
}

function getRoomSignatureCentroid(signature: string): Point | null {
  const points = signature
    .split('|')
    .map(getPointFromRoomSignaturePart)
    .filter((point): point is Point => Boolean(point))

  if (points.length === 0) {
    return null
  }

  return {
    x: points.reduce((total, point) => total + point.x, 0) / points.length,
    y: points.reduce((total, point) => total + point.y, 0) / points.length,
  }
}

function roomSignatureCentroidIsInsidePolygon(
  signature: string,
  polygon: Point[],
) {
  const centroid = getRoomSignatureCentroid(signature)

  return centroid ? isPointInsideOrOnPolygon(centroid, polygon) : false
}

function getFloorSlabEdgeMaterialAssignment(
  surfaceAssignments: SurfaceMaterialAssignment[],
  floorId: string,
) {
  return surfaceAssignments.find(
    (assignment) =>
      assignment.target.type === 'floor-slab-edge' &&
      assignment.target.floorId === floorId,
  )
}

function surfacesMatch(
  firstSurface: SelectableSurface | null,
  secondSurface: SelectableSurface,
) {
  if (!firstSurface || firstSurface.type !== secondSurface.type) {
    return false
  }

  if (firstSurface.type === 'wall-face' && secondSurface.type === 'wall-face') {
    return (
      firstSurface.floorId === secondSurface.floorId &&
      firstSurface.side === secondSurface.side &&
      firstSurface.wallId === secondSurface.wallId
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
    firstSurface.type !== 'wall-face' &&
    secondSurface.type !== 'wall-face' &&
    firstSurface.type !== 'wall-surface-fragment' &&
    secondSurface.type !== 'wall-surface-fragment'
  ) {
    if (
      firstSurface.type === 'floor-slab-edge' ||
      secondSurface.type === 'floor-slab-edge' ||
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

  return false
}

function SelectableRoomSurfaceMesh({
  elevation,
  floorId,
  onRegisterPickTarget,
  openings,
  polygon,
  room,
  roomHeight,
  selectedSurface,
  type,
}: {
  elevation: number
  floorId: string
  onRegisterPickTarget: (target: PickTarget) => () => void
  openings: PlanCutout[]
  polygon: Point[]
  room: DetectedRoom
  roomHeight: number
  selectedSurface: SelectableSurface | null
  type: 'ceiling' | 'room-floor'
}) {
  const meshRef = useRef<Object3D>(null!)
  // Pick geometry is independent of lamp uniforms and preparation indicators.
  // Equal coordinates must keep the same buffers across editor rerenders.
  const pickShapeKey = JSON.stringify([polygon, openings])
  const shapes = useMemo(() => {
    const [outline, cuts] = JSON.parse(pickShapeKey) as [Point[], PlanCutout[]]
    return createPlanShapesWithCutouts(outline, cuts)
  }, [pickShapeKey])
  const surface: SelectableSurface = useMemo(
    () => ({
      floorId,
      roomSignature: room.signature,
      type,
    }),
    [floorId, room.signature, type],
  )
  const isSelected = surfacesMatch(selectedSurface, surface)
  const y =
    type === 'room-floor'
      ? elevation
      : elevation + roomHeight - 0.03
  const pickSide = type === 'ceiling' ? BackSide : FrontSide

  useHorizontalSurfaceVisibility(
    meshRef,
    y,
    type === 'room-floor' ? 'above' : 'below',
  )

  useEffect(() => {
    const object = meshRef.current

    if (!object) {
      return
    }

    return onRegisterPickTarget({
      blocksCollision: false,
      floorId,
      kind: 'surface',
      object,
      pickSide,
      surface,
    })
  }, [floorId, onRegisterPickTarget, pickSide, surface])

  return (
    <>
      <mesh
        ref={meshRef}
        position={[0, y, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={-1}
      >
        <shapeGeometry args={[shapes]} />
        <meshBasicMaterial
          color="#000000"
          depthWrite={false}
          opacity={0}
          side={pickSide}
          transparent
        />
      </mesh>
      {isSelected ? (
        <mesh
          name={`${type}-selection-highlight`}
          userData={{ selectionDecoration: true, houseDesignerRole: `${type}-highlight`, floorId, roomSignature: room.signature }}
          position={[0, y, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={6}
        >
          <shapeGeometry args={[shapes]} />
          <meshBasicMaterial
            color="#f97316"
            depthTest
            depthWrite={false}
            opacity={0.28}
            polygonOffset
            polygonOffsetFactor={-8}
            polygonOffsetUnits={-8}
            side={pickSide}
            transparent
          />
        </mesh>
      ) : null}
    </>
  )
}

function LowerFloorReference({ data, activeElevation }: {
  data: RenderedFloorData; activeElevation: number
}) {
  const { floor, externalWallUnionFootprints } = data
  const geometry = useMemo(() => {
    const positions: number[] = []
    const height = Math.max(0, Math.min(floor.roomHeight, activeElevation - floor.elevation))
    for (const footprint of externalWallUnionFootprints) {
      const edges = createUnionFootprintEdgeGeometry(footprint, floor.elevation, height)
      positions.push(...edges.getAttribute('position').array)
      edges.dispose()
    }
    return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(positions, 3))
  }, [externalWallUnionFootprints, floor.elevation, floor.roomHeight, activeElevation])
  useEffect(() => () => geometry.dispose(), [geometry])
  return <lineSegments geometry={geometry} raycast={() => null}
    userData={{ houseDesignerRole: 'lower-floor-reference', floorId: floor.id }}>
    <lineBasicMaterial color="#64748b" transparent opacity={0.45} depthWrite={false} />
  </lineSegments>
}

function RoofSurfaceHighlight({ geometry, roofId, part, side = FrontSide }: {
  geometry: BufferGeometry
  roofId: string
  part: 'exterior' | 'gable' | 'gable-interior' | 'underside'
  side?: Side
}) {
  return <mesh geometry={geometry} renderOrder={9} raycast={() => null}
    userData={{ houseDesignerRole: `roof-${part}-highlight`, roofId, selectionDecoration: true }}>
    <meshBasicMaterial {...roofSurfaceHighlightMaterialParameters} side={side} />
  </mesh>
}

const WallSurfaceBatchContext = createContext<((parts: WallSurfaceBatchPart[]) => () => void) | null>(null)

function setGableWallShading(geometry: BufferGeometry, exterior: boolean) {
  const normals = geometry.getAttribute('normal')
  const mask = new Float32Array(normals.count * 3)
  if (exterior) {
    for (let i = 0; i < normals.count; i++) if (Math.abs(normals.getY(i)) < .01) mask[3 * i + 2] = 1
  }
  geometry.setAttribute('hdRoomMaskUv', new Float32BufferAttribute(mask, 3))
}

function WallSurfaceBatches({ children, wireframe }: { children: ReactNode; wireframe: boolean }) {
  const roomShading = useContext(RoomWallShadingContext)
  // Independently fading surfaces need independently controlled materials.
  const fade = useContext(RoofViewFadeContext)
  const enabled = !fade && !wireframe
  const [sources, setSources] = useState(new Map<symbol, WallSurfaceBatchPart[]>())
  const register = useCallback((parts: WallSurfaceBatchPart[]) => {
    const id = Symbol()
    setSources(current => new Map(current).set(id, parts))
    return () => setSources(current => { const next = new Map(current); next.delete(id); return next })
  }, [])
  const batches = useMemo(() => enabled ? batchWallSurfaces([...sources.values()].flat()) : [], [enabled, sources])
  const scene = useThree(state => state.scene)
  useLayoutEffect(() => { requestShaderWarmup(scene) }, [batches, scene])
  useEffect(() => () => batches.forEach(batch => batch.geometry.dispose()), [batches])
  return <WallSurfaceBatchContext.Provider value={enabled ? register : null}>
    {children}
    {batches.map(({ key, geometry, sources: parts }) => {
      const first = parts[0]
      const roofIds = [...new Set(parts.map(part => part.roofId))]
      let start = 0
      const wallSurfaceSources = parts.map(part => {
        const count = part.geometry.index?.count ?? part.geometry.getAttribute('position').count
        const range = { start, count, roofId: part.roofId, wallId: part.wallId, interior: part.interior }
        start += count
        return range
      })
      return <mesh key={key} geometry={geometry} castShadow={first.castShadow} receiveShadow={first.receiveShadow}
        renderOrder={first.renderOrder} userData={{ houseDesignerRole: 'roof-infill', floorId: first.floorId,
          solidGable: first.solidGable, roofIds, roofId: roofIds.length === 1 ? roofIds[0] : undefined,
          interior: parts.every(part => part.interior), wallSurfaceBatch: true, wallSurfaceSources }}>
        {first.assignment && first.material ? <SurfaceMeshStandardMaterial assignment={first.assignment}
          material={first.material} wallShadowReceiver roomShading={roomShading}
          polygonOffsetFactor={first.polygonOffset ? 0 : undefined} polygonOffsetUnits={first.polygonOffset ? 0 : undefined}
          side={first.side} shadowSide={first.shadowSide} textureQuality={getWallSurfaceTextureQuality(first.material)} wireframe={false} />
          : <DefaultWallMaterial wallShadowReceiver roomShading={roomShading} side={first.side} shadowSide={first.shadowSide} wireframe={false} />}
      </mesh>
    })}
  </WallSurfaceBatchContext.Provider>
}

function RoofInfillMesh({
  bottomY, buildingRoomCuts, exteriorSide, floor, infillFaces,
  onRegisterPickTarget, renderedWall, roof, roofFaceSide,
  selectedSurface, shadowsEnabled, surfaceAssignments, wireframe,
}: Parameters<typeof createRoofInfillGeometry>[0] & {
  buildingRoomCuts: RoomRoofCut[]
  floor: FloorLevel
  onRegisterPickTarget: (target: PickTarget) => () => void
  roofFaceSide?: Side
  selectedSurface: SelectableSurface | null
  shadowsEnabled: boolean
  surfaceAssignments: SurfaceMaterialAssignment[]
  wireframe: boolean
}) {
  const floorId = floor.id
  const frontMeshRef = useRef<Mesh>(null!)
  const backMeshRef = useRef<Mesh>(null!)
  const roomShading = useContext(RoomWallShadingContext)
  const registerBatch = useContext(WallSurfaceBatchContext)
  const geometry = useMemo(() => {
    const source = createRoofInfillGeometry({
      bottomY, infillFaces, exteriorSide, renderedWall, roof,
    })
    if (!source) return null
    // A roof's gable remains intact across same-floor roof junctions. Only
    // rooms on floors above it can remove portions that enter their space.
    const carved = carveRoofInfillByRooms(source, buildingRoomCuts, floorId, bottomY)
    if (carved !== source) source.dispose()
    return carved
  }, [bottomY, buildingRoomCuts, exteriorSide, floorId, infillFaces, renderedWall, roof])
  const infillRole = getRoofInfillWallRole(roof, renderedWall.wall)
  useProximityViewFade({ objectRef: frontMeshRef, eligible: infillRole === 'gable' })
  const frontWallSide = infillRole === 'gable'
    ? getWallSideAwayFromRoof(roof, renderedWall.wall) : exteriorSide
  useEffect(() => {
    if (!geometry || !infillRole) return
    const unregister = ([FrontSide, BackSide] as const).flatMap(side => {
      if (roofFaceSide !== undefined && roofFaceSide !== side) return []
      return [onRegisterPickTarget({
        blocksCollision: false,
        floorId,
        kind: 'surface',
        object: side === FrontSide ? frontMeshRef.current : backMeshRef.current,
        pickSide: side,
        surface: infillRole === 'gable'
          ? { type: 'roof', floorId, roofId: roof.id, part: 'gable' }
          : { type: 'wall-face', floorId, wallId: renderedWall.wall.id,
              side: side === FrontSide ? frontWallSide : frontWallSide === 1 ? -1 : 1 },
      })]
    })
    return () => unregister.forEach(dispose => dispose())
  }, [floorId, frontWallSide, geometry, infillRole, onRegisterPickTarget, renderedWall.wall.id, roof.id, roofFaceSide])
  const facingWireframe = useMemo(() => geometry && wireframe && roofFaceSide !== undefined
    ? facingWireframeGeometry(geometry) : null, [geometry, roofFaceSide, wireframe])
  useEffect(() => () => geometry?.dispose(), [geometry])
  useEffect(() => () => facingWireframe?.dispose(), [facingWireframe])
  const { wall } = renderedWall
  const gableAssignment = infillRole === 'gable' ? surfaceAssignments.findLast(item =>
    item.target.type === 'roof' && item.target.floorId === floorId &&
    item.target.roofId === roof.id && item.target.part === 'gable') : undefined
  const frontAssignment = gableAssignment ??
    getRoofInfillMaterialAssignment(surfaceAssignments, wall, frontWallSide)
  const backAssignment = gableAssignment ??
    getRoofInfillMaterialAssignment(surfaceAssignments, wall, frontWallSide === 1 ? -1 : 1)
  const frontMaterial = frontAssignment ? surfaceMaterialsById.get(frontAssignment.materialId) : undefined
  const backMaterial = backAssignment ? surfaceMaterialsById.get(backAssignment.materialId) : undefined
  const sideGeometries = useMemo(() => {
    const surfaceGeometry = (side: -1 | 1, material?: SurfaceMaterialProduct) => {
      if (!geometry) return null
      const result = geometry.clone()
      setGableWallShading(result, wall.kind === 'external' && side === exteriorSide)
      if (material) return result
      const uv = result.getAttribute('uv')
      const origin = getWallGridOriginU(floor.walls, wall, side)
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) - origin, uv.getY(i) - floor.elevation)
      return result
    }
    return [surfaceGeometry(frontWallSide, frontMaterial), surfaceGeometry(frontWallSide === 1 ? -1 : 1, backMaterial)]
  }, [geometry, wall, floor.walls, floor.elevation, exteriorSide, frontWallSide, frontMaterial, backMaterial])
  useEffect(() => () => sideGeometries.forEach(surface => {
    if (surface !== geometry) surface?.dispose()
  }), [sideGeometries, geometry])
  useLayoutEffect(() => {
    if (!registerBatch || !geometry) return
    return registerBatch(([FrontSide, BackSide] as const).flatMap(side =>
      roofFaceSide !== undefined && roofFaceSide !== side ? [] : [{
        geometry: sideGeometries[side]!, floorId, assignment: side === FrontSide ? frontAssignment : backAssignment,
        material: side === FrontSide ? frontMaterial : backMaterial, fallback: 'external', side, shadowSide: DoubleSide,
        castShadow: shadowsEnabled && side === FrontSide, receiveShadow: shadowsEnabled, renderOrder: 2,
        roofId: roof.id, wallId: wall.id,
      }]))
  }, [registerBatch, geometry, sideGeometries, floorId, frontAssignment, backAssignment, frontMaterial, backMaterial, roofFaceSide, shadowsEnabled, roof.id, wall.id])
  if (!geometry) return null
  return (
    <>
      {([FrontSide, BackSide] as const).map(side => {
        if (roofFaceSide !== undefined && roofFaceSide !== side) return null
        const assignment = side === FrontSide ? frontAssignment : backAssignment
        const material = assignment ? surfaceMaterialsById.get(assignment.materialId) : null
        return (
          <mesh
            key={side}
            ref={side === FrontSide ? frontMeshRef : backMeshRef}
            castShadow={!registerBatch && shadowsEnabled && side === FrontSide}
            geometry={facingWireframe ?? sideGeometries[side]!}
            userData={{ houseDesignerRole: registerBatch ? 'gable-pick' : 'roof-infill', roofId: roof.id, wallId: wall.id }}
            receiveShadow={shadowsEnabled}
            renderOrder={2}
          >
            {registerBatch ? <meshBasicMaterial visible={false} side={side} /> : facingWireframe ? <RoofFaceWireframeMaterial side={side} /> :
            assignment && material ? (
              <SurfaceMeshStandardMaterial
                assignment={assignment}
                material={material}
                wallShadowReceiver
                roomShading={roomShading}
                shadowSide={DoubleSide}
                side={side}
                textureQuality={getWallSurfaceTextureQuality(material)}
                wireframe={wireframe}
              />
            ) : (
              <DefaultWallMaterial wallShadowReceiver roomShading={roomShading} shadowSide={DoubleSide} side={side} wireframe={wireframe} />
            )}
          </mesh>
        )
      })}
      {infillRole === 'gable' && selectedSurface?.type === 'roof' &&
        selectedSurface.part === 'gable' && selectedSurface.floorId === floorId &&
        selectedSurface.roofId === roof.id ? (
        <RoofSurfaceHighlight geometry={geometry} roofId={roof.id} part="gable"
          side={roofFaceSide ?? DoubleSide} />
      ) : null}
    </>
  )
}

function SolidGableSurface({ gable, faces, onRegisterPickTarget, selectedSurface, shadowsEnabled, surfaceAssignments, wireframe }: {
  gable: RoofGable; faces: RoofGableFace[]
  onRegisterPickTarget: (target: PickTarget) => () => void
  selectedSurface: SelectableSurface | null
  shadowsEnabled: boolean; surfaceAssignments: SurfaceMaterialAssignment[]; wireframe: boolean
}) {
  const ref = useRef<Mesh>(null!)
  const registerBatch = useContext(WallSurfaceBatchContext)
  useProximityViewFade({ objectRef: ref, eligible: !faces[0].interior })
  const roomShading = useContext(RoomWallShadingContext)
  const source = faces[0]
  const surface = useMemo(() => getGableSurface(gable, source), [gable, source])
  const gableAssignment = surfaceAssignments.findLast(item => item.target.type === 'roof' &&
    roofSurfaceTargetsMatch(item.target, surface))
  const assignment = gableAssignment ?? (source.wall && source.wallSide
    ? getRoofInfillMaterialAssignment(surfaceAssignments, source.wall, source.wallSide) : undefined)
  const material = assignment ? surfaceMaterialsById.get(assignment.materialId) : undefined
  const geometry = useMemo(() => {
    const positions: number[] = [], normals: number[] = [], uvs: number[] = []
    for (const face of faces) {
      const length = Math.hypot(...face.plane.slice(0, 3))
      for (let i = 1; i + 1 < face.points.length; i++) for (const index of [0, i, i + 1]) {
        positions.push(...face.points[index])
        normals.push(...face.plane.slice(0, 3).map(value => -value / length))
        const [u, v] = face.uvs[index]
        if (!material && face.plane[1] / length < -.99) uvs.push(.5, .5)
        else if (!material && face.gridOrigin) uvs.push(u - face.gridOrigin[0], v - face.gridOrigin[1])
        else uvs.push(u, v)
      }
    }
    const result = new BufferGeometry()
    result.setAttribute('position', new Float32BufferAttribute(positions, 3))
    result.setAttribute('normal', new Float32BufferAttribute(normals, 3))
    result.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
    setGableWallShading(result, !source.interior)
    result.computeBoundingSphere()
    return result
  }, [faces, material, source.interior])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => onRegisterPickTarget({ blocksCollision: false,
    floorId: surface.spaceFloorId ?? surface.floorId, kind: 'surface', object: ref.current, surface,
  }), [onRegisterPickTarget, surface])
  useLayoutEffect(() => {
    if (!registerBatch) return
    return registerBatch([{
      geometry, floorId: surface.spaceFloorId ?? surface.floorId, assignment, material,
      fallback: source.interior ? 'internal' : 'external', side: FrontSide, shadowSide: BackSide,
      castShadow: shadowsEnabled, receiveShadow: shadowsEnabled, renderOrder: 0,
      polygonOffset: !!material, solidGable: true, roofId: gable.roofId, wallId: source.wall?.id, interior: source.interior,
    }])
  }, [registerBatch, geometry, surface, assignment, material, source, shadowsEnabled, gable.roofId])
  // These faces bound a solid, like the wall engine. Casting the sun-facing
  // skin shadows that same skin and produces stripes across the whole gable.
  return <><mesh ref={ref} geometry={geometry} castShadow={!registerBatch && shadowsEnabled} receiveShadow={shadowsEnabled}
    userData={{ houseDesignerRole: registerBatch ? 'gable-pick' : 'roof-infill', solidGable: !registerBatch, roofId: gable.roofId,
      wallId: source.wall?.id, interior: source.interior }}>
    {registerBatch ? <meshBasicMaterial visible={false} side={FrontSide} /> : assignment && material ? <SurfaceMeshStandardMaterial assignment={assignment} wallShadowReceiver roomShading={roomShading}
      material={material} polygonOffsetFactor={0} polygonOffsetUnits={0} side={FrontSide} shadowSide={BackSide}
      textureQuality={getWallSurfaceTextureQuality(material)} wireframe={wireframe} />
      : <DefaultWallMaterial wallShadowReceiver roomShading={roomShading} shadowSide={BackSide} side={FrontSide} wireframe={wireframe} />}
  </mesh>
    {surfacesMatch(selectedSurface, surface) ? (
      <RoofSurfaceHighlight geometry={geometry} roofId={gable.roofId} part={source.interior ? 'gable-interior' : 'gable'} />
    ) : null}
  </>
}

function SolidGableMeshes({ gable, roofFaceSide, ...props }: Omit<Parameters<typeof SolidGableSurface>[0], 'faces'> & { roofFaceSide?: Side }) {
  const groups = useMemo(() => {
    const result = new Map<string, RoofGableFace[]>()
    for (const face of gable.faces) {
      if (roofFaceSide === FrontSide && face.interior || roofFaceSide === BackSide && !face.interior) continue
      const key = `${face.interior}:${face.spaceFloorId}:${face.wallFloorId}:${face.wall?.id}:${face.wallSide}`
      const group = result.get(key) ?? []
      group.push(face)
      result.set(key, group)
    }
    return [...result.entries()]
  }, [gable, roofFaceSide])
  return groups.map(([key, faces]) => <SolidGableSurface key={key} gable={gable} faces={faces} {...props} />)
}

function BuildingGableMeshes({ visibleFloorId, ...props }: Omit<Parameters<typeof SolidGableMeshes>[0], 'gable'> & {
  visibleFloorId: string | null
}) {
  const gables = useContext(RoofGableContext)
  // Preparation status rerenders the parent. A fresh [activeFloorId] array
  // rebuilt every gable, which invalidated resources and restarted preparation.
  const visible = useMemo(() => visibleFloorId !== null ? gables.map(gable => ({ ...gable,
    faces: gable.faces.filter(face => (face.spaceFloorId ?? gable.floorId) === visibleFloorId),
  })) : gables, [gables, visibleFloorId])
  return visible.map(gable => <SolidGableMeshes key={gable.id} gable={gable} {...props} />)
}

function RoofInfillMeshes({
  buildingRoomCuts,
  floor,
  onRegisterPickTarget,
  resolvedRoofs,
  renderedWalls,
  rooms,
  roofFaceSide,
  selectedSurface,
  shadowsEnabled,
  surfaceAssignments,
  wireframe,
}: {
  buildingRoomCuts: RoomRoofCut[]
  floor: FloorLevel
  onRegisterPickTarget: (target: PickTarget) => () => void
  resolvedRoofs: ResolvedRoof[]
  renderedWalls: RenderedWall[]
  rooms: DetectedRoom[]
  roofFaceSide?: Side
  selectedSurface: SelectableSurface | null
  shadowsEnabled: boolean
  surfaceAssignments: SurfaceMaterialAssignment[]
  wireframe: boolean
}) {
  const bottomY = floor.elevation + floor.roomHeight
  const renderRoofs = resolvedRoofs.filter(candidate => candidate.floorId === floor.id)

  return (
    <>
      {renderRoofs.flatMap((resolved) => {
        const { roof } = resolved
        const infillFaces = getRoofRenderableOuterFaces(resolved)
        const wallInfill = renderedWalls.filter(({ wall }) =>
          roof.type !== 'up-and-over' || getRoofInfillWallRole(roof, wall) !== 'gable')
          .map((renderedWall) => {
          const { wall } = renderedWall
          const roomExteriorSide = getExteriorWallSide(wall, rooms)
          const infillRole = getRoofInfillWallRole(roof, wall)
          const exteriorSide = infillRole === 'gable'
            ? getWallSideAwayFromRoof(roof, wall)
            : roomExteriorSide
          return (
            <RoofInfillMesh
              key={`${roof.id}:${wall.id}:roof-infill`}
              bottomY={bottomY}
              buildingRoomCuts={buildingRoomCuts}
              floor={floor}
              infillFaces={infillFaces}
              onRegisterPickTarget={onRegisterPickTarget}
              exteriorSide={exteriorSide}
              renderedWall={renderedWall}
              roof={roof}
              roofFaceSide={roofFaceSide}
              selectedSurface={selectedSurface}
              shadowsEnabled={shadowsEnabled}
              surfaceAssignments={surfaceAssignments}
              wireframe={wireframe}
            />
          )
        })
        return wallInfill
      })}
    </>
  )
}

const ROOF_FACE_WIREFRAME_VERTEX_SHADER = `
attribute vec3 barycentric;
varying vec3 vBarycentric;
void main() {
  vBarycentric = barycentric;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const ROOF_FACE_WIREFRAME_FRAGMENT_SHADER = `
varying vec3 vBarycentric;
void main() {
  vec3 edgeWidth = fwidth(vBarycentric) * 1.25;
  vec3 interior = smoothstep(vec3(0.0), edgeWidth, vBarycentric);
  if (min(min(interior.x, interior.y), interior.z) > 0.7) discard;
  gl_FragColor = vec4(0.11, 0.15, 0.22, 1.0);
}
`

function facingWireframeGeometry(source: BufferGeometry) {
  const result = source.index ? source.toNonIndexed() : source.clone()
  const count = result.getAttribute('position').count
  const barycentric = new Float32Array(count * 3)
  for (let index = 0; index < count; index += 3) {
    barycentric[index * 3] = 1
    barycentric[(index + 1) * 3 + 1] = 1
    barycentric[(index + 2) * 3 + 2] = 1
  }
  result.setAttribute('barycentric', new Float32BufferAttribute(barycentric, 3))
  return result
}

function RoofFaceWireframeMaterial({ side }: { side: Side }) {
  return <shaderMaterial
    side={side}
    depthWrite={false}
    vertexShader={ROOF_FACE_WIREFRAME_VERTEX_SHADER}
    fragmentShader={ROOF_FACE_WIREFRAME_FRAGMENT_SHADER}
  />
}

function HiddenSurfaceWireframeRenderer({ side }: { side: Side }) {
  const depthMaterial = useMemo(() => new MeshDepthMaterial({
    colorWrite: false,
    depthWrite: true,
    side,
  }), [side])
  useEffect(() => () => depthMaterial.dispose(), [depthMaterial])

  useFrame(({ camera, gl, scene }) => {
    const previousOverride = scene.overrideMaterial
    const previousBackground = scene.background
    const previousAutoClear = gl.autoClear
    const previousShadowsEnabled = gl.shadowMap.enabled

    try {
      scene.overrideMaterial = depthMaterial
      gl.shadowMap.enabled = false
      gl.autoClear = true
      gl.render(scene, camera)

      scene.overrideMaterial = previousOverride
      scene.background = null
      gl.autoClear = false
      gl.shadowMap.enabled = previousShadowsEnabled
      gl.render(scene, camera)
    } finally {
      scene.overrideMaterial = previousOverride
      scene.background = previousBackground
      gl.autoClear = previousAutoClear
      gl.shadowMap.enabled = previousShadowsEnabled
    }
  }, 1)

  return null
}

function HipRoofMesh({
  abuttingWalls,
  geometries,
  elevation,
  floorId,
  isActive,
  isSelected,
  isExteriorSelected,
  isUndersideSelected,
  onRegisterPickTarget,
  roof,
  roofFaceSide,
  shadowsEnabled,
  surfaceAssignments,
  wireframe,
}: {
  abuttingWalls: RoofAbuttingWall[]
  geometries: RoofGeometries
  elevation: number
  floorId: string
  isActive: boolean
  isSelected: boolean
  isExteriorSelected: boolean
  isUndersideSelected: boolean
  onRegisterPickTarget: (target: PickTarget) => () => void
  roof: RoofStructure
  roofFaceSide?: Side
  shadowsEnabled: boolean
  surfaceAssignments: SurfaceMaterialAssignment[]
  wireframe: boolean
}) {
  const groupRef = useRef<Object3D>(null!)
  const undersideRef = useRef<Mesh>(null!)
  useProximityViewFade({ objectRef: groupRef })
  const facingWireframe = useMemo<RoofGeometries | null>(() => {
    if (!wireframe || roofFaceSide === undefined) return null
    return {
      top: facingWireframeGeometry(geometries.top),
      shell: facingWireframeGeometry(geometries.shell),
      underside: facingWireframeGeometry(geometries.underside),
      soffit: facingWireframeGeometry(geometries.soffit),
      eaves: geometries.eaves ? facingWireframeGeometry(geometries.eaves) : undefined,
    }
  }, [geometries, roofFaceSide, wireframe])
  useEffect(() => () => {
    if (!facingWireframe) return
    facingWireframe.top.dispose()
    facingWireframe.shell.dispose()
    facingWireframe.underside.dispose()
    facingWireframe.soffit.dispose()
    facingWireframe.eaves?.dispose()
  }, [facingWireframe])
  const ridgeHeight = getRoofRidgeHeight(roof)
  const roofElevation = elevation + (roof.heightOffset ?? 0)
  const roofRenderPosition = getRoofRenderPosition(roof)
  const roofAssignment = surfaceAssignments.findLast(
    (assignment) =>
      assignment.target.type === 'roof' &&
      assignment.target.floorId === floorId &&
      assignment.target.roofId === roof.id && !assignment.target.part,
  )
  const roofMaterial = roofAssignment
    ? surfaceMaterialsById.get(roofAssignment.materialId)
    : undefined
  const undersideAssignment = surfaceAssignments.findLast(assignment =>
    assignment.target.type === 'roof' && assignment.target.floorId === floorId &&
    assignment.target.roofId === roof.id && assignment.target.part === 'underside') ?? roofAssignment
  const undersideMaterial = undersideAssignment ? surfaceMaterialsById.get(undersideAssignment.materialId) : undefined
  useEffect(() => onRegisterPickTarget({
    blocksCollision: false, floorId, kind: 'surface', object: undersideRef.current,
    pickSide: FrontSide, surface: { type: 'roof', floorId, roofId: roof.id, part: 'underside' },
  }), [floorId, onRegisterPickTarget, roof.id])
  const roofBounds = useMemo(() => {
    const bounds = new Box3()

    if (geometries.top.boundingBox) {
      bounds.copy(geometries.top.boundingBox)
    }

    if (geometries.shell.boundingBox) {
      if (bounds.isEmpty()) {
        bounds.copy(geometries.shell.boundingBox)
      } else {
        bounds.union(geometries.shell.boundingBox)
      }
    }

    if (geometries.underside.boundingBox) bounds.union(geometries.underside.boundingBox)
    if (geometries.soffit.boundingBox) bounds.union(geometries.soffit.boundingBox)
    if (geometries.eaves?.boundingBox) bounds.union(geometries.eaves.boundingBox)
    return bounds.isEmpty() ? null : bounds
  }, [geometries])
  const selectionCenter: [number, number, number] = roofBounds
    ? [
        (roofBounds.min.x + roofBounds.max.x) / 2,
        (roofBounds.min.y + roofBounds.max.y) / 2,
        (roofBounds.min.z + roofBounds.max.z) / 2,
      ]
    : [0, ridgeHeight / 2, 0]
  const selectionSize: [number, number, number] = roofBounds
    ? [
        Math.max(0.04, roofBounds.max.x - roofBounds.min.x),
        Math.max(0.04, roofBounds.max.y - roofBounds.min.y),
        Math.max(0.04, roofBounds.max.z - roofBounds.min.z),
      ]
    : [roof.width, Math.max(ridgeHeight, 0.04), roof.depth]

  useEffect(() => {
    const object = groupRef.current

    if (!object) {
      return undefined
    }

    return onRegisterPickTarget({
      blocksCollision: false,
      floorId,
      kind: 'roof',
      object,
      roofId: roof.id,
    })
  }, [floorId, onRegisterPickTarget, roof.id])

  return (
    <group
      position={[roofRenderPosition.x, roofElevation, roofRenderPosition.y]}
      rotation={[0, roof.rotation, 0]}
      renderOrder={isActive ? 3 : 1}
    >
      <group ref={groupRef}>
        {/* The outer skin must block incoming light before it reaches the
            interior roof/gable seam. Back-face-only casting uses the inner
            skin at that junction and lets filtered sunlight leak through. */}
        <mesh
          castShadow={shadowsEnabled}
          geometry={facingWireframe?.top ?? geometries.top}
          receiveShadow={shadowsEnabled}
          userData={{ houseDesignerRole: 'roof-top', roofId: roof.id, abuttingWallIds: abuttingWalls.map(({ wall }) => wall.id) }}
        >
          {facingWireframe ? <RoofFaceWireframeMaterial side={roofFaceSide ?? FrontSide} /> :
          roofAssignment && roofMaterial ? (
            <SurfaceMeshStandardMaterial
              assignment={roofAssignment}
              material={roofMaterial}
              shadowSide={DoubleSide}
              side={roofFaceSide}
              textureQuality="pbr"
              wireframe={wireframe}
            />
          ) : (
            <meshStandardMaterial
              color="#4b5563"
              metalness={0}
              roughness={0.74}
              shadowSide={DoubleSide}
              side={roofFaceSide}
              wireframe={wireframe}
            />
          )}
        </mesh>
        <mesh
          castShadow={shadowsEnabled}
          geometry={facingWireframe?.shell ?? geometries.shell}
          receiveShadow={false}
          userData={{ houseDesignerRole: 'roof-shell', roofId: roof.id }}
        >
          {facingWireframe ? <RoofFaceWireframeMaterial side={roofFaceSide ?? FrontSide} /> :
          roofAssignment && roofMaterial ? (
            <SurfaceMeshStandardMaterial
              assignment={roofAssignment}
              material={roofMaterial}
              shadowSide={BackSide}
              side={roofFaceSide}
              textureQuality="pbr"
              wireframe={wireframe}
            />
          ) : (
            <meshStandardMaterial
              color="#4b5563"
              metalness={0}
              roughness={0.74}
              shadowSide={BackSide}
              side={roofFaceSide}
              wireframe={wireframe}
            />
          )}
        </mesh>
        {geometries.eaves ? (
          <mesh
            geometry={facingWireframe?.eaves ?? geometries.eaves}
            castShadow={false}
            receiveShadow={false}
            userData={{ houseDesignerRole: 'roof-eaves', roofId: roof.id }}
          >
            {facingWireframe ? <RoofFaceWireframeMaterial side={roofFaceSide ?? FrontSide} /> :
            <meshStandardMaterial
              color={roof.soffitColor ?? '#ffffff'}
              roughness={0.7}
              side={roofFaceSide ?? DoubleSide}
              shadowSide={BackSide}
              wireframe={wireframe}
            />}
          </mesh>
        ) : null}
        <mesh
          geometry={facingWireframe?.soffit ?? geometries.soffit}
          castShadow={shadowsEnabled}
          receiveShadow={shadowsEnabled}
          userData={{ houseDesignerRole: 'roof-soffit', roofId: roof.id }}
        >
          {facingWireframe ? <RoofFaceWireframeMaterial side={roofFaceSide ?? FrontSide} /> :
          <meshStandardMaterial
            color={roof.soffitColor ?? '#ffffff'}
            roughness={0.7}
            side={roofFaceSide ?? FrontSide}
            shadowSide={BackSide}
            wireframe={wireframe}
          />}
        </mesh>
      </group>
      <mesh
        ref={undersideRef}
        geometry={facingWireframe?.underside ?? geometries.underside}
        castShadow={shadowsEnabled}
        receiveShadow={shadowsEnabled}
        userData={{ houseDesignerRole: 'roof-underside', roofId: roof.id }}
      >
        {facingWireframe ? <RoofFaceWireframeMaterial side={roofFaceSide ?? FrontSide} /> :
        undersideAssignment && undersideMaterial ? (
          <SurfaceMeshStandardMaterial assignment={undersideAssignment} material={undersideMaterial}
            shadowSide={BackSide} side={roofFaceSide}
            textureQuality="pbr" wireframe={wireframe} />
        ) : (
          <meshStandardMaterial color="#ffffff" metalness={0} roughness={0.74}
            shadowSide={BackSide} side={roofFaceSide} wireframe={wireframe} />
        )}
      </mesh>
      {isExteriorSelected ? <>
        <RoofSurfaceHighlight geometry={geometries.top} roofId={roof.id} part="exterior" side={roofFaceSide} />
        <RoofSurfaceHighlight geometry={geometries.shell} roofId={roof.id} part="exterior" side={roofFaceSide} />
      </> : null}
      {isUndersideSelected ? (
        <RoofSurfaceHighlight geometry={geometries.underside} roofId={roof.id} part="underside" side={roofFaceSide} />
      ) : null}
      {isSelected && !isUndersideSelected ? (
        <SelectionBoundsBox
          center={selectionCenter}
          size={selectionSize}
        />
      ) : null}
    </group>
  )
}

function RoofPlacementPreviewMesh({
  floors,
  preview,
}: {
  floors: FloorLevel[]
  preview: RoofPlacementPreview
}) {
  const previewCandidate = useMemo(() => {
    const previewFloors = floors.map((floor) =>
      floor.id === preview.floorId
        ? { ...floor, roofs: [...(floor.roofs ?? []), preview.roof] }
        : floor,
    )

    return resolveBuildingRoofs(previewFloors).find(
      (candidate) => candidate.roof.id === preview.roof.id,
    ) ?? null
  }, [floors, preview])
  const previewGeometry = useMemo(() => {
    if (!previewCandidate) {
      return null
    }

    const floor = floors.find((candidate) => candidate.id === preview.floorId)

    if (!floor) {
      return null
    }

    const elevation = floor.elevation + floor.roomHeight
    const roof = previewCandidate.roof
    const faces = previewCandidate.resolved.faces.map((face) =>
      face.map((point) => roofToLocal(roof, elevation, point)),
    )
    const geometries = createSolidRoofGeometryFromFaces(faces, undefined, getRoofThickness(roof))

    return {
      elevation: elevation + (roof.heightOffset ?? 0),
      geometries,
      position: getRoofRenderPosition(roof),
      roof,
    }
  }, [floors, preview.floorId, previewCandidate])

  useEffect(() => () => {
    previewGeometry?.geometries.top.dispose()
    previewGeometry?.geometries.shell.dispose()
    previewGeometry?.geometries.underside.dispose()
    previewGeometry?.geometries.soffit.dispose()
  }, [previewGeometry])

  if (!previewGeometry) {
    return null
  }

  const { elevation, geometries, position, roof } = previewGeometry

  return (
    <group
      position={[position.x, elevation, position.y]}
      rotation={[0, roof.rotation, 0]}
      renderOrder={20}
    >
      <mesh
        geometry={geometries.top}
        renderOrder={20}
        userData={{ houseDesignerRole: 'roof-placement-preview' }}
      >
        <meshBasicMaterial
          color="#3b82f6"
          depthWrite={false}
          opacity={0.2}
          side={DoubleSide}
          transparent
        />
        <Edges color="#2563eb" threshold={12} />
      </mesh>
      {(['shell', 'underside'] as const).map(part => (
        <mesh key={part} geometry={geometries[part]} renderOrder={20}
          userData={{ houseDesignerRole: 'roof-placement-preview-shell' }}>
          <meshBasicMaterial color="#60a5fa" depthWrite={false} opacity={0.12} side={DoubleSide} transparent />
        </mesh>
      ))}
    </group>
  )
}

function RoofMeshes({
  buildingRoomVolumes,
  floor,
  wallClippingRoofs,
  isActive,
  onRegisterPickTarget,
  renderedWalls,
  rooms,
  roofFaceSide,
  selectedRoofId,
  selectedSurface,
  shadowsEnabled,
  surfaceAssignments,
  wireframe,
}: {
  buildingRoomVolumes: BuildingRoomVolumes
  floor: FloorLevel
  wallClippingRoofs: WallClippingRoof[]
  isActive: boolean
  onRegisterPickTarget: (target: PickTarget) => () => void
  renderedWalls: RenderedWall[]
  rooms: DetectedRoom[]
  roofFaceSide?: Side
  selectedRoofId: string | null
  selectedSurface: SelectableSurface | null
  shadowsEnabled: boolean
  surfaceAssignments: SurfaceMaterialAssignment[]
  wireframe: boolean
}) {
  const elevation = floor.elevation + floor.roomHeight
  const roofsVisible = useContext(RoofVisibilityContext)
  const candidates = useMemo(() => wallClippingRoofs.filter((candidate) => candidate.floorId === floor.id),
    [wallClippingRoofs, floor.id])
  const buildingRoomCuts = buildingRoomVolumes.cuts
  const exteriorTrimCuts = buildingRoomVolumes.exteriorTrimCuts
  const rawDormerOpeningsByRoofId = useMemo(() => {
    const openings = new Map<string, Point[][]>()

    for (const model of floor.models ?? []) {
      if (!model.roofAttachment) continue
      const definition = modelsById.get(model.modelId)
      if (definition?.roofMount !== 'dormer') continue
      const roofOpenings = openings.get(model.roofAttachment.roofId) ?? []
      const attachedRoof = candidates.find(candidate => candidate.roof.id === model.roofAttachment?.roofId)?.roof
      const windowDefinition = modelsById.get(model.dormerWindowModelId ?? '') ??
        Array.from(modelsById.values()).find(
          (candidate) => candidate.wallMount === 'window',
        )
      roofOpenings.push(getDormerOpeningPolygon(
        model,
        definition,
        attachedRoof,
        windowDefinition,
      ))
      openings.set(model.roofAttachment.roofId, roofOpenings)
    }

    return openings
  }, [floor.models, candidates])

  const dormerOpeningsKey = JSON.stringify([...rawDormerOpeningsByRoofId])
  const dormerOpeningsByRoofId = useMemo(() => new Map<string, Point[][]>(JSON.parse(dormerOpeningsKey)), [dormerOpeningsKey])

  const assemblyInputs = useMemo(() => candidates.map(candidate => ({
    resolved: candidate.resolved, abuttingWalls: candidate.abuttingWalls,
    dormerOpenings: dormerOpeningsByRoofId.get(candidate.roof.id), roomCuts: buildingRoomCuts,
    exteriorTrimCuts,
  })), [candidates, dormerOpeningsByRoofId, buildingRoomCuts, exteriorTrimCuts])
  const [roofAssemblies, setRoofAssemblies] = useState(new Map<string, RoofGeometries>())
  useEffect(() => {
    if (!roofsVisible || !assemblyInputs.length) return
    const controller = new AbortController()
    void prepareRoofAssembly(assemblyInputs, controller.signal).then(async result => {
      const published=await publishViewportUpdate(() => startTransition(() => setRoofAssemblies(result)), () => controller.signal.aborted)
      if(!published) result.forEach(parts => Object.values(parts).forEach(g => g?.dispose()))
    }).catch(error => { if (!controller.signal.aborted) console.error('Roof preparation failed:', error) })
    return () => controller.abort()
  }, [roofsVisible, assemblyInputs])
  useEffect(() => () => {
    roofAssemblies.forEach(parts => Object.values(parts).forEach(geometry => geometry?.dispose()))
  }, [roofAssemblies])

  if (!roofsVisible) return null
  return (
    <>
      <RoofInfillMeshes
        buildingRoomCuts={buildingRoomCuts}
        floor={floor}
        onRegisterPickTarget={onRegisterPickTarget}
        resolvedRoofs={candidates.map(candidate => candidate.resolved)}
        renderedWalls={renderedWalls}
        rooms={rooms}
        roofFaceSide={roofFaceSide}
        selectedSurface={selectedSurface}
        shadowsEnabled={shadowsEnabled}
        surfaceAssignments={surfaceAssignments}
        wireframe={wireframe}
      />
      {candidates.map(({ roof, abuttingWalls }) =>
        roof.type === 'flat' ||
        roof.type === 'hip' ||
        roof.type === 'lean-to' ||
        roof.type === 'up-and-over' || roof.type === 'bay' ? roofAssemblies.has(roof.id) ? (
          <HipRoofMesh
            abuttingWalls={abuttingWalls}
            geometries={roofAssemblies.get(roof.id)!}
            key={roof.id}
            elevation={elevation}
            floorId={floor.id}
            isActive={isActive}
            isSelected={roof.id === selectedRoofId}
            isExteriorSelected={selectedSurface?.type === 'roof' && !selectedSurface.part &&
              selectedSurface.roofId === roof.id && selectedSurface.floorId === floor.id}
            isUndersideSelected={selectedSurface?.type === 'roof' &&
              selectedSurface.part === 'underside' && selectedSurface.roofId === roof.id &&
              selectedSurface.floorId === floor.id}
            onRegisterPickTarget={onRegisterPickTarget}
            roof={roof}
            roofFaceSide={roofFaceSide}
            shadowsEnabled={shadowsEnabled}
            surfaceAssignments={surfaceAssignments}
            wireframe={wireframe}
          />
        ) : null : null,
      )}
    </>
  )
}

function SelectableRoomSurfaces({
  ceilingRoomSignatures,
  ceilingOpenings,
  showCeiling = true,
  elevation,
  floorPlane,
  floorId,
  onRegisterPickTarget,
  floorOpenings,
  roomHeight,
  roomSurfacePolygonsBySignature,
  rooms,
  roofCutouts,
  selectedSurface,
  visibleRoomSignatures,
}: {
  ceilingRoomSignatures: ReadonlySet<string>
  ceilingOpenings: Point[][]
  showCeiling?: boolean
  elevation: number
  floorPlane?: ReturnType<typeof getFloorPlaneBounds> | null
  floorId: string
  onRegisterPickTarget: (target: PickTarget) => () => void
  floorOpenings: PlanCutout[]
  roomHeight: number
  roomSurfacePolygonsBySignature?: Map<string, Point[]>
  rooms: DetectedRoom[]
  roofCutouts: PlanCutout[]
  selectedSurface: SelectableSurface | null
  visibleRoomSignatures?: ReadonlySet<string> | null
}) {
  return (
    <>
      {floorPlane ? (
        <>
          <SelectableRoomSurfaceAreaMesh
            elevation={elevation}
            floorId={floorId}
            floorPlane={floorPlane}
            onRegisterPickTarget={onRegisterPickTarget}
            openings={floorOpenings}
            roomSurfacePolygonsBySignature={roomSurfacePolygonsBySignature}
            rooms={rooms}
            type="room-floor"
          />
          {showCeiling ? (
          <SelectableRoomSurfaceAreaMesh
            elevation={elevation}
            floorId={floorId}
            floorPlane={floorPlane}
            onRegisterPickTarget={onRegisterPickTarget}
            openings={[...ceilingOpenings, ...roofCutouts]}
            roomHeight={roomHeight}
            roomSurfacePolygonsBySignature={roomSurfacePolygonsBySignature}
            rooms={rooms.filter(room => ceilingRoomSignatures.has(room.signature))}
            type="ceiling"
          />
          ) : null}
        </>
      ) : null}
      {rooms
        .filter(
          (room) =>
            !visibleRoomSignatures ||
            visibleRoomSignatures.has(room.signature),
        )
        .flatMap((room) => {
          const polygon = getRenderableRoomPolygon(
            room,
            roomSurfacePolygonsBySignature,
          )

          return polygon
            ? [
                <SelectableRoomSurfaceMesh
                  key={`${room.signature}:floor`}
                  elevation={elevation}
                  floorId={floorId}
                  onRegisterPickTarget={onRegisterPickTarget}
                  openings={floorOpenings}
                  polygon={polygon}
                  room={room}
                  roomHeight={roomHeight}
                  selectedSurface={selectedSurface}
                  type="room-floor"
                />,
                showCeiling && ceilingRoomSignatures.has(room.signature) ? <SelectableRoomSurfaceMesh
                  key={`${room.signature}:ceiling`}
                  elevation={elevation}
                  floorId={floorId}
                  onRegisterPickTarget={onRegisterPickTarget}
                  openings={[...ceilingOpenings, ...roofCutouts]}
                  polygon={polygon}
                  room={room}
                  roomHeight={roomHeight}
                  selectedSurface={selectedSurface}
                  type="ceiling"
                /> : null,
              ]
            : []
        })}
    </>
  )
}

function SelectableRoomSurfaceAreaMesh({
  elevation,
  floorId,
  floorPlane,
  onRegisterPickTarget,
  openings,
  roomHeight = 0,
  roomSurfacePolygonsBySignature,
  rooms,
  type,
}: {
  elevation: number
  floorId: string
  floorPlane: NonNullable<ReturnType<typeof getFloorPlaneBounds>>
  onRegisterPickTarget: (target: PickTarget) => () => void
  openings: PlanCutout[]
  roomHeight?: number
  roomSurfacePolygonsBySignature?: Map<string, Point[]>
  rooms: DetectedRoom[]
  type: 'ceiling' | 'room-floor'
}) {
  const meshRef = useRef<Object3D>(null!)
  const y =
    type === 'room-floor'
      ? elevation
      : elevation + roomHeight - 0.015
  const pickSide = type === 'ceiling' ? BackSide : FrontSide
  const planeShapeKey = JSON.stringify([floorPlane.centerX, floorPlane.centerZ, floorPlane.size, openings])
  const shape = useMemo(() => {
    const [centerX, centerZ, size, cuts] = JSON.parse(planeShapeKey) as [number, number, number, PlanCutout[]]
    const halfSize = size / 2
    return createPlanShapesWithCutouts(
      [
        { x: centerX - halfSize, y: centerZ - halfSize },
        { x: centerX + halfSize, y: centerZ - halfSize },
        { x: centerX + halfSize, y: centerZ + halfSize },
        { x: centerX - halfSize, y: centerZ + halfSize },
      ],
      cuts,
    )
  }, [planeShapeKey])

  useHorizontalSurfaceVisibility(
    meshRef,
    y,
    type === 'room-floor' ? 'above' : 'below',
  )

  useEffect(() => {
    const object = meshRef.current

    if (!object) {
      return undefined
    }

    return onRegisterPickTarget({
      blocksCollision: false,
      floorId,
      kind: 'room-surface-area',
      object,
      pickSide,
      roomSurfacePolygonsBySignature,
      rooms,
      surfaceType: type,
    })
  }, [
    floorId,
    onRegisterPickTarget,
    pickSide,
    roomSurfacePolygonsBySignature,
    rooms,
    type,
  ])

  return (
    <mesh
      ref={meshRef}
      position={[0, y, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      renderOrder={-2}
    >
      <shapeGeometry args={[shape]} />
      <meshBasicMaterial
        color="#000000"
        depthWrite={false}
        opacity={0}
        side={pickSide}
        transparent
      />
    </mesh>
  )
}

type HorizontalSurfaceVisibilityEntry = {
  footprint?: Point[]
  surfaceRef: MutableRefObject<{ visible: boolean }>
  visibleFrom: 'above' | 'below'
  y: number
}

type HorizontalSurfaceVisibilityRegistry = Map<symbol, HorizontalSurfaceVisibilityEntry> & {
  revision: number
}

const HorizontalSurfaceVisibilityContext =
  createContext<HorizontalSurfaceVisibilityRegistry | null>(null)

function getHorizontalSurfaceVisibility(
  { footprint, visibleFrom, y }: Omit<HorizontalSurfaceVisibilityEntry, 'surfaceRef'>,
  cameraPosition: { x: number; y: number; z: number },
) {
  const visibleSideDistance = visibleFrom === 'above'
    ? cameraPosition.y - y
    : y - cameraPosition.y
  const isOutsideFootprint = footprint &&
    !isPointInsideOrOnPolygon({ x: cameraPosition.x, y: cameraPosition.z }, footprint)
  // Suppress edge-on exterior lines while preserving views through openings.
  return visibleSideDistance >= 0 &&
    (!isOutsideFootprint || visibleSideDistance > 0.05)
}

function updateHorizontalSurfaceVisibility(entry: HorizontalSurfaceVisibilityEntry, position: { x: number; y: number; z: number }) {
  if (entry.surfaceRef.current) entry.surfaceRef.current.visible = getHorizontalSurfaceVisibility(entry, position)
}

function HorizontalSurfaceVisibilityController() {
  const registry = useContext(HorizontalSurfaceVisibilityContext)
  const lastCameraPosition = useRef<[number, number, number] | null>(null)
  const lastRegistryRevision = useRef(-1)

  useFrame(({ camera }) => {
    if (!registry) return
    const previous = lastCameraPosition.current
    if (previous?.[0] === camera.position.x && previous[1] === camera.position.y &&
      previous[2] === camera.position.z && lastRegistryRevision.current === registry.revision) return
    lastRegistryRevision.current = registry.revision
    lastCameraPosition.current = [camera.position.x, camera.position.y, camera.position.z]
    registry.forEach(entry => updateHorizontalSurfaceVisibility(entry, camera.position))
  })

  return null
}

function useHorizontalSurfaceVisibility(
  surfaceRef: MutableRefObject<{ visible: boolean }>,
  y: number,
  visibleFrom: 'above' | 'below',
  footprint?: Point[],
) {
  const registry = useContext(HorizontalSurfaceVisibilityContext)
  const key = useRef(Symbol('horizontal-surface-visibility'))
  const camera = useThree(state => state.camera)

  useLayoutEffect(() => {
    if (!registry) return
    const entry = { footprint, surfaceRef, visibleFrom, y }
    const release = surfaceRef.current && registerViewportSurfaceVisibility(surfaceRef.current,
      position => getHorizontalSurfaceVisibility({ footprint, visibleFrom, y }, position))
    registry.set(key.current, entry)
    registry.revision++
    // Async geometry and restored ceilings can mount while the camera is idle.
    updateHorizontalSurfaceVisibility(entry, camera.position)
    return () => { release?.(); registry.delete(key.current); registry.revision++ }
  }, [camera, footprint, registry, surfaceRef, visibleFrom, y])
}

function resolveFloorFinish(elevation: number, settings: EditorSettings, assignment?: SurfaceMaterialAssignment) {
  return surfaceMaterialsById.get(assignment?.materialId ?? defaultFloorFinishId(elevation, settings))
}

function RoomFloorSurface({
  assignment,
  elevation,
  footprints,
  polygon,
  shadowsEnabled,
  wireframe,
}: {
  assignment?: SurfaceMaterialAssignment
  elevation: number
  footprints: PlanFootprint[]
  polygon: Point[]
  shadowsEnabled: boolean
  wireframe: boolean
}) {
  const meshRef = useRef<Object3D>(null!)
  const material = resolveFloorFinish(elevation, useEditorSettings(), assignment)
  const shapes = useMemo(
    () => footprints.map(createPlanShapeWithHoles),
    [footprints],
  )
  const floorBatchData = useMemo(() => ({
    houseDesignerRole: material ? 'room-floor-finish' : 'room-floor-base',
    floorSurfaceBatchKey: getFloorSurfaceBatchKey(elevation, material, assignment),
  }), [elevation, material, assignment])

  useHorizontalSurfaceVisibility(meshRef, elevation, 'above', polygon)

  return (
    <mesh
      ref={meshRef}
      position={[0, elevation, 0]}
      receiveShadow={Boolean(material) || shadowsEnabled}
      rotation={[-Math.PI / 2, 0, 0]}
      renderOrder={material ? 2 : 1}
      userData={floorBatchData}
    >
      <shapeGeometry args={[shapes]} />
      {material ? <SurfaceMeshStandardMaterial
        assignment={assignment}
        material={material}
        side={FrontSide}
        wireframe={wireframe}
      /> : <meshStandardMaterial
        color="#f8fafc"
        roughness={0.82}
        side={FrontSide}
        wireframe={wireframe}
      />}
    </mesh>
  )
}

function getLocalLightY(floor: FloorLevel, height: number, kind: LocalLightSlot['kind']) {
  // Anchor the downward cone to the spotlight marker.
  if (kind === 'spot') return floor.elevation + height
  const maximumHeight = Math.max(0.2, floor.roomHeight - POINT_LIGHT_CEILING_CLEARANCE_METERS)
  return floor.elevation + Math.min(height, maximumHeight)
}

function getSpotlightHalfAngle(spread: number | undefined, defaultSpread: number | undefined) {
  return Math.max(5, Math.min(120, spread ?? defaultSpread ?? 36)) * Math.PI / 360
}

function getFloorLocalLightSlots(floor: FloorLevel, includeDisabled = false) {
  const slots: LocalLightSlot[] = []

  for (const model of floor.models ?? []) {
    const modelDefinition = modelsById.get(model.modelId)

    if (!modelDefinition?.isLight || (!includeDisabled && model.lightEnabled === false)) {
      continue
    }

    const height = model.height ?? modelDefinition.height
    const lightKind = modelDefinition.lightKind ?? 'point'
    const y = getLocalLightY(floor, height, lightKind)

    slots.push({
      angle: lightKind === 'spot' ? getSpotlightHalfAngle(model.lightSpread, modelDefinition.lightSpread) : Math.PI / 3,
      color: model.lightColor ?? modelDefinition.lightColor ?? modelDefinition.color,
      diameter: model.lightDiameter,
      distance: Math.max(
        0.5,
        Math.min(
          30,
          model.lightDistance ??
            modelDefinition.lightDistance ??
            DEFAULT_LOCAL_LIGHT_DISTANCE,
        ),
      ),
      falloff: Math.max(
        0.5,
        Math.min(
          2,
          model.lightFalloff ??
            modelDefinition.lightFalloff ??
            DEFAULT_LOCAL_LIGHT_FALLOFF,
        ),
      ),
      id: model.id,
      kind: lightKind,
      penumbra: lightKind === 'spot' ? 0.45 : 0.75,
      position: [model.position.x, y, model.position.y],
      power:
        (model.lightEnabled === false ? 0 : model.lightPower ?? modelDefinition.lightPower ?? 450) *
        LOCAL_LIGHT_RENDER_POWER_SCALE,
      target: [model.position.x, y - 1, model.position.y],
    })
  }

  return slots
}

function drawPlanPath(
  context: CanvasRenderingContext2D,
  polygon: Point[],
  worldToCanvas: (point: Point) => Point,
) {
  polygon.forEach((point, index) => {
    const canvasPoint = worldToCanvas(point)

    if (index === 0) {
      context.moveTo(canvasPoint.x, canvasPoint.y)
    } else {
      context.lineTo(canvasPoint.x, canvasPoint.y)
    }
  })
  context.closePath()
}

function createBakedFloorLightmapTextures({
  daylightEnabled,
  floor,
  lightDirection,
  roomPolygons,
  walls,
}: {
  daylightEnabled: boolean
  floor: FloorLevel
  lightDirection: LightDirection
  roomPolygons: Point[][]
  walls: Wall[]
}) {
  const floorPlane = getFloorPlaneBounds(floor)

  if (!floorPlane || roomPolygons.length === 0) {
    return null
  }

  const shadowCanvas = document.createElement('canvas')
  const lightCanvas = document.createElement('canvas')
  shadowCanvas.width = BAKED_FLOOR_LIGHTMAP_SIZE
  shadowCanvas.height = BAKED_FLOOR_LIGHTMAP_SIZE
  lightCanvas.width = BAKED_FLOOR_LIGHTMAP_SIZE
  lightCanvas.height = BAKED_FLOOR_LIGHTMAP_SIZE
  const shadowContext = shadowCanvas.getContext('2d')
  const lightContext = lightCanvas.getContext('2d')

  if (!shadowContext || !lightContext) {
    return null
  }

  const halfSize = floorPlane.size / 2
  const minX = floorPlane.centerX - halfSize
  const minZ = floorPlane.centerZ - halfSize
  const worldToCanvas = (point: Point): Point => ({
    x: ((point.x - minX) / floorPlane.size) * BAKED_FLOOR_LIGHTMAP_SIZE,
    y: ((point.y - minZ) / floorPlane.size) * BAKED_FLOOR_LIGHTMAP_SIZE,
  })
  const drawRoomClip = (context: CanvasRenderingContext2D) => {
    context.beginPath()
    roomPolygons.forEach((polygon) => drawPlanPath(context, polygon, worldToCanvas))
    context.clip()
  }

  shadowContext.save()
  drawRoomClip(shadowContext)
  shadowContext.lineCap = 'round'
  shadowContext.lineJoin = 'round'

  const lightSlots = getFloorLocalLightSlots(floor)

  walls.forEach((wall) => {
    const start = worldToCanvas(wall.start)
    const end = worldToCanvas(wall.end)

    shadowContext.beginPath()
    shadowContext.moveTo(start.x, start.y)
    shadowContext.lineTo(end.x, end.y)
    shadowContext.strokeStyle = `rgba(0, 0, 0, ${BAKED_FLOOR_CONTACT_SHADOW_ALPHA})`
    shadowContext.lineWidth = Math.max(
      3,
      (wall.thickness / floorPlane.size) * BAKED_FLOOR_LIGHTMAP_SIZE * 0.95,
    )
    shadowContext.stroke()
  })
  shadowContext.restore()

  lightContext.save()
  drawRoomClip(lightContext)
  if (daylightEnabled) {
    const sunGradientStart = {
      x:
        BAKED_FLOOR_LIGHTMAP_SIZE *
        (0.5 - Math.cos(lightDirection.azimuth) * 0.5),
      y:
        BAKED_FLOOR_LIGHTMAP_SIZE *
        (0.5 - Math.sin(lightDirection.azimuth) * 0.5),
    }
    const sunGradientEnd = {
      x:
        BAKED_FLOOR_LIGHTMAP_SIZE *
        (0.5 + Math.cos(lightDirection.azimuth) * 0.5),
      y:
        BAKED_FLOOR_LIGHTMAP_SIZE *
        (0.5 + Math.sin(lightDirection.azimuth) * 0.5),
    }
    const daylightGradient = lightContext.createLinearGradient(
      sunGradientStart.x,
      sunGradientStart.y,
      sunGradientEnd.x,
      sunGradientEnd.y,
    )
    daylightGradient.addColorStop(0, 'rgba(255, 248, 232, 0.18)')
    daylightGradient.addColorStop(0.55, 'rgba(244, 248, 255, 0.08)')
    daylightGradient.addColorStop(1, 'rgba(126, 161, 213, 0.02)')
    lightContext.fillStyle = daylightGradient
    lightContext.fillRect(
      0,
      0,
      BAKED_FLOOR_LIGHTMAP_SIZE,
      BAKED_FLOOR_LIGHTMAP_SIZE,
    )
  }

  lightSlots.forEach((slot) => {
    const center = worldToCanvas({ x: slot.position[0], y: slot.position[2] })
    const radius =
      (Math.min(slot.distance, 8) / floorPlane.size) * BAKED_FLOOR_LIGHTMAP_SIZE
    const color = new Color(slot.color)
    const gradient = lightContext.createRadialGradient(
      center.x,
      center.y,
      0,
      center.x,
      center.y,
      Math.max(8, radius),
    )
    const alpha = Math.min(
      BAKED_FLOOR_LIGHT_MAX_ALPHA,
      0.1 + slot.power / 750,
    )

    gradient.addColorStop(
      0,
      `rgba(${Math.round(color.r * 255)}, ${Math.round(
        color.g * 255,
      )}, ${Math.round(color.b * 255)}, ${alpha.toFixed(3)})`,
    )
    gradient.addColorStop(
      1,
      `rgba(${Math.round(color.r * 255)}, ${Math.round(
        color.g * 255,
      )}, ${Math.round(color.b * 255)}, 0)`,
    )
    lightContext.fillStyle = gradient
    lightContext.fillRect(
      center.x - radius,
      center.y - radius,
      radius * 2,
      radius * 2,
    )
  })
  lightContext.restore()

  const shadowTexture = new CanvasTexture(shadowCanvas)
  const lightTexture = new CanvasTexture(lightCanvas)
  shadowTexture.needsUpdate = true
  lightTexture.needsUpdate = true

  return {
    floorPlane,
    lightCount: lightSlots.length,
    lightTexture,
    shadowTexture,
  }
}

function BakedFloorLightmap({
  daylightEnabled,
  enabled,
  floor,
  lightDirection,
  roomSurfacePolygonsBySignature,
  rooms,
  walls,
  wireframe,
}: {
  daylightEnabled: boolean
  enabled: boolean
  floor: FloorLevel
  lightDirection: LightDirection
  roomSurfacePolygonsBySignature?: Map<string, Point[]>
  rooms: DetectedRoom[]
  walls: Wall[]
  wireframe: boolean
}) {
  const roomPolygons = useMemo(
    () =>
      rooms
        .map((room) =>
          getRenderableRoomPolygon(room, roomSurfacePolygonsBySignature),
        )
        .filter((polygon): polygon is Point[] => Boolean(polygon)),
    [roomSurfacePolygonsBySignature, rooms],
  )
  const bakedLightmap = useMemo(
    () =>
      enabled && !wireframe
        ? createBakedFloorLightmapTextures({
            daylightEnabled,
            floor,
            lightDirection,
            roomPolygons,
            walls,
          })
        : null,
    [
      daylightEnabled,
      enabled,
      floor,
      lightDirection.azimuth,
      lightDirection.elevation,
      roomPolygons,
      walls,
      wireframe,
    ],
  )

  useEffect(() => {
    if (!bakedLightmap) {
      return undefined
    }

    recordEngineLog(
      'floor-lightmap-baked',
      `${floor.id}: ${BAKED_FLOOR_LIGHTMAP_SIZE}x${BAKED_FLOOR_LIGHTMAP_SIZE}, ${bakedLightmap.lightCount} lights`,
    )

    return () => {
      bakedLightmap.shadowTexture.dispose()
      bakedLightmap.lightTexture.dispose()
    }
  }, [bakedLightmap, floor.id])

  if (!bakedLightmap) {
    return null
  }

  return (
    <group
      position={[
        bakedLightmap.floorPlane.centerX,
        floor.elevation + 0.018,
        bakedLightmap.floorPlane.centerZ,
      ]}
      renderOrder={5}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry
          args={[
            bakedLightmap.floorPlane.size,
            bakedLightmap.floorPlane.size,
          ]}
        />
        <meshBasicMaterial
          color="#000000"
          depthWrite={false}
          map={bakedLightmap.shadowTexture}
          opacity={1}
          polygonOffset
          polygonOffsetFactor={-4}
          polygonOffsetUnits={-4}
          transparent
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry
          args={[
            bakedLightmap.floorPlane.size,
            bakedLightmap.floorPlane.size,
          ]}
        />
        <meshBasicMaterial
          blending={AdditiveBlending}
          color="#ffffff"
          depthWrite={false}
          map={bakedLightmap.lightTexture}
          opacity={1}
          polygonOffset
          polygonOffsetFactor={-5}
          polygonOffsetUnits={-5}
          transparent
        />
      </mesh>
    </group>
  )
}

type FloorExtension = {
  key: string
  footprint: PlanFootprint
  roomSignature: string
  role: 'dormer-floor' | 'doorway-floor'
}

function getRoomFloorPolygons(rooms: DetectedRoom[], surfacePolygons: Map<string, Point[]> | undefined) {
  return rooms.flatMap(room => {
    const polygon = getRenderableRoomPolygon(room, surfacePolygons)
    return polygon ? [{ signature: room.signature, polygon }] : []
  })
}

function getDormerFloorPatches(recesses: DormerFloorRecess[], floorId: string, roomFloors: ReturnType<typeof getRoomFloorPolygons>,
  floorOpenings: PlanCutout[], stairOpenings: PlanCutout[], doorways: PlanFootprint[] = []): FloorExtension[] {
  const floorRecesses = recesses.filter(recess => recess.floorId === floorId)
  if (!floorRecesses.length) return []
  const covered = [
    ...roomFloors.flatMap(({ polygon }) => subtractPlanCutouts(polygon, floorOpenings)),
    ...stairOpenings,
    ...doorways,
  ]
  return floorRecesses.flatMap(recess => {
    const distance = (polygon: Point[]) => isPointInsideOrOnPolygon(recess.roomProbe, polygon) ? 0
      : Math.min(...polygon.map((p, i) => getDistanceToSegment(recess.roomProbe, p, polygon[(i + 1) % polygon.length])))
    const adjoining = [...roomFloors].sort((a, b) => distance(a.polygon) - distance(b.polygon))[0]
    if (!adjoining) return []
    const patches = subtractPlanCutouts(recess.polygon, covered)
    covered.push(...patches)
    return patches.map((footprint, index) => ({
      key: `dormer:${recess.modelId}:${index}`, footprint, roomSignature: adjoining.signature, role: 'dormer-floor',
    }))
  })
}

/** Use the rendered floor footprints to cut the bare slab cap. */
function prepareFloorTopSurfaces(data: RenderedFloorData, floorOpenings: PlanCutout[], stairOpenings: PlanCutout[],
  surfaceAssignments: SurfaceMaterialAssignment[], recesses: DormerFloorRecess[], includeUnfinished: boolean, settings: EditorSettings) {
  const { floor, rooms, roomSurfacePolygonsBySignature, geometryContextWalls } = data
  const roomFloors = getRoomFloorPolygons(rooms, roomSurfacePolygonsBySignature)
  const coverage: PlanFootprint[] = []
  const roomTops = roomFloors.flatMap(room => {
    const assignment = getRoomFloorMaterialAssignment(surfaceAssignments, floor.id, room.signature, room.polygon, rooms)
    if (!includeUnfinished && !resolveFloorFinish(floor.elevation, settings, assignment)) return []
    const footprints = subtractPlanCutouts(room.polygon, [...floorOpenings, ...coverage])
    coverage.push(...footprints)
    return footprints.length ? [{ ...room, assignment, footprints }] : []
  })
  const walls = geometryContextWalls.map(wall => ({ ...wall,
    openings: wall.openings?.filter(opening => modelsById.get(opening.modelId)?.roofMount !== 'dormer'),
  }))
  const doorways = buildDoorwayFloorPatches(walls, roomFloors, floorOpenings)
  const extensions: FloorExtension[] = doorways.patches.map((footprint, index) => ({
    key: `doorway:${footprint.wallId}:${footprint.openingId}:${index}`, footprint,
    roomSignature: footprint.roomSignature, role: 'doorway-floor',
  }))
  extensions.push(...getDormerFloorPatches(recesses, floor.id, roomFloors, floorOpenings, stairOpenings, doorways.patches))
  coverage.push(...extensions.map(extension => extension.footprint))
  const portals: PortalFloorGeometry[] = walls.flatMap(wall => {
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y, length = Math.hypot(dx, dy)
    if (length < 1e-6) return []
    return (wall.openings ?? []).flatMap(opening => {
      if (opening.bottom > .05 || doorways.replacedPortals.has(doorwayFloorKey(wall.id, opening.id))) return []
      const center = getWallPointAtDistance(wall, opening.center)
      const point = (along: number, across: number) => ({
        x: center.x + (dx * along - dy * across) / length,
        y: center.y + (dy * along + dx * across) / length,
      })
      const w = opening.width / 2, d = wall.thickness / 2
      const footprints = subtractPlanCutouts([point(-w, -d), point(w, -d), point(w, d), point(-w, d)], [...floorOpenings, ...coverage])
      coverage.push(...footprints)
      return footprints.length ? [{ footprints, wall, openingId: opening.id,
        exteriorSide: wall.kind === 'external' ? getExteriorWallSide(wall, rooms) : undefined }] : []
    })
  })
  return { roomFloors, roomTops, extensions, portals, coverage }
}

function RoomFloorExtensionPatch({ floorId, roomSignature, elevation, footprint, assignment, wireframe, onRegisterPickTarget,
  role, isSelected = false }: {
  floorId: string; roomSignature: string; elevation: number; footprint: PlanFootprint
  assignment?: SurfaceMaterialAssignment; wireframe: boolean
  onRegisterPickTarget: (target: PickTarget) => () => void
  role: FloorExtension['role']
  isSelected?: boolean
}) {
  const ref = useRef<Object3D>(null!)
  const footprints = useMemo(() => [footprint], [footprint])
  const highlightShapes = useMemo(() => isSelected ? [createPlanShapeWithHoles(footprint)] : [], [isSelected, footprint])
  useEffect(() => onRegisterPickTarget({ blocksCollision: false, floorId, kind: 'surface', object: ref.current,
    pickSide: FrontSide, surface: { type: 'room-floor', floorId, roomSignature },
  }), [floorId, roomSignature, onRegisterPickTarget])
  return <group ref={ref} userData={{ houseDesignerRole: role, floorId, roomSignature }}>
    <RoomFloorSurface elevation={elevation} polygon={footprint.outline} footprints={footprints}
      assignment={assignment} shadowsEnabled wireframe={wireframe} />
    {isSelected ? <mesh position={[0, elevation, 0]}
      name="room-floor-extension-selection-highlight"
      userData={{ selectionDecoration: true, houseDesignerRole: 'room-floor-highlight', floorId, roomSignature }}
      rotation={[-Math.PI / 2, 0, 0]} renderOrder={6} raycast={() => null}>
      <shapeGeometry args={[highlightShapes]} />
      <meshBasicMaterial color="#f97316" depthTest depthWrite={false} opacity={0.28}
        polygonOffset polygonOffsetFactor={-8} polygonOffsetUnits={-8} side={FrontSide} transparent />
    </mesh> : null}
  </group>
}

function RoomFloorExtensions({ extensions, roomFloors, floor, rooms, surfaceAssignments, selectedSurface, wireframe, onRegisterPickTarget }: {
  extensions: FloorExtension[]; roomFloors: ReturnType<typeof getRoomFloorPolygons>; floor: FloorLevel; rooms: DetectedRoom[]
  surfaceAssignments: SurfaceMaterialAssignment[]; selectedSurface?: SelectableSurface | null; wireframe: boolean
  onRegisterPickTarget: (target: PickTarget) => () => void
}) {
  return <>{extensions.map(({ key, footprint, roomSignature, role }) => {
    const polygon = roomFloors.find(room => room.signature === roomSignature)?.polygon
    const assignment = getRoomFloorMaterialAssignment(surfaceAssignments, floor.id, roomSignature, polygon, rooms)
    return <RoomFloorExtensionPatch key={key} floorId={floor.id} roomSignature={roomSignature} elevation={floor.elevation}
      role={role} footprint={footprint} assignment={assignment} wireframe={wireframe} onRegisterPickTarget={onRegisterPickTarget}
      isSelected={selectedSurface?.type === 'room-floor' && selectedSurface.floorId === floor.id &&
        selectedSurface.roomSignature === roomSignature} />
  })}</>
}

function RoomPortalFloorMesh({
  assignment,
  elevation,
  floorId,
  isSelected,
  material,
  onRegisterPickTarget,
  portal,
  shadowsEnabled,
  vxgi,
  wireframe,
}: {
  assignment?: SurfaceMaterialAssignment
  elevation: number
  floorId: string
  isSelected: boolean
  material?: SurfaceMaterialProduct
  onRegisterPickTarget: (target: PickTarget) => () => void
  portal: PortalFloorGeometry
  shadowsEnabled: boolean
  vxgi: boolean
  wireframe: boolean
}) {
  const meshRef = useRef<Object3D>(null!)
  const shapes = useMemo(() => portal.footprints.map(createPlanShapeWithHoles), [portal.footprints])
  const surface = useMemo<SelectableSurface>(
    () => ({
      floorId,
      openingId: portal.openingId,
      type: 'portal-floor',
      wallId: portal.wall.id,
    }),
    [floorId, portal.openingId, portal.wall.id],
  )

  useHorizontalSurfaceVisibility(meshRef, elevation, 'above')

  useLayoutEffect(() => {
    const mesh = meshRef.current
    if (!vxgi || !mesh || portal.exteriorSide === undefined) return
    return attachWallMountedLighting(mesh, portal.wall, portal.exteriorSide)
  }, [portal.wall, portal.exteriorSide, shapes, vxgi])

  useEffect(() => {
    const object = meshRef.current

    if (!object) {
      return undefined
    }

    return onRegisterPickTarget({
      blocksCollision: false,
      floorId,
      kind: 'surface',
      object,
      pickSide: FrontSide,
      surface,
    })
  }, [floorId, onRegisterPickTarget, surface])

  return (
    <group>
      <mesh
        ref={meshRef}
        position={[0, elevation, 0]}
        receiveShadow={shadowsEnabled}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={2}
        userData={{ houseDesignerRole: 'portal-floor', floorId }}
      >
        <shapeGeometry args={[shapes]} />
        {material ? (
          <SurfaceMeshStandardMaterial
            assignment={assignment}
            material={material}
            side={FrontSide}
            wireframe={wireframe}
          />
        ) : (
          <meshStandardMaterial
            color="#f8fafc"
            roughness={0.82}
            side={FrontSide}
            wireframe={wireframe}
          />
        )}
      </mesh>
      {isSelected ? (
        <mesh
          name="portal-floor-selection-highlight"
          userData={{ selectionDecoration: true, houseDesignerRole: 'portal-floor-highlight', floorId }}
          position={[0, elevation, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={6}
        >
          <shapeGeometry args={[shapes]} />
          <meshBasicMaterial
            color="#f97316"
            depthWrite={false}
            opacity={0.28}
            polygonOffset
            polygonOffsetFactor={-8}
            polygonOffsetUnits={-8}
            side={FrontSide}
            transparent
          />
        </mesh>
      ) : null}
    </group>
  )
}

function FloorTopSurfaces({
  floor,
  onRegisterPickTarget,
  rooms,
  selectedSurface,
  shadowsEnabled,
  surfaceAssignments,
  top,
  vxgi,
  wireframe,
}: {
  floor: FloorLevel
  onRegisterPickTarget: (target: PickTarget) => () => void
  rooms: DetectedRoom[]
  selectedSurface: SelectableSurface | null
  shadowsEnabled: boolean
  surfaceAssignments: SurfaceMaterialAssignment[]
  top?: ReturnType<typeof prepareFloorTopSurfaces>
  vxgi: boolean
  wireframe: boolean
}) {
  const settings = useEditorSettings()
  if (!top) return null
  const { id: floorId, elevation } = floor
  return <>
    {top.roomTops.map(room => <RoomFloorSurface key={room.signature} elevation={elevation} assignment={room.assignment}
      footprints={room.footprints} polygon={room.polygon} shadowsEnabled={shadowsEnabled} wireframe={wireframe} />)}
    <RoomFloorExtensions extensions={top.extensions} roomFloors={top.roomFloors} floor={floor} rooms={rooms}
      surfaceAssignments={surfaceAssignments} selectedSurface={selectedSurface} wireframe={wireframe}
      onRegisterPickTarget={onRegisterPickTarget} />
    {top.portals.map((portal) => {
    const surface: SelectableSurface = {
      floorId,
      openingId: portal.openingId,
      type: 'portal-floor',
      wallId: portal.wall.id,
    }
    const assignment = surfaceAssignments.findLast(
      (candidate) =>
        candidate.target.type === 'portal-floor' &&
        candidate.target.floorId === floorId &&
        candidate.target.wallId === portal.wall.id &&
        candidate.target.openingId === portal.openingId,
    )
    const material = resolveFloorFinish(elevation, settings, assignment)

    return (
      <RoomPortalFloorMesh
        key={`${portal.wall.id}:${portal.openingId}`}
        assignment={assignment}
        elevation={elevation}
        floorId={floorId}
        isSelected={surfacesMatch(selectedSurface, surface)}
        material={material}
        onRegisterPickTarget={onRegisterPickTarget}
        portal={portal}
        shadowsEnabled={shadowsEnabled}
        vxgi={vxgi}
        wireframe={wireframe}
      />
    )
  })}
  </>
}

function RoomCeilingFinishMesh({
  assignment,
  elevation,
  materialId,
  openings,
  polygon,
  roomHeight,
  roofCeilingFaces,
  shadowsEnabled,
  wireframe,
}: {
  assignment?: SurfaceMaterialAssignment
  elevation: number
  materialId?: string
  openings: PlanCutout[]
  polygon: Point[]
  roomHeight: number
  roofCeilingFaces: RoofVertex[][]
  shadowsEnabled: boolean
  wireframe: boolean
}) {
  const meshRef = useRef<Object3D>(null!)
  const material = materialId ? surfaceMaterialsById.get(materialId) : undefined
  const shadeStrength = useContext(RoomWallShadingContext)
  const ceilingShade = useMemo(() => {
    const map = shadeStrength && createCeilingShadeMap(polygon)
    return map && shadeStrength ? { map, strength: shadeStrength } : null
  }, [polygon, shadeStrength])
  useEffect(() => () => ceilingShade?.map.dispose(), [ceilingShade])
  const ceilingShader = useMemo(() => ceilingShade ? withCeilingShading({}, ceilingShade.strength) : {}, [ceilingShade])
  const visualPolygon = useMemo(
    () => getOffsetFootprint(polygon, CEILING_VISUAL_OVERLAP_METERS),
    [polygon],
  )
  const shapes = useMemo(
    () => createPlanShapesWithCutouts(visualPolygon, openings),
    [openings, visualPolygon],
  )
  const y = elevation + roomHeight - CEILING_VERTICAL_OVERLAP_METERS
  const slopingGeometry = useMemo(() => {
    const positions: number[] = [], uvs: number[] = []
    for (const face of roofCeilingFaces) for (let i = 1; i < face.length - 1; i++) {
      const [a, b, c] = [face[0], face[i], face[i + 1]]
      const cross = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])
      const vertical = Math.abs(cross) < 1e-10
      for (const p of vertical || cross > 0 ? [a, b, c] : [a, c, b]) {
        positions.push(...p)
        if (vertical) uvs.push(Math.abs(b[0] - a[0]) >= Math.abs(b[2] - a[2]) ? p[0] : p[2], p[1])
        else uvs.push(p[0], -p[2])
      }
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
    geometry.computeVertexNormals()
    return geometry
  }, [roofCeilingFaces])
  useEffect(() => () => slopingGeometry.dispose(), [slopingGeometry])
  // This surface already sits below the slab. Keep its actual depth so its
  // edge cannot be pulled through the roof or walls at shallow viewing angles.

  useHorizontalSurfaceVisibility(meshRef, y, 'below', visualPolygon)

  return (
    <group>
      <mesh geometry={slopingGeometry} receiveShadow castShadow={shadowsEnabled}
        userData={{ houseDesignerRole: 'room-sloping-ceiling-finish' }}>
        {material && assignment ? <SurfaceMeshStandardMaterial assignment={assignment} ceilingShade={ceilingShade}
          material={material} side={FrontSide} wireframe={wireframe} /> :
          <meshStandardMaterial key={ceilingShade ? 'design' : 'standard'} {...ceilingShader}
            lightMap={ceilingShade?.map ?? null} lightMapIntensity={0}
            color="#ffffff" roughness={0.82} side={FrontSide} wireframe={wireframe} />}
      </mesh>
      {/* The finish is hidden from attic views, but the room's ceiling must
          still block sunlight. Keep its shadow geometry independent of the
          camera-dependent finish visibility. */}
      {shadowsEnabled ? (
        <mesh
          castShadow
          // Put the shadow-only lid at the wall head. A lid coincident with
          // the underside left a row of partly lit wall pixels at the seam.
          position={[0, y + CEILING_VERTICAL_OVERLAP_METERS, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          visible={false}
          userData={{
            [SUN_SHADOW_BLOCKER_USER_DATA]: true,
            houseDesignerRole: 'room-ceiling-shadow-blocker',
          }}
        >
          <shapeGeometry args={[shapes]} />
          <meshStandardMaterial
            colorWrite={false}
            depthWrite={false}
            shadowSide={DoubleSide}
          />
        </mesh>
      ) : null}
      <mesh
        ref={meshRef}
        position={[0, y, 0]}
        receiveShadow
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={2}
        userData={{ houseDesignerRole: 'room-ceiling-finish' }}
      >
        <shapeGeometry args={[shapes]} />
        {material && assignment ? <SurfaceMeshStandardMaterial
          assignment={assignment}
          ceilingShade={ceilingShade}
          material={material}
          side={BackSide}
          wireframe={wireframe}
        /> : <meshStandardMaterial key={ceilingShade ? 'design' : 'standard'} {...ceilingShader}
          lightMap={ceilingShade?.map ?? null} lightMapIntensity={0}
          color="#ffffff" roughness={0.82} side={BackSide} wireframe={wireframe} />}
      </mesh>
    </group>
  )
}

function RoomCeilingFinishes({
  ceilingRoomSignatures,
  elevation,
  enabled = true,
  floorId,
  openings,
  roomSurfacePolygonsBySignature,
  roomHeight,
  rooms,
  roofCutouts,
  shadowsEnabled,
  surfaceAssignments,
  visibleRoomSignatures,
  wireframe,
}: {
  ceilingRoomSignatures: ReadonlySet<string>
  elevation: number
  enabled?: boolean
  floorId: string
  openings: Point[][]
  roomSurfacePolygonsBySignature?: Map<string, Point[]>
  roomHeight: number
  rooms: DetectedRoom[]
  roofCutouts: PlanCutout[]
  shadowsEnabled: boolean
  surfaceAssignments: SurfaceMaterialAssignment[]
  visibleRoomSignatures?: ReadonlySet<string> | null
  wireframe: boolean
}) {
  const roomCuts = useContext(BuildingRoomCutsContext)
  const combinedOpenings = useMemo(() => [...openings, ...roofCutouts], [openings, roofCutouts])
  const roofFacesByRoom = useMemo(() => new Map(rooms.map(room => {
    const polygon = getRenderableRoomPolygon(room, roomSurfacePolygonsBySignature)
    return [room.signature, polygon ? getRoomRoofCeilingFaces(roomCuts, floorId, polygon,
      elevation + roomHeight - CEILING_VERTICAL_OVERLAP_METERS, elevation, openings) : []] as const
  })), [rooms, roomSurfacePolygonsBySignature, roomCuts, floorId, elevation, roomHeight, openings])
  if (!enabled) return null
  return (
    <group>
      {rooms
        .filter(
          (room) =>
            ceilingRoomSignatures.has(room.signature) &&
            (!visibleRoomSignatures || visibleRoomSignatures.has(room.signature)),
        )
        .map((room) => {
          const polygon = getRenderableRoomPolygon(
            room,
            roomSurfacePolygonsBySignature,
          )
          const assignment = getRoomCeilingMaterialAssignment(
            surfaceAssignments,
            floorId,
            room.signature,
            polygon,
            rooms,
          )

          return polygon ? (
            <RoomCeilingFinishMesh
              key={room.signature}
              assignment={assignment}
              elevation={elevation}
              materialId={assignment?.materialId}
              openings={combinedOpenings}
              polygon={polygon}
              roomHeight={roomHeight}
              roofCeilingFaces={roofFacesByRoom.get(room.signature)!}
              shadowsEnabled={shadowsEnabled}
              wireframe={wireframe}
            />
          ) : null
        })}
    </group>
  )
}

function getPlanAabbFromBox(box: Box3): PlanAabb {
  return {
    maxX: box.max.x,
    maxY: box.max.z,
    minX: box.min.x,
    minY: box.min.z,
  }
}

function getPlanAabbFromPoints(points: Point[]): PlanAabb {
  return points.reduce<PlanAabb>(
    (bounds, point) => ({
      maxX: Math.max(bounds.maxX, point.x),
      maxY: Math.max(bounds.maxY, point.y),
      minX: Math.min(bounds.minX, point.x),
      minY: Math.min(bounds.minY, point.y),
    }),
    {
      maxX: -Infinity,
      maxY: -Infinity,
      minX: Infinity,
      minY: Infinity,
    },
  )
}

function getPlanAabbWidth(bounds: PlanAabb) {
  return bounds.maxX - bounds.minX
}

function getPlanAabbDepth(bounds: PlanAabb) {
  return bounds.maxY - bounds.minY
}

function getPlanAabbOverlapOnX(firstBounds: PlanAabb, secondBounds: PlanAabb) {
  return (
    Math.min(firstBounds.maxX, secondBounds.maxX) -
    Math.max(firstBounds.minX, secondBounds.minX)
  )
}

function getPlanAabbOverlapOnY(firstBounds: PlanAabb, secondBounds: PlanAabb) {
  return (
    Math.min(firstBounds.maxY, secondBounds.maxY) -
    Math.max(firstBounds.minY, secondBounds.minY)
  )
}

function getPlanAabbHorizontalSnapDelta(
  objectBounds: PlanAabb,
  targetBounds: PlanAabb,
) {
  const candidates: Array<{
    axis: 'x' | 'z'
    distance: number
    dx: number
    dz: number
  }> = []
  const addCandidate = (
    dx: number,
    dz: number,
    overlap: number,
    allowOverlap = true,
  ) => {
    const signedSeparation = dx !== 0 ? dx : dz
    const distance = Math.abs(signedSeparation)
    const snapDistance = allowOverlap
      ? Math.max(MODEL_EDGE_SNAP_DISTANCE_METERS, MODEL_EDGE_SNAP_OVERLAP_METERS)
      : MODEL_EDGE_SNAP_DISTANCE_METERS

    if (
      distance <= snapDistance &&
      overlap >= MODEL_EDGE_SNAP_MIN_OVERLAP_METERS
    ) {
      candidates.push({ axis: dx !== 0 ? 'x' : 'z', distance, dx, dz })
    }
  }
  const objectWidth = getPlanAabbWidth(objectBounds)
  const objectDepth = getPlanAabbDepth(objectBounds)
  const targetWidth = getPlanAabbWidth(targetBounds)
  const targetDepth = getPlanAabbDepth(targetBounds)
  const similarWidth = Math.abs(objectWidth - targetWidth) <= MODEL_EDGE_SNAP_DISTANCE_METERS
  const similarDepth = Math.abs(objectDepth - targetDepth) <= MODEL_EDGE_SNAP_DISTANCE_METERS
  const overlapX = getPlanAabbOverlapOnX(objectBounds, targetBounds)
  const overlapY = getPlanAabbOverlapOnY(objectBounds, targetBounds)

  addCandidate(targetBounds.minX - objectBounds.maxX, 0, overlapY)
  addCandidate(targetBounds.maxX - objectBounds.minX, 0, overlapY)
  addCandidate(0, targetBounds.minY - objectBounds.maxY, overlapX)
  addCandidate(0, targetBounds.maxY - objectBounds.minY, overlapX)

  if (similarDepth) {
    addCandidate(0, targetBounds.minY - objectBounds.minY, objectWidth, false)
    addCandidate(0, targetBounds.maxY - objectBounds.maxY, objectWidth, false)
  }

  if (similarWidth) {
    addCandidate(targetBounds.minX - objectBounds.minX, 0, objectDepth, false)
    addCandidate(targetBounds.maxX - objectBounds.maxX, 0, objectDepth, false)
  }

  const bestX = candidates
    .filter((candidate) => candidate.axis === 'x')
    .sort(
      (firstCandidate, secondCandidate) =>
        firstCandidate.distance - secondCandidate.distance,
    )[0]
  const bestZ = candidates
    .filter((candidate) => candidate.axis === 'z')
    .sort(
      (firstCandidate, secondCandidate) =>
        firstCandidate.distance - secondCandidate.distance,
    )[0]

  if (!bestX && !bestZ) {
    return null
  }

  return {
    distance: Math.max(bestX?.distance ?? 0, bestZ?.distance ?? 0),
    dx: bestX?.dx ?? 0,
    dz: bestZ?.dz ?? 0,
  }
}

function getOutwardProjection(
  rotationY: number,
  localPoint: Point,
  outwardDirection: Point,
) {
  const cos = Math.cos(rotationY)
  const sin = Math.sin(rotationY)
  const worldX = localPoint.x * cos + localPoint.y * sin
  const worldZ = -localPoint.x * sin + localPoint.y * cos

  return worldX * outwardDirection.x + worldZ * outwardDirection.y
}

function getWallInsetForLocalBounds(
  localBounds: ModelHorizontalBounds | null,
  rotationY: number,
  outwardDirection: Point,
) {
  if (!localBounds) {
    return 0
  }

  const localCorners = [
    { x: localBounds.minX, y: localBounds.minZ },
    { x: localBounds.minX, y: localBounds.maxZ },
    { x: localBounds.maxX, y: localBounds.minZ },
    { x: localBounds.maxX, y: localBounds.maxZ },
  ]
  const minOutwardProjection = Math.min(
    ...localCorners.map((corner) =>
      getOutwardProjection(rotationY, corner, outwardDirection),
    ),
  )

  return Math.max(0, -minOutwardProjection)
}

function getOutwardExtentForLocalBounds(
  localBounds: ModelHorizontalBounds | null,
  rotationY: number,
  outwardDirection: Point,
) {
  if (!localBounds) {
    return 0
  }

  const localCorners = [
    { x: localBounds.minX, y: localBounds.minZ },
    { x: localBounds.minX, y: localBounds.maxZ },
    { x: localBounds.maxX, y: localBounds.minZ },
    { x: localBounds.maxX, y: localBounds.maxZ },
  ]

  return Math.max(
    ...localCorners.map((corner) =>
      getOutwardProjection(rotationY, corner, outwardDirection),
    ),
  )
}

function getModelWallSnap(
  position: Point,
  localBounds: ModelHorizontalBounds | null,
  localForwardAngle: number | null,
  walls: Wall[],
) {

  return walls
    .map((wall) => {
      const dx = wall.end.x - wall.start.x
      const dy = wall.end.y - wall.start.y
      const lengthSquared = dx * dx + dy * dy

      if (lengthSquared === 0) {
        return null
      }

      const length = Math.sqrt(lengthSquared)
      const unit = { x: dx / length, y: dy / length }
      const normal = { x: -unit.y, y: unit.x }
      const t =
        ((position.x - wall.start.x) * dx + (position.y - wall.start.y) * dy) /
        lengthSquared

      if (t < 0 || t > 1) {
        return null
      }

      const projection = {
        x: wall.start.x + dx * t,
        y: wall.start.y + dy * t,
      }
      const signedDistance =
        (position.x - projection.x) * normal.x +
        (position.y - projection.y) * normal.y
      const side = signedDistance < 0 ? -1 : 1
      const outwardDirection = {
        x: normal.x * side,
        y: normal.y * side,
      }
      const outwardAngle = Math.atan2(outwardDirection.y, outwardDirection.x)
      const rotation =
        localForwardAngle === null
          ? Math.atan2(dy, dx) + (side < 0 ? Math.PI : 0)
          : outwardAngle - localForwardAngle
      const wallInset = getWallInsetForLocalBounds(
        localBounds,
        -rotation,
        outwardDirection,
      )
      const targetDistance = wall.thickness / 2 + wallInset
      const distanceToWallFace = Math.max(0, Math.abs(signedDistance) - wall.thickness / 2)
      const snapDistance = distanceToWallFace

      if (distanceToWallFace > MODEL_WALL_SNAP_DISTANCE_METERS) {
        return null
      }

      return {
        distance: snapDistance,
        position: {
          x: projection.x + normal.x * side * targetDistance,
          y: projection.y + normal.y * side * targetDistance,
        },
        rotation,
        wallId: wall.id,
      }
    })
    .filter(
      (
        snap,
      ): snap is { distance: number; position: Point; rotation: number; wallId: string } =>
        Boolean(snap),
    )
    .sort((firstSnap, secondSnap) => firstSnap.distance - secondSnap.distance)[0] ?? null
}

function getWallLength2d(wall: Wall) {
  return Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y)
}

function getWallModelOpeningMetrics(
  model: PlacedModel,
  wall: Wall,
): { centerOffset: number; width: number } | null {
  const definition = modelsById.get(model.modelId)

  if (!definition?.wallMount) {
    return null
  }

  const scale = model.scale ?? 1
  const widthScale = model.widthScale ?? 1
  const wallLength = getWallLength2d(wall)
  const fit = model.wallOpeningFit
  const width = Math.min(
    Math.max(
      (fit?.width ?? definition.openingWidth ?? definition.width) * scale * widthScale,
      0.3,
    ),
    Math.max(wallLength - (fit ? 0 : 0.2), 0.3),
  )

  return {
    centerOffset: (fit?.centerOffset ?? definition.openingCenterOffset ?? 0) * scale * widthScale,
    width,
  }
}

function getProjectedWallOffset(point: Point, wall: Wall) {
  const dx = wall.end.x - wall.start.x
  const dy = wall.end.y - wall.start.y
  const lengthSquared = dx * dx + dy * dy

  if (lengthSquared <= 0.000001) {
    return 0
  }

  return ((point.x - wall.start.x) * dx + (point.y - wall.start.y) * dy) /
    Math.sqrt(lengthSquared)
}

function getPointAtWallOffset(wall: Wall, offset: number) {
  const length = getWallLength2d(wall)

  if (length <= 0.000001) {
    return wall.start
  }

  const unit = {
    x: (wall.end.x - wall.start.x) / length,
    y: (wall.end.y - wall.start.y) / length,
  }

  return {
    x: wall.start.x + unit.x * offset,
    y: wall.start.y + unit.y * offset,
  }
}

function getWallOffsetPosition(
  wall: Wall,
  offset: number,
  side: -1 | 1,
  sideDistance: number,
) {
  const length = getWallLength2d(wall)

  if (length <= 0.000001) {
    return wall.start
  }

  const unit = {
    x: (wall.end.x - wall.start.x) / length,
    y: (wall.end.y - wall.start.y) / length,
  }
  const normal = {
    x: -unit.y,
    y: unit.x,
  }
  const centerlinePosition = getPointAtWallOffset(wall, offset)

  return {
    x: centerlinePosition.x + normal.x * side * sideDistance,
    y: centerlinePosition.y + normal.y * side * sideDistance,
  }
}

function getWallMountedModelFallbackLocalBounds(
  definition: ModelDefinition,
): ModelHorizontalBounds {
  return {
    maxX: definition.width / 2,
    maxZ: definition.depth,
    minX: -definition.width / 2,
    minZ: 0,
  }
}

function getWallMountedModelLocalBounds(
  definition: ModelDefinition,
  importedLocalBounds: ModelHorizontalBounds | null,
) {
  return definition.sourceUrl
    ? importedLocalBounds ??
        definition.localBounds ??
        getWallMountedModelFallbackLocalBounds(definition)
    : getWallMountedModelFallbackLocalBounds(definition)
}

function getWallMountedModelDisplayPosition({
  definition,
  importedLocalBounds,
  model,
  offset,
  rotation,
  side,
  wall,
}: {
  definition: ModelDefinition
  importedLocalBounds: ModelHorizontalBounds | null
  model: PlacedModel
  offset: number
  rotation: number
  side: -1 | 1
  wall: Wall
}) {
  const length = getWallLength2d(wall)

  if (length <= 0.000001) {
    return wall.start
  }

  if (definition.wallMount === 'interior-door') {
    // Internal door assets are anchored at the centre of the fixed frame.
    // The open leaf changes the bounds, but must not shift the frame in depth.
    return getPointAtWallOffset(wall, offset)
  }

  if (definition.wallMount === 'patio-door' && definition.doorDesign) {
    const depthScale = Math.max(.001, (model.scale ?? 1) * (model.depthScale ?? 1))
    const frameDepth = getFittedPatioDoorFrameDepth(definition.doorDesign, wall.thickness, depthScale)
    const clearance = (wall.thickness - frameDepth) / 2
    return getWallOffsetPosition(wall, offset, side, Math.max(0, clearance - WINDOW_WALL_FACE_INSET_METERS))
  }

  const unit = {
    x: (wall.end.x - wall.start.x) / length,
    y: (wall.end.y - wall.start.y) / length,
  }
  const normal = {
    x: -unit.y,
    y: unit.x,
  }
  const outwardDirection = {
    x: normal.x * side,
    y: normal.y * side,
  }
  const localBounds = getWallMountedModelLocalBounds(
    definition,
    importedLocalBounds,
  )
  const scale = model.scale ?? 1
  const widthScale = scale * (model.widthScale ?? 1)
  const depthScale = scale * (model.depthScale ?? 1)
  const scaledLocalBounds = {
    maxX: localBounds.maxX * widthScale,
    maxZ: localBounds.maxZ * depthScale,
    minX: localBounds.minX * widthScale,
    minZ: localBounds.minZ * depthScale,
  }
  const boundsOutwardExtent = getOutwardExtentForLocalBounds(
    scaledLocalBounds,
    -rotation,
    outwardDirection,
  )
  const frameAnchorDepth = definition.sourceUrl || definition.windowDesign
    ? getWallMountedRevealDepth(definition, depthScale)
    : Number.POSITIVE_INFINITY
  const outwardExtent = Math.min(boundsOutwardExtent, frameAnchorDepth)
  const targetDistance =
    wall.thickness / 2 - WINDOW_WALL_FACE_INSET_METERS - outwardExtent

  return getWallOffsetPosition(
    wall,
    offset,
    side,
    targetDistance,
  )
}

function getWallMountedModelRotation(wall: Wall, side: -1 | 1) {
  return Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x) +
    (side < 0 ? Math.PI : 0)
}

function getExteriorWallSide(wall: Wall, rooms: DetectedRoom[], fallback: -1 | 1 = 1): -1 | 1 {
  if (wall.kind !== 'external') {
    return 1
  }

  const length = getWallLength2d(wall)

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

  return fallback
}

function getExteriorWallSidesByWallId(walls: Wall[], rooms: DetectedRoom[]) {
  return new Map(
    walls
      .filter((wall) => wall.kind === 'external')
      .map((wall) => [wall.id, getExteriorWallSide(wall, rooms)] as const),
  )
}

function getWallOpeningDepthsByModelId(walls: Wall[]) {
  const modelIds = new Set(
    walls.flatMap((wall) => (wall.openings ?? []).map((opening) => opening.modelId)),
  )

  return new Map(
    Array.from(modelIds).flatMap((modelId) => {
      const definition = modelsById.get(modelId)

      return definition
        ? [[modelId, getWallMountedRevealDepth(definition)] as const]
        : []
    }),
  )
}

function snapWindowWallOffset({
  model,
  models,
  offset,
  wall,
}: {
  model: PlacedModel
  models: PlacedModel[]
  offset: number
  wall: Wall
}) {
  const metrics = getWallModelOpeningMetrics(model, wall)

  if (!metrics) {
    return offset
  }

  const currentLeft = offset + metrics.centerOffset - metrics.width / 2
  const currentRight = offset + metrics.centerOffset + metrics.width / 2
  let bestSnapDistance = Number.POSITIVE_INFINITY
  let bestSnapOffset: number | null = null

  const addCandidate = (candidateOffset: number) => {
    const distance = Math.abs(candidateOffset - offset)

    if (
      distance <= WINDOW_WALL_OFFSET_SNAP_DISTANCE_METERS &&
      distance < bestSnapDistance
    ) {
      bestSnapDistance = distance
      bestSnapOffset = candidateOffset
    }
  }

  for (const otherModel of models) {
    if (
      otherModel.id === model.id ||
      otherModel.wallAttachment?.wallId !== wall.id
    ) {
      continue
    }

    const otherOpenings = wall.openings ?? []

    for (const opening of otherOpenings) {
      const [ownerId] = opening.id.split(':')

      if (ownerId !== otherModel.id) {
        continue
      }

      addCandidate(opening.center - opening.width / 2 - metrics.centerOffset - metrics.width / 2)
      addCandidate(opening.center + opening.width / 2 - metrics.centerOffset + metrics.width / 2)

      if (Math.abs(currentLeft - (opening.center + opening.width / 2)) <= WINDOW_WALL_OFFSET_SNAP_DISTANCE_METERS) {
        addCandidate(opening.center + opening.width / 2 - metrics.centerOffset + metrics.width / 2)
      }

      if (Math.abs(currentRight - (opening.center - opening.width / 2)) <= WINDOW_WALL_OFFSET_SNAP_DISTANCE_METERS) {
        addCandidate(opening.center - opening.width / 2 - metrics.centerOffset - metrics.width / 2)
      }
    }
  }

  return bestSnapOffset ?? offset
}

const ModelTransformPreviewContext = createContext<ModelTransformPreviewRef | undefined>(undefined)
const LiveGeometryFloorsContext = createContext<{ current: FloorLevel[] } | undefined>(undefined)
const liveModelIndexes = new WeakMap<FloorLevel[], Map<string, { model: PlacedModel; elevation: number }>>()
function liveModelIndex(floors: FloorLevel[]) {
  let index = liveModelIndexes.get(floors)
  if (!index) { index = new Map(floors.flatMap(floor => floor.models.map(model => [model.id, { model, elevation: floor.elevation }] as const))); liveModelIndexes.set(floors, index) }
  return index
}

function LiveModelTransform({ object, model, position, rotation, scale, floorElevation, height, wallPlacement }: {
  object: MutableRefObject<Object3D>; model: PlacedModel
  position: [number, number, number]; rotation: number; scale: [number, number, number]
  floorElevation: number; height?: { key: 'height' | 'wallOpeningBottom'; fallback: number }
  wallPlacement?: { walls: Wall[]; back: number }
}) {
  const previewRef = useContext(ModelTransformPreviewContext)
  const liveFloors = useContext(LiveGeometryFloorsContext)
  const livePreview = useRef<{ source: PlacedModel; elevation: number; value: ModelTransformPreview } | null>(null)
  const existence = useRef<{ seen: boolean; hidden: boolean; visible: boolean }>({ seen: false, hidden: false, visible: true })
  const lastPreviewRef = useRef<ModelTransformPreview | null>(null)
  useFrame(() => {
    const group = object.current
    if (!group) return
    const live = liveFloors && liveModelIndex(liveFloors.current).get(model.id)
    if (live) existence.current.seen = true
    if (liveFloors && existence.current.seen && !live) {
      if (!existence.current.hidden) { existence.current.visible = group.visible; existence.current.hidden = true }
      group.visible = false; return
    }
    if (existence.current.hidden) { group.visible = existence.current.visible; existence.current.hidden = false }
    if (live && (live.model !== model || live.elevation !== floorElevation) &&
      (livePreview.current?.source !== live.model || livePreview.current.elevation !== live.elevation)) {
      livePreview.current = { source: live.model, elevation: live.elevation, value: { modelId: model.id, updates: live.model, committed: true } }
    } else if (!live || (live.model === model && live.elevation === floorElevation)) livePreview.current = null
    const direct = previewRef?.current
    const preview = direct && (direct.modelId === model.id || (direct.bayId && direct.bayId === model.bayWindow?.id))
      ? direct : livePreview.current?.value
    if (preview) {
      if (lastPreviewRef.current === preview) return
      const updates = preview.updates
      const attachment = updates.wallAttachment ?? model.wallAttachment
      const wall = attachment && wallPlacement?.walls.find(item => item.id === attachment.wallId)
      const mountedPosition = wallPlacement && attachment && wall
        ? getWallMountedObjectDisplayPoint(wall, attachment, wallPlacement.back) : null
      const y = height && updates[height.key] !== undefined
        ? position[1] + updates[height.key]! - (wallPlacement ? height.fallback : model[height.key] ?? height.fallback)
        : position[1]
      group.position.set(mountedPosition?.x ?? (position[0] + (updates.position ? updates.position.x - model.position.x : 0)),
        y + (live ? live.elevation - floorElevation : 0),
        mountedPosition?.y ?? (position[2] + (updates.position ? updates.position.y - model.position.y : 0)))
      group.rotation.y = updates.rotation === undefined ? rotation : -updates.rotation
      const uniformScale = updates.scale ?? model.scale ?? 1
      group.scale.set(uniformScale * (updates.widthScale ?? model.widthScale ?? 1), uniformScale,
        uniformScale * (updates.depthScale ?? model.depthScale ?? 1))
      lastPreviewRef.current = preview
    } else if (lastPreviewRef.current) {
      // On commit leave the final preview in place until deferred project props
      // arrive. A cancelled preview restores the persisted transform instead.
      if (!lastPreviewRef.current.committed) {
        group.position.set(...position)
        group.rotation.y = rotation
        group.scale.set(...scale)
      }
      lastPreviewRef.current = null
    } else return
    group.updateWorldMatrix(true, true)
  }, -1)
  return null
}

function ModelMesh(props: Omit<Parameters<typeof ResolvedModelMesh>[0], 'modelDefinition'>) {
  const modelDefinition = modelsById.get(props.model.modelId)
  // Undo can unregister a definition before the viewport receives its updated floor.
  return modelDefinition ? <ResolvedModelMesh {...props} modelDefinition={modelDefinition} /> : null
}

function ResolvedModelMesh({
  daylightEnabled,
  elevation,
  floorId,
  frustumCullingEnabled,
  isActive,
  isSelected,
  lightMarkersVisible,
  model,
  modelDefinition,
  models,
  modelAssetVersion,
  pickTargetsRef,
  onRegisterPickTarget,
  onTransformActiveChange,
  onUpdateModel,
  roomHeight,
  rooms,
  roofs,
  shadowsEnabled,
  surfaceAssignments,
  stairSnapWalls,
  stairUpperFloorElevation,
  transformEnabled,
  transformMode,
  walls,
  wireframe,
}: {
  daylightEnabled: boolean
  elevation: number
  floorId: string
  frustumCullingEnabled: boolean
  isActive: boolean
  isSelected: boolean
  lightMarkersVisible: boolean
  model: PlacedModel
  modelDefinition: ModelDefinition
  models: PlacedModel[]
  modelAssetVersion: number
  pickTargetsRef: MutableRefObject<PickTarget[]>
  onRegisterPickTarget: (target: PickTarget) => () => void
  onTransformActiveChange: (isActive: boolean) => void
  onUpdateModel: (modelId: string, updates: Partial<PlacedModel>) => void
  roomHeight: number
  rooms: DetectedRoom[]
  roofs: RoofStructure[]
  shadowsEnabled: boolean
  surfaceAssignments: SurfaceMaterialAssignment[]
  stairSnapWalls: Wall[]
  stairUpperFloorElevation?: number
  transformEnabled: boolean
  transformMode: TransformMode
  walls: Wall[]
  wireframe: boolean
}) {
  const dormerRoomClipPlanes = useContext(DormerRoomClipContext)
  const dormerWallJunctionSolids = useContext(DormerWallJunctionContext)
  const dormerWallContacts = useContext(DormerWallContactsContext)
  const dormerBaseElevations = useContext(DormerBaseElevationsContext)
  const mountedModelBatching = useContext(ImportedModelBatchingContext)
  const mountedPreviewRef = useContext(ModelTransformPreviewContext)
  const ceilingMountArea = useContext(CeilingMountContext).get(floorId)
  const groupRef = useRef<Object3D>(null!)
  const transformModifierRef = useRef({ ctrlKey: false, shiftKey: false })
  const transformStartRef = useRef<ObjectTransformSnapshot | null>(null)
  const lastValidTransformRef = useRef<ObjectTransformSnapshot | null>(null)
  const wallObjectDragRef = useRef<ReturnType<typeof getWallMountedObjectPlacement>>(null)
  const [importedLocalBounds, setImportedLocalBounds] =
    useState<ModelHorizontalBounds | null>(null)
  const attachedRoof = model.roofAttachment
    ? roofs.map(roof => getRoofWithExternalWallSupportExtents(roof, walls)).find((roof) => roof.id === model.roofAttachment?.roofId)
    : undefined
  const dormerPlacement = attachedRoof && model.roofAttachment
    ? getAttachedDormerPlacement(attachedRoof, model.roofAttachment)
    : null
  const dormerWindowDefinition = modelDefinition.roofMount === 'dormer'
    ? modelsById.get(model.dormerWindowModelId ?? '') ??
      Array.from(modelsById.values()).find(
        (definition) => definition.wallMount === 'window',
      )
    : undefined
  const dormerWindowHost = model.dormerAttachment
    ? getDormerWindowHost({ models, roofs, walls, roomHeight }, model.dormerAttachment.dormerId, modelsById) : null
  const attachedRoofAssignment = attachedRoof
    ? surfaceAssignments.findLast(
        (assignment) =>
          assignment.target.type === 'roof' &&
          assignment.target.floorId === floorId &&
          assignment.target.roofId === attachedRoof.id &&
          !assignment.target.part,
      )
    : undefined
  const attachedRoofMaterial = attachedRoofAssignment
    ? surfaceMaterialsById.get(attachedRoofAssignment.materialId)
    : undefined
  const dormerCeilingAssignment = attachedRoof
    ? getDormerCeilingAssignment(surfaceAssignments, floorId, attachedRoof.id) : undefined
  const dormerWallAssignment = modelDefinition.roofMount === 'dormer'
    ? getDormerWallAssignment(surfaceAssignments, model, dormerWallContacts.get(model.id)) : undefined
  const wallMountWall = model.wallAttachment?.wallId
    ? dormerWindowHost?.wall ?? walls.find((wall) => wall.id === model.wallAttachment?.wallId)
    : null
  const isWallMountedObject = isWallMountedDecoration(modelDefinition, model)
  const supportsWallMount = canMountObjectOnWall(modelDefinition)
  const isCeilingMountedObject = modelDefinition.placement === 'ceiling-mounted'
  const isSurfacePlaced = modelDefinition.placement === 'any-surface'
  const objectMount = isWallMountedObject && wallMountWall && model.wallAttachment
    ? fitWallMountedObject(modelDefinition, wallMountWall, model.wallAttachment, model, walls) : null
  const wallObjectBounds = importedLocalBounds ?? (modelDefinition.normalizeToDimensions ? undefined : modelDefinition.localBounds)
  const wallObjectBack = (wallObjectBounds ? model.flipped ? -wallObjectBounds.maxZ : wallObjectBounds.minZ : -modelDefinition.depth / 2) *
    (model.scale ?? 1) * (model.depthScale ?? 1)
  const verticalOffset =
    isCeilingMountedObject ? roomHeight - CEILING_VERTICAL_OVERLAP_METERS
    : modelDefinition.isLight
      ? model.height ?? modelDefinition.height
      : objectMount ? objectMount.height
      : modelDefinition.wallMount === 'window'
        ? model.wallOpeningBottom ?? WINDOW_SILL_HEIGHT_METERS
        : isSurfacePlaced ? model.height ?? 0 : 0
  const castsShadow =
    shadowsEnabled &&
    isActive &&
    !modelDefinition.isLight &&
    modelDefinition.wallMount !== 'window' &&
    modelDefinition.wallMount !== 'patio-door'
  const floorSnapY = dormerPlacement
    ? elevation + roomHeight + (attachedRoof?.heightOffset ?? 0) + dormerPlacement.surfaceHeight
    : elevation + verticalOffset
  const dormerWallBaseY = dormerPlacement
    ? ((dormerBaseElevations.get(model.id) ?? elevation) - floorSnapY) / Math.max(Math.abs(model.scale ?? 1), 0.001)
    : undefined
  const scaledModelHeight = modelDefinition.height * (model.scale ?? 1)
  const maxWindowBottom = wallMountWall
    ? Math.max(wallMountWall.height - Math.min(Math.max(scaledModelHeight, 0.3), wallMountWall.height), 0)
    : Number.POSITIVE_INFINITY
  const isEditableWallMountedOpening =
    Boolean(modelDefinition.wallMount && model.wallAttachment && wallMountWall)
  const isVerticallyEditableWindow =
    modelDefinition.wallMount === 'window' && Boolean(model.wallAttachment)
  const bayHeightRange = model.bayWindow && transformEnabled
    ? getBaySillRange(model.bayWindow.id, models, walls, modelsById) : null
  const wallMountedDisplaySide =
    dormerWindowHost ? 1 : wallMountWall &&
    (modelDefinition.wallMount === 'window' ||
      modelDefinition.wallMount === 'exterior-door' ||
      modelDefinition.wallMount === 'patio-door')
      ? getExteriorWallSide(wallMountWall, rooms, modelDefinition.windowDesign?.rebatedSashes ? model.wallAttachment?.side : undefined)
      : model.wallAttachment?.side ?? 1
  const wallMountedDisplayRotation =
    objectMount ? objectMount.rotation : isEditableWallMountedOpening && wallMountWall
      ? getWallMountedModelRotation(wallMountWall, wallMountedDisplaySide)
      : model.rotation
  const displayPosition = dormerPlacement?.position ??
    (objectMount && wallMountWall ? getWallMountedObjectDisplayPoint(wallMountWall, objectMount.wallAttachment, wallObjectBack)
      : isEditableWallMountedOpening && wallMountWall && model.wallAttachment
      ? getWallMountedModelDisplayPosition({
          definition: modelDefinition,
          importedLocalBounds,
          model,
          offset: model.wallAttachment.offset,
          rotation: wallMountedDisplayRotation,
          side: wallMountedDisplaySide,
          wall: wallMountWall,
        })
      : model.position)
  const displayRotation = dormerPlacement?.rotation ?? wallMountedDisplayRotation
  const contactReceivers=requestedIndirectContacts()&&!modelDefinition.wallMount&&!modelDefinition.isLight&&
    !['stairs','structural','window','dormer-window','patio-door','interior-door','exterior-door'].includes(modelDefinition.objectType??'')
  const mountedLightingKey = JSON.stringify([displayPosition, floorSnapY, displayRotation,
    model.scale, model.widthScale, model.depthScale, model.flipped, model.mirrored, modelAssetVersion,
    wallMountWall && [wallMountWall.start, wallMountWall.end, wallMountWall.thickness, wallMountWall.kind]])
  const registerMountedPickTarget = useCallback((target: PickTarget) => {
    const releaseReceiver=contactReceivers?attachIndirectReceiverSafety(target.object):undefined
    const restore = wallMountWall && modelDefinition.wallMount && !model.dormerAttachment
      ? attachWallMountedLighting(target.object, wallMountWall,
          wallMountWall.kind === 'external' ? wallMountedDisplaySide : undefined)
      : undefined
    mountedModelBatching?.invalidate()
    const unregister = onRegisterPickTarget(target)
    return () => { unregister(); restore?.(); releaseReceiver?.(); mountedModelBatching?.invalidate() }
    // Placement changes require rebuilding local planes even when the source
    // geometry, asset and wall remain the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mountedLightingKey, wallMountedDisplaySide, modelDefinition.wallMount,contactReceivers,
    model.dormerAttachment, mountedModelBatching, onRegisterPickTarget])
  const registerMountedWindow = useCallback((object: Object3D) => registerMountedPickTarget({
    blocksCollision: false, floorId, kind: 'model', modelId: model.id, object,
  }), [floorId, model.id, registerMountedPickTarget])
  const registerParametricStair = useCallback((object: Object3D) => onRegisterPickTarget({
    blocksCollision: true, floorId, kind: 'model', modelId: model.id, object,
  }), [floorId, model.id, onRegisterPickTarget])
  const registerPictureFrame = useCallback((object: Object3D) => registerMountedPickTarget({
    blocksCollision: false, floorId, kind: 'model', modelId: model.id, object,
  }), [floorId, model.id, registerMountedPickTarget])
  const registerKitchenUnit = useCallback((object: Object3D) => registerMountedPickTarget({
    blocksCollision: true, floorId, kind: 'model', modelId: model.id, object,
  }), [floorId, model.id, registerMountedPickTarget])
  const snapObjectToFloor = () => {
    const object = groupRef.current

    if (object && !modelDefinition.isLight && !isVerticallyEditableWindow && !isSurfacePlaced) {
      object.position.y = floorSnapY
    }
  }
  const getObjectUniformScale = (object: Object3D) =>
    Math.max(
      0.2,
      Math.abs(object.scale.y),
    )
  const getObjectWidthScale = (object: Object3D, uniformScale: number) =>
    Math.max(0.2, Math.abs(object.scale.x) / Math.max(uniformScale, 0.0001))
  const getObjectDepthScale = (object: Object3D, uniformScale: number) =>
    Math.max(0.2, Math.abs(object.scale.z) / Math.max(uniformScale, 0.0001))
  const importedForwardAngle = modelDefinition.sourceUrl || (modelDefinition.kitchenUnitDesign && model.flipped) ? -Math.PI / 2 : null
  const getObjectTransformSnapshot = (object: Object3D): ObjectTransformSnapshot => ({
    position: object.position.clone(),
    rotationY: object.rotation.y,
    scale: object.scale.clone(),
  })
  const restoreObjectTransform = (
    object: Object3D,
    snapshot: ObjectTransformSnapshot,
  ) => {
    object.position.copy(snapshot.position)
    object.rotation.y = snapshot.rotationY
    object.scale.copy(snapshot.scale)
    object.updateWorldMatrix(true, true)
  }
  const updateLastValidTransform = () => {
    const object = groupRef.current

    if (!object) {
      return
    }

    lastValidTransformRef.current = getObjectTransformSnapshot(object)
  }
  useEffect(() => {
    if (!isSelected || !isActive) {
      transformModifierRef.current.ctrlKey = false
      transformModifierRef.current.shiftKey = false
      return undefined
    }

    const isControlKey = (event: KeyboardEvent) =>
      event.key === 'Control' ||
      event.code === 'ControlLeft' ||
      event.code === 'ControlRight'
    const isShiftKey = (event: KeyboardEvent) =>
      event.key === 'Shift' ||
      event.code === 'ShiftLeft' ||
      event.code === 'ShiftRight'
    const updateModifierKeys = (event: KeyboardEvent) => {
      transformModifierRef.current.ctrlKey = event.ctrlKey || isControlKey(event)
      transformModifierRef.current.shiftKey = event.shiftKey || isShiftKey(event)
    }
    const releaseModifierKeys = (event: KeyboardEvent) => {
      transformModifierRef.current.ctrlKey = isControlKey(event)
        ? false
        : event.ctrlKey
      transformModifierRef.current.shiftKey = isShiftKey(event)
        ? false
        : event.shiftKey
    }
    const clearModifierKeys = () => {
      transformModifierRef.current.ctrlKey = false
      transformModifierRef.current.shiftKey = false
    }
    const updatePointerModifiers = (event: PointerEvent) => {
      transformModifierRef.current.ctrlKey = event.ctrlKey
      transformModifierRef.current.shiftKey = event.shiftKey
    }

    window.addEventListener('keydown', updateModifierKeys, true)
    window.addEventListener('keyup', releaseModifierKeys, true)
    window.addEventListener('blur', clearModifierKeys)
    window.addEventListener('pointerdown', updatePointerModifiers, true)
    window.addEventListener('pointermove', updatePointerModifiers, true)

    return () => {
      window.removeEventListener('keydown', updateModifierKeys, true)
      window.removeEventListener('keyup', releaseModifierKeys, true)
      window.removeEventListener('blur', clearModifierKeys)
      window.removeEventListener('pointerdown', updatePointerModifiers, true)
      window.removeEventListener('pointermove', updatePointerModifiers, true)
      clearModifierKeys()
    }
  }, [isActive, isSelected])
  const resolveFloorObjectTransform = (object: Object3D, ignoredWallId: string | undefined, isStairs: boolean) => {
    const collisionTarget =
      pickTargetsRef.current.find(
        (target) => target.kind === 'model' && target.modelId === model.id,
      )
        ?.object ?? object
    object.updateWorldMatrix(true, true)
    const objectBox = new Box3().setFromObject(collisionTarget)
    let objectBounds = getPlanAabbFromBox(objectBox)
    const modelBounds: PlanAabb[] = []
    for (const target of pickTargetsRef.current) {
      if (!target.blocksCollision || target.kind !== 'model' || target.modelId === model.id || target.floorId !== floorId) continue
      const box = new Box3().setFromObject(target.object)
      if (box.min.y < objectBox.max.y - MODEL_CONTACT_EPSILON && box.max.y > objectBox.min.y + MODEL_CONTACT_EPSILON) {
        modelBounds.push(getPlanAabbFromBox(box))
      }
    }
    const wallBounds = isStairs ? [] : walls.filter(wall => wall.id !== ignoredWallId)
      .map(wall => getPlanAabbFromPoints(getWallPolygon({ wall, startExtension: 0, endExtension: 0 })))
    const collides = (bounds: PlanAabb) => modelBounds.some(other => planAabbsOverlap(bounds, other)) ||
      wallBounds.some(other => planAabbsOverlap(bounds, other))

    const previous = lastValidTransformRef.current
    if (transformMode === 'translate' && previous) {
      const delta = { x: object.position.x - previous.position.x, y: object.position.z - previous.position.z }
      const startBounds = translatePlanBounds(objectBounds, { x: -delta.x, y: -delta.y })
      const move = constrainModelDrag(startBounds, delta, modelBounds, !transformModifierRef.current.shiftKey)
      object.position.x = previous.position.x + move.x
      object.position.z = previous.position.z + move.y
      objectBounds = translatePlanBounds(startBounds, move)
    }

    if (transformMode === 'translate' && !transformModifierRef.current.shiftKey && !isStairs && !modelDefinition.wallMount) {
      let bestSnap: ReturnType<typeof getPlanAabbHorizontalSnapDelta> = null
      for (const target of modelBounds) {
        const snap = getPlanAabbHorizontalSnapDelta(objectBounds, target)
        if (!snap || (bestSnap && snap.distance >= bestSnap.distance)) continue
        if (!collides(translatePlanBounds(objectBounds, { x: snap.dx, y: snap.dz }))) bestSnap = snap
      }
      if (bestSnap) {
        object.position.x += bestSnap.dx
        object.position.z += bestSnap.dz
        object.updateWorldMatrix(true, true)
        return true
      }
    }

    if (collides(objectBounds)) {
      if (previous) restoreObjectTransform(object, previous)
      return false
    }
    object.updateWorldMatrix(true, true)
    return true
  }
  const applyObjectSnaps = (committing = false): Partial<PlacedModel> | null => {
    const object = groupRef.current

    if (!object) {
      return null
    }

    if (transformMode === 'translate' && transformStartRef.current) {
      const start = transformStartRef.current.position
      const delta = getSpatialDragDelta({ x: object.position.x - start.x,
        y: modelDefinition.isLight || isVerticallyEditableWindow || isWallMountedObject || isSurfacePlaced ? object.position.y - start.y : 0,
        z: object.position.z - start.z }, transformModifierRef.current)
      object.position.set(start.x + delta.x, start.y + delta.y, start.z + delta.z)
    }

    if (model.bayWindow) {
      if (!bayHeightRange) return null
      const bottom = Math.max(bayHeightRange.min, Math.min(bayHeightRange.max, object.position.y - elevation))
      object.position.set(displayPosition.x, elevation + bottom, displayPosition.y)
      object.updateWorldMatrix(true, true)
      return { wallOpeningBottom: bottom }
    }

    if (isWallMountedObject) {
      if (!committing) {
        const candidate = getWallMountedObjectPlacement(modelDefinition, walls, { x: object.position.x, y: object.position.z },
          { ...model, height: object.position.y - elevation })
        const { ctrlKey, shiftKey } = transformModifierRef.current
        const placement = ctrlKey ? candidate : resolveWallCabinetPlacement(modelDefinition, { walls, models }, modelsById, candidate,
          model, { from: wallObjectDragRef.current ?? objectMount, snap: shiftKey ? undefined : 'both', slide: !shiftKey })
        if (placement) wallObjectDragRef.current = placement
      }
      const placement = wallObjectDragRef.current
      const wall = placement && walls.find(wall => wall.id === placement.wallAttachment.wallId)
      if (!placement || !wall) {
        if (lastValidTransformRef.current) restoreObjectTransform(object, lastValidTransformRef.current)
        return null
      }
      const display = getWallMountedObjectDisplayPoint(wall, placement.wallAttachment, wallObjectBack)
      object.position.set(display.x, elevation + placement.height, display.y)
      object.rotation.y = -placement.rotation
      object.updateWorldMatrix(true, true)
      return { ...placement, scale: model.scale, widthScale: model.widthScale, depthScale: model.depthScale }
    }

    if (isCeilingMountedObject) {
      const position = { x: object.position.x, y: object.position.z }
      if (!ceilingMountFits(position, ceilingMountArea)) {
        if (lastValidTransformRef.current) restoreObjectTransform(object, lastValidTransformRef.current)
        return null
      }
      object.position.y = floorSnapY
      object.updateWorldMatrix(true, true)
      updateLastValidTransform()
      return { position, rotation: -object.rotation.y, scale: model.scale, widthScale: model.widthScale, depthScale: model.depthScale }
    }

    if (model.dormerAttachment) {
      const scale = Math.max(0.02, Math.abs(object.scale.y))
      const next = updateDormerWindow({ id: floorId, name: '', elevation, roomHeight, slabThickness: 0,
        models, roofs, walls, rooms: [] }, model, {
        position: { x: object.position.x, y: object.position.z }, wallOpeningBottom: object.position.y - elevation,
        scale, widthScale: Math.abs(object.scale.x) / scale, depthScale: Math.abs(object.scale.z) / scale,
      }, modelsById)
      const position = dormerWindowHost && next.wallAttachment ? getWallMountedModelDisplayPosition({
        definition: modelDefinition, importedLocalBounds, model: next, offset: next.wallAttachment.offset,
        rotation: next.rotation, side: 1, wall: dormerWindowHost.wall,
      }) : next.position
      object.position.x = position.x
      object.position.z = position.y
      object.position.y = elevation + (next.wallOpeningBottom ?? 0)
      object.rotation.y = -next.rotation
      object.scale.set(next.scale * (next.widthScale ?? 1), next.scale, next.scale * (next.depthScale ?? 1))
      updateLastValidTransform()
      return next
    }

    if (modelDefinition.roofMount === 'dormer' && attachedRoof) {
      const placement = getMovedDormerPlacement(attachedRoof, model, modelDefinition,
        { x: object.position.x, y: object.position.z }, dormerWindowDefinition)
      if (!placement) {
        if (lastValidTransformRef.current) restoreObjectTransform(object, lastValidTransformRef.current)
        return null
      }
      object.position.set(placement.position.x,
        elevation + roomHeight + (attachedRoof.heightOffset ?? 0) + placement.surfaceHeight,
        placement.position.y)
      object.rotation.y = -placement.rotation
      object.updateWorldMatrix(true, true)
      updateLastValidTransform()
      return { position: placement.position, rotation: placement.rotation, roofAttachment: placement.roofAttachment,
        scale: model.scale, widthScale: model.widthScale, depthScale: model.depthScale }
    }

    if (isEditableWallMountedOpening) {
      const wall = wallMountWall
      const metrics = wall ? getWallModelOpeningMetrics(model, wall) : null
      const rawOffset =
        wall && metrics
          ? getProjectedWallOffset(
              { x: object.position.x, y: object.position.z },
              wall,
            )
          : model.wallAttachment?.offset ?? 0
      const wallLength = wall ? getWallLength2d(wall) : 0
      const minOffset = metrics ? metrics.width / 2 - metrics.centerOffset : 0
      const maxOffset =
        metrics && wall
          ? wallLength - metrics.width / 2 - metrics.centerOffset
          : wallLength
      const side = model.wallAttachment?.side ?? 1
      const steppedOffset = transformModifierRef.current.ctrlKey
        ? rawOffset
        : Math.round(rawOffset / WINDOW_WALL_OFFSET_STEP_METERS) *
          WINDOW_WALL_OFFSET_STEP_METERS
      const snappedOffset =
        wall && !transformModifierRef.current.ctrlKey
          ? snapWindowWallOffset({
              model,
              models,
              offset: steppedOffset,
              wall,
            })
          : steppedOffset
      // The preview can sit exactly against a junction between two grid steps.
      const nextOffset = wall && isPlanDoor(modelDefinition)
        ? getDoorWallOffset(wall, walls, modelDefinition, committing ? rawOffset : snappedOffset,
          { model, fromOffset: model.wallAttachment?.offset })
        : Math.max(minOffset, Math.min(maxOffset, snappedOffset))
      if (nextOffset === null) {
        if (lastValidTransformRef.current) restoreObjectTransform(object, lastValidTransformRef.current)
        return null
      }
      const displayPosition = wall
        ? getWallMountedModelDisplayPosition({
            definition: modelDefinition,
          importedLocalBounds,
          model,
          offset: nextOffset,
          rotation: wallMountedDisplayRotation,
          side: wall.kind === 'external' ? wallMountedDisplaySide : side,
          wall,
        })
        : model.position
      const savedPosition = wall
        ? getPointAtWallOffset(wall, nextOffset)
        : model.position

      object.position.x = displayPosition.x
      object.position.z = displayPosition.y
      object.rotation.y = -wallMountedDisplayRotation
      object.position.y = isVerticallyEditableWindow
        ? elevation + Math.max(0, Math.min(maxWindowBottom, object.position.y - elevation))
        : floorSnapY
      object.updateWorldMatrix(true, true)
      updateLastValidTransform()

      return {
        height: undefined,
        position: savedPosition,
        rotation: wallMountedDisplayRotation,
        scale: model.scale ?? 1,
        wallAttachment: model.wallAttachment
          ? {
              ...model.wallAttachment,
              offset: nextOffset,
            }
          : undefined,
        wallOpeningBottom: isVerticallyEditableWindow
          ? object.position.y - elevation
          : undefined,
        widthScale: model.widthScale ?? 1,
        depthScale: model.depthScale ?? 1,
      }
    }

    snapObjectToFloor()
    if (isSurfacePlaced) object.position.y = Math.max(elevation, object.position.y)

    // Translation preview has already found a valid position. Commit that same pose.
    const snappingDisabled = transformModifierRef.current.ctrlKey || (committing && transformMode === 'translate')
    const automaticSnappingDisabled = snappingDisabled || transformModifierRef.current.shiftKey
    const uniformScale = getObjectUniformScale(object)
    const widthScale = getObjectWidthScale(object, uniformScale)
    const depthScale = getObjectDepthScale(object, uniformScale)
    const transformedPosition = {
      x: object.position.x,
      y: object.position.z,
    }
    const isStairs = modelDefinition.objectType === 'stairs'
    const stairSnap = automaticSnappingDisabled || !isStairs
      ? null
      : snapStairApertureToWalls({
          depth: modelDefinition.depth,
          localBounds: importedLocalBounds,
          position: transformedPosition,
          rotation: -object.rotation.y,
          scale: uniformScale,
          widthScale,
          depthScale,
          mirrored: model.mirrored === true,
          walls: stairSnapWalls,
          width: modelDefinition.width,
        })
    const wallSnap = automaticSnappingDisabled || isStairs || modelDefinition.wallMount || modelDefinition.isLight || isSurfacePlaced
      ? null
      : getModelWallSnap(
          transformedPosition,
          modelDefinition.sourceUrl ? importedLocalBounds : null,
          importedForwardAngle,
          walls,
        )

    if (stairSnap) {
      object.position.x = stairSnap.position.x
      object.position.z = stairSnap.position.y
    } else if (wallSnap) {
      object.position.x = wallSnap.position.x
      object.position.z = wallSnap.position.y
      object.rotation.y = -wallSnap.rotation
    }

    if (!snappingDisabled && !modelDefinition.isLight && !resolveFloorObjectTransform(object, wallSnap?.wallId, isStairs)) return null

    updateLastValidTransform()

    return {
      height: modelDefinition.isLight
        ? Math.max(0.05, object.position.y - elevation)
        : isSurfacePlaced ? object.position.y - elevation : undefined,
      position: {
        x: object.position.x,
        y: object.position.z,
      },
      rotation: wallSnap?.rotation ?? -object.rotation.y,
      scale: uniformScale,
      wallAttachment: undefined,
      wallOpeningBottom: undefined,
      widthScale,
      depthScale,
    }
  }
  const commitObjectTransform = () => {
    const start = transformStartRef.current, object = groupRef.current
    if (transformMode === 'rotate') {
      // The drag has already checked this heading for collisions. Placement snaps can change it.
      const angle = lastValidTransformRef.current?.rotationY
      if (start && angle !== undefined && Math.abs(Math.sin((angle - start.rotationY) / 2)) > 1e-8) {
        const updates = { rotation: -angle }
        if (mountedPreviewRef) mountedPreviewRef.current = { modelId: model.id, updates, committed: true }
        onUpdateModel(model.id, updates)
      } else if (mountedPreviewRef?.current?.modelId === model.id) mountedPreviewRef.current = null
      return
    }
    // Merely pressing/releasing a gizmo must not run opening snaps, normalize
    // an existing wall rotation or create an undo entry.
    if (start && object && object.position.equals(start.position) && object.scale.equals(start.scale) &&
      object.rotation.y === start.rotationY) {
      if (model.bayWindow && mountedPreviewRef?.current?.bayId === model.bayWindow.id) mountedPreviewRef.current = null
      return
    }
    const snappedTransform = applyObjectSnaps(true)

    if (!snappedTransform) {
      return
    }

    const updates: Partial<PlacedModel> = model.bayWindow ? { wallOpeningBottom: snappedTransform.wallOpeningBottom } : {
      height: snappedTransform.height,
      position: snappedTransform.position,
      rotation: snappedTransform.rotation,
      scale: snappedTransform.scale,
      wallAttachment: snappedTransform.wallAttachment,
      wallOpeningBottom: snappedTransform.wallOpeningBottom,
      widthScale: snappedTransform.widthScale,
      depthScale: snappedTransform.depthScale,
      roofAttachment: snappedTransform.roofAttachment,
      dormerAttachment: snappedTransform.dormerAttachment,
    }
    if (mountedPreviewRef) mountedPreviewRef.current = { modelId: model.id, bayId: model.bayWindow?.id, updates, committed: true }
    onUpdateModel(model.id, updates)
  }
  const localModelTransform = (
    <group
      name={`model-local-transform-${model.id}`}
      position={[0, isCeilingMountedObject && !modelDefinition.sourceUrl && !modelDefinition.isLight ? -modelDefinition.height : 0, 0]}
      rotation={[0, model.flipped ? Math.PI : 0, 0]}
      scale={[model.mirrored ? -1 : 1, 1, 1]}
    >
      {modelDefinition.isLight ? (
        <LightModelContent
          floorId={floorId}
          frustumCullingEnabled={frustumCullingEnabled}
          isActive={isActive}
          isSelected={isSelected}
          markersVisible={lightMarkersVisible}
          model={model}
          onRegisterPickTarget={onRegisterPickTarget}
        />
      ) : modelDefinition.roofMount === 'dormer' ? (
        <DormerWindowContent
          castsShadow={castsShadow}
          daylightEnabled={daylightEnabled}
          definition={modelDefinition}
          floorId={floorId}
          frustumCullingEnabled={frustumCullingEnabled}
          isActive={isActive}
          isSelected={isSelected}
          modelAssetVersion={modelAssetVersion}
          modelId={model.id}
          onRegisterPickTarget={onRegisterPickTarget}
          roof={attachedRoof}
          roofAssignment={attachedRoofAssignment}
          roofMaterial={attachedRoofMaterial}
          ceilingAssignment={dormerCeilingAssignment}
          interiorWallAssignment={dormerWallAssignment}
          exteriorMaterialId={model.materialOverrides?.['dormer-exterior']}
          exteriorTextureTransform={getModelMaterialTextureTransform(model.materialTextureTransforms, 'dormer-exterior')}
          dormerWidth={model.dormerWidth}
          stoneLedge={model.stoneLedge}
          dormerHeight={model.dormerHeight}
          windowOpenings={model.dormerWindowOpenings}
          scale={model.scale ?? 1}
          widthScale={model.widthScale ?? 1}
          depthScale={model.depthScale ?? 1}
          roomClipPlanes={dormerRoomClipPlanes.get(model.id)}
          wallJunctionSolids={dormerWallJunctionSolids.get(model.id)}
          wallBaseY={dormerWallBaseY}
          windowDefinition={dormerWindowDefinition}
          wireframe={wireframe}
        />
      ) : modelDefinition.stairDesign ? (
        <StairContent design={modelDefinition.stairDesign} active={isActive} castsShadow={castsShadow}
          wireframe={wireframe} materialOverrides={model.materialOverrides}
          materialTextureTransforms={model.materialTextureTransforms}
          upperFloorHeight={modelDefinition.stairDesign.upperGuardrail && stairUpperFloorElevation !== undefined
            ? (stairUpperFloorElevation - elevation) / (model.scale ?? 1) : undefined}
          onObject={registerParametricStair} />
      ) : modelDefinition.windowDesign ? (
        <WindowContent design={modelDefinition.windowDesign} wallThickness={wallMountWall?.thickness} scale={model.scale ?? 1} widthScale={model.widthScale ?? 1}
          depthScale={model.depthScale ?? 1} wireframe={wireframe} active={isActive} castsShadow={shadowsEnabled}
          onObject={registerMountedWindow} />
      ) : modelDefinition.pictureFrameDesign ? (
        <PlacedPictureFrame definition={modelDefinition} model={model} castsShadow={castsShadow} onObject={registerPictureFrame} />
      ) : modelDefinition.kitchenUnitDesign ? (
        <PlacedKitchenUnit definition={modelDefinition} model={model} castsShadow={castsShadow} onObject={registerKitchenUnit} />
      ) : modelDefinition.doorDesign ? (
        <PlacedDoor definition={modelDefinition} model={model} wallThickness={wallMountWall?.thickness ?? .1}
          castsShadow={shadowsEnabled && isActive} onObject={registerMountedWindow} />
      ) : modelDefinition.sourceUrl ? (
        <ImportedModelContent
          batchable={
            Boolean(modelDefinition.wallMount) && !model.stoneLedge &&
            Object.keys(model.materialOverrides ?? {}).length === 0
          }
          castsShadow={castsShadow}
          daylightEnabled={daylightEnabled}
          floorId={floorId}
          frustumCullingEnabled={frustumCullingEnabled}
          isActive={isActive}
          isSelected={isSelected}
          blocksCollision={!modelDefinition.wallMount}
          materialOverrides={model.materialOverrides}
          materialRegions={modelDefinition.materialRegions}
          materialTextureTransforms={model.materialTextureTransforms}
          modelId={model.id}
          mountToCeiling={isCeilingMountedObject}
          mountToWall={isWallMountedObject}
          normalizeToDimensions={Boolean(model.dormerAttachment || modelDefinition.normalizeToDimensions)}
          windowSills={isBundledWindow(modelDefinition) ? { thickness: wallMountWall?.thickness,
            scale: model.scale ?? 1, depthScale: model.depthScale ?? 1 } : undefined}
          windowLedge={modelDefinition.wallMount === 'window' && model.stoneLedge ? { ledge: model.stoneLedge,
            sx: model.scale * (model.widthScale ?? 1), sy: model.scale, sz: model.scale * (model.depthScale ?? 1) } : undefined}
          normalizationMeshName={modelDefinition.normalizationMeshName}
          targetDepth={modelDefinition.depth}
          targetHeight={modelDefinition.height}
          targetWidth={modelDefinition.width}
          onBoundsChange={setImportedLocalBounds}
          onRegisterPickTarget={registerMountedPickTarget}
          sourceUrl={getModelAssetUrl(
            modelDefinition.sourceUrl,
            modelAssetVersion,
          )}
          wireframe={wireframe}
        />
      ) : (
        <FallbackModelContent
          castsShadow={castsShadow}
          frustumCullingEnabled={frustumCullingEnabled}
          isActive={isActive}
          isSelected={isSelected}
          model={model}
          floorId={floorId}
          onRegisterPickTarget={onRegisterPickTarget}
          wireframe={wireframe}
        />
      )}
      {!modelDefinition.sourceUrl && !modelDefinition.windowDesign && modelDefinition.wallMount === 'window' && model.stoneLedge &&
        <WindowLedge ledge={model.stoneLedge} width={modelDefinition.width} depth={modelDefinition.depth}
          sx={model.scale * (model.widthScale ?? 1)} sy={model.scale} sz={model.scale * (model.depthScale ?? 1)}
          active={isActive} wireframe={wireframe} castsShadow={castsShadow} />}
    </group>
  )
  // TransformControls writes quaternions. Y-first Euler order preserves the full heading when reading rotation.y.
  const modelGroup = (
    <group
      name={`model-transform-${model.id}`}
      userData={{ lightingModelId: modelDefinition.id, indirectLightModel: !!modelDefinition.isLight, indirectStairModel: modelDefinition.objectType === 'stairs',indirectContactModel:contactReceivers,
        lightingFloorElevation: elevation,
        daylightStructure: !!modelDefinition.wallMount || modelDefinition.objectType === 'stairs' || modelDefinition.roofMount === 'dormer',
        modellingArchitectureContainer: modelDefinition.roofMount === 'dormer',
        exteriorSkyReceiver: ['window', 'patio-door', 'exterior-door', 'dormer-window'].includes(modelDefinition.wallMount ?? modelDefinition.objectType ?? '') }}
      ref={groupRef}
      position={[displayPosition.x, floorSnapY, displayPosition.y]}
      rotation={[0, -displayRotation, 0, 'YXZ']}
      scale={[
        (model.scale ?? 1) * (model.widthScale ?? 1),
        model.scale ?? 1,
        (model.scale ?? 1) * (model.depthScale ?? 1),
      ]}
      renderOrder={isActive ? 3 : 1}
    >
      <LiveModelTransform object={groupRef} model={model}
        floorElevation={elevation} height={supportsWallMount || isSurfacePlaced ? { key: 'height', fallback: verticalOffset }
          : modelDefinition.isLight ? { key: 'height', fallback: modelDefinition.height }
          : modelDefinition.wallMount === 'window' ? { key: 'wallOpeningBottom', fallback: WINDOW_SILL_HEIGHT_METERS } : undefined}
        wallPlacement={supportsWallMount ? { walls, back: wallObjectBack } : undefined}
        position={[displayPosition.x, floorSnapY, displayPosition.y]} rotation={-displayRotation}
        scale={[(model.scale ?? 1) * (model.widthScale ?? 1), model.scale ?? 1,
          (model.scale ?? 1) * (model.depthScale ?? 1)]} />
      {localModelTransform}
      <ModelSelectionHighlight object={groupRef} selected={isSelected} />
    </group>
  )

  if (isSelected && (!model.bayWindow || (bayHeightRange && transformMode === 'translate')) && isActive && transformEnabled && (!(model.dormerAttachment || isWallMountedObject || isEditableWallMountedOpening) || transformMode !== 'rotate') &&
    (!modelDefinition.roofMount || (modelDefinition.roofMount === 'dormer' && transformMode === 'translate'))) {
    const opening = wallMountWall?.openings?.find(item => item.id === model.id || item.id.startsWith(`${model.id}:`))
    const openingMetrics = wallMountWall ? getWallModelOpeningMetrics(model, wallMountWall) : null
    return (
      <>
        {modelGroup}
        {(modelDefinition.wallMount === 'window' || modelDefinition.wallMount === 'patio-door') && !model.bayWindow && !model.dormerAttachment && wallMountWall && openingMetrics && transformMode === 'translate' ? (
          <WindowClearanceRulers object={groupRef} modelId={model.id}
            openingType={modelDefinition.wallMount}
            wall={wallMountWall} walls={walls} anchor={[displayPosition.x, floorSnapY, displayPosition.y]}
            center={(model.wallAttachment?.offset ?? 0) + openingMetrics.centerOffset} width={openingMetrics.width}
            bottom={opening?.bottom ?? floorSnapY - elevation} height={opening?.height ?? scaledModelHeight}
            elevation={elevation} ceiling={Math.min(roomHeight, wallMountWall.height)}
            onChange={({ center, bottom }) => {
              const offset = center - openingMetrics.centerOffset
              if (modelDefinition.wallMount === 'patio-door') {
                const allowed = getDoorWallOffset(wallMountWall, walls, modelDefinition, offset, { model, fromOffset: model.wallAttachment?.offset })
                if (allowed === null || Math.abs(allowed - offset) > 1e-6) throw new Error('The door must stay clear of the wall junction.')
              }
              const updates: Partial<PlacedModel> = {
                position: getPointAtWallOffset(wallMountWall, offset),
                wallAttachment: { ...model.wallAttachment!, offset },
                ...(isVerticallyEditableWindow ? { wallOpeningBottom: bottom } : {}),
              }
              const display = getWallMountedModelDisplayPosition({ definition: modelDefinition, importedLocalBounds,
                model, offset, rotation: wallMountedDisplayRotation, side: wallMountedDisplaySide, wall: wallMountWall })
              groupRef.current.position.set(display.x, isVerticallyEditableWindow ? elevation + bottom : floorSnapY, display.y)
              groupRef.current.updateWorldMatrix(true, true)
              if (mountedPreviewRef) mountedPreviewRef.current = { modelId: model.id, updates, committed: true }
              onUpdateModel(model.id, updates)
            }} />
        ) : null}
        <TransformControls
          object={groupRef}
          mode={transformMode}
          space={modelDefinition.roofMount === 'dormer' ? 'local' : 'world'}
          showX={
            !model.bayWindow && transformMode === 'translate'
          }
          showY={
            modelDefinition.roofMount === 'dormer' ? false : isCeilingMountedObject ? transformMode === 'rotate'
              : isVerticallyEditableWindow ? transformMode === 'translate' : true
          }
          showZ={
            !model.bayWindow && transformMode === 'translate'
          }
          onMouseDown={() => {
            transformStartRef.current = getObjectTransformSnapshot(groupRef.current)
            wallObjectDragRef.current = null
            updateLastValidTransform()
            onTransformActiveChange(true)
          }}
          onObjectChange={() => {
            if (transformMode === 'translate') {
              const updates = applyObjectSnaps()
              if (updates && mountedPreviewRef) mountedPreviewRef.current = { modelId: model.id, bayId: model.bayWindow?.id, updates }
            } else {
              const object = groupRef.current
              object.rotation.y = getTransformRotation(object.rotation.y, transformModifierRef.current)
              if (!transformModifierRef.current.ctrlKey && !modelDefinition.isLight && !isCeilingMountedObject &&
                !resolveFloorObjectTransform(object, undefined, modelDefinition.objectType === 'stairs')) return
              updateLastValidTransform()
              if (mountedPreviewRef) mountedPreviewRef.current = { modelId: model.id, updates: { rotation: -object.rotation.y } }
            }
          }}
          onMouseUp={() => {
            commitObjectTransform()
            wallObjectDragRef.current = null
            transformStartRef.current = null
            onTransformActiveChange(false)
          }}
        />
      </>
    )
  }

  return modelGroup
}

function SolidFloorScene({
  daylightEnabled,
  externalWallFootprintGroups,
  externalWallUnionWallIds,
  fakeAmbientOcclusionEnabled,
  fakeAmbientOcclusionIntensity,
  floor,
  frustumCullingEnabled,
  internalWallFootprintGroups,
  isSelectedModel,
  lightMarkersVisible,
  modelAssetVersion,
  onRegisterPickTarget,
  onTransformActiveChange,
  onUpdateModel,
  pickTargetsRef,
  renderedWalls,
  roomSurfacePolygonsBySignature,
  rooms,
  selectedWallId,
  selectedSurface,
  shadowsEnabled,
  showWallPerimeter,
  skirtingProfile,
  stairSnapWalls,
  stairUpperFloorElevation,
  stairOpenings,
  surfaceAssignments,
  selectedModelId,
  transformMode,
  visibleRoomSignatures,
  wallBodyOccluders,
  wallClippingRoofs,
  wireframe,
}: {
  daylightEnabled: boolean
  externalWallFootprintGroups: WallFootprintRenderGroup[]
  externalWallUnionWallIds: string[]
  fakeAmbientOcclusionEnabled: boolean
  fakeAmbientOcclusionIntensity: number
  floor: FloorLevel
  frustumCullingEnabled: boolean
  internalWallFootprintGroups: WallFootprintRenderGroup[]
  isSelectedModel: (modelId: string) => boolean
  lightMarkersVisible: boolean
  modelAssetVersion: number
  onRegisterPickTarget: (target: PickTarget) => () => void
  onTransformActiveChange: (isActive: boolean) => void
  onUpdateModel: (modelId: string, updates: Partial<PlacedModel>) => void
  pickTargetsRef: MutableRefObject<PickTarget[]>
  renderedWalls: RenderedWall[]
  roomSurfacePolygonsBySignature?: Map<string, Point[]>
  rooms: DetectedRoom[]
  selectedWallId: string | null
  selectedSurface: SelectableSurface | null
  shadowsEnabled: boolean
  showWallPerimeter: boolean
  skirtingProfile: SkirtingProfileId
  stairSnapWalls: Wall[]
  stairUpperFloorElevation?: number
  stairOpenings: Point[][]
  surfaceAssignments: SurfaceMaterialAssignment[]
  selectedModelId: string | null
  transformMode: TransformMode
  visibleRoomSignatures?: ReadonlySet<string> | null
  wallBodyOccluders: WallBodyOccluder[]
  wallClippingRoofs: WallClippingRoof[]
  wireframe: boolean
}) {
  const usesExternalWallUnion =
    !WALL_BODY_PERIMETER_MESH_ENABLED && externalWallFootprintGroups.length > 0
  const externalWallUnionWallIdSet = useMemo(
    () => new Set(externalWallUnionWallIds),
    [externalWallUnionWallIds],
  )
  const geometryContextWalls = useMemo(
    () => renderedWalls.map((renderedWall) => renderedWall.wall),
    [renderedWalls],
  )
  const wallsById = useMemo(
    () => new Map(geometryContextWalls.map((wall) => [wall.id, wall])),
    [geometryContextWalls],
  )
  const externalUnionFilteredRenderedWalls = usesExternalWallUnion
    ? renderedWalls.filter(
        (renderedWall) =>
          !externalWallUnionWallIdSet.has(renderedWall.wall.id),
      )
    : renderedWalls
  const wallEngineCandidateRenderedWalls = getWallEngineCandidateRenderedWalls(
    externalUnionFilteredRenderedWalls,
    surfaceAssignments,
  )
  const wallEngineCandidateWallIds = new Set(
    wallEngineCandidateRenderedWalls.map((renderedWall) => renderedWall.wall.id),
  )
  const wallEngineHandledInternalFootprintWallIds =
    getWallIdsForEngineHandledInternalFootprintGroups(
      internalWallFootprintGroups,
      wallEngineCandidateWallIds,
    )
  const legacyInternalWallFootprintWallIdSet =
    getWallIdsForLegacyInternalFootprintGroups(
      internalWallFootprintGroups,
      wallEngineCandidateWallIds,
    )
  const visibleRenderedWalls = externalUnionFilteredRenderedWalls.filter(
    (renderedWall) =>
      !legacyInternalWallFootprintWallIdSet.has(renderedWall.wall.id),
  )
  const wallEngineRenderedWalls = wallEngineCandidateRenderedWalls.filter(
    (renderedWall) =>
      !legacyInternalWallFootprintWallIdSet.has(renderedWall.wall.id),
  )
  const wallEngineRenderedWallIds = new Set(
    wallEngineRenderedWalls.map((renderedWall) => renderedWall.wall.id),
  )
  const legacyVisibleRenderedWalls = wallEngineRenderedWalls.length > 0
    ? visibleRenderedWalls.filter(
        (renderedWall) => !wallEngineRenderedWallIds.has(renderedWall.wall.id),
      )
    : visibleRenderedWalls
  useEffect(() => {
    if (!WALL_RENDER_DEBUG_ENABLED) {
      return
    }

    renderedWalls.forEach((renderedWall) => {
      const reasons = getBaseWallEngineExclusionReasons(
        renderedWall.wall,
        surfaceAssignments,
      )

      if (externalWallUnionWallIdSet.has(renderedWall.wall.id)) {
        reasons.push('external-union-footprint')
      }

      if (legacyInternalWallFootprintWallIdSet.has(renderedWall.wall.id)) {
        reasons.push('legacy-internal-footprint-group')
      }

      if (reasons.length === 0) {
        return
      }

      recordWallRenderDebug(
        'wall-renderer:engine-excluded',
        `floor=${floor.id} wall=${renderedWall.wall.id}`,
        JSON.stringify({
          kind: renderedWall.wall.kind,
          reasons,
        }),
      )
    })
  }, [
    externalWallUnionWallIdSet,
    floor.id,
    legacyInternalWallFootprintWallIdSet,
    renderedWalls,
    surfaceAssignments,
  ])
  const visibleModels = useMemo(
    () =>
      (floor.models ?? []).filter((model) => {
        if (!visibleRoomSignatures || isSelectedModel(model.id)) {
          return true
        }

        return modelIsInVisibleRooms(model, rooms, visibleRoomSignatures)
      }),
    [
      floor.models,
      isSelectedModel,
      rooms,
      visibleRoomSignatures,
    ],
  )

  return (
    <>
      {usesExternalWallUnion
        ? externalWallFootprintGroups.map((group) => (
          <WallFootprintMeshes
            key={group.wallId}
            castsShadow={shadowsEnabled}
            elevation={floor.elevation}
            floorId={floor.id}
            footprints={group.footprints}
            geometryContextRenderedWalls={renderedWalls}
            geometryContextWalls={geometryContextWalls}
            height={floor.roomHeight}
            onRegisterPickTarget={onRegisterPickTarget}
            rooms={rooms}
            selectedWallId={selectedWallId}
            selectedSurface={selectedSurface}
            sourceWalls={(group.wallIds ?? [group.wallId])
              .map((wallId) => wallsById.get(wallId))
              .filter((wall): wall is Wall => Boolean(wall))}
            surfaceAssignments={surfaceAssignments}
            wallKind="external"
            wireframe={wireframe}
          />
        ))
        : null}
      {internalWallFootprintGroups
        .filter((group) => group.wallIds && group.wallIds.length > 1)
        .filter(
          (group) =>
            !internalFootprintGroupUsesWallEngine(
              group,
              wallEngineHandledInternalFootprintWallIds,
            ),
        )
        .map((group) => (
        <WallFootprintMeshes
          key={group.wallId}
          castsShadow={shadowsEnabled}
          elevation={floor.elevation}
          floorId={floor.id}
          footprints={group.footprints}
          geometryContextRenderedWalls={renderedWalls}
          geometryContextWalls={geometryContextWalls}
          height={floor.roomHeight}
          includeVerticalFaces={Boolean(group.wallIds && group.wallIds.length > 1)}
          onRegisterPickTarget={onRegisterPickTarget}
          rooms={rooms}
          selectedWallId={selectedWallId}
          selectedSurface={selectedSurface}
          sourceWalls={(group.wallIds ?? [group.wallId])
            .map((wallId) => wallsById.get(wallId))
            .filter((wall): wall is Wall => Boolean(wall))}
          surfaceAssignments={surfaceAssignments}
          wallKind="internal"
          wireframe={wireframe}
        />
      ))}
      {wallEngineRenderedWalls.length > 0 || rooms.length > 0 ? (
        <WallEngineWallMeshes
          authoredWalls={floor.walls}
          castsShadow={shadowsEnabled}
          clipToInheritedRoofs={Boolean(floor.floorFootprints?.length)}
          elevation={floor.elevation}
          externalFootprintWallIds={externalWallUnionWallIdSet}
          floorId={floor.id}
          onRegisterPickTarget={onRegisterPickTarget}
          renderedWalls={wallEngineRenderedWalls}
          roomSurfaceDebugRenderedWalls={renderedWalls}
          rooms={rooms}
          selectedSurface={selectedSurface}
          selectedWallId={selectedWallId}
          showWallPerimeter={showWallPerimeter}
          surfaceAssignments={surfaceAssignments}
          wallClippingRoofs={wallClippingRoofs}
          wireframe={wireframe}
        />
      ) : null}
      {legacyVisibleRenderedWalls.map((renderedWall) => (
        <WallMesh
          key={renderedWall.wall.id}
          castsShadow={shadowsEnabled}
          elevation={floor.elevation}
          floorId={floor.id}
          isActive
          onRegisterPickTarget={onRegisterPickTarget}
          renderedWall={renderedWall}
          selectedWallId={selectedWallId}
          selectedSurface={selectedSurface}
          surfaceAssignments={surfaceAssignments}
          wallBodyOccluders={wallBodyOccluders}
          wireframe={wireframe}
        />
      ))}
      {skirtingProfile !== 'none' && <SkirtingBoards
        profile={skirtingProfiles[skirtingProfile]}
        elevation={floor.elevation}
        floorId={floor.id}
        geometryContextWalls={geometryContextWalls}
        models={visibleModels}
        stairOpenings={stairOpenings}
        renderedWalls={renderedWalls}
        roomSurfacePolygonsBySignature={roomSurfacePolygonsBySignature}
        rooms={rooms}
        wallClippingRoofs={wallClippingRoofs}
        wireframe={wireframe}
      />}
      <FakeAmbientOcclusion
        elevation={floor.elevation}
        geometryContextWalls={geometryContextWalls}
        intensity={fakeAmbientOcclusionIntensity}
        roomSurfacePolygonsBySignature={roomSurfacePolygonsBySignature}
        rooms={rooms}
        visible={fakeAmbientOcclusionEnabled && !wireframe}
      />
      <Suspense fallback={null}>
        {visibleModels.map((model) => (
          <ModelLoadBoundary
            key={`${model.id}:${modelAssetVersion}`}
            modelId={model.id}
          >
            <ModelMesh
              daylightEnabled={daylightEnabled}
              elevation={floor.elevation}
              floorId={floor.id}
              frustumCullingEnabled={frustumCullingEnabled}
              isActive
              isSelected={isSelectedModel(model.id)}
              lightMarkersVisible={lightMarkersVisible}
              model={model}
              models={visibleModels}
              modelAssetVersion={modelAssetVersion}
              pickTargetsRef={pickTargetsRef}
              onRegisterPickTarget={onRegisterPickTarget}
              onTransformActiveChange={onTransformActiveChange}
              onUpdateModel={onUpdateModel}
              roomHeight={floor.roomHeight}
              rooms={rooms}
              roofs={floor.roofs ?? []}
              shadowsEnabled={shadowsEnabled}
              surfaceAssignments={surfaceAssignments}
              stairSnapWalls={stairSnapWalls}
              stairUpperFloorElevation={stairUpperFloorElevation}
              transformEnabled={selectedModelId === model.id}
              transformMode={transformMode}
              walls={floor.walls}
              wireframe={wireframe}
            />
          </ModelLoadBoundary>
        ))}
      </Suspense>
    </>
  )
}

function SelectionBoundsBox({
  center,
  color = MODEL_OUTLINE_COLOR,
  size,
}: {
  center: [number, number, number]
  color?: string
  size: [number, number, number]
}) {
  const scaledSize = [
    Math.max(size[0] * MODEL_BOUNDS_SCALE, 0.04),
    Math.max(size[1] * MODEL_BOUNDS_SCALE, 0.04),
    Math.max(size[2] * MODEL_BOUNDS_SCALE, 0.04),
  ] as const
  const halfX = scaledSize[0] / 2
  const halfY = scaledSize[1] / 2
  const halfZ = scaledSize[2] / 2
  const thickness = Math.min(
    MODEL_BOUNDS_LINE_THICKNESS,
    Math.min(scaledSize[0], scaledSize[1], scaledSize[2]) / 3,
  )
  const edges = [
    { position: [0, halfY, halfZ], size: [scaledSize[0], thickness, thickness] },
    { position: [0, halfY, -halfZ], size: [scaledSize[0], thickness, thickness] },
    { position: [0, -halfY, halfZ], size: [scaledSize[0], thickness, thickness] },
    { position: [0, -halfY, -halfZ], size: [scaledSize[0], thickness, thickness] },
    { position: [halfX, 0, halfZ], size: [thickness, scaledSize[1], thickness] },
    { position: [halfX, 0, -halfZ], size: [thickness, scaledSize[1], thickness] },
    { position: [-halfX, 0, halfZ], size: [thickness, scaledSize[1], thickness] },
    { position: [-halfX, 0, -halfZ], size: [thickness, scaledSize[1], thickness] },
    { position: [halfX, halfY, 0], size: [thickness, thickness, scaledSize[2]] },
    { position: [halfX, -halfY, 0], size: [thickness, thickness, scaledSize[2]] },
    { position: [-halfX, halfY, 0], size: [thickness, thickness, scaledSize[2]] },
    { position: [-halfX, -halfY, 0], size: [thickness, thickness, scaledSize[2]] },
  ] as const

  return (
    <group position={center} renderOrder={6} userData={{ selectionDecoration: true }}>
      {edges.map((edge, index) => (
        <mesh key={index} position={edge.position}>
          <boxGeometry args={edge.size} />
          <meshBasicMaterial
            color={color}
            depthTest={false}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      ))}
    </group>
  )
}

function FallbackModelContent({
  castsShadow,
  floorId,
  isActive,
  isSelected,
  frustumCullingEnabled,
  model,
  onRegisterPickTarget,
  wireframe,
}: {
  castsShadow: boolean
  floorId: string
  frustumCullingEnabled: boolean
  isActive: boolean
  isSelected: boolean
  model: PlacedModel
  onRegisterPickTarget: (target: PickTarget) => () => void
  wireframe: boolean
}) {
  const modelMeshRef = useRef<Object3D>(null!)
  const modelDefinition = modelsById.get(model.modelId)

  useEffect(() => {
    const object = modelMeshRef.current

    if (!object) {
      return
    }

    return onRegisterPickTarget({
      blocksCollision: !modelDefinition?.wallMount,
      floorId,
      kind: 'model',
      modelId: model.id,
      object,
    })
  }, [floorId, model.id, modelDefinition?.wallMount, onRegisterPickTarget])

  useEffect(() => {
    if (!modelDefinition) {
      return
    }

    recordEngineLog(
      'model-loaded',
      `${modelDefinition.name} (${model.id}) ${formatDimensions(
        modelDefinition.width,
        modelDefinition.height,
        modelDefinition.depth,
      )}`,
    )
  }, [model.id, modelDefinition])

  if (!modelDefinition) {
    return null
  }

  return (
    <>
      {isSelected && isActive ? (
        <SelectionBoundsBox
          center={[
            0,
            modelDefinition.height / 2,
            modelDefinition.depth / 2,
          ]}
          size={[
            modelDefinition.width,
            modelDefinition.height,
            modelDefinition.depth,
          ]}
        />
      ) : null}
      <mesh
        ref={modelMeshRef}
        position={[
          0,
          modelDefinition.height / 2,
          modelDefinition.depth / 2,
        ]}
        castShadow={castsShadow}
        frustumCulled={frustumCullingEnabled}
        receiveShadow={isActive}
      >
        {modelDefinition.shape === 'round' ? (
          <cylinderGeometry
            args={[
              Math.max(modelDefinition.width, modelDefinition.depth) / 2,
              Math.max(modelDefinition.width, modelDefinition.depth) / 2,
              modelDefinition.height,
              32,
            ]}
          />
        ) : (
          <boxGeometry
            args={[
              modelDefinition.width,
              modelDefinition.height,
              modelDefinition.depth,
            ]}
          />
        )}
        <meshStandardMaterial
          color={modelDefinition.color}
          opacity={isActive ? 1 : 0.24}
          transparent={!isActive}
          roughness={0.68}
          wireframe={wireframe}
        />
      </mesh>
    </>
  )
}

function LightModelContent({
  floorId,
  frustumCullingEnabled,
  isActive,
  isSelected,
  markersVisible,
  model,
  onRegisterPickTarget,
}: {
  floorId: string
  frustumCullingEnabled: boolean
  isActive: boolean
  isSelected: boolean
  markersVisible: boolean
  model: PlacedModel
  onRegisterPickTarget: (target: PickTarget) => () => void
}) {
  const markerRef = useRef<Object3D>(null!)
  const modelDefinition = modelsById.get(model.modelId)
  const lightColor =
    model.lightColor ?? modelDefinition?.lightColor ?? modelDefinition?.color ?? '#fff3c4'
  const lightKind = modelDefinition?.lightKind ?? 'point'
  const showMarker = isSelected || markersVisible
  const guideLength = .36

  useEffect(() => {
    const object = markerRef.current

    if (!showMarker || !object) {
      return undefined
    }

    return onRegisterPickTarget({
      blocksCollision: false,
      floorId,
      kind: 'model',
      modelId: model.id,
      object,
    })
  }, [floorId, model.id, onRegisterPickTarget, showMarker])

  useEffect(() => {
    if (!modelDefinition) {
      return
    }

    recordEngineLog(
      'model-loaded',
      `${modelDefinition.name} (${model.id}) ${formatDimensions(
        modelDefinition.width,
        modelDefinition.height,
        modelDefinition.depth,
      )}`,
    )
  }, [model.id, modelDefinition])

  return (
    <>
      {isSelected && isActive ? (
        <SelectionBoundsBox center={[0, 0, 0]} size={[0.42, 0.42, 0.42]} />
      ) : null}
      {showMarker ? (
        <group ref={markerRef}>
          <mesh frustumCulled={frustumCullingEnabled}>
            <sphereGeometry args={[0.12, 24, 16]} />
            <meshBasicMaterial color={lightColor} toneMapped={false} />
          </mesh>
          <mesh
            frustumCulled={frustumCullingEnabled}
            rotation={[Math.PI / 2, 0, 0]}
          >
            <ringGeometry args={[0.18, 0.2, 32]} />
            <meshBasicMaterial color={lightColor} toneMapped={false} />
          </mesh>
          {lightKind === 'spot' ? (
            <mesh
              name="spotlight-beam-guide"
              frustumCulled={frustumCullingEnabled}
              position={[0, -guideLength / 2, 0]}
            >
              <coneGeometry args={[guideLength * Math.tan(getSpotlightHalfAngle(model.lightSpread, modelDefinition?.lightSpread)),
                guideLength, 24, 1, true]} />
              <meshBasicMaterial
                color={lightColor}
                opacity={0.38}
                transparent
                toneMapped={false}
                wireframe
              />
            </mesh>
          ) : null}
        </group>
      ) : null}
    </>
  )
}

const ImportedModelBatchingContext = createContext<ImportedModelBatching | null>(null)

function ImportedModelBatchRenderer() {
  const batching = useContext(ImportedModelBatchingContext)
  const { scene } = useThree()
  useEffect(() => {
    if (!batching) return
    scene.add(batching.group)
    return () => { batching.reset(); scene.remove(batching.group) }
  }, [batching, scene])
  useFrame(() => batching?.update())
  return null
}

function cloneImportedSceneMaterials(
  root: Object3D,
  materialOverrides: Record<string, string> | undefined,
  materialRegions: ModelMaterialRegion[] | undefined,
) {
  const clonedMaterials = new Map<Material, Material>()

  root.traverse((object) => {
    if (!('material' in object)) {
      return
    }

    const mesh = object as Mesh
    const cloneMaterial = (material: Material) => {
      const existingClone = clonedMaterials.get(material)

      if (existingClone) {
        return existingClone
      }

      const clonedMaterial = material.clone()
      clonedMaterials.set(material, clonedMaterial)
      return clonedMaterial
    }

    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(cloneMaterial)
      : cloneMaterial(mesh.material)

    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material]
    const overridesTexturedMaterial = materials.some((material) =>
      Boolean(
        getModelMaterialOverrideId(
          materialOverrides,
          materialRegions,
          material.name,
        ),
      ),
    )

    if (
      overridesTexturedMaterial &&
      mesh.geometry instanceof BufferGeometry &&
      !hasUsableTextureUvs(mesh.geometry)
    ) {
      mesh.geometry = createBoxProjectedUvGeometry(mesh.geometry)
    }
  })

  return root
}

function applyModelSurfaceMaterial(scene: Object3D, region: ModelMaterialRegion, surfaceMaterial: SurfaceMaterialProduct,
  textures: LoadedSurfaceTextures, environmentMap: Texture | null, environmentIntensity: number, isVr: boolean) {
  const variationSettings = surfaceMaterial.pbr.proceduralVariation
  const variationOverrides: Partial<
    Pick<Material, 'customProgramCacheKey' | 'onBeforeCompile'>
  > = isMaterialVariationActive(variationSettings, isVr)
    ? createMaterialVariationShader(normalizeMaterialVariation(variationSettings))
    : {}
  const shaderOverrides = surfaceMaterial.pbr.imageBasedLighting === true
    ? withSpecularOnlyImageBasedLighting(variationOverrides)
    : variationOverrides

  scene.traverse((object) => {
    if (!('material' in object)) {
      return
    }

    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material]

    materials.forEach((material) => {
      if (!material || !region.sourceMaterialNames.includes(material.name)) {
        return
      }

      if ('color' in material && material.color instanceof Color) {
        material.color.set(surfaceMaterial.pbr.baseColor ?? '#e2e8f0')
      }
      if ('map' in material) material.map = textures.map ?? null
      if ('normalMap' in material) material.normalMap = textures.normalMap ?? null
      if ('normalScale' in material && material.normalScale instanceof Vector2) {
        const strength = surfaceMaterial.pbr.normalStrength ?? 1
        material.normalScale.set(strength, strength * (surfaceMaterial.pbr.normalFlipY ? -1 : 1))
      }
      if ('roughness' in material) {
        material.roughness = surfaceMaterial.pbr.roughness ?? 0.7
      }
      if ('roughnessMap' in material) {
        material.roughnessMap = textures.roughnessMap ?? null
      }
      if ('metalness' in material) {
        material.metalness = surfaceMaterial.pbr.metalness ?? 0
      }
      if ('metalnessMap' in material) {
        material.metalnessMap = textures.metalnessMap ?? null
      }
      // Brushing belongs to the preset. A chosen surface material supplies its own finish.
      if (material.userData.doorHardware && 'anisotropy' in material) material.anisotropy = 0
      if ('aoMap' in material) material.aoMap = textures.aoMap ?? null
      if ('displacementMap' in material) material.displacementMap = null
      if ('displacementScale' in material) material.displacementScale = 0
      if ('envMap' in material) {
        material.envMap = surfaceMaterial.pbr.imageBasedLighting === true
          ? environmentMap
          : null
      }
      if ('envMapIntensity' in material) {
        material.envMapIntensity = surfaceMaterial.pbr.imageBasedLighting === true
          ? environmentIntensity
          : 0
      }
      updateSurfaceMaterialShader(material, shaderOverrides)

      material.userData.houseDesignerSurfaceMaterialOverride = surfaceMaterial.id
      material.needsUpdate = true
    })
  })
}

export async function prepareModelMaterialForExport(scene: Object3D, region: ModelMaterialRegion, product: SurfaceMaterialProduct,
  getRenderer: () => WebGLRenderer, textureScale?: number) {
  const cache = getSurfaceTextureCache(getRenderer)
  const request = getSurfaceTextureRequest(cache, product, { textureScale }, 'pbr')
  const compressed = request.entriesToLoad.some(([, url]) => isKtx2Url(url))
  const textures = await getOrLoadSurfaceTextures(cache, request, compressed ? getRenderer() : undefined)
  if (request.entriesToLoad.some(([slot]) => !textures[slot])) {
    cache.textures.delete(request.textureCacheKey)
    throw new Error(`Could not load the textures for ${product.productName}.`)
  }
  applyModelSurfaceMaterial(scene, region, product, textures, null, 0, false)
}

function ImportedModelMaterialOverride({
  product,
  environmentIntensity,
  environmentMap,
  materialId,
  region,
  scene,
  textureRotation,
  textureScale,
}: {
  product?: SurfaceMaterialProduct
  environmentIntensity: number
  environmentMap: Texture | null
  materialId: string
  region: ModelMaterialRegion
  scene: Object3D
  textureRotation?: number
  textureScale?: number
}) {
  const { scene: viewport, invalidate } = useThree()
  const isVr = useContext(MaterialVariationVrContext)
  const surfaceMaterial = product ?? surfaceMaterialsById.get(materialId)
  const videoClip = region.id === 'hd_image' ? surfaceMaterial?.videoClip : undefined
  const assignment = useMemo<SurfaceMaterialAssignment>(
    () => ({
      id: `model-material-${region.id}`,
      materialId,
      textureRotation,
      textureScale,
      target: { floorId: 'model-material', type: 'floor' },
    }),
    [materialId, region.id, textureRotation, textureScale],
  )
  const textures = useSurfaceMaterialTextures(
    videoClip ? undefined : surfaceMaterial,
    assignment,
    'pbr',
  )

  useLayoutEffect(() => {
    if (!surfaceMaterial || videoClip) {
      return
    }

    applyModelSurfaceMaterial(scene, region, surfaceMaterial, textures, environmentMap, environmentIntensity, isVr)
    viewport.userData.vxgiFinishRevision = (viewport.userData.vxgiFinishRevision ?? 0) + 1
    invalidate()
  }, [
    environmentIntensity,
    environmentMap,
    invalidate,
    isVr,
    materialId,
    region,
    scene,
    surfaceMaterial,
    textures,
    videoClip,
    viewport,
  ])

  return videoClip ? <VideoObjectMaterial clip={videoClip} model={scene} region={region} materialId={materialId} /> : null
}

export function ParametricModelMaterials({ root, regions, materials, transforms, products }: {
  root: Object3D
  regions?: ModelMaterialRegion[]
  materials?: Record<string, string>
  products?: SurfaceMaterialProduct[]
  transforms?: PlacedModel['materialTextureTransforms']
}) {
  const environment = useContext(PbrEnvironmentContext)
  if (basicSceneDiagnostic && !opaqueMaterialDiagnostic) return null
  return <>{regions?.map(region => {
    const materialId = materials?.[region.id]
    return materialId ? <ImportedModelMaterialOverride key={region.id} scene={root} region={region}
      materialId={materialId} product={products?.find(item => item.id === materialId)} environmentMap={environment.map} environmentIntensity={environment.intensity}
      {...getModelMaterialTextureTransform(transforms, region.id)} /> : null
  })}</>
}

export function WindowContent(props: Omit<Parameters<typeof WindowMesh>[0], 'children'>) {
  const environment = useContext(PbrEnvironmentContext)
  return <WindowMesh {...props}>{root => getWindowMaterialAssignments(props.design).map(({ region, id, textureScale }) =>
    <ImportedModelMaterialOverride key={region.id} scene={root} region={region} materialId={id} textureScale={textureScale}
      environmentMap={environment.map} environmentIntensity={environment.intensity} />)}</WindowMesh>
}

function WindowLedge({ ledge, width, depth, sx, sy, sz, active, wireframe, castsShadow }: {
  ledge: StoneLedge; width: number; depth: number; sx: number; sy: number; sz: number; active: boolean; wireframe: boolean; castsShadow: boolean
}) {
  const geometry = useMemo(() => stoneLedgeGeometry(stoneLedgeFootprint(width * sx, depth * sz, ledge), ledge.thickness),
    [width, depth, sx, sz, ledge])
  const product = ledge.materialId && surfaceMaterialsById.get(ledge.materialId)
  const assignment = useMemo<SurfaceMaterialAssignment>(() => ({ id: stoneLedgeRegion.id, materialId: ledge.materialId ?? '',
    textureScale: ledge.textureScale, target: { type: 'floor', floorId: 'model-material' } }), [ledge.materialId, ledge.textureScale])
  useEffect(() => () => geometry.dispose(), [geometry])
  return <mesh name="stone-ledge" scale={[1 / sx, 1 / sy, 1 / sz]} geometry={geometry} castShadow={active && castsShadow} receiveShadow={active}>
    {product ? <SurfaceMeshStandardMaterial material={product} assignment={assignment} wireframe={wireframe}
      polygonOffsetFactor={-1} polygonOffsetUnits={-1} /> :
      <meshStandardMaterial color={ledge.color} roughness={.88} wireframe={wireframe} transparent={!active} opacity={active ? 1 : .24}
        polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />}
  </mesh>
}

type PlacedParametricObjectProps = {
  definition: ModelDefinition
  model: PlacedModel
  castsShadow: boolean
  onObject: (object: Object3D) => () => void
}

function PlacedDoor({ definition, model, wallThickness, castsShadow, onObject }: PlacedParametricObjectProps & { wallThickness: number }) {
  const design = definition.doorDesign!
  const materials = getDoorMaterialIds(design, model.materialOverrides)
  const leafMapping = design.frameMaterialId === undefined && !model.materialOverrides?.hd_frame
    ? model.materialTextureTransforms?.hd_oak : undefined
  const hardwareMapping = model.materialTextureTransforms?.hd_handle
  const fittingMapping = model.materialTextureTransforms?.hd_door_fittings ?? hardwareMapping
  const transforms = {
    ...(leafMapping && { hd_frame: leafMapping }),
    ...(hardwareMapping && { hd_door_fittings: hardwareMapping }),
    ...(fittingMapping && !design.letterbox?.materialId && !model.materialOverrides?.hd_letterbox && { hd_letterbox: fittingMapping }),
    ...(fittingMapping && !design.knocker?.materialId && !model.materialOverrides?.hd_knocker && { hd_knocker: fittingMapping }),
    ...model.materialTextureTransforms,
  }
  return <DoorMesh key={JSON.stringify(materials)} design={design} wallThickness={wallThickness}
    fitted={definition.wallMount === 'patio-door'}
    depthScale={Math.max(.001, (model.scale ?? 1) * (model.depthScale ?? 1))}
    angles={model.doorLeafAngles} castsShadow={castsShadow} onObject={onObject}>
    {root => <ParametricModelMaterials root={root} regions={design.garage ? definition.materialRegions : doorRenderMaterialRegions}
      materials={materials} transforms={transforms} />}
  </DoorMesh>
}

function PlacedPictureFrame({ definition, model, castsShadow, onObject }: PlacedParametricObjectProps) {
  return <PictureFrameMesh key={JSON.stringify(model.materialOverrides ?? {})} design={definition.pictureFrameDesign!}
    castsShadow={castsShadow} onObject={onObject}>
    {root => <ParametricModelMaterials root={root} regions={definition.materialRegions}
      materials={model.materialOverrides} transforms={model.materialTextureTransforms} />}
  </PictureFrameMesh>
}

function PlacedKitchenUnit({ definition, model, castsShadow, onObject }:
  Omit<PlacedParametricObjectProps, 'onObject'> & Partial<Pick<PlacedParametricObjectProps, 'onObject'>>) {
  const design = definition.kitchenUnitDesign!
  const materials = getKitchenUnitMaterialIds(design, model.materialOverrides)
  // Published tours may keep legacy placement coordinates to retain their baked lighting.
  const offset = model.kitchenUnitOrigin === 'back' ? 0 : -getKitchenUnitSize(design).depth / 2
  return <group position={[0, 0, offset]}>
    <KitchenUnitMesh key={JSON.stringify(materials)} design={design} castsShadow={castsShadow} onObject={onObject}
      overriddenHandles={Boolean(model.materialOverrides?.hd_handles)}>
      {root => <ParametricModelMaterials root={root} regions={definition.materialRegions}
        materials={materials} transforms={model.materialTextureTransforms} />}
    </KitchenUnitMesh>
  </group>
}

function KitchenLayoutPreviewMeshes({ floor, units, castsShadow }: {
  floor: FloorLevel; units: NonNullable<ThreeDViewProps['kitchenLayoutPreview']>['units']; castsShadow: boolean
}) {
  return <group name="assistant-kitchen-preview" userData={{ kitchenPreviewId: units[0]?.model.id }}>
    {units.map(({ model, definition }) => {
      const attachment = model.wallAttachment
      const wall = attachment && floor.walls.find(item => item.id === attachment.wallId)
      const position = wall && attachment ? getWallMountedObjectDisplayPoint(wall, attachment, 0) : model.position
      return <group key={model.id} name="assistant-kitchen-cabinet"
        position={[position.x, floor.elevation + (model.height ?? 0), position.y]} rotation={[0, -model.rotation, 0]}>
        <PlacedKitchenUnit definition={definition} model={model} castsShadow={castsShadow} />
      </group>
    })}
  </group>
}

/** Shares the existing PBR texture/variation and GI path with imported objects. */
export function StairContent({ design, materialOverrides, materialTextureTransforms, ...props }: {
  design: StairDesign; materialOverrides?: Record<string, string>; materialTextureTransforms?: PlacedModel['materialTextureTransforms'];
  active?: boolean; castsShadow?: boolean;
  wireframe?: boolean; upperFloorHeight?: number; guardrailOnly?: boolean; openingGuardrails?: StairRailPoint[][];
  onObject?: (object: Object3D) => () => void
}) {
  const environment = useContext(PbrEnvironmentContext)
  const overrides = Object.fromEntries(parametricStairMaterialRegions.map(region => {
    const part = region.id.slice(7) as keyof StairDesign['finishes']
    return [region.id, materialOverrides?.[region.id] ?? getStairFinish(design, part).materialId]
  }).filter(([, id]) => id)) as Record<string, string>
  const revision = JSON.stringify(overrides)
  return <StairMesh design={design} materialRevision={revision} {...props}>
    {root => parametricStairMaterialRegions.map(region => overrides[region.id] ? <Suspense fallback={null} key={`${root.uuid}:${region.id}:${revision}`}>
      <ImportedModelMaterialOverride environmentIntensity={environment.intensity} environmentMap={environment.map}
        materialId={overrides[region.id]} region={region} scene={root}
        textureScale={getStairFinish(design, region.id.slice(7) as keyof StairDesign['finishes']).textureScale}
        {...getModelMaterialTextureTransform(materialTextureTransforms, region.id)} />
    </Suspense> : null)}
  </StairMesh>
}

function UpperFloorStairGuardrails({ lower, elevation, castsShadow, wireframe }: {
  lower: FloorLevel; elevation: number; castsShadow: boolean; wireframe: boolean
}) {
  return lower.models.map(model => {
    const design = modelsById.get(model.modelId)?.stairDesign
    if (!design?.upperGuardrail) return null
    const scale = model.scale ?? 1
    return <group key={model.id} position={[model.position.x, lower.elevation, model.position.y]}
      rotation={[0, -model.rotation, 0]} scale={[scale * (model.widthScale ?? 1), scale, scale * (model.depthScale ?? 1)]}>
      <group rotation={[0, model.flipped ? Math.PI : 0, 0]} scale={[model.mirrored ? -1 : 1, 1, 1]}>
        <StairContent design={design} materialOverrides={model.materialOverrides} materialTextureTransforms={model.materialTextureTransforms}
          upperFloorHeight={(elevation - lower.elevation) / scale}
          guardrailOnly castsShadow={castsShadow} wireframe={wireframe} />
      </group>
    </group>
  })
}

function OpenStairwellGuardrails({ lower, upper, walls, modelAssetVersion, castsShadow, wireframe }: {
  lower: FloorLevel; upper: FloorLevel; walls: Wall[]; modelAssetVersion: number; castsShadow: boolean; wireframe: boolean
}) {
  const stairwells = useMemo(() => {
    void modelAssetVersion
    const stairs = lower.models.flatMap(model => {
      const definition = modelsById.get(model.modelId)
      const design = definition?.stairDesign
      if (!definition || !design || !usesAutomaticStairwellGuardrails(definition) ||
          Math.abs(lower.elevation + definition.height * (model.scale || 1) - upper.elevation) > .1) return []
      return [{ model, definition, design }]
    })
    if (!stairs.length) return []
    const footprints = getFloorSlabFootprints(upper, lower)
    return stairs.flatMap(({ model, definition, design }) => {
      const openings = getStairSlabOpenings(lower, upper, [{ ...lower, models: [model] }], modelsById)
      const paths = getOpenStairwellGuardrails(model, definition, openings, footprints, walls)
      return paths.length ? [{ model, design, paths }] : []
    })
  }, [lower, upper, walls, modelAssetVersion])
  if (!stairwells.length) return null
  return <group name="open-stairwell-guardrails" position={[0, upper.elevation, 0]}>
    {stairwells.map(({ model, design, paths }) => <StairContent key={model.id} design={design}
      materialOverrides={model.materialOverrides} materialTextureTransforms={model.materialTextureTransforms}
      openingGuardrails={paths} guardrailOnly castsShadow={castsShadow} wireframe={wireframe} />)}
  </group>
}

function ImportedModelContent({
  batchable,
  blocksCollision,
  castsShadow,
  daylightEnabled,
  floorId,
  frustumCullingEnabled,
  isActive,
  isSelected,
  materialOverrides,
  materialRegions,
  materialTextureTransforms,
  modelId,
  mountToCeiling = false,
  mountToWall = false,
  normalizeToDimensions,
  windowSills,
  windowLedge,
  normalizationMeshName,
  onBoundsChange,
  onRegisterPickTarget,
  sourceUrl,
  targetDepth,
  targetHeight,
  targetWidth,
  wireframe,
}: {
  batchable: boolean
  blocksCollision: boolean
  castsShadow: boolean
  daylightEnabled: boolean
  floorId: string
  frustumCullingEnabled: boolean
  isActive: boolean
  isSelected: boolean
  materialOverrides?: Record<string, string>
  materialRegions?: ModelMaterialRegion[]
  materialTextureTransforms?: PlacedModel['materialTextureTransforms']
  modelId: string
  mountToCeiling?: boolean
  mountToWall?: boolean
  normalizeToDimensions: boolean
  windowSills?: { thickness?: number; scale: number; depthScale: number }
  windowLedge?: { ledge: StoneLedge; sx: number; sy: number; sz: number }
  normalizationMeshName?: string
  onBoundsChange: (bounds: ModelHorizontalBounds) => void
  onRegisterPickTarget: (target: PickTarget) => () => void
  sourceUrl: string
  targetDepth: number
  targetHeight: number
  targetWidth: number
  wireframe: boolean
}) {
  const normalizedGroupRef = useRef<Object3D>(null!)
  const batching = useContext(ImportedModelBatchingContext)
  const pbrEnvironment = useContext(PbrEnvironmentContext)
  const { gl,scene:viewportRoot,invalidate } = useThree()
  useEffect(() => {
    recordEngineLog('model-load-start', getAssetFileName(sourceUrl))
  }, [sourceUrl])
  const gltf = useGLTF(sourceUrl, true, true, (loader) => {
    if (opaqueMaterialDiagnostic) {
      setGltfKtx2Loader(loader, gl)
      loader.register(parser => ({ name: 'opaque-diagnostic-materials',
        loadMaterial: async index => {
          const definition = parser.json.materials[index]
          const pbr = definition.pbrMetallicRoughness ?? {}
          const material = pbrMaterialDiagnostic ? new MeshStandardMaterial({ side: DoubleSide, toneMapped: false })
            : new MeshBasicMaterial({ side: DoubleSide, toneMapped: false })
          material.name = definition.name ?? ''
          if (pbr.baseColorFactor) material.color.fromArray(pbr.baseColorFactor)
          if (pbr.baseColorTexture) {
            await parser.assignTexture(material, 'map', pbr.baseColorTexture)
            if (material.map) material.map.colorSpace = SRGBColorSpace
          }
          if (material instanceof MeshStandardMaterial) {
            material.metalness = pbr.metallicFactor ?? 1
            material.roughness = pbr.roughnessFactor ?? 1
            const maps: Promise<unknown>[] = []
            if (pbr.metallicRoughnessTexture) {
              maps.push(parser.assignTexture(material, 'metalnessMap', pbr.metallicRoughnessTexture))
              maps.push(parser.assignTexture(material, 'roughnessMap', pbr.metallicRoughnessTexture))
            }
            if (definition.normalTexture) {
              material.normalScale.setScalar(definition.normalTexture.scale ?? 1)
              maps.push(parser.assignTexture(material, 'normalMap', definition.normalTexture))
            }
            if (definition.occlusionTexture) {
              material.aoMapIntensity = definition.occlusionTexture.strength ?? 1
              maps.push(parser.assignTexture(material, 'aoMap', definition.occlusionTexture))
            }
            if (definition.emissiveFactor) material.emissive.fromArray(definition.emissiveFactor)
            if (definition.emissiveTexture) maps.push(parser.assignTexture(material, 'emissiveMap', definition.emissiveTexture))
            await Promise.all(maps)
            if (material.emissiveMap) material.emissiveMap.colorSpace = SRGBColorSpace
          }
          return material
        },
      }))
    } else if (basicSceneDiagnostic) {
      loader.register(() => ({ name: "basic-scene-no-materials",
        loadMaterial: () => Promise.resolve(new MeshBasicMaterial()) }))
    } else setGltfKtx2Loader(loader, gl)
  })
  const materialOverridesKey = JSON.stringify(materialOverrides ?? {})
  // Worker results can recreate the same overrides with a new object identity.
  // Preserve imported geometry/materials until their actual finish changes.
  const stableMaterialOverrides = useMemo<Record<string, string>>(() => JSON.parse(materialOverridesKey), [materialOverridesKey])
  const hasMaterialOverrides = (!basicSceneDiagnostic || opaqueMaterialDiagnostic) && Object.keys(stableMaterialOverrides).length > 0
  const scene = useMemo(() => {
    const clonedScene = gltf.scene.clone(true)
    return hasMaterialOverrides
      ? cloneImportedSceneMaterials(
          clonedScene,
          stableMaterialOverrides,
          materialRegions,
        )
      : clonedScene
  }, [
    gltf.scene,
    hasMaterialOverrides,
    stableMaterialOverrides,
    materialRegions,
  ])
  useEffect(() => {
    if (!hasMaterialOverrides) {
      return
    }

    return () => {
      const disposedMaterials = new Set<Material>()
      const disposedGeometries = new Set<BufferGeometry>()
      scene.traverse((object) => {
        if (!('material' in object)) return
        if (
          'geometry' in object &&
          object.geometry instanceof BufferGeometry &&
          object.geometry.userData.houseDesignerGeneratedUvs === true &&
          !disposedGeometries.has(object.geometry)
        ) {
          disposedGeometries.add(object.geometry)
          object.geometry.dispose()
        }
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material]
        materials.forEach((material) => {
          if (material && !disposedMaterials.has(material)) {
            disposedMaterials.add(material)
            material.dispose()
          }
        })
      })
    }
  }, [hasMaterialOverrides, scene])
  useEffect(() => {
    if (!batchable || !batching) return
    return batching.register(normalizedGroupRef.current, modelId)
  }, [batchable, batching, modelId, scene])
  const bounds = useMemo(() => {
    const box = new Box3().setFromObject(scene)
    const size = new Vector3()
    const center = new Vector3()

    box.getSize(size)
    box.getCenter(center)

    return {
      box,
      center,
      size,
      frameBox: normalizationMeshName
        ? (() => {
            const frame = scene.getObjectByName(normalizationMeshName) ??
              scene.getObjectByName(PropertyBinding.sanitizeNodeName(normalizationMeshName))
            return frame ? new Box3().setFromObject(frame) : undefined
          })()
        : undefined,
    }
  }, [normalizationMeshName, scene])
  const normalizedTransform = useMemo(() => {
    const transform = getImportedModelTransform(bounds.box, new Vector3(targetWidth, targetHeight, targetDepth),
      normalizeToDimensions, bounds.frameBox, mountToWall)
    if (mountToCeiling) {
      const top = transform.center.y + transform.size.y / 2
      transform.offset.y -= top
      transform.center.y -= top
    }
    return transform
  }, [
    bounds.box,
    bounds.frameBox,
    mountToCeiling,
    mountToWall,
    normalizeToDimensions,
    targetDepth,
    targetHeight,
    targetWidth,
  ])
  const ledgeFrame = bounds.frameBox ?? bounds.box

  // The plan uses the same unscaled asset bounds. Publishing scalar metadata
  // avoids reloading the GLB when selection activates a different plan floor.
  useEffect(() => { rememberModelAssetBounds(sourceUrl, bounds.box) }, [sourceUrl, bounds.box])

  useEffect(() => {
    if (!normalizeToDimensions && !mountToWall) {
      onBoundsChange({
        maxX: bounds.box.max.x,
        maxZ: bounds.box.max.z,
        minX: bounds.box.min.x,
        minZ: bounds.box.min.z,
      })
      return
    }

    onBoundsChange({
      maxX: normalizedTransform.placementBounds.max.x,
      maxZ: normalizedTransform.placementBounds.max.z,
      minX: normalizedTransform.placementBounds.min.x,
      minZ: normalizedTransform.placementBounds.min.z,
    })
  }, [
    bounds.box.max.x,
    bounds.box.max.z,
    bounds.box.min.x,
    bounds.box.min.z,
    normalizeToDimensions,
    mountToWall,
    normalizedTransform,
    onBoundsChange,
  ])

  useEffect(() => {
    recordEngineLog(
      'model-loaded',
      `${getAssetFileName(sourceUrl)} (${modelId}) ${formatDimensions(
        normalizedTransform.size.x,
        normalizedTransform.size.y,
        normalizedTransform.size.z,
      )}`,
    )
  }, [
    modelId,
    normalizedTransform.size.x,
    normalizedTransform.size.y,
    normalizedTransform.size.z,
    sourceUrl,
  ])

  useEffect(() => {
    const object = normalizedGroupRef.current

    if (!object) {
      return undefined
    }

    return onRegisterPickTarget({
      blocksCollision,
      floorId,
      kind: 'model',
      modelId,
      object,
    })
  }, [blocksCollision, floorId, modelId, onRegisterPickTarget])

  useEffect(() => {
    let shaderFeaturesChanged=false
    scene.traverse((object) => {
      if ('castShadow' in object) {
        object.castShadow = castsShadow
      }

      object.frustumCulled = frustumCullingEnabled

      if ('receiveShadow' in object) {
        object.receiveShadow = isActive
      }

      if ('material' in object) {
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material]

        for (const material of materials) {
          if (!material) {
            continue
          }

          const materialName = 'name' in material ? String(material.name) : ''
          const objectName = 'name' in object ? String(object.name) : ''
          const isGlassMaterial = /glass/i.test(`${objectName} ${materialName}`)

          if (
            isGlassMaterial &&
            'color' in material &&
            material.color instanceof Color &&
            'opacity' in material &&
            'transparent' in material &&
            'userData' in material
          ) {
            const originalGlass = material.userData.originalGlass as
              | { color: number; opacity: number; transparent: boolean }
              | undefined

            if (!originalGlass) {
              material.userData.originalGlass = {
                color: material.color.getHex(),
                opacity: material.opacity,
                transparent: material.transparent,
              }
            }

            const glass =
              (material.userData.originalGlass as {
                color: number
                opacity: number
                transparent: boolean
              }) ?? {
                color: material.color.getHex(),
                opacity: material.opacity,
                transparent: material.transparent,
              }

            const nextTransparent=daylightEnabled?glass.transparent:true
            shaderFeaturesChanged ||= material.transparent!==nextTransparent
            if (daylightEnabled) {
              material.color.setHex(glass.color)
              material.opacity = glass.opacity
              material.transparent = glass.transparent
            } else {
              material.color.set('#020617')
              material.opacity = Math.min(glass.opacity, 0.1)
              material.transparent = true
            }

            material.needsUpdate = true
          }

          normalizeImportedPbrMaterial(material)
          if (
            !getModelMaterialOverrideId(
              materialOverrides,
              materialRegions,
              materialName,
            )
          ) {
            if (!applyWindowFrameFinish(material, pbrEnvironment.map, pbrEnvironment.intensity)) applyImportedPbrEnvironment(
              material,
              pbrEnvironment.map,
              pbrEnvironment.intensity,
            )
          }

          if ('side' in material) {
            shaderFeaturesChanged ||= material.side!==DoubleSide
            material.side = DoubleSide
          }

          if ('opacity' in material && material.opacity <= 0.001) {
            shaderFeaturesChanged ||= material.transparent
            material.opacity = 1
            material.transparent = false
          }

          if ('wireframe' in material) {
            shaderFeaturesChanged ||= material.wireframe!==wireframe
            material.wireframe = wireframe
            material.needsUpdate = true
          }
        }
      }
    })
    if(shaderFeaturesChanged){requestShaderWarmup(viewportRoot);invalidate()}
    batching?.invalidate()
  }, [
    batching,
    castsShadow,
    daylightEnabled,
    frustumCullingEnabled,
    isActive,
    materialOverrides,
    materialRegions,
    pbrEnvironment,
    scene,
    viewportRoot,
    invalidate,
    wireframe,
  ])

  return (
    <>
      {(!basicSceneDiagnostic || opaqueMaterialDiagnostic) && materialRegions?.map((region) => {
        const materialId = materialOverrides?.[region.id]
        return materialId ? (
          <ImportedModelMaterialOverride
            environmentIntensity={pbrEnvironment.intensity}
            environmentMap={pbrEnvironment.map}
            key={region.id}
            materialId={materialId}
            region={region}
            scene={scene}
            {...getModelMaterialTextureTransform(materialTextureTransforms, region.id)}
          />
        ) : null
      })}
      {isSelected && isActive ? (
        <SelectionBoundsBox
          center={[
            normalizedTransform.center.x,
            normalizedTransform.center.y,
            normalizedTransform.center.z,
          ]}
          size={[
            normalizedTransform.size.x,
            normalizedTransform.size.y,
            normalizedTransform.size.z,
          ]}
        />
      ) : null}
      <group ref={normalizedGroupRef} position={normalizedTransform.offset} scale={normalizedTransform.scale}>
        <primitive object={scene} />
        {windowLedge && <group position={[(ledgeFrame.min.x + ledgeFrame.max.x) / 2, ledgeFrame.min.y, ledgeFrame.min.z]}>
          <WindowLedge ledge={windowLedge.ledge} width={ledgeFrame.max.x - ledgeFrame.min.x} depth={ledgeFrame.max.z - ledgeFrame.min.z}
            sx={normalizedTransform.scale.x * windowLedge.sx} sy={normalizedTransform.scale.y * windowLedge.sy}
            sz={normalizedTransform.scale.z * windowLedge.sz} active={isActive} wireframe={wireframe} castsShadow={castsShadow} />
        </group>}
        {windowSills && <CatalogueWindowGlazing object={scene} depthScale={normalizedTransform.scale.z * windowSills.scale * windowSills.depthScale} />}
        {windowSills && <CatalogueWindowSills bounds={bounds.box} wallThickness={windowSills.thickness} exterior={!windowLedge}
          heightScale={normalizedTransform.scale.y * windowSills.scale}
          depthScale={normalizedTransform.scale.z * windowSills.scale * windowSills.depthScale}
          wireframe={wireframe} active={isActive} castsShadow={castsShadow} />}
      </group>
    </>
  )
}

function CameraFovController({ fov }: { fov: number }) {
  const { camera } = useThree()

  useEffect(() => {
    if ('fov' in camera) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
  }, [camera, fov])

  return null
}

function CameraViewStateController({
  navigationBounds,
  onChange,
  restoreRevision,
  restoreState,
}: {
  navigationBounds?: Box3
  onChange: (cameraState: ThreeDViewCameraState) => void
  restoreRevision: number
  restoreState: ThreeDViewCameraState
}) {
  const { camera, invalidate } = useThree()
  const lastEmittedStateRef = useRef<ThreeDViewCameraState | null>(null)
  const lastEmitTimeRef = useRef(0)

  useEffect(() => {
    camera.position.set(
      restoreState.position.x,
      restoreState.position.y,
      restoreState.position.z,
    )
    camera.quaternion.set(
      restoreState.quaternion.x,
      restoreState.quaternion.y,
      restoreState.quaternion.z,
      restoreState.quaternion.w,
    ).normalize()
    camera.updateMatrixWorld()
    lastEmittedStateRef.current = structuredClone(restoreState)
    invalidate()
  }, [camera, invalidate, restoreRevision, restoreState])

  // Walk and gamepad controls move at priority -1. Bound the resulting position
  // before rendering or recording it, including positions restored from disk.
  useFrame(({ clock, gl }) => {
    if (navigationBounds && !gl.xr.isPresenting && limitCameraPosition(camera.position, navigationBounds)) camera.updateMatrixWorld()
    if (clock.elapsedTime - lastEmitTimeRef.current < 0.1) {
      return
    }

    lastEmitTimeRef.current = clock.elapsedTime
    const nextState: ThreeDViewCameraState = {
      position: {
        x: camera.position.x,
        y: camera.position.y,
        z: camera.position.z,
      },
      quaternion: {
        w: camera.quaternion.w,
        x: camera.quaternion.x,
        y: camera.quaternion.y,
        z: camera.quaternion.z,
      },
    }
    const previousState = lastEmittedStateRef.current
    const changed = !previousState ||
      Math.abs(previousState.position.x - nextState.position.x) > 0.00001 ||
      Math.abs(previousState.position.y - nextState.position.y) > 0.00001 ||
      Math.abs(previousState.position.z - nextState.position.z) > 0.00001 ||
      Math.abs(previousState.quaternion.w - nextState.quaternion.w) > 0.000001 ||
      Math.abs(previousState.quaternion.x - nextState.quaternion.x) > 0.000001 ||
      Math.abs(previousState.quaternion.y - nextState.quaternion.y) > 0.000001 ||
      Math.abs(previousState.quaternion.z - nextState.quaternion.z) > 0.000001

    if (changed) {
      lastEmittedStateRef.current = nextState
      onChange(nextState)
    }
  }, -0.5)

  return null
}

function setIdsEqual(firstIds: ReadonlySet<string>, secondIds: ReadonlySet<string>) {
  if (firstIds.size !== secondIds.size) {
    return false
  }

  // Insertion order assigns the fixed shadow slots, even if membership matches.
  const ordered = [...secondIds]
  return [...firstIds].every((id, index) => id === ordered[index])
}

function RendererLightCapabilities({
  onLocalLightLimitChange,
}: {
  onLocalLightLimitChange: (lightLimit: number, shadowLimit: number) => void
}) {
  const { gl } = useThree()

  useEffect(() => {
    const limits = getLocalLightLimits(gl.capabilities.maxFragmentUniforms, gl.capabilities.maxTextures)
    onLocalLightLimitChange(limits.lights, limits.shadows)
  }, [gl, onLocalLightLimitChange])

  return null
}

function LocalLightBudgetController({
  enabled,
  cameraBudget,
  localLightLimit,
  localShadowLightLimit,
  onLocalLightIdsChange,
  visibleRenderedFloors,
}: {
  enabled: boolean
  cameraBudget: boolean
  localLightLimit: number
  localShadowLightLimit: number
  onLocalLightIdsChange: (lightIds: ReadonlySet<string>) => void
  visibleRenderedFloors: RenderedFloorData[]
}) {
  const lastIdsRef = useRef<ReadonlySet<string>>(new Set())
  const { camera } = useThree()
  const lastPosition = useRef(new Vector3(Infinity, Infinity, Infinity))
  const elapsed = useRef(0)
  const candidates = useMemo(() => visibleRenderedFloors.flatMap(data => getFloorLocalLightSlots(data.floor, true)
    .map(slot => ({ ...slot, floorId: data.floor.id, room: getRoomContainingPoint(data.rooms, { x: slot.position[0], y: slot.position[2] })?.signature }))), [visibleRenderedFloors])
  const update = useCallback(() => {
    const floor = [...visibleRenderedFloors].sort((a, b) => b.floor.elevation - a.floor.elevation)
      .find(data => camera.position.y >= data.floor.elevation - .05)
    const room = floor && getRoomContainingPoint(floor.rooms, { x: camera.position.x, y: camera.position.z })?.signature
    const scored = candidates.map(light => ({ ...light,
      priority: light.floorId === floor?.floor.id ? room && light.room === room ? 0 : 1 : 2,
      distanceSquared: (light.position[0] - camera.position.x) ** 2 + (light.position[1] - camera.position.y) ** 2 + (light.position[2] - camera.position.z) ** 2,
    }))
    const nextIds = enabled ? selectLocalLightIds(scored, cameraBudget, [...lastIdsRef.current], localLightLimit, localShadowLightLimit) : new Set<string>()
    lastPosition.current.copy(camera.position)

    if (!setIdsEqual(lastIdsRef.current, nextIds)) {
      lastIdsRef.current = nextIds
      onLocalLightIdsChange(nextIds)
    }
  }, [camera, cameraBudget, candidates, enabled, localLightLimit, localShadowLightLimit, onLocalLightIdsChange, visibleRenderedFloors])
  useEffect(update, [update])
  useFrame((_, delta) => {
    if (!cameraBudget) return
    elapsed.current += delta
    if (elapsed.current < .25 || lastPosition.current.distanceToSquared(camera.position) < .0625) return
    elapsed.current = 0
    update()
  }, -2)

  return null
}

function getLocalLightSlots({
  localLightIds,
  visibleRenderedFloors,
}: {
  activeFloorId: string
  localLightIds: ReadonlySet<string>
  visibleRenderedFloors: RenderedFloorData[]
}) {
  const slots: LocalLightSlot[] = []

  for (const renderedFloor of visibleRenderedFloors) {
    const floor = renderedFloor.floor

    for (const model of floor.models ?? []) {
      const modelDefinition = modelsById.get(model.modelId)

      if (
        !modelDefinition?.isLight ||
        !localLightIds.has(model.id)
      ) {
        continue
      }

      const height = model.height ?? modelDefinition.height
      const lightKind = modelDefinition.lightKind ?? 'point'
      const y = getLocalLightY(floor, height, lightKind)

      slots.push({
        enabledPower: (model.lightPower ?? modelDefinition.lightPower ?? 450) * LOCAL_LIGHT_RENDER_POWER_SCALE,
        diameter: model.lightDiameter,
        angle: lightKind === 'spot' ? getSpotlightHalfAngle(model.lightSpread, modelDefinition.lightSpread) : Math.PI / 3,
        color: model.lightColor ?? modelDefinition.lightColor ?? modelDefinition.color,
        distance: Math.max(
          0.5,
          Math.min(
            30,
            model.lightDistance ??
              modelDefinition.lightDistance ??
              DEFAULT_LOCAL_LIGHT_DISTANCE,
          ),
        ),
        falloff: Math.max(
          0.5,
          Math.min(
            2,
            model.lightFalloff ??
              modelDefinition.lightFalloff ??
              DEFAULT_LOCAL_LIGHT_FALLOFF,
          ),
        ),
        id: model.id,
        kind: lightKind,
        penumbra: lightKind === 'spot' ? 0.45 : 0.75,
        position: [model.position.x, y, model.position.y],
        power:
          (model.lightEnabled === false ? 0 : model.lightPower ?? modelDefinition.lightPower ?? 450) *
          LOCAL_LIGHT_RENDER_POWER_SCALE,
        target: [model.position.x, y - 1, model.position.y],
      })
    }
  }

  const order = new Map([...localLightIds].map((id, index) => [id, index]))
  return prioritizeEmittingLights(slots.sort((a, b) => order.get(a.id)! - order.get(b.id)!))
}

function LightShadowToggle({ control, label = 'Light shadows' }: { control: LightShadowControl; label?: string }) {
  const enabled = useSyncExternalStore(control.subscribe, control.get)
  return <label><input type="checkbox" checked={enabled} onChange={event => {
    const value = event.currentTarget.checked
    control.set(value)
    recordEngineLog('render-option-applied', `${label} -> ${value ? 'on' : 'off'}`)
  }} />{label}</label>
}

function usePooledLightShadowResources(
  lightRef: MutableRefObject<PointLight | SpotLight>, enabled: boolean, active: boolean, control: LightShadowState,
) {
  useLayoutEffect(() => {
    const update = () => setLightShadowEnabled(lightRef.current.shadow, enabled && control.get(), active)
    update()
    return control.subscribe(update)
  }, [active, enabled, lightRef, control])
  useEffect(() => {
    const shadow = lightRef.current.shadow
    return () => releaseLightShadowResources(shadow)
  }, [lightRef])
}

function useLiveLocalLight(lightRef: MutableRefObject<PointLight | SpotLight>, slot: LocalLightSlot | null,
  control: LocalLightControl, castShadow: boolean, shadowControl: LightShadowState) {
  const { scene, invalidate } = useThree()
  useLayoutEffect(() => {
    if (!slot) return
    const update = () => {
      const enabled = control.getEnabled(slot.id) ?? slot.power > 0
      const light = lightRef.current
      light.power = enabled ? slot.enabledPower ?? slot.power : 0
      setLightShadowEnabled(light.shadow, castShadow && shadowControl.get(), light.intensity > 0)
      scene.userData.liveLightRevision = (scene.userData.liveLightRevision ?? 0) + 1
      invalidate()
    }
    // React may just have committed an older slot or reassigned a pool entry.
    // Reapply the current intent before that frame is drawn.
    update()
    return control.subscribe(slot.id, update)
  }, [castShadow, control, invalidate, lightRef, scene, shadowControl, slot])
}

// Let Three synchronize each shadow camera's far plane and projection from the
// light distance. Assigning shadow-camera-far directly bypasses that update.
function PooledLocalSpotLight({
  castShadow,
  control,
  shadowControl,
  slot,
}: {
  castShadow: boolean
  control: LocalLightControl
  shadowControl: LightShadowState
  slot: LocalLightSlot | null
}) {
  const lightRef = useRef<SpotLight>(null!)
  const targetRef = useRef<Object3D>(null!)
  const isActiveSlot = !!slot && slot.power > 0
  usePooledLightShadowResources(lightRef, castShadow, isActiveSlot, shadowControl)
  useLiveLocalLight(lightRef, slot, control, castShadow, shadowControl)
  const position = slot?.position ?? ([0, -1000, 0] as [number, number, number])
  const target = slot?.target ?? ([0, -1001, 0] as [number, number, number])

  useEffect(() => {
    if (lightRef.current && targetRef.current) {
      lightRef.current.target = targetRef.current
      lightRef.current.target.updateMatrixWorld()
    }
  }, [])

  return (
    <>
      <spotLight
        ref={lightRef}
        name={slot ? `local-light:${slot.id}` : 'local-light:spare'}
        userData={{ lightDiameter: slot?.diameter ?? .06 }}
        angle={slot?.angle ?? Math.PI / 3}
        castShadow={castShadow}
        color={slot?.color ?? '#ffffff'}
        decay={slot?.falloff ?? DEFAULT_LOCAL_LIGHT_FALLOFF}
        distance={slot?.distance ?? 1}
        penumbra={slot?.penumbra ?? 0.75}
        position={position}
        power={slot ? slot.power : 0}
        shadow-bias={LOCAL_LIGHT_SHADOW_BIAS}
        shadow-camera-near={0.25}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-normalBias={LOCAL_LIGHT_SHADOW_NORMAL_BIAS}
        shadow-radius={LOCAL_LIGHT_SHADOW_RADIUS}
        visible
      />
      <object3D ref={targetRef} position={target} />
    </>
  )
}

function PooledLocalPointLight({
  castShadow,
  control,
  shadowControl,
  slot,
}: {
  castShadow: boolean
  control: LocalLightControl
  shadowControl: LightShadowState
  slot: LocalLightSlot | null
}) {
  const lightRef = useRef<PointLight>(null!)
  const isActiveSlot = !!slot && slot.power > 0
  usePooledLightShadowResources(lightRef, castShadow, isActiveSlot, shadowControl)
  useLiveLocalLight(lightRef, slot, control, castShadow, shadowControl)
  const position = slot?.position ?? ([0, -1000, 0] as [number, number, number])

  return (
    <pointLight
      ref={lightRef}
      name={slot ? `local-light:${slot.id}` : 'local-light:spare'}
      userData={{ lightDiameter: slot?.diameter ?? .06 }}
      castShadow={castShadow}
      color={slot?.color ?? '#ffffff'}
      decay={slot?.falloff ?? DEFAULT_LOCAL_LIGHT_FALLOFF}
      distance={slot?.distance ?? 1}
      position={position}
      power={slot ? slot.power : 0}
      shadow-bias={LOCAL_LIGHT_SHADOW_BIAS}
      shadow-camera-near={0.25}
      shadow-mapSize-width={1024}
      shadow-mapSize-height={1024}
      shadow-normalBias={LOCAL_LIGHT_SHADOW_NORMAL_BIAS}
      shadow-radius={LOCAL_LIGHT_SHADOW_RADIUS}
      visible
    />
  )
}

function getLocalLightPoolCapacities(visibleRenderedFloors: RenderedFloorData[], maxLights: number, maxShadowLights: number) {
  let point = 0, spot = 0
  for (const { floor } of visibleRenderedFloors) {
    const kinds = (floor.models ?? []).map(model => modelsById.get(model.modelId))
      .filter(definition => definition?.isLight)
    point = Math.min(maxLights, point + kinds.filter(definition => definition?.lightKind !== 'spot').length)
    spot = Math.min(maxLights, spot + kinds.filter(definition => definition?.lightKind === 'spot').length)
  }
  return localLightPoolCapacities(point, spot, maxLights, maxShadowLights)
}

function FixedLocalLightPool({
  activeFloorId,
  control,
  powered,
  localLightIds,
  shadowControl,
  maxLights,
  capacities,
  shadowsEnabled,
  visibleRenderedFloors,
}: {
  activeFloorId: string
  control: LocalLightControl
  powered: boolean
  localLightIds: ReadonlySet<string>
  shadowControl: LightShadowState
  maxLights: number
  capacities: ReturnType<typeof getLocalLightPoolCapacities>
  shadowsEnabled: boolean
  visibleRenderedFloors: RenderedFloorData[]
}) {
  const slots = useMemo(
    () => {
      const assigned = getLocalLightSlots({ activeFloorId, localLightIds, visibleRenderedFloors })
      return powered ? assigned : assigned.map(slot => ({ ...slot, power: 0, enabledPower: 0 }))
    },
    [
      activeFloorId,
      localLightIds,
      powered,
      visibleRenderedFloors,
    ],
  )
  const pointSlots = useMemo(
    () =>
      slots
        .filter((slot) => slot.kind === 'point')
        .slice(0, maxLights),
    [maxLights, slots],
  )
  const spotSlots = useMemo(
    () =>
      slots
        .filter((slot) => slot.kind === 'spot')
        .slice(0, maxLights),
    [maxLights, slots],
  )
  // Installed lights determine capacity, including switched-off lamps. Toggling
  // power and switching the editing floor must preserve shader light counts.
  // Empty slots have zero power, but must remain in the renderer's light list.
  const { scene, invalidate } = useThree()
  useLayoutEffect(() => {
    scene.userData.localLightSlotsRevision = (scene.userData.localLightSlotsRevision ?? 0) + 1
  }, [scene, pointSlots, spotSlots])
  useLayoutEffect(() => { requestShaderWarmup(scene); invalidate() },
    [capacities.point, capacities.spot, capacities.shadowPoint, capacities.shadowSpot, shadowsEnabled, scene, invalidate])
  const pointPoolSlots = useMemo(
    () =>
      Array.from(
        { length: capacities.point },
        (_, index) => pointSlots[index] ?? null,
      ),
    [capacities.point, pointSlots],
  )
  const spotPoolSlots = useMemo(
    () =>
      Array.from(
        { length: capacities.spot },
        (_, index) => spotSlots[index] ?? null,
      ),
    [capacities.spot, spotSlots],
  )
  // Keep shadow counts/programs stable; the toggle only changes uniforms and updates.
  const castPooledShadows = shadowsEnabled

  return (
    <>
      {pointPoolSlots.map((slot, index) => (
        <PooledLocalPointLight
          control={control}
          key={`point-${index}`}
          castShadow={castPooledShadows && index < capacities.shadowPoint}
          shadowControl={shadowControl}
          slot={slot}
        />
      ))}
      {spotPoolSlots.map((slot, index) => (
        <PooledLocalSpotLight
          control={control}
          key={`spot-${index}`}
          castShadow={castPooledShadows && index < capacities.shadowSpot}
          shadowControl={shadowControl}
          slot={slot}
        />
      ))}
    </>
  )
}

function RoomLightMaskController({
  occlusionRevision,
  occlusionBlocked,
  shadowsEnabled,
  activeRenderedFloor,
  floors,
  shadowControl,
  localLightIds,
  maxLights,
  capacities,
  visibleRenderedFloors,
  portals,
}: {
  occlusionRevision: string
  occlusionBlocked: boolean
  shadowsEnabled: boolean
  activeRenderedFloor: RenderedFloorData | null
  floors: FloorLevel[]
  shadowControl: LightShadowState
  localLightIds: ReadonlySet<string>
  maxLights: number
  capacities: ReturnType<typeof getLocalLightPoolCapacities>
  visibleRenderedFloors: RenderedFloorData[]
  portals: LightPortalPlane[]
}) {
  const { invalidate, scene } = useThree()
  const restorersRef = useRef(new Map<Material, () => void>())
  const scanElapsedRef = useRef(Infinity)
  const floorPlane = useMemo(() => visibleRenderedFloors.length
    ? getFloorsPlaneBounds(visibleRenderedFloors.map(data => data.floor)) : null, [visibleRenderedFloors])
  const maskInput = useMemo(() => {
    if (!floorPlane) return { floors: [], bounds: { minX: 0, minZ: 0, size: 1 } }
    const maskFloors = visibleRenderedFloors.map(data => {
      const rooms = data.rooms.flatMap(room => {
        const polygon = getRenderableRoomPolygon(room, data.roomSurfacePolygonsBySignature)
        return polygon ? [{ signature: room.signature, polygon }] : []
      })
      const doorways = buildDoorwayFloorPatches(data.geometryContextWalls.map(wall => ({
        ...wall, openings: wall.openings?.filter(opening => modelsById.get(opening.modelId)?.roofMount !== 'dormer'),
      })), rooms)
      return { id: data.floor.id, elevation: data.floor.elevation,
        rooms: [...rooms, ...doorways.patches.map(patch => ({ signature: patch.roomSignature, polygon: patch.outline }))] }
    })
    return { floors: maskFloors,
      bounds: { minX: floorPlane.centerX - floorPlane.size / 2, minZ: floorPlane.centerZ - floorPlane.size / 2, size: floorPlane.size } }
  }, [visibleRenderedFloors, floorPlane])
  // A moved object recreates floor descriptors without changing room polygons.
  // Rasterization is keyed to the actual mask inputs and runs off the UI thread.
  const maskKey = JSON.stringify(maskInput)
  const [mask, setMask] = useState(() => createRoomLightMask([], { minX: 0, minZ: 0, size: 1 }, 1))
  useEffect(() => {
    let worker: Worker | null = null
    const timer = window.setTimeout(() => {
      try {
        worker = new Worker(new URL('../roomLightMask.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = event => { setMask(event.data); worker?.terminate(); worker = null }
        worker.onerror = () => { worker?.terminate(); worker = null }
        worker.postMessage(JSON.parse(maskKey))
      } catch (error) { console.warn('Room lighting mask worker unavailable:', error) }
    }, 80)
    return () => { window.clearTimeout(timer); worker?.terminate() }
  }, [maskKey])
  const maskTexture = useMemo(() => createRoomLightMaskTexture(mask), [mask])
  const portalKey = JSON.stringify({ portals, bounds: maskInput.bounds })
  const portalData = useMemo(() => {
    const input = JSON.parse(portalKey) as { portals: LightPortalPlane[]; bounds: typeof maskInput.bounds }
    return createLightPortalTexture(input.portals, input.bounds, 512, mask.boundaries)
  }, [portalKey, mask])
  const boundaryTexture = portalData.edges
  const [uniforms] = useState(() => createRoomLightShaderUniforms(maskTexture, boundaryTexture, true))
  const atlasLights = useMemo(() => visibleRenderedFloors.flatMap(({ floor }) => getFloorLocalLightSlots(floor, true))
    .slice(0, INDIRECT_MAX_LOCAL_LIGHTS).map(({ id, kind, position, target, distance, angle }) => ({ id, kind, position, target, distance, angle })), [visibleRenderedFloors])
  useLocalShadowAtlas(atlasLights, occlusionRevision, occlusionBlocked, shadowControl, shadowsEnabled, uniforms.localShadowAtlas)
  const occlusionLights = useMemo(() => atlasLights.map(slot => ({ id: slot.id, position: slot.position })), [atlasLights])
  const preparedOcclusionLights = useRoomLightOcclusion(scene, occlusionRevision, occlusionBlocked || uniforms.atlasOnly === true,
    occlusionLights, boundaryTexture, uniforms, invalidate)
  useLayoutEffect(() => {
    uniforms.portals.value = portalData.texture; uniforms.portalBounds.value.copy(portalData.bounds)
    uniforms.portalEdgeRanges.value = portalData.edgeRanges
    uniforms.portalHeights.value.set(portalData.heights); uniforms.portalCount.value = portalData.count
    invalidate()
  }, [portalData, uniforms, invalidate])
  useEffect(() => () => portalData.dispose(), [portalData])
  const slots = useMemo(
    () => activeRenderedFloor
      ? getLocalLightSlots({
          activeFloorId: activeRenderedFloor.floor.id,
          localLightIds,
          visibleRenderedFloors,
        })
      : [],
    [activeRenderedFloor, localLightIds, visibleRenderedFloors],
  )

  useLayoutEffect(() => {
    const update = () => {
      const lightShadowsEnabled = shadowsEnabled && shadowControl.get()
      const floor = activeRenderedFloor?.floor
      if (resizeRoomLightShaderUniforms(uniforms, Math.max(capacities.point, capacities.spot))) {
        restorersRef.current.forEach((_, material) => { material.needsUpdate = true })
        requestShaderWarmup(scene)
      }
      uniforms.mask.value = maskTexture
      uniforms.boundariesReady.value = 1
      uniforms.floorCount.value = mask.floorHeights?.length ?? 0
      uniforms.floorHeights.value.fill(0); uniforms.floorHeights.value.set(mask.floorHeights ?? [])
      // Lamps outside the shadow budget still emit light. Geometry visibility
      // supplies their occlusion once GI is ready; room IDs cover the fallback.
      // Shadowed lamps get room ID zero to preserve light through doorways.
      uniforms.enabled.value = mask.roomIdsBySignature.size > 0 ? 1 : 0
      uniforms.maskBounds.value.set(
        mask.bounds.minX,
        mask.bounds.minZ,
        mask.bounds.size,
        mask.bounds.size,
      )
      const nextFloorElevation = floor
        ? floors
            .filter((candidate) => candidate.elevation > floor.elevation + 0.001)
            .sort((first, second) => first.elevation - second.elevation)[0]?.elevation
        : undefined
      uniforms.floorRange.value.set(
        (floor?.elevation ?? 0) - 0.08,
        nextFloorElevation !== undefined
          ? nextFloorElevation - 0.01
          : (floor?.elevation ?? 0) + (floor?.roomHeight ?? 0) + 10,
      )
      uniforms.pointRoomIds.value.fill(0)
      uniforms.spotRoomIds.value.fill(0)
      uniforms.unshadowedPointRoomIds.value.fill(0)
      uniforms.unshadowedSpotRoomIds.value.fill(0)
      uniforms.pointOcclusionIds.value.fill(-1)
      uniforms.spotOcclusionIds.value.fill(-1)
      uniforms.pointAtlasIds.value.fill(-1)
      uniforms.spotAtlasIds.value.fill(-1)

      if (floor) {
        const modelsByInstanceId = new Map(visibleRenderedFloors.flatMap(data => (data.floor.models ?? []).map(model => [model.id, { model, data }] as const)))
        const getLightRoomId = (slot: LocalLightSlot) => {
          const entry = modelsByInstanceId.get(slot.id)
          if (!entry) return 0
          const room = getRoomContainingPoint(entry.data.rooms, entry.model.position)
          return room ? mask.roomIdsBySignature.get(`${entry.data.floor.id}:${room.signature}`) ?? 0 : 0
        }
        slots.filter((slot) => slot.kind === 'point').slice(0, maxLights)
          .forEach((slot, index) => {
            uniforms.unshadowedPointRoomIds.value[index] = getLightRoomId(slot)
            uniforms.pointRoomIds.value[index] = lightShadowsEnabled && index < capacities.shadowPoint ? 0 : getLightRoomId(slot)
            uniforms.pointOcclusionIds.value[index] = preparedOcclusionLights?.findIndex(light => light.id === slot.id) ?? -1
            uniforms.pointAtlasIds.value[index] = atlasLights.findIndex(light => light.id === slot.id)
          })
        slots.filter((slot) => slot.kind === 'spot').slice(0, maxLights)
          .forEach((slot, index) => {
            uniforms.unshadowedSpotRoomIds.value[index] = getLightRoomId(slot)
            uniforms.spotRoomIds.value[index] = lightShadowsEnabled && index < capacities.shadowSpot ? 0 : getLightRoomId(slot)
            uniforms.spotOcclusionIds.value[index] = preparedOcclusionLights?.findIndex(light => light.id === slot.id) ?? -1
            uniforms.spotAtlasIds.value[index] = atlasLights.findIndex(light => light.id === slot.id)
          })
      }
      invalidate()
    }
    update()
    return shadowControl.subscribe(update)
  }, [activeRenderedFloor, atlasLights, floors, invalidate, scene, shadowControl, shadowsEnabled, mask, maskTexture, maxLights, capacities, slots, uniforms, visibleRenderedFloors, preparedOcclusionLights])

  const scanMaterials = useCallback(() => {
    let changed = false
    const live = new Set<Material>()
    scene.traverse((object) => {
      const candidate = object as Object3D & { material?: Material | Material[] }
      const materials = Array.isArray(candidate.material)
        ? candidate.material
        : candidate.material
          ? [candidate.material]
          : []
      materials.forEach((material) => {
        live.add(material)
        if (restorersRef.current.has(material) ||
          !('isMeshStandardMaterial' in material) || material.isMeshStandardMaterial !== true) return
        restorersRef.current.set(material, applyRoomLightShader(material, uniforms))
        changed = true
      })
    })
    for (const [material, restore] of restorersRef.current) {
      if (live.has(material)) continue
      restore()
      restorersRef.current.delete(material)
    }
    if (changed) { requestShaderWarmup(scene); invalidate() }
  }, [invalidate, scene, uniforms])

  useLayoutEffect(() => {
    scene.userData.prepareRoomLightMaterials = scanMaterials
    scanMaterials()
    return () => { if (scene.userData.prepareRoomLightMaterials === scanMaterials) delete scene.userData.prepareRoomLightMaterials }
  }, [maskTexture, scanMaterials, scene])

  useFrame((_, delta) => {
    scanElapsedRef.current += delta
    if (scanElapsedRef.current < 0.25) return
    scanElapsedRef.current = 0
    scanMaterials()
  })

  useEffect(() => () => maskTexture.dispose(), [maskTexture])
  useEffect(() => {
    const release = () => {
      restorersRef.current.forEach(restore => restore())
      restorersRef.current.clear()
    }
    scene.userData.releaseRoomLightMaterials = release
    return () => {
      release()
      if (scene.userData.releaseRoomLightMaterials === release) delete scene.userData.releaseRoomLightMaterials
    }
  }, [scene])

  return null
}

function FpsCounter({ onFpsChange, movingOnly = false }: { onFpsChange: (fps: number) => void; movingOnly?: boolean }) {
  const frameCountRef = useRef(0)
  const elapsedRef = useRef(0)
  const priorLiveFrames = useRef<number | undefined>(undefined)

  useFrame(({ scene }, delta) => {
    const preview = scene.userData.vxgiViewport
    const completed = preview?.live ? preview.frames : undefined
    const frames = completed === undefined ? 1 : Math.max(0, completed - (priorLiveFrames.current ?? completed))
    priorLiveFrames.current = completed
    // Preserve the last moving measurement when the menu pauses the joystick.
    // The idle animation loop is not a useful measure of rendering performance.
    if (movingOnly && !isViewportNavigating()) {
      frameCountRef.current = 0; elapsedRef.current = 0; return
    }
    frameCountRef.current += frames
    elapsedRef.current += delta

    if (elapsedRef.current < 0.35) {
      return
    }

    onFpsChange(Math.round(frameCountRef.current / elapsedRef.current))
    frameCountRef.current = 0
    elapsedRef.current = 0
  })

  return null
}

function RendererStatsSampler({
  onStatsChange,
}: {
  onStatsChange: (stats: RendererStats) => void
}) {
  const { gl } = useThree()
  const elapsedRef = useRef(0)
  const frameCountRef = useRef(0)

  useFrame((_, delta) => {
    elapsedRef.current += delta
    frameCountRef.current += 1

    if (elapsedRef.current < 0.35) {
      return
    }

    const frameCount = Math.max(1, frameCountRef.current)
    onStatsChange({
      calls: Math.round(gl.info.render.calls / frameCount),
      geometries: gl.info.memory.geometries,
      programs: gl.info.programs?.length ?? 0,
      textures: gl.info.memory.textures,
      triangles: Math.round(gl.info.render.triangles / frameCount),
    })
    gl.info.reset()
    elapsedRef.current = 0
    frameCountRef.current = 0
  })

  return null
}

function ViewerProgress({ indicatorRef, preparation }: {
  indicatorRef: { current: HTMLDivElement | null }; preparation: string | null
}) {
  useFrame(({ scene }) => {
    const indicator = indicatorRef.current
    if (!indicator) return
    const text = formatViewerStatus(formatViewportPreparationStatus(scene.userData.viewportPreparation, performance.now(), scene.userData.shaderWarmupFailure) ?? preparation, scene.userData.indirectLighting)
    if (indicator.textContent !== text) indicator.textContent = text
  })
  return null
}

function refreshEngineStatus(indicator: HTMLDivElement) {
  const activity = indicator.dataset.engineMessage === 'Engine idle' ? undefined : indicator.dataset.engineMessage
  const message = activity ?? indicator.dataset.engineDetail ?? 'Engine idle'
  if (indicator.textContent !== message) indicator.textContent = message
  indicator.classList.toggle('is-idle', !activity && /^(Engine idle|GI ready|GI off|Probe GI off|GI unavailable)/.test(message))
}

function ViewportProgress({ indicatorRef, engineRef, fastRef, preparation, raySelected, diagnostics, vxgiOwnsPreview }: {
  indicatorRef: { current: HTMLDivElement | null }; engineRef: { current: HTMLDivElement | null }
  fastRef: { current: HTMLSpanElement | null }
  preparation: string | null; raySelected: boolean; diagnostics: boolean; vxgiOwnsPreview: boolean
}) {
  useFrame(({ scene }) => {
    const indicator = indicatorRef.current
    let lightingDetail: string | undefined
    if (indicator) {
      const status = scene.userData.indirectLighting
      const path = scene.userData.pathPreview
      if (path) {
        const text = path.error ? `Path tracing unavailable · ${path.error}`
          : path.stage === 'complete' ? (path.denoiseError ? 'Path tracing complete · raw image' : 'Path tracing complete')
          : path.stage === 'rendering' ? `Path tracing · ${Math.floor(path.samples)} / ${path.targetSamples} samples`
          : path.stage === 'empty' ? 'Add geometry to preview lighting'
          : path.stage === 'denoising' ? 'Denoising path-traced view…' : 'Preparing path-traced view…'
        if (indicator.textContent !== text) indicator.textContent = text
      } else if (diagnostics) {
        const fast = scene.userData.fastGI
        const fastEnabled = fast?.options.enabled ?? false
        const fastText = formatFastGIProgress(fastEnabled, fast?.stats, fast?.weight)
        if (fastRef.current && fastRef.current.textContent !== fastText) fastRef.current.textContent = fastText
        const probeText = formatIndirectLightingProgress(status)
        const modelling = scene.userData.modellingLighting
        const modellingText = modelling?.state !== 'disabled' ? modelling?.status : undefined
        const ray = scene.userData.sixRayGI
        const rayText = ray?.state === 'ready' ? 'Ray-traced GI ready' : ray?.state === 'error' ? 'Ray-traced GI unavailable'
          : ray ? 'Updating ray-traced GI' : raySelected ? 'Ray-traced GI off' : undefined
        const lumen = scene.userData.lumenOptions?.enabled ? scene.userData.lumenGI : undefined
        const lumenText = lumen?.state === 'ready' ? 'Lumen GI ready' : lumen?.state === 'error' ? lumen.detail : lumen ? 'Updating surface cache' : undefined
        const voxel = scene.userData.vxgiViewport
        const voxelName = voxel?.live ? 'Real-time lighting' : 'VXGI'
        const voxelText = voxel?.state === 'ready' ? `${voxelName} ready · ${voxel.firstFrameMs} ms`
          : voxel?.state === 'error' ? `${voxelName} unavailable · ${voxel.detail}`
          : voxel ? `Preparing ${voxelName}…` : undefined
        const backendText = voxelText ?? lumenText ?? rayText ?? modellingText
        const text = backendText ?? (fastEnabled ? `${probeText} · ${fastText}` : probeText)
        if (indicator.textContent !== text) indicator.textContent = text
        lightingDetail = backendText ?? formatIndirectLightingEngineStatus(status)
      } else {
        const text = status?.state === 'fallback' ? 'Realistic Preview unavailable'
          : status?.state === 'ready' && !status.volumePending && !status.pendingUpdate ? 'Realistic Preview ready'
          : status?.state === 'loading' ? 'Loading saved lighting…' : 'Preparing realistic lighting…'
        if (indicator.textContent !== text) indicator.textContent = text
      }
    }
    const engine = engineRef.current
    if (engine) {
      const failure = vxgiOwnsPreview ? undefined : scene.userData.shaderWarmupFailure
      const webGLPreparation = vxgiOwnsPreview ? null : formatViewportPreparationStatus(scene.userData.viewportPreparation, performance.now(), failure)
      const detail = webGLPreparation ?? preparation ?? lightingDetail
      engine.title = failure?.message ?? ''
      if (detail === undefined) delete engine.dataset.engineDetail
      else if (engine.dataset.engineDetail !== detail) engine.dataset.engineDetail = detail
      refreshEngineStatus(engine)
    }
  })
  return null
}

const lightingPreparationLabel: Record<ViewportLightingModel, string> = {
  design: 'Preparing Design view...',
  live: 'Preparing real-time lighting...',
  vxgi: 'Preparing VXGI...',
  path: 'Preparing path-traced view...',
  existing: 'Preparing Realistic Preview...',
  modelling: 'Preparing Modelling GI...',
}

function LightingPreparationWatch({ mode, onFinished }: {
  mode: ViewportLightingModel
  onFinished: () => void
}) {
  useEffect(() => {
    if (mode !== 'modelling') return
    // Leave the view available if experimental GI keeps preparing in the background.
    const timeout = window.setTimeout(onFinished, 10_000)
    return () => window.clearTimeout(timeout)
  }, [mode, onFinished])

  useFrame(({ scene }) => {
    const data = scene.userData
    if (mode === 'vxgi' || mode === 'live') {
      const preview = data.vxgiViewport
      if (preview?.live === (mode === 'live') && (preview.state === 'ready' || preview.state === 'error')) onFinished()
      return
    }
    if (mode === 'path') {
      const preview = data.pathPreview
      if (preview?.presented || preview?.error || preview?.stage === 'empty') onFinished()
      return
    }
    if (data.shaderWarmupFailure) onFinished()
  })
  return null
}

function SceneRenderInvalidator({
  renderKey,
}: {
  renderKey: string
}) {
  const { invalidate } = useThree()

  useEffect(() => {
    let cancelled = false
    const frameIds: number[] = []
    const renderFrame = () => {
      if (cancelled) {
        return
      }

      invalidate()
    }

    // Material owners invalidate their own shader features. A geometry or
    // progress change must not dirty every furniture/wall material in the house.

    for (let index = 0; index < 8; index += 1) {
      frameIds.push(window.requestAnimationFrame(renderFrame))
    }

    return () => {
      cancelled = true
      frameIds.forEach((frameId) => window.cancelAnimationFrame(frameId))
    }
  }, [invalidate, renderKey])

  return null
}

function SceneObjectDebugProbe() {
  const { invalidate, scene } = useThree()

  useEffect(() => {
    sceneRoleVisibilityController = (role, visible) => {
      let changed = 0

      scene.traverse((object) => {
        if (object.userData.houseDesignerRole === role) {
          object.visible = visible
          changed += 1
        }
      })
      invalidate()
      return changed
    }
    sceneObjectDebugProvider = () => {
      const meshes: SceneObjectDebugEntry[] = []

      scene.traverse((object) => {
        const meshLike = object as Object3D & {
          geometry?: BufferGeometry
          material?: Material | Material[]
        }

        if (!meshLike.geometry || !meshLike.material) {
          return
        }

        const materialCount = Array.isArray(meshLike.material)
          ? meshLike.material.length
          : 1
        const positionAttribute = meshLike.geometry.getAttribute('position')

        meshes.push({
          geometryGroups: meshLike.geometry.groups.length,
          materialCount,
          name: object.name,
          positionCount:
            positionAttribute instanceof Float32BufferAttribute
              ? positionAttribute.count
              : undefined,
          renderOrder: object.renderOrder,
          role:
            typeof object.userData.houseDesignerRole === 'string'
              ? object.userData.houseDesignerRole
              : undefined,
          type: object.type,
          visible: object.visible,
        })
      })

      return {
        meshCount: meshes.length,
        visibleMeshCount: meshes.filter((mesh) => mesh.visible).length,
        wallLikeMeshes: meshes.filter(
          (mesh) =>
            mesh.role?.includes('wall') ||
            mesh.name.toLowerCase().includes('wall'),
        ),
      }
    }

    return () => {
      if (sceneObjectDebugProvider) {
        sceneObjectDebugProvider = null
      }
      if (sceneRoleVisibilityController) {
        sceneRoleVisibilityController = null
      }
    }
  }, [invalidate, scene])

  return null
}

type ShadowMapWithRender = WebGLRenderer['shadowMap'] & {
  render: (lights: Light[], scene: Object3D, camera: Camera) => void
}

function SunShadowBlockerFilter() {
  const { camera, gl, scene } = useThree()

  useEffect(() => {
    const shadowMap = gl.shadowMap as ShadowMapWithRender
    const originalRender = shadowMap.render.bind(shadowMap)
    const sunCache = new SunShadowCache()
    const cascades = rendererShadowMode === 'cascaded' ? new SunCascades(gl) : null
    const isDisplayDraw = (renderScene: Object3D, renderCamera: Camera) =>
      renderCamera === camera && (renderScene === scene || renderScene.userData.retainedViewport === true ||
        renderScene.userData.preparedLightingViewport === true) && !gl.xr.isPresenting
    const renderLights: typeof originalRender = (lights, renderScene, renderCamera) => {
      let cascadeLights: DirectionalLight[] = []
      if (shadowMap.enabled) {
        for (const light of lights) {
          if (light instanceof DirectionalLight && light.userData.houseDesignerRole === 'sun-light') {
            sunCache.update(light, renderScene, renderCamera.layers.mask, shadowMap.type)
            if (cascades && isDisplayDraw(renderScene, renderCamera)) {
              cascadeLights = cascades.prepare(renderCamera, light, renderScene, shadowMap.type)
            }
          }
        }
      }
      originalRender([...lights, ...cascadeLights], renderScene, renderCamera)
      if (cascadeLights.length) cascades?.publish()
    }

    const patchedRender: ShadowMapWithRender['render'] = (
      lights,
      renderScene,
      renderCamera,
    ) => {
      // Fullscreen effects and GI use other scenes/cameras and disable these
      // shared uniforms. Restore them for display draws even when AO requests
      // shadow reuse and the renderer's depth-map pass is skipped.
      if (shadowMap.enabled && isDisplayDraw(renderScene, renderCamera)) cascades?.publish()
      else cascades?.disable()
      // Postprocessing may temporarily hide opaque objects. Honour a request
      // to reuse shadow maps before inspecting that temporary scene state.
      if (!shadowMap.enabled || (!shadowMap.autoUpdate && !shadowMap.needsUpdate)) return
      const blockers: Object3D[] = []

      renderScene.traverse((object) => {
        if (object.userData[SUN_SHADOW_BLOCKER_USER_DATA]) {
          blockers.push(object)
        }
      })

      if (blockers.length === 0) {
        renderLights(lights, renderScene, renderCamera)
        return
      }

      const directionalLights: Light[] = []
      const otherLights: Light[] = []

      lights.forEach((light) => {
        if ('isDirectionalLight' in light && light.isDirectionalLight === true) {
          directionalLights.push(light)
        } else {
          otherLights.push(light)
        }
      })

      const originalVisibility = blockers.map((object) => object.visible)
      const setBlockerVisibility = (visible: boolean) => {
        blockers.forEach((object) => {
          object.visible = visible
        })
      }

      try {
        if (directionalLights.length > 0) {
          setBlockerVisibility(true)
          renderLights(directionalLights, renderScene, renderCamera)
        }

        if (otherLights.length > 0) {
          setBlockerVisibility(false)
          renderLights(otherLights, renderScene, renderCamera)
        }
      } finally {
        blockers.forEach((object, index) => {
          object.visible = originalVisibility[index]
        })
      }
    }

    shadowMap.render = patchedRender

    return () => {
      cascades?.dispose()
      if (shadowMap.render === patchedRender) {
        shadowMap.render = originalRender
      }
    }
  }, [camera, gl, scene])

  return null
}

function ShaderWarmup({
  active,
  blocked,
  fadeWalls,
  fadeRoofs,
  offscreen,
  composer,
  onPendingChange,
  warmupKey,
  lightingModel,
}: {
  active: boolean
  blocked: boolean
  fadeWalls: boolean
  fadeRoofs: boolean
  offscreen: boolean
  composer: MutableRefObject<EffectComposerImpl | null>
  onPendingChange: (isPending: boolean) => void
  warmupKey: string
  lightingModel: ViewportLightingModel
}) {
  const { camera, gl, invalidate, scene } = useThree()
  const environment = useContext(PbrEnvironmentContext).map
  const [lightingPrograms] = useState(() => {
    const newScope = () => ({
      retained: { current: new Set<Material>() },
      completedWarmup: { current: null as { inputs: string; revision: string; resources: string; compiledRevision: string } | null },
    })
    return { design: newScope(), existing: newScope(), modelling: newScope() }
  })
  const { retained, completedWarmup } = lightingPrograms[lightingModel === 'vxgi' || lightingModel === 'live' ? 'existing' : lightingModel === 'path' ? 'design' : lightingModel]
  const preparingResources = useRef(false)
  // Only the current scene gates presentation. Compiling hypothetical roofs
  // and every catalogue texture combination held ordinary edits behind tens
  // of unused programs. Actual environment/map features are in sceneRevision.
  const warmupInputs = `${lightingModel}:${warmupKey}:${fadeWalls}:${fadeRoofs}:${offscreen}`
  const [sceneRevision, setSceneRevision] = useState('')
  const [resourceRevision, setResourceRevision] = useState('')
  const scanGeneration = useRef(0)
  const [scanReady, setScanReady] = useState(0)
  const [preparedGeneration, setPreparedGeneration] = useState(-1)
  useEffect(() => {
    const version = ++scanGeneration.current
    if (!active || blocked) return
    let cancelled = false
    const scan = async () => {
      const generation = shaderWarmupGeneration(scene)
      const next = await prepareShaderWarmupSceneRevision(scene, () => cancelled)
      if (cancelled || next === undefined) return
      const resources = await prepareShaderWarmupResourceRevision(scene, () => cancelled)
      if (cancelled || resources === undefined) return
      // A reflection can arrive while either cooperative scan is yielding.
      // Reject mixed revisions before releasing the retained display.
      if (generation !== shaderWarmupGeneration(scene)) { scheduler.request(); return }
      const covered = completedWarmup.current?.inputs === warmupInputs &&
        shaderWarmupRevisionIsCovered(completedWarmup.current.revision, next) &&
        completedWarmup.current.resources === resources
      if (covered && !preparingResources.current && completeShaderWarmup(scene, generation)) onPendingChange(false)
      else scene.userData.shaderWarmupPending = true
      setSceneRevision(previous => previous === next ? previous : next)
      setResourceRevision(previous => previous === resources ? previous : resources)
      setPreparedGeneration(generation)
      setScanReady(version)
    }
    const scheduler = createViewportScanScheduler(scan)
    const unsubscribe = subscribeShaderWarmup(scene, scheduler.request)
    scheduler.request()
    return () => { cancelled = true; unsubscribe(); scheduler.dispose() }
  }, [active, blocked, onPendingChange, scene, warmupInputs])

  useEffect(() => () => {
    for (const { retained } of Object.values(lightingPrograms)) {
      retained.current.forEach(material => material.dispose())
      retained.current.clear()
    }
  }, [lightingPrograms])
  useEffect(() => {
    if (lightingModel !== 'design') return
    for (const mode of ['existing', 'modelling'] as const) {
      const scope = lightingPrograms[mode]
      scope.retained.current.forEach(material => material.dispose())
      scope.retained.current.clear()
      scope.completedWarmup.current = null
    }
  }, [lightingModel, lightingPrograms])

  useEffect(() => {
    if (!active || !SHADER_WARMUP_ENABLED) {
      scene.userData.shaderWarmupPending = false
      onPendingChange(false)
      return undefined
    }

    if (blocked || scanReady !== scanGeneration.current || preparedGeneration !== shaderWarmupGeneration(scene)) {
      scene.userData.shaderWarmupPending = true
      onPendingChange(true)
      return undefined
    }

    // A preparation flag can briefly change during a uniform-only edit. The
    // retained programs already cover this scene; do not restart compilation
    // or freeze its display while preparing the same resources again.
    const programsCovered = completedWarmup.current?.inputs === warmupInputs &&
      shaderWarmupRevisionIsCovered(completedWarmup.current.revision, sceneRevision)
    const previousWarmup = completedWarmup.current?.inputs === warmupInputs ? completedWarmup.current : null
    if (programsCovered && completedWarmup.current!.resources === resourceRevision) {
      if (completeShaderWarmup(scene, preparedGeneration)) onPendingChange(false)
      return undefined
    }

    if (completedWarmup.current) {
      try {
        const prepared = new Set(JSON.parse(completedWarmup.current.revision) as string[])
        const current = JSON.parse(sceneRevision || '[]') as string[]
        recordEngineLog('shader-warmup-reason', completedWarmup.current.inputs !== warmupInputs
          ? 'Renderer settings changed' : programsCovered ? 'Scene resources changed; reusing shaders'
            : `${current.filter(entry => !prepared.has(entry)).length} new material variants`)
      } catch { recordEngineLog('shader-warmup-reason', 'Shader feature format changed') }
    }

    let cancelled = false
    const profile = { startedAt: performance.now(), programsReused: programsCovered, stages: {} as Record<string, number>,
      batches: [] as { submittedMs: number; readyMs: number; objects: number; programs: number }[], cancelled: false }
    const history = (scene.userData.shaderWarmupProfile ??= []) as typeof profile[]
    history.push(profile); if (history.length > 20) history.shift()
    let stageStarted = performance.now()
    const stage = (name: string) => { profile.stages[name] = performance.now() - stageStarted; stageStarted = performance.now() }
    const activity = (message: string, completed?: number, total?: number) => {
      if (!cancelled) scene.userData.viewportPreparation = { message, startedAt: profile.startedAt, completed, total }
    }
    const clearActivity = () => {
      if (scene.userData.viewportPreparation?.startedAt === profile.startedAt) delete scene.userData.viewportPreparation
    }
    preparingResources.current = true
    let warmupTimeoutId: number | null = null
    let snapshot: ReturnType<typeof createShaderWarmupSnapshot> | null = null
    let compiling = false
    scene.userData.shaderWarmupPending = true
    onPendingChange(true)
    let compileTimeoutId: number | null = window.setTimeout(async () => {
      compileTimeoutId = null
      recordEngineLog(
        'shader-warmup-start',
        `key ${warmupKey.length} chars`,
      )
      emitEngineActivity({
        message: programsCovered ? 'Preparing updated scene resources...' : 'Compiling scene shaders...',
        minimumVisibleMs: 1200,
      })

      let completed = false
      let succeeded = false
      if (lightingModel !== 'design') {
        activity('Preparing scene lighting data...')
        while ((scene.userData.indirectScanPending || scene.userData.indirectReflectionPending) && !cancelled) await yieldToViewport()
      }
      if (cancelled) return
      stage('delayAndSceneScan')
      warmupTimeoutId = window.setTimeout(() => {
        if (cancelled || completed) {
          return
        }

        // A timer cannot make an unfinished program safe to render. Retain the
        // prepared display until the actual asynchronous compile completes.
        recordEngineLog(
          'shader-warmup-timeout',
          `${SHADER_WARMUP_TIMEOUT_MS}ms`,
        )
        emitEngineActivity({
          message: programsCovered ? 'Scene resource preparation continuing in background...' : 'Shader preparation continuing in background...',
          minimumVisibleMs: 700,
        })
      }, SHADER_WARMUP_TIMEOUT_MS)

      try {
        if (programsCovered) {
          // A moved opening or equivalent finish only needs changed buffers /
          // textures uploaded. Keep the compiled snapshot and its programs;
          // cloning every furnished room again delays the visible edit.
          activity('Uploading updated scene...')
          const ready = await prepareShaderWarmupResources(gl, scene, camera, scene, offscreen, () => cancelled)
          stage('resources')
          succeeded = ready
          if (!cancelled && ready) {
            completedWarmup.current = { ...completedWarmup.current!, resources: resourceRevision }
            recordEngineLog('shader-warmup-complete', 'Reused prepared shaders')
          }
          return
        }
        // Compile selection UI before the first click, using a detached target
        // so the prototypes cannot handle events from the live canvas.
        const handles = new TransformControlsImpl(camera, gl.domElement.ownerDocument.createElement('div'))
        const bounds = new Mesh(new BoxGeometry(), new MeshBasicMaterial({
          depthTest: false, depthWrite: false, toneMapped: false,
        }))
        const roofHighlights = [FrontSide, BackSide, DoubleSide].map(side =>
          new Mesh(bounds.geometry, new MeshBasicMaterial({ ...roofSurfaceHighlightMaterialParameters, side })))
        const designSurfaces = lightingModel === 'design' && !previousWarmup
          ? createDesignSurfaceWarmup(scene, surfaceMaterialsById.values(), environment)
          : undefined
        const disposeHelpers = () => {
          handles.dispose(); bounds.geometry.dispose(); bounds.material.dispose()
          roofHighlights.forEach(mesh => mesh.material.dispose())
          designSurfaces?.dispose()
        }
        activity('Preparing scene materials...')
        snapshot = await prepareShaderWarmupSnapshot(scene, { fadeWalls, fadeRoofs, shadows: gl.shadowMap.enabled,
          preparedRevision: previousWarmup?.revision,
          helpers: [handles, bounds, ...roofHighlights, ...(designSurfaces ? [designSurfaces.root] : [])],
          createExtraMaterials: (source, object) => {
            if (object.userData.selectionDecoration) return []
            let parent: Object3D | null = object
            while (parent && !parent.name.startsWith('model-transform-')) {
              if (parent.userData.selectionDecoration) return []
              parent = parent.parent
            }
            if (!parent) return []
            const material = createSelectionHighlightMaterial()
            updateSelectionHighlightMaterial(material, source)
            return [material]
          },
        }, () => cancelled) ?? null
        if (!snapshot) { disposeHelpers(); return }
        // Snapshot proxies share these geometries, so retain them until its
        // asynchronous compile completes and the snapshot is released.
        const disposeSnapshot = snapshot.dispose
        snapshot.dispose = () => {
          disposeSnapshot(); disposeHelpers()
        }
        const pickResources = getColorPickResources(gl)
        const prototype = snapshot.root.children.find(object => 'isMesh' in object)
        if (prototype) {
          for (const side of [FrontSide, BackSide, DoubleSide]) {
            const proxy = prototype.clone(false) as Mesh
            proxy.visible = true
            proxy.material = pickResources.material(0, side, 0)
            snapshot.root.add(proxy)
          }
        }
        stage('snapshot')
        compiling = true
        // Postprocessing renders scene materials into a linear render target,
        // which uses different shader defines from direct canvas rendering.
        const target = offscreen ? new WebGLRenderTarget(1, 1) : null
        let ready = false
        const submittedMaterials = new Set<Material>()
        try {
          ready = programsCovered || await compileShaderWarmup(gl, snapshot.root, camera, scene, { cancelled: () => cancelled,
            preparedRevision: previousWarmup?.compiledRevision, submittedMaterials,
            onProgress: (completed, total) => activity('Compiling scene shaders...', completed, total),
            compile: batch => {
              const previousTarget = gl.getRenderTarget(), previousFace = gl.getActiveCubeFace(), previousMip = gl.getActiveMipmapLevel()
              try {
                gl.setRenderTarget(target)
                const started = performance.now(), pending = gl.compileAsync(batch, camera, scene)
                const sample = { submittedMs: performance.now() - started, readyMs: 0, objects: batch.children.length, programs: gl.info.programs?.length ?? 0 }
                profile.batches.push(sample)
                return pending.then(() => { sample.readyMs = performance.now() - started })
              }
              finally { gl.setRenderTarget(previousTarget, previousFace, previousMip) }
            },
          })
        } finally {
          target?.dispose()
        }
        compiling = false
        stage('compile')
        activity('Uploading scene resources...')
        if (ready) ready = await prepareShaderWarmupResources(gl, scene, camera, scene, offscreen, () => cancelled)
        stage('resources')
        activity('Preparing scene effects...')
        if (ready && !previousWarmup && offscreen && composer.current) ready = await preparePostprocessingShaders(gl, composer.current, () => cancelled)
        stage('postprocessing')
        const preparedRevision = ready ? await prepareShaderWarmupSceneRevision(snapshot.root, () => cancelled) : undefined
        succeeded = ready
        if (!cancelled && ready && preparedRevision !== undefined) {
          const merge = (a: string | undefined, b: string) => JSON.stringify([...new Set<string>([...JSON.parse(a ?? '[]'), ...JSON.parse(b)])].sort())
          const compiledRevision = merge(previousWarmup?.compiledRevision, preparedRevision)
          if (!previousWarmup) { retained.current.forEach(material => material.dispose()); retained.current.clear() }
          for (const material of snapshot.takeCompiledMaterials(submittedMaterials)) retained.current.add(material)
          snapshot.dispose()
          snapshot = null
          completedWarmup.current = { inputs: warmupInputs, revision: merge(previousWarmup?.revision, sceneRevision), resources: resourceRevision, compiledRevision }
          recordEngineLog('shader-warmup-complete')
        }
      } catch (error) {
        const failed = failShaderWarmup(scene, preparedGeneration, error, cancelled)
        recordEngineLog(
          failed ? 'shader-warmup-failed' : 'shader-warmup-cancelled',
          error instanceof Error ? error.message : String(error),
        )
      } finally {
        clearActivity()
        if (!cancelled) preparingResources.current = false
        compiling = false
        snapshot?.dispose()
        snapshot = null
        if (warmupTimeoutId !== null) {
          window.clearTimeout(warmupTimeoutId)
          warmupTimeoutId = null
        }

        if (!completed) {
          completed = true

          if (!cancelled) {
            window.requestAnimationFrame(() => {
              if (!cancelled) {
                invalidate()
                const outcome = finishShaderWarmup(scene, preparedGeneration, succeeded, cancelled)
                if (outcome === 'obsolete') return
                if (outcome === 'retry') {
                  onPendingChange(true)
                  recordEngineLog('shader-warmup-retry', 'Lighting resources changed during preparation')
                  emitEngineActivity({ message: 'Preparing updated scene resources...', minimumVisibleMs: 700 })
                  return
                }
                if (outcome === 'failed') {
                  onPendingChange(true)
                  emitEngineActivity({ message: '3D material preparation failed; keeping the prepared view', minimumVisibleMs: 5000 })
                  return
                }
                onPendingChange(false)
                emitEngineActivity({
                  message: programsCovered ? 'Scene resources ready' : 'Scene shaders ready',
                  minimumVisibleMs: 700,
                })
              }
            })
          }
        }
      }
    }, completedWarmup.current || lightingModel === 'design' ? 0 : 350)

    return () => {
      cancelled = true
      clearActivity()
      profile.cancelled = !completedWarmup.current || !shaderWarmupRevisionIsCovered(completedWarmup.current.revision, sceneRevision)
      preparingResources.current = false

      if (compileTimeoutId !== null) {
        window.clearTimeout(compileTimeoutId)
      }

      if (warmupTimeoutId !== null) {
        window.clearTimeout(warmupTimeoutId)
      }

      // Do not dispose snapshot materials until compileAsync stops polling.
      if (!compiling) snapshot?.dispose()

      onPendingChange(false)
    }
  }, [active, blocked, scanReady, preparedGeneration, camera, composer, environment, fadeWalls, fadeRoofs, gl, invalidate, offscreen, onPendingChange, scene, sceneRevision, resourceRevision, warmupKey, warmupInputs, lightingModel, completedWarmup, retained])

  return null
}

function SceneAssetLoadTracker({
  onPendingChange,
}: {
  onPendingChange: (isPending: boolean) => void
}) {
  useEffect(() => {
    let disposed = false, active = useProgress.getState().active
    onPendingChange(active)
    // A GLTF loader starts synchronously while its model renders. Defer the
    // loading-store notification so it cannot update another React component
    // during that render; lighting still waits for the committed asset state.
    const unsubscribe = useProgress.subscribe(state => {
      if (state.active === active) return
      active = state.active
      const pending = active
      queueMicrotask(() => { if (!disposed) onPendingChange(pending) })
    })
    return () => { disposed = true; unsubscribe() }
  }, [onPendingChange])

  return null
}

function WebXRViewerButton({
  containerRef,
  onPresentingChange,
}: {
  containerRef: MutableRefObject<HTMLDivElement | null>
  onPresentingChange: (isPresenting: boolean) => void
}) {
  const { gl } = useThree()

  useEffect(() => {
    gl.xr.enabled = true
    gl.xr.setFramebufferScaleFactor(XR_FRAMEBUFFER_SCALE_FACTOR)

    const button = VRButton.createButton(gl, {
      optionalFeatures: ['bounded-floor', 'hand-tracking', 'local-floor'],
    })
    button.classList.add('webxr-enter-button')
    button.dataset.vrSupported = 'false'
    void navigator.xr?.isSessionSupported('immersive-vr').then(supported => {
      button.dataset.vrSupported = String(supported)
    }).catch(() => {})
    button.style.bottom = '18px'
    button.style.left = '50%'
    button.style.position = 'absolute'
    button.style.right = 'auto'
    button.style.transform = 'translateX(-50%)'
    button.style.zIndex = '20'

    const container = containerRef.current

    if (container) {
      container.appendChild(button)
    }

    const handleSessionStart = () => {
      gl.xr.setFoveation(XR_FOVEATION)
      onPresentingChange(true)
      emitEngineActivity({
        message: 'VR session active',
        minimumVisibleMs: 900,
      })
    }
    const handleSessionEnd = () => {
      onPresentingChange(false)
      emitEngineActivity({
        message: 'VR session ended',
        minimumVisibleMs: 900,
      })
    }

    gl.xr.addEventListener('sessionstart', handleSessionStart)
    gl.xr.addEventListener('sessionend', handleSessionEnd)

    return () => {
      gl.xr.removeEventListener('sessionstart', handleSessionStart)
      gl.xr.removeEventListener('sessionend', handleSessionEnd)
      onPresentingChange(false)
      button.remove()
    }
  }, [containerRef, gl, onPresentingChange])

  return null
}

function getVrStartPosition(floor: FloorLevel | null) {
  if (!floor || floor.walls.length === 0) {
    return {
      floorId: floor?.id ?? null,
      x: 0,
      y: floor?.elevation ?? 0,
      z: 0,
    }
  }

  const externalWalls = floor.walls.filter(
    (wall) => wall.kind === 'external',
  )
  const boundsWalls = externalWalls.length > 0 ? externalWalls : floor.walls
  const points = boundsWalls.flatMap((wall) => [wall.start, wall.end])
  const minX = Math.min(...points.map((point) => point.x))
  const maxX = Math.max(...points.map((point) => point.x))
  const minZ = Math.min(...points.map((point) => point.y))
  const maxZ = Math.max(...points.map((point) => point.y))

  return {
    floorId: floor.id,
    x: (minX + maxX) / 2,
    y: floor.elevation,
    z: (minZ + maxZ) / 2,
  }
}

function XRLocomotionControls({
  activeFloorElevation,
  initialPosition,
}: {
  activeFloorElevation: number
  initialPosition: { x: number; y: number; z: number }
}) {
  const { gl } = useThree()
  const appliedFloorElevationRef = useRef(0)
  const initialPositionAppliedRef = useRef(false)
  const queuedStepsRef = useRef(0)
  const forwardRef = useRef(new Vector3())
  const turnUpRef = useRef(new Vector3(0, 1, 0))
  const turnPivotRef = useRef(new Vector3())
  const rotatedTurnPivotRef = useRef(new Vector3())
  const previousExitButtonPressedRef = useRef(false)
  const rightStickLatchedRef = useRef(false)

  const applyActiveFloorElevation = useCallback(() => {
    const elevationDelta = activeFloorElevation - appliedFloorElevationRef.current

    if (Math.abs(elevationDelta) <= 0.000001) {
      return
    }

    const referenceSpace = gl.xr.getReferenceSpace()

    if (!referenceSpace || typeof XRRigidTransform === 'undefined') {
      return
    }

    const offsetTransform = new XRRigidTransform({
      x: 0,
      y: -elevationDelta,
      z: 0,
    })

    gl.xr.setReferenceSpace(
      referenceSpace.getOffsetReferenceSpace(offsetTransform),
    )
    appliedFloorElevationRef.current = activeFloorElevation
  }, [activeFloorElevation, gl])

  const moveViewer = useCallback(
    (distance: number) => {
      if (!gl.xr.isPresenting || Math.abs(distance) <= 0) {
        return
      }

      const referenceSpace = gl.xr.getReferenceSpace()

      if (!referenceSpace || typeof XRRigidTransform === 'undefined') {
        return
      }

      const xrCamera = gl.xr.getCamera()
      const forward = forwardRef.current

      xrCamera.getWorldDirection(forward)
      forward.y = 0

      if (forward.lengthSq() <= 0.000001) {
        return
      }

      forward.normalize().multiplyScalar(distance)

      const offsetTransform = new XRRigidTransform({
        x: -forward.x,
        y: 0,
        z: -forward.z,
      })

      gl.xr.setReferenceSpace(
        referenceSpace.getOffsetReferenceSpace(offsetTransform),
      )
    },
    [gl],
  )

  const turnViewer = useCallback(
    (angle: number) => {
      if (!gl.xr.isPresenting || Math.abs(angle) <= 0) {
        return
      }

      const referenceSpace = gl.xr.getReferenceSpace()

      if (!referenceSpace || typeof XRRigidTransform === 'undefined') {
        return
      }

      const halfAngle = angle / 2
      const pivot = gl.xr.getCamera().getWorldPosition(turnPivotRef.current)
      pivot.y = 0
      const rotatedPivot = rotatedTurnPivotRef.current
        .copy(pivot)
        .applyAxisAngle(turnUpRef.current, angle)
      gl.xr.setReferenceSpace(
        referenceSpace.getOffsetReferenceSpace(
          new XRRigidTransform(
            {
              x: pivot.x - rotatedPivot.x,
              y: 0,
              z: pivot.z - rotatedPivot.z,
            },
            {
              x: 0,
              y: Math.sin(halfAngle),
              z: 0,
              w: Math.cos(halfAngle),
            },
          ),
        ),
      )
    },
    [gl],
  )

  useEffect(() => {
    const controllers = [gl.xr.getController(0), gl.xr.getController(1)]
    const queueForwardStep = () => {
      queuedStepsRef.current += 1
    }

    controllers.forEach((controller) => {
      controller.addEventListener('selectstart', queueForwardStep)
    })

    return () => {
      controllers.forEach((controller) => {
        controller.removeEventListener('selectstart', queueForwardStep)
      })
    }
  }, [gl])

  useFrame(() => {
    if (!gl.xr.isPresenting) {
      appliedFloorElevationRef.current = 0
      initialPositionAppliedRef.current = false
      queuedStepsRef.current = 0
      previousExitButtonPressedRef.current = false
      rightStickLatchedRef.current = false
      return
    }

    if (!initialPositionAppliedRef.current) {
      const referenceSpace = gl.xr.getReferenceSpace()

      if (!referenceSpace || typeof XRRigidTransform === 'undefined') {
        return
      }

      gl.xr.setReferenceSpace(
        referenceSpace.getOffsetReferenceSpace(
          new XRRigidTransform({
            x: -initialPosition.x,
            y: -initialPosition.y,
            z: -initialPosition.z,
          }),
        ),
      )
      appliedFloorElevationRef.current = initialPosition.y
      initialPositionAppliedRef.current = true
    }

    applyActiveFloorElevation()

    if (queuedStepsRef.current > 0) {
      const steps = queuedStepsRef.current
      queuedStepsRef.current = 0
      moveViewer(XR_STEP_DISTANCE_METERS * steps)
    }

    const session = gl.xr.getSession()

    if (!session) {
      return
    }

    let rightStickX = 0
    let rightStickY = 0
    let exitButtonPressed = false

    for (const inputSource of session.inputSources) {
      const gamepad = inputSource.gamepad
      const axes = gamepad?.axes

      if (!axes || axes.length === 0) {
        if (gamepad?.buttons[XR_EXIT_BUTTON_INDEX]?.pressed) {
          exitButtonPressed = true
        }
        continue
      }

      if (gamepad?.buttons[XR_EXIT_BUTTON_INDEX]?.pressed) {
        exitButtonPressed = true
      }

      if (inputSource.handedness === 'right') {
        const xCandidates = [axes[2], axes[0]].filter(
          (axis): axis is number => typeof axis === 'number',
        )
        const yCandidates = [axes[3], axes[1]].filter(
          (axis): axis is number => typeof axis === 'number',
        )
        rightStickX = xCandidates.reduce(
          (strongest, axis) =>
            Math.abs(axis) > Math.abs(strongest) ? axis : strongest,
          0,
        )
        rightStickY = yCandidates.reduce(
          (strongest, axis) =>
            Math.abs(axis) > Math.abs(strongest) ? axis : strongest,
          0,
        )
      }
    }

    if (
      exitButtonPressed &&
      !previousExitButtonPressedRef.current
    ) {
      gl.xr.getSession()?.end().catch(() => {
        emitEngineActivity({
          message: 'Could not exit VR session',
          minimumVisibleMs: 1200,
        })
      })
    }

    previousExitButtonPressedRef.current = exitButtonPressed

    const stickMagnitude = Math.max(
      Math.abs(rightStickX),
      Math.abs(rightStickY),
    )

    if (stickMagnitude <= XR_STICK_DEADZONE) {
      rightStickLatchedRef.current = false
      return
    }

    if (rightStickLatchedRef.current) {
      return
    }

    rightStickLatchedRef.current = true

    if (Math.abs(rightStickX) > Math.abs(rightStickY)) {
      turnViewer(
        rightStickX > 0 ? XR_SNAP_TURN_RADIANS : -XR_SNAP_TURN_RADIANS,
      )
      return
    }

    moveViewer(
      rightStickY < 0 ? XR_STEP_DISTANCE_METERS : -XR_STEP_DISTANCE_METERS,
    )
  })

  return null
}

function getNextFloorAbove(activeFloor: FloorLevel | null, floors: FloorLevel[]) {
  if (!activeFloor) {
    return null
  }

  return [...floors]
    .filter((floor) => floor.elevation > activeFloor.elevation)
    .sort(
      (firstFloor, secondFloor) => firstFloor.elevation - secondFloor.elevation,
    )[0] ?? null
}

function getNextFloorBelow(activeFloor: FloorLevel | null, floors: FloorLevel[]) {
  if (!activeFloor) {
    return null
  }

  return [...floors]
    .filter((floor) => floor.elevation < activeFloor.elevation)
    .sort(
      (firstFloor, secondFloor) => secondFloor.elevation - firstFloor.elevation,
    )[0] ?? null
}

function getStairsButtonPosition(
  model: PlacedModel,
  definition: NonNullable<ReturnType<typeof modelsById.get>>,
  elevation: number,
  landing: 'lower' | 'upper',
): [number, number, number] {
  const point = getStairLandingPosition(model, definition, landing, XR_STAIRS_BUTTON_INSET_METERS)
  return [
    point.x,
    elevation + XR_STAIRS_BUTTON_HEIGHT_METERS,
    point.y,
  ]
}

function getStairsDefinition(model: PlacedModel) {
  const definition = modelsById.get(model.modelId)
  return definition?.objectType === 'stairs' ? definition : null
}

function XRStairsPushButton({
  contactSources,
  handSources,
  onPush,
  position,
}: {
  contactSources: Object3D[]
  handSources: Object3D[]
  onPush: () => void
  position: [number, number, number]
}) {
  const { gl } = useThree()
  const groupRef = useRef<Object3D>(null)
  const plungerRef = useRef<Object3D>(null)
  const isPressedRef = useRef(false)
  const cameraPositionRef = useRef(new Vector3())
  const contactPositionRef = useRef(new Vector3())
  const localContactRef = useRef(new Vector3())
  const inverseButtonMatrixRef = useRef(new Matrix4())

  useFrame(() => {
    const group = groupRef.current
    const plunger = plungerRef.current

    if (!group || !plunger || !gl.xr.isPresenting) {
      return
    }

    const cameraPosition = cameraPositionRef.current
    gl.xr.getCamera().getWorldPosition(cameraPosition)
    group.lookAt(cameraPosition.x, group.position.y, cameraPosition.z)
    group.updateWorldMatrix(true, false)
    inverseButtonMatrixRef.current.copy(group.matrixWorld).invert()

    const contacts = contactSources.flatMap((source) => {
      if (!source.visible) {
        return []
      }

      const position = new Vector3(0, 0, -0.1).applyMatrix4(source.matrixWorld)
      return [position]
    })

    handSources.forEach((hand) => {
      const fingerTip = hand.getObjectByName('index-finger-tip')

      if (fingerTip?.visible) {
        contacts.push(fingerTip.getWorldPosition(new Vector3()))
      }
    })

    let closestDepth = Number.POSITIVE_INFINITY

    contacts.forEach((contact) => {
      const localContact = localContactRef.current
        .copy(contactPositionRef.current.copy(contact))
        .applyMatrix4(inverseButtonMatrixRef.current)
      const radialDistance = Math.hypot(localContact.x, localContact.y)

      if (radialDistance <= XR_PUSH_BUTTON_CONTACT_RADIUS_METERS) {
        closestDepth = Math.min(closestDepth, Math.abs(localContact.z - 0.025))
      }
    })

    const isTouching = closestDepth <= XR_PUSH_BUTTON_PRESS_DEPTH_METERS
    plunger.position.z = isTouching ? 0.015 : 0.025

    if (isTouching && !isPressedRef.current) {
      isPressedRef.current = true
      onPush()
    } else if (
      !isTouching &&
      closestDepth > XR_PUSH_BUTTON_RELEASE_DEPTH_METERS
    ) {
      isPressedRef.current = false
    }
  })

  return (
    <group
      ref={groupRef}
      position={position}
      renderOrder={30}
      userData={{ houseDesignerRole: 'xr-stairs-floor-button' }}
    >
      <mesh>
        <boxGeometry args={[0.09, 0.08, 0.018]} />
        <meshStandardMaterial color="#263445" metalness={0.45} roughness={0.34} />
      </mesh>
      <mesh position={[0, 0, 0.011]}>
        <torusGeometry args={[0.032, 0.004, 10, 28]} />
        <meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.24} />
      </mesh>
      <mesh ref={plungerRef} position={[0, 0, 0.025]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[XR_PUSH_BUTTON_RADIUS_METERS, XR_PUSH_BUTTON_RADIUS_METERS, 0.018, 28]} />
        <meshStandardMaterial
          color="#ef4444"
          emissive="#7f1d1d"
          emissiveIntensity={0.28}
          metalness={0.2}
          roughness={0.32}
        />
      </mesh>
    </group>
  )
}

function XRControllerVisualsAndButtons({
  activeFloor,
  floors,
  onSelectFloor,
}: {
  activeFloor: FloorLevel | null
  floors: FloorLevel[]
  onSelectFloor: (floorId: string) => void
}) {
  const { gl } = useThree()
  const controllerModelFactory = useMemo(() => new XRControllerModelFactory(), [])
  const handModelFactory = useMemo(() => new XRHandModelFactory(), [])
  const controllers = useMemo(
    () => [gl.xr.getController(0), gl.xr.getController(1)],
    [gl],
  )
  const controllerGrips = useMemo(
    () => [gl.xr.getControllerGrip(0), gl.xr.getControllerGrip(1)],
    [gl],
  )
  const hands = useMemo(
    () => [gl.xr.getHand(0), gl.xr.getHand(1)],
    [gl],
  )
  const nextFloor = getNextFloorAbove(activeFloor, floors)
  const previousFloor = getNextFloorBelow(activeFloor, floors)
  const stairsButtons = useMemo(() => {
    if (!activeFloor) {
      return []
    }

    const upwardButtons = nextFloor
      ? (activeFloor.models ?? [])
          .flatMap((model) => {
            const definition = getStairsDefinition(model)
            return definition ? [{ model, definition }] : []
          })
          .map(({ model, definition }) => ({
            id: `up:${model.id}`,
            position: getStairsButtonPosition(
              model,
              definition,
              activeFloor.elevation,
              'lower',
            ),
            targetFloor: nextFloor,
          }))
      : []
    const downwardButtons = previousFloor
      ? (previousFloor.models ?? [])
          .flatMap((model) => {
            const definition = getStairsDefinition(model)
            return definition ? [{ model, definition }] : []
          })
          .map(({ model, definition }) => ({
            id: `down:${model.id}`,
            position: getStairsButtonPosition(
              model,
              definition,
              activeFloor.elevation,
              'upper',
            ),
            targetFloor: previousFloor,
          }))
      : []

    return [...upwardButtons, ...downwardButtons]
  }, [activeFloor, nextFloor, previousFloor])

  useEffect(() => {
    recordEngineLog(
      'xr-stairs-buttons',
      `activeFloor=${activeFloor?.id ?? 'none'} previousFloor=${previousFloor?.id ?? 'none'} nextFloor=${nextFloor?.id ?? 'none'} count=${stairsButtons.length}`,
    )
  }, [activeFloor?.id, nextFloor?.id, previousFloor?.id, stairsButtons.length])

  useEffect(() => {
    const controllerModels = controllerGrips.map((grip) =>
      controllerModelFactory.createControllerModel(grip),
    )
    const handModels = hands.map((hand) =>
      handModelFactory.createHandModel(hand, 'mesh'),
    )

    controllerGrips.forEach((grip, index) => {
      grip.add(controllerModels[index])
    })
    hands.forEach((hand, index) => {
      hand.add(handModels[index])
    })

    return () => {
      controllerGrips.forEach((grip, index) => {
        grip.remove(controllerModels[index])
      })
      hands.forEach((hand, index) => {
        hand.remove(handModels[index])
      })
    }
  }, [
    controllerGrips,
    controllerModelFactory,
    handModelFactory,
    hands,
  ])

  return (
    <>
      {controllers.map((controller, index) => (
        <primitive key={`controller-${index}`} object={controller} />
      ))}
      {controllerGrips.map((grip, index) => (
        <primitive key={`controller-grip-${index}`} object={grip} />
      ))}
      {hands.map((hand, index) => (
        <primitive key={`hand-${index}`} object={hand} />
      ))}
      {stairsButtons.map((button) => (
        <XRStairsPushButton
          contactSources={controllers}
          handSources={hands}
          key={button.id}
          onPush={() => {
            onSelectFloor(button.targetFloor.id)
            emitEngineActivity({
              message: `Moved to ${button.targetFloor.name}`,
              minimumVisibleMs: 1200,
            })
          }}
          position={button.position}
        />
      ))}
    </>
  )
}

function CountrysideSkybox() {
  const { camera } = useThree()
  const groupRef = useRef<Object3D>(null)
  const texture = useMemo(() => createCountrysideSkyTexture(), [])

  useEffect(
    () => () => {
      texture?.dispose()
    },
    [texture],
  )

  useFrame(() => {
    groupRef.current?.position.copy(camera.position)
  })

  if (!texture) {
    return null
  }

  return (
    <group ref={groupRef} renderOrder={-1000}>
      <mesh userData={{ houseDesignerRole: 'skybox' }}>
        <sphereGeometry args={[120, 64, 32]} />
        <meshBasicMaterial
          map={texture}
          side={BackSide}
          fog={false}
          depthWrite={false}
        />
      </mesh>
    </group>
  )
}

function LightGimbal({
  lightDirection,
  previewDirectionRef,
  onLightDirectionChange,
}: {
  lightDirection: LightDirection
  previewDirectionRef: MutableRefObject<LightDirection | null>
  onLightDirectionChange: (lightDirection: LightDirection) => void
}) {
  const controlRef = useRef<HTMLDivElement>(null)
  const pointerIdRef = useRef<number | null>(null)
  const [previewDirection, setPreviewDirection] = useState<LightDirection | null>(null)
  const displayedDirection = previewDirection ?? lightDirection
  useEffect(() => () => { previewDirectionRef.current = null }, [previewDirectionRef])
  const handlePointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const bounds = controlRef.current?.getBoundingClientRect()

    if (!bounds) {
      return
    }

    const centerX = bounds.left + bounds.width / 2
    const centerY = bounds.top + bounds.height / 2
    const dx = event.clientX - centerX
    const dy = event.clientY - centerY
    const radius = Math.max(bounds.width, bounds.height) / 2
    const distanceFromCenter = Math.min(1, Math.hypot(dx, dy) / radius)

    const direction = {
      azimuth: Math.atan2(dy, dx),
      elevation:
        SUN_MIN_ELEVATION +
        (1 - distanceFromCenter) * (SUN_MAX_ELEVATION - SUN_MIN_ELEVATION),
    }
    previewDirectionRef.current = direction
    invalidateThree()
    setPreviewDirection(direction)
  }
  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    if (pointerIdRef.current !== event.pointerId) return
    pointerIdRef.current = null
    const direction = previewDirectionRef.current
    previewDirectionRef.current = null
    setPreviewDirection(null)
    if (commit && direction) onLightDirectionChange({ ...lightDirection, ...direction })
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }
  const normalizedElevation =
    (displayedDirection.elevation - SUN_MIN_ELEVATION) /
    (SUN_MAX_ELEVATION - SUN_MIN_ELEVATION)
  const knobDistance =
    (1 - Math.min(1, Math.max(0, normalizedElevation))) *
    LIGHT_GIMBAL_KNOB_RADIUS
  const knobX = Math.cos(displayedDirection.azimuth) * knobDistance
  const knobY = Math.sin(displayedDirection.azimuth) * knobDistance

  return (
    <div className="light-gimbal" aria-label="Light direction control">
      <div
        ref={controlRef}
        className="light-gimbal-pad"
        role="slider"
        aria-label="Move light source"
        aria-valuetext={`${Math.round((displayedDirection.azimuth * 180) / Math.PI)} degrees direction, ${Math.round((displayedDirection.elevation * 180) / Math.PI)} degrees elevation`}
        title="Drag to change the sun’s direction and height"
        tabIndex={0}
        onPointerDown={(event) => {
          if (event.button !== 0 || pointerIdRef.current !== null) return
          event.preventDefault()
          pointerIdRef.current = event.pointerId
          event.currentTarget.setPointerCapture(event.pointerId)
          handlePointer(event)
        }}
        onPointerMove={(event) => {
          if (pointerIdRef.current === event.pointerId) {
            handlePointer(event)
          }
        }}
        onPointerUp={(event) => {
          if (pointerIdRef.current === event.pointerId) handlePointer(event)
          finishDrag(event, true)
        }}
        onPointerCancel={(event) => finishDrag(event, false)}
        onLostPointerCapture={(event) => finishDrag(event, true)}
      >
        <span className="light-gimbal-ring" />
        <span
          className="light-gimbal-knob"
          style={{
            transform: `translate(${knobX}px, ${knobY}px)`,
          }}
        />
      </div>
    </div>
  )
}

function isTextEntryElement(target: EventTarget | null) {
  if (
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  ) {
    return true
  }

  if (!(target instanceof HTMLInputElement)) {
    return false
  }

  return !['button', 'checkbox', 'radio', 'range'].includes(target.type)
}

function roomVisibilityStatesMatch(
  firstState: FloorVisibilityState | null,
  secondState: FloorVisibilityState,
) {
  if (
    !firstState ||
    firstState.floorId !== secondState.floorId ||
    firstState.currentRoomSignature !== secondState.currentRoomSignature ||
    firstState.visibleRoomSignatures.length !== secondState.visibleRoomSignatures.length
  ) {
    return false
  }

  return firstState.visibleRoomSignatures.every(
    (roomSignature, index) =>
      roomSignature === secondState.visibleRoomSignatures[index],
  )
}

function CameraRoomVisibilityTracker({
  activeFloor,
  enabled,
  onVisibilityChange,
  renderedFloor,
}: {
  activeFloor: FloorLevel | null
  enabled: boolean
  onVisibilityChange: (visibilityState: FloorVisibilityState) => void
  renderedFloor: RenderedFloorData | null
}) {
  const { camera } = useThree()
  const lastStateRef = useRef<FloorVisibilityState | null>(null)

  useFrame(() => {
    if (!enabled || !activeFloor || !renderedFloor) {
      return
    }

    const cameraPoint = {
      x: camera.position.x,
      y: camera.position.z,
    }
    const currentRoom = getRoomContainingPoint(renderedFloor.rooms, cameraPoint)
    const visibleRoomSignatures = [
      ...getVisibleRoomSignatures(
        currentRoom?.signature ?? null,
        renderedFloor.rooms,
        renderedFloor.roomPortals,
      ),
    ].sort()
    const nextState: FloorVisibilityState = {
      currentRoomSignature: currentRoom?.signature ?? null,
      floorId: activeFloor.id,
      visibleRoomSignatures,
    }

    if (!roomVisibilityStatesMatch(lastStateRef.current, nextState)) {
      lastStateRef.current = nextState
      onVisibilityChange(nextState)
    }
  })

  return null
}

function WalkCameraControls({
  deferRightButtonLook,
  enabled,
  headHeightEnabled,
  headHeightY,
  isTransformingRef,
  movementEnabled,
  navigationLocked,
  pickTargetsRef,
  selectedModelId,
}: {
  deferRightButtonLook: boolean
  enabled: boolean
  headHeightEnabled: boolean
  headHeightY: number
  isTransformingRef: MutableRefObject<boolean>
  movementEnabled: boolean
  navigationLocked: boolean
  pickTargetsRef: MutableRefObject<PickTarget[]>
  selectedModelId: string | null
}) {
  const { camera, gl } = useThree()
  const keysRef = useRef(new Set<string>())
  const inputTiming = useRef(new CameraInputTiming())
  const movementVectors = useRef({ forward: new Vector3(), right: new Vector3(), movement: new Vector3() })
  const isShiftPressedRef = useRef(false)
  const isLookingRef = useRef(false)
  const ignoreNextLookMoveRef = useRef(false)
  const navigationModeRef = useRef<WalkNavigationMode>('look')
  const orbitTargetRef = useRef(new Vector3())
  const orbitOffsetRef = useRef(new Vector3())
  const orbitSphericalRef = useRef(new Spherical())
  const pendingLookGestureRef = useRef<LookGesture | null>(null)

  useEffect(() => {
    if (!enabled || navigationLocked) {
      keysRef.current.clear()
      isShiftPressedRef.current = false
      isLookingRef.current = false
      ignoreNextLookMoveRef.current = false
      pendingLookGestureRef.current = null
      return
    }

    if (!movementEnabled) {
      keysRef.current.clear()
      isShiftPressedRef.current = false
    }

    const focusCanvas = () => {
      gl.domElement.focus({ preventScroll: true })
    }
    const beginLooking = (ctrlKey: boolean) => {
      if (navigationLocked || isTransformingRef.current) {
        return
      }

      focusCanvas()
      navigationModeRef.current = 'look'

      if (ctrlKey && selectedModelId) {
        const pickTarget = pickTargetsRef.current.find(
          (target) =>
            target.kind === 'model' && target.modelId === selectedModelId,
        )

        if (pickTarget) {
          pickTarget.object.updateWorldMatrix(true, false)
          pickTarget.object.getWorldPosition(orbitTargetRef.current)
          navigationModeRef.current = 'orbit'
        }
      }

      if (document.pointerLockElement !== gl.domElement) {
        gl.domElement.requestPointerLock()
      }

      pendingLookGestureRef.current = null
      isLookingRef.current = true
      ignoreNextLookMoveRef.current = true
    }
    const stopLooking = () => {
      if (document.pointerLockElement === gl.domElement) {
        document.exitPointerLock()
      }

      isLookingRef.current = false
      ignoreNextLookMoveRef.current = false
      navigationModeRef.current = 'look'
      pendingLookGestureRef.current = null
    }
    const isAltKey = (event: KeyboardEvent) =>
      event.key === 'Alt' ||
      event.code === 'AltLeft' ||
      event.code === 'AltRight'
    const isShiftKey = (event: KeyboardEvent) =>
      event.key === 'Shift' ||
      event.code === 'ShiftLeft' ||
      event.code === 'ShiftRight'
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!movementEnabled || !inputTiming.current.accepts(event.timeStamp)) {
        return
      }

      if (isTextEntryElement(event.target) || (event.target instanceof Element && event.target.closest('dialog[open]'))) {
        return
      }

      if (isAltKey(event)) {
        event.preventDefault()

        if (!event.repeat) {
          beginLooking(event.ctrlKey)
        }

        return
      }

      if (isShiftKey(event)) {
        event.preventDefault()
        isShiftPressedRef.current = true
        return
      }

      if (['KeyA', 'KeyD', 'KeyS', 'KeyW'].includes(event.code)) {
        event.preventDefault()
        markViewportNavigation()
        keysRef.current.add(event.code)
        isShiftPressedRef.current = event.shiftKey
      }
    }
    const handleKeyUp = (event: KeyboardEvent) => {
      if (!movementEnabled) {
        return
      }

      keysRef.current.delete(event.code)

      if (isAltKey(event)) {
        event.preventDefault()
        stopLooking()
        return
      }

      isShiftPressedRef.current = isShiftKey(event) ? false : event.shiftKey
    }
    const isLookPointerButton = (event: globalThis.PointerEvent) =>
      event.button === 2
    const startLooking = (event: globalThis.PointerEvent) => {
      if (
        !inputTiming.current.accepts(event.timeStamp) ||
        !isLookPointerButton(event) ||
        navigationLocked ||
        isTransformingRef.current
      ) {
        return
      }

      event.preventDefault()
      if (deferRightButtonLook) {
        pendingLookGestureRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, ctrlKey: event.ctrlKey }
        return
      }
      event.stopImmediatePropagation()
      markViewportNavigation()
      beginLooking(event.ctrlKey)
    }
    const maybeLockForLook = (event: globalThis.PointerEvent) => {
      const pendingLookGesture = pendingLookGestureRef.current

      if (
        !pendingLookGesture ||
        pendingLookGesture.pointerId !== event.pointerId ||
        navigationLocked ||
        isTransformingRef.current ||
        document.pointerLockElement === gl.domElement
      ) {
        return
      }

      if (Math.abs(event.clientX - pendingLookGesture.x) <= PICK_CLICK_TOLERANCE_PIXELS &&
        Math.abs(event.clientY - pendingLookGesture.y) <= PICK_CLICK_TOLERANCE_PIXELS) return

      event.preventDefault()
      event.stopImmediatePropagation()
      markViewportNavigation()
      beginLooking(pendingLookGesture.ctrlKey)
    }
    const updateLooking = (event: MouseEvent) => {
      if (!isLookingRef.current || document.pointerLockElement !== gl.domElement) {
        return
      }

      if (!inputTiming.current.accepts(event.timeStamp)) {
        ignoreNextLookMoveRef.current = true
        return
      }
      markViewportNavigation()

      if (ignoreNextLookMoveRef.current) {
        ignoreNextLookMoveRef.current = false
        return
      }

      if (navigationModeRef.current === 'orbit') {
        orbitOffsetRef.current.subVectors(camera.position, orbitTargetRef.current)
        orbitSphericalRef.current.setFromVector3(orbitOffsetRef.current)
        orbitSphericalRef.current.theta -= event.movementX * WALK_LOOK_SENSITIVITY
        orbitSphericalRef.current.phi = Math.max(
          0.05,
          Math.min(
            Math.PI - 0.05,
            orbitSphericalRef.current.phi -
              event.movementY * WALK_LOOK_SENSITIVITY,
          ),
        )
        orbitOffsetRef.current.setFromSpherical(orbitSphericalRef.current)
        camera.position.copy(orbitTargetRef.current).add(orbitOffsetRef.current)
        camera.lookAt(orbitTargetRef.current)
        return
      }

      applyCameraLook(camera, -event.movementX * WALK_LOOK_SENSITIVITY,
        -event.movementY * WALK_LOOK_SENSITIVITY, WALK_MAX_PITCH_RADIANS)
    }
    const handlePointerLockChange = () => {
      const isLocked = document.pointerLockElement === gl.domElement

      isLookingRef.current = isLocked
      ignoreNextLookMoveRef.current = isLocked
      focusCanvas()

      if (!isLocked) {
        isLookingRef.current = false
        ignoreNextLookMoveRef.current = false
      }
    }
    const handleBlur = () => {
      keysRef.current.clear()
      isShiftPressedRef.current = false
      stopLooking()
    }
    const handleVisibility = () => { if (document.hidden) handleBlur() }
    const handleMouseUp = () => {
      pendingLookGestureRef.current = null
      stopLooking()
    }
    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault()
    }
    const handlePointerPresence = (event: globalThis.PointerEvent) => {
      if (event.pointerType !== 'touch' && !isTextEntryElement(document.activeElement)) {
        focusCanvas()
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)
    document.addEventListener('keyup', handleKeyUp, true)
    window.addEventListener('blur', handleBlur)
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('mousemove', updateLooking)
    window.addEventListener('mouseup', handleMouseUp)
    document.addEventListener('pointerlockchange', handlePointerLockChange)
    gl.domElement.addEventListener('pointerdown', startLooking, true)
    gl.domElement.addEventListener('pointerenter', handlePointerPresence)
    gl.domElement.addEventListener('pointermove', maybeLockForLook, true)
    gl.domElement.addEventListener('pointermove', handlePointerPresence)
    gl.domElement.addEventListener('pointercancel', handleMouseUp)
    gl.domElement.addEventListener('contextmenu', handleContextMenu)

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true)
      document.removeEventListener('keyup', handleKeyUp, true)
      window.removeEventListener('blur', handleBlur)
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('mousemove', updateLooking)
      window.removeEventListener('mouseup', handleMouseUp)
      document.removeEventListener('pointerlockchange', handlePointerLockChange)
      gl.domElement.removeEventListener('pointerdown', startLooking, true)
      gl.domElement.removeEventListener('pointerenter', handlePointerPresence)
      gl.domElement.removeEventListener('pointermove', maybeLockForLook, true)
      gl.domElement.removeEventListener('pointermove', handlePointerPresence)
      gl.domElement.removeEventListener('pointercancel', handleMouseUp)
      gl.domElement.removeEventListener('contextmenu', handleContextMenu)
      keysRef.current.clear()
      isShiftPressedRef.current = false
      stopLooking()
    }
  }, [
    camera,
    deferRightButtonLook,
    enabled,
    gl.domElement,
    isTransformingRef,
    movementEnabled,
    navigationLocked,
    pickTargetsRef,
    selectedModelId,
  ])

  useFrame((_, delta) => {
    const movementDelta = inputTiming.current.frame(delta)
    if (inputTiming.current.didStall) ignoreNextLookMoveRef.current = true
    if (
      !enabled ||
      !movementEnabled ||
      navigationLocked ||
      keysRef.current.size === 0
    ) {
      return
    }

    const { forward, right, movement } = movementVectors.current
    movement.set(0, 0, 0)

    camera.getWorldDirection(forward)
    right.setFromMatrixColumn(camera.matrix, 0).normalize()

    if (headHeightEnabled) {
      forward.y = 0
      right.y = 0

      if (forward.lengthSq() > 0) {
        forward.normalize()
      }

      if (right.lengthSq() > 0) {
        right.normalize()
      }
    }

    if (keysRef.current.has('KeyW')) {
      movement.add(forward)
    }

    if (keysRef.current.has('KeyS')) {
      movement.sub(forward)
    }

    if (keysRef.current.has('KeyD')) {
      movement.add(right)
    }

    if (keysRef.current.has('KeyA')) {
      movement.sub(right)
    }

    if (movement.lengthSq() > 0) {
      markViewportNavigation()
      const speedMultiplier = isShiftPressedRef.current
        ? WALK_CAMERA_SHIFT_MULTIPLIER
        : 1

      camera.position.add(
        movement
          .normalize()
          .multiplyScalar(WALK_CAMERA_SPEED * speedMultiplier * movementDelta),
      )
    }

    if (headHeightEnabled) {
      camera.position.y = headHeightY
    }
  }, -1)

  return null
}

type PickRenderableObject = Object3D & {
  geometry?: BufferGeometry
  isMesh?: boolean
  material?: Material | Material[] | null
}

function getPickTargetPriority(target: PickTarget) {
  if (target.kind === 'surface' && target.surface.type === 'roof' &&
    (target.surface.part === 'gable' || target.surface.part === 'gable-interior')) {
    return 5
  }
  if (target.kind === 'model' || target.kind === 'roof') {
    return 4
  }

  if (target.kind === 'material-groups') {
    return 2
  }

  if (target.kind === 'room-surface-area') {
    return 0
  }

  if (
    target.surface.type === 'floor-slab-edge' ||
    target.surface.type === 'portal-floor'
  ) {
    return 3
  }

  if (
    target.surface.type === 'wall-face' ||
    target.surface.type === 'wall-surface-fragment'
  ) {
    return 2
  }

  return 1
}

function getSurfacePickKey(surface: SelectableSurface) {
  if (surface.type === 'roof') return `${surface.floorId}:roof:${surface.roofId}:${surface.part ?? 'top'}`

  if (surface.type === 'wall-face') {
    return `${surface.floorId}:wall:${surface.wallId}:${surface.side}`
  }

  if (surface.type === 'wall-surface-fragment') {
    return `${surface.floorId}:wall-fragment:${surface.wallId}:${surface.side}:${surface.fragmentId}`
  }

  if (surface.type === 'room-floor' || surface.type === 'ceiling') {
    return `${surface.floorId}:${surface.type}:${surface.roomSignature}`
  }

  if (surface.type === 'portal-floor') {
    return `${surface.floorId}:portal-floor:${surface.wallId}:${surface.openingId}`
  }

  return `${surface.floorId}:${surface.type}`
}

function getPickMaterialSide(target: PickTarget) {
  if (target.kind === 'model' || target.kind === 'roof') {
    return DoubleSide
  }

  if (target.kind === 'material-groups') {
    return DoubleSide
  }

  if (target.kind === 'room-surface-area') {
    return target.pickSide
  }

  if (target.kind === 'surface' && target.pickSide !== undefined) {
    return target.pickSide
  }

  return FrontSide
}

function collectRenderableObjects(object: Object3D) {
  const renderables: PickRenderableObject[] = []

  object.traverse((candidateObject) => {
    const renderableObject = candidateObject as PickRenderableObject

    if (renderableObject.isMesh && renderableObject.material && !isSelectionDecoration(candidateObject)) {
      renderables.push(renderableObject)
    }
  })

  return renderables
}

function materialIsVisibleInViewport(material: Material | null | undefined) {
  if (!material || !material.visible) {
    return false
  }

  if ('opacity' in material && material.opacity <= 0.001) {
    return false
  }

  return true
}

function renderableIsVisibleInViewport(object: PickRenderableObject) {
  const materials = Array.isArray(object.material)
    ? object.material
    : object.material
      ? [object.material]
      : []

  return materials.some(materialIsVisibleInViewport)
}

function objectIsVisibleInHierarchy(object: Object3D) {
  let currentObject: Object3D | null = object

  while (currentObject) {
    if (!currentObject.visible && !isBatchedModelSource(currentObject)) {
      return false
    }

    currentObject = currentObject.parent
  }

  return true
}

function createPickMaterial(colorId: number, side: Side) {
  return new RawShaderMaterial({
    depthTest: true,
    depthWrite: true,
    fragmentShader: `
      precision highp float;
      uniform vec3 pickColor;
      void main() {
        gl_FragColor = vec4(pickColor, 1.0);
      }
    `,
    side,
    toneMapped: false,
    uniforms: {
      pickColor: {
        value: new Vector3(
          ((colorId >> 16) & 255) / 255,
          ((colorId >> 8) & 255) / 255,
          (colorId & 255) / 255,
        ),
      },
    },
    vertexShader: `
      precision highp float;
      uniform mat4 modelViewMatrix;
      uniform mat4 projectionMatrix;
      attribute vec3 position;
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
  })
}

const colorPickResources = new WeakMap<WebGLRenderer, ReturnType<typeof createColorPickResources>>()
function createColorPickResources() {
  const materials = new Map<Side, RawShaderMaterial[]>()
  const target = new WebGLRenderTarget(1, 1, {
    depthBuffer: true, format: RGBAFormat, magFilter: NearestFilter,
    minFilter: NearestFilter, samples: 0, stencilBuffer: false, type: UnsignedByteType,
  })
  target.texture.name = 'ViewportColorPick'
  target.texture.colorSpace = NoColorSpace
  const hidden = new MeshDepthMaterial({ visible: false })
  return {
    target, hidden,
    material(colorId: number, side: Side, slot: number) {
      let pool = materials.get(side)
      if (!pool) materials.set(side, pool = [])
      let material = pool[slot]
      if (!material) pool[slot] = material = createPickMaterial(colorId, side)
      material.uniforms.pickColor.value.set(
        ((colorId >> 16) & 255) / 255, ((colorId >> 8) & 255) / 255, (colorId & 255) / 255,
      )
      return material
    },
    dispose() {
      materials.forEach(pool => pool.forEach(material => material.dispose()))
      materials.clear()
      hidden.dispose()
      target.dispose()
    },
  }
}
function getColorPickResources(gl: WebGLRenderer) {
  let resources = colorPickResources.get(gl)
  if (!resources) colorPickResources.set(gl, resources = createColorPickResources())
  return resources
}

function ColorPickResourceLifetime() {
  const { gl } = useThree()
  useEffect(() => () => {
    colorPickResources.get(gl)?.dispose()
    colorPickResources.delete(gl)
  }, [gl])
  return null
}

function getDebugPickColorId(colorId: number) {
  if (colorId === 0) {
    return 0
  }

  const color = new Color().setHSL(((colorId * 137) % 360) / 360, 0.78, 0.55)

  return (
    (Math.round(color.r * 255) << 16) +
    (Math.round(color.g * 255) << 8) +
    Math.round(color.b * 255)
  )
}

function downloadPngFile(dataUrl: string, filename: string) {
  const link = document.createElement('a')

  link.href = dataUrl
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  recordEngineLog('color-pick-buffer-download-requested', filename)
}

type PickRenderCamera = Camera & {
  clearViewOffset?: () => void
  setViewOffset?: (
    fullWidth: number,
    fullHeight: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => void
}

function withColorPickRender<T>({
  camera,
  debugColors = false,
  gl,
  pickTarget,
  scene,
  read,
  samplePoint,
}: {
  camera: PickRenderCamera
  debugColors?: boolean
  gl: WebGLRenderer
  pickTarget: MutableRefObject<PickTarget[]>
  read: (context: {
    renderTarget: WebGLRenderTarget
    targetByColorId: Map<number, PickTarget>
    width: number
    height: number
  }) => T
  scene: Object3D
  samplePoint?: { x: number; y: number; radiusX: number; radiusY: number }
}) {
  // The storey-sized room surface areas are deliberately broader than the
  // real room meshes. Keep them for the raycast fallback, but do not let them
  // write depth over visible objects on lower storeys in the colour pass.
  const targets = pickTarget.current
    .filter((target) => participatesInColorPick(target.kind))
    .slice(0, 0xfffffe)

  if (targets.length === 0) {
    return null
  }

  const drawingBufferSize = new Vector2()
  gl.getDrawingBufferSize(drawingBufferSize)
  const width = Math.max(1, Math.floor(drawingBufferSize.x))
  const height = Math.max(1, Math.floor(drawingBufferSize.y))
  const renderables = new Set<PickRenderableObject>()
  const selectionRoots: Array<{ object: Object3D; visible: boolean }> = []
  const originalStates: Array<{
    material?: Material | Material[] | null
    materialVisible: boolean
    object: PickRenderableObject
    renderOrder: number
    visible: boolean
    visibleInHierarchy: boolean
  }> = []
  const originalStatesByObject = new Map<
    PickRenderableObject,
    { materialVisible: boolean; visible: boolean; visibleInHierarchy: boolean }
  >()
  const targetByColorId = new Map<number, PickTarget>()
  const resources = getColorPickResources(gl)
  const renderTarget = resources.target
  renderTarget.setSize(width, height)
  const slots = new Map<Side, number>()
  const materialForColor = (colorId: number, side: Side) => {
    const slot = slots.get(side) ?? 0
    slots.set(side, slot + 1)
    return resources.material(colorId, side, slot)
  }
  const previousShadowsEnabled = gl.shadowMap.enabled
  const previousRenderTarget = gl.getRenderTarget()
  const previousClearColor = new Color()
  const previousClearAlpha = gl.getClearAlpha()
  const previousScissorTest = gl.getScissorTest()
  const previousViewport = new Vector4()
  const previousScissor = new Vector4()

  gl.getClearColor(previousClearColor)
  gl.getViewport(previousViewport)
  gl.getScissor(previousScissor)

  scene.traverse((object) => {
    const renderableObject = object as PickRenderableObject

    if (object.userData.selectionDecoration || ('isTransformControls' in object && object.isTransformControls)) {
      selectionRoots.push({ object, visible: object.visible })
    }

    if (!renderableObject.isMesh || !renderableObject.material) {
      return
    }

    renderables.add(renderableObject)
  })

  renderables.forEach((object) => {
    originalStates.push({
      material: object.material,
      materialVisible: renderableIsVisibleInViewport(object),
      object,
      renderOrder: object.renderOrder,
      visible: object.visible,
      visibleInHierarchy: objectIsVisibleInHierarchy(object),
    })
    object.visible = false
  })
  originalStates.forEach((state) => {
    originalStatesByObject.set(state.object, {
      materialVisible: state.materialVisible,
      visible: state.visible || isBatchedModelSource(state.object),
      visibleInHierarchy: state.visibleInHierarchy,
    })
  })

  let nextColorId = 1
  const surfacePickMaterials = new Map<string, Material>()
  const allocatePickMaterial = (target: PickTarget, side: Side) => {
    const colorId = nextColorId
    nextColorId += 1

    if (colorId > 0xfffffe) {
      return null
    }

    const material = materialForColor(
      debugColors ? getDebugPickColorId(colorId) : colorId,
      side,
    )

    targetByColorId.set(colorId, target)

    return material
  }
  const getSurfacePickMaterial = (surfaceTarget: PickTarget, side: Side) => {
    if (surfaceTarget.kind !== 'surface') {
      return allocatePickMaterial(surfaceTarget, side)
    }

    const key = getSurfacePickKey(surfaceTarget.surface)
    const existingMaterial = surfacePickMaterials.get(key)

    if (existingMaterial) {
      return existingMaterial
    }

    const material = allocatePickMaterial(surfaceTarget, side)

    if (material) {
      surfacePickMaterials.set(key, material)
    }

    return material
  }
  const missMaterial = materialForColor(0, DoubleSide)
  const fadedViewPickMaterial = resources.hidden

  targets.forEach((target) => {
    const renderOrder = getPickTargetPriority(target) * 100

    collectRenderableObjects(target.object).forEach((object) => {
      const originalState = originalStatesByObject.get(object)
      const shouldRender =
        originalState?.visible &&
        originalState.visibleInHierarchy &&
        (target.kind === 'surface' ||
          (target.kind === 'material-groups' && target.pickOnly) ||
          originalState.materialVisible)

      object.visible = Boolean(shouldRender)
      object.renderOrder = renderOrder

      if (!shouldRender) {
        return
      }

      if (target.kind !== 'material-groups') {
        if (isProximityFadedObject(target.object)) {
          object.material = fadedViewPickMaterial
          return
        }
        const material = allocatePickMaterial(target, getPickMaterialSide(target))

        if (material) {
          object.material = material
        }

        return
      }

      const groups = object.geometry?.groups ?? []
      const materialCount = Math.max(
        1,
        ...groups.map((group) => group.materialIndex ?? 0),
      ) + 1
      const groupMaterials = Array.from({ length: materialCount }, (_, index) => {
        const surface = target.groupTargets.get(index)

        if (!surface) {
          return missMaterial
        }

        if (isFadedWallSurface(target.object, surface)) return fadedViewPickMaterial

        return getSurfacePickMaterial(
          {
            blocksCollision: false,
            floorId: target.floorId,
            kind: 'surface',
            object: target.object,
            surface,
          },
          getPickMaterialSide(target),
        ) ?? missMaterial
      })

      object.material = groupMaterials
    })
  })

  try {
    // TransformControls updates its child visibility during gl.render(). Hiding
    // meshes alone lets handles reappear in the pick buffer and compile a new
    // shadow-disabled material variant. Hide their parent for the entire pass.
    selectionRoots.forEach(({ object }) => { object.visible = false })
    if (samplePoint) {
      scene.updateMatrixWorld(true)
      camera.updateMatrixWorld(true)
      const sampleFrustum = colorPickSampleFrustum(camera, width, height, samplePoint)
      renderables.forEach(object => {
        // Hiding a parent mesh would also hide its independently bounded children.
        // Honour explicit culling exclusions for deformed/custom geometry.
        if (object.visible && object.frustumCulled && !object.children.length &&
          !sampleFrustum.intersectsObject(object as Mesh)) object.visible = false
      })
    }
    // Picking substitutes temporary materials/visibility. It must not replace
    // a cached lighting shadow map with that temporary scene.
    gl.shadowMap.enabled = false
    gl.setRenderTarget(renderTarget)
    gl.setScissorTest(false)
    gl.setViewport(0, 0, width, height)
    if (samplePoint) {
      const minX = Math.max(0, samplePoint.x - samplePoint.radiusX)
      const minY = Math.max(0, samplePoint.y - samplePoint.radiusY)
      const maxX = Math.min(width - 1, samplePoint.x + samplePoint.radiusX)
      const maxY = Math.min(height - 1, samplePoint.y + samplePoint.radiusY)
      gl.setScissor(minX, minY, maxX - minX + 1, maxY - minY + 1)
      gl.setScissorTest(true)
    }
    gl.setClearColor(0x000000, 0)
    gl.clear()
    gl.render(scene, camera)
    return read({
      height,
      renderTarget,
      targetByColorId,
      width,
    })
  } finally {
    gl.shadowMap.enabled = previousShadowsEnabled
    gl.setRenderTarget(previousRenderTarget)
    gl.setClearColor(previousClearColor, previousClearAlpha)
    gl.setScissorTest(previousScissorTest)
    gl.setViewport(previousViewport)
    gl.setScissor(previousScissor)
    originalStates.forEach(({ material, object, renderOrder, visible }) => {
      object.material = material
      object.renderOrder = renderOrder
      object.visible = visible
    })
    selectionRoots.forEach(({ object, visible }) => { object.visible = visible })
  }
}

async function performColorPick({
  camera,
  clientX,
  clientY,
  element,
  gl,
  pickTarget,
  scene,
}: {
  camera: PickRenderCamera
  clientX: number
  clientY: number
  element: HTMLCanvasElement
  gl: WebGLRenderer
  pickTarget: MutableRefObject<PickTarget[]>
  scene: Object3D
}) {
  const bounds = element.getBoundingClientRect()

  if (bounds.width <= 0 || bounds.height <= 0) {
    return null
  }

  const bufferSize = gl.getDrawingBufferSize(new Vector2())
  const pickResult = await withColorPickRender({
    camera,
    gl,
    pickTarget,
    scene,
    samplePoint: {
      x: Math.max(0, Math.min(bufferSize.x - 1, Math.floor((clientX - bounds.left) / bounds.width * bufferSize.x))),
      y: Math.max(0, Math.min(bufferSize.y - 1, Math.floor((bounds.bottom - clientY) / bounds.height * bufferSize.y))),
      radiusX: Math.max(1, Math.ceil(PICK_COLOR_TOLERANCE_PIXELS * bufferSize.x / bounds.width)),
      radiusY: Math.max(1, Math.ceil(PICK_COLOR_TOLERANCE_PIXELS * bufferSize.y / bounds.height)),
    },
    read: async ({ height, renderTarget, targetByColorId, width }) => {
      const pixelX = Math.max(
        0,
        Math.min(
          width - 1,
          Math.floor(((clientX - bounds.left) / bounds.width) * width),
        ),
      )
      const pixelY = Math.max(
        0,
        Math.min(
          height - 1,
          Math.floor(((bounds.bottom - clientY) / bounds.height) * height),
        ),
      )
      const radiusX = Math.max(
        1,
        Math.ceil(PICK_COLOR_TOLERANCE_PIXELS * width / bounds.width),
      )
      const radiusY = Math.max(
        1,
        Math.ceil(PICK_COLOR_TOLERANCE_PIXELS * height / bounds.height),
      )
      const minX = Math.max(0, pixelX - radiusX)
      const maxX = Math.min(width - 1, pixelX + radiusX)
      const minY = Math.max(0, pixelY - radiusY)
      const maxY = Math.min(height - 1, pixelY + radiusY)
      const sampleWidth = maxX - minX + 1
      const sampleHeight = maxY - minY + 1
      const pixels = new Uint8Array(sampleWidth * sampleHeight * 4)

      await gl.readRenderTargetPixelsAsync(
        renderTarget,
        minX,
        minY,
        sampleWidth,
        sampleHeight,
        pixels,
      )

      const candidate = pickTargetFromColorBuffer({
        centerX: pixelX - minX,
        centerY: pixelY - minY,
        getPriority: getPickTargetPriority,
        height: sampleHeight,
        pixels,
        targetByColorId,
        width: sampleWidth,
      })

      return candidate ?? {
        colorId: 0,
        pixel: [0, 0, 0, 0] as [number, number, number, number],
        target: null,
      }
    },
  })

  if (!pickResult) {
    return null
  }

  const { colorId, pixel, target } = pickResult

  recordEngineLog(
    'color-pick',
    target
      ? `${colorId} -> ${target.kind}${
          target.kind === 'surface'
            ? target.surface.type === 'wall-face' ||
              target.surface.type === 'wall-surface-fragment'
              ? `:${target.surface.type}:${target.surface.wallId}:${target.surface.side}`
              : `:${target.surface.type}`
            : target.kind === 'model'
              ? `:${target.modelId}`
              : target.kind === 'roof'
                ? `:${target.roofId}`
              : ''
        }`
      : `miss color ${colorId} rgb(${pixel[0]},${pixel[1]},${pixel[2]}) targets ${pickTarget.current.length}`,
  )

  return target
}

function resolveRoomSurfaceAreaPick({
  camera,
  clientX,
  clientY,
  element,
  target,
}: {
  camera: PickRenderCamera
  clientX: number
  clientY: number
  element: HTMLCanvasElement
  target: Extract<PickTarget, { kind: 'room-surface-area' }>
}): PickTarget | null {
  const bounds = element.getBoundingClientRect()

  if (bounds.width <= 0 || bounds.height <= 0) {
    return null
  }

  const pointer = new Vector2(
    ((clientX - bounds.left) / bounds.width) * 2 - 1,
    -(((clientY - bounds.top) / bounds.height) * 2 - 1),
  )
  const raycaster = new Raycaster()

  raycaster.setFromCamera(pointer, camera)

  const [intersection] = raycaster.intersectObject(target.object, false)

  if (!intersection) {
    return null
  }

  const planPoint = {
    x: intersection.point.x,
    y: intersection.point.z,
  }
  const room = getRenderableRoomContainingPoint(
    target.rooms,
    {
      x: planPoint.x,
      y: planPoint.y,
    },
    target.roomSurfacePolygonsBySignature,
  )

  if (!room) {
    recordEngineLog(
      'room-surface-pick',
      `miss:${target.surfaceType}:${planPoint.x.toFixed(2)},${planPoint.y.toFixed(2)}`,
    )
    return null
  }

  return {
    blocksCollision: false,
    floorId: target.floorId,
    kind: 'surface',
    object: target.object,
    pickSide: target.pickSide,
    surface: {
      floorId: target.floorId,
      roomSignature: room.signature,
      type: target.surfaceType,
    },
  }
}

function performGeometryPickFallback({
  camera,
  clientX,
  clientY,
  element,
  pickTarget,
}: {
  camera: PickRenderCamera
  clientX: number
  clientY: number
  element: HTMLCanvasElement
  pickTarget: MutableRefObject<PickTarget[]>
}) {
  const bounds = element.getBoundingClientRect()

  if (bounds.width <= 0 || bounds.height <= 0) {
    return null
  }

  const pointer = new Vector2(
    ((clientX - bounds.left) / bounds.width) * 2 - 1,
    -(((clientY - bounds.top) / bounds.height) * 2 - 1),
  )
  const raycaster = new Raycaster()

  raycaster.setFromCamera(pointer, camera)
  const intersectionMatchesPickSide = (
    intersection: ReturnType<Raycaster['intersectObject']>[number],
    side: Side,
  ) => {
    if (side === DoubleSide || !intersection.face) {
      return true
    }

    const normalMatrix = new Matrix3().getNormalMatrix(
      intersection.object.matrixWorld,
    )
    const worldNormal = intersection.face.normal
      .clone()
      .applyMatrix3(normalMatrix)
      .normalize()
    const facing = raycaster.ray.direction.dot(worldNormal)

    return side === FrontSide ? facing < 0 : facing > 0
  }

  const candidates = pickTarget.current
    .flatMap((target) =>
      raycaster
        .intersectObject(target.object, true)
        .filter((intersection) =>
          intersectionMatchesPickSide(
            intersection,
            getPickMaterialSide(target),
          ) && !isProximityFadedObject(target.object) &&
          !(target.kind === 'material-groups' && (() => {
            const surface = target.groupTargets.get(intersection.face?.materialIndex ?? 0) ??
              target.resolveFallbackSurface?.(intersection.point)
            return surface && isFadedWallSurface(target.object, surface)
          })()),
        )
        .map((intersection) => ({
          intersection,
          target,
        })),
    )
    .sort((first, second) => {
      const distanceDelta = first.intersection.distance - second.intersection.distance

      if (Math.abs(distanceDelta) > 0.0001) {
        return distanceDelta
      }

      return getPickTargetPriority(second.target) - getPickTargetPriority(first.target)
    })

  for (const candidate of candidates) {
    const { target } = candidate

    if (
      target.kind === 'model' ||
      target.kind === 'roof' ||
      target.kind === 'surface'
    ) {
      recordEngineLog(
        'geometry-pick-fallback',
        target.kind === 'model'
          ? `model:${target.modelId}`
          : target.kind === 'roof'
            ? `roof:${target.roofId}`
          : `surface:${target.surface.type}`,
      )
      return target
    }

    if (target.kind === 'room-surface-area') {
      const room = getRenderableRoomContainingPoint(
        target.rooms,
        {
          x: candidate.intersection.point.x,
          y: candidate.intersection.point.z,
        },
        target.roomSurfacePolygonsBySignature,
      )

      if (!room) {
        continue
      }

      recordEngineLog(
        'geometry-pick-fallback',
        `surface:${target.surfaceType}:${room.signature}`,
      )
      return {
        blocksCollision: false,
        floorId: target.floorId,
        kind: 'surface',
        object: target.object,
        pickSide: target.pickSide,
        surface: {
          floorId: target.floorId,
          roomSignature: room.signature,
          type: target.surfaceType,
        },
      } satisfies PickTarget
    }

    const materialIndex = candidate.intersection.face?.materialIndex ?? -1
    const surface = target.groupTargets.get(materialIndex) ??
      target.resolveFallbackSurface?.(candidate.intersection.point)

    if (surface) {
      recordEngineLog(
        'geometry-pick-fallback',
        surface.type === 'wall-face'
          ? `surface:${surface.type}:${surface.wallId}:${surface.side}:mat${materialIndex}`
          : surface.type === 'wall-surface-fragment'
            ? `surface:${surface.type}:${surface.wallId}:${surface.side}:${surface.fragmentId}:mat${materialIndex}`
            : `surface:${surface.type}`,
      )
      return {
        blocksCollision: false,
        floorId: target.floorId,
        kind: 'surface',
        object: target.object,
        surface,
      } satisfies PickTarget
    }
  }

  recordEngineLog(
    'geometry-pick-fallback',
    `miss targets ${pickTarget.current.length}`,
  )

  return null
}

function downloadColorPickBuffer({
  camera,
  gl,
  onImage,
  pickTarget,
  scene,
}: {
  camera: PickRenderCamera
  gl: WebGLRenderer
  onImage?: (image: { dataUrl: string; filename: string }) => void
  pickTarget: MutableRefObject<PickTarget[]>
  scene: Object3D
}) {
  try {
    const exported = withColorPickRender({
      camera,
      debugColors: true,
      gl,
      pickTarget,
      scene,
      read: ({ height, renderTarget, width }) => {
        const pixels = new Uint8Array(width * height * 4)
        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d')

        if (!context) {
          return false
        }

        gl.readRenderTargetPixels(renderTarget, 0, 0, width, height, pixels)

        canvas.width = width
        canvas.height = height

        const imageData = context.createImageData(width, height)

        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            const sourceIndex = ((height - 1 - y) * width + x) * 4
            const targetIndex = (y * width + x) * 4

            imageData.data[targetIndex] = pixels[sourceIndex]
            imageData.data[targetIndex + 1] = pixels[sourceIndex + 1]
            imageData.data[targetIndex + 2] = pixels[sourceIndex + 2]
            imageData.data[targetIndex + 3] = 255
          }
        }

        context.putImageData(imageData, 0, 0)

        const dataUrl = canvas.toDataURL('image/png')
        const filename = `habreno-pick-buffer-${Date.now()}.png`

        window.houseDesignerLastPickPng = dataUrl
        onImage?.({ dataUrl, filename })
        downloadPngFile(dataUrl, filename)

        recordEngineLog(
          'color-pick-buffer-exported',
          `${width}x${height}, ${pickTarget.current.length} targets`,
        )

        return true
      },
    })

    if (!exported) {
      recordEngineLog('color-pick-buffer-export-failed')
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)

    console.error('[HouseDesigner] Pick PNG export failed', error)
    recordEngineLog('color-pick-buffer-export-failed', message)
  }
}

type NearbyDoor = { model: PlacedModel; design: DoorDesign; elevation: number; name: string }

function NearbyDoorControl({ doors, pickTargetsRef, onUpdateModel }: {
  doors: NearbyDoor[]
  pickTargetsRef: MutableRefObject<PickTarget[]>
  onUpdateModel: ThreeDViewProps['onUpdateModel']
}) {
  const scene = useThree(state => state.scene)
  const blocked = useMemo(() => createStairOcclusionQuery(scene), [scene])
  const anchor = useMemo(() => new Object3D(), [])
  const { eye, point, projected, ray } = useMemo(() => ({
    eye: new Vector3(), point: new Vector3(), projected: new Vector3(), ray: new Raycaster(),
  }), [])
  const [doorId, setDoorId] = useState<string | null>(null)
  const nextCheck = useRef(0)

  useFrame(({ camera, clock }) => {
    if (clock.elapsedTime < nextCheck.current) return
    nextCheck.current = clock.elapsedTime + .12
    camera.getWorldPosition(eye)
    ray.camera = camera
    ray.layers.mask = camera.layers.mask
    let nearest = 4.25 ** 2
    let nextId: string | null = null

    for (const { model, design, elevation } of doors) {
      const height = Math.min(design.height - .2, getDoorHandleHeight(design) + .18)
      point.set(model.position.x, elevation + height * (model.scale ?? 1), model.position.y)
      const distance = eye.distanceToSquared(point)
      if (distance > nearest) continue

      const target = pickTargetsRef.current.find(candidate => candidate.kind === 'model' && candidate.modelId === model.id)
      const door = target?.object
      const frame = door?.getObjectByName('door-frame')
      if (!door || !(frame instanceof Mesh)) continue
      if (!frame.geometry.boundingBox) frame.geometry.computeBoundingBox()
      const bounds = frame.geometry.boundingBox!
      const towardCamera = door.worldToLocal(point.copy(eye)).z >= 0
      const depth = towardCamera ? bounds.max.z + .045 : bounds.min.z - .045
      door.localToWorld(point.set(0, height, depth))
      projected.copy(point).project(camera)
      if (Math.abs(projected.x) > .92 || Math.abs(projected.y) > .9 || Math.abs(projected.z) > 1) continue
      ray.set(eye, projected.copy(point).sub(eye).normalize())
      if (blocked(ray, eye.distanceTo(point), object => object === door || !object.visible ||
        object.userData.selectionDecoration || isProximityFadedObject(object))) continue

      nearest = distance
      nextId = model.id
      anchor.position.copy(point)
    }
    if (doorId !== nextId) setDoorId(nextId)
  })

  const door = doors.find(({ model }) => model.id === doorId)
  if (!door) return null
  const { model, design, name } = door
  const angles = normalizeDoorAngles(model.doorLeafAngles)
  return <primitive object={anchor}>
    <Html center zIndexRange={[3, 0]}>
      <div className="nearby-door-control" role="group" aria-label={name} onPointerDown={event => event.stopPropagation()}>
        {doorControls(design).map((part, index) => {
          const close = angles[index] > 2
          const action = close ? 'Close' : 'Open'
          return <button key={index} type="button" onClick={event => {
            event.stopPropagation()
            const next = normalizeDoorAngles(model.doorLeafAngles)
            next[index] = close ? 0 : 90
            onUpdateModel(model.id, { doorLeafAngles: next })
          }}>{action} {part}</button>
        })}
      </div>
    </Html>
  </primitive>
}

function ModelPicker({
  active,
  isTransformingRef,
  onClearSelection,
  onContextMenu,
  onSelectModel,
  onSelectRoof,
  onSelectSurface,
  onTransformActiveChange,
  onUpdateModel,
  pickTargetsRef,
  wallDecoration,
}: {
  active: boolean
  isTransformingRef: MutableRefObject<boolean>
  onClearSelection: () => void
  onContextMenu?: (position: Point, modelId: string | null) => void
  onSelectModel: ThreeDViewProps['onSelectModel']
  onSelectRoof: ThreeDViewProps['onSelectRoof']
  onSelectSurface: ThreeDViewProps['onSelectSurface']
  onTransformActiveChange: (active: boolean) => void
  onUpdateModel: ThreeDViewProps['onUpdateModel']
  pickTargetsRef: MutableRefObject<PickTarget[]>
  wallDecoration?: { floor: FloorLevel; model: PlacedModel; definition: ModelDefinition }
}) {
  const { camera, gl, invalidate, scene } = useThree()
  const previewRef = useContext(ModelTransformPreviewContext)
  const pickGestureRef = useRef<(PickGesture & { button: number }) | null>(null)

  useEffect(() => {
    const element = gl.domElement
    let pickGeneration = 0
    let wallDrag: { pointerId: number; grab: { alongWall: number; height: number }; start: NonNullable<ReturnType<typeof fitWallMountedObject>>;
      update?: NonNullable<ReturnType<typeof fitWallMountedObject>> } | null = null
    const raycaster = new Raycaster()
    const pointer = new Vector2()

    const getPointerRay = (event: PointerEvent) => {
      const bounds = element.getBoundingClientRect()
      if (!bounds.width || !bounds.height || event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) return null
      pointer.set(2 * (event.clientX - bounds.left) / bounds.width - 1, 1 - 2 * (event.clientY - bounds.top) / bounds.height)
      raycaster.setFromCamera(pointer, camera)
      return raycaster.ray
    }

    const endWallDrag = (commit: boolean) => {
      const drag = wallDrag
      wallDrag = null
      if (!drag?.update || !wallDecoration) return false
      const { model } = wallDecoration
      if (element.hasPointerCapture(drag.pointerId)) element.releasePointerCapture(drag.pointerId)
      if (commit) {
        if (previewRef) previewRef.current = { modelId: model.id, updates: drag.update, committed: true }
        onUpdateModel(model.id, drag.update)
      } else if (previewRef?.current?.modelId === model.id) {
        previewRef.current = null
      }
      onTransformActiveChange(false)
      invalidate()
      return true
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (
        !active ||
        (event.button !== 0 && !(event.button === 2 && onContextMenu)) ||
        event.altKey ||
        isTransformingRef.current
      ) {
        return
      }

      pickGeneration++
      pickGestureRef.current = {
        additive: event.ctrlKey || event.metaKey,
        button: event.button,
        moved: false,
        pointerId: event.pointerId,
        shiftKey: event.shiftKey,
        x: event.clientX,
        y: event.clientY,
      }
      if (event.button !== 0 || !wallDecoration || !previewRef) return

      const { floor, model, definition } = wallDecoration
      const attachment = model.wallAttachment
      const wall = attachment && floor.walls.find(item => item.id === attachment.wallId)
      const ray = wall && getPointerRay(event)
      const faceWalls = definition.kitchenUnitDesign?.unitType === 'wall' ? floor.walls : undefined
      const hit = ray && wall && getWallFaceHit(ray, wall, floor.elevation, faceWalls)
      const mount = wall && attachment && fitWallMountedObject(definition, wall, attachment, model, floor.walls)
      if (!hit || !mount || hit.attachment.side !== mount.wallAttachment.side) return

      const object = pickTargetsRef.current.find(target => target.kind === 'model' && target.modelId === model.id)?.object
      if (!object || !raycaster.intersectObject(object, true).length) return
      const picked = performGeometryPickFallback({ camera, clientX: event.clientX, clientY: event.clientY,
        element, pickTarget: pickTargetsRef })
      if (picked?.kind !== 'model' || picked.modelId !== model.id) return

      wallDrag = { pointerId: event.pointerId, start: mount, grab: {
        alongWall: (hit.attachment.offset - mount.wallAttachment.offset) * mount.wallAttachment.side,
        height: hit.height - mount.height,
      } }
    }

    const handlePointerMove = (event: PointerEvent) => {
      const gesture = pickGestureRef.current
      if (gesture?.pointerId !== event.pointerId) return
      const tolerance = gesture.button === 2 || event.pointerType === 'touch' ? PICK_CLICK_TOLERANCE_PIXELS : 0
      if (Math.abs(event.clientX - gesture.x) > tolerance || Math.abs(event.clientY - gesture.y) > tolerance) {
        gesture.moved = true
      }

      if (!wallDrag || !wallDecoration || !previewRef || wallDrag.pointerId !== event.pointerId) return
      if (!wallDrag.update && isTransformingRef.current) {
        // The native Move arrow has already claimed this gesture.
        wallDrag = null
        return
      }
      if (!wallDrag.update && Math.max(Math.abs(event.clientX - gesture.x), Math.abs(event.clientY - gesture.y)) <= PICK_CLICK_TOLERANCE_PIXELS) return
      const ray = getPointerRay(event)
      const { floor, definition, model } = wallDecoration
      const candidate = ray && getWallMountedObjectPlacementAlongRay(ray, floor, definition, model, wallDrag.grab)
      const placement = event.ctrlKey ? candidate : resolveWallCabinetPlacement(definition, floor, modelsById, candidate, model,
        { from: wallDrag.update ?? wallDrag.start, snap: event.shiftKey ? undefined : 'both', slide: !event.shiftKey })
      if (!placement) return
      if (!wallDrag.update) {
        element.setPointerCapture(event.pointerId)
        onTransformActiveChange(true)
      }
      const { height, position, rotation, wallAttachment } = placement
      wallDrag.update = { height, position, rotation, wallAttachment }
      previewRef.current = { modelId: model.id, updates: wallDrag.update }
      invalidate()
    }
    const handlePointerCancel = () => {
      pickGeneration++
      pickGestureRef.current = null
      endWallDrag(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !wallDrag?.update) return
      event.preventDefault()
      handlePointerCancel()
    }
    const handleLostPointerCapture = (event: PointerEvent) => {
      if (wallDrag?.pointerId === event.pointerId) handlePointerCancel()
    }
    const handlePointerUp = async (event: PointerEvent) => {
      const pickGesture = pickGestureRef.current
      if (!pickGesture || pickGesture.pointerId !== event.pointerId || pickGesture.button !== event.button) return

      pickGestureRef.current = null
      if (wallDrag?.pointerId === event.pointerId && endWallDrag(true)) return
      const contextClick = pickGesture.button === 2

      if (
        !active ||
        (isTransformingRef.current && pickGesture.moved) ||
        (event.pointerType === 'touch' && pickGesture.moved) ||
        (contextClick && (pickGesture.moved || document.pointerLockElement === element))
      ) {
        return
      }

      const pointerDeltaX = event.clientX - pickGesture.x
      const pointerDeltaY = event.clientY - pickGesture.y

      if (
        Math.abs(pointerDeltaX) > PICK_CLICK_TOLERANCE_PIXELS ||
        Math.abs(pointerDeltaY) > PICK_CLICK_TOLERANCE_PIXELS
      ) {
        recordEngineLog(
          'pick-skipped',
          `pointer moved ${pointerDeltaX},${pointerDeltaY}`,
        )
        return
      }

      const generation = ++pickGeneration, targets = pickTargetsRef.current
      const colorPickedTarget = await performColorPick({
        camera,
        clientX: pickGesture.x,
        clientY: pickGesture.y,
        element,
        gl,
        pickTarget: pickTargetsRef,
        scene,
      }).catch(() => null)
      if (generation !== pickGeneration || pickTargetsRef.current !== targets || isTransformingRef.current) return
      const geometryFallback = () => performGeometryPickFallback({
        camera,
        clientX: pickGesture.x,
        clientY: pickGesture.y,
        element,
        pickTarget: pickTargetsRef,
      })
      const rawPickedTarget = colorPickedTarget ?? geometryFallback()
      let pickedTarget =
        rawPickedTarget?.kind === 'room-surface-area'
          ? resolveRoomSurfaceAreaPick({
              camera,
              clientX: pickGesture.x,
              clientY: pickGesture.y,
              element,
              target: rawPickedTarget,
            })
          : rawPickedTarget

      // Broad floor and ceiling pick meshes can be visible through an opening
      // or an unmatched wall material group. If their plan point is outside a
      // real room, keep looking along the ray instead of treating it as a miss.
      if (!pickedTarget && colorPickedTarget?.kind === 'room-surface-area') {
        pickedTarget = geometryFallback()
      }

      if (!pickedTarget) {
        emitEngineActivity({
          message: 'Pick missed',
          minimumVisibleMs: 900,
        })
        if (!contextClick) onClearSelection()
        return
      }

      if (pickedTarget.kind === 'surface') {
        const surface = pickedTarget.surface
        const selectAdjoining = event.shiftKey || Boolean(pickGesture.shiftKey)
        const selectedSurface =
          selectAdjoining && surface.type === 'wall-surface-fragment'
            ? getAdjoiningWallSurfaceSelection(surface)
            : selectAdjoining && surface.type === 'wall-face'
              ? {
                  ...surface,
                  wallFaces: surface.adjoiningWallFaces ?? [
                    { side: surface.side, wallId: surface.wallId },
                  ],
                }
            : surface

        emitEngineActivity({
          message:
            selectedSurface.type === 'wall-surface-fragment'
              ? `${selectAdjoining ? 'Shift-selected' : 'Selected'} ${selectedSurface.fragments?.length ?? 1} wall section${(selectedSurface.fragments?.length ?? 1) === 1 ? '' : 's'}`
              : selectedSurface.type === 'wall-face'
                ? `${selectAdjoining ? 'Shift-selected' : 'Selected'} ${selectedSurface.wallFaces?.length ?? 1} wall face${(selectedSurface.wallFaces?.length ?? 1) === 1 ? '' : 's'}`
                : `Picked ${selectedSurface.type}`,
          minimumVisibleMs: 1800,
        })
        if (contextClick) onSelectSurface(selectedSurface, true)
        else startTransition(() => onSelectSurface(selectedSurface))
      } else if (pickedTarget.kind === 'model') {
        emitEngineActivity({
          message: 'Picked object',
          minimumVisibleMs: 900,
        })
        onSelectModel(pickedTarget.modelId, pickedTarget.floorId, contextClick, !contextClick && pickGesture.additive)
      } else if (pickedTarget.kind === 'roof') {
        emitEngineActivity({
          message: 'Picked roof',
          minimumVisibleMs: 900,
        })
        onSelectRoof(pickedTarget.roofId, pickedTarget.floorId, contextClick)
      } else {
        emitEngineActivity({
          message: 'Pick missed',
          minimumVisibleMs: 900,
        })
        if (!contextClick) onClearSelection()
        return
      }
      if (contextClick) onContextMenu?.(
        { x: pickGesture.x, y: pickGesture.y },
        pickedTarget.kind === 'model' ? pickedTarget.modelId : null,
      )
    }

    element.addEventListener('pointerdown', handlePointerDown, true)
    element.addEventListener('pointermove', handlePointerMove, true)
    element.addEventListener('pointercancel', handlePointerCancel, true)
    element.addEventListener('pointerup', handlePointerUp, true)
    element.addEventListener('lostpointercapture', handleLostPointerCapture)
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('blur', handlePointerCancel)

    return () => {
      pickGeneration++
      endWallDrag(false)
      element.removeEventListener('pointerdown', handlePointerDown, true)
      element.removeEventListener('pointermove', handlePointerMove, true)
      element.removeEventListener('pointercancel', handlePointerCancel, true)
      element.removeEventListener('pointerup', handlePointerUp, true)
      element.removeEventListener('lostpointercapture', handleLostPointerCapture)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('blur', handlePointerCancel)
    }
  }, [
    camera,
    invalidate,
    gl.domElement,
    gl,
    scene,
    active,
    isTransformingRef,
    onClearSelection,
    onContextMenu,
    onSelectModel,
    onSelectRoof,
    onSelectSurface,
    onTransformActiveChange,
    onUpdateModel,
    pickTargetsRef,
    previewRef,
    wallDecoration,
  ])

  return null
}

function DormerWindowContent({
  castsShadow,
  daylightEnabled,
  definition,
  floorId,
  frustumCullingEnabled,
  isActive = true,
  isSelected = false,
  modelAssetVersion,
  modelId,
  onRegisterPickTarget,
  previewState,
  roof,
  roofAssignment,
  roofMaterial,
  ceilingAssignment,
  interiorWallAssignment,
  exteriorMaterialId,
  exteriorTextureTransform,
  dormerWidth,
  dormerHeight,
  stoneLedge,
  windowOpenings,
  scale = 1,
  widthScale = 1,
  depthScale = 1,
  wallBaseY,
  roomClipPlanes,
  wallJunctionSolids,
  windowDefinition,
  wireframe,
}: {
  castsShadow: boolean
  daylightEnabled: boolean
  definition: ModelDefinition
  floorId?: string
  frustumCullingEnabled: boolean
  isActive?: boolean
  isSelected?: boolean
  modelAssetVersion: number
  modelId?: string
  onRegisterPickTarget?: (target: PickTarget) => () => void
  previewState?: 'valid' | 'invalid'
  roof?: RoofStructure
  roofAssignment?: SurfaceMaterialAssignment
  roofMaterial?: SurfaceMaterialProduct
  ceilingAssignment?: SurfaceMaterialAssignment
  interiorWallAssignment?: SurfaceMaterialAssignment
  exteriorMaterialId?: string
  exteriorTextureTransform?: MaterialTextureTransform
  dormerWidth?: number
  dormerHeight?: number
  stoneLedge?: StoneLedge
  windowOpenings?: Wall['openings']
  scale?: number
  widthScale?: number
  depthScale?: number
  roomClipPlanes?: SolidPlane[]
  wallJunctionSolids?: SolidPlane[][]
  wallBaseY?: number
  windowDefinition?: ModelDefinition
  wireframe: boolean
}) {
  const groupRef = useRef<Object3D>(null!)
  const ignorePickRegistration = useCallback(() => () => undefined, [])
  const roofsVisible = useContext(RoofVisibilityContext)
  const exteriorRoofRef = useRef<Object3D>(null!)
  useProximityViewFade({ objectRef: exteriorRoofRef, eligible: roofsVisible && !previewState })
  const ceilingMaterial = ceilingAssignment ? surfaceMaterialsById.get(ceilingAssignment.materialId) : undefined
  const interiorWallMaterial = interiorWallAssignment ? surfaceMaterialsById.get(interiorWallAssignment.materialId) : undefined
  const exteriorMaterial = exteriorMaterialId ? surfaceMaterialsById.get(exteriorMaterialId) : undefined
  const exteriorAssignment: SurfaceMaterialAssignment | undefined = exteriorMaterialId ? {
    id: `${modelId}:exterior`, materialId: exteriorMaterialId,
    ...exteriorTextureTransform,
    target: { type: 'wall-face', wallId: `${modelId}:exterior`, side: 'both' },
  } : undefined
  const windowDepth = Math.max(0.06, Math.min(windowDefinition?.depth ?? 0.075, 0.14))
  const [windowBounds, setWindowBounds] = useState<{ source?: string; depth: number; maxZ: number }>()
  const onWindowBoundsChange = useCallback((bounds: ModelHorizontalBounds) => {
    setWindowBounds(current => current && current.source === windowDefinition?.sourceUrl &&
      current.depth === windowDepth && current.maxZ === bounds.maxZ ? current
      : { source: windowDefinition?.sourceUrl, depth: windowDepth, maxZ: bounds.maxZ })
  }, [windowDefinition?.sourceUrl, windowDepth])
  const windowOutwardExtent = Math.min(
    windowBounds?.source === windowDefinition?.sourceUrl && windowBounds?.depth === windowDepth
      ? windowBounds.maxZ : windowDepth,
    windowDefinition ? getWallMountedRevealDepth({ ...windowDefinition, depth: windowDepth }) : windowDepth,
  )
  const assembly = useMemo(() => createDormerStructuralAssembly({
    windowOpenings: previewState ? [] : windowOpenings,
    definition,
    hostRoof: roof,
    depthScale,
    ownerId: modelId ?? 'dormer-preview',
    wallBaseY,
    windowDefinition,
    width: dormerWidth,
    height: dormerHeight,
  }), [definition, depthScale, modelId, roof, wallBaseY, windowDefinition, dormerWidth, dormerHeight, windowOpenings, previewState])
  const width = Math.abs(assembly.walls[0].start.x) * 2
  const {
    depth,
    roofHalfWidth,
    roofRise,
    wallHeight,
    windowBottom,
    windowHeight,
    windowWidth: legacyWindowWidth,
  } = assembly
  const windowWidth = previewState ? 0 : legacyWindowWidth
  const height = wallHeight + roofRise
  const roofSlopeLength = Math.hypot(roofHalfWidth, roofRise)
  const roofAngle = Math.atan2(roofRise, roofHalfWidth)
  const roofThickness = roof ? getRoofThickness(roof) : 0.08
  const capThickness = Math.min(0.18, Math.max(0.055, roofThickness))
  const frameThickness = Math.max(0.045, width * 0.045)
  const previewColor = previewState === 'invalid' ? '#f97316' : '#38bdf8'
  const wallColor = previewState ? previewColor : definition.color
  const roofColor = previewState ? previewColor : '#374151'
  const fasciaColor = previewState ? previewColor : roof?.soffitColor ?? '#ffffff'
  const opacity = previewState ? 0.52 : isActive ? 1 : 0.24
  const transparent = Boolean(previewState) || !isActive
  const dormerRoofGeometries = useMemo(() => {
    const gridScale = [scale * widthScale, scale, scale * depthScale] as const
    return createDormerGeometries(assembly, depthScale, roomClipPlanes, wallJunctionSolids,
      [exteriorMaterial ? undefined : gridScale, interiorWallMaterial ? undefined : gridScale])
  }, [assembly, depthScale, roomClipPlanes, wallJunctionSolids, scale, widthScale, exteriorMaterial, interiorWallMaterial])
  useEffect(() => () => {
    Object.values(dormerRoofGeometries).forEach(geometry => geometry.dispose())
  }, [dormerRoofGeometries])

  useEffect(() => {
    if (!onRegisterPickTarget || !floorId || !modelId || !groupRef.current) {
      return undefined
    }
    return onRegisterPickTarget({
      blocksCollision: false,
      floorId,
      kind: 'model',
      modelId,
      object: groupRef.current,
    })
  }, [floorId, modelId, onRegisterPickTarget])

  const material = (color: string, extraOpacity = 1) => (
    <meshStandardMaterial
      color={color}
      opacity={opacity * extraOpacity}
      roughness={color === '#7dd3fc' ? 0.18 : 0.7}
      metalness={color === '#7dd3fc' ? 0.08 : 0}
      transparent={transparent || extraOpacity < 1}
      wireframe={wireframe}
    />
  )
  const roofSurfaceMaterial = () =>
    !previewState && roofAssignment && roofMaterial ? (
      <SurfaceMeshStandardMaterial
        assignment={roofAssignment}
        material={roofMaterial}
        shadowSide={DoubleSide}
        side={DoubleSide}
        textureQuality="pbr"
        wireframe={wireframe}
      />
    ) : material(roofColor)
  const fallbackGlass = useMemo(() => doubleGlazingGeometry(windowWidth, windowHeight).scale(1, 1, 1 / (scale * depthScale)),
    [windowWidth, windowHeight, scale, depthScale])
  useEffect(() => () => fallbackGlass.dispose(), [fallbackGlass])
  const fallbackWindow = (
    <group position={[0, 0, -0.075 / 2]}>
      {stoneLedge && windowWidth > 0 && <group position={[0, -frameThickness / 2, -.0375]}>
        <WindowLedge ledge={stoneLedge} width={windowWidth + frameThickness} depth={.075}
          sx={scale} sy={scale} sz={scale * depthScale} active={isActive} wireframe={wireframe} castsShadow={castsShadow} />
      </group>}
      <mesh position={[0, windowHeight / 2, 0]}>
        <primitive object={fallbackGlass} attach="geometry" />
        {material(previewState ? previewColor : '#7dd3fc', previewState ? 0.47 : 0.43)}
      </mesh>
      {[-1, 1].map((side) => (
        <mesh
          key={`window-side-${side}`}
          castShadow={castsShadow}
          position={[side * windowWidth / 2, windowHeight / 2, 0]}
        >
          <boxGeometry args={[frameThickness, windowHeight + frameThickness, 0.075]} />
          {material(previewState ? previewColor : '#f8fafc')}
        </mesh>
      ))}
      {[0, windowHeight].map((y) => (
        <mesh key={`window-horizontal-${y}`} castShadow={castsShadow} position={[0, y, 0]}>
          <boxGeometry args={[windowWidth + frameThickness, frameThickness, 0.075]} />
          {material(previewState ? previewColor : '#f8fafc')}
        </mesh>
      ))}
      {windowWidth > 0 && (!windowDefinition || isBundledWindow(windowDefinition)) && <CatalogueWindowSills
        exterior={!stoneLedge}
        bounds={new Box3(new Vector3(-(windowWidth + frameThickness) / 2, -frameThickness / 2, -.0375),
          new Vector3((windowWidth + frameThickness) / 2, windowHeight + frameThickness / 2, .0375))}
        wallThickness={assembly.walls[0].thickness * scale * depthScale} heightScale={scale} depthScale={scale * depthScale}
        wireframe={wireframe} active={isActive} castsShadow={castsShadow} />}
    </group>
  )

  return (
    <group ref={groupRef}>
      {isSelected ? (
        <SelectionBoundsBox
          center={[0, height / 2, -depth / 2]}
          size={[width * 1.16, height, depth * 1.08]}
        />
      ) : null}
      {previewState ? (
        <>
          <mesh castShadow={castsShadow}
            position={[-(windowWidth + width) / 4, wallHeight / 2, -0.035]}>
            <boxGeometry args={[(width - windowWidth) / 2, wallHeight, 0.1]} />
            {material(wallColor)}
          </mesh>
          <mesh castShadow={castsShadow}
            position={[(windowWidth + width) / 4, wallHeight / 2, -0.035]}>
            <boxGeometry args={[(width - windowWidth) / 2, wallHeight, 0.1]} />
            {material(wallColor)}
          </mesh>
          <mesh castShadow={castsShadow} position={[0, windowBottom / 2, -0.035]}>
            <boxGeometry args={[windowWidth, windowBottom, 0.1]} />
            {material(wallColor)}
          </mesh>
          <mesh castShadow={castsShadow}
            position={[0, windowBottom + windowHeight + (wallHeight - windowBottom - windowHeight) / 2, -0.035]}>
            <boxGeometry args={[windowWidth, wallHeight - windowBottom - windowHeight, 0.1]} />
            {material(wallColor)}
          </mesh>
          {[-1, 1].map((side) => (
            <mesh key={`preview-cheek-${side}`} castShadow={castsShadow}
              position={[side * (width / 2 - 0.045), wallHeight / 2, -depth / 2]}>
              <boxGeometry args={[0.09, wallHeight, depth]} />
              {material(wallColor)}
            </mesh>
          ))}
        </>
      ) : (
        <mesh userData={{ houseDesignerRole: 'dormer-walls', modelId }} geometry={dormerRoofGeometries.walls} castShadow={castsShadow} receiveShadow={castsShadow}>
          {exteriorAssignment && exteriorMaterial ? (
            <SurfaceMeshStandardMaterial attach="material-0" assignment={exteriorAssignment}
              material={exteriorMaterial} side={DoubleSide}
              shadowSide={DoubleSide} textureQuality="pbr" wireframe={wireframe} />
          ) : <DefaultWallMaterial attach="material-0" side={DoubleSide}
            shadowSide={DoubleSide} wireframe={wireframe} />}
          {interiorWallAssignment && interiorWallMaterial ? (
            <SurfaceMeshStandardMaterial attach="material-1" assignment={interiorWallAssignment}
              material={interiorWallMaterial}
              side={DoubleSide} shadowSide={DoubleSide}
              textureQuality={getWallSurfaceTextureQuality(interiorWallMaterial)} wireframe={wireframe} />
          ) : <DefaultWallMaterial attach="material-1"
            side={DoubleSide} shadowSide={DoubleSide} wireframe={wireframe} />}
        </mesh>
      )}
      {!previewState && windowOpenings === undefined ? <group position={[0, windowBottom, assembly.walls[0].thickness / 2 - WINDOW_WALL_FACE_INSET_METERS / (scale * depthScale)]}
        userData={{ houseDesignerRole: 'dormer-window', modelId }}>
        {!previewState && windowDefinition?.sourceUrl ? (
          <Suspense fallback={fallbackWindow}>
            <group position={[0, 0, -windowOutwardExtent]}>
              <ImportedModelContent
                batchable={false}
                blocksCollision={false}
                castsShadow={castsShadow}
                daylightEnabled={daylightEnabled}
                floorId={floorId ?? 'dormer-window'}
                frustumCullingEnabled={frustumCullingEnabled}
                isActive={isActive}
                isSelected={false}
                modelId={`${modelId ?? 'dormer'}:window`}
                normalizeToDimensions
                onBoundsChange={onWindowBoundsChange}
                windowSills={isBundledWindow(windowDefinition) ? { thickness: assembly.walls[0].thickness * scale * depthScale, scale, depthScale } : undefined}
                windowLedge={stoneLedge && { ledge: stoneLedge, sx: scale, sy: scale, sz: scale * depthScale }}
                onRegisterPickTarget={ignorePickRegistration}
                sourceUrl={getModelAssetUrl(windowDefinition.sourceUrl, modelAssetVersion)}
                targetDepth={windowDepth}
                targetHeight={windowHeight}
                targetWidth={windowWidth}
                wireframe={wireframe}
              />
            </group>
          </Suspense>
        ) : fallbackWindow}
      </group> : null}
      <group visible={roofsVisible}>
      <group ref={exteriorRoofRef}>
      {previewState ? (
        [-1, 1].map((side) => (
          <mesh key={`roof-${side}`} castShadow={castsShadow}
            position={[side * roofHalfWidth / 2, wallHeight + roofRise / 2, -depth / 2]}
            rotation={[0, 0, -side * roofAngle]}>
            <boxGeometry args={[roofSlopeLength, capThickness, depth * 1.1]} />
            {roofSurfaceMaterial()}
          </mesh>
        ))
      ) : (
        <group>
          <mesh castShadow={castsShadow} receiveShadow={castsShadow}
            geometry={dormerRoofGeometries.top} userData={{ houseDesignerRole: 'dormer-roof-top', modelId }}>
            {roofSurfaceMaterial()}
          </mesh>
          <mesh castShadow={castsShadow} geometry={dormerRoofGeometries.shell}
            userData={{ houseDesignerRole: 'dormer-roof-shell', modelId }}>
            {roofSurfaceMaterial()}
          </mesh>
        </group>
      )}
      <mesh geometry={dormerRoofGeometries.fascia} castShadow={castsShadow}
        userData={{ houseDesignerRole: 'dormer-soffit', modelId }}>
        <meshStandardMaterial color={fasciaColor} roughness={0.82} side={DoubleSide} wireframe={wireframe} />
      </mesh>
      </group>
      {!previewState && <mesh receiveShadow={castsShadow} geometry={dormerRoofGeometries.underside} userData={{ houseDesignerRole: 'dormer-ceiling', modelId }}>
            {ceilingAssignment && ceilingMaterial ? (
              <SurfaceMeshStandardMaterial assignment={ceilingAssignment} material={ceilingMaterial}
                side={DoubleSide} shadowSide={BackSide}
                textureQuality="pbr" wireframe={wireframe} />
            ) : <meshStandardMaterial color="#ffffff" roughness={0.74}
              side={DoubleSide} wireframe={wireframe} />}
          </mesh>}
      </group>
    </group>
  )
}

type OpeningPlacementCandidate = ModelPlacement & {
  elevation: number
  ceilingPreviewBottom?: number
}

type OpeningPlacementPreview = {
  candidate: OpeningPlacementCandidate | null
  cursorPosition: [number, number, number]
}

function OpeningPlacementVisual({
  daylightEnabled,
  definition,
  floors,
  modelAssetVersion,
  preview,
}: {
  daylightEnabled: boolean
  definition: ModelDefinition
  floors: FloorLevel[]
  modelAssetVersion: number
  preview: OpeningPlacementPreview
}) {
  const candidate = preview.candidate
  const wall = candidate?.wallAttachment
    ? floors
        .find((floor) => floor.id === candidate.floorId)
        ?.walls.find((item) => item.id === candidate.wallAttachment?.wallId)
    : null
  const attachedRoof = candidate?.roofAttachment
    ? floors
        .find((floor) => floor.id === candidate.floorId)
        ?.roofs?.map(roof => getRoofWithExternalWallSupportExtents(roof, floors.find(floor => floor.id === candidate.floorId)?.walls ?? []))
        .find((roof) => roof.id === candidate.roofAttachment?.roofId)
    : null
  const dormerPlacement = attachedRoof && candidate?.roofAttachment
    ? getAttachedDormerPlacement(attachedRoof, candidate.roofAttachment)
    : null
  const previewModel: PlacedModel = {
    id: '__opening-placement-preview__',
    modelId: definition.id,
    position: candidate?.position ?? {
      x: preview.cursorPosition[0],
      y: preview.cursorPosition[2],
    },
    rotation: candidate?.rotation ?? 0,
    scale: 1,
    wallAttachment: candidate?.wallAttachment,
    wallOpeningBottom: candidate?.wallOpeningBottom,
  }
  const displayPosition = dormerPlacement?.position ??
    (candidate && wall && candidate.wallAttachment
    ? definition.placement === 'wall-mounted'
      ? getWallMountedObjectDisplayPoint(wall, candidate.wallAttachment, -definition.depth / 2)
      : getWallMountedModelDisplayPosition({
        definition,
        importedLocalBounds: null,
        model: previewModel,
        offset: candidate.wallAttachment.offset,
        rotation: candidate.rotation,
        side: candidate.wallAttachment.side ?? 1,
        wall,
      })
    : definition.placement === 'any-surface' && candidate ? candidate.position : {
        x: preview.cursorPosition[0],
        y: preview.cursorPosition[2],
      })
  const openingBottom = candidate?.wallOpeningBottom ??
    (candidate && definition.wallMount === 'window' ? 0.9 : 0)
  const floorElevation = candidate?.elevation ?? floors[0]?.elevation ?? 0
  const verticalPosition = dormerPlacement
    ? floorElevation + (attachedRoof?.heightOffset ?? 0) + dormerPlacement.surfaceHeight
    : candidate
      ? floorElevation + (candidate.ceilingPreviewBottom ?? candidate.height ?? openingBottom)
    : Math.max(floorElevation, preview.cursorPosition[1] - definition.height / 2)
  const fallback = (
    <mesh position={[0, definition.height / 2, 0]}>
      <boxGeometry args={[
        Math.max(definition.width, 0.2),
        Math.max(definition.height, 0.2),
        Math.max(definition.depth, definition.placement === 'wall-mounted' ? 0.005 : 0.08),
      ]} />
      <meshBasicMaterial
        color={candidate ? '#38bdf8' : '#f97316'}
        transparent
        opacity={0.42}
        depthWrite={false}
      />
    </mesh>
  )

  return (
    <group
      position={[displayPosition.x, verticalPosition, displayPosition.y]}
      rotation={[0, -(dormerPlacement?.rotation ?? candidate?.rotation ?? 0), 0]}
      renderOrder={6}
      userData={{ houseDesignerRole: 'opening-placement-preview', selectionDecoration: true }}
    >
      {definition.roofMount === 'dormer' ? (
        <DormerWindowContent
          castsShadow={false}
          daylightEnabled={daylightEnabled}
          definition={definition}
          frustumCullingEnabled={false}
          modelAssetVersion={modelAssetVersion}
          previewState={candidate ? 'valid' : 'invalid'}
          roof={attachedRoof ?? undefined}
          windowDefinition={Array.from(modelsById.values()).find(
            (candidateDefinition) => candidateDefinition.wallMount === 'window',
          )}
          wireframe={false}
        />
      ) : fallback}
      <SelectionBoundsBox
        center={[
          0,
          definition.height / 2,
          definition.roofMount === 'dormer' ? -definition.depth / 2 : 0,
        ]}
        color={candidate ? '#0284c7' : '#ea580c'}
        size={[
          Math.max(definition.width, 0.2),
          Math.max(definition.height, 0.2),
          Math.max(definition.depth, definition.placement === 'wall-mounted' ? 0.005 : 0.08),
        ]}
      />
    </group>
  )
}

function OpeningPlacementController({
  daylightEnabled,
  definition,
  floors,
  modelAssetVersion,
  onPlaceModel,
  pickTargetsRef,
}: {
  daylightEnabled: boolean
  definition: ModelDefinition
  floors: FloorLevel[]
  modelAssetVersion: number
  onPlaceModel: (placement: ModelPlacement) => void
  pickTargetsRef: MutableRefObject<PickTarget[]>
}) {
  const { camera, gl, invalidate } = useThree()
  const ceilingMountAreas = useContext(CeilingMountContext)
  const [preview, setPreview] = useState<OpeningPlacementPreview | null>(null)
  const gestureRef = useRef<PickGesture | null>(null)

  useEffect(() => {
    const element = gl.domElement
    const raycaster = new Raycaster()
    const pointer = new Vector2()
    const plane = new Plane()
    const hitPoint = new Vector3()
    const normal = new Vector3()
    const wallStart = new Vector3()
    const floorPlane = new Plane(
      new Vector3(0, 1, 0),
      -(floors[0]?.elevation ?? 0),
    )
    const floorById = new Map(floors.map(floor => [floor.id, floor]))
    const normalMatrix = new Matrix3()
    const supportRay = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, .02)
    type SurfaceHit = ReturnType<Raycaster['intersectObject']>[number]
    const isVisibleGeometry = (hit: SurfaceHit) => {
      if (isProximityFadedObject(hit.object)) return false
      for (let object: Object3D | null = hit.object; object; object = object.parent) {
        if (!object.visible || object.userData.selectionDecoration) return false
      }
      return true
    }
    const isUpwardFace = (hit: SurfaceHit) =>
      !!hit.face && normal.copy(hit.face.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(hit.object.matrixWorld)).y >= .98

    const findSurfaceCandidate = (): OpeningPlacementCandidate | null => {
      let nearest: { target: PickTarget; hit: SurfaceHit } | null = null
      for (const target of pickTargetsRef.current) {
        if (!floorById.has(target.floorId) || target.kind === 'model' && !target.blocksCollision) continue
        target.object.updateWorldMatrix(true, true)
        const hit = raycaster.intersectObject(target.object, true).find(isVisibleGeometry)
        if (hit && (!nearest || hit.distance < nearest.hit.distance)) nearest = { target, hit }
      }
      if (!nearest) {
        const floor = floors[0]
        if (!floor || floor.elevation > .001 || !raycaster.ray.intersectPlane(floorPlane, hitPoint)) return null
        return { position: { x: hitPoint.x, y: hitPoint.z }, height: 0, rotation: 0, floorId: floor.id, elevation: floor.elevation }
      }
      const { target, hit } = nearest
      const floor = floorById.get(target.floorId)!
      const surface = target.kind === 'room-surface-area' ? target.surfaceType : target.kind === 'surface' ? target.surface.type
        : target.kind === 'material-groups' ? target.groupTargets.get(hit.face?.materialIndex ?? 0)?.type : undefined
      const onFloor = surface === 'room-floor' || surface === 'portal-floor'
      if (!onFloor && (target.kind !== 'model' || !isUpwardFace(hit))) return null
      const position = { x: hit.point.x, y: hit.point.z }
      if (!onFloor) {
        // Probe down from just above the hit at each corner of the new item's footprint.
        // This keeps the item on the actual top and away from lips or overhanging edges.
        const supported = getSurfacePlacementFootprint(position, definition).every(point => {
          supportRay.ray.origin.set(point.x, hit.point.y + .01, point.y)
          return supportRay.intersectObject(target.object, true).some(contact => isVisibleGeometry(contact) &&
            isUpwardFace(contact) && Math.abs(contact.point.y - hit.point.y) <= .004)
        })
        if (!supported) return null
      }
      return { position, height: Math.max(0, hit.point.y - floor.elevation), rotation: 0, floorId: floor.id, elevation: floor.elevation }
    }

    const findCandidate = (clientX: number, clientY: number) => {
      const bounds = element.getBoundingClientRect()

      if (bounds.width <= 0 || bounds.height <= 0) return null

      pointer.set(
        ((clientX - bounds.left) / bounds.width) * 2 - 1,
        -((clientY - bounds.top) / bounds.height) * 2 + 1,
      )
      raycaster.setFromCamera(pointer, camera)

      if (definition.placement === 'any-surface') return findSurfaceCandidate()

      let closest: (OpeningPlacementCandidate & { distance: number }) | null = null

      if (definition.placement === 'ceiling-mounted') {
        for (const floor of floors) {
          const ceiling = floor.roomHeight - CEILING_VERTICAL_OVERLAP_METERS
          plane.set(floorPlane.normal, -(floor.elevation + ceiling))
          if (!raycaster.ray.intersectPlane(plane, hitPoint)) continue
          const position = { x: hitPoint.x, y: hitPoint.z }
          if (!ceilingMountFits(position, ceilingMountAreas.get(floor.id))) continue
          const distance = raycaster.ray.origin.distanceTo(hitPoint)
          if (!closest || distance < closest.distance) closest = { position, rotation: 0, floorId: floor.id, elevation: floor.elevation,
            ceilingPreviewBottom: ceiling - definition.height, distance }
        }
        return closest
      }

      if (definition.placement === 'wall-mounted') {
        for (const floor of floors) {
          const hit = getWallMountedObjectPlacementAlongRay(raycaster.ray, floor, definition)
          if (hit && (!closest || hit.distance < closest.distance)) {
            const placement = resolveWallCabinetPlacement(definition, floor, modelsById, hit, {}, { snap: 'both' })
            if (placement) closest = { ...placement, distance: hit.distance, floorId: floor.id, elevation: floor.elevation }
          }
        }
        return closest
      }

      if (definition.roofMount === 'dormer') {
        for (const target of pickTargetsRef.current) {
          if (target.kind !== 'roof') continue
          const floor = floors.find((item) => item.id === target.floorId)
          const roof = floor?.roofs?.find((item) => item.id === target.roofId)
          if (!floor || !roof || !roofSupportsDormers(roof)) continue

          target.object.updateWorldMatrix(true, false)
          const intersection = raycaster
            .intersectObject(target.object, true)
            .find((item) => item.object.userData.houseDesignerRole === 'roof-top')
          if (!intersection) continue

          const placement = getDormerPlacementOnRoof(
            roof,
            { x: intersection.point.x, y: intersection.point.z },
            definition.width,
            definition.depth,
          )
          if (!placement) continue

          const nextCandidate: OpeningPlacementCandidate & { distance: number } = {
            distance: intersection.distance,
            elevation: floor.elevation + floor.roomHeight,
            floorId: floor.id,
            position: placement.position,
            roofAttachment: placement.roofAttachment,
            rotation: placement.rotation,
          }
          if (!closest || nextCandidate.distance < closest.distance) {
            closest = nextCandidate
          }
        }

        if (!closest) return null
        return {
          elevation: closest.elevation,
          floorId: closest.floorId,
          position: closest.position,
          roofAttachment: closest.roofAttachment,
          rotation: closest.rotation,
        }
      }

      const halfOpeningWidth = Math.max(definition.openingWidth ?? definition.width, 0.2) / 2

      for (const floor of floors) {
        for (const wall of floor.walls) {
          const dx = wall.end.x - wall.start.x
          const dz = wall.end.y - wall.start.y
          const wallLength = Math.hypot(dx, dz)

          if (wallLength <= halfOpeningWidth * 2) continue

          normal.set(-dz / wallLength, 0, dx / wallLength)
          wallStart.set(wall.start.x, floor.elevation, wall.start.y)
          plane.setFromNormalAndCoplanarPoint(normal, wallStart)

          if (!raycaster.ray.intersectPlane(plane, hitPoint)) continue

          const distance = raycaster.ray.origin.distanceTo(hitPoint)
          const offset =
            (hitPoint.x - wall.start.x) * (dx / wallLength) +
            (hitPoint.z - wall.start.y) * (dz / wallLength)
          const openingBottom = definition.wallMount === 'window'
            ? Math.max(
                0,
                Math.min(
                  wall.height - definition.height,
                  hitPoint.y - floor.elevation - definition.height / 2,
                ),
              )
            : 0

          if (
            distance <= 0 ||
            offset < halfOpeningWidth ||
            offset > wallLength - halfOpeningWidth ||
            hitPoint.y < floor.elevation ||
            hitPoint.y > floor.elevation + wall.height ||
            definition.height > wall.height
          ) {
            continue
          }

          const side: -1 | 1 =
            (raycaster.ray.origin.x - wall.start.x) * normal.x +
              (raycaster.ray.origin.z - wall.start.y) * normal.z < 0
              ? -1
              : 1
          const wallAttachment = { offset, side, wallId: wall.id }
          if (!doorPlacementFits(definition, floor.walls, wallAttachment)) continue
          const rotation = Math.atan2(dz, dx) + (side < 0 ? Math.PI : 0)
          const nextCandidate: OpeningPlacementCandidate & { distance: number } = {
            distance,
            elevation: floor.elevation,
            floorId: floor.id,
            position: {
              x: wall.start.x + (dx / wallLength) * offset,
              y: wall.start.y + (dz / wallLength) * offset,
            },
            rotation,
            wallOpeningBottom: definition.wallMount === 'window'
              ? openingBottom
              : undefined,
            wallAttachment,
          }

          if (!closest || distance < closest.distance) closest = nextCandidate
        }
      }

      if (!closest) return null
      return {
        elevation: closest.elevation,
        floorId: closest.floorId,
        height: closest.height,
        position: closest.position,
        roofAttachment: closest.roofAttachment,
        rotation: closest.rotation,
        wallAttachment: closest.wallAttachment,
        wallOpeningBottom: closest.wallOpeningBottom,
      }
    }

    const updateCandidate = (event: PointerEvent) => {
      const nextCandidate = findCandidate(event.clientX, event.clientY)
      let closestIntersection: { distance: number; point: Vector3 } | null = null

      // Compatible walls/roofs already give us the placement. Only find a
      // free cursor point for an invalid placement; never raycast all furniture.
      for (const target of nextCandidate ? [] : pickTargetsRef.current) {
        if (target.kind === 'model') continue
        target.object.updateWorldMatrix(true, false)
        const intersection = raycaster.intersectObject(target.object, true)[0]

        if (
          intersection &&
          (!closestIntersection || intersection.distance < closestIntersection.distance)
        ) {
          closestIntersection = {
            distance: intersection.distance,
            point: intersection.point,
          }
        }
      }

      const cursorPoint = closestIntersection?.point.clone() ??
        raycaster.ray.intersectPlane(floorPlane, new Vector3()) ??
        raycaster.ray.at(5, new Vector3())

      setPreview({
        candidate: nextCandidate,
        cursorPosition: [cursorPoint.x, cursorPoint.y, cursorPoint.z],
      })
      invalidate()
    }
    const clearCandidate = () => {
      setPreview(null)
      invalidate()
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.altKey) return
      gestureRef.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
      }
    }
    const handlePointerUp = (event: PointerEvent) => {
      const gesture = gestureRef.current
      gestureRef.current = null

      if (
        event.button !== 0 ||
        !gesture ||
        gesture.pointerId !== event.pointerId ||
        Math.abs(event.clientX - gesture.x) > PICK_CLICK_TOLERANCE_PIXELS ||
        Math.abs(event.clientY - gesture.y) > PICK_CLICK_TOLERANCE_PIXELS
      ) {
        return
      }

      const candidate = findCandidate(event.clientX, event.clientY)
      if (candidate) onPlaceModel(candidate)
    }

    element.addEventListener('pointermove', updateCandidate, true)
    element.addEventListener('pointerleave', clearCandidate, true)
    element.addEventListener('pointerdown', handlePointerDown, true)
    element.addEventListener('pointerup', handlePointerUp, true)

    return () => {
      element.removeEventListener('pointermove', updateCandidate, true)
      element.removeEventListener('pointerleave', clearCandidate, true)
      element.removeEventListener('pointerdown', handlePointerDown, true)
      element.removeEventListener('pointerup', handlePointerUp, true)
    }
  }, [camera, ceilingMountAreas, definition, floors, gl.domElement, invalidate, onPlaceModel, pickTargetsRef])

  if (!preview) return null

  return (
    <OpeningPlacementVisual
      daylightEnabled={daylightEnabled}
      definition={definition}
      floors={floors}
      modelAssetVersion={modelAssetVersion}
      preview={preview}
    />
  )
}

function PickBufferExporter({
  onImage,
  onReady,
  pickTargetsRef,
}: {
  onImage: (image: { dataUrl: string; filename: string }) => void
  onReady: (capture: () => void) => void
  pickTargetsRef: MutableRefObject<PickTarget[]>
}) {
  const { camera, gl, scene } = useThree()
  const capture = useCallback(() => {
    downloadColorPickBuffer({
      camera,
      gl,
      onImage,
      pickTarget: pickTargetsRef,
      scene,
    })
  }, [camera, gl, onImage, pickTargetsRef, scene])

  useEffect(() => {
    onReady(capture)

    return () => onReady(() => undefined)
  }, [capture, onReady])

  return null
}

function EngineConsoleOverlay({
  isOpen,
  onClose,
}: {
  isOpen: boolean
  onClose: () => void
}) {
  const [lines, setLines] = useState<EngineConsoleLine[]>([])
  const linesRef = useRef<HTMLDivElement | null>(null)
  const shouldStickToBottomRef = useRef(true)

  const clearLines = useCallback(() => {
    setLines([])
  }, [])

  useEffect(() => {
    if (!isOpen) {
      return undefined
    }

    const seedLines = engineLogEntries
      .slice(-ENGINE_CONSOLE_LINE_LIMIT)
      .map((entry) => ({
        entry,
        text: formatEngineConsoleLine(entry),
      }))

    setLines(seedLines)

    return subscribeEngineLog((entry) => {
      setLines((currentLines) => [
        ...currentLines,
        {
          entry,
          text: formatEngineConsoleLine(entry),
        },
      ].slice(-ENGINE_CONSOLE_LINE_LIMIT))
    })
  }, [isOpen])

  useEffect(() => {
    const element = linesRef.current

    if (!element || !shouldStickToBottomRef.current) {
      return
    }

    element.scrollTop = element.scrollHeight
  }, [lines])

  if (!isOpen) {
    return null
  }

  return (
    <div className="engine-console-overlay" aria-label="3D console log">
      <div className="engine-console-toolbar">
        <span>Console</span>
        <button type="button" onClick={clearLines}>
          Clear
        </button>
        <button type="button" onClick={onClose} aria-label="Close 3D console">
          Close
        </button>
      </div>
      <div
        ref={linesRef}
        className="engine-console-lines"
        onScroll={(event) => {
          const element = event.currentTarget
          shouldStickToBottomRef.current =
            element.scrollHeight - element.scrollTop - element.clientHeight < 8
        }}
      >
        {lines.map((line) => (
          <div key={line.entry.index} className="engine-console-line">
            {line.text}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Editor controls commit first. Scene reconciliation may yield to subsequent
 * input, and intermediate edits can be superseded before mounting their meshes. */
function useBackgroundPreparationStatus(subscribe: (listener: () => void) => () => void, read: () => boolean) {
  const [pending, setPending] = useState(read)
  useEffect(() => {
    const update = () => startTransition(() => setPending(read()))
    const unsubscribe = subscribe(update)
    update()
    return unsubscribe
  }, [subscribe, read])
  return pending
}

export function ThreeDView(props: ThreeDViewProps) {
  const [preparationHost, setPreparationHost] = useState<HTMLDivElement | null>(null)
  const [presentedProject, setPresentedProject] = useState<number | null>(null)
  const beginProjectPreparation = useCallback(() => setPresentedProject(null), [])
  const projectRevision = props.lightingResetRevision ?? 0
  const projectPreparing = !props.readOnly && !basicSceneDiagnostic && presentedProject !== projectRevision
  const finishProjectPreparation = useCallback((revision: number) => {
    // A retained frame from the outgoing project cannot acknowledge a newer load.
    setPresentedProject(current => Math.max(current ?? -1, revision))
  }, [])
  const [liveLightingInput] = useState(createIndirectLiveInput)
  const liveGeometryFloors = useRef(props.floors)
  const ownModelPreview = useRef<ModelTransformPreview | null>(null)
  useLayoutEffect(() => {
    liveGeometryFloors.current = props.floors
    if (ownModelPreview.current?.committed) ownModelPreview.current = null
    liveLightingInput.set(props.floors.flatMap(floor => getFloorLocalLightSlots(floor, true)))
  }, [liveLightingInput, props.floors])
  // useSyncExternalStore would force an in-flight scene transition to restart
  // synchronously whenever a worker completes. Status is safe to defer: the
  // display renderer reads the authoritative worker flags on every frame.
  const isWallGeometryPending = useBackgroundPreparationStatus(subscribeWallClipping, isWallClippingPending)
  const isRoofGeometryPending = useBackgroundPreparationStatus(subscribeRoofAssembly, isRoofAssemblyPending)
  const isCooperativePreparationPending = useBackgroundPreparationStatus(subscribeViewportPreparation, isViewportPreparationPending)
  const inputs = useMemo(() => ({ ...props, modelTransformPreviewRef: props.modelTransformPreviewRef ?? ownModelPreview,
    liveLightingInput, liveGeometryFloors, isWallGeometryPending, isRoofGeometryPending, isCooperativePreparationPending }),
    [props, liveLightingInput, isWallGeometryPending, isRoofGeometryPending, isCooperativePreparationPending])
  // Give the imperative transform/opening preview a display frame before a
  // large React scene rebuild starts. Continued edits coalesce to the latest.
  // Publish at normal priority after that yield. Nesting background publication
  // and another deferred value can leave restored inputs queued while the old
  // scene keeps rendering. Canvas retains its own deferred reconciliation.
  const [paintedInputs, setPaintedInputs] = useState(() => inputs)
  useEffect(() => {
    if (inputs === paintedInputs) return
    let second: number | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => {
      timer = setTimeout(() => setPaintedInputs(inputs), 0)
    }) })
    return () => { cancelAnimationFrame(first); if (second !== undefined) cancelAnimationFrame(second); clearTimeout(timer) }
  }, [inputs, paintedInputs])
  // Keep the loading cover outside the deferred scene update so it can paint
  // immediately when Load replaces a project, before the heavy scene catches up.
  const sceneInputs = paintedInputs.lightingResetRevision !== props.lightingResetRevision ||
    // eslint-disable-next-line react-hooks/refs -- Compares input identities only; never reads a ref's current value.
    isSelectionOnlyPublication(paintedInputs, inputs) ? inputs : paintedInputs
  return <>
    <DeferredThreeDScene key={projectRevision} {...sceneInputs} onPreparationHostChange={setPreparationHost} projectPreparing={projectPreparing}
      onProjectScenePreparing={beginProjectPreparation} onProjectSceneReady={finishProjectPreparation} />
    {preparationHost && projectPreparing ? createPortal(
      <div className="viewport-preparing-overlay" role="status" aria-live="polite" aria-busy="true" data-project-revision={projectRevision}>
        <div className="viewport-preparing-panel">
          <BricklayingProgress />
          <span>Preparing 3D scene...</span>
        </div>
      </div>, preparationHost) : null}
  </>
}

const DeferredThreeDScene = memo(ThreeDScene)

function ViewExposure({ stops }: { stops: number }) {
  const { gl, invalidate } = useThree()
  useLayoutEffect(() => {
    gl.toneMappingExposure = 2 ** normalizeExposureStops(stops)
    invalidate()
  }, [gl, invalidate, stops])
  return null
}

function DeferredCanvasContents({ children }: { children: ReactNode }) {
  // Canvas owns a separate React root. Its asynchronous render bridge does not
  // preserve the editor root's transition, so defer inside that root as well.
  const contents = useDeferredValue(children)
  return <>{contents}</>
}

function ThreeDScene({
  onPreparationHostChange,
  projectPreparing,
  onProjectScenePreparing,
  onProjectSceneReady,
  lightingUpdateMode = 'automatic',
  liveGeometryFloors,
  liveLightingInput,
  suspended = false,
  isWallGeometryPending,
  isRoofGeometryPending,
  isCooperativePreparationPending,
  lightControl: requestedLightControl,
  diffuseProbeResolution: requestedDiffuseProbeResolution,
  onDiffuseProbeResolutionChange,
  exposureStops: requestedExposureStops,
  onExposureStopsChange,
  savedIndirectLighting,
  lightingResetRevision = 0,
  ambientLighting,
  onAmbientLightingChange,
  onIndirectLightingReady,
  readOnly = false,
  viewerTouchDevice = false,
  viewerRenderQuality = 'auto',
  viewerMode = 'walk',
  viewerToolbar,
  onViewerStairs,
  modelTransformPreviewRef,
  activeFloorId,
  cameraRestoreRevision,
  cameraViewState,
  floors: sourceFloors,
  kitchenLayoutPreview,
  kitchenFrameCapture,
  isEngineConsoleOpen,
  lightDirection,
  modelAssetVersion,
  placementModel: requestedPlacementModel,
  roofPlacementPreview: requestedRoofPlacementPreview,
  onCameraViewStateChange,
  onClearSelection,
  onDeleteModel,
  onEditModelVariety,
  onEngineConsoleOpenChange,
  onLightDirectionChange,
  onCancelModelPlacement,
  onPlaceModel,
  onSelectFloor,
  onFloorViewChange,
  onOpenProperties,
  onSelectModel,
  onSelectRoof,
  onSelectSurface,
  onUpdateModel: requestedUpdateModel,
  selectedModelId: requestedSelectedModelId,
  selectedModelIds: requestedSelectedModelIds,
  selectedRoofId: requestedSelectedRoofId,
  selectedSurface: requestedSelectedSurface,
  selectedWallId: requestedSelectedWallId,
  sceneRevision,
  skirtingProfile = 'basic',
  showAllFloors,
  showImages = false,
  surfaceAssignments,
}: ThreeDViewProps & { liveGeometryFloors: { current: FloorLevel[] }; liveLightingInput: IndirectLiveInput; isWallGeometryPending: boolean; isRoofGeometryPending: boolean; isCooperativePreparationPending: boolean; projectPreparing: boolean; onPreparationHostChange: (host: HTMLDivElement | null) => void; onProjectScenePreparing: () => void; onProjectSceneReady: (revision: number) => void }) {
  const settings = useEditorSettings()
  // Wait for every floor's prepared trim before replacing a viewport snapshot.
  const [preparedSkirtingProfile, setPreparedSkirtingProfile] = useState(skirtingProfile)
  useEffect(() => {
    const update = () => {
      if (!isViewportPreparationPending()) setPreparedSkirtingProfile(skirtingProfile)
    }
    const unsubscribe = subscribeViewportPreparation(update)
    update()
    return unsubscribe
  }, [skirtingProfile])
  const [preparingAllFloors, setPreparingAllFloors] = useState(!readOnly && !basicSceneDiagnostic && !showAllFloors && sourceFloors.length > 1)
  const finishProjectPresentation = useCallback(() => {
    if (preparingAllFloors) {
      setPreparingAllFloors(false)
      return
    }
    traceEditorPreparation('interactive-3d', lightingResetRevision)
    onProjectSceneReady(lightingResetRevision)
  }, [onProjectSceneReady, lightingResetRevision, preparingAllFloors])
  const viewportScene = useRef<Scene | null>(null)
  const houseLabCamera = useRef<import('three').Camera | null>(null)
  const [bakeRevision, setBakeRevision] = useState(0)
  const [activeBakeRevision, setActiveBakeRevision] = useState(0)
  const requestedBakeFloors = useRef<FloorLevel[] | null>(null)
  useLayoutEffect(() => {
    if (requestedBakeFloors.current === sourceFloors) setActiveBakeRevision(bakeRevision)
  }, [sourceFloors, bakeRevision])
  const [localExposureStops, setLocalExposureStops] = useState(0)
  const [lightingView,setLightingView]=useState<EditorLightingView>(()=>readOnly||basicSceneDiagnostic||new URLSearchParams(location.search).get('lightingView')==='custom'?'custom':'build')
  const [lightingQuery] = useState(() => import.meta.env.DEV ? new URLSearchParams(location.search) : undefined)
  const developerLighting = !!lightingQuery && ['lightingModel', 'giBackend', 'lightingDiagnostics', 'giBackendMenu'].some(key => lightingQuery.has(key))
  const initialLightingMode = initialViewportLightingModel(readOnly, basicSceneDiagnostic, lightingQuery)
  const [lightingMode, setLightingMode] = useState<{ model: ViewportLightingModel; project: number }>({
    model: initialLightingMode, project: lightingResetRevision,
  })
  const [lightingPreparation, setLightingPreparation] =
    useState<{ model: ViewportLightingModel; project: number } | null>(null)
  const lightingModel = lightingMode.project === lightingResetRevision ? lightingMode.model : initialLightingMode
  const pathLighting = !readOnly && !basicSceneDiagnostic && lightingModel === 'path'
  // The path-traced canvas refines over the live Design view. Editing keeps
  // its normal picks and transform controls while geometry workers settle.
  const designMode = !readOnly && !basicSceneDiagnostic && (lightingModel === 'design' || pathLighting)
  const pathCanvasRef = useRef<HTMLCanvasElement>(null)
  const liveLighting = lightingModel === 'live'
  const voxelLighting = lightingModel === 'vxgi' || liveLighting
  const voxelCanvasRef = useRef<HTMLCanvasElement>(null)
  const [voxelUnavailable, setVoxelUnavailable] = useState(false)
  const [voxelMaterialRevision, setVoxelMaterialRevision] = useState(0)
  const markVoxelUnavailable = useCallback(() => setVoxelUnavailable(true), [])
  const [showDesignSunShadows, setShowDesignSunShadows] = useState(false)
  const [giBackend, setGiBackend] = useState<EditorGIBackend>(() => {
    const requested = lightingQuery?.get('giBackend')
    return requested === 'lumen' ? 'lumen' : isSixRayMode(requested) ? requested : 'production'
  })
  const [sixRayPrimary, setSixRayPrimary] = useState<SixRayOptions['primary']>(6)
  const [sixRaySecondary, setSixRaySecondary] = useState<SixRayOptions['secondary']>(4)
  const [modellingLightingFailure, setModellingLightingFailure] = useState('')
  const modellingLighting = !readOnly && !basicSceneDiagnostic && lightingModel === 'modelling'
  const showGIBackendControls = developerLighting && lightingModel === 'existing' && !readOnly && !basicSceneDiagnostic
  const lumen = showGIBackendControls && giBackend === 'lumen'
  const [lumenView,setLumenView] = useState(0)
  const [lumenTrace,setLumenTrace] = useState<LumenTraceMethod>(() =>
    new URLSearchParams(location.search).get('lumenTrace') === 'sdf' ? 'sdf' : 'patches')
  const sixRay = showGIBackendControls && isSixRayMode(giBackend)
    ? { mode: giBackend, primary: sixRayPrimary, secondary: sixRaySecondary } : undefined
  const sixRaySelected = sixRay !== undefined
  const experimentalHybridMode = giBackend === 'lumen' || isSixRayMode(giBackend) ? 'production' : giBackend
  const handleModellingUnavailable = useCallback((reason: string) => {
    setModellingLightingFailure(reason)
    // A failed preview must not silently start the expensive probe pipeline.
    // Keep the selected mode and last/direct display until explicitly changed.
  }, [])
  const chooseLightingModel = (value: string) => {
    const model = normalizeViewportLightingModel(value)
    if (model !== lightingModel) {
      setLightingPreparation({ model, project: lightingResetRevision })
    }
    if ((model === 'vxgi' || model === 'live') && model !== lightingModel) setVoxelUnavailable(false)
    const scene = viewportScene.current
    if (scene && model !== lightingModel) {
      if (model !== 'design' && !showAllFloors && sourceFloors.length > 1) {
        onProjectScenePreparing()
        setPreparingAllFloors(true)
      }
      publishViewportLightingMode(scene, model)
      requestShaderWarmup(scene)
    }
    setLightingMode({ model, project: lightingResetRevision })
    if (model === 'existing') {
      setGiBackend('production')
      setRenderOptions(options => ({ ...options, indirectLighting: true }))
    }
    setModellingLightingFailure('')
    setRefinementRequest(0)
    setLightingRefinementStatus('')
    setCompareProbeLighting(false)
  }
  useLayoutEffect(() => {
    const scene = viewportScene.current
    if (!scene) return
    publishViewportLightingMode(scene, lightingModel)
    scene.userData.displayEffectRevision = (scene.userData.displayEffectRevision ?? 0) + 1
  }, [lightingModel, lightingResetRevision])
  const [viewBrightness,setViewBrightness]=useState(0)
  const [roomExposure, setRoomExposure] = useState<boolean | undefined>(() => {
    try {
      const saved = localStorage.getItem(ROOM_EXPOSURE_STORAGE)
      return saved === 'true' ? true : saved === 'false' ? false : undefined
    } catch { return undefined }
  })
  const [lightingRefinement,setLightingRefinement]=useState<LightingRefinementQuality>(()=>{try{return normalizeLightingRefinement(localStorage.getItem(LIGHTING_REFINEMENT_STORAGE))}catch{return 'fast'}})
  const [refinementStatus]=useState(createLightingRefinementStatus)
  const setLightingRefinementStatus=refinementStatus.set
  const [refinementRequest,setRefinementRequest]=useState(0)
  const [compareProbeLighting,setCompareProbeLighting]=useState(false)
  const chooseLightingRefinement=(quality:LightingRefinementQuality)=>{
    setLightingRefinement(quality)
    setRefinementRequest(0)
    setLightingRefinementStatus('')
    setCompareProbeLighting(false)
    try{localStorage.setItem(LIGHTING_REFINEMENT_STORAGE,quality)}catch{/* Device preferences are optional. */}
  }
  const authoredExposureStops = normalizeExposureStops(requestedExposureStops ?? localExposureStops)
  const viewLighting=editorLightingDisplay(lightingView,authoredExposureStops,roomExposure ?? false,viewBrightness)
  const adaptExposure = readOnly ? liveLighting : roomExposure ?? (liveLighting || viewLighting.adapt)
  const exposureStops=designMode ? 0 : viewLighting.exposure
  const chooseLightingView=(view:EditorLightingView)=>{
    if(lightingView==='custom')customShadowSettings.current={shadows:sceneShadowControl.get(),lightShadows:lightShadowControl.get()}
    setLightingView(view);setViewBrightness(0);setRefinementRequest(0);setLightingRefinementStatus('');setCompareProbeLighting(false)
  }
  const localLightControl = useMemo(() => requestedLightControl ?? createLocalLightControl(), [requestedLightControl])
  const placementModel = readOnly ? null : requestedPlacementModel
  const roofPlacementPreview = readOnly ? null : requestedRoofPlacementPreview
  const selectedModelId = readOnly ? null : requestedSelectedModelId
  const selectedMembers = useMemo(() => {
    if (!selectedModelId) return null
    if (requestedSelectedModelIds?.length) return new Set(requestedSelectedModelIds)
    const floor = sourceFloors.find(floor => floor.models.some(model => model.id === selectedModelId && model.bayWindow))
    const bay = floor?.models.find(model => model.id === selectedModelId)?.bayWindow
    return bay && floor ? new Set(floor.models.filter(model => model.bayWindow?.id === bay.id).map(model => model.id)) : null
  }, [selectedModelId, requestedSelectedModelIds, sourceFloors])
  const isModelSelected = useCallback((modelId: string) => modelId === selectedModelId || !!selectedMembers?.has(modelId),
    [selectedModelId, selectedMembers])
  const [furnitureLightingEnabled, setFurnitureLightingEnabled] = useState(false)
  const [rendererContextGeneration, setRendererContextGeneration] = useState(0)
  const [furnitureLightingTarget, setFurnitureLightingTarget] = useState('')
  const [furnitureLightingStatus, setFurnitureLightingStatus] = useState('Waiting for room lighting.')
  const furnitureLightingChoices = sourceFloors.flatMap(floor => (floor.models ?? []).flatMap(model => {
    const definition = modelsById.get(model.modelId)
    return definition?.sourceUrl && !definition.isLight && !definition.wallMount && !definition.roofMount && definition.objectType !== 'stairs'
      ? [{ id: model.id, label: `${definition.name} — ${floor.name}` }] : []
  }))
  const furnitureLightingId = furnitureLightingChoices.some(m => m.id === furnitureLightingTarget) ? furnitureLightingTarget
    : furnitureLightingChoices.find(m => m.id === selectedModelId)?.id
      ?? furnitureLightingChoices.find(m => /sofa/i.test(m.label))?.id ?? furnitureLightingChoices[0]?.id ?? ''
  const selectedRoofId = readOnly ? null : requestedSelectedRoofId
  const selectedSurface = readOnly ? null : requestedSelectedSurface
  const selectedWallId = readOnly ? null : requestedSelectedWallId
  const onUpdateModel = useMemo(() => readOnly ? () => {} : requestedUpdateModel, [readOnly, requestedUpdateModel])
  // Opening/furniture edits cannot change roof ridge links. Resolve the wall /
  // roof structure once, then carry current models and openings through intact.
  const ridgeStructureKey = serializeRoofGeometryInput(sourceFloors)
  const linkedRoofs = useMemo(() => new Map(resolveLinkedRoofFloors(JSON.parse(ridgeStructureKey))
    .map(floor => [floor.id, floor.roofs])), [ridgeStructureKey])
  const ridgeHeightFloors = useMemo(() => sourceFloors.map(floor => floor.roofs
    ? { ...floor, roofs: linkedRoofs.get(floor.id) } : floor), [sourceFloors, linkedRoofs])
  const dormerInteriors = useMemo(() => prepareDormerInteriors(ridgeHeightFloors, modelsById), [ridgeHeightFloors, modelAssetVersion])
  const floors = dormerInteriors.floors

  const [importedModelBatching] = useState(() => new ImportedModelBatching())
  const [horizontalSurfaceVisibilityRegistry] = useState<HorizontalSurfaceVisibilityRegistry>(
    () => Object.assign(new Map(), { revision: 0 }),
  )
  const sunPreviewDirectionRef = useRef<LightDirection | null>(null)
  const pendingSunCommit = useRef<LightDirection | null>(null)
  useLayoutEffect(()=>{
    const pending=pendingSunCommit.current
    if(!pending || pending.azimuth!==lightDirection.azimuth || pending.elevation!==lightDirection.elevation ||
      normalizeSunStrength(pending.strength)!==normalizeSunStrength(lightDirection.strength))return
    if(sunPreviewDirectionRef.current===pending)sunPreviewDirectionRef.current=null
    pendingSunCommit.current=null
  },[lightDirection])
  const commitSunDirection=useCallback((next:LightDirection)=>{
    if(!lumen){onLightDirectionChange(next);return}
    pendingSunCommit.current=next
    sunPreviewDirectionRef.current=next
    invalidateThree()
    startTransition(()=>onLightDirectionChange(next))
  },[lumen,onLightDirectionChange])
  const [isRenderMenuOpen, setIsRenderMenuOpen] = useState(() =>
    showGIBackendControls && new URLSearchParams(location.search).has('giBackendMenu'))
  const threeToolbarRef = useRef<HTMLDivElement>(null)
  useToolbarMenu(isRenderMenuOpen, setIsRenderMenuOpen, threeToolbarRef)
  const [transformMode, setTransformMode] = useState<TransformMode>('translate')
  const [pickBufferDownload, setPickBufferDownload] = useState<{
    dataUrl: string
    filename: string
  } | null>(null)
  const pickBufferCaptureRef = useRef<(() => void) | null>(null)
  const threeHostRef = useRef<HTMLDivElement | null>(null)
  const hasContextMenu = !readOnly && Boolean(onOpenProperties || onDeleteModel || onEditModelVariety)
  const [contextMenu, setContextMenu] = useState<(Point & { modelId: string | null }) | null>(null)
  const contextModelId = contextMenu?.modelId
  const contextModel = contextModelId && sourceFloors
    .find(floor => floor.models.some(model => model.id === contextModelId))?.models.find(model => model.id === contextModelId)
  const canEditContextModel = Boolean(onEditModelVariety && contextModel && getModelBuilderType(modelsById.get(contextModel.modelId)))
  const closeContextMenu = useCallback(() => setContextMenu(null), [])
  const openContextMenu = useCallback(({ x, y }: Point, modelId: string | null) => {
    const bounds = threeHostRef.current?.getBoundingClientRect()
    if (bounds) setContextMenu({ x: x - bounds.left, y: y - bounds.top, modelId })
  }, [])
  const registerPreparationHost = useCallback((host: HTMLDivElement | null) => {
    threeHostRef.current = host
    onPreparationHostChange(host)
  }, [onPreparationHostChange])
  const threePaneRef = useRef<HTMLElement | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [isTransformingModel, setIsTransformingModel] = useState(false)
  const movesOpening = isTransformingModel && sourceFloors.some(floor => floor.models.some(model =>
    model.id === selectedModelId && !canRelightModelPlacement(model)))
  const voxelGeometry = useRef({ floors: sourceFloors, surfaces: surfaceAssignments, models: modelAssetVersion })
  useLayoutEffect(() => {
    const current = { floors: sourceFloors, surfaces: surfaceAssignments, models: modelAssetVersion }
    const previous = voxelGeometry.current
    voxelGeometry.current = current
    if (!voxelLighting) return
    const change = classifyVoxelFloorChange(previous.floors, current.floors, !liveLighting)
    if (change === 'geometry' || current.models !== previous.models || (!liveLighting && movesOpening) || placementModel || roofPlacementPreview) {
      setLightingMode({ model: 'design', project: lightingResetRevision })
    } else if (change === 'materials' || current.surfaces !== previous.surfaces) {
      // Publish the finish edit to the running lighting preview.
      setVoxelMaterialRevision(revision => revision + 1)
    }
  }, [voxelLighting, liveLighting, sourceFloors, surfaceAssignments, modelAssetVersion, lightingResetRevision,
    movesOpening, placementModel, roofPlacementPreview])
  const [isXrPresenting, setIsXrPresenting] = useState(false)
  const activeLightingPreparation = !isXrPresenting && lightingPreparation?.project === lightingResetRevision &&
    lightingPreparation.model === lightingModel ? lightingPreparation : null
  const finishLightingPreparation = useCallback(() => {
    setLightingPreparation(current => current === activeLightingPreparation ? null : current)
  }, [activeLightingPreparation])
  // WebGL presents a usable preview while lighting probes continue in the background.
  const preparingLightingModel = activeLightingPreparation?.model
  const webGLLightingPreparation = preparingLightingModel === 'design' || preparingLightingModel === 'existing' || preparingLightingModel === 'modelling'
  const vxgiOwnsPreview = voxelLighting && !voxelUnavailable && !isXrPresenting
  const showAllFloorsInScene = showAllFloors || liveLighting || pathLighting || isXrPresenting || preparingAllFloors
  const engineStatusRef = useRef<HTMLDivElement>(null)
  const viewerStatusRef = useRef<HTMLDivElement>(null)
  const engineStatusTimerRef = useRef<number | null>(null)
  const latestEngineActivityIdRef = useRef(0)
  const lastEngineActivityRef = useRef({
    message: 'startup',
    time: 0,
  })
  const lastVisibleStallStatusTimeRef = useRef(0)
  const latestRendererStatsRef = useRef<RendererStats | null>(null)
  const lastLoggedRendererStatsRef = useRef<RendererStats | null>(null)
  const previousShaderProgramCountRef = useRef<number | null>(null)
  const renderOptionFrameIdsRef = useRef<number[]>([])
  const stallSnapshotRef = useRef('')
  const fpsIndicatorRef = useRef<HTMLDivElement>(null)
  const shaderIndicatorRef = useRef<HTMLDivElement>(null)
  const indirectLightingIndicatorRef = useRef<HTMLDivElement>(null)
  const fastGIStatusRef = useRef<HTMLSpanElement>(null)
  const callsIndicatorRef = useRef<HTMLDivElement>(null)
  const resourcesIndicatorRef = useRef<HTMLDivElement>(null)
  const trianglesIndicatorRef = useRef<HTMLDivElement>(null)
  const isTransformingModelRef = useRef(false)
  const pickTargetsRef = useRef<PickTarget[]>([])
  const [aspectRatioMode, setAspectRatioMode] =
    useState<AspectRatioMode>('normal')
  const [headHeightEnabled, setHeadHeightEnabled] = useState(false)
  const [localLightLimit, setLocalLightLimit] = useState(FALLBACK_REALTIME_LOCAL_LIGHTS)
  const [cameraLightBudgetEnabled, setCameraLightBudgetEnabled] = useState(false)
  const [viewerResolution, setViewerResolution] = useState(1)
  const [localShadowLightLimit, setLocalShadowLightLimit] = useState(1)
  const [localLightIds, setLocalLightIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const [opaqueSceneReady, setOpaqueSceneReady] = useState(false)
  const [lightingSceneReady, setLightingSceneReady] = useState(false)
  const [environmentReady, setEnvironmentReady] = useState(false)
  const startLightingPreparation = useCallback(() => setOpaqueSceneReady(true), [])
  const startEffectsPreparation = useCallback(() => setLightingSceneReady(true), [])
  const finishEnvironmentPreparation = useCallback(() => setEnvironmentReady(true), [])
  const lightingStarted = !basicSceneDiagnostic && (designMode || vxgiOwnsPreview || opaqueSceneReady)
  const effectsStarted = lightingStarted && (designMode || vxgiOwnsPreview || lightingSceneReady)
  useEffect(() => {
    if (!designMode) return
    setOpaqueSceneReady(true)
    setLightingSceneReady(true)
  }, [designMode])
  const [isShaderWarmupPending, setIsShaderWarmupPending] = useState(!basicSceneDiagnostic)
  const sceneComposerRef = useRef<EffectComposerImpl | null>(null)
  const [isTexturePreloadPending, setIsTexturePreloadPending] = useState(false)
  const [isAssetLoadPending, setIsAssetLoadPending] = useState(false)
  const [initialScenePreparationComplete, setInitialScenePreparationComplete] =
    useState(false)
  const [, setRoomVisibilityState] =
    useState<FloorVisibilityState | null>(null)
  const [localRenderOptions, setRenderOptions] = useState<RenderOptions>({
    fadeObstructingRoofs: false,
    fadeObstructingWalls: false,
    ambientOcclusion: true,
    ambientOcclusionIntensity: 0.25,
    exteriorSkyOcclusion: true,
    exteriorSkyOcclusionStrength: .75,
    exteriorSkyFill: .75,
    ...restoreAmbientSettings(),
    daylightBounceStrength: 1,
    skyMode:'clear',skyStrength:1,diffuseBounces:6,
    softAmbientShading: true,
    softAmbientStrength: 1,
    bakedLightmaps: false,
    floorSlabs: true,
    frontFaceOnly: false,
    groundPlane: true,
    giProbes: false,
    giInspector: false,
    indirectLighting: true,
    fastGI: /^(1|captures)$/.test(new URLSearchParams(location.search).get('fastGI') ?? ''),
    roomReflections: false,
    lightMarkers: false,
    lightShadows: false,
    lights: true,
    occlusionCulling: true,
    referenceFloors: true,
    rearFaceOnly: false,
    roofsOnly: false,
    hideRoofs: false,
    shadows: true,
    skybox: false,
    wallPerimeter: false,
    wireframe: false,
    whiteModel: false,
    wireframeHiddenSurfaces: false,
    ...(validIndirectLightingSettings(savedIndirectLighting?.settings)
      ? { ...savedIndirectLighting!.settings, ...restoreAmbientSettings(savedIndirectLighting!.settings) } : {}),
    ...normalizeAmbientLightingPreferences(ambientLighting),
    ...(basicSceneDiagnostic ? { ambientOcclusion: false, softAmbientShading: false, daylight: false,
      lights: false, shadows: false, indirectLighting: false, occlusionCulling: false } : {}),
  })
  const authoredRenderOptions = useMemo(() => ({ ...localRenderOptions,
    ...(!basicSceneDiagnostic ? normalizeAmbientLightingPreferences(ambientLighting) : {}),
  }), [localRenderOptions,ambientLighting])
  const renderOptions = useMemo<RenderOptions>(() => ({ ...authoredRenderOptions,
    ...editorLightingOverrides(lightingView),
    ...(designMode ? { ambientOcclusion: authoredRenderOptions.ambientOcclusion, indirectLighting: false, fastGI: false, giProbes: false, giInspector: false,
      exteriorSkyOcclusion: false, roomReflections: false, bakedLightmaps: false } : {}),
    // Keep casting/receiving features and their programs prepared. Display
    // switches change shadow intensity, never the renderer's shader family.
    shadows: !basicSceneDiagnostic && rendererShadowMode !== 'off',
  }), [authoredRenderOptions,designMode,lightingView])
  const [sceneShadowControl] = useState(() => createLightShadowControl(lightingView==='custom'?localRenderOptions.shadows:true))
  const [groundShadowRetention] = useState(() => ({ value: .55 }))
  const [exteriorAmbientTint] = useState(() => ({ value: new Vector3(1, 1, 1) }))
  const outdoorGroundMaterial = surfaceMaterialsById.get(settings.groundMaterialId)
  const groundDisplayTint = !outdoorGroundMaterial && !readOnly && !basicSceneDiagnostic ? '#c2c8c4' : undefined
  const groundShadowShader = useMemo(() => withGroundShadowContrast(groundShadowRetention, exteriorAmbientTint, groundDisplayTint),
    [groundShadowRetention, exteriorAmbientTint, groundDisplayTint])
  useLayoutEffect(() => { groundShadowRetention.value = renderOptions.skyMode === 'overcast' ? .96 : .55 }, [groundShadowRetention, renderOptions.skyMode])
  const [lightShadowControl] = useState(() => createLightShadowControl(renderOptions.lightShadows))
  const customShadowSettings=useRef({shadows:localRenderOptions.shadows,lightShadows:localRenderOptions.lightShadows})
  const previousShadowSource=useRef(savedIndirectLighting)
  const effectiveLightShadowControl = useMemo(() => combineLightShadowControls(sceneShadowControl, lightShadowControl), [sceneShadowControl, lightShadowControl])
  useEffect(() => {
    if(previousShadowSource.current!==savedIndirectLighting){
      previousShadowSource.current=savedIndirectLighting
      customShadowSettings.current={shadows:savedIndirectLighting?.settings.shadows??true,lightShadows:savedIndirectLighting?.settings.lightShadows??false}
    }
    if(lightingView!=='custom'){
      lightShadowControl.set(true);sceneShadowControl.set(true)
    }else{
      lightShadowControl.set(customShadowSettings.current.lightShadows)
      sceneShadowControl.set(customShadowSettings.current.shadows)
    }
  }, [savedIndirectLighting, lightShadowControl, sceneShadowControl,lightingView])
  const [softFloorGICm,setSoftFloorGICm]=useState(10)
  const [softFloorGIStatus,setSoftFloorGIStatus]=useState('')
  const [exteriorSkyStatus, setExteriorSkyStatus] = useState('')
  const previousLightingSource = useRef({ revision: lightingResetRevision, saved: savedIndirectLighting })
  useEffect(() => {
    const reset = previousLightingSource.current.revision !== lightingResetRevision
    const changed = previousLightingSource.current.saved !== savedIndirectLighting
    previousLightingSource.current = { revision: lightingResetRevision, saved: savedIndirectLighting }
    if (basicSceneDiagnostic || (!reset && !changed)) return
    if (savedIndirectLighting && validIndirectLightingSettings(savedIndirectLighting.settings)) {
      setRenderOptions(options => ({ ...options,skyMode:savedIndirectLighting.settings.skyMode??ambientLighting?.skyMode??'clear',skyStrength:savedIndirectLighting.settings.skyStrength??1, ...savedIndirectLighting.settings,
        ...restoreAmbientSettings(savedIndirectLighting.settings),
        ...normalizeAmbientLightingPreferences(ambientLighting),
        daylightBounceStrength: savedIndirectLighting.settings.daylightBounceStrength ?? 1 }))
    } else if (reset) {
      setRenderOptions(options => ({ ...options,skyMode:ambientLighting?.skyMode??'clear',skyStrength:1, ...restoreAmbientSettings(), ...normalizeAmbientLightingPreferences(ambientLighting) }))
    }
  }, [savedIndirectLighting, lightingResetRevision, basicSceneDiagnostic, ambientLighting])
  const ambientTerm = activeAmbientTerm(renderOptions)
  const [localDiffuseProbeResolution, setLocalDiffuseProbeResolution] = useState(() =>
    normalizeDiffuseProbeResolution(savedIndirectLighting?.settings.diffuseProbeResolution))
  useEffect(() => {
    setLocalDiffuseProbeResolution(normalizeDiffuseProbeResolution(savedIndirectLighting?.settings.diffuseProbeResolution))
  }, [savedIndirectLighting])
  const diffuseProbeResolution = requestedDiffuseProbeResolution ?? localDiffuseProbeResolution
  const roofFaceSide = renderOptions.frontFaceOnly ? FrontSide :
    renderOptions.rearFaceOnly ? BackSide : undefined

  useEffect(() => {
    const placedPortalModelIds = getPlacedPortalModelIds(floors)

    if (placedPortalModelIds.length === 0) {
      return
    }

    const missingPortalModelIds = placedPortalModelIds.filter(
      (modelId) => !modelsById.has(modelId),
    )

    recordEngineLog(
      'portal-models',
      `${placedPortalModelIds.length} placed, ${getRegisteredPortalModelCount()} registered`,
    )

    if (missingPortalModelIds.length > 0) {
      recordEngineLog(
        'portal-model-definitions-missing',
        missingPortalModelIds.join(', '),
      )
    } else {
      placedPortalModelIds.forEach((modelId) => {
        const definition = modelsById.get(modelId)

        if (definition?.sourceUrl) {
          recordEngineLog(
            'portal-model-url',
            `${modelId} ${getModelAssetUrl(definition.sourceUrl, modelAssetVersion)}`,
          )
        }
      })
    }
  }, [floors, modelAssetVersion])
  const activeFloor = floors.find((floor) => floor.id === activeFloorId) ?? null
  const modelPlacementFloors = useMemo(
    () => showAllFloorsInScene ? floors : activeFloor ? [activeFloor] : [],
    [activeFloor, floors, showAllFloorsInScene],
  )
  const selectedWallDecoration = useMemo(() => {
    if (transformMode !== 'translate' || !selectedModelId) return undefined
    for (const floor of modelPlacementFloors) {
      const model = floor.models.find(item => item.id === selectedModelId)
      if (!model?.wallAttachment) continue
      const definition = modelsById.get(model.modelId)
      if (definition && isWallMountedDecoration(definition, model)) return { floor, model, definition }
    }
    return undefined
  }, [modelAssetVersion, modelPlacementFloors, selectedModelId, transformMode])
  const nearbyDoors = useMemo(() => {
    void modelAssetVersion
    return modelPlacementFloors.flatMap(floor => floor.models.flatMap(model => {
      const definition = modelsById.get(model.modelId)
      return definition?.doorDesign && !definition.doorDesign.garage
        ? [{ model, design: definition.doorDesign, name: definition.name, elevation: floor.elevation }] : []
    }))
  }, [modelAssetVersion, modelPlacementFloors])
  const cameraFov = getCameraFov(aspectRatioMode)
  const headHeightY = (activeFloor?.elevation ?? 0) + WALK_HEAD_HEIGHT_METERS
  const floorsByElevation = useMemo(
    () =>
      [...floors].sort(
        (firstFloor, secondFloor) => firstFloor.elevation - secondFloor.elevation,
      ),
    [floors],
  )
  const roofGeometryKey = serializeRoofGeometryInput(floors)
  const roomVolumeGeometryKey = serializeWallGeometryInput(floors)
  const preparedBuildingRooms = useBuildingRooms(roofGeometryKey, roomVolumeGeometryKey)
  const wallClippingRoofs = preparedBuildingRooms.roofs
  // Gable solids start at the roof base. Openings entirely below every gable
  // cannot cut them, so moving a downstairs window keeps this assembly intact.
  const minimumGableElevation = Math.min(...wallClippingRoofs.filter(candidate => candidate.roof.type === 'up-and-over')
    .map(candidate => candidate.floorTopElevation + (candidate.roof.heightOffset ?? 0)))
  const roofRoomGeometryKey = serializeWallGeometryInput(floors, true, minimumGableElevation)
  const roofRoomFloors = useMemo<FloorLevel[]>(() => JSON.parse(roofRoomGeometryKey), [roofRoomGeometryKey])
  // Opening voids also belong to the room cutters; stripping them here leaves
  // roof fittings between the room polygons even though file-based tests pass.
  const buildingRoomVolumes = preparedBuildingRooms.rooms
  const vrStartPosition = useMemo(
    () => getVrStartPosition(activeFloor),
    [activeFloor],
  )
  const handleXrPresentingChange = useCallback(
    (isPresenting: boolean) => {
      setIsXrPresenting(isPresenting)
    },
    [],
  )
  const floorBelowActive = activeFloor
    ? floorsByElevation
        .filter((floor) => floor.elevation < activeFloor.elevation)
        .at(-1) ?? null
    : null
  const floorGeometryStatusKey = useMemo(() => serializeWallGeometryInput(floors), [floors])
  const canPrepareLevelsInWorkers =
    typeof Worker !== 'undefined' && floors.length > 0
  // The worker prepares wall geometry only. Furniture, lights, roof selection
  // and other floor metadata must not restart it or invalidate every wall mesh.
  const geometryFloors = useMemo<FloorLevel[]>(() => JSON.parse(floorGeometryStatusKey)
    .map((floor: FloorLevel) => ({ ...floor, name: '', models: [], rooms: [] })), [floorGeometryStatusKey])
  const [workerPreparedFloors, setRenderedFloors] = useState<RenderedFloorData[]>(
    () => (canPrepareLevelsInWorkers ? [] : prepareRenderedFloorsSync(floors)),
  )
  const preparedFloorCacheRef = useRef(new Map<string, {
    data: RenderedFloorData
    geometryKey: string
    structureKey: string
  }>())
  // Opening edits preserve the room topology. Refresh them in this render so
  // the wall worker starts with the new cutout immediately, without first
  // committing a second scene with the old opening and the moved frame.
  const floorEntries = useMemo(() => geometryFloors.map(floor => {
    const geometryKey = JSON.stringify(floor)
    // Use the canonical field order. Spreading a wall that previously had no
    // openings appends that key in a different position from a wall with an
    // opening, falsely turning first/last-window edits into topology changes.
    const structureKey = serializeWallGeometryInput([floor], false)
    const cached = preparedFloorCacheRef.current.get(floor.id)
    const data = cached?.geometryKey === geometryKey
      ? cached.data
      : cached?.structureKey === structureKey
        ? refreshRenderedFloorOpenings(cached.data, floor)
        : undefined
    return { data, previousData: cached?.data, floor, geometryKey, structureKey }
  }), [geometryFloors, workerPreparedFloors])
  const preparedFloors = useMemo(() => floorEntries.flatMap(({ data, previousData, floor }) => {
    const prepared = data ?? previousData ?? workerPreparedFloors.find(candidate => candidate.floor.id === floor.id)
    return prepared ? [prepared] : []
  }), [floorEntries, workerPreparedFloors])
  const renderedFloors = useMemo(() => floors.flatMap(floor => {
    const prepared = preparedFloors.find(candidate => candidate.floor.id === floor.id)
    return prepared ? [{ ...prepared, floor }] : []
  }), [floors, preparedFloors])
  const indirectFloors = useMemo(() => designMode ? [] : renderedFloors.map(data => ({
    id: data.floor.id, elevation: data.floor.elevation, height: data.floor.roomHeight,
    indoorPartitions: data.renderedWalls.filter(({ wall }) => wall.kind === 'internal').map(getWallPolygon),
    rooms: (() => {
      const rooms = data.rooms.flatMap(room => {
        const polygon = getRenderableRoomPolygon(room, data.roomSurfacePolygonsBySignature)
        return polygon ? [{ signature: room.signature, polygon }] : []
      })
      const doorways = buildDoorwayFloorPatches(data.geometryContextWalls, rooms)
      return [...rooms, ...doorways.patches.map(patch => ({ signature: patch.roomSignature, polygon: patch.outline }))]
    })(),
  })), [designMode, renderedFloors])
  // Keep visibility rows and capture light counts stable across on/off changes.
  // A disabled lamp remains at its authored position with zero power.
  const indirectLocalLights = useMemo(() => !designMode && renderOptions.lights ? floors.flatMap(floor => getFloorLocalLightSlots(floor, true)) : [],
    [designMode, floors, renderOptions.lights])
  const lightingKeyInput = useMemo(() => {
    if (designMode || voxelLighting) return undefined
    const project = { floors: sourceFloors.map(floor => ({ ...floor, groundImage: undefined })),
      sunPosition: lightDirection, surfaceAssignments, modelPreferences: { skirtingProfile: preparedSkirtingProfile } }
    // Resolve the used assets and their saved texture hashes before postMessage
    // can clone the entire personal library into the lighting worker.
    return { kind: 'lighting-keys' as const, project, assets: indirectProjectAssets(project, modelsById, surfaceMaterialsById) }
  }, [designMode, voxelLighting, sourceFloors, lightDirection, surfaceAssignments, modelAssetVersion, preparedSkirtingProfile])
  const countLightingKey = useCallback(() => {
    if (viewportScene.current) recordViewportLightingWork(viewportScene.current, 'cacheKeyRequests')
  }, [])
  const lightingCacheKeys = useLightingCacheKeys(lightingKeyInput, countLightingKey)
  const indirectCacheSettings = useMemo<IndirectLightingSettings>(() => ({
    skyMode:renderOptions.skyMode,skyStrength:renderOptions.skyStrength,diffuseBounces:renderOptions.diffuseBounces,
    diffuseProbeResolution,
    daylightBounceStrength: renderOptions.daylightBounceStrength,
    daylight: renderOptions.daylight, lights: renderOptions.lights,
    get shadows() { return lightingView==='custom'?sceneShadowControl.get():customShadowSettings.current.shadows },
    // Save the current display preference without making it a bake dependency.
    get lightShadows() { return lightingView==='custom'?lightShadowControl.get():customShadowSettings.current.lightShadows },
    hideRoofs: renderOptions.hideRoofs, floorSlabs: renderOptions.floorSlabs,
    ambientTerm: authoredRenderOptions.ambientTerm, nightAmbientTerm: authoredRenderOptions.nightAmbientTerm,
    softAmbientShading: renderOptions.softAmbientShading,
    softAmbientStrength: renderOptions.softAmbientStrength, groundPlane: renderOptions.groundPlane,
  }), [sceneShadowControl, lightShadowControl, lightingView, renderOptions.skyMode,renderOptions.skyStrength,renderOptions.diffuseBounces,renderOptions.daylight, renderOptions.lights, renderOptions.hideRoofs,
    renderOptions.floorSlabs, authoredRenderOptions.ambientTerm, authoredRenderOptions.nightAmbientTerm, renderOptions.softAmbientShading, renderOptions.softAmbientStrength,
    renderOptions.groundPlane, renderOptions.daylightBounceStrength, diffuseProbeResolution])
  // Plan label positions, selection and camera state don't change lighting.
  const indirectLightingRevision = useMemo(() => designMode ? '' : JSON.stringify({
    floors, surfaceAssignments, lightDirection, modelAssetVersion, skirtingProfile: preparedSkirtingProfile,
    daylight: renderOptions.daylight, lights: renderOptions.lights,
    shadows: renderOptions.shadows,
    hideRoofs: renderOptions.hideRoofs, floorSlabs: renderOptions.floorSlabs,
    // Local shadow maps are a display option; captures use independent visibility.
    lightingSettings: { ...indirectCacheSettings, shadows: undefined, lightShadows: undefined, ambientTerm: undefined, nightAmbientTerm: undefined },
  }, (key, value) => key === 'labelPosition' ? undefined : value), [designMode, floors, surfaceAssignments, lightDirection, modelAssetVersion, renderOptions.daylight,
    renderOptions.lights, renderOptions.shadows, renderOptions.hideRoofs,
    renderOptions.floorSlabs, indirectCacheSettings, preparedSkirtingProfile])
  // Furniture transforms are receiver-only in the first modelling mode. Wall
  // openings are already part of the wall geometry key, including door/window
  // placement, so their cuts still invalidate transport immediately.
  const modellingLightingRevision = modellingLighting ? JSON.stringify([floorGeometryStatusKey, roofGeometryKey,
    floors.map(floor => [floor.id, floor.ceilingMode]), surfaceAssignments,
    renderOptions.hideRoofs, renderOptions.floorSlabs]) : ''
  const experimentalHybridRevision = useMemo(() => developerLighting && !designMode
    ? indirectLightingStructureKey(JSON.stringify({ floors, surfaceAssignments, modelAssetVersion, hideRoofs: renderOptions.hideRoofs,
      floorSlabs: renderOptions.floorSlabs, groundPlane: renderOptions.groundPlane }))
    : '', [developerLighting, designMode, floors, surfaceAssignments, modelAssetVersion, renderOptions.hideRoofs, renderOptions.floorSlabs, renderOptions.groundPlane])
  const exteriorOpenings = useMemo(() => !lumen && !sixRaySelected ? [] : renderedFloors.flatMap(({ floor, geometryContextWalls,rooms }) =>
    geometryContextWalls.filter(wall => wall.kind === 'external').flatMap(wall => {
      const { unit, normal } = getWallBasis(wall)
      const exteriorOffset=wall.thickness*.5*getExteriorWallSide(wall,rooms)
      return (wall.openings ?? []).map(opening => ({
        id: opening.id, width: opening.width, height: opening.height,
        center: [wall.start.x + unit.x * opening.center, floor.elevation + opening.bottom + opening.height / 2,
          wall.start.y + unit.y * opening.center],
        normal: [normal.x, 0, normal.y], u: [unit.x, 0, unit.y], v: [0, 1, 0], exteriorOffset,
      }))
    })), [lumen, renderedFloors, sixRaySelected])
  const roomOcclusionRevision = useMemo(() => designMode ? '' : indirectLightingStructureKey(JSON.stringify({ floors, surfaceAssignments, modelAssetVersion })),
    [designMode, floors, surfaceAssignments, modelAssetVersion])
  const storeyInputs = useMemo(() => preparedFloors.map(data => ({
    data,
    exteriorSides: getExteriorWallSidesByWallId(data.geometryContextWalls, data.rooms),
    openingDepths: getWallOpeningDepthsByModelId(data.geometryContextWalls),
  })), [preparedFloors])
  const storeyRequest = useMemo(() => ({
    kind: 'storeys' as const, floors: storeyInputs,
    assemblyFloorIds: renderOptions.floorSlabs
      ? preparedFloors.map(data => data.floor.id)
      : [],
    roofContacts: wallClippingRoofs.flatMap(candidate => candidate.roof.clipsGeometry === false ? [] :
      candidate.abuttingWalls.map(({wall}) => ({ floorId: candidate.floorId, wallId: wall.id,
        faces: getRoofRenderableOuterFaces(candidate.resolved) }))),
    wallBodyPerimeters: WALL_BODY_PERIMETER_MESH_ENABLED, roomSurfaces: ROOM_SURFACE_WALL_RENDERER_ENABLED,
  }), [storeyInputs, preparedFloors, renderOptions.floorSlabs, wallClippingRoofs])
  const preparedStoreys = useBuildingStoreys(storeyRequest)
  const storeyGeometry = preparedStoreys.value
  const stairWallCuts = useMemo(() => {
    const cuts = new Map<string, StairWallCutFace[]>()
    for (const floor of floors) {
      const faces = getStairWallCutFaces(floor, modelsById)
      if (faces.length) cuts.set(floor.id, faces)
    }
    return cuts
    // Model definitions can change when saved stair varieties are edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floors, modelAssetVersion])
  const gableAssemblyKey = JSON.stringify([...storeyGeometry.values()].flatMap(storey => storey.assembly
    ? [{ bottom: storey.assembly.bottom, top: storey.assembly.top, footprints: storey.assembly.footprints }] : []))
  const gableAssemblies = useMemo(() => JSON.parse(gableAssemblyKey), [gableAssemblyKey])
  const preparedGables = useBuildingGables(roofRoomFloors, wallClippingRoofs, buildingRoomVolumes, gableAssemblies,
    roofGeometryKey + roofRoomGeometryKey)
  const roofGables = preparedGables.value
  const [isLevelPreparationPending, setIsLevelPreparationPending] =
    useState(canPrepareLevelsInWorkers)

  useEffect(() => {
    const controller = new AbortController()
    const floorsToPrepare = floorEntries
      .filter(({ data }) => !data)
      .map(({ floor }) => floor)
    const preparationTarget =
      typeof Worker === 'undefined' || floorsToPrepare.length === 0
        ? 'main thread'
        : 'workers'

    setIsLevelPreparationPending(true)
    if (floorsToPrepare.length === 0) {
      const nextPreparedFloors = floorEntries.map(({ data }) => data!)
      preparedFloorCacheRef.current.clear()
      floorEntries.forEach(({ floor, geometryKey, structureKey }, index) => {
        preparedFloorCacheRef.current.set(floor.id, {
          data: nextPreparedFloors[index], geometryKey, structureKey,
        })
      })
      setIsLevelPreparationPending(false)
      return () => controller.abort()
    }
    const timer = window.setTimeout(() => {
      const startedAt = performance.now()
      recordEngineLog(
        'level-preparation-start',
        `${floorsToPrepare.length}/${geometryFloors.length} changed floors on ${preparationTarget}`,
      )
      emitEngineActivity({
        message: `Preparing ${pluralize(
          floorsToPrepare.length,
          'floor',
        )} on ${preparationTarget}...`,
        minimumVisibleMs: 700,
      })

      prepareRenderedFloorsInWorkers(floorsToPrepare, {
        signal: controller.signal,
      })
      .then((changedFloors) => {
        if (controller.signal.aborted) return
        const changedById = new Map(changedFloors.map(data => [data.floor.id, data]))
        const nextPreparedFloors = floorEntries.map(({ data, floor }) =>
          changedById.get(floor.id) ?? data!)
        preparedFloorCacheRef.current.clear()
        floorEntries.forEach(({ floor, geometryKey, structureKey }, index) => {
          preparedFloorCacheRef.current.set(floor.id, {
            data: nextPreparedFloors[index], geometryKey, structureKey,
          })
        })
        setRenderedFloors(nextPreparedFloors)
        setIsLevelPreparationPending(false)
        recordEngineLog(
          'level-preparation-complete',
          `${changedFloors.length}/${geometryFloors.length} changed floors in ${Math.round(
            performance.now() - startedAt,
          )}ms`,
        )
      })
      .catch((error) => {
        if (controller.signal.aborted) {
          return
        }

        console.warn('Worker level preparation failed; retaining previous geometry.', error)
        setIsLevelPreparationPending(false)
        recordEngineLog(
          'level-preparation-worker-failed',
          error instanceof Error ? error.message : String(error),
        )
        emitEngineActivity({ message: 'Floor update failed. Previous geometry retained.', minimumVisibleMs: 5000 })
      })
    }, 80)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [geometryFloors])
  const renderedFloorsById = useMemo(
    () =>
      new Map(
        renderedFloors.map((renderedFloor) => [
          renderedFloor.floor.id,
          renderedFloor,
        ]),
      ),
    [renderedFloors],
  )
  const activeRenderedFloor = renderedFloorsById.get(activeFloorId) ?? null
  const objectFrustumCullingEnabled = renderOptions.occlusionCulling
  const occlusionCullingEnabled = false
  const visibleRenderedFloors = useMemo(
    // The floor immediately below supplies the active floor's solid slab.
    // Its walls are drawn separately as non-interactive reference lines.
    () =>
      showAllFloorsInScene
        ? renderedFloors
        : (renderOptions.floorSlabs
            ? floors.filter(
                (floor) =>
                  floor.id === activeFloorId || floor.id === floorBelowActive?.id,
              )
            : floors.filter((floor) => floor.id === activeFloorId)
          )
            .map((floor) => renderedFloorsById.get(floor.id))
            .filter((floor): floor is RenderedFloorData => Boolean(floor)),
    [
      activeFloorId,
      floorBelowActive?.id,
      floors,
      renderedFloors,
      renderedFloorsById,
      renderOptions.floorSlabs,
      showAllFloorsInScene,
    ],
  )
  const activeFloorElevation = activeFloor?.elevation ?? null
  const inheritedRoofRenderedFloors = useMemo(() => {
    if (showAllFloorsInScene || renderOptions.roofsOnly || activeFloorElevation === null) return []
    const visibleFloorIds = new Set([activeFloorId])
    const roofFloorIds = new Set(wallClippingRoofs.flatMap(candidate => {
      if (candidate.floorId === activeFloorId ||
        candidate.floorTopElevation > activeFloorElevation + 0.001) return []
      const top = Math.max(...candidate.resolved.structuralFaces.flatMap(face => face.map(([, y]) => y)))
      return top > activeFloorElevation + 0.001 ? [candidate.floorId] : []
    }))
    return renderedFloors.filter(({ floor }) =>
      roofFloorIds.has(floor.id) && !visibleFloorIds.has(floor.id))
  }, [activeFloorElevation, activeFloorId, renderedFloors, renderOptions.roofsOnly,
    showAllFloorsInScene, wallClippingRoofs])
  const sceneBounds = useMemo(() => getSceneBounds(floors), [floors])
  const navigationBounds = useMemo(() => modelCameraBounds(floors, modelsById, showImages), [floors, modelAssetVersion, showImages])
  const groundPlaneBounds = useMemo(
    () =>
      renderOptions.groundPlane
        ? getFloorsPlaneBounds(floors)
        : null,
    [renderOptions.groundPlane, floors],
  )
  const groundBounceCutouts = useMemo(() => {
    const groundFloor = floorsByElevation[0]
    return voxelLighting && groundPlaneBounds && groundFloor ? getFloorSlabFootprints(groundFloor) : undefined
  }, [floorsByElevation, groundPlaneBounds, voxelLighting])
  const activeLocalLightLimit = isXrPresenting
    ? Math.min(localLightLimit, XR_MAX_REALTIME_LOCAL_LIGHTS)
    : designMode ? 0 : cameraLightBudgetEnabled ? localLightLimit : INDIRECT_MAX_LOCAL_LIGHTS
  const capacities = useMemo(() => getLocalLightPoolCapacities(renderedFloors, activeLocalLightLimit, 0),
    [renderedFloors, activeLocalLightLimit])
  const shaderWarmupKey = useMemo(
    () =>
      JSON.stringify({
        // Floor count, wall kinds and visible geometry are covered by the
        // material/resource scans. Changing houses must not discard reusable
        // programs just because the next building has another storey.
        shadows: renderOptions.shadows && !isXrPresenting,
        skybox: !designMode && renderOptions.skybox,
        lights: designMode ? null : capacities,
      }),
    [
      isXrPresenting,
      designMode,
      capacities,
      renderOptions.shadows,
      renderOptions.skybox,
    ],
  )
  const lightIndicator = useMemo(() => {
    const scopedFloors = visibleRenderedFloors.map(data => data.floor)
    const scopedLightModels = scopedFloors.flatMap((floor) =>
      (floor.models ?? []).filter((model) =>
        Boolean(modelsById.get(model.modelId)?.isLight),
      ),
    )

    return {
      contributing: renderOptions.lights ? scopedLightModels.filter(
        (model) => model.lightEnabled !== false && localLightIds.has(model.id),
      ).length : 0,
      total: scopedLightModels.length,
    }
  }, [visibleRenderedFloors, localLightIds, renderOptions.lights])
  useEffect(() => {
    const latestStats = latestRendererStatsRef.current

    stallSnapshotRef.current = [
      `lights ${lightIndicator.contributing}/${lightIndicator.total}`,
      cameraLightBudgetEnabled ? `camera light limit ${localLightLimit}` : 'all lights',
      `floors ${visibleRenderedFloors.length}`,
      sceneShadowControl.get() ? 'scene shadows on' : 'scene shadows off',
      lightShadowControl.get() ? 'light shadows on' : 'light shadows off',
      renderOptions.ambientOcclusion
        ? `AO ${renderOptions.ambientOcclusionIntensity.toFixed(2)}`
        : 'AO off',
      objectFrustumCullingEnabled
        ? 'object frustum culling on'
        : 'object frustum culling off',
      `ambient ${ambientTerm.toFixed(2)}`,
      renderOptions.bakedLightmaps ? 'baked lightmaps on' : 'baked lightmaps off',
      renderOptions.lights ? 'lights on' : 'lights off',
      latestStats
        ? `${latestStats.programs} shaders, ${latestStats.calls} calls, ${latestStats.textures} tex`
        : 'stats pending',
    ].join(' | ')
  }, [
    sceneShadowControl,
    lightShadowControl,
    lightIndicator.contributing,
    lightIndicator.total,
    localLightLimit,
    cameraLightBudgetEnabled,
    renderOptions.ambientOcclusion,
    renderOptions.ambientOcclusionIntensity,
    ambientTerm,
    renderOptions.bakedLightmaps,
    renderOptions.lightShadows,
    renderOptions.lights,
    objectFrustumCullingEnabled,
    renderOptions.shadows,
    visibleRenderedFloors.length,
  ])
  // Lighting/status updates must not allocate new cutout arrays: those arrays
  // are the dependency keys for floors, ceilings, slabs and picking surfaces.
  const floorSurfaceInputs = useMemo(() => new Map(visibleRenderedFloors.map(({ floor, roomSurfacePolygonsBySignature, rooms }) => {
    const floorIndex = floorsByElevation.findIndex(
      (candidateFloor) => candidateFloor.id === floor.id,
    )
    const upperFloor =
      floorIndex >= 0 ? floorsByElevation[floorIndex + 1] ?? null : null
    const ceilingModeByRoom = new Map(
      floor.rooms.map(room => [room.signature, room.ceilingMode]),
    )
    const ceilingRoomSignatures = new Set(rooms
      .filter(room => Boolean(upperFloor) ||
        (ceilingModeByRoom.get(room.signature) ?? floor.ceilingMode ?? 'horizontal') !== 'open')
      .map(room => room.signature))
    const hasHorizontalCeiling = ceilingRoomSignatures.size > 0
    const lowerFloor =
      floorIndex > 0 ? floorsByElevation[floorIndex - 1] ?? null : null
    const floorStairOpenings = lowerFloor ? getStairSlabOpenings(lowerFloor, floor, floors, modelsById) : []
    const floorOpenings: PlanCutout[] = [
      ...floorStairOpenings,
      ...getRoofCeilingCutouts(
        wallClippingRoofs.map(candidate => candidate.resolved),
        floor.elevation,
      ),
    ]
    const { slabOpenings, ceilingOpenings, bevels } = getStairCeilingProfile(floor, upperFloor, floors, modelsById)
    const ceilingRoofCutouts = getRoomCeilingCutouts(
      buildingRoomVolumes.cuts,
      floor.id,
      floor.elevation + floor.roomHeight - CEILING_VERTICAL_OVERLAP_METERS,
      CEILING_VISUAL_OVERLAP_METERS,
    )
    const slabRoofCutouts = getRoofCeilingCutouts(
      wallClippingRoofs.map((candidate) => candidate.resolved),
      upperFloor?.elevation ?? floor.elevation + floor.roomHeight,
    )
    const roomCeilingCoverage = voxelLighting && upperFloor ? rooms.flatMap(room => {
      if (!ceilingRoomSignatures.has(room.signature)) return []
      const polygon = getRenderableRoomPolygon(room, roomSurfacePolygonsBySignature)
      return polygon ? subtractPlanCutouts(
        getOffsetFootprint(polygon, CEILING_VISUAL_OVERLAP_METERS),
        [...ceilingOpenings, ...ceilingRoofCutouts],
      ) : []
    }) : undefined
    return [floor.id, { upperFloor, ceilingRoomSignatures, hasHorizontalCeiling, floorStairOpenings, floorOpenings, slabOpenings, bevels, ceilingOpenings, ceilingRoofCutouts, slabRoofCutouts, roomCeilingCoverage }] as const
  })), [visibleRenderedFloors, floorsByElevation, floors, wallClippingRoofs, buildingRoomVolumes.cuts, modelAssetVersion, voxelLighting])
  const ceilingMountAreas = useMemo(() => new Map(visibleRenderedFloors.flatMap(({ floor, rooms }) =>
    placementModel?.placement === 'ceiling-mounted' || floor.models.some(model => modelsById.get(model.modelId)?.placement === 'ceiling-mounted')
      ? [[floor.id, getCeilingMountArea(floor, floors, rooms, modelsById)] as const] : [])),
  [floors, modelAssetVersion, placementModel?.placement, visibleRenderedFloors])
  const floorTops = useMemo(() => {
    const tops = new Map<string, ReturnType<typeof prepareFloorTopSurfaces>>()
    if (renderOptions.roofsOnly) return tops
    for (const data of visibleRenderedFloors) {
      const floorId = data.floor.id
      if (!showAllFloorsInScene && floorId !== activeFloorId) continue
      const input = floorSurfaceInputs.get(floorId)!
      tops.set(floorId, prepareFloorTopSurfaces(data, input.floorOpenings, input.floorStairOpenings,
        surfaceAssignments, dormerInteriors.floorRecesses, !showAllFloorsInScene, settings))
    }
    return tops
  }, [renderOptions.roofsOnly, visibleRenderedFloors, showAllFloorsInScene, activeFloorId, floorSurfaceInputs,
    surfaceAssignments, dormerInteriors.floorRecesses, modelAssetVersion, settings])
  const scenePreparationPending =
    preparedBuildingRooms.pending || preparedGables.pending || preparedStoreys.pending ||
    isRoofGeometryPending || isCooperativePreparationPending ||
    isWallGeometryPending ||
    isLevelPreparationPending ||
    (isShaderWarmupPending && !vxgiOwnsPreview) ||
    isTexturePreloadPending ||
    isAssetLoadPending
  const scenePreparationPendingReasons = useMemo(
    () =>
      [
        isShaderWarmupPending && !vxgiOwnsPreview ? 'shader-warmup' : null,
        isTexturePreloadPending ? 'texture-preload' : null,
        isAssetLoadPending ? 'asset-load' : null,
        isLevelPreparationPending ? 'level-preparation' : null,
        isWallGeometryPending ? 'wall-clipping' : null,
        isRoofGeometryPending ? 'roof-assembly' : null,
        isCooperativePreparationPending ? 'scene-geometry' : null,
        preparedBuildingRooms.pending ? 'room-volumes' : null,
        preparedGables.pending ? 'roof-gables' : null,
        preparedStoreys.pending ? 'storey-geometry' : null,
      ].filter((reason): reason is string => Boolean(reason)),
    [
      isAssetLoadPending,
      isLevelPreparationPending,
      isWallGeometryPending,
      isRoofGeometryPending,
      isCooperativePreparationPending,
      isShaderWarmupPending,
      vxgiOwnsPreview,
      isTexturePreloadPending,
      preparedBuildingRooms.pending,
      preparedGables.pending,
      preparedStoreys.pending,
    ],
  )
  const initialScenePreparationPending =
    scenePreparationPending && !initialScenePreparationComplete && !opaqueSceneReady
  const shaderWarmupBlocked = isTexturePreloadPending || isAssetLoadPending || isLevelPreparationPending || isWallGeometryPending || isRoofGeometryPending || isCooperativePreparationPending || preparedBuildingRooms.pending || preparedGables.pending || preparedStoreys.pending
  const pathSceneRevision = useMemo(() => ({}), [sourceFloors, surfaceAssignments, modelAssetVersion,
    renderedFloors, floorGeometryStatusKey, roofGeometryKey, renderOptions.hideRoofs, renderOptions.floorSlabs,
    renderOptions.groundPlane, settings, sceneRevision, preparedSkirtingProfile])
  useEffect(() => {
    // VXGI needs the shared house geometry and assets, without a prepared WebGL frame.
    if (vxgiOwnsPreview && preparingAllFloors && !shaderWarmupBlocked) finishProjectPresentation()
  }, [vxgiOwnsPreview, preparingAllFloors, shaderWarmupBlocked, finishProjectPresentation])
  const navigationLocked =
    isTransformingModel || isXrPresenting
  const touchDevice = useViewerTouchDevice()
  const [editorTouchInput] = useState(createViewerTouchInput)
  const showEditorTouchControls = !readOnly && touchDevice && !basicSceneDiagnostic && !isXrPresenting
  const editorTouchSuspended = navigationLocked || suspended || projectPreparing ||
    Boolean(placementModel || roofPlacementPreview || contextMenu || isRenderMenuOpen)
  const updateShaderWarmupPending = useCallback((isPending: boolean) => {
    // Readiness releases the prepared display. Deferring it in a transition
    // can leave that display held after the underlying work has completed.
    setIsShaderWarmupPending(isPending)
  }, [])
  const updateTexturePreloadPending = useCallback((isPending: boolean) => {
    setIsTexturePreloadPending(isPending)
  }, [])
  const updateAssetLoadPending = useCallback((isPending: boolean) => {
    setIsAssetLoadPending(isPending)
  }, [])

  const showEngineStatus = useCallback(
    (message: string, minimumVisibleMs = 1100) => {
      latestEngineActivityIdRef.current += 1
      const activityId = latestEngineActivityIdRef.current
      const indicator = engineStatusRef.current

      if (
        message !== 'Engine idle' &&
        !message.startsWith('Main thread stalled')
      ) {
        lastEngineActivityRef.current = {
          message,
          time: performance.now(),
        }
      }

      recordEngineLog('status', message, stallSnapshotRef.current)

      if (indicator) {
        indicator.dataset.engineMessage = message
        refreshEngineStatus(indicator)
      }

      if (engineStatusTimerRef.current !== null) {
        window.clearTimeout(engineStatusTimerRef.current)
      }

      engineStatusTimerRef.current = window.setTimeout(() => {
        if (latestEngineActivityIdRef.current === activityId) {
          const currentIndicator = engineStatusRef.current

          if (currentIndicator) {
            currentIndicator.dataset.engineMessage = 'Engine idle'
            refreshEngineStatus(currentIndicator)
          }

          engineStatusTimerRef.current = null
        }
      }, minimumVisibleMs)
    },
    [],
  )

  useEffect(() => {
    if (!scenePreparationPending) {
      setInitialScenePreparationComplete(true)
      return undefined
    }

    if (!initialScenePreparationPending) {
      return undefined
    }

    const pendingReasons = scenePreparationPendingReasons.join(', ') || 'unknown'
    const timeoutId = window.setTimeout(() => {
      recordEngineLog(
        'scene-preparation-timeout',
        pendingReasons,
        stallSnapshotRef.current,
      )
      showEngineStatus('Scene preparation continuing in background...', 700)
    }, SCENE_PREPARATION_TIMEOUT_MS)

    return () => {
      window.clearTimeout(timeoutId)
    }
  }, [
    initialScenePreparationPending,
    scenePreparationPending,
    scenePreparationPendingReasons,
    showEngineStatus,
  ])

  const updateRenderOption = (option: RenderToggleOption) => {
    const nextEnabled = !renderOptions[option]
    if (option === 'daylight' && viewportScene.current) {
      const scene = viewportScene.current
      // Gate before React changes material/light features, rather than waiting
      // for the cooperative shader scan after an unprepared display draw.
      requestShaderWarmup(scene)
      if (!nextEnabled) {
        scene.traverse(object => {
          if (object instanceof Light && ['sun-light', 'ambient-fill', 'ambient-sky-fill'].includes(object.userData.houseDesignerRole)) object.intensity = 0
        })
        const indirect = scene.userData.getIndirectUniforms?.()
        if (indirect) { indirect.hdGIDisplayStrength.value = 0; indirect.hdGIIndoorFill.value = renderOptions.nightAmbientTerm }
        if (scene.background instanceof Color) scene.background.set(settings.backgroundColor ?? '#020617')
      }
    }
    const activityMessage = (() => {
      if (option === 'lightShadows') {
        return nextEnabled
          ? 'Preparing light shadow maps...'
          : 'Disabling light shadow maps...'
      }

      if (option === 'shadows') {
        return nextEnabled
          ? 'Preparing scene shadows...'
          : 'Disabling scene shadows...'
      }

      if (option === 'ambientOcclusion') {
        return nextEnabled
          ? 'Preparing ambient occlusion pass...'
          : 'Disabling ambient occlusion pass...'
      }

      if (option === 'bakedLightmaps') {
        return nextEnabled
          ? 'Baking floor lightmaps...'
          : 'Disabling baked floor lightmaps...'
      }

      if (option === 'lights') {
        return nextEnabled
          ? 'Preparing local lights...'
          : 'Disabling local lights...'
      }

      return null
    })()

    const applyRenderOptionUpdate = () => {
      renderOptionFrameIdsRef.current = []
      recordEngineLog(
        'render-option-applied',
        `${option} -> ${nextEnabled ? 'on' : 'off'}`,
        stallSnapshotRef.current,
      )
      if (option === 'daylight') onAmbientLightingChange?.({ ...ambientLightingPreferences(authoredRenderOptions), daylight: nextEnabled })
      setRenderOptions((currentOptions) => {
        const enabled = !currentOptions[option]
        return {
          ...currentOptions,
          [option]: enabled,
          ...(enabled && option === 'frontFaceOnly' ? { rearFaceOnly: false } : {}),
          ...(enabled && option === 'rearFaceOnly' ? { frontFaceOnly: false } : {}),
          ...(enabled && option === 'hideRoofs' ? { roofsOnly: false } : {}),
          ...(enabled && option === 'roofsOnly' ? { hideRoofs: false } : {}),
        }
      })
    }

    renderOptionFrameIdsRef.current.forEach((frameId) => {
      window.cancelAnimationFrame(frameId)
    })
    renderOptionFrameIdsRef.current = []

    if (!activityMessage || option === 'lightShadows' || option === 'ambientOcclusion') {
      applyRenderOptionUpdate()
      return
    }

    recordEngineLog(
      'render-option-requested',
      `${option} -> ${nextEnabled ? 'on' : 'off'}`,
      stallSnapshotRef.current,
    )

    showEngineStatus(activityMessage, 2500)

    const firstFrameId = window.requestAnimationFrame(() => {
      const secondFrameId = window.requestAnimationFrame(applyRenderOptionUpdate)
      renderOptionFrameIdsRef.current = [secondFrameId]
    })
    renderOptionFrameIdsRef.current = [firstFrameId]
  }
  const updateAmbientTerm = (ambientTerm: number) => {
    const clampedAmbientTerm = Math.max(0, Math.min(0.85, ambientTerm))
    onAmbientLightingChange?.({ ...ambientLightingPreferences(renderOptions),
      [renderOptions.daylight ? 'ambientTerm' : 'nightAmbientTerm']: clampedAmbientTerm })

    recordEngineLog(
      'render-option-applied',
      `ambientTerm -> ${clampedAmbientTerm.toFixed(2)}`,
      stallSnapshotRef.current,
    )
    setRenderOptions((currentOptions) => ({
      ...currentOptions,
      [currentOptions.daylight ? 'ambientTerm' : 'nightAmbientTerm']: clampedAmbientTerm,
    }))
  }
  const updateSoftAmbientStrength = (strength: number) => {
    const softAmbientStrength = Math.max(0, Math.min(1.5, strength))
    recordEngineLog(
      'render-option-applied',
      `softAmbientStrength -> ${softAmbientStrength.toFixed(2)}`,
      stallSnapshotRef.current,
    )
    setRenderOptions((currentOptions) => ({
      ...currentOptions,
      softAmbientStrength,
    }))
  }
  const updateAmbientOcclusionIntensity = (ambientOcclusionIntensity: number) => {
    const clampedAmbientOcclusionIntensity = Math.max(
      0,
      Math.min(3, ambientOcclusionIntensity),
    )

    recordEngineLog(
      'render-option-applied',
      `ambientOcclusionIntensity -> ${clampedAmbientOcclusionIntensity.toFixed(2)}`,
      stallSnapshotRef.current,
    )
    setRenderOptions((currentOptions) => ({
      ...currentOptions,
      ambientOcclusionIntensity: clampedAmbientOcclusionIntensity,
    }))
  }
  const setTransformingModel = useCallback((isTransforming: boolean) => {
    isTransformingModelRef.current = isTransforming
    setIsTransformingModel(isTransforming)
  }, [])
  const updateFps = useCallback((nextFps: number) => {
    const indicator = fpsIndicatorRef.current

    if (indicator) {
      indicator.textContent = `${nextFps} FPS`
    }
  }, [])
  const updateRendererStats = useCallback(
    (nextStats: RendererStats) => {
      latestRendererStatsRef.current = nextStats
      const lastLoggedRendererStats = lastLoggedRendererStatsRef.current

      if (
        !lastLoggedRendererStats ||
        Math.abs(nextStats.programs - lastLoggedRendererStats.programs) > 0 ||
        Math.abs(nextStats.textures - lastLoggedRendererStats.textures) >= 2 ||
        Math.abs(nextStats.geometries - lastLoggedRendererStats.geometries) >= 3 ||
        Math.abs(nextStats.calls - lastLoggedRendererStats.calls) >= 8
      ) {
        recordEngineLog(
          'renderer-stats',
          `${nextStats.programs} shaders, ${nextStats.calls} calls, ${nextStats.geometries} geo, ${nextStats.textures} tex, ${nextStats.triangles.toLocaleString()} tris`,
          stallSnapshotRef.current,
        )
        lastLoggedRendererStatsRef.current = nextStats
      }

      const previousShaderProgramCount = previousShaderProgramCountRef.current

      if (
        previousShaderProgramCount !== null &&
        nextStats.programs > previousShaderProgramCount
      ) {
        const addedPrograms = nextStats.programs - previousShaderProgramCount

        recordEngineLog(
          'shader-programs-added',
          `${addedPrograms} added; total ${nextStats.programs}`,
          stallSnapshotRef.current,
        )
        if (!vxgiOwnsPreview) showEngineStatus(`Compiling ${pluralize(addedPrograms, 'shader')}...`, 1400)
      }

      previousShaderProgramCountRef.current = nextStats.programs

      if (shaderIndicatorRef.current) {
        shaderIndicatorRef.current.textContent = `${nextStats.programs} shaders`
      }

      if (callsIndicatorRef.current) {
        callsIndicatorRef.current.textContent = `${nextStats.calls} calls`
      }

      if (resourcesIndicatorRef.current) {
        resourcesIndicatorRef.current.textContent =
          `${nextStats.geometries} geo / ${nextStats.textures} tex`
      }

      if (trianglesIndicatorRef.current) {
        trianglesIndicatorRef.current.textContent =
          `${nextStats.triangles.toLocaleString()} tris`
      }
    },
    [showEngineStatus, vxgiOwnsPreview],
  )
  const updateLocalLightIds = useCallback((nextLightIds: ReadonlySet<string>) => {
    setLocalLightIds((currentLightIds) =>
      setIdsEqual(currentLightIds, nextLightIds) ? currentLightIds : nextLightIds,
    )
  }, [])
  const updateLocalLightLimit = useCallback((nextLightLimit: number, nextShadowLimit: number) => {
    setLocalLightLimit((currentLightLimit) =>
      currentLightLimit === nextLightLimit ? currentLightLimit : nextLightLimit,
    )
    setLocalShadowLightLimit(nextShadowLimit)
  }, [])
  const registerPickTarget = useCallback((target: PickTarget) => {
    pickTargetsRef.current = [...pickTargetsRef.current, target]

    return () => {
      pickTargetsRef.current = pickTargetsRef.current.filter(
        (candidateTarget) => candidateTarget.object !== target.object,
      )
    }
  }, [])

  useEffect(() => {
    ensureEngineLogApi()
    recordEngineLog(
      'engine-log-ready',
      'Use window.houseDesignerEngineLog.table() or window.houseDesignerWallRenderDebug.table()',
    )
  }, [])

  useEffect(
    () =>
      subscribeEngineActivity(({ message, minimumVisibleMs }) => {
        showEngineStatus(message, minimumVisibleMs)
      }),
    [showEngineStatus],
  )

  useEffect(() => {
    let frameId = 0
    let lastFrameTime = performance.now()

    const detectStall = (frameTime: number) => {
      const stalledMs = frameTime - lastFrameTime

      if (stalledMs >= MAIN_THREAD_STALL_THRESHOLD_MS) {
        const lastActivity = lastEngineActivityRef.current
        const lastActivityAgeSeconds = Math.max(
          0,
          (performance.now() - lastActivity.time) / 1000,
        )
        const stallSeconds = (stalledMs / 1000).toFixed(1)
        const activityContext =
          lastActivityAgeSeconds < 12
            ? ` after ${lastActivity.message.replace(/\.\.\.$/, '')}`
            : ''

        recordEngineLog(
          'main-thread-stall',
          `${stallSeconds}s${activityContext}`,
          stallSnapshotRef.current,
        )
        console.warn(
          `[HouseDesigner] Main thread stalled for ${stallSeconds}s${activityContext}. ${stallSnapshotRef.current}`,
        )
        if (
          frameTime - lastVisibleStallStatusTimeRef.current >=
          MAIN_THREAD_STALL_STATUS_COOLDOWN_MS
        ) {
          lastVisibleStallStatusTimeRef.current = frameTime
          showEngineStatus(
            `Main thread stalled for ${stallSeconds}s${activityContext}`,
            4200,
          )
        }
      }

      lastFrameTime = frameTime
      frameId = window.requestAnimationFrame(detectStall)
    }

    frameId = window.requestAnimationFrame(detectStall)

    return () => {
      window.cancelAnimationFrame(frameId)
    }
  }, [showEngineStatus])

  useEffect(() => {
    if (typeof PerformanceObserver === 'undefined') {
      return undefined
    }

    const observer = new PerformanceObserver((list) => {
      list.getEntries().forEach((entry) => {
        if (entry.duration < MAIN_THREAD_STALL_THRESHOLD_MS) {
          return
        }

        const duration = `${entry.duration.toFixed(0)}ms`

        recordEngineLog('browser-long-task', duration, stallSnapshotRef.current)
        console.warn(`[HouseDesigner] Browser long task ${duration}. ${stallSnapshotRef.current}`)
      })
    })

    try {
      observer.observe({ entryTypes: ['longtask'] })
    } catch {
      return undefined
    }

    return () => {
      observer.disconnect()
    }
  }, [])

  useEffect(
    () => () => {
      if (engineStatusTimerRef.current !== null) {
        window.clearTimeout(engineStatusTimerRef.current)
      }

      renderOptionFrameIdsRef.current.forEach((frameId) => {
        window.cancelAnimationFrame(frameId)
      })
      renderOptionFrameIdsRef.current = []
    },
    [],
  )

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      showEngineStatus('Constructing geometry...', 900)
    }, 0)

    return () => {
      window.clearTimeout(timeoutId)
    }
  }, [floorGeometryStatusKey, showEngineStatus])

  const postprocessingExpected =
    !basicSceneDiagnostic && !isXrPresenting && !(readOnly && viewerTouchDevice) &&
    !(renderOptions.wireframe && renderOptions.wireframeHiddenSurfaces)
  const postprocessingEnabled = effectsStarted && postprocessingExpected && !vxgiOwnsPreview
  const [wallMaskStrength] = useState<RoomWallShading>(() => ({ value: 0 }))
  useLayoutEffect(() => {
    wallMaskStrength.value = renderOptions.ambientOcclusion && !renderOptions.wireframe ? ROOM_SURFACE_SHADE_STRENGTH : 0
  }, [wallMaskStrength, renderOptions.ambientOcclusion, renderOptions.wireframe])
  const postprocessingEffects = useMemo(() => <>
    <N8AO
      ref={configureAmbientOcclusionPass}
      aoRadius={DESIGN_CONTACT_AO_RADIUS}
      distanceFalloff={1}
      intensity={designMode ? DESIGN_CONTACT_AO_STRENGTH : renderOptions.ambientOcclusionIntensity}
      aoSamples={AMBIENT_OCCLUSION_SETTINGS.aoSamples}
      denoiseSamples={AMBIENT_OCCLUSION_SETTINGS.denoiseSamples}
      denoiseRadius={AMBIENT_OCCLUSION_SETTINGS.denoiseRadius}
      halfRes={AMBIENT_OCCLUSION_SETTINGS.halfRes}
      color={ambientOcclusionColor}
    />
    {developerLighting && !readOnly && !designMode && <LumenViewport />}
    {!readOnly && adaptExposure && <RoomExposure />}
    <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
  </>, [designMode, developerLighting, renderOptions.ambientOcclusionIntensity, readOnly, adaptExposure])
  const fakeAmbientOcclusionEnabled =
    renderOptions.ambientOcclusion && isXrPresenting
  const fakeAmbientOcclusionIntensity = renderOptions.ambientOcclusionIntensity
  const sunShadowsEnabled = renderOptions.shadows && !isXrPresenting
  const designSunShadows = designMode && showDesignSunShadows && sunShadowsEnabled

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === threePaneRef.current)
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange)
  }, [])

  const toggleFullscreen = async () => {
    const pane = threePaneRef.current
    if (!pane) return
    try {
      if (document.fullscreenElement === pane) {
        await document.exitFullscreen()
      } else {
        await pane.requestFullscreen()
      }
    } catch (error) {
      showEngineStatus('Unable to change fullscreen mode.', 3500)
      recordEngineLog('fullscreen-failed', error instanceof Error ? error.message : String(error))
    }
  }

  // Progress and readiness updates do not change the building. Preserve these
  // element identities so React does not revisit every furnished room.
  const buildingScene = useMemo(() => (
    renderOptions.roofsOnly ? renderedFloors.map(({ floor, renderedWalls, rooms }) => (
      <group key={`${sceneRevision}:${floor.id}`}>
        <RoofMeshes
          buildingRoomVolumes={buildingRoomVolumes}
          wallClippingRoofs={wallClippingRoofs}
          floor={floor}
          isActive={floor.id === activeFloorId}
          onRegisterPickTarget={registerPickTarget}
          renderedWalls={renderedWalls}
          rooms={rooms}
          roofFaceSide={roofFaceSide}
          selectedRoofId={selectedRoofId}
          selectedSurface={selectedSurface}
          shadowsEnabled={renderOptions.shadows}
          surfaceAssignments={surfaceAssignments}
          wireframe={renderOptions.wireframe}
        />
      </group>
    )) : visibleRenderedFloors.map((renderedFloor) => {
      const { externalWallFootprintGroups, externalWallUnionWallIds, floor, geometryContextWalls,
        internalWallFootprintGroups, renderedWalls, roomSurfacePolygonsBySignature, rooms, wallBodyOccluders } = renderedFloor
      const isActive = floor.id === activeFloorId
      const { upperFloor, ceilingRoomSignatures, hasHorizontalCeiling, floorStairOpenings, floorOpenings, slabOpenings, bevels, ceilingOpenings, ceilingRoofCutouts, slabRoofCutouts, roomCeilingCoverage } = floorSurfaceInputs.get(floor.id)!
      const topCoverage = upperFloor ? floorTops.get(upperFloor.id)?.coverage : undefined
      const floorHasRoofs = (floor.roofs ?? []).length > 0
      const shouldRenderSlab =
        !showAllFloorsInScene &&
        ((renderOptions.floorSlabs &&
          floor.id === floorBelowActive?.id) ||
          (renderOptions.shadows && isActive && !floorHasRoofs && hasHorizontalCeiling))

      if (showAllFloorsInScene || isActive) {
        return (
          <group key={`${sceneRevision}:${floor.id}`}>
              <FloorRenderBoundary
                floorId={floor.id}
                resetKey={getFloorRenderResetKey(
                  floor,
                  surfaceAssignments,
                )}
              >
              {((showAllFloorsInScene ? renderOptions.floorSlabs && upperFloor : shouldRenderSlab) || bevels.length > 0) ? (
                <CeilingSlab stairFloors={floors}
                  castsShadow={renderOptions.shadows}
                  floor={floor}
                  isSolid={showAllFloorsInScene && renderOptions.floorSlabs}
                  sunShadowBlocker={!showAllFloorsInScene && !floorHasRoofs}
                  onRegisterPickTarget={registerPickTarget}
                  openings={slabOpenings} ceilingOpenings={ceilingOpenings} bevels={bevels}
                  roofCutouts={slabRoofCutouts}
                  roomCeilingCoverage={roomCeilingCoverage}
                  undersideRoofCutouts={ceilingRoofCutouts}
                  selectedSurface={selectedSurface}
                  surfaceAssignments={surfaceAssignments}
                  topCoverage={topCoverage}
                  upperFloor={upperFloor}
                  wireframe={renderOptions.wireframe}
                />
              ) : null}
              <FloorTopSurfaces floor={floor} top={floorTops.get(floor.id)} rooms={rooms}
                surfaceAssignments={surfaceAssignments} selectedSurface={selectedSurface} shadowsEnabled={renderOptions.shadows}
                vxgi={voxelLighting && !liveLighting} wireframe={renderOptions.wireframe} onRegisterPickTarget={registerPickTarget} />
              <BakedFloorLightmap
                daylightEnabled={renderOptions.daylight}
                enabled={renderOptions.bakedLightmaps}
                floor={floor}
                lightDirection={lightDirection}
                roomSurfacePolygonsBySignature={roomSurfacePolygonsBySignature}
                rooms={rooms}
                walls={geometryContextWalls}
                wireframe={renderOptions.wireframe}
              />
              <RoomCeilingFinishes
                ceilingRoomSignatures={ceilingRoomSignatures}
                enabled={hasHorizontalCeiling}
                elevation={floor.elevation}
                floorId={floor.id}
                openings={ceilingOpenings}
                roomSurfacePolygonsBySignature={roomSurfacePolygonsBySignature}
                roomHeight={floor.roomHeight}
                rooms={rooms}
                roofCutouts={ceilingRoofCutouts}
                shadowsEnabled={renderOptions.shadows}
                surfaceAssignments={surfaceAssignments}
                visibleRoomSignatures={null}
                wireframe={renderOptions.wireframe}
              />
              <SelectableRoomSurfaces
                ceilingRoomSignatures={ceilingRoomSignatures}
                showCeiling={hasHorizontalCeiling}
                ceilingOpenings={ceilingOpenings}
                elevation={floor.elevation}
                floorPlane={showAllFloorsInScene ? getFloorPlaneBounds(floor) : null}
                floorId={floor.id}
                floorOpenings={floorOpenings}
                onRegisterPickTarget={registerPickTarget}
                roomHeight={floor.roomHeight}
                roomSurfacePolygonsBySignature={roomSurfacePolygonsBySignature}
                rooms={rooms}
                roofCutouts={ceilingRoofCutouts}
                selectedSurface={selectedSurface}
                visibleRoomSignatures={null}
              />
              <SolidFloorScene
                stairOpenings={floorStairOpenings}
                stairUpperFloorElevation={upperFloor?.elevation}
                daylightEnabled={renderOptions.daylight}
                externalWallFootprintGroups={externalWallFootprintGroups}
                externalWallUnionWallIds={externalWallUnionWallIds}
                fakeAmbientOcclusionEnabled={fakeAmbientOcclusionEnabled}
                fakeAmbientOcclusionIntensity={fakeAmbientOcclusionIntensity}
                floor={floor}
                frustumCullingEnabled={objectFrustumCullingEnabled}
                internalWallFootprintGroups={internalWallFootprintGroups}
                isSelectedModel={isModelSelected}
                lightMarkersVisible={renderOptions.lightMarkers}
                modelAssetVersion={modelAssetVersion}
                onRegisterPickTarget={registerPickTarget}
                onTransformActiveChange={setTransformingModel}
                onUpdateModel={onUpdateModel}
                pickTargetsRef={pickTargetsRef}
                renderedWalls={renderedWalls}
                roomSurfacePolygonsBySignature={roomSurfacePolygonsBySignature}
                rooms={rooms}
                selectedWallId={selectedWallId}
                selectedSurface={selectedSurface}
                shadowsEnabled={renderOptions.shadows}
                showWallPerimeter={renderOptions.wallPerimeter}
                skirtingProfile={skirtingProfile}
                stairSnapWalls={
                  upperFloor
                    ? [...floor.walls, ...upperFloor.walls]
                    : floor.walls
                }
                surfaceAssignments={surfaceAssignments}
                selectedModelId={selectedModelId}
                transformMode={transformMode}
                visibleRoomSignatures={null}
                wallBodyOccluders={wallBodyOccluders}
                wallClippingRoofs={wallClippingRoofs}
                wireframe={renderOptions.wireframe}
              />
              <RoofMeshes
                buildingRoomVolumes={buildingRoomVolumes}
                wallClippingRoofs={wallClippingRoofs}
                floor={floor}
                isActive={isActive}
                onRegisterPickTarget={registerPickTarget}
                renderedWalls={renderedWalls}
                rooms={rooms}
                roofFaceSide={showAllFloorsInScene ? undefined : roofFaceSide}
                selectedRoofId={selectedRoofId}
                selectedSurface={selectedSurface}
                shadowsEnabled={renderOptions.shadows}
                surfaceAssignments={surfaceAssignments}
                wireframe={renderOptions.wireframe}
              />
            </FloorRenderBoundary>
          </group>
        )
      }

      return shouldRenderSlab ? (
        <group key={`${sceneRevision}:${floor.id}`}>
        <CeilingSlab stairFloors={floors}
          castsShadow={renderOptions.shadows} floor={floor} isSolid
          onRegisterPickTarget={registerPickTarget} openings={slabOpenings} ceilingOpenings={ceilingOpenings} bevels={bevels}
          roofCutouts={slabRoofCutouts} undersideRoofCutouts={ceilingRoofCutouts}
          selectedSurface={selectedSurface} surfaceAssignments={surfaceAssignments}
          topCoverage={topCoverage}
          upperFloor={upperFloor} wireframe={renderOptions.wireframe} />
        {/* Keep wall-owned slab facades visible when their lower
            storey's rooms and wall bodies are hidden for editing. */}
        <WallEngineWallMeshes onlyStoreyBoundary
          authoredWalls={floor.walls}
          castsShadow={renderOptions.shadows}
          clipToInheritedRoofs={Boolean(floor.floorFootprints?.length)}
          elevation={floor.elevation} floorId={floor.id}
          onRegisterPickTarget={registerPickTarget}
          renderedWalls={renderedWalls} roomSurfaceDebugRenderedWalls={renderedWalls}
          rooms={rooms} selectedSurface={selectedSurface} selectedWallId={selectedWallId}
          showWallPerimeter={false} surfaceAssignments={surfaceAssignments}
          wallClippingRoofs={wallClippingRoofs} wireframe={renderOptions.wireframe} />
        </group>
      ) : null
    })
  ), [
    activeFloorId, buildingRoomVolumes, dormerInteriors, fakeAmbientOcclusionEnabled,
    fakeAmbientOcclusionIntensity, floorBelowActive, floorSurfaceInputs, floors, floorTops,
    lightDirection, modelAssetVersion, objectFrustumCullingEnabled, onUpdateModel,
    pickTargetsRef, registerPickTarget, renderOptions, renderedFloors, roofFaceSide,
    sceneRevision, skirtingProfile, isModelSelected, selectedRoofId, selectedSurface, selectedWallId,
    setTransformingModel, showAllFloorsInScene, surfaceAssignments, selectedModelId,
    transformMode, visibleRenderedFloors, wallClippingRoofs,
  ])

  const aspectControls = (
    <div className="viewport-button-group" role="group" aria-label="3D aspect">
      {([['normal', 'Normal aspect'], ['wide', 'Wide aspect'], ['super-wide', 'Super-wide aspect']] as const).map(([mode, label]) =>
        <button key={mode} type="button" className="viewport-icon-button" aria-label={label} title={label}
          aria-pressed={aspectRatioMode === mode} onClick={event => { setAspectRatioMode(mode); event.currentTarget.blur() }}><ToolbarIcon name={mode} /></button>)}
    </div>
  )

  return (
    <section ref={threePaneRef} className={`editor-pane three-editor-pane${readOnly ? ' house-viewer-pane' : ''}`}>
      {readOnly ? viewerToolbar?.(aspectControls) : (
      <div className="pane-header viewport-toolbar three-toolbar" ref={threeToolbarRef} aria-label="3D toolbar">
        <div className="three-header-controls">
          {onFloorViewChange && <label className="viewport-floor-selector">
            <span>Floor</span>
            <select aria-label="3D visible floors" value={showAllFloors || pathLighting || liveLighting ? 'all' : activeFloorId}
              disabled={pathLighting || liveLighting} title={pathLighting || liveLighting ? 'Every storey contributes to lighting' : undefined}
              onChange={event => onFloorViewChange(event.target.value)}>
              <option value="all">All floors</option>
              {sourceFloors.map(floor => <option key={floor.id} value={floor.id}>{floor.name}</option>)}
            </select>
          </label>}
          <div className="viewport-button-group" role="group" aria-label="3D transform mode">
            <button type="button" className="viewport-icon-button" aria-label="Move" title="Move"
              aria-pressed={transformMode === 'translate'} onClick={() => setTransformMode('translate')}><ToolbarIcon name="move" /></button>
            <button type="button" className="viewport-icon-button" aria-label="Rotate" title="Rotate"
              aria-pressed={transformMode === 'rotate'} onClick={() => setTransformMode('rotate')}><ToolbarIcon name="rotate" /></button>
          </div>
          {aspectControls}
          <button type="button" className="viewport-icon-button" aria-label="Reset 3D camera" title="Reset 3D camera"
            disabled={isXrPresenting} onClick={() => {
              const camera = houseLabCamera.current
              if (!(camera instanceof PerspectiveCamera)) return
              const target = showAllFloors || !activeFloor ? navigationBounds : modelCameraBounds([activeFloor], modelsById, showImages, navigationBounds)
              framePerspectiveCamera(camera, target, headHeightEnabled ? headHeightY : undefined)
              markViewportNavigation()
              onCameraViewStateChange({ position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
                quaternion: { x: camera.quaternion.x, y: camera.quaternion.y, z: camera.quaternion.z, w: camera.quaternion.w } })
            }}><ToolbarIcon name="frame" /></button>
          {designMode && !pathLighting && sunShadowsEnabled && <button type="button" className="viewport-icon-button"
            aria-label="Sunlight shadows" aria-pressed={designSunShadows}
            title={designSunShadows ? 'Hide sunlight shadows' : 'Show sunlight shadows'}
            onClick={() => setShowDesignSunShadows(value => !value)}>
            <ToolbarIcon name="sun" />
          </button>}
          <button
            type="button"
            className="three-fullscreen-toggle"
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            aria-pressed={isFullscreen}
            title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen 3D view'}
            disabled={!document.fullscreenEnabled || isXrPresenting}
            onClick={(event) => {
              event.currentTarget.blur()
              void toggleFullscreen()
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d={isFullscreen
                ? 'M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5'
                : 'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5'} />
            </svg>
          </button>
          <div className="render-options viewport-menu-anchor">
            <button type="button" className="viewport-icon-button" aria-label="3D view menu" title="3D view settings"
              aria-expanded={isRenderMenuOpen} aria-controls="three-settings-menu"
              onClick={() => setIsRenderMenuOpen(value => !value)}><ToolbarIcon name="menu" /></button>
            {isRenderMenuOpen ? (
              <div id="three-settings-menu" className="render-options-menu viewport-menu">
                <div className="viewport-menu-heading">3D view</div>
                {!readOnly && !basicSceneDiagnostic && <label className="render-options-slider editor-view-select"><span>Lighting mode</span>
                  <select aria-label="Lighting mode" value={lightingModel} onChange={event => chooseLightingModel(event.currentTarget.value)}>
                    <option value="design">Design</option>
                    <option value="live">Real-time lighting</option>
                    <option value="existing">Realistic Preview</option>
                    <option value="path">Path-traced lighting</option>
                    <option value="vxgi">VXGI (experimental)</option>
                    {developerLighting && <option value="modelling">Modelling GI (experimental)</option>}
                  </select>
                </label>}
                {showGIBackendControls &&
                  <ExperimentalHybridControls scene={viewportScene} value={giBackend} onChange={setGiBackend}
                    lumenView={lumenView} onLumenView={setLumenView} lumenTrace={lumenTrace} onLumenTrace={setLumenTrace}
                    primary={sixRayPrimary} secondary={sixRaySecondary} onPrimaryChange={setSixRayPrimary} onSecondaryChange={setSixRaySecondary}
                    diffuseEnabled={renderOptions.indirectLighting && !renderOptions.wireframe && !renderOptions.roofsOnly} />}
          <label className="head-height-toggle">
            <input aria-label="Head height"
              type="checkbox"
              checked={headHeightEnabled}
              onChange={(event) => {
                setHeadHeightEnabled(event.target.checked)
                event.currentTarget.blur()
              }}
            />
            Head height
          </label>
          {pickBufferDownload ? (
            <a
              className="pick-buffer-download-link"
              href={pickBufferDownload.dataUrl}
              download={pickBufferDownload.filename}
            >
              Download PNG
            </a>
          ) : null}
                <div className="viewport-menu-heading">View settings</div>
                <label title="Brighten dim rooms automatically. Saved on this device for all lighting modes.">
                  <input aria-label="Adapt exposure to room" type="checkbox" checked={adaptExposure} onChange={event => {
                    setRoomExposure(event.currentTarget.checked)
                    try { localStorage.setItem(ROOM_EXPOSURE_STORAGE, String(event.currentTarget.checked)) } catch { /* Optional device preference. */ }
                  }} />
                  Adapt exposure to room
                </label>
                {modellingLightingFailure && modellingLighting && <p className="viewport-menu-description" role="status">{modellingLightingFailure}</p>}
                {(!designMode || pathLighting) && <>
                {!pathLighting && <><label className="render-options-slider editor-view-select"><span>View</span>
                  <select aria-label="Lighting view" value={lightingView} onChange={event=>chooseLightingView(event.currentTarget.value as EditorLightingView)}>
                    <option value="build">Build (default)</option><option value="lighting">Lighting preview</option>
                    {lightingView==='custom'&&<option value="custom">Custom</option>}
                  </select>
                </label>
                <p className="viewport-menu-description">{lightingView==='custom'?'Using saved/custom lighting settings.':EDITOR_LIGHTING_VIEWS[lightingView].description}</p></>}
                <label><input aria-label="Daylight" type="checkbox" checked={renderOptions.daylight} onChange={()=>updateRenderOption('daylight')} />Daylight</label>
                <label><input aria-label="Room lights" type="checkbox" checked={renderOptions.lights} onChange={()=>updateRenderOption('lights')} />Room lights</label>
                {lightingView!=='custom'&&<label className="render-options-slider editor-view-brightness" title="Adjust the view brightness without changing the house lights or recalculating lighting."><span>Brightness</span>
                  <input aria-label="View brightness" aria-valuetext={viewBrightness===0?'Standard':viewBrightness<0?'Darker':'Brighter'} type="range" min="-1" max="1" step="0.25" value={viewBrightness} onChange={event=>setViewBrightness(Number(event.currentTarget.value))} />
                  <span>{viewBrightness===0?'Standard':viewBrightness<0?'Darker':'Brighter'}</span>
                </label>}
                {!pathLighting && <button type="button" onClick={()=>chooseLightingView('build')}>Reset view defaults</button>}
                </>}
                {developerLighting && !readOnly && <button type="button" disabled={scenePreparationPending} onClick={() => {
                  const scene = viewportScene.current, camera = houseLabCamera.current
                  if (!scene || !camera) return
                  openHouseLightingLab(scene, camera, () => {
                    let sun: DirectionalLight | undefined
                    scene.traverse(object => { if (object instanceof DirectionalLight && object.userData.houseDesignerRole === 'sun-light') sun = object })
                    const direction = sun ? sun.getWorldPosition(new Vector3()).sub(sun.target.getWorldPosition(new Vector3())).normalize().toArray() : [0, 1, 0]
                    return { lights: liveLightingInput.get().lights, sunDirection: direction,
                      sunColour: sun ? sun.color.clone().multiplyScalar(sun.intensity).toArray() : [0, 0, 0], daylight: !!sun && sun.intensity > 0 }
                  })
                }}>Open house lighting lab</button>}
                <details className="viewport-advanced-settings">
                  <summary>{developerLighting ? 'Advanced view and diagnostics' : 'Advanced view settings'}</summary>
                  {designMode && developerLighting && <label>
                    <input type="checkbox" aria-label="Design ambient occlusion" checked={renderOptions.ambientOcclusion}
                      onChange={() => updateRenderOption('ambientOcclusion')} />
                    Design ambient occlusion
                  </label>}
                  {!designMode && <>
                  <p className="viewport-menu-description">Build and Lighting preview manage the lighting controls below. Custom restores the saved settings for manual adjustment.</p>
                  <button type="button" aria-label="Use custom lighting" onClick={()=>chooseLightingView('custom')} disabled={lightingView==='custom'}>Use saved/custom lighting</button>
                <button type="button" title="Saves recent frame stalls, shader preparation and rendering settings. No model geometry or textures are included." onClick={()=>{
                  const scene=viewportScene.current
                  const report={version:1,createdAt:new Date().toISOString(),settings:renderOptions,lightingRefinement,lightingView,lightingModel,viewBrightness,
                    modellingLighting:scene?.userData.modellingLighting,
                    modellingDisplay:scene?.userData.modellingDisplay,
                    health:scene?.userData.getRendererHealth?.(),warmup:scene?.userData.shaderWarmupProfile,
                    refinement:scene?.userData.localSunPreview,events:engineLogEntries.slice(-160)}
                  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
                  const anchor=document.createElement('a');anchor.href=url;anchor.download='habreno-performance.json';anchor.click()
                  window.setTimeout(()=>URL.revokeObjectURL(url),1000)
                }}>Save performance report</button>
                <fieldset className="viewport-custom-settings" disabled={lightingView!=='custom'}>
                <label className="render-options-slider" title="Quality for the Refine this view button. Walking uses prepared room lighting; refinement never starts automatically. Saved on this device.">
                  <span>Still-view refinement</span>
                  <select aria-label="Lighting refinement" value={lightingRefinement} onChange={event=>chooseLightingRefinement(normalizeLightingRefinement(event.currentTarget.value))}>
                    {LIGHTING_REFINEMENT_LEVELS.map(level=><option key={level} value={level}>{LIGHTING_REFINEMENT[level].label}</option>)}
                  </select>
                </label>
                {lightingRefinement!=='fast'&&<>
                  <button type="button" aria-label="Refine this view" title="Calculates extra lighting detail for this stationary view. Can take minutes. Moving returns to the walkthrough lighting." onClick={()=>{setCompareProbeLighting(false);setRefinementRequest(value=>value+1)}}>Refine this view</button>
                  <label className="render-options-slider"><span>Compare with walkthrough lighting</span><input type="checkbox" checked={compareProbeLighting} onChange={event=>setCompareProbeLighting(event.currentTarget.checked)} /></label>
                  <div role="status" style={{maxWidth:340,fontSize:12,padding:'6px 10px'}}><LightingRefinementStatus store={refinementStatus} fallback="Walkthrough uses prepared lighting. Refinement starts only when requested." /></div>
                </>}
                <label className="render-options-slider" title="Brightens or darkens the view without recalculating GI. With room adaptation enabled, this is the base exposure.">
                  <span>View exposure</span>
                  <input aria-label="View exposure" aria-valuetext={`${exposureStops > 0 ? '+' : ''}${exposureStops.toFixed(2)} EV`}
                    type="range" min="-2" max="4" step="0.25" value={exposureStops}
                    onChange={event => {
                      const stops = normalizeExposureStops(Number(event.currentTarget.value))
                      if (requestedExposureStops === undefined) setLocalExposureStops(stops)
                      onExposureStopsChange?.(stops)
                    }} />
                  <span>{exposureStops > 0 ? '+' : ''}{exposureStops.toFixed(2)} EV</span>
                </label>
                {developerLighting && <label className="render-options-slider probe-resolution-slider" title="Samples per cubemap face for diffuse probe lighting. Changing this rebuilds the lighting.">
                  <span>Diffuse probe resolution</span>
                  <input
                    aria-label="Diffuse probe resolution"
                    aria-valuetext={`${diffuseProbeResolution} by ${diffuseProbeResolution} samples per face`}
                    type="range" min="0" max="2" step="1"
                    value={DIFFUSE_PROBE_RESOLUTIONS.indexOf(diffuseProbeResolution)}
                    onChange={event => {
                      const resolution = DIFFUSE_PROBE_RESOLUTIONS[Number(event.currentTarget.value)]
                      setLocalDiffuseProbeResolution(resolution)
                      onDiffuseProbeResolutionChange?.(resolution)
                    }}
                  />
                  <span>{diffuseProbeResolution} × {diffuseProbeResolution}</span>
                </label>}
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.ambientOcclusion}
                    onChange={() => updateRenderOption('ambientOcclusion')}
                  />
                  Ambient occlusion
                </label>
                <label className="render-options-slider">
                  <span>AO strength</span>
                  <input
                    type="range"
                    min="0"
                    max="3"
                    step="0.05"
                    value={renderOptions.ambientOcclusionIntensity}
                    onChange={(event) =>
                      updateAmbientOcclusionIntensity(
                        Number(event.currentTarget.value),
                      )
                    }
                  />
                  <span>
                    {renderOptions.ambientOcclusionIntensity.toFixed(2)}
                  </span>
                </label>
                <LightShadowToggle control={sceneShadowControl} label="Shadows" />
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.daylight}
                    onChange={() => updateRenderOption('daylight')}
                  />
                  Daylight
                </label>
                <label className="render-options-slider">
                  <span>Daylight sky</span>
                  <select aria-label="Daylight sky" value={renderOptions.skyMode} disabled={!renderOptions.daylight}
                    onChange={event=>{const skyMode=event.currentTarget.value as 'clear'|'overcast';onAmbientLightingChange?.({...ambientLightingPreferences(renderOptions),skyMode});setRenderOptions(options=>({...options,skyMode}))}}>
                    <option value="clear">Clear</option><option value="overcast">Overcast</option>
                  </select>
                </label>
                <label className="render-options-slider" title="Scales sky illumination and reflections. Recalculates indirect lighting.">
                  <span>Sky intensity</span>
                  <select aria-label="Sky intensity" value={renderOptions.skyStrength} disabled={!renderOptions.daylight}
                    onChange={event => {
                      const skyStrength = normalizeSkyStrength(Number(event.currentTarget.value))
                      onAmbientLightingChange?.({ ...ambientLightingPreferences(renderOptions), skyStrength })
                      setRenderOptions(options => ({ ...options, skyStrength }))
                    }}>
                    <option value="0">0&times; (off)</option><option value="0.5">0.5&times;</option><option value="1">1&times; (default)</option>
                    <option value="1.5">1.5&times;</option><option value="2">2&times;</option><option value="3">3&times;</option>
                    {![0,.5,1,1.5,2,3].includes(renderOptions.skyStrength) && <option value={renderOptions.skyStrength}>{renderOptions.skyStrength}&times;</option>}
                  </select>
                </label>
                <label className="render-options-slider" title="Balances diffuse skylight on outdoor surfaces. 100% restores the previous brightness. Indoor GI, direct sunlight and exposure are unchanged.">
                  <span>Exterior sky fill</span>
                  <input aria-label="Exterior sky fill" type="range" min="0" max="1.5" step="0.05"
                    disabled={!renderOptions.daylight} value={renderOptions.exteriorSkyFill}
                    onChange={event => setRenderOptions(options => ({ ...options, exteriorSkyFill: Number(event.target.value) }))} />
                  <span>{Math.round(renderOptions.exteriorSkyFill * 100)}%</span>
                </label>
                <label className="render-options-slider" title="Scales direct sunlight and its reflected light. Sky illumination and exposure stay unchanged.">
                  <span>Sun strength</span>
                  <select aria-label="Sun strength" value={normalizeSunStrength(lightDirection.strength)} disabled={!renderOptions.daylight}
                    onChange={event=>commitSunDirection({...lightDirection,strength:normalizeSunStrength(Number(event.currentTarget.value))})}>
                    <option value="0">Off</option><option value="0.5">0.5×</option><option value="1">1× (default)</option><option value="2">2×</option><option value="4">4×</option>
                    {![0,.5,1,2,4].includes(normalizeSunStrength(lightDirection.strength))&&<option value={normalizeSunStrength(lightDirection.strength)}>{normalizeSunStrength(lightDirection.strength)}×</option>}
                  </select>
                </label>
                {developerLighting && <>
                <label className="render-options-slider" title="Strength of sun and sky light captured for indirect lighting. Changes recalculate the GI probes.">
                  <span>Daylight bounce strength</span>
                  <input
                    type="range"
                    min="0"
                    max="4"
                    step="0.1"
                    aria-label="Daylight bounce strength"
                    value={renderOptions.daylightBounceStrength}
                    disabled={!renderOptions.daylight || !(renderOptions.indirectLighting || renderOptions.fastGI)}
                    onChange={(event) => {
                      const daylightBounceStrength = Math.max(0, Math.min(4, Number(event.currentTarget.value)))
                      setRenderOptions(options => ({ ...options, daylightBounceStrength }))
                    }}
                  />
                  <span>{renderOptions.daylightBounceStrength.toFixed(1)}×</span>
                </label>
                <label title="World-space indirect lighting updates progressively in the background after edits.">
                  <input
                    type="checkbox"
                    checked={renderOptions.indirectLighting}
                    onChange={() => updateRenderOption('indirectLighting')}
                  />
                  Indirect lighting (GI)
                </label>
                <label className="render-options-slider" title="Geometry-aware smoothing radius for floor indirect lighting. Defaults to 10 cm. Preparation runs in the background.">
                  <span>Soft floor GI</span>
                  <select aria-label="Soft floor GI radius" value={softFloorGICm} disabled={!renderOptions.indirectLighting}
                    onChange={event=>setSoftFloorGICm(Number(event.currentTarget.value))}>
                    <option value="0">Off</option><option value="5">5 cm</option><option value="10">10 cm</option><option value="20">20 cm</option>
                  </select>
                </label>
                {softFloorGICm>0&&<div role="status" className="viewport-menu-description">{softFloorGIStatus||'Waiting for lighting…'}</div>}
                <label title="Experimental cached shading for sheltered exterior walls and roofs. Bake once after geometry changes; toggle to compare.">
                  <input type="checkbox" checked={renderOptions.exteriorSkyOcclusion} onChange={() => updateRenderOption('exteriorSkyOcclusion')} />
                  Exterior sky occlusion (experimental)
                </label>
                {renderOptions.exteriorSkyOcclusion && <>
                  <label className="render-options-slider">
                    <span>Sky occlusion strength</span>
                    <input aria-label="Exterior sky occlusion strength" type="range" min="0" max="1" step="0.05"
                      value={renderOptions.exteriorSkyOcclusionStrength}
                      onChange={event => setRenderOptions(options => ({ ...options, exteriorSkyOcclusionStrength: Number(event.target.value) }))} />
                    <span>{Math.round(renderOptions.exteriorSkyOcclusionStrength * 100)}%</span>
                  </label>
                  <div role="status" className="viewport-menu-description">{exteriorSkyStatus || 'Waiting for building geometry…'}</div>
                </>}
                <label title="Capture local room reflections after diffuse GI. This adds capture and filtering work.">
                  <input type="checkbox" checked={renderOptions.roomReflections} onChange={() => updateRenderOption('roomReflections')} />
                  Update local room reflections
                </label>
                {(import.meta.env.DEV && new URLSearchParams(location.search).has('lightingDiagnostics')) && <label title="Experimental comparison only. Normal editing uses world-space probe GI.">
                  <input
                    type="checkbox"
                    checked={renderOptions.fastGI}
                    disabled={lightingUpdateMode === 'preview' && !renderOptions.indirectLighting}
                    onChange={() => updateRenderOption('fastGI')}
                  />
                  Lighting preview
                </label>}
                {!readOnly && lightingUpdateMode === 'preview' && <button type="button" onClick={() => {
                  requestedBakeFloors.current = liveGeometryFloors.current
                  setRenderOptions(options => ({ ...options, indirectLighting: true }))
                  setBakeRevision(value => value + 1)
                }}>Bake lighting</button>}
                <span ref={fastGIStatusRef} aria-label="Fast GI status" aria-live="polite" hidden={!renderOptions.fastGI} style={{ display: renderOptions.fastGI ? 'block' : 'none', fontSize: 12, padding: '0 0 6px 24px', opacity: .8 }}>
                  {renderOptions.fastGI ? 'Fast GI preparing…' : 'Fast GI off'}
                </span>
                </>}
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.bakedLightmaps}
                    onChange={() => updateRenderOption('bakedLightmaps')}
                  />
                  Baked lightmaps
                </label>
                <label title="Soft sky fill that helps distinguish wall directions and sloping surfaces.">
                  <input
                    type="checkbox"
                    checked={renderOptions.softAmbientShading}
                    onChange={() => updateRenderOption('softAmbientShading')}
                  />
                  Soft ambient shading
                </label>
                <label className="render-options-slider" title="Controls the difference in shading between surface directions. 100% is the default.">
                  <span>Soft ambient strength</span>
                  <input
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.05"
                    disabled={!renderOptions.softAmbientShading}
                    value={renderOptions.softAmbientStrength}
                    onChange={(event) =>
                      updateSoftAmbientStrength(Number(event.currentTarget.value))
                    }
                  />
                  <span>{Math.round(renderOptions.softAmbientStrength * 100)}%</span>
                </label>
                <label className="render-options-slider" title={`Ambient fill for ${renderOptions.daylight ? 'Daylight' : 'night'} mode. Each mode remembers its own value.`}>
                  <span>Ambient term</span>
                  <input
                    type="range"
                    min="0"
                    max="0.85"
                    step="0.01"
                    aria-label="Ambient term"
                    value={ambientTerm}
                    onChange={(event) =>
                      updateAmbientTerm(Number(event.currentTarget.value))
                    }
                  />
                  <span>{ambientTerm.toFixed(2)}</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.lights}
                    onChange={() => updateRenderOption('lights')}
                  />
                  Lights
                </label>
                <label title="Prioritise nearby lights within the device budget. Leave off to keep lighting stable while walking.">
                  <input type="checkbox" aria-label="Limit lights by camera"
                    checked={cameraLightBudgetEnabled}
                    onChange={event => setCameraLightBudgetEnabled(event.currentTarget.checked)} />
                  Limit lights by camera
                </label>
                <LightShadowToggle control={lightShadowControl} />
                </fieldset>
                </>}
                <div className="viewport-custom-settings">
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.occlusionCulling}
                    onChange={() => updateRenderOption('occlusionCulling')}
                  />
                  Object frustum culling
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.fadeObstructingWalls}
                    onChange={() => updateRenderOption('fadeObstructingWalls')}
                  />
                  Fade nearby walls (1.5 m)
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.fadeObstructingRoofs}
                    onChange={() => updateRenderOption('fadeObstructingRoofs')}
                  />
                  Fade nearby roofs (1.5 m)
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.lightMarkers}
                    onChange={() => updateRenderOption('lightMarkers')}
                  />
                  Light markers
                </label>
                {developerLighting && !designMode && <>
                <label title="Actual light samples: captured light on spheres, grey before capture, cyan rims, amber while capturing">
                  <input
                    type="checkbox"
                    checked={renderOptions.giProbes}
                    onChange={() => updateRenderOption('giProbes')}
                  />
                  GI probes
                </label>
                {renderOptions.giProbes && <div className="viewport-probe-legend">
                  Spheres show captured light. Grey: pending. Amber: capturing. Cyan rim: probe boundary.
                </div>}
                <label title="Click an indoor surface to compare filtered GI with exact probe visibility. Does not rebake lighting.">
                  <input type="checkbox" checked={renderOptions.giInspector} onChange={() => updateRenderOption('giInspector')} />
                  Inspect GI point
                </label>
                </>}
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.skybox}
                    onChange={() => updateRenderOption('skybox')}
                  />
                  Countryside skybox
                </label>
                <label title="White surfaces with the current lighting, GI, shadows and ambient occlusion. Glass stays transparent.">
                  <input type="checkbox" checked={renderOptions.whiteModel} onChange={() => updateRenderOption('whiteModel')} />
                  White model
                </label>
                {developerLighting && !readOnly && !designMode && <>
                  <label title="Try one directional lighting sample above a chosen furniture item. Session only; off by default.">
                    <input type="checkbox" aria-label="Experimental furniture lighting" checked={furnitureLightingEnabled}
                      disabled={!furnitureLightingId}
                      onChange={event => { setFurnitureLightingTarget(furnitureLightingId); setFurnitureLightingEnabled(event.target.checked) }} />
                    Experimental furniture lighting
                  </label>
                  {furnitureLightingEnabled && <>
                    <label style={{ minWidth: 0 }}>Furniture
                      <select aria-label="Furniture lighting target" value={furnitureLightingId} style={{ minWidth: 0, flex: 1 }}
                        onChange={event => { setFurnitureLightingTarget(event.target.value); setFurnitureLightingStatus('Waiting for room lighting.') }}>
                        {furnitureLightingChoices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                      </select>
                    </label>
                    <div className="viewport-probe-legend" role="status">{furnitureLightingStatus}</div>
                  </>}
                </>}
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.wireframe}
                    onChange={() => updateRenderOption('wireframe')}
                  />
                  Wireframe
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.wireframeHiddenSurfaces}
                    disabled={!renderOptions.wireframe}
                    onChange={() => updateRenderOption('wireframeHiddenSurfaces')}
                  />
                  Hidden surface removal
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.roofsOnly}
                    onChange={() => updateRenderOption('roofsOnly')}
                  />
                  Roofs only
                </label>
                <label>
                  <input type="checkbox" checked={renderOptions.hideRoofs}
                    onChange={() => updateRenderOption('hideRoofs')} />
                  Hide roofs
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.frontFaceOnly}
                    onChange={() => updateRenderOption('frontFaceOnly')}
                  />
                  Front face only
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.rearFaceOnly}
                    onChange={() => updateRenderOption('rearFaceOnly')}
                  />
                  Rear face only
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.wallPerimeter}
                    onChange={() => updateRenderOption('wallPerimeter')}
                  />
                  Wall perimeter
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.referenceFloors}
                    onChange={() => updateRenderOption('referenceFloors')}
                  />
                  Reference floors
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.groundPlane}
                    onChange={() => updateRenderOption('groundPlane')}
                  />
                  Ground plane
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={renderOptions.floorSlabs}
                    onChange={() => updateRenderOption('floorSlabs')}
                  />
                  Intermediate floors
                </label>
                </div>
                </details>
              </div>
            ) : null}
          </div>
        </div>
      </div>
      )}

      <div
        ref={registerPreparationHost}
        onContextMenu={hasContextMenu ? event => event.preventDefault() : undefined}
        className={
          `three-host${initialScenePreparationPending ? ' is-preparing' : ''}${placementModel ? ' placing-opening' : ''}${showEditorTouchControls ? ' has-touch-navigation' : ''}`
        }
      >
        {activeLightingPreparation && !projectPreparing && <div className="viewport-preparing-overlay lighting-preparing-overlay"
          role="status" data-lighting-mode={activeLightingPreparation.model}>
          <div className="viewport-preparing-panel">
            <BricklayingProgress />
            <span>{lightingPreparationLabel[activeLightingPreparation.model]}</span>
          </div>
        </div>}
        {placementModel ? (
          <div className="model-placement-hint" role="status">
            <strong>Place {placementModel.name}</strong>
            <span>
              {placementModel.roofMount === 'dormer'
                ? 'Hover over an up-and-over or hip roof, then click to install · Esc to cancel'
                : placementModel.placement === 'wall-mounted' ? 'Click the wall at the height you want · Esc to cancel'
                : placementModel.placement === 'ceiling-mounted' ? 'Click a flat ceiling · Esc to cancel'
                : placementModel.placement === 'any-surface' ? 'Click a worktop, table or floor to place it · Esc to cancel'
                : 'Hover over a wall, then click to install · Esc to cancel'}
            </span>
            <button type="button" onClick={onCancelModelPlacement}>Cancel</button>
          </div>
        ) : null}
        {pathLighting && <canvas ref={pathCanvasRef} aria-label="Path-traced preview" hidden
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 1 }} />}
        {voxelLighting && <canvas ref={voxelCanvasRef} aria-label={liveLighting ? 'Real-time lighting' : 'VXGI preview'} hidden
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 1 }} />}
        <Canvas
          frameloop={suspended ? 'never' : 'always'}
          shadows={!basicSceneDiagnostic && renderOptions.shadows ? 'percentage' : false}
          camera={{
            position: [
              cameraViewState.position.x,
              cameraViewState.position.y,
              cameraViewState.position.z,
            ],
            fov: cameraFov,
          }}
          // Mobile tours keep saved GI and glass, without AO's repeated scene /
          // transparency passes. Keep resolution bounded when AO is bypassed.
          dpr={readOnly && viewerTouchDevice && !isXrPresenting ? viewerResolution : postprocessingEnabled ? 1 : [1, 1.5]}
          gl={{ antialias: true, powerPreference: 'high-performance' }}
          onCreated={({ gl, scene, camera }) => {
            viewportScene.current = scene
            houseLabCamera.current = camera
            scene.userData.projectGeneration = lightingResetRevision
            publishViewportLightingMode(scene, lightingModel)
            // An editor can replace its project, floor or lighting mode while
            // a link is pending. Poll the submitted programs rather than the
            // material properties that Three discards on unmount.
            installNonBlockingShaderDiagnostics(gl, { contextSafePolling: rendererContextRecoveryEnabled || !readOnly })
            installNonBlockingReadbackChecks(gl)
            if (import.meta.env.DEV && (!readOnly || new URLSearchParams(location.search).has('giShaderAudit'))) installViewportShaderAudit(gl, scene)
            installRendererHealth(gl, scene, () => {
              if (!rendererContextRecoveryEnabled) return
              requestShaderWarmup(scene)
              setRendererContextGeneration(value => value + 1)
            })
            gl.info.autoReset = false
            gl.xr.enabled = true
            gl.outputColorSpace = SRGBColorSpace
            gl.toneMapping = ACESFilmicToneMapping
            gl.toneMappingExposure = 2 ** exposureStops
          }}
          tabIndex={0}
        >
          <DeferredCanvasContents>
          <ViewExposure stops={exposureStops} />
        <DesignMaterialContext.Provider value={designMode}>
        <RoomWallShadingContext.Provider value={(designMode || voxelLighting) && !readOnly ? wallMaskStrength : null}>
        <ModelTransformPreviewContext.Provider value={modelTransformPreviewRef}>
        <LiveGeometryFloorsContext.Provider value={liveGeometryFloors}>
        <DormerRoomClipContext.Provider value={dormerInteriors.roomClipPlanes}>
        <DormerWallJunctionContext.Provider value={dormerInteriors.wallJunctionSolids}>
        <DormerWallContactsContext.Provider value={dormerInteriors.wallContacts}>
        <DormerBaseElevationsContext.Provider value={dormerInteriors.baseElevations}>
        <StoreyGeometryContext.Provider value={storeyGeometry}>
        <CeilingMountContext.Provider value={ceilingMountAreas}>
        <StairWallCutContext.Provider value={stairWallCuts}>
        <RoofGableContext.Provider value={roofGables}>
        <GableClipContext.Provider value={preparedGables.clipData}>
          <BuildingRoomCutsContext.Provider value={buildingRoomVolumes.cuts}>
        <ImportedModelBatchingContext.Provider value={importedModelBatching}>
        <HorizontalSurfaceVisibilityContext.Provider value={horizontalSurfaceVisibilityRegistry}>
          <MaterialVariationVrContext.Provider value={isXrPresenting}>
            <PbrEnvironmentProvider
              disabled={!effectsStarted}
              studio={designMode}
              daylightSky={designMode ? undefined : {enabled:renderOptions.daylight,mode:renderOptions.skyMode,strength:renderOptions.skyStrength,background:!settings.backgroundColor && !settings.skyboxId && !renderOptions.skybox}}
              onReady={finishEnvironmentPreparation}
              intensity={designMode || renderOptions.daylight ? 0.55 : renderOptions.lights ? 0.16 : 0}
            >
            <WallViewFadeContext.Provider value={renderOptions.fadeObstructingWalls && !isXrPresenting && !renderOptions.wireframe}>
            <RoofViewFadeContext.Provider value={renderOptions.fadeObstructingRoofs && !isXrPresenting && !renderOptions.wireframe}>
            <RoofVisibilityContext.Provider value={!renderOptions.hideRoofs}>
            <WallSurfaceBatches wireframe={renderOptions.wireframe}>
            {!renderOptions.hideRoofs && <BuildingGableMeshes visibleFloorId={showAllFloorsInScene || renderOptions.roofsOnly ? null : activeFloorId}
              selectedSurface={selectedSurface}
              onRegisterPickTarget={registerPickTarget} roofFaceSide={roofFaceSide}
              shadowsEnabled={renderOptions.shadows} surfaceAssignments={surfaceAssignments} wireframe={renderOptions.wireframe} />}
            {renderOptions.wireframe && renderOptions.wireframeHiddenSurfaces && !isXrPresenting ? (
              <HiddenSurfaceWireframeRenderer side={roofFaceSide ?? DoubleSide} />
            ) : null}
            <HorizontalSurfaceVisibilityController />
            <ImportedModelBatchRenderer />
            <WebXRViewerButton
              containerRef={threeHostRef}
              onPresentingChange={handleXrPresentingChange}
            />
            <XRLocomotionControls
              activeFloorElevation={activeFloor?.elevation ?? 0}
              initialPosition={vrStartPosition}
            />
            {(!readOnly || isXrPresenting) ? <XRControllerVisualsAndButtons
              activeFloor={activeFloor}
              floors={floors}
              onSelectFloor={onSelectFloor}
            /> : null}
            {readOnly && viewerMode === 'walk' && !isXrPresenting && activeFloor && onViewerStairs ? (
              <ViewerStairs floor={activeFloor} floors={floors} onNavigate={onViewerStairs} />
            ) : null}
            {!readOnly ? (
            <ModelPicker
              active={!placementModel}
              isTransformingRef={isTransformingModelRef}
              onClearSelection={onClearSelection}
              onContextMenu={hasContextMenu ? openContextMenu : undefined}
              onSelectModel={onSelectModel}
              onSelectRoof={onSelectRoof}
              onSelectSurface={onSelectSurface}
              onTransformActiveChange={setTransformingModel}
              onUpdateModel={onUpdateModel}
              pickTargetsRef={pickTargetsRef}
              wallDecoration={selectedWallDecoration}
            />
            ) : null}
            {!readOnly && !placementModel && !isXrPresenting && !suspended && !isTransformingModel &&
              !renderOptions.roofsOnly && !initialScenePreparationPending && nearbyDoors.length > 0 ? (
              <NearbyDoorControl doors={nearbyDoors} pickTargetsRef={pickTargetsRef} onUpdateModel={onUpdateModel} />
            ) : null}
            {!placementModel && !isXrPresenting && !suspended && !isTransformingModel && !renderOptions.roofsOnly &&
              <NearbyLightSwitches floors={modelPlacementFloors} control={localLightControl} onUpdate={readOnly ? requestedUpdateModel : onUpdateModel} />}
            {!readOnly && placementModel ? (
              <OpeningPlacementController
                daylightEnabled={renderOptions.daylight}
                definition={placementModel}
                floors={modelPlacementFloors}
                modelAssetVersion={modelAssetVersion}
                onPlaceModel={onPlaceModel}
                pickTargetsRef={pickTargetsRef}
              />
            ) : null}
            {!readOnly ? <PickBufferExporter
              onImage={setPickBufferDownload}
              onReady={(capture) => {
                pickBufferCaptureRef.current = capture
              }}
              pickTargetsRef={pickTargetsRef}
            /> : null}
            <FpsCounter onFpsChange={updateFps} movingOnly={readOnly || modellingLighting || liveLighting} />
            {readOnly && <ViewerAdaptiveResolution enabled={viewerTouchDevice && viewerRenderQuality === 'auto' && !isXrPresenting}
              onChange={setViewerResolution} />}
            <RendererStatsSampler onStatsChange={updateRendererStats} />
            {activeLightingPreparation && <LightingPreparationWatch mode={activeLightingPreparation.model}
              onFinished={finishLightingPreparation} />}
            {pathLighting && !isXrPresenting && <PathTracedViewport canvasRef={pathCanvasRef}
              ready={!shaderWarmupBlocked && !preparingAllFloors && !isTransformingModel && !placementModel && !roofPlacementPreview}
              revision={pathSceneRevision} daylight={renderOptions.daylight} lights={renderOptions.lights}
              direction={lightDirection} previewDirection={sunPreviewDirectionRef} lamps={liveLightingInput}
              selection={selectedModelId ?? selectedRoofId ?? selectedWallId ?? (selectedSurface ? JSON.stringify(selectedSurface) : undefined)}
              skyMode={renderOptions.skyMode} skyStrength={renderOptions.skyStrength} exposure={2 ** viewLighting.exposure} adaptExposure={adaptExposure} />}
            {voxelLighting && !isXrPresenting && <VxgiViewport canvasRef={voxelCanvasRef}
              finishRevision={voxelMaterialRevision}
              live={liveLighting} adaptExposure={adaptExposure} transforming={isTransformingModel}
              selection={selectedModelId ?? selectedRoofId ?? selectedWallId ?? (selectedSurface ? JSON.stringify(selectedSurface) : undefined)}
              onUnavailable={markVoxelUnavailable}
              roomLightShadowsEnabled={effectiveLightShadowControl.get}
              aoStrength={renderOptions.ambientOcclusion && !renderOptions.wireframe
                ? (lightingView === 'custom' ? renderOptions.ambientOcclusionIntensity : DESIGN_CONTACT_AO_STRENGTH) : 0}
              ready={lightingStarted && environmentReady && !shaderWarmupBlocked && !preparingAllFloors}
              key={`${rendererContextGeneration}:${floorGeometryStatusKey}:${roofGeometryKey}:${preparedSkirtingProfile}`} />}
            {!readOnly && <ViewportProgress indicatorRef={indirectLightingIndicatorRef} engineRef={engineStatusRef} fastRef={fastGIStatusRef} raySelected={sixRaySelected} diagnostics={developerLighting || voxelLighting} vxgiOwnsPreview={vxgiOwnsPreview} preparation={
              isAssetLoadPending || isTexturePreloadPending ? 'Loading models and textures...'
                : shaderWarmupBlocked ? 'Preparing scene geometry...'
                  : !designMode && !vxgiOwnsPreview && !lightingSceneReady ? 'Preparing lighting...'
                    : !environmentReady ? 'Preparing environment...'
                    : isShaderWarmupPending && !vxgiOwnsPreview ? 'Preparing scene...' : null
            } />}
            {readOnly && <ViewerProgress indicatorRef={viewerStatusRef} preparation={
              isAssetLoadPending || isTexturePreloadPending ? 'Loading models and textures...'
                : shaderWarmupBlocked ? 'Preparing view...'
                  : !lightingSceneReady ? 'Preparing lighting...'
                    : !environmentReady || isShaderWarmupPending ? 'Preparing scene effects...'
                      : scenePreparationPending ? 'Preparing view...' : null
            } />}
            {(!designMode || designSunShadows) && <SunShadowBlockerFilter key={`shadows-${rendererContextGeneration}`} />}
            {!readOnly && <WallOpeningPreview liveFloors={liveGeometryFloors} modelPreview={modelTransformPreviewRef} assignments={surfaceAssignments} />}
            <CameraRoomVisibilityTracker
              activeFloor={activeFloor}
              enabled={lightingStarted && occlusionCullingEnabled}
              onVisibilityChange={setRoomVisibilityState}
              renderedFloor={activeRenderedFloor}
            />
            <SceneAssetLoadTracker onPendingChange={updateAssetLoadPending} />
            <ColorPickResourceLifetime />
            {effectsStarted && <SceneResourcePreloader
              floors={floors}
              modelAssetVersion={modelAssetVersion}
              onPendingChange={updateTexturePreloadPending}
              renderedFloors={renderedFloors}
              surfaceAssignments={surfaceAssignments}
            />}
            {effectsStarted && <ShaderWarmup
              key={`shaders-${rendererContextGeneration}`}
              active={!vxgiOwnsPreview}
              composer={sceneComposerRef}
              lightingModel={lightingModel}
              blocked={!environmentReady || shaderWarmupBlocked || isXrPresenting}
              fadeWalls={renderOptions.fadeObstructingWalls}
              fadeRoofs={renderOptions.fadeObstructingRoofs}
              offscreen={postprocessingEnabled}
              onPendingChange={updateShaderWarmupPending}
              warmupKey={`${shaderWarmupKey}:${activeLocalLightLimit}:${designSunShadows}`}
            />}
            {basicSceneDiagnostic ? <BasicSceneRenderer pending={scenePreparationPendingReasons} /> : <SceneRenderer key={`display-${rendererContextGeneration}`} contentRevision={`${floorGeometryStatusKey}:${roofGeometryKey}:${sceneRevision}`} opaquePending={shaderWarmupBlocked} onOpaqueReady={startLightingPreparation} lightingStarted={lightingStarted} onLightingReady={startEffectsPreparation} blocked={!effectsStarted || !environmentReady || initialScenePreparationPending || isShaderWarmupPending || isAssetLoadPending || isTexturePreloadPending} offscreen={postprocessingEnabled}
              onSceneReady={finishProjectPresentation} requirePreparedFrame={preparingAllFloors}
              onLightingFrame={webGLLightingPreparation ? finishLightingPreparation : undefined}
              vxgiOwnsPreview={vxgiOwnsPreview}
              frameCapture={kitchenLayoutPreview && !renderOptions.roofsOnly ? kitchenFrameCapture : undefined}
              designMode={designMode}
              modellingDisplay={modellingLighting}
              limitIdleDraws={!adaptExposure}
              staticScene={readOnly} geometryPending={isLevelPreparationPending || isWallGeometryPending || isRoofGeometryPending || isCooperativePreparationPending || preparedBuildingRooms.pending || preparedGables.pending || preparedStoreys.pending}
              composer={sceneComposerRef} editing={isTransformingModel || !!placementModel || !!roofPlacementPreview || renderOptions.giProbes}
              selectionRevision={JSON.stringify([activeFloorId, selectedModelId, requestedSelectedModelIds, selectedRoofId, selectedWallId, selectedSurface])}
              wireframe={renderOptions.wireframe && renderOptions.wireframeHiddenSurfaces && !isXrPresenting} />}
            <SceneRenderInvalidator
              renderKey={`${floorGeometryStatusKey}:${shaderWarmupKey}:${surfaceAssignments.length}:${scenePreparationPending ? 'preparing' : 'ready'}`}
            />
            {WALL_RENDER_DEBUG_ENABLED ? <SceneObjectDebugProbe /> : null}
            <CameraFovController fov={cameraFov} />
            <CameraViewStateController
              navigationBounds={readOnly ? undefined : navigationBounds}
              onChange={onCameraViewStateChange}
              restoreRevision={cameraRestoreRevision}
              restoreState={cameraViewState}
            />
            {!designMode && <>
            <RendererLightCapabilities
              onLocalLightLimitChange={updateLocalLightLimit}
            />
            <LocalLightBudgetController
              enabled={voxelLighting || renderOptions.lights}
              cameraBudget={cameraLightBudgetEnabled}
              localLightLimit={activeLocalLightLimit}
              localShadowLightLimit={localShadowLightLimit}
              onLocalLightIdsChange={updateLocalLightIds}
              visibleRenderedFloors={visibleRenderedFloors}
            />
            </>}
            {!settings.skyboxId && !designMode && (settings.backgroundColor || !renderOptions.daylight) && <color
              attach="background"
              args={[settings.backgroundColor ?? '#020617']}
            />}
            {!settings.skyboxId && !settings.backgroundColor && !designMode && !renderOptions.roofsOnly && renderOptions.daylight && renderOptions.skybox ? (
              <CountrysideSkybox />
            ) : null}
            {designMode && <DesignLighting background={settings.backgroundColor} showBackground={!settings.skyboxId} sun={designSunShadows ? <SunLight
              design enabled shadows skyMode="clear" lightDirection={lightDirection}
              previewDirectionRef={sunPreviewDirectionRef} sceneBounds={sceneBounds} shadowMapSize={rendererShadowSize}
            /> : undefined} />}
            {settings.skyboxId && <SkyboxBackground key={settings.skyboxId} id={settings.skyboxId} onError={showEngineStatus} />}
            {!designMode && lightingStarted && <>
            <AmbientFillLight
              exteriorTint={exteriorAmbientTint}
              skyMode={renderOptions.skyMode}
              lightDirection={lightDirection}
              previewDirectionRef={sunPreviewDirectionRef}
              strength={renderOptions.softAmbientShading ? renderOptions.softAmbientStrength : 0}
              ambientTerm={ambientTerm}
              daylight={renderOptions.daylight}
            />
            <SunLight
              skyMode={renderOptions.skyMode}
              skyStrength={renderOptions.skyStrength}
              shadowControl={sceneShadowControl}
              enabled={renderOptions.daylight}
              lightDirection={lightDirection}
              previewDirectionRef={sunPreviewDirectionRef}
              sceneBounds={sceneBounds}
              shadowMapSize={isXrPresenting ? XR_SUN_SHADOW_MAP_SIZE : rendererShadowSize}
              shadows={sunShadowsEnabled}
            />
            <FixedLocalLightPool
              control={localLightControl}
              powered={renderOptions.lights}
              activeFloorId={activeFloorId}
              localLightIds={localLightIds}
              shadowControl={effectiveLightShadowControl}
              maxLights={activeLocalLightLimit}
              capacities={capacities}
              shadowsEnabled={renderOptions.shadows && !isXrPresenting}
              visibleRenderedFloors={visibleRenderedFloors}
            />
            {!vxgiOwnsPreview && <RoomLightMaskController
              occlusionRevision={roomOcclusionRevision}
              occlusionBlocked={shaderWarmupBlocked || isTransformingModel}
              portals={renderOptions.floorSlabs ? visibleRenderedFloors.flatMap(({ floor }) => {
                const input = floorSurfaceInputs.get(floor.id)
                return input?.upperFloor ? [
                  { y: floor.elevation + floor.roomHeight - CEILING_VERTICAL_OVERLAP_METERS, openings: input.ceilingOpenings },
                  { y: input.upperFloor.elevation, openings: input.slabOpenings },
                ] : []
              }) : []}
              shadowsEnabled={renderOptions.shadows && !isXrPresenting}
              activeRenderedFloor={activeRenderedFloor}
              floors={floors}
              shadowControl={effectiveLightShadowControl}
              localLightIds={localLightIds}
              maxLights={activeLocalLightLimit}
              capacities={capacities}
              visibleRenderedFloors={visibleRenderedFloors}
            />}
            {!voxelLighting && developerLighting && furnitureLightingEnabled && furnitureLightingId && <FurnitureLightingExperiment
              modelId={furnitureLightingId} onStatus={setFurnitureLightingStatus} />}
            {!voxelLighting && developerLighting && !readOnly && <LumenOptions enabled={lumen && renderOptions.indirectLighting && !renderOptions.wireframe && !renderOptions.roofsOnly}
              blocked={shaderWarmupBlocked || isTransformingModel} diagnostic={lumenView} openings={exteriorOpenings} trace={lumenTrace}
              compactCenter={sceneBounds.lumenCenter}
              revision={`${experimentalHybridRevision}:${floorGeometryStatusKey}:${roofGeometryKey}`} />}
            {!voxelLighting && <IndirectLighting
              key={`gi-${rendererContextGeneration}`}
              softFloorGICm={softFloorGICm}
              onSoftFloorGIStatus={setSoftFloorGIStatus}
              whiteModel={renderOptions.whiteModel}
              captureReflections={renderOptions.roomReflections}
              automaticBake={lightingUpdateMode === 'automatic'}
              modellingEnabled={modellingLighting}
              lumen={lumen}
              experimentalHybridMode={!readOnly && !basicSceneDiagnostic ? experimentalHybridMode : 'production'}
              experimentalHybridRevision={experimentalHybridRevision}
              experimentalHybridBlocked={scenePreparationPending || isTransformingModel}
              experimentalHybridTransforming={isTransformingModel}
              sixRay={sixRay}
              sixRayOpenings={exteriorOpenings}
              sixRayRevision={`${experimentalHybridRevision}:${floorGeometryStatusKey}:${roofGeometryKey}`}
              sixRayBlocked={shaderWarmupBlocked || isTransformingModel}
              modellingRevision={modellingLightingRevision}
              modellingBlocked={scenePreparationPending || isTransformingModel}
              onModellingUnavailable={handleModellingUnavailable}
              bakeRevision={activeBakeRevision}
              liveEditPending={() => !sameIndirectFloorStructure(liveGeometryFloors.current, sourceFloors)}
              liveInput={liveLightingInput}
              cacheBlocked={shaderWarmupBlocked || lightingCacheKeys.pending || isTransformingModel}
              effectsEnabled={effectsStarted}
              inspectPoint={renderOptions.giInspector}
              diffuseEnabled={renderOptions.indirectLighting}
              fastEnabled={renderOptions.fastGI && (lightingUpdateMode === 'automatic' || renderOptions.indirectLighting)}
              diffuseProbeResolution={diffuseProbeResolution}
              floors={indirectFloors}
              revision={indirectLightingRevision}
              blocked={scenePreparationPending || lightingCacheKeys.pending || isTransformingModel}
              enabled={!renderOptions.wireframe && !renderOptions.roofsOnly}
              showProbes={renderOptions.giProbes}
              savedCache={savedIndirectLighting}
              cacheProjectKey={lightingCacheKeys.projectKey}
              cacheAssetKey={lightingCacheKeys.assetKey}
              cacheSettings={indirectCacheSettings}
              cacheExportable={(showAllFloorsInScene || sourceFloors.length === 1) && !renderOptions.wireframe && !renderOptions.roofsOnly}
              onCacheReady={onIndirectLightingReady}
              requireSavedCache={readOnly && !!savedIndirectLighting}
              daylight={renderOptions.daylight}
              daylightBounceStrength={renderOptions.daylightBounceStrength}
              localLights={indirectLocalLights}
              indoorFill={ambientTerm}
              exteriorSkyFill={readOnly ? 1 : renderOptions.exteriorSkyFill}
            />}
            {!voxelLighting&&!readOnly&&!modellingLighting&&!sixRay&&!lumen&&refinementRequest>0&&lightingRefinement!=='fast'&&renderOptions.indirectLighting&&!renderOptions.wireframe&&!renderOptions.roofsOnly&&<LocalSunPreview
              manualRequest={refinementRequest} quality={lightingRefinement} compareOriginal={compareProbeLighting} revision={`${rendererContextGeneration}:${lightingResetRevision}:${indirectLightingRevision}`}
              onStatus={setLightingRefinementStatus} />}
            </>}

            {!basicSceneDiagnostic && !designMode && !voxelLighting && <ExteriorSkyOcclusion
              enabled={renderOptions.exteriorSkyOcclusion && renderOptions.daylight && !renderOptions.wireframe}
              strength={renderOptions.exteriorSkyOcclusionStrength}
              blocked={shaderWarmupBlocked || isTransformingModel}
              onStatus={setExteriorSkyStatus} />}
            {!renderOptions.roofsOnly && groundPlaneBounds ? (
              <>
                <mesh
                  position={[
                    groundPlaneBounds.centerX,
                    -0.01,
                    groundPlaneBounds.centerZ,
                  ]}
                  rotation={[-Math.PI / 2, 0, 0]}
                  receiveShadow={renderOptions.shadows}
                  renderOrder={0}
                  userData={{ houseDesignerRole: 'ground-plane', groundBounceCutouts }}
                >
                  <planeGeometry args={[groundPlaneBounds.size, groundPlaneBounds.size]} onUpdate={geometry => {
                    const positions = geometry.attributes.position, uv = geometry.attributes.uv
                    for (let i = 0; i < uv.count; i++) uv.setXY(i,
                      positions.getX(i) + groundPlaneBounds.centerX, positions.getY(i) - groundPlaneBounds.centerZ)
                    uv.needsUpdate = true
                  }} />
                  {outdoorGroundMaterial ? <SurfaceMeshStandardMaterial material={outdoorGroundMaterial}
                    groundShader={groundShadowShader} wireframe={renderOptions.wireframe} /> : <meshStandardMaterial
                    {...groundShadowShader}
                    color="#f8fafc"
                    userData={{ groundDisplayTint }}
                    depthWrite
                    wireframe={renderOptions.wireframe}
                  />}
                </mesh>
              </>
            ) : null}

            {showImages && !renderOptions.roofsOnly && visibleRenderedFloors.filter(({ floor }) => floor.id === activeFloorId)
              .map(({ floor }) => floor.groundImage &&
              <GroundImage3D key={`ground-image-${floor.id}`} image={floor.groundImage} elevation={floor.elevation} floorId={floor.id} />)}

            {!showAllFloorsInScene && !renderOptions.roofsOnly && renderOptions.referenceFloors && activeFloor
              ? renderedFloors.filter(({ floor }) => floor.elevation < activeFloor.elevation)
                .map(data => <LowerFloorReference key={data.floor.id} data={data} activeElevation={activeFloor.elevation} />)
              : null}

            {!showAllFloorsInScene && !renderOptions.roofsOnly ? renderedFloors
              .filter(({ floor }) => floor.id !== activeFloorId && dormerInteriors.floorRecesses.some(recess =>
                recess.floorId === floor.id && activeFloor?.models.some(model => model.id === recess.modelId)))
              .map(({ floor, rooms, roomSurfacePolygonsBySignature }) => {
                const lower = floorsByElevation.filter(candidate => candidate.elevation < floor.elevation).at(-1)
                const stairs = lower ? getStairSlabOpenings(lower, floor, floors, modelsById) : []
                const openings = [...stairs, ...getRoofCeilingCutouts(wallClippingRoofs.map(candidate => candidate.resolved),
                  floor.elevation)]
                const roomFloors = getRoomFloorPolygons(rooms, roomSurfacePolygonsBySignature)
                const recesses = dormerInteriors.floorRecesses.filter(recess => activeFloor?.models.some(model => model.id === recess.modelId))
                const extensions = getDormerFloorPatches(recesses, floor.id, roomFloors, openings, stairs)
                return <RoomFloorExtensions key={`dormer-floor:${floor.id}`} floor={floor} rooms={rooms}
                  extensions={extensions} roomFloors={roomFloors} surfaceAssignments={surfaceAssignments}
                  wireframe={renderOptions.wireframe} onRegisterPickTarget={registerPickTarget} />
              }) : null}

            {buildingScene}
            {!renderOptions.roofsOnly && kitchenLayoutPreview && visibleRenderedFloors
              .filter(({ floor }) => floor.id === kitchenLayoutPreview.floorId)
              .map(({ floor }) => <KitchenLayoutPreviewMeshes key={floor.id} floor={floor}
                units={kitchenLayoutPreview.units} castsShadow={renderOptions.shadows} />)}

            {!renderOptions.roofsOnly && floorsByElevation.map((upper, index) => {
              const lower = floorsByElevation[index - 1]
              const data = renderedFloorsById.get(upper.id)
              return lower && data && (showAllFloorsInScene || activeFloorId === upper.id) ?
                <OpenStairwellGuardrails key={upper.id} lower={lower} upper={upper} walls={data.geometryContextWalls}
                  modelAssetVersion={modelAssetVersion} castsShadow={renderOptions.shadows} wireframe={renderOptions.wireframe} /> : null
            })}

            {!showAllFloorsInScene && !renderOptions.roofsOnly && activeFloor && floorBelowActive ? (
              <UpperFloorStairGuardrails lower={floorBelowActive} elevation={activeFloor.elevation}
                castsShadow={renderOptions.shadows} wireframe={renderOptions.wireframe} />
            ) : null}

            {!renderOptions.roofsOnly ? inheritedRoofRenderedFloors.map(({ floor, renderedWalls, rooms }) => (
              <group key={`inherited-roofs:${sceneRevision}:${floor.id}`}>
                <RoofMeshes
                  buildingRoomVolumes={buildingRoomVolumes}
                  wallClippingRoofs={wallClippingRoofs}
                  floor={floor}
                  isActive={false}
                  onRegisterPickTarget={registerPickTarget}
                  renderedWalls={renderedWalls}
                  rooms={rooms}
                  roofFaceSide={roofFaceSide}
                  selectedRoofId={selectedRoofId}
                  selectedSurface={selectedSurface}
                  shadowsEnabled={renderOptions.shadows}
                  surfaceAssignments={surfaceAssignments}
                  wireframe={renderOptions.wireframe}
                />
                <Suspense fallback={null}>
                  {floor.models.filter(model => model.roofAttachment &&
                    dormerInteriors.baseElevations.get(model.id) === activeFloor?.elevation).map(model => (
                    <ModelMesh key={model.id}
                      daylightEnabled={renderOptions.daylight} elevation={floor.elevation} floorId={floor.id}
                      frustumCullingEnabled={objectFrustumCullingEnabled} isActive isSelected={isModelSelected(model.id)}
                      lightMarkersVisible={false} model={model} models={floor.models} modelAssetVersion={modelAssetVersion}
                      pickTargetsRef={pickTargetsRef} onRegisterPickTarget={registerPickTarget}
                      onTransformActiveChange={setTransformingModel} onUpdateModel={onUpdateModel}
                      roomHeight={floor.roomHeight} rooms={rooms} roofs={floor.roofs ?? []}
                      shadowsEnabled={renderOptions.shadows} surfaceAssignments={surfaceAssignments}
                      stairSnapWalls={floor.walls} transformEnabled={selectedModelId === model.id} transformMode={transformMode}
                      walls={floor.walls} wireframe={renderOptions.wireframe} />
                  ))}
                </Suspense>
              </group>
            )) : null}

            {!renderOptions.roofsOnly && !renderOptions.hideRoofs && roofPlacementPreview ? (
              <RoofPlacementPreviewMesh
                floors={floors}
                preview={roofPlacementPreview}
              />
            ) : null}

            <GamepadCameraControls enabled={!navigationLocked}
              walk={readOnly ? viewerMode === 'walk' : headHeightEnabled}
              headHeight={headHeightY} speed={readOnly ? 2.4 : WALK_CAMERA_SPEED}
              transforming={isTransformingModelRef} />
            {readOnly ? <ViewerCameraControls mode={viewerMode}
              headHeight={(activeFloor?.elevation ?? 0) + VIEWER_HEAD_HEIGHT} enabled={!navigationLocked} /> : <WalkCameraControls
              deferRightButtonLook={hasContextMenu && !placementModel}
              enabled={!navigationLocked}
              headHeightEnabled={headHeightEnabled}
              headHeightY={headHeightY}
              isTransformingRef={isTransformingModelRef}
              movementEnabled
              navigationLocked={navigationLocked}
              pickTargetsRef={pickTargetsRef}
              selectedModelId={selectedModelId}
            />}
            {showEditorTouchControls && <ViewerCameraControls mode={headHeightEnabled ? 'walk' : 'fly'}
              headHeight={headHeightY} enabled={!editorTouchSuspended} touchInput={editorTouchInput}
              editorTransforming={isTransformingModelRef} walkSpeed={WALK_CAMERA_SPEED} />}
            {postprocessingEnabled ? (<>
              <AmbientOcclusionToggle composer={sceneComposerRef} enabled={renderOptions.ambientOcclusion} opaqueDepthOnly={designMode} />
              <EffectComposer
                ref={sceneComposerRef}
                enabled={false}
                multisampling={0}
                resolutionScale={AMBIENT_OCCLUSION_SETTINGS.resolutionScale}
              >
                {postprocessingEffects}
              </EffectComposer>
            </>) : null}
            </WallSurfaceBatches>
            </RoofVisibilityContext.Provider>
            </RoofViewFadeContext.Provider>
            </WallViewFadeContext.Provider>
            </PbrEnvironmentProvider>
          </MaterialVariationVrContext.Provider>
        </HorizontalSurfaceVisibilityContext.Provider>
        </ImportedModelBatchingContext.Provider>
          </BuildingRoomCutsContext.Provider>
        </GableClipContext.Provider>
        </RoofGableContext.Provider>
        </StairWallCutContext.Provider>
        </CeilingMountContext.Provider>
        </StoreyGeometryContext.Provider>
        </DormerBaseElevationsContext.Provider>
        </DormerWallContactsContext.Provider>
        </DormerWallJunctionContext.Provider>
        </DormerRoomClipContext.Provider>
        </LiveGeometryFloorsContext.Provider>
        </ModelTransformPreviewContext.Provider>
        </RoomWallShadingContext.Provider>
        </DesignMaterialContext.Provider>
          </DeferredCanvasContents>
        </Canvas>
        {showEditorTouchControls && <ViewerTouchControls input={editorTouchInput}
          resetKey={`${activeFloorId}:${cameraRestoreRevision}:${sceneRevision}:${rendererContextGeneration}`}
          suspended={editorTouchSuspended} />}
        {!readOnly ? <><div
          ref={engineStatusRef}
          className="viewport-engine-status is-idle"
          aria-live="polite"
          aria-label="3D engine status"
        >
          Preparing 3D view…
        </div>
        <EngineConsoleOverlay
          isOpen={isEngineConsoleOpen}
          onClose={() => onEngineConsoleOpenChange(false)}
        />
        </> : null}
        {readOnly ? <><div ref={viewerStatusRef} className="viewer-status" role="status" aria-live="polite" aria-atomic="true" aria-label="Scene status">
          Preparing view...
        </div><div ref={fpsIndicatorRef} className="viewer-performance" aria-label="Movement frame rate" title="Last frame rate measured while moving">-- FPS</div></> : null}
        {!readOnly ? <div className="viewport-indicators">
          <div
            ref={fpsIndicatorRef}
            className="viewport-indicator"
            aria-label="3D frames per second"
            title={modellingLighting || liveLighting ? 'Last frame rate measured while moving' : undefined}
          >
            -- FPS
          </div>
          {developerLighting && <><div className="viewport-indicator" aria-label="Contributing lights">
            {lightIndicator.contributing}/{lightIndicator.total} lights
          </div>
          <div
            ref={shaderIndicatorRef}
            className="viewport-indicator"
            aria-label="Compiled shader programs"
          >
            0 shaders
          </div>
          <div
            ref={callsIndicatorRef}
            className="viewport-indicator"
            aria-label="3D draw calls"
          >
            0 calls
          </div></>}
          {(!designMode || pathLighting) && <div ref={indirectLightingIndicatorRef} className="viewport-indicator" aria-label="Lighting preview progress" />}
          {!designMode && lightingRefinement!=='fast'&&refinementRequest>0&&<div className="viewport-indicator" aria-label="Lighting refinement progress"
            style={{maxWidth:260,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
            {compareProbeLighting?'Showing walkthrough lighting':<LightingRefinementStatus store={refinementStatus} prefix="Refinement: " fallback="waiting" />}
          </div>}
          {developerLighting && <><div
            ref={resourcesIndicatorRef}
            className="viewport-indicator"
            aria-label="3D scene resources"
          >
            0 geo / 0 tex
          </div>
          <div
            ref={trianglesIndicatorRef}
            className="viewport-indicator"
            aria-label="3D rendered triangles"
          >
            0 tris
          </div></>}
        </div> : null}
        {!readOnly && (!designMode || designSunShadows || pathLighting) ? <LightGimbal
          lightDirection={lightDirection}
          previewDirectionRef={sunPreviewDirectionRef}
          onLightDirectionChange={commitSunDirection}
        /> : null}
        {contextMenu && hasContextMenu && (onOpenProperties || canEditContextModel || (contextModel && onDeleteModel)) && <ViewportContextMenu position={contextMenu} onDismiss={closeContextMenu}>
          {onOpenProperties && <button type="button" onClick={() => {
            onOpenProperties()
            closeContextMenu()
          }}>Properties</button>}
          {canEditContextModel && contextModel && onEditModelVariety && <button type="button" onClick={() => {
            closeContextMenu()
            onEditModelVariety(contextModel.id)
          }}>Edit variety</button>}
          {contextModel && onDeleteModel && <button type="button" className="context-danger-action" onClick={() => {
            onDeleteModel(contextModel.id)
            closeContextMenu()
          }}>Delete object(s)</button>}
        </ViewportContextMenu>}
      </div>
    </section>
  )
}
