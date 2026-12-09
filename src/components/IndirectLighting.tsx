import {requestedIndirectSpatialInterpolation} from '../indirectSpatialInterpolation'
/* eslint-disable react-hooks/immutability -- Cached Three.js resources are updated imperatively. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { recordViewportLightingWork } from '../viewportLightingWork'
import { Box3, Color, CubeCamera, HalfFloatType, LinearSRGBColorSpace, Material, Matrix4, Mesh,
  MeshStandardMaterial, PerspectiveCamera, PointLight, SpotLight, RGBAFormat, DataTexture, FloatType, NearestFilter, Vector3,
  WebGLCubeRenderTarget, Light, Scene, type Camera, type Texture, type WebGLRenderTarget } from 'three'
import { requestedIndirectSHOrder, supportedIndirectSHOrder } from '../indirectSH'
import { lightingDiagnosticsEnabled } from '../lightingDiagnostics'
import { createIndirectProbeIntegrator } from '../indirectProbeIntegration'
import { createIndirectSurfaceCache, prepareIndirectSurfaceCaptureKey, supportsIndirectSurfaceCapture } from '../indirectSurfaceCache'
import { indirectSurfaceLights, indirectSurfaceSun } from '../indirectSurfaceRelighting'
import { createIndirectLightingUpdates, indirectLightingStructureKey, indirectSkyIndependentRevision, prioritizeIndirectLighting } from '../indirectContinuousLighting'
import { indirectContentKey, indirectLightingSettingsKey, loadIndirectLighting, loadIndirectReflections, saveIndirectLighting, savedIndirectLightingMatches,
  type IndirectLightingSettings, type SavedIndirectLighting } from '../indirectLightingPersistence'
import { createIndirectField, restoreIndirectField, serializeIndirectField, INDIRECT_ATLAS_SIZE, INDIRECT_MAX_LOCAL_LIGHTS, indirectGeometryFingerprintSteps, writeIndirectProbe,writeIndirectContactTexture, type IndirectFloor, type IndirectRegion } from '../indirectLighting'
import {requestedIndirectContacts,INDIRECT_CONTACT_CAPTURE_NEAR,type IndirectContactSeed} from '../indirectContactProbes'
import {getIndirectReceiverSeeds} from '../indirectReceiverSafety'
import {snapshotIndirectContactReceivers} from '../indirectContactReceivers'
import { indirectGeometryRanges, snapshotIndirectGeometry } from '../indirectVisibility'
import { IndirectLightingClient } from '../indirectLightingClient'
import { applyIndirectLightingShader, createIndirectUniforms, enableExteriorSkyMaterial, setIndirectLocalReflection, updateIndirectUniforms } from '../indirectLightingShader'
import { isExteriorSkyReceiver } from '../exteriorSkyReceivers'
import { furnitureLightingSources } from '../furnitureLightingMaterials'
import { applySpecularOnlyImageBasedLighting } from '../materials/imageBasedLighting'
import { pointIsInsideRoomPolygon } from '../roomLightMask'
import { roomLightCaptureUniform } from '../roomLightShader'
import { compileShaderWarmup, createShaderWarmupSnapshot, prepareShaderWarmupSnapshot, prepareShaderWarmupResources, prepareShaderWarmupPipelines, prepareShaderWarmupSceneRevision, isSelectionDecoration } from '../shaderWarmup'
import { createIndirectBounceField, createIndirectPreviewField, indirectPreviewCoefficients, liveIndirectFaceBudget, liveIndirectTimeBudget, shouldPublishLivePreview } from '../indirectLivePreview'
import {legacyIndirectLightingMatches} from '../indirectLightingPersistence'
import { IndirectLightingProbes } from './IndirectLightingProbes'
import { SoftFloorGI } from './SoftFloorGI'
import { IndirectLightingInspector } from './IndirectLightingInspector'
import { DIFFUSE_PROBE_RESOLUTIONS, type DiffuseProbeResolution } from '../indirectProbeResolution'
import { indirectLocalChanges, indirectRegionKey, indirectZoneProbes, type IndirectZonePlan, type IndirectModelBounds } from '../indirectLightingZones'
import { INDIRECT_FURNITURE_PROBE_VERSION } from '../indirectFurnitureProbes'
import { prepareIndirectCaptureScene } from '../indirectCaptureScene'
import { isViewportInteracting, markViewportNavigation, runViewportTask, yieldToViewport } from '../viewportScheduling'
import { IndirectReflectionClient } from '../indirectReflectionClient'
import { requestShaderWarmup, setViewportEnvironmentMap, shaderWarmupGeneration, subscribeShaderWarmup } from '../shaderWarmupState'
import { createViewportScanScheduler } from '../viewportScan'
import { prepareTextureReplacement, prepareTextureUpload } from '../textureUpload'
import { createIndirectMultiview } from '../indirectMultiview'
import { INDIRECT_VOLUME_SAMPLING_VERSION } from '../indirectVolume'
import { FastGI } from './FastGI'
import { ModellingLighting } from './ModellingLighting'
import { SixRayLighting } from './SixRayLighting'
import type { SixRayOpening, SixRayOptions } from '../sixRayLighting'
import { sameIndirectLightLayout, type IndirectLiveInput } from '../indirectLiveInput'
import { createIndirectGpuPreview } from '../indirectGpuPreview'
import { createIndirectBakePolicy } from '../indirectBakePolicy'
import { createIndirectModePolicy } from '../indirectModePolicy'
import { createDaylightSky, daylightSkyBase, daylightSunElevation, daylightTransportSkyBase } from '../daylightSky'
import { createLightingPerformance } from '../lightingPerformance'
import { isLightingGlazing } from '../lightingVisibility'
import { LightingDiagnostics } from './LightingDiagnostics'
import { SunBounceExperiment } from './SunBounceExperiment'
import { prepareSunOffField } from '../indirectSunBouncePreparation'
import {isWallClippingPending} from '../wallEngine/wallRoofClipClient'
import {isRoofAssemblyPending} from '../roofAssemblyClient'

type Sample = { region: IndirectRegion; position: Vector3; probe?: number; pass: number; reflection?: boolean }
export type IndirectLocalLight = { position: [number, number, number]; target: [number, number, number];
  kind: 'point' | 'spot'; color: string; power: number; distance: number; falloff: number; angle: number; penumbra: number; diameter?: number }
const NO_LOCAL_LIGHTS: IndirectLocalLight[] = []

/** Progressive world-space GI with bounded capture batches and portable completed lighting. */
export function IndirectLighting({ liveInput, floors, revision, blocked, enabled, indoorFill, daylight, daylightBounceStrength = 1, localLights: inputLights = NO_LOCAL_LIGHTS, showProbes = false,
  savedCache, cacheProjectKey = '', cacheAssetKey = '', cacheSettings: requestedCacheSettings, cacheExportable = false, onCacheReady, requireSavedCache = false,
  diffuseProbeResolution = 16, diffuseEnabled = true, fastEnabled, modellingEnabled = false, modellingRevision = revision, modellingBlocked = blocked, onModellingUnavailable, automaticBake = true, bakeRevision = 0, liveEditPending, captureReflections = false, diffuseBounces = requestedCacheSettings?.diffuseBounces??6, inspectPoint = false, whiteModel = false, cacheBlocked = blocked, effectsEnabled = true, softFloorGICm = 10, onSoftFloorGIStatus, sunBounceStrength = 1, onSunBounceStatus, separateSun = false, exteriorSkyFill = 1,
  experimentalHybridMode = 'production', experimentalHybridRevision = '', experimentalHybridBlocked = blocked,
  experimentalHybridTransforming = false, lumen = false, sixRay, sixRayRevision = '', sixRayOpenings = [], sixRayBlocked = blocked }: {
  lumen?: boolean
  sixRay?: SixRayOptions
  sixRayRevision?: string
  sixRayOpenings?: SixRayOpening[]
  sixRayBlocked?: boolean
  experimentalHybridMode?: import('../../experiments/ml-gi/phase5/editor').HybridMode
  experimentalHybridRevision?: string
  experimentalHybridBlocked?: boolean
  experimentalHybridTransforming?: boolean
  modellingEnabled?: boolean
  modellingRevision?: string
  modellingBlocked?: boolean
  onModellingUnavailable?: (reason: string) => void
  softFloorGICm?: number; onSoftFloorGIStatus?: (status:string)=>void
  sunBounceStrength?: number; onSunBounceStatus?: (status:string)=>void
  separateSun?: boolean
  exteriorSkyFill?: number
  whiteModel?: boolean
  diffuseBounces?: number
  captureReflections?: boolean
  liveEditPending?: () => boolean
  automaticBake?: boolean; bakeRevision?: number
  liveInput?: IndirectLiveInput
  cacheBlocked?: boolean; effectsEnabled?: boolean
  inspectPoint?: boolean
  diffuseEnabled?: boolean
  fastEnabled?: boolean
  diffuseProbeResolution?: DiffuseProbeResolution
  floors: IndirectFloor[]; revision: string; blocked: boolean; enabled: boolean; indoorFill: number; daylight: boolean
  localLights?: IndirectLocalLight[]
  daylightBounceStrength?: number
  showProbes?: boolean
  savedCache?: SavedIndirectLighting; cacheProjectKey?: string; cacheAssetKey?: string
  cacheSettings?: IndirectLightingSettings; cacheExportable?: boolean
  onCacheReady?: (cache: SavedIndirectLighting | undefined) => void
  requireSavedCache?: boolean
}) {
  const { camera, gl, invalidate, scene } = useThree()
  useLayoutEffect(() => { recordViewportLightingWork(scene, 'probeSessions') }, [scene])
  const max3DTextureSize = useMemo(() => { const context = gl.getContext() as WebGL2RenderingContext; return context.getParameter(context.MAX_3D_TEXTURE_SIZE) as number }, [gl])
  const requestedSHOrder = requestedIndirectSHOrder(requireSavedCache ? savedCache?.settings.shOrder ?? 1 : undefined)
  const shOrder = supportedIndirectSHOrder(requestedSHOrder, floors.length, max3DTextureSize, lightingDiagnosticsEnabled)
  const spatialInterpolation=requestedIndirectSpatialInterpolation(requireSavedCache?savedCache?.settings.spatialInterpolation??'legacy':undefined)
  const contactLighting=requestedIndirectContacts()&&shOrder===1&&gl.capabilities.maxFragmentUniforms>=512
  const cacheSettings = useMemo(() => requestedCacheSettings && ({ ...requestedCacheSettings, contactLighting:contactLighting?true:undefined,contactLightingVersion:contactLighting?1:undefined, spatialInterpolation:spatialInterpolation==='legacy'?undefined:spatialInterpolation, shOrder: shOrder === 2 ? 2 as const : undefined }), [requestedCacheSettings, shOrder,spatialInterpolation,contactLighting])
  useEffect(() => {
    scene.userData.indirectSHExperiment = { requested: requestedSHOrder, selected: shOrder, coefficientCount: shOrder === 2 ? 9 : 4, reason: requestedSHOrder !== shOrder ? 'Lighting volumes exceed the device 3D texture limit; using L1.' : undefined }
  }, [scene, shOrder, requestedSHOrder])
  const [performanceProfile]=useState(()=>createLightingPerformance(gl))
  const [skyEnvironment]=useState(()=>createDaylightSky(16, 'transport'))
  const bounceCount=Math.max(2,Math.min(8,Math.floor(diffuseBounces)))
  const effectsAllowed = useRef(effectsEnabled)
  useEffect(() => { effectsAllowed.current = effectsEnabled }, [effectsEnabled])
  const layoutKey = JSON.stringify(floors)
  const lightKey = JSON.stringify(inputLights)
  const localLights = useMemo(() => JSON.parse(lightKey) as IndirectLocalLight[], [lightKey])
  const [initialField] = useState(() => createIndirectField([], 0, shOrder))
  const workField = useRef(initialField), displayField = useRef(initialField)
  const displayDaylight = useRef(daylight)
  const requestedLighting = useRef({ daylight, lights: localLights.some(light => light.power > 0) })
  const bounceField = useRef<typeof initialField | null>(null)
  const ownedFields = useRef(new Set<typeof initialField>())
  useLayoutEffect(() => { ownedFields.current.add(initialField) }, [initialField])
  const client = useMemo(() => new IndirectLightingClient(), [])
  const separationPending = useRef(false)
  const separationBake = useRef(false)
  useEffect(()=>{if(!separateSun&&sunBounceStrength===1)separationBake.current=false},[separateSun,sunBounceStrength])
  
  const [uniforms] = useState(() => {const values=createIndirectUniforms(initialField);values.hdGIContactMode.value=contactLighting?1:0;values.hdFastFeature.value=modellingEnabled?1:0;return values})
  const hybrid = useRef<ReturnType<typeof import('../../experiments/ml-gi/phase5/editor').installExperimentalHybrid> | null>(null)
  const suspendProduction = modellingEnabled || !!sixRay || lumen
  const useHybrid = import.meta.env.DEV && experimentalHybridMode !== 'production' && enabled && diffuseEnabled && !suspendProduction
  useLayoutEffect(() => {
    if (!useHybrid) return
    let current = true
    void import('../../experiments/ml-gi/phase5/editor').then(module => {
      if (!current) return
      hybrid.current = module.installExperimentalHybrid({ root: { scene, gl, invalidate }, field: () => displayField.current,
        uniforms, graph: () => scene.userData.indirectLighting?.source === 'saved'
          ? client.gpuPreview(true, { field: serializeIndirectField(displayField.current), geometry: snapshotIndirectGeometry(scene) })
          : client.gpuPreview(true) })
      invalidate()
    }).catch(error => {
      if (current) scene.userData.experimentalHybridGI = { state: 'fallback', active: 'production', detail: String(error) }
    })
    return () => { current = false; hybrid.current?.dispose(); hybrid.current = null; delete scene.userData.experimentalHybridGI }
  }, [client, experimentalHybridRevision, gl, invalidate, scene, uniforms, useHybrid])
  useFrame(() => {
    if (useHybrid) hybrid.current?.tick(experimentalHybridMode, daylightBounceStrength, experimentalHybridBlocked, experimentalHybridTransforming)
  })
  // Once requested, keep the receiver variant resident. Switching back only
  // changes the published lighting weight, so repeated switches reuse programs.
  const [modellingPrepared, setModellingPrepared] = useState(modellingEnabled)
  useLayoutEffect(() => { if (modellingEnabled) setModellingPrepared(true) }, [modellingEnabled])
  const productionSuspended = useRef(suspendProduction)
  useLayoutEffect(() => { productionSuspended.current = suspendProduction }, [suspendProduction])
  useLayoutEffect(() => {
    // Exterior display balance is independent of the saved indoor bake.
    uniforms.hdExteriorSkyFill.value = exteriorSkyFill
    scene.userData.displayEffectRevision = (scene.userData.displayEffectRevision ?? 0) + 1
    invalidate()
  }, [exteriorSkyFill, uniforms, scene, invalidate])
  useLayoutEffect(() => {
    uniforms.hdWhiteModel.value = whiteModel ? 1 : 0
    scene.userData.liveLightRevision = (scene.userData.liveLightRevision ?? 0) + 1
    invalidate()
  }, [whiteModel, uniforms, scene, invalidate])
  const markDisplayedLighting = useCallback((capturedDaylight: boolean) => {
    displayDaylight.current = capturedDaylight
    const requested = requestedLighting.current
    uniforms.hdGIDisplayStrength.value = capturedDaylight === requested.daylight && (requested.daylight || requested.lights) ? 1 : 0
    scene.userData.lightingPublicationAt=performance.now()
  }, [uniforms,scene])
  const pendingUpdate = useRef(true), preparing = useRef(false), preparedKey = useRef(''), geometrySignature = useRef('')
  const preparingVersion = useRef(-1), interactionUntil = useRef(0), warming = useRef(false)
  const preparedLightPositions = useRef('')
  const sceneUpdateRequested = useRef(false)
  const lastSceneReplacement = useRef(-Infinity)
  const liveUpdates = useRef(createIndirectLightingUpdates())
  const liveSweep = useRef(false), liveSunKey = useRef('')
  const sourceSun = useRef<ReturnType<typeof indirectSurfaceSun>>(undefined)
  const globalLiveChange = useRef(false)
  const requestedStructure = useRef('')
  const capturePrograms = useRef(new Map<string, { signature: string; revision: string; materials: Set<Material> }>())
  const captureScene = useRef<Awaited<ReturnType<typeof prepareIndirectCaptureScene>>>(null)
  const multiview = useRef<ReturnType<typeof createIndirectMultiview>>(null)
  const multiviewProbe = useRef(false)
  const surfaceScene = useRef<Awaited<ReturnType<typeof prepareIndirectCaptureScene>>>(null)
  const surfaceCache = useRef<ReturnType<typeof createIndirectSurfaceCache>>(null), surfaceCacheKey = useRef('')
  // Keep one compiled predecessor until its replacement acquires the same GPU
  // programs. Disposing it first evicts generic GI shaders on every door move.
  const previousSurfaceCache = useRef<ReturnType<typeof createIndirectSurfaceCache> | null>(null)
  const surfaceSunEnabled = useRef(false)
  const gpuPreview = useRef<ReturnType<typeof createIndirectGpuPreview> | null>(null)
  const previousGpuPreview = useRef<ReturnType<typeof createIndirectGpuPreview> | null>(null)
  const gpuPreviewSetup = useRef<object | null>(null)
  const gpuLive = useRef({ revision: -1, cursor: 0, probes: [] as typeof initialField.probes, started: 0, active: false })
  const lastLightingInput = useRef(-Infinity), liveInputKey = useRef('')
  const bakeTriangles = useRef<DataTexture | null>(null), volumePending = useRef(false), bakeVolumeReady = useRef(false)
  const floorAttempted = useRef(new WeakSet<typeof initialField>())
  const floorPreparing = useRef(false), floorVersion = useRef(-1)
  const furnitureProbeUpgrade = useRef(false)
  const capturedProbes = useRef(new Set<number>())
  const previewField = useRef<typeof initialField | null>(null)
  const previewFields = useRef(new Set<typeof initialField>())
  const previewRequest = useRef<object | null>(null), previewUpdated = useRef(new Set<number>())
  const lastPreview = useRef({ completed: 0, time: -Infinity }), lastCapture = useRef(-Infinity)
  const navigationUntil = useRef(0)
  const reflectionClient = useMemo(() => new IndirectReflectionClient(), [])
  const reflectionPending = useRef(false)
  const restorers = useRef(new Map<Material, () => void>())
  const refreshedHelpers = useRef(new WeakSet<Material>())
  const generation = useRef(0), signature = useRef('')
  const geometryBuilds = useRef(0)
  const queue = useRef<Sample[]>([]), face = useRef(0), reading = useRef(false), waitUntil = useRef(0)
  const readbacks = useRef(new Set<{ pass: number; promise?: Promise<void> }>())
  const batchRequest=useRef<object|null>(null),geometryQuietSince=useRef(-Infinity)
  const batchPhase=useRef('cached atlas relighting')
  const cameraMatrix = useRef(new Matrix4())
  const obstacles = useRef<{ bounds: Box3; geometry: boolean;contact:boolean;seeds:IndirectContactSeed[] }[]>([])
  const modelBounds = useRef<IndirectModelBounds>(new Map()), captureModelBounds = useRef<IndirectModelBounds>(new Map())
  const reflections = useRef(new Map<string, { texture: Texture; dispose(): void }>())
  const baseline = useRef<{ generation: number; revision: string; settingsKey: string; field: typeof initialField;
    direct?: Uint16Array[]; final: Uint16Array[]; bounds?: IndirectModelBounds } | null>(null)
  const directCoefficients = useRef<Uint16Array[] | undefined>(undefined)
  const skyCoefficients = useRef<typeof initialField.coefficients | undefined>(undefined)
  const skySupported=useRef(false)
  const partialBake = useRef(false), captureRevision = useRef(revision)
  const updatedProbes = useRef(new Set<number>())
  const refinedProbes = useRef(new Set<number>())
  const exportedCache = useRef<SavedIndirectLighting | undefined>(undefined), saving = useRef(false), savedGeneration = useRef(-1)
  const attemptedCache = useRef(''), loadedCacheKey = useRef('')
  const settingsKey = indirectLightingSettingsKey(cacheSettings && { ...cacheSettings, daylightBounceStrength }) + ':' + daylightBounceStrength
  const captureSettingsKey = useRef(settingsKey)
  const bakePolicy = useRef(createIndirectBakePolicy())
  const modePolicy = useRef(createIndirectModePolicy())
  const pendingLiveEdit = useRef(false)
  const bakeInput = JSON.stringify([revision, settingsKey, daylight, automaticBake ? undefined : diffuseEnabled])
  const requestedCaptureSettings = useRef(`${daylight}:${settingsKey}`)
  const skyIndependentRevision = useMemo(() => indirectSkyIndependentRevision(revision), [revision])
  const skyIndependentSettings = JSON.stringify([skyIndependentRevision, daylight,
    indirectLightingSettingsKey(cacheSettings && { ...cacheSettings, daylightBounceStrength, skyStrength: 1 })])
  const requestedSkyIndependentSettings = useRef(skyIndependentSettings)
  const cacheIdentity = `${cacheProjectKey}:${cacheAssetKey}:${settingsKey}`
  const probeSnapshot = useCallback(() => scene.userData.getSixRayProbeSnapshot?.() ?? ({ field: workField.current, captured: capturedProbes.current,
    active: queue.current[0]?.probe, completed: scene.userData.indirectLighting?.completed ?? 0,
    generation: generation.current }), [scene])
  const reflectionMaterials = useRef(new Map<MeshStandardMaterial, { original: Texture; assigned: Texture }>())
  const disposeUnusedPreviews = useCallback(() => {
    for (const field of previewFields.current) {
      if (field === displayField.current || field === previewField.current || field === gpuPreview.current?.field) continue
      field.dispose(); ownedFields.current.delete(field); previewFields.current.delete(field)
    }
  }, [])
  const resources = useMemo(() => {
    const diffuse = new Map(DIFFUSE_PROBE_RESOLUTIONS.map(size => {
      const target = new WebGLCubeRenderTarget(size, { type: HalfFloatType, format: RGBAFormat,
        generateMipmaps: false, colorSpace: LinearSRGBColorSpace })
      const camera = new CubeCamera(.03, 80, target)
      camera.coordinateSystem = gl.coordinateSystem; camera.updateCoordinateSystem()
      const capture = { target, camera, integrator: createIndirectProbeIntegrator(size, 'cube', [0,1,2,3,4,5], false, shOrder), ready: false }
      return [size, capture] as const
    }))
    const reflectionTarget = new WebGLCubeRenderTarget(64, { type: HalfFloatType, format: RGBAFormat,
      generateMipmaps: false, colorSpace: LinearSRGBColorSpace })
    const reflectionCamera = new CubeCamera(.03, 80, reflectionTarget)
    reflectionCamera.coordinateSystem = gl.coordinateSystem; reflectionCamera.updateCoordinateSystem()
    return { diffuse, reflectionTarget, reflectionCamera,
      sky: new Color(), centre: new Vector3() }
  }, [gl, shOrder])
  const uploadDisplayVolume = useCallback(async (field: typeof initialField, cancelled: () => boolean) => {
    const previousVolume=field.volume.maps[0],previousFloor=field.floorLayer.texture
    const volume=await prepareTextureReplacement(gl,previousVolume,cancelled,field.volume.data)
    if(!volume)return false
    const floor=await prepareTextureReplacement(gl,previousFloor,cancelled,field.floorLayer.data)
    if(!floor){volume.dispose();return false}
    if(cancelled()){volume.dispose();floor.dispose();return false}
    field.volume.maps[0]=volume;field.floorLayer.texture=floor;field.floorLayer.ready=true
    previousVolume.dispose();previousFloor.dispose()
    return true
  },[gl])
  const captureLights = useMemo(() => localLights.map(slot => {
      const light = slot.kind === 'spot' ? new SpotLight(slot.color) : new PointLight(slot.color)
      light.position.set(...slot.position); light.power = slot.power; light.distance = slot.distance; light.decay = slot.falloff
      if (light instanceof SpotLight) { light.angle = slot.angle; light.penumbra = slot.penumbra; light.target.position.set(...slot.target) }
      return light
    }), [localLights])
  useEffect(()=>{
    // Refinement traces the authored sources, independent of the camera's
    // bounded realtime light pool. Each helper call handles at most eight lamps.
    scene.userData.getRefinementLights=()=>captureLights.flatMap(light=>indirectSurfaceLights([light],localLights))
    scene.userData.getRefinementDaylightGain=()=>daylight?daylightBounceStrength:0
    return()=>{delete scene.userData.getRefinementLights;delete scene.userData.getRefinementDaylightGain}
  },[scene,captureLights,localLights,daylight,daylightBounceStrength])
  useLayoutEffect(()=>{
    uniforms.hdSkyDisplayRadianceBase??={value:new Vector3()}
    uniforms.hdSkyDisplaySunIrradiance??={value:new Vector3()}
    uniforms.hdExteriorAmbientTint??={value:new Vector3(1,1,1)}
    uniforms.hdSkyMode.value=cacheSettings?.skyMode==='overcast'?2:1
    const sky = daylightSkyBase(cacheSettings?.skyMode,daylightSunElevation(sourceSun.current))
    daylightTransportSkyBase(uniforms.hdSkyRadianceBase.value).multiplyScalar(daylight?daylightBounceStrength*(cacheSettings?.skyStrength??1):0)
    uniforms.hdSkyDisplayRadianceBase.value.copy(sky).multiplyScalar(daylight?(cacheSettings?.skyStrength??1):0)
    uniforms.hdExteriorAmbientTint.value.copy(daylight ? sky.clone().divideScalar(.72) : new Vector3(1,1,1))
    if(!daylight)uniforms.hdSkySunIrradiance.value.set(0,0,0)
  },[uniforms,daylight,daylightBounceStrength,cacheSettings?.skyMode,cacheSettings?.skyStrength])

  useEffect(() => {
    scene.userData.getIndirectUniforms = () => uniforms
    scene.userData.getBakedIndirectLighting = () => exportedCache.current
    scene.userData.getIndirectCaptureScene = () => captureScene.current
    scene.userData.getIndirectMultiview = () => multiview.current
    scene.userData.getIndirectSurfaceCache = () => surfaceCache.current
    scene.userData.getIndirectSurfaceCaptureScene = () => surfaceScene.current
    scene.userData.getLightingPerformance = () => performanceProfile.report()
    scene.userData.measureLightingApplication=(draw:()=>void)=>{
      const at=scene.userData.lightingPublicationAt
      performanceProfile.renders('first display after lighting publication',draw)
      if(typeof at==='number')performanceProfile.record('publication to visible frame',0,performance.now()-at)
    }
    scene.userData.getLightingField = () => displayField.current
    return () => { delete scene.userData.getIndirectUniforms; delete scene.userData.getBakedIndirectLighting; delete scene.userData.getIndirectCaptureScene; delete scene.userData.getIndirectMultiview;
      delete scene.userData.getIndirectSurfaceCache; delete scene.userData.getIndirectSurfaceCaptureScene; delete scene.userData.getLightingPerformance; delete scene.userData.getLightingField;delete scene.userData.measureLightingApplication }
  }, [scene, uniforms, performanceProfile])

  const restoreReflections = useCallback(() => {
    reflectionMaterials.current.forEach((state, material) => {
      if (material.envMap === state.assigned) setViewportEnvironmentMap(scene, material, state.original)
      setIndirectLocalReflection(material, false)
    })
    reflectionMaterials.current.clear()
    reflections.current.forEach(target => target.dispose()); reflections.current.clear()
  }, [scene])

  const assignReflections = useCallback(() => {
    const field = displayField.current
    const assignments = new Map<MeshStandardMaterial, Set<number>>()
    scene.traverse(object => {
      if (!(object instanceof Mesh) || object.userData.houseDesignerRole === 'model-batch') return
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
      if (!object.geometry.boundingBox) return
      new Box3().copy(object.geometry.boundingBox).applyMatrix4(object.matrixWorld).getCenter(resources.centre)
      const p = resources.centre
      const region = field.regions.find(region => p.y >= region.bottom - .1 && p.y <= region.top + .1 &&
        [[0, 0], [.2, 0], [-.2, 0], [0, .2], [0, -.2]].some(([x, z]) =>
          pointIsInsideRoomPolygon({ x: p.x + x, y: p.z + z }, region.polygon)))
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (!(material instanceof MeshStandardMaterial) || !material.envMap) continue
        const rooms = assignments.get(material) ?? new Set<number>(); rooms.add(region?.id ?? 0); assignments.set(material, rooms)
      }
    })
    assignments.forEach((rooms, material) => {
      // Shared render batches spanning rooms retain their spatially attenuated
      // fallback. Splitting those batches for reflections would add draw calls.
      const region = rooms.size === 1 ? field.regions.find(region => region.id === [...rooms][0]) : undefined
      const target = region ? reflections.current.get(indirectRegionKey(region)) : null
      if (!target) {
        const previous = reflectionMaterials.current.get(material)
        if (previous && material.envMap === previous.assigned) {
          setViewportEnvironmentMap(scene, material, previous.original)
          setIndirectLocalReflection(material, false); reflectionMaterials.current.delete(material)
        }
        return
      }
      if (material.envMap === target.texture) { setIndirectLocalReflection(material, true); return }
      const existing = reflectionMaterials.current.get(material)
      reflectionMaterials.current.set(material, { original: existing?.original ?? material.envMap!, assigned: target.texture })
      setViewportEnvironmentMap(scene, material, target.texture)
      setIndirectLocalReflection(material, true)
    })
  }, [resources, scene])

  useLayoutEffect(() => {
    updateIndirectUniforms(uniforms, displayField.current)
    uniforms.hdGIEnabled.value = enabled && !lumen ? 1 : 0
    uniforms.hdGIScreenDiffuse.value = lumen ? 1 : 0
    uniforms.hdGIIndoorFill.value = indoorFill
    uniforms.hdGIProbeStrength.value = diffuseEnabled && !lumen ? 1 : 0
    requestedLighting.current = { daylight, lights: localLights.some(light => light.power > 0) }
    markDisplayedLighting(displayDaylight.current)
    invalidate()
  }, [enabled, diffuseEnabled, lumen, daylight, localLights, indoorFill, invalidate, uniforms, markDisplayedLighting])

  // Shadow slots can move between lamps without changing the authored lighting
  // or GI bake. Remap cached visibility before that frame is drawn, rather than
  // waiting for the asynchronous geometry scan (which can span several frames).
  const displayLightMapping = useRef<{ revision: number; sources: typeof localLights } | null>(null)
  useFrame(() => {
    const revision = scene.userData.localLightSlotsRevision ?? 0
    const previous = displayLightMapping.current
    if (previous && previous.revision === revision && previous.sources === localLights) return
    displayLightMapping.current = { revision, sources: localLights }
    let pointIndex = 0, spotIndex = 0
    uniforms.hdGIPointIndices.value.fill(-1); uniforms.hdGISpotIndices.value.fill(-1)
    scene.traverse(object => {
      if (!(object instanceof PointLight || object instanceof SpotLight)) return
      const lightIndex = localLights.findIndex(light =>
        (light.position[0] - object.position.x) ** 2 + (light.position[1] - object.position.y) ** 2 + (light.position[2] - object.position.z) ** 2 < .00001)
      const indices = object instanceof SpotLight ? uniforms.hdGISpotIndices.value : uniforms.hdGIPointIndices.value
      const index = object instanceof SpotLight ? spotIndex++ : pointIndex++
      if (index < indices.length && lightIndex >= 0 && lightIndex < INDIRECT_MAX_LOCAL_LIGHTS) {
        indices[index] = INDIRECT_ATLAS_SIZE ** 2 - INDIRECT_MAX_LOCAL_LIGHTS + lightIndex
      }
    })
  }, -.5)

  const scan = useCallback(function* () {
    // Replacement finishes need their complete display shader before warmup.
    // Do not let the independent room/sky scans add features after compilation.
    scene.userData.prepareRoomLightMaterials?.()
    let shadersChanged = false
    if (scene.userData.exteriorSkyFeatureRequested && !uniforms.hdExteriorSkyFeature.value) {
      uniforms.hdExteriorSkyFeature.value = 1
      shadersChanged = true
    }
    const geometry: string[] = []
    const liveMaterials = new Set<Material>()
    const furniture: typeof obstacles.current = []
    const boundsByModel = new Map<string, { min: number[]; max: number[] }>()
    const finishes = new Set<string>()
    scene.updateMatrixWorld(true)
    scene.userData.localLightSlotsRevision = (scene.userData.localLightSlotsRevision ?? 0) + 1
    const objects: typeof scene.children = []
    scene.traverse(object => objects.push(object))
    for (const object of objects) {
      yield
      if (isSelectionDecoration(object)) continue
      if (!productionSuspended.current && object.name.startsWith('model-transform-')) {
        // Editor lamp markers are not furniture. Keep the same point bounds
        // whether selected or hidden so selecting a lamp preserves probe layout.
        const bounds = object.userData.indirectLightModel
          ? new Box3().setFromCenterAndSize(object.getWorldPosition(new Vector3()), new Vector3())
          : new Box3().setFromObject(object)
        const size = bounds.getSize(new Vector3())
        if (!bounds.isEmpty()) boundsByModel.set(object.name.slice('model-transform-'.length), { min: bounds.min.toArray(), max: bounds.max.toArray() })
        if (size.x > .3 && size.y > .3 && size.z > .3) {
          const seeds:IndirectContactSeed[]=[]
          object.traverse(child=>{for(const seed of getIndirectReceiverSeeds(child))seeds.push(seed)})
          furniture.push({ bounds, geometry: !!object.userData.indirectStairModel,contact:!!object.userData.indirectContactModel,seeds })
        }
      }
      if (!(object instanceof Mesh) || object.userData.selectionDecoration) continue
      // Indexed finishes detach briefly during project/geometry replacement.
      // Ignore those slots until they attach; a failed scan leaves preparation
      // pending and prevents a queued sun edit from starting its bake.
      const materials = (Array.isArray(object.material) ? object.material : [object.material]).filter(Boolean)
      // Architectural clear panes must not become opaque casters in Three's
      // conventional shadow pass. Mixed frame/pane meshes keep their caster.
      if(materials.length&&materials.every(isLightingGlazing))object.castShadow=false
      for (const material of materials) {
        liveMaterials.add(material)
        const previewSource = furnitureLightingSources.get(material)
        if (previewSource) liveMaterials.add(previewSource)
        // A running editor can retain an OPAQUE helper program from an earlier
        // capture after hot reload. Refresh it once without changing scene state.
        if (!(material instanceof MeshStandardMaterial) && material.transparent && material.opacity === 0 &&
          !refreshedHelpers.current.has(material)) {
          refreshedHelpers.current.add(material); material.needsUpdate = true
        }
        if (material instanceof MeshStandardMaterial) {
          finishes.add(`${material.color.getHexString()}:${material.emissive.getHexString()}:${material.roughness}:${material.metalness}:${material.map?.source.uuid}:${material.map?.source.version}`)
          if (uniforms.hdExteriorSkyFeature.value > .5 && isExteriorSkyReceiver(object, material))
            shadersChanged = enableExteriorSkyMaterial(material) || shadersChanged
        }
        if (!(material instanceof MeshStandardMaterial) || restorers.current.has(material)) continue
        const restoreImageBasedLighting = applySpecularOnlyImageBasedLighting(material)
        const restoreIndirectLighting = applyIndirectLightingShader(material, uniforms)
        restorers.current.set(material, () => {
          restoreIndirectLighting()
          restoreImageBasedLighting?.()
        })
        shadersChanged = true
      }
      // Sources remain authoritative when render batching hides them. Fading,
      // camera movement, and helper objects must never invalidate lighting.
      if (object.userData.houseDesignerRole === 'model-batch' || object.userData.selectionDecoration ||
        !materials.some(m => m instanceof MeshStandardMaterial) ||
        (object.userData.houseDesignerRole === 'ground-image')) continue
      const p = object.geometry.attributes.position
      if (!p?.count) continue
      const ranges = indirectGeometryRanges(object)
      if (!productionSuspended.current && (bakePolicy.current.allowed||separationBake.current) && ranges.length) geometry.push(`${yield* indirectGeometryFingerprintSteps(object.geometry, ranges)}:${object.matrixWorld.elements.map(value => Math.round(value * 100000)).join(',')}`)
    }
    if (!productionSuspended.current) {
      obstacles.current = furniture
      modelBounds.current = boundsByModel
      geometrySignature.current = geometry.sort().join('|')
    }
    restorers.current.forEach((restore, material) => {
      if (!liveMaterials.has(material)) { restore(); restorers.current.delete(material); reflectionMaterials.current.delete(material as MeshStandardMaterial) }
    })
    if (reflections.current.size) assignReflections()
    if (shadersChanged) requestShaderWarmup(scene)
    return geometrySignature.current + '::' + [...finishes].sort().join('|')
  }, [assignReflections, localLights, scene, uniforms])

  const deferLegacyUpdate = useCallback(() => {
    if (!modePolicy.current.defer()) return
    exportedCache.current = undefined; savedGeneration.current = -1
    onCacheReady?.(undefined)
    if (scene.userData.indirectLighting) scene.userData.indirectLighting.deferredUpdate = true
  }, [onCacheReady, scene])

  const requestSceneUpdate = useCallback(() => {
    if (productionSuspended.current) { deferLegacyUpdate(); return }
    // Coalesce all edits, including materials and structure. Finish an atomic
    // read/upload/preparation before replacing its inputs with the latest scene.
    sceneUpdateRequested.current = true
    exportedCache.current = undefined
    onCacheReady?.(undefined)
    invalidate()
  }, [deferLegacyUpdate, invalidate, onCacheReady])

  const requestLiveUpdate = useCallback(() => {
    if (productionSuspended.current) { deferLegacyUpdate(); return }
    lastLightingInput.current = performance.now()
    liveUpdates.current.request()
    if (scene.userData.indirectLighting) {
      scene.userData.indirectLighting.pendingLighting = true
      if (scene.userData.indirectLighting.state === 'ready') scene.userData.indirectLighting.state = 'updating'
    }
    exportedCache.current = undefined
    onCacheReady?.(undefined)
    invalidate()
  }, [deferLegacyUpdate, invalidate, onCacheReady, scene])

  const scheduleUpdate = useCallback((retainPreparedGeometry = false) => {
    if (productionSuspended.current) return
    gpuPreviewSetup.current = null
    if (gpuPreview.current) {
      previousGpuPreview.current?.dispose(); previousGpuPreview.current = gpuPreview.current; gpuPreview.current = null
    }
    gpuLive.current.active = false
    sceneUpdateRequested.current = false
    lastSceneReplacement.current = performance.now()
    liveUpdates.current.reset(); liveUpdates.current.request(); liveSweep.current = false
    generation.current++
    scene.userData.indirectReflectionPending = false
    warming.current = false
    if (reflectionPending.current) reflectionClient.dispose()
    reflectionPending.current = false
    furnitureProbeUpgrade.current = false
    // A superseded decode must not prevent a later stable scene from restoring the same cache.
    attemptedCache.current = ''
    if (preparing.current || volumePending.current || separationPending.current) {
      // A sky-only edit can leave a completed geometry worker alive. Obsolete
      // capture preparation and volume replies still fail their generation checks.
      // Geometry/layout/light changes retain the original worker cancellation.
      if (!retainPreparedGeometry) { client.dispose(); preparedKey.current = '' }
      preparing.current = false; volumePending.current = false; preparingVersion.current = -1
    }
    separationPending.current = false
    pendingUpdate.current = true
    loadedCacheKey.current = ''; exportedCache.current = undefined
    onCacheReady?.(undefined)
    queue.current = []; face.current = 0
    batchRequest.current=null;reading.current=readbacks.current.size>0
    previewRequest.current = null
    waitUntil.current = performance.now()
    const previous = scene.userData.indirectLighting
    scene.userData.indirectLighting = { ...previous, generation: generation.current, completed: 0, state: 'updating',
      failureReason: undefined, previewUpdates: 0, firstPreviewMs: undefined, lastPreviewCompleted: undefined }
    invalidate()
  }, [client, reflectionClient, invalidate, onCacheReady, scene])

  useLayoutEffect(() => {
    const pending = pendingUpdate.current || preparing.current || warming.current || volumePending.current ||
      floorPreparing.current || reflectionPending.current || queue.current.length > 0 || readbacks.current.size > 0 ||
      !!batchRequest.current || !!previewRequest.current || liveUpdates.current.pending || sceneUpdateRequested.current
    const action = modePolicy.current.update(suspendProduction, bakeInput, pending)
    if (action.invalidate) { exportedCache.current = undefined; savedGeneration.current = -1; onCacheReady?.(undefined) }
    if (action.suspend) {
      // Advancing the epoch stops work already awaiting workers, GPU readback,
      // uploads or shader compilation. A frame-loop early return alone cannot
      // cancel those continuations. Keep completed display fields and programs.
      const completedExport = !!exportedCache.current && savedGeneration.current === generation.current
      generation.current++; floorVersion.current++
      if (completedExport) savedGeneration.current = generation.current
      if (preparing.current || volumePending.current || floorPreparing.current || batchRequest.current ||
        previewRequest.current || gpuPreviewSetup.current || separationPending.current) {
        client.dispose(); preparedKey.current = ''
      }
      if (reflectionPending.current) reflectionClient.dispose()
      gpuPreviewSetup.current = null; gpuLive.current.active = false
      queue.current = []; face.current = 0; batchRequest.current = null; previewRequest.current = null
      liveUpdates.current.reset(); liveSweep.current = false; sceneUpdateRequested.current = false
      pendingUpdate.current = false; pendingLiveEdit.current = false
      preparing.current = false; preparingVersion.current = -1; warming.current = false
      volumePending.current = false; floorPreparing.current = false; reflectionPending.current = false
      separationPending.current = false; separationBake.current = false
      reading.current = readbacks.current.size > 0
      scene.userData.indirectReflectionPending = false
      performanceProfile.finish()
      scene.userData.indirectLighting = { ...scene.userData.indirectLighting,
        generation: generation.current, state: 'suspended', suspended: true,
        preparing: false, warming: false, volumePending: false, reading: false,
        pendingUpdate: false, pendingLighting: false, floorPreparing: false,
        previewPending: false, deferredUpdate: modePolicy.current.dirty }
      invalidate()
    } else if (!suspendProduction && scene.userData.indirectLighting?.suspended) {
      Object.assign(scene.userData.indirectLighting, { suspended: false, deferredUpdate: false,
        state: displayField.current.floors.length ? 'ready' : 'preview' })
    }
    if (action.resume) scheduleUpdate()
  }, [suspendProduction, bakeInput, client, reflectionClient, performanceProfile, onCacheReady, scene, invalidate, scheduleUpdate])

  useLayoutEffect(() => {
    const previous = bakePolicy.current.allowed, request = bakePolicy.current.request
    const allowed = bakePolicy.current.update(bakeInput, bakeRevision, automaticBake)
    if (!productionSuspended.current && (previous !== allowed || request !== bakeRevision)) scheduleUpdate()
  }, [automaticBake, bakeInput, bakeRevision, scheduleUpdate])

  useLayoutEffect(() => {
    const next = `${daylight}:${settingsKey}`
    const skyOnly = !!cacheSettings && requestedSkyIndependentSettings.current === skyIndependentSettings &&
      preparedKey.current === layoutKey + ':' + localLights.length + ':' + geometrySignature.current &&
      preparedLightPositions.current === JSON.stringify(localLights.map(light => light.position))
    requestedSkyIndependentSettings.current = skyIndependentSettings
    if (requestedCaptureSettings.current === next) return
    requestedCaptureSettings.current = next
    if (productionSuspended.current) return
    // A cold capture interrupted across preparation states is not a complete
    // radiance baseline. Keep its geometry/atlas allocation, but recapture it.
    // Completed baselines retain all cached receivers for sky relighting.
    if (skyOnly && surfaceCache.current && surfaceCache.current.ready.size < workField.current.probes.length)
      surfaceCache.current.setLightingKey('interrupted-cold-sky')
    // Day/night changes replace the capture baseline and shader family. Cancel
    // an obsolete worker/preparation now, rather than completing a few expensive
    // captures for the previous mode before noticing the new request.
    scheduleUpdate(skyOnly)
  }, [daylight, settingsKey, skyIndependentSettings, cacheSettings, layoutKey, localLights, scheduleUpdate])

  const restart = useCallback(async (field: typeof initialField, plan?: IndirectZonePlan) => {
    if(!performanceProfile.active)performanceProfile.begin('World-space probe GI')
    const version = generation.current
    ownedFields.current.add(field)
    preparing.current = true; preparingVersion.current = version
    if(field.contactLighting){
      const receivers=snapshotIndirectContactReceivers(scene,field),links=await client.contactReceivers(receivers.query)
      if(version!==generation.current)return
      scene.userData.indirectContactReceivers=receivers.install(links)
    }
    const captureSceneStart = performance.now()
    const nextCaptureScene = await prepareIndirectCaptureScene(scene, localLights.length > 0, () => version !== generation.current)
    if (!nextCaptureScene) return
    if (version !== generation.current) { nextCaptureScene.dispose(); return }
    const cancelled = () => version !== generation.current
    for (const texture of [field.mask, field.positions, field.distances, ...field.maps, ...field.volume.maps, field.floorLayer.texture]) {
      if (!await prepareTextureUpload(gl, texture, cancelled)) { nextCaptureScene.dispose(); return }
    }
    if (bakeTriangles.current && !await prepareTextureUpload(gl, bakeTriangles.current, cancelled)) { nextCaptureScene.dispose(); return }
    const context = gl.getContext() as WebGL2RenderingContext
    const relightingSupported = !nextCaptureScene.scene.fog &&
      !gl.capabilities.logarithmicDepthBuffer && !gl.capabilities.reversedDepthBuffer &&
      gl.capabilities.maxTextures >= 16 && context.getParameter(context.MAX_DRAW_BUFFERS) >= 5
    const transportEnabled = scene.userData.indirectSurfaceCacheEnabled === true ||
      (scene.userData.indirectSurfaceCacheEnabled !== false && relightingSupported)
    const transportSupported = transportEnabled && supportsIndirectSurfaceCapture(nextCaptureScene.scene)
    const dynamicSun = relightingSupported && !!indirectSurfaceSun(scene)
    const staticLights = nextCaptureScene.scene.children.filter(object => object instanceof Light &&
      !(dynamicSun && object.userData.houseDesignerRole === 'sun-light')).map(object => {
      const light = object as Light
      return [light.type, light.position.toArray(), light.color.toArray(), light.intensity,
        'target' in light ? (light.target as { position: Vector3 }).position.toArray() : null]
    })
    const surfaceKey = transportSupported ? await prepareIndirectSurfaceCaptureKey(nextCaptureScene.scene, gl, cancelled) : ''
    if (cancelled() || surfaceKey === undefined) { nextCaptureScene.dispose(); return }
    const transportKey = transportSupported ? signature.current + ':' + surfaceKey + ':' +
      diffuseProbeResolution + ':' + dynamicSun + ':' + daylightBounceStrength + ':' + JSON.stringify([field.bounds, field.ranges, field.volume.n,
        field.probes.map(probe => [probe.index, probe.region.floorId, probe.position.toArray()])]) : ''
    if (transportKey !== surfaceCacheKey.current || !transportEnabled) {
      if (surfaceCache.current?.compiled) {
        previousSurfaceCache.current?.dispose(); previousSurfaceCache.current = surfaceCache.current
      } else surfaceCache.current?.dispose()
      surfaceCache.current = null; surfaceCacheKey.current = transportKey
    }
    if (transportSupported) {
      surfaceCache.current ??= createIndirectSurfaceCache(gl, field.probes.map(probe => probe.index), diffuseProbeResolution, uniforms, relightingSupported,
        index=>field.probes.find(p=>p.index===index)?.kind==='contact'?INDIRECT_CONTACT_CAPTURE_NEAR:.03)
      // Cached sky responses are evaluated from their original baseline on every relight.
      // Keep the full settingsKey for generation cancellation and persisted GI.
      const surfaceLightingKey = indirectLightingSettingsKey(cacheSettings && { ...cacheSettings, daylightBounceStrength, skyStrength: 1 })
      surfaceCache.current?.setLightingKey((relightingSupported ? surfaceLightingKey : settingsKey) + ':' + daylightBounceStrength + ':' + bakeTriangles.current?.uuid + ':' + JSON.stringify(staticLights))
      const previous=previousSurfaceCache.current,baselineField=baseline.current?.field
      if(plan&&previous&&surfaceCache.current&&baselineField&&baseline.current?.settingsKey===settingsKey){
        const changed=new Set(plan.first),old=new Map(baselineField.probes.map(probe=>[probe.index,probe]))
        const reusable=field.probes.filter(probe=>{const before=old.get(probe.index);return !changed.has(probe.index)&&before&&before.position.distanceToSquared(probe.position)<1e-8}).map(probe=>probe.index)
        const kept=await performanceProfile.wait('retain unaffected capture tiles',surfaceCache.current.retainFrom(previous,reusable,cancelled))
        if(cancelled()){nextCaptureScene.dispose();return}
        scene.userData.indirectRetainedSurfaceProbes=kept
      }
    } else {
      surfaceCache.current?.dispose(); surfaceCache.current = null
      previousSurfaceCache.current?.dispose(); previousSurfaceCache.current = null
    }
    surfaceSunEnabled.current = dynamicSun && !!surfaceCache.current?.relighting
    surfaceScene.current?.dispose(); surfaceScene.current = null
    if (surfaceCache.current) {
      const nextSurfaceScene = await prepareIndirectCaptureScene(scene, localLights.length > 0, cancelled)
      if (!nextSurfaceScene || cancelled()) { nextSurfaceScene?.dispose(); nextCaptureScene.dispose(); return }
      surfaceScene.current = nextSurfaceScene
      if (!daylight && surfaceCache.current.relighting) surfaceScene.current.enableNightSurfaceCapture()
      else surfaceScene.current.enableSurfaceRadianceCapture(surfaceCache.current.relighting)
      // Sun and lamps are evaluated by the shared relighter. The immutable
      // capture contains sky/emissive terms and never needs recapturing for a drag.
      if (dynamicSun && surfaceCache.current.relighting) {
        const sun = indirectSurfaceSun(surfaceScene.current.scene)
        if (sun) sun.intensity = 0
      }
    }
    captureScene.current?.dispose(); captureScene.current = nextCaptureScene
    multiview.current?.dispose(); multiview.current = null; multiviewProbe.current = false
    if (scene.userData.indirectMultiviewEnabled !== false && !surfaceCache.current) {
      try { multiview.current = createIndirectMultiview(gl, diffuseProbeResolution, nextCaptureScene.scene,
        scene.userData.indirectMultiviewViews === 2 ? 2 : 3, shOrder) }
      catch (error) { console.warn('GI multiview unavailable; using cube captures:', error) }
    }
    const captureSceneMs = performance.now() - captureSceneStart
    workField.current = field; ownedFields.current.add(field)
    const textures=new Set([...ownedFields.current].flatMap(f=>[f.mask,f.positions,f.distances,...f.maps,...f.volume.maps,f.floorLayer.texture]))
    let bytes=surfaceCache.current?.layout.bytes??0
    for(const texture of textures){const data=(texture.image as {data?:ArrayBufferView})?.data;if(data)bytes+=data.byteLength}
    performanceProfile.memory(bytes)
    // Geometry preparation is reused for every lighting edit. Build exact preview
    // interpolation once in the worker while the cold captures are running.
    if (field.shOrder === 1 && scene.userData.indirectGpuPreviewEnabled === true && surfaceCache.current?.relighting && field.volume.height * 4 <= context.getParameter(context.MAX_3D_TEXTURE_SIZE)) {
      const setup = {}; gpuPreviewSetup.current = setup
      void client.gpuPreview().then(async graph => {
        if (gpuPreviewSetup.current !== setup || workField.current !== field) return
        const pipeline = createIndirectGpuPreview(gl, field, graph)
        try { await pipeline.compile() } catch (error) { pipeline.dispose(); pipeline.field.dispose(); throw error }
        if (gpuPreviewSetup.current !== setup || workField.current !== field) { pipeline.dispose(); pipeline.field.dispose(); return }
        gpuPreview.current?.dispose(); gpuPreview.current = pipeline
        previousGpuPreview.current?.dispose(); previousGpuPreview.current = null
        ownedFields.current.add(pipeline.field); previewFields.current.add(pipeline.field)
        scene.userData.indirectLighting.gpuPreviewReady = true
      }).catch(error => { if (gpuPreviewSetup.current === setup) console.warn('GPU GI preview unavailable:', error) })
        .finally(() => { if (gpuPreviewSetup.current === setup) gpuPreviewSetup.current = null; invalidate() })
    }
    bakeVolumeReady.current = false
    partialBake.current = !!plan && !!baseline.current?.direct && plan.first.length > 0
    const previous = baseline.current, partial = partialBake.current
    captureRevision.current = revision; captureSettingsKey.current = settingsKey
    captureModelBounds.current = modelBounds.current
    directCoefficients.current = field.coefficients.map((data, colour) => previous?.direct?.[colour]?.slice() ?? new Uint16Array(data.length))
    const oldSky=skyCoefficients.current
    skyCoefficients.current = field.coefficients.map((data,c)=>oldSky?.[c]?.slice()??new Uint16Array(data.length))
    bounceField.current?.dispose()
    if (bounceField.current) ownedFields.current.delete(bounceField.current)
    bounceField.current = createIndirectBounceField(field); ownedFields.current.add(bounceField.current)
    previewField.current = createIndirectPreviewField(field); ownedFields.current.add(previewField.current)
    previewFields.current.add(previewField.current); disposeUnusedPreviews()
    previewUpdated.current.clear(); refinedProbes.current.clear(); lastPreview.current = { completed: 0, time: -Infinity }
    capturedProbes.current.clear()
    face.current = 0
    field.coefficients.forEach(data => data.fill(0))
    const retained = new Map(previous?.field.probes.map(probe => [probe.index, probe]) ?? [])
    if (partial) for (const probe of field.probes) {
      const before = retained.get(probe.index)
      if (before?.region.floorId !== probe.region.floorId || before.position.distanceToSquared(probe.position) >= 1e-8) continue
      field.coefficients.forEach((data, colour) => data.set(previous!.final[colour].subarray(probe.index * field.coefficientCount, (probe.index + 1) * field.coefficientCount), probe.index * field.coefficientCount))
      capturedProbes.current.add(probe.index)
    }
    const first = new Set(partial ? plan!.first : field.probes.map(probe => probe.index))
    const second = new Set(partial ? plan!.second : field.probes.map(probe => probe.index))
    updatedProbes.current = second
    const samples = field.probes.map(probe => ({ region: probe.region, position: probe.position, probe: probe.index, pass: 1 }))
      .sort((a, b) => a.position.distanceToSquared(camera.position) - b.position.distanceToSquared(camera.position))
    queue.current = prioritizeIndirectLighting<Sample>(samples.filter(sample => first.has(sample.probe)),
      samples.filter(sample => second.has(sample.probe)).map(sample => ({ ...sample, pass: 2 })),
      field.regions.filter(region => captureReflections && (!partial || plan!.reflections.includes(region.id)))
        .map(region => ({ region, position: region.centre, pass: 2, reflection: true })), !!previous?.direct && field.probes.every(probe => {
          const before = retained.get(probe.index)
          return before?.region.floorId === probe.region.floorId && before.position.distanceToSquared(probe.position) < 1e-8
        }),bounceCount)
    // Every Jacobi pass reads a frozen predecessor. Extra diffuse passes reuse
    // cached receiver data and never recapture architectural geometry.
    field.maps.forEach(map => { map.needsUpdate = true })
    // Keep the completed display volume and reflections while replacement light
    // is captured. The worker's geometry and lamp visibility survive sun edits.
    if (!displayField.current.floors.length) {
      displayField.current = field; updateIndirectUniforms(uniforms, field)
    }
    scene.userData.indirectLighting = { generation: generation.current, completed: 0, total: queue.current.length,
      rooms: field.regions.length, probes: field.probes.length, floorProbes: field.probes.filter(probe => probe.kind === 'floor').length,
      state: queue.current.length ? 'refining' : 'ready',
      multiviewViews: multiview.current?.views ?? 0, multiviewBatches: 0, multiviewProbes: 0,
      firstProbes: first.size, secondProbes: second.size, reusedProbes: partial ? plan!.reused : 0,
      zones: partial ? plan!.reflections.length : field.regions.length, partial,
      capturedFaces: 0, captureMs: 0, maxFaceMs: 0, maxInFlight: 0, previewUpdates: 0, firstPreviewMs: undefined,
      bakeStartedAt: performance.now(), roomMean: {}, worker: true, geometryBuilds: geometryBuilds.current,
      captureSceneMs, captureSceneMeshes: nextCaptureScene.sourceMeshes, captureMergedMeshes: nextCaptureScene.mergedMeshes,
      captureMaterials: nextCaptureScene.materials, captureDrawCalls: 0, captureTriangles: 0,
      surfaceCacheBytes: surfaceCache.current?.layout.bytes ?? 0, surfaceCachedProbes: surfaceCache.current?.ready.size ?? 0,
      surfaceReplayedProbes: 0, surfaceReusedFaces: 0, surfaceDataFaces: 0, surfaceRelitProbes: 0,
      surfaceRelighting: surfaceCache.current?.relighting ?? false }
    liveUpdates.current.begin(); liveSweep.current = true
    if (preparingVersion.current === version) preparing.current = false
    invalidate()
  }, [camera, client, disposeUnusedPreviews, invalidate, scene, uniforms, revision, settingsKey, localLights.length, gl, diffuseProbeResolution, daylightBounceStrength, daylight, captureReflections, bounceCount, performanceProfile, shOrder])

  useEffect(() => {
    let cancelled = false
    // Warmup waits for the first complete scan after a geometry/asset change.
    // Subsequent background checks leave the prepared display active.
    scene.userData.indirectScanPending = true
    const check = async () => {
      const scanGeneration = shaderWarmupGeneration(scene)
      const next = await runViewportTask(scan(), () => cancelled)
      if (cancelled || next === undefined) return
      if (scanGeneration !== shaderWarmupGeneration(scene)) { scheduler.request(); return }
      if (!productionSuspended.current && next !== signature.current) {
        signature.current = next
        scene.userData.fastGIRevision = (scene.userData.fastGIRevision ?? 0) + 1
        if (loadedCacheKey.current !== cacheIdentity) requestSceneUpdate()
      }
      scene.userData.indirectScanPending = false
      scene.userData.indirectMaterialsReady = true
      invalidate()
    }
    const scheduler = createViewportScanScheduler(check)
    const unsubscribe = subscribeShaderWarmup(scene, () => {
      scene.userData.indirectScanPending = true
      scheduler.request()
    })
    scheduler.request()
    return () => { cancelled = true; unsubscribe(); scheduler.dispose(); scene.userData.indirectScanPending = false }
  }, [blocked, cacheIdentity, invalidate, layoutKey, revision, scan, scene, requestSceneUpdate, bakeRevision, automaticBake, suspendProduction])

  useEffect(() => {
    const structure = JSON.stringify([layoutKey, indirectLightingStructureKey(revision), daylightBounceStrength, captureReflections, bounceCount, localLights.map(light => light.position)])
    const uniformOnly = structure === requestedStructure.current
    requestedStructure.current = structure
    if (productionSuspended.current) return
    if (uniformOnly && !sceneUpdateRequested.current && (preparedKey.current || preparing.current || queue.current.length)) requestLiveUpdate()
    else requestSceneUpdate()
  }, [layoutKey, lightKey, revision, localLights, daylightBounceStrength, captureReflections, bounceCount, requestLiveUpdate, requestSceneUpdate])

  useEffect(() => {
    const pause = (event: Event) => {
      // Hovering menus must not stop the bake. Camera motion and active canvas input do.
      if (event.target === gl.domElement) interactionUntil.current = performance.now() + 200
    }
    gl.domElement.addEventListener('pointerdown', pause); gl.domElement.addEventListener('keydown', pause)
    return () => {
      gl.domElement.removeEventListener('pointerdown', pause); gl.domElement.removeEventListener('keydown', pause)
    }
  }, [gl])

  const beginLiveSweep = useCallback((plan?: IndirectZonePlan) => {
    performanceProfile.begin('World-space probe GI update')
    const field = workField.current
    const previous = baseline.current
    generation.current++
    captureRevision.current = revision; captureSettingsKey.current = settingsKey
    captureModelBounds.current = modelBounds.current
    const partial = !!plan && !!previous?.direct && plan.first.length > 0
    partialBake.current = partial
    field.coefficients.forEach((data, color) => {
      if (previous) data.set(previous.final[color])
    })
    const first = new Set(partial ? plan.first : field.probes.map(probe => probe.index))
    const second = new Set(partial ? plan.second : field.probes.map(probe => probe.index))
    updatedProbes.current = second
    const samples = field.probes.map(probe => ({ region: probe.region, position: probe.position, probe: probe.index, pass: 1 }))
      .sort((a, b) => a.position.distanceToSquared(camera.position) - b.position.distanceToSquared(camera.position))
    queue.current = prioritizeIndirectLighting<Sample>(samples.filter(sample => first.has(sample.probe)),
      samples.filter(sample => second.has(sample.probe)).map(sample => ({ ...sample, pass: 2 })),
      field.regions.filter(region => captureReflections && (!partial || plan.reflections.includes(region.id)))
        .map(region => ({ region, position: region.centre, pass: 2, reflection: true })), !!previous?.direct,bounceCount)
    face.current = 0; bakeVolumeReady.current = false
    directCoefficients.current = field.coefficients.map((data, colour) => previous?.direct?.[colour]?.slice() ?? new Uint16Array(data.length))
    previewUpdated.current.clear(); refinedProbes.current.clear(); lastPreview.current = { completed: 0, time: -Infinity }
    previewField.current ??= createIndirectPreviewField(field)
    ownedFields.current.add(previewField.current); previewFields.current.add(previewField.current)
    Object.assign(scene.userData.indirectLighting, { generation: generation.current, state: 'refining', source: 'live', gpuPreview: false,
      completed: 0, total: queue.current.length, firstProbes: first.size, secondProbes: second.size,
      reusedProbes: partial ? plan.reused : 0, partial, capturedFaces: 0, captureMs: 0, maxFaceMs: 0,
      surfaceDataFaces: 0, surfaceRelitProbes: 0, surfaceReplayedProbes: 0, captureDrawCalls: 0, captureTriangles: 0,
      previewUpdates: 0, fullPassPublications:0, firstPreviewMs: undefined, bakeStartedAt: performance.now() })
    scene.userData.indirectLighting.nearDiffuseReadyMs = undefined
    scene.userData.indirectLighting.nearReadyMs = undefined
    loadedCacheKey.current = ''; preparing.current = false
    invalidate()
  }, [camera, invalidate, revision, scene, settingsKey, captureReflections, bounceCount, performanceProfile])

  useEffect(() => liveInput?.subscribe(invalidate), [liveInput, invalidate])
  const finishTransportPass=useCallback(async(field:typeof initialField,pass:number,version:number)=>{
    if(pass>=2)previewRequest.current=null
    if(pass===bounceCount&&partialBake.current){
      const previous=baseline.current!
      for(const probe of field.probes)if(!updatedProbes.current.has(probe.index))field.coefficients.forEach((data,c)=>data.set(previous.final[c].subarray(probe.index*field.coefficientCount,(probe.index+1)*field.coefficientCount),probe.index*field.coefficientCount))
      field.maps.forEach(map=>{map.needsUpdate=true})
    }
    volumePending.current=true;previewUpdated.current.clear()
    const output=pass<bounceCount?bounceField.current!:field
    if(output.contactLighting)writeIndirectContactTexture(output,pass===1?directCoefficients.current!:field.coefficients)
    try{
      const data=await performanceProfile.wait('irradiance volume worker',client.volume(pass===1?directCoefficients.current!:field.coefficients,field.positionData))
      if(generation.current!==version)return
      scene.userData.indirectLighting.interpolationProfile=data.interpolationProfile
      output.volume.data=data.volume as typeof output.volume.data;output.floorLayer.data=data.floor as typeof output.floorLayer.data
      if(!await performanceProfile.wait('GPU volume upload',uploadDisplayVolume(output,()=>generation.current!==version)))return
      bakeVolumeReady.current=true;markDisplayedLighting(daylight);displayField.current=output
      updateIndirectUniforms(uniforms,output);uniforms.hdGIUseVolume.value=1
      scene.userData.indirectLighting.fullPassPublications=(scene.userData.indirectLighting.fullPassPublications??0)+1
      if(pass<bounceCount)return
      const liveRegions=new Set(field.regions.map(indirectRegionKey))
      reflections.current.forEach((reflection,key)=>{if(!liveRegions.has(key)){reflections.current.delete(key);reflection.dispose()}})
      assignReflections()
      ownedFields.current.forEach(previous=>{if(previous!==field&&previous!==previewField.current&&previous!==bounceField.current&&previous!==gpuPreview.current?.field){previous.dispose();ownedFields.current.delete(previous);previewFields.current.delete(previous)}})
    }catch(error){if(generation.current===version)console.warn('GI volume update unavailable:',error)}
    finally{if(generation.current===version)volumePending.current=false;invalidate()}
  },[assignReflections,bounceCount,client,daylight,invalidate,markDisplayedLighting,performanceProfile,scene,uniforms,uploadDisplayVolume])
  useFrame((state, delta) => {
    performanceProfile.poll()
    if (productionSuspended.current) {
      // The alternate solvers only need authored source values and display sky uniforms.
      // Keep the legacy preparation/relighting scheduler completely asleep,
      // including during live edits and cache-key changes.
      const immediate = liveInput?.get()
      if (immediate?.key && sameIndirectLightLayout(immediate.lights, localLights)) {
        immediate.lights.forEach((slot, i) => {
          const light = captureLights[i]
          light.color.set(slot.color); light.power = slot.power; light.distance = slot.distance; light.decay = slot.falloff
          if (light instanceof SpotLight) { light.angle = slot.angle; light.penumbra = slot.penumbra }
        })
        if (liveInputKey.current && liveInputKey.current !== immediate.key) deferLegacyUpdate()
        liveInputKey.current = immediate.key
      }
      if (!sourceSun.current?.parent) sourceSun.current = indirectSurfaceSun(scene)
      const sun = sourceSun.current
      daylightSkyBase(cacheSettings?.skyMode, daylightSunElevation(sun), uniforms.hdSkyDisplayRadianceBase.value)
      if (daylight) uniforms.hdExteriorAmbientTint.value.copy(uniforms.hdSkyDisplayRadianceBase.value).divideScalar(.72)
      else uniforms.hdExteriorAmbientTint.value.setScalar(1)
      uniforms.hdSkyDisplayRadianceBase.value.multiplyScalar(daylight ? (cacheSettings?.skyStrength ?? 1) : 0)
      const sunHeight = sun ? Math.max(0, (sun.position.y - sun.target.position.y) / Math.max(.001, sun.position.distanceTo(sun.target.position))) : 0
      uniforms.hdSkyDisplaySunIrradiance.value.set(sun?.color.r ?? 0, sun?.color.g ?? 0, sun?.color.b ?? 0).multiplyScalar(daylight && sun ? sun.intensity * sunHeight : 0)
      const sunKey = sun ? JSON.stringify([sun.position.toArray(), sun.color.toArray(), sun.intensity, sun.castShadow, sun.userData.indirectPreview]) : ''
      if (liveSunKey.current && liveSunKey.current !== sunKey) deferLegacyUpdate()
      liveSunKey.current = sunKey
      scene.userData.indirectLighting ??= {}
      Object.assign(scene.userData.indirectLighting, { state: 'suspended', suspended: true,
        generation: generation.current, enabled, diffuseEnabled,
        preparing: false, warming: false, reading: false, inFlight: readbacks.current.size,
        volumePending: false, previewPending: false, pendingUpdate: false, pendingLighting: false,
        floorPreparing: false, deferredUpdate: modePolicy.current.dirty,
        displayed: uniforms.hdGIUseVolume.value === 1, saved: !!exportedCache.current })
      return
    }
    const diagnosticStatus=scene.userData.indirectLighting
    if(diagnosticStatus){
      performanceProfile.phase(blocked?'scene/geometry preparation':preparing.current?'geometry and visibility':warming.current?'shader preparation':volumePending.current?'irradiance volume':reflectionPending.current?'reflection filtering':batchRequest.current?batchPhase.current:reading.current?'GPU readback wait':queue.current.length?(queue.current[0].reflection?'reflection capture':`diffuse pass ${queue.current[0].pass}`):'idle')
      if(diagnosticStatus.state==='ready'&&!volumePending.current&&!pendingUpdate.current&&!reading.current)performanceProfile.finish()
    }
    if (liveEditPending?.()) {
      if (!pendingLiveEdit.current) { pendingLiveEdit.current = true; if(!automaticBake)bakePolicy.current.cancel(); scheduleUpdate() }
      Object.assign(scene.userData.indirectLighting, { state: automaticBake?'updating':'preview', pendingLighting: true, saved: false })
      return
    }
    pendingLiveEdit.current = false
    // A display overlay can remain active for differences in prepared wall
    // metadata even after all authoritative workers have settled. Its presence
    // is not a preparation lifecycle signal and must never deadlock GI.
    if(isWallClippingPending()||isRoofAssemblyPending()){geometryQuietSince.current=performance.now();if(scene.userData.indirectLighting)scene.userData.indirectLighting.blocked=true;invalidate();return}
    if(performance.now()-geometryQuietSince.current<150){invalidate();return}
    const immediate = liveInput?.get()
    const immediateCompatible = immediate?.key && sameIndirectLightLayout(immediate.lights, localLights)
    if (immediateCompatible) {
      // Apply to the owned capture lights, without reconciling the house or
      // allocating replacement lights/programs on every slider event.
      immediate.lights.forEach((slot, i) => {
        const light = captureLights[i]
        light.color.set(slot.color); light.power = slot.power; light.distance = slot.distance; light.decay = slot.falloff
        if (light instanceof SpotLight) { light.angle = slot.angle; light.penumbra = slot.penumbra }
      })
      if (liveInputKey.current !== immediate.key) {
        if (liveInputKey.current) requestLiveUpdate()
        liveInputKey.current = immediate.key
      }
    }
    if (!state.camera.matrixWorld.equals(cameraMatrix.current)) {
      cameraMatrix.current.copy(state.camera.matrixWorld); navigationUntil.current = performance.now() + 200
      markViewportNavigation()
    }
    const moving = isViewportInteracting() || performance.now() < Math.max(navigationUntil.current, interactionUntil.current)
    if (!sourceSun.current?.parent) sourceSun.current = indirectSurfaceSun(scene)
    const sun = sourceSun.current
    daylightSkyBase(cacheSettings?.skyMode,daylightSunElevation(sun),uniforms.hdSkyDisplayRadianceBase.value)
    if(daylight)uniforms.hdExteriorAmbientTint.value.copy(uniforms.hdSkyDisplayRadianceBase.value).divideScalar(.72)
    else uniforms.hdExteriorAmbientTint.value.setScalar(1)
    uniforms.hdSkyDisplayRadianceBase.value.multiplyScalar(daylight?(cacheSettings?.skyStrength??1):0)
    const sunHeight=sun?Math.max(0,(sun.position.y-sun.target.position.y)/Math.max(.001,sun.position.distanceTo(sun.target.position))):0
    uniforms.hdSkyDisplaySunIrradiance.value.set(sun?.color.r??0,sun?.color.g??0,sun?.color.b??0).multiplyScalar(daylight&&sun?sun.intensity*sunHeight:0)
    const sunKey = sun ? JSON.stringify([sun.position.toArray(), sun.color.toArray(), sun.intensity, sun.castShadow, sun.userData.indirectPreview]) : ''
    if (liveSunKey.current && liveSunKey.current !== sunKey) {
      globalLiveChange.current = true
      requestLiveUpdate()
      if (!preparedKey.current && !preparing.current && !pendingUpdate.current && !queue.current.length) requestSceneUpdate()
    }
    liveSunKey.current = sunKey
    const atomicWorkPending = separationPending.current || preparing.current || warming.current || reading.current || volumePending.current ||
      reflectionPending.current || !!previewRequest.current
    const progress = scene.userData.indirectLighting
    const enoughProgress = !diffuseEnabled || !queue.current.length || (progress?.completed ?? 0) >= Math.min(4, progress?.total ?? 4)
    if (sceneUpdateRequested.current && !atomicWorkPending && !scene.userData.indirectScanPending &&
      enoughProgress && performance.now() - lastSceneReplacement.current >= 150) scheduleUpdate()
    // A replacement component can receive its first frame before passive
    // preparation effects initialize diagnostics (including after a roof edit).
    scene.userData.indirectLighting ??= { generation: generation.current, completed: 0, state: 'updating' }
    Object.assign(scene.userData.indirectLighting, { blocked, enabled, diffuseEnabled,
      bakeOnDemand: !automaticBake,
      preparing: preparing.current, warming: warming.current, reading: reading.current,
      inFlight: readbacks.current.size,
      volumePending: volumePending.current, previewPending: !!previewRequest.current, pendingUpdate: pendingUpdate.current,
      floorPreparing: floorPreparing.current, floorLayerReady: displayField.current.floorLayer.ready,
      volumeSamplingVersion: displayField.current.volumeSamplingVersion,
      displayed: uniforms.hdGIUseVolume.value === 1, xr: gl.xr.isPresenting,
      capturedProbes: capturedProbes.current.size, pass: queue.current[0]?.pass,
      reflection: queue.current[0]?.reflection ?? false, face: face.current,
      activeProbe: queue.current[0]?.probe,
      saving: saving.current, saved: !!exportedCache.current, source: loadedCacheKey.current&&!scene.userData.indirectLighting.worker ? 'saved' : 'baked',
      exportable: cacheExportable,
      continuous: !!surfaceCache.current?.relighting, lightingRevision: liveUpdates.current.revision,
      pendingLighting: liveUpdates.current.pending || sceneUpdateRequested.current,
      moving, paused: performance.now() < waitUntil.current })
    const deferHybridRelight = useHybrid && ['fixed', 'learned'].includes(scene.userData.experimentalHybridGI?.active) &&
      !sceneUpdateRequested.current && !pendingUpdate.current && !separationBake.current && !queue.current.length &&
      !atomicWorkPending && !liveSweep.current
    if (import.meta.env.DEV) scene.userData.indirectLighting.deferredHybridRelight = deferHybridRelight && liveUpdates.current.pending
    if (deferHybridRelight) return
    if(separateSun&&(pendingUpdate.current||liveUpdates.current.pending||sceneUpdateRequested.current))separationBake.current=true
    const allowSavedCache = automaticBake || (!bakePolicy.current.allowed&&!separationBake.current)
    const legacyCache=legacyIndirectLightingMatches(savedCache,cacheProjectKey,cacheAssetKey,cacheSettings)
    if(separationPending.current){invalidate();return}
    const canRestoreSaved = allowSavedCache && !cacheBlocked && !scene.userData.indirectScanPending && pendingUpdate.current &&
      cacheExportable && cacheSettings && attemptedCache.current !== cacheIdentity &&
      (savedIndirectLightingMatches(savedCache, cacheProjectKey, cacheAssetKey, cacheSettings)||legacyCache)
    if (!bakePolicy.current.allowed && !separationBake.current && !canRestoreSaved) {
      if (pendingUpdate.current || liveUpdates.current.pending || sceneUpdateRequested.current) scene.userData.indirectLighting.state = 'preview'
      return
    }
    // Give immediate GI its short capture window before starting another probe
    // preparation/draw batch. Existing asynchronous work keeps its generation
    // checks and both probe-pass dependency barriers remain unchanged.
    if (['preparing', 'capture', 'reconstruct', 'gather', 'bounce'].includes(scene.userData.fastGI?.stats.state)) {
      invalidate(); return
    }
    // CPU refinement reuses saved captures and can proceed while display shaders warm.
    if (enabled && diffuseEnabled && !gl.xr.isPresenting && !scene.userData.indirectScanPending && scene.userData.indirectLighting.state === 'ready' && !pendingUpdate.current && !preparing.current && !reading.current &&
      !volumePending.current && (!displayField.current.floorLayer.ready ||
        (displayField.current.floors.length > 1 && displayField.current.volumeSamplingVersion < INDIRECT_VOLUME_SAMPLING_VERSION)) &&
      !floorAttempted.current.has(displayField.current)) {
      // Upgrade old completed bakes from their existing coefficients. No probe or reflection recapture.
      const field = displayField.current, version = generation.current
      const refineVolume = field.floors.length > 1 && field.volumeSamplingVersion < INDIRECT_VOLUME_SAMPLING_VERSION
      floorAttempted.current.add(field); floorPreparing.current = true; floorVersion.current = version
      volumePending.current = true; scene.userData.indirectLighting.state = 'refining'
      const request = { field: serializeIndirectField(field), coefficients: field.coefficients, geometry: snapshotIndirectGeometry(scene) }
      void (refineVolume ? client.refineVolume(request) : client.floor(request).then(floor => ({ floor })))
        .then(async data => {
          if (version !== generation.current || displayField.current !== field) return
          field.floorLayer.data=data.floor as typeof field.floorLayer.data
          if ('volume' in data && 'mask' in data) {
            field.volume.data=data.volume as typeof field.volume.data
            ;(field.mask.image.data as Uint8Array).set(data.mask as Uint8Array);field.mask.needsUpdate=true
            if(!await uploadDisplayVolume(field,()=>version!==generation.current))return
            field.volumeSamplingVersion=INDIRECT_VOLUME_SAMPLING_VERSION
          } else {
            const previous=field.floorLayer.texture
            const replacement=await prepareTextureReplacement(gl,previous,()=>version!==generation.current,field.floorLayer.data)
            if(!replacement)return
            field.floorLayer.texture=replacement;field.floorLayer.ready=true;previous.dispose()
          }
          updateIndirectUniforms(uniforms, field)
          uniforms.hdGIUseVolume.value=1
          exportedCache.current = undefined; savedGeneration.current = -1
          scene.userData.indirectLighting.state = 'ready'
        }).catch(error => {
          if (version === generation.current) { scene.userData.indirectLighting.state = 'ready'; console.warn('GI floor refinement unavailable:', error) }
        }).finally(() => {
          if (floorVersion.current === version) floorPreparing.current = false
          if (version === generation.current) volumePending.current = false
          invalidate()
        })
      return
    }
    if (!enabled || gl.xr.isPresenting || performance.now() < waitUntil.current) return
    const gpu = gpuPreview.current, previousLighting = baseline.current, transport = surfaceCache.current
    const gpuEligible = diffuseEnabled && gpu && previousLighting?.direct && previousLighting.field === workField.current &&
      transport?.compiled && preparedKey.current && !pendingUpdate.current && !sceneUpdateRequested.current &&
      !atomicWorkPending && liveUpdates.current.pending &&
      scene.userData.indirectGpuPreviewEnabled === true
    // New input can interrupt idle refinement at a safe probe boundary. Retain
    // the last completed baseline, never promote a partially refined CPU field.
    if (gpuEligible && liveSweep.current && liveUpdates.current.changedDuringSweep) {
      generation.current++; queue.current = []; face.current = 0; liveSweep.current = false
    }
    if (gpuEligible && !liveSweep.current) {
      const live = gpuLive.current, requested = liveUpdates.current.revision, now = performance.now()
      if (!live.active) {
        gpu.seed(previousLighting.direct!, previousLighting.final, previousLighting.field.positionData)
        live.active = true; live.revision = -1; live.started = now
        scene.userData.indirectLighting.gpuFirstPreviewMs = undefined
      }
      if (live.revision !== requested) {
        live.revision = requested; live.cursor = 0
        live.probes = workField.current.probes.filter(probe => transport.canRelight(probe.index))
          .slice().sort((a, b) => a.position.distanceToSquared(camera.position) - b.position.distanceToSquared(camera.position))
      }
      if (live.cursor < live.probes.length) {
        if (!gpu.begin()) { invalidate(); return }
        try {
          const lights = indirectSurfaceLights(captureLights, localLights), deadline = performance.now() + (moving ? 1 : 2)
          const limit = Math.min(live.probes.length, live.cursor + (moving ? Math.min(2, gpu.batchSize) : gpu.batchSize))
          updateIndirectUniforms(uniforms, workField.current)
          const changed: number[] = []
          do {
            const probe = live.probes[live.cursor++]
            changed.push(probe.index)
            transport.relightGPU(probe.index, Array.from(workField.current.positionData.subarray(probe.index * 4, probe.index * 4 + 3)),
              lights, gpu.coefficients, probe.index, surfaceSunEnabled.current ? sun : undefined, daylightBounceStrength)
          } while (live.cursor < limit && performance.now() < deadline)
          gpu.publish(changed)
          markDisplayedLighting(daylight)
          displayField.current = gpu.field; updateIndirectUniforms(uniforms, gpu.field); uniforms.hdGIUseVolume.value = 1
          Object.assign(scene.userData.indirectLighting, { state: 'updating', gpuPreview: true, gpuPreviewProbes: live.cursor,
            gpuPreviewRevision: requested, gpuPreviewTotal: live.probes.length, gpuPreviewMs: gpu.gpuMs, gpuPreviewBatch: gpu.batchSize,
            gpuFirstPreviewMs: scene.userData.indirectLighting.gpuFirstPreviewMs ?? performance.now() - live.started })
        } catch (error) {
          scene.userData.indirectGpuPreviewEnabled = false
          console.warn('GPU GI preview unavailable; resuming probe refinement:', error)
        } finally { gpu.end(); updateIndirectUniforms(uniforms, displayField.current) }
        invalidate(); return
      }
      if (now - lastLightingInput.current < 350 || sun?.userData.indirectPreview || (immediateCompatible && immediate.key !== JSON.stringify(inputLights))) { invalidate(); return }
      // The quiet sweep replaces this one-bounce delta with the authoritative
      // full-resolution two-bounce volume and reflections, including export.
      live.active = false
    }
    if (blocked && !canRestoreSaved) return
    if (liveSweep.current && !queue.current.length && !atomicWorkPending && !pendingUpdate.current) {
      liveUpdates.current.finish(); liveSweep.current = false
      scene.userData.indirectLighting.state = liveUpdates.current.pending ? 'updating' : 'ready'
      baseline.current = { generation: generation.current, revision: captureRevision.current, settingsKey: captureSettingsKey.current,
        field: workField.current, direct: directCoefficients.current, final: workField.current.coefficients.map(data => data.slice()), bounds: captureModelBounds.current }
    }
    if (diffuseEnabled && liveUpdates.current.pending && !liveSweep.current && !pendingUpdate.current && !atomicWorkPending &&
      !sceneUpdateRequested.current && !scene.userData.indirectScanPending) {
      if (surfaceCache.current?.relighting && preparedKey.current && captureScene.current) {
        // Keep the prepared worker, cached receivers, programs and textures.
        // A newer request updates subsequent probes and schedules one more sweep.
        liveUpdates.current.begin(); liveSweep.current = true
        const previous = baseline.current
        const changes = !globalLiveChange.current && previous?.direct
          ? indirectLocalChanges(previous.revision, revision, previous.bounds, modelBounds.current) : null
        globalLiveChange.current = false
        if (changes && previous) {
          const version = generation.current
          preparing.current = true
          void client.plan(indirectZoneProbes(previous.field), changes).then(plan => {
            if (generation.current === version) beginLiveSweep(plan)
          }).catch(error => {
            if (generation.current === version) {
              beginLiveSweep()
              console.warn('GI live region planning unavailable:', error)
            }
          }).finally(() => { if (generation.current === version) preparing.current = false; invalidate() })
        } else beginLiveSweep()
      } else requestSceneUpdate()
      return
    }
    if (pendingUpdate.current && !preparing.current && !warming.current && !reading.current && !reflectionPending.current && !volumePending.current) {
      if (moving) return // Cold layout preparation may wait; prepared lighting keeps updating during navigation.
      pendingUpdate.current = false
      if (allowSavedCache && cacheExportable && cacheSettings && attemptedCache.current !== cacheIdentity &&
        (savedIndirectLightingMatches(savedCache, cacheProjectKey, cacheAssetKey, cacheSettings)||legacyCache)) {
        attemptedCache.current = cacheIdentity; preparing.current = true
        const version = generation.current
        const restoredLightingRevision = liveUpdates.current.revision
        scene.userData.indirectLighting.state = 'loading'
        scene.userData.indirectReflectionPending = true
        void loadIndirectLighting(savedCache!, { reflections: false,allowLegacy:legacyCache }).then(async restored => {
          if (version !== generation.current) { restored.field.dispose(); restored.reflections.forEach(reflection => reflection.dispose()); return }
          const field = restored.field
          if(field.contactLighting){
            const receivers=snapshotIndirectContactReceivers(scene,field),links=await client.contactReceivers({...receivers.query,geometry:snapshotIndirectGeometry(scene)})
            if(version!==generation.current){field.dispose();return}
            scene.userData.indirectContactReceivers=receivers.install(links)
          }
          for (const texture of [field.mask, field.positions, field.distances, ...field.maps, ...field.volume.maps, field.floorLayer.texture]) {
            if (!await prepareTextureUpload(gl, texture, () => version !== generation.current)) {
              field.dispose(); restored.reflections.forEach(reflection => reflection.dispose()); return
            }
          }
          restoreReflections()
          ownedFields.current.forEach(field => field.dispose()); ownedFields.current.clear(); ownedFields.current.add(restored.field)
          previewFields.current.clear(); previewField.current = null
          markDisplayedLighting(daylight)
          workField.current = displayField.current = restored.field
          // Keep the old final field visible while every probe gets a fresh
          // direct baseline: legacy captures may omit camera-hidden caps.
          directCoefficients.current = legacyCache ? undefined : restored.directCoefficients
          skyCoefficients.current = restored.skyCoefficients;skySupported.current=!!restored.skyCoefficients
          baseline.current = { generation: version, revision, settingsKey, field: restored.field,
            direct: legacyCache ? undefined : restored.directCoefficients, final: restored.field.coefficients.map(data => data.slice()), bounds: modelBounds.current }
          capturedProbes.current = new Set(restored.field.probes.map(probe => probe.index))
          updateIndirectUniforms(uniforms, restored.field); uniforms.hdGIUseVolume.value = 1
          loadedCacheKey.current = cacheIdentity
          Object.assign(scene.userData.indirectLighting, { state: 'diffuse-ready', diffuseReady: true, source: 'saved', displayed: true })
          invalidate()
          // The first lit view needs the diffuse volume only. Defer reflection
          // decoding/uploads until that view has reached the GPU.
          while (!effectsAllowed.current && version === generation.current) await yieldToViewport()
          if (version !== generation.current) return
          const loadedReflections = await loadIndirectReflections(savedCache!)
          for (const reflection of loadedReflections) {
            if (!await prepareTextureUpload(gl, reflection.texture, () => version !== generation.current)) {
              loadedReflections.forEach(value => value.dispose()); return
            }
          }
          if (version !== generation.current) { loadedReflections.forEach(value => value.dispose()); return }
          loadedReflections.forEach(reflection => {
            const region = restored.field.regions.find(region => region.id === reflection.room)!
            reflections.current.set(indirectRegionKey(region), reflection)
          })
          // Keep the restored volume visible, but do not consume a sun/lamp
          // edit that arrived while decoding/uploading this older cache.
          const currentLighting = liveUpdates.current.restore(restoredLightingRevision) && !sceneUpdateRequested.current
          exportedCache.current = legacyCache || !currentLighting ? undefined : { ...savedCache!, settings: cacheSettings }
          savedGeneration.current = currentLighting ? version : -1; assignReflections(); onCacheReady?.(exportedCache.current)
          scene.userData.indirectLighting = { generation: version, state: currentLighting ? 'ready' : 'updating', enabled, displayed: true, diffuseReady: true,
            probes: restored.field.probes.length, floorProbes: restored.field.probes.filter(probe => probe.kind === 'floor').length,
            rooms: restored.field.regions.length, reflections: reflections.current.size,
            completed: restored.field.probes.length * 2 + reflections.current.size, total: restored.field.probes.length * 2 + reflections.current.size,
            capturedFaces: 0, captureMs: 0, worker: false, geometryBuilds: 0, source: 'saved', saved: !!exportedCache.current }
          liveSweep.current = false
          if(legacyCache){
            scene.userData.indirectLighting.transportUpgradeAvailable=true
            if(automaticBake&&!requireSavedCache){pendingUpdate.current=true;preparedKey.current='';savedGeneration.current=-1;onCacheReady?.(undefined);scene.userData.indirectLighting.state='updating'}
          }
          if ((bakePolicy.current.allowed||separationBake.current) && !requireSavedCache && obstacles.current.length && restored.field.floorProbeLayoutVersion < INDIRECT_FURNITURE_PROBE_VERSION) {
            // Retain the completed display while capturing the missing underside light.
            furnitureProbeUpgrade.current = true; pendingUpdate.current = true
            exportedCache.current = undefined; savedGeneration.current = -1; onCacheReady?.(undefined)
            scene.userData.indirectLighting.state = 'updating'
          }
        }).catch(error => { if (version === generation.current) {
          pendingUpdate.current = true
          scene.userData.indirectLighting.cacheReason = `Saved lighting could not load: ${error instanceof Error ? error.message : String(error)}`
          console.warn('Saved GI could not be loaded:', error)
        } })
          .finally(() => { if (version === generation.current) { preparing.current = false; scene.userData.indirectReflectionPending = false }; invalidate() })
        return
      }
      if (requireSavedCache) {
        liveUpdates.current.fail(); liveSweep.current = false
        scene.userData.indirectLighting.state = 'fallback'
        scene.userData.indirectLighting.cacheReason ??= requestedSHOrder !== shOrder ? 'This device cannot display the saved lighting volume.'
          : savedCache?.projectKey !== cacheProjectKey ? 'Saved lighting does not match the house.'
          : savedCache?.assetKey !== cacheAssetKey ? 'Saved lighting does not match the materials or models.'
          : 'Saved lighting does not match the lighting settings.'
        scene.userData.indirectLighting.cacheKeys = { project: cacheProjectKey, assets: cacheAssetKey, geometry: indirectContentKey(geometrySignature.current) }
        console.warn('Saved GI could not be used:', JSON.stringify({ reason: scene.userData.indirectLighting.cacheReason,
          actual: scene.userData.indirectLighting.cacheKeys,
          saved: { project: savedCache?.projectKey, assets: savedCache?.assetKey, geometry: savedCache?.geometryKey } }))
        return
      }
      const lightPositions = localLights.map(light => light.position), lightPositionKey = JSON.stringify(lightPositions)
      const key = layoutKey + ':' + localLights.length + ':' + geometrySignature.current
      const previous = baseline.current
      const upgrade = furnitureProbeUpgrade.current
      if (upgrade) { generation.current++; furnitureProbeUpgrade.current = false }
      const changes = previous?.direct && previous.settingsKey === settingsKey ?
        (upgrade ? [] : indirectLocalChanges(previous.revision, revision, previous.bounds, modelBounds.current)) : null
      if (key === preparedKey.current) {
        if (preparedLightPositions.current !== lightPositionKey) {
          const version = generation.current
          preparing.current = true; preparingVersion.current = version
          void client.lights(lightPositions, changes ? { previous: indirectZoneProbes(previous!.field), changes } : undefined)
            .then(async result => {
              if (version !== generation.current) return
              // Keep the displayed visibility atlas intact while its replacement
              // is uploaded. Worker arrays are already transferred, not copied.
              const field = restoreIndirectField({ ...serializeIndirectField(workField.current),
                distanceData: result.distances as typeof workField.current.distanceData,
                positionData: result.positions as typeof workField.current.positionData })
              preparedLightPositions.current = lightPositionKey
              await restart(field, result.zonePlan)
            }).catch(error => {
              if (version === generation.current) {
                preparedKey.current = ''; pendingUpdate.current = true
                console.warn('GI light visibility update unavailable:', error)
              }
            }).finally(() => { if (preparingVersion.current === version) preparing.current = false; invalidate() })
          return
        }
        if (!changes) { void restart(workField.current); return }
        const version = generation.current
        preparing.current = true; preparingVersion.current = version
        void client.plan(indirectZoneProbes(previous!.field), changes).then(async plan => {
          if (version === generation.current) await restart(workField.current, plan)
        }).catch(async error => {
          if (version === generation.current) { await restart(workField.current); console.warn('GI local update unavailable:', error) }
        }).finally(() => { if (preparingVersion.current === version) preparing.current = false; invalidate() })
        return
      }
      preparing.current = true
      const version = generation.current, started = performance.now()
      performanceProfile.begin('World-space probe GI')
      scene.userData.indirectLighting.state = 'preparing'
      scene.userData.indirectLighting.prepareStage = undefined
      scene.userData.indirectLighting.prepareTimings = {}
      preparingVersion.current = version
      recordViewportLightingWork(scene, 'probeLayouts')
      void client.prepare({ shOrder, spatialInterpolation, contactLighting, floors: JSON.parse(layoutKey) as IndirectFloor[], lights: localLights.map(light => light.position),
        geometry: performanceProfile.measure('geometry snapshot',()=>snapshotIndirectGeometry(scene)), obstacles: obstacles.current.map(({ bounds, geometry,contact,seeds }) => ({ min: bounds.min.toArray(), max: bounds.max.toArray(), geometry,contact,seeds })),
        zones: changes ? { previous: indirectZoneProbes(previous!.field), changes, captureNewOnly: upgrade } : undefined }, progress => {
          if (version !== generation.current) return
          Object.assign(scene.userData.indirectLighting, { prepareStage: progress.stage, prepareTimings: progress.timings })
          invalidate()
        })
        .then(async result => {
          if (version !== generation.current) return
          const field = restoreIndirectField(result.field)
          if (upgrade && !field.probes.some(probe => probe.kind === 'floor')) {
            // Solid furniture needs no new samples: retain the existing completed bake.
            field.dispose(); client.dispose(); preparedKey.current = ''
            displayField.current.floorProbeLayoutVersion = INDIRECT_FURNITURE_PROBE_VERSION
            scene.userData.indirectLighting.generation = version; scene.userData.indirectLighting.state = 'ready'
            return
          }
          const triangles = new DataTexture(result.triangles.data, result.triangles.width, result.triangles.height, RGBAFormat, FloatType)
          triangles.magFilter = triangles.minFilter = NearestFilter; triangles.generateMipmaps = false; triangles.needsUpdate = true
          if (!await prepareTextureUpload(gl, triangles, () => version !== generation.current)) { triangles.dispose(); return }
          bakeTriangles.current?.dispose()
          bakeTriangles.current = triangles
          uniforms.hdGITriangles.value = triangles
          uniforms.hdGITriangleSize.value.set(result.triangles.width, result.triangles.height)
          preparedKey.current = key
          preparedLightPositions.current = lightPositionKey
          geometryBuilds.current++
          await restart(field, result.zonePlan)
          if (version !== generation.current) return
          performanceProfile.record('worker preparation round trip',0,performance.now()-started)
          for(const [name,ms] of Object.entries(result.prepareTimings??{}))performanceProfile.record(`worker: ${name}`,ms as number)
          scene.userData.indirectLighting.prepareMs = performance.now() - started
          scene.userData.indirectLighting.prepareTimings = result.prepareTimings
          scene.userData.indirectLighting.geometryRefitted = result.geometryRefitted
        }).catch(error => {
          if (version === generation.current) {
            // A pending live request otherwise schedules the same failed scene
            // again on the next frame, repeatedly copying geometry to new workers.
            liveUpdates.current.fail(); liveSweep.current = false
            pendingUpdate.current = false; preparedKey.current = ''
            queue.current = []; face.current = 0
            client.dispose()
            Object.assign(scene.userData.indirectLighting, { state: 'fallback', pendingLighting: false,
              failureReason: error instanceof Error ? error.message : String(error) })
            console.warn('GI worker unavailable:', error)
          }
        }).finally(() => { if (preparingVersion.current === version) preparing.current = false; invalidate() })
      return
    }
    // Keep geometry/lamp visibility preparation available to fast GI, but stop
    // submitting probe captures, bounce integration and refinement while off.
    // In-flight reads settle normally; the queue resumes from here on enable.
    if (!diffuseEnabled) return
    if (scene.userData.indirectLighting.state === 'ready' && !volumePending.current && !reading.current && !pendingUpdate.current &&
      baseline.current?.generation !== generation.current) {
      baseline.current = { generation: generation.current, revision: captureRevision.current, settingsKey: captureSettingsKey.current,
        field: workField.current, direct: directCoefficients.current, final: workField.current.coefficients.map(data => data.slice()), bounds: captureModelBounds.current }
    }
    if (scene.userData.indirectLighting.state === 'ready' && !volumePending.current && !reading.current && !pendingUpdate.current &&
      !liveUpdates.current.pending && !sceneUpdateRequested.current && !sun?.userData.indirectPreview &&
      cacheExportable && cacheSettings && cacheProjectKey && savedGeneration.current !== generation.current && !saving.current) {
      const version = generation.current, field = workField.current
      const lightingVersion = liveUpdates.current.revision
      savedGeneration.current = version; saving.current = true
      const geometryKey = indirectContentKey(geometrySignature.current)
      void Promise.all(field.regions.flatMap(region => {
        const reflection = reflections.current.get(indirectRegionKey(region))
        return reflection ? [{ room: region.id, reflection }] : []
      }).map(async ({ room, reflection }) => {
        if (reflection.texture instanceof DataTexture) {
          const { width, height, data } = reflection.texture.image
          return { room, width, height, data: data as Uint16Array }
        }
        const target = reflection as WebGLRenderTarget
        const data = new Uint16Array(target.width * target.height * 4)
        await gl.readRenderTargetPixelsAsync(target, 0, 0, target.width, target.height, data)
        return { room, width: target.width, height: target.height, data }
      })).then(pixels => saveIndirectLighting(field, cacheProjectKey, cacheAssetKey, geometryKey, cacheSettings, pixels, directCoefficients.current,skySupported.current?skyCoefficients.current:undefined))
        .then(cache => { if (version === generation.current && lightingVersion === liveUpdates.current.revision && !liveUpdates.current.pending) { exportedCache.current = cache; onCacheReady?.(cache) } })
        .catch(error => console.warn('GI could not be saved with the project:', error))
        .finally(() => {
          saving.current = false
          // The progress subscriber runs before this component. Publish completion
          // before the final demand frame so an idle scene cannot retain "saving".
          if (scene.userData.indirectLighting) Object.assign(scene.userData.indirectLighting,
            { saving: false, saved: !!exportedCache.current })
          invalidate()
        })
    }
    if (preparing.current || volumePending.current || warming.current || reflectionPending.current || batchRequest.current || pendingUpdate.current || !queue.current.length) return
    // Superseded lighting never spends a cube capture on obsolete reflections.
    // Diffuse work already published remains useful while the next sweep starts.
    if (queue.current.every(sample => sample.reflection) && liveUpdates.current.changedDuringSweep) {
      queue.current = []; scene.userData.indirectLighting.state = 'updating'; invalidate(); return
    }
    // Bound queued GPU work, and drain every read before changing bounce input
    // or starting reflections. A readback wait need not stop the next probe.
    if (readbacks.current.size >= 4 || [...readbacks.current].some(read =>
      read.pass !== queue.current[0].pass || queue.current[0].reflection)) return
    const cached=surfaceCache.current,pass=queue.current[0].pass
    const passSamples=queue.current.filter(sample=>sample.pass===pass&&!sample.reflection)
    if(bounceCount>2&&pass>=2&&cached?.compiled&&bakeVolumeReady.current&&!readbacks.current.size&&passSamples.length&&
      scene.userData.indirectLegacyProbeReplay!==true&&passSamples.every(sample=>cached.ready.has(sample.probe!))){
      const request={},version=generation.current,field=workField.current
      batchRequest.current=request;reading.current=true
      const selected=new Set(passSamples)
      queue.current=queue.current.filter(sample=>!selected.has(sample));face.current=0
      void performanceProfile.wait('batched diffuse pass wall time',cached.readBatch(passSamples.map(sample=>sample.probe!),()=>generation.current!==version||batchRequest.current!==request,
        (name,draw,wallMs)=>{
          batchPhase.current=name.includes('readback')?'GPU readback wait':name;performanceProfile.phase(batchPhase.current)
          if(wallMs!==undefined){performanceProfile.record(name,0,wallMs);return}
          updateIndirectUniforms(uniforms,bounceField.current!);uniforms.hdGIUseVolume.value=1
          try{performanceProfile.renders(name,draw)}finally{updateIndirectUniforms(uniforms,displayField.current);uniforms.hdGIUseVolume.value=1}
        })).then(async results=>{
          if(!results||generation.current!==version||batchRequest.current!==request)return
          for(const [index,sh]of results){writeIndirectProbe(field,index,sh);refinedProbes.current.add(index);capturedProbes.current.add(index)}
          const status=scene.userData.indirectLighting
          status.completed+=results.size;status.surfaceReplayedProbes+=results.size;status.surfaceReusedFaces+=results.size*6
          status.batchedPasses=(status.batchedPasses??0)+1;status.batchedProbeReadbacks=(status.batchedProbeReadbacks??0)+1
          reading.current=false;await finishTransportPass(field,pass,version)
          if(generation.current===version)status.state=queue.current.length?'refining':'ready'
        }).catch(error=>{if(generation.current===version){scene.userData.indirectLegacyProbeReplay=true;queue.current.unshift(...passSamples);console.warn('GI batch replay unavailable; using serial replay:',error)}})
        .finally(()=>{if(batchRequest.current===request){batchRequest.current=null;reading.current=readbacks.current.size>0}invalidate()})
      return
    }
    const legacyBudget = scene.userData.indirectLegacyCaptureBudget === true // Diagnostic timing control.
    const faceBudget = liveIndirectFaceBudget(delta, moving, performance.now(), lastCapture.current, legacyBudget)
    if (!faceBudget) return
    // Keep the navigation face budget. A partly completed multiview probe waits
    // for an idle frame; probes begun while moving retain ordinary cube capture.
    if (moving && multiviewProbe.current && face.current > 0) return
    const deadline = performance.now() + (legacyBudget ? 3 : liveIndirectTimeBudget(delta, moving, !!surfaceCache.current?.relighting))
    const captureNext = () => {
      recordViewportLightingWork(scene, 'probeCaptureBatches')
      const capture = resources.diffuse.get(diffuseProbeResolution)!
      const version = generation.current
      if (!capture.ready) {
        warming.current = true
        void capture.integrator.compile(gl, capture.target).then(() => { capture.ready = true })
          .catch(error => { if (generation.current === version) { queue.current = []; scene.userData.indirectLighting.state = 'fallback'; console.warn('GI integration shader unavailable:', error) } })
          .finally(() => { if (generation.current === version) warming.current = false; invalidate() })
        return
      }
      const field = workField.current
      const sample = queue.current[0]
      const transport = !sample.reflection ? surfaceCache.current : null
      if (face.current === 0) multiviewProbe.current = !!multiview.current && !sample.reflection && !transport && !moving
      const batch = multiviewProbe.current ? multiview.current : null
      if (batch && !batch.ready) {
        warming.current = true
        void batch.compileIntegration().catch(error => {
          if (generation.current !== version) return
          batch.dispose(); if (multiview.current === batch) multiview.current = null
          multiviewProbe.current = false
          console.warn('GI multiview integration unavailable; using cube captures:', error)
        }).finally(() => { if (generation.current === version) warming.current = false; invalidate() })
        return
      }
      if (transport && !transport.compiled) {
        warming.current = true
        void transport.compile().then(() => {
          if (generation.current === version && surfaceCache.current === transport) {
            previousSurfaceCache.current?.dispose(); previousSurfaceCache.current = null
          }
        }).catch(error => {
          if (generation.current !== version) return
          if (surfaceCache.current === transport) {
            transport.dispose(); surfaceCache.current = null
            surfaceScene.current?.dispose(); surfaceScene.current = null
            face.current = 0
          }
          console.warn('GI surface cache unavailable:', error)
        }).finally(() => { if (generation.current === version) warming.current = false; invalidate() })
        return
      }
      const replay = !!transport && sample.pass >= 2 && transport.ready.has(sample.probe!)
      const relight = sample.pass === 1 && !!transport?.canRelight(sample.probe!)
      // A partial update can reach a probe whose receiver atlas was never
      // captured (notably after loading saved GI). Populate its static inputs
      // once, then use the same Jacobi replay as probes captured in pass one.
      // Otherwise every remaining bounce redraws that probe and disables the
      // batched reduction for its entire pass.
      const bootstrap = sample.pass >= 2 && !!transport?.relighting && !replay &&
        scene.userData.indirectSurfaceBootstrapEnabled !== false
      const captureDirect = !!transport && (sample.pass === 1 || bootstrap)
      const captureSurface = captureDirect && !transport!.ready.has(sample.probe!)
      // Capture static radiance without local lamps. Their PBR and visibility
      // are evaluated by one shared fullscreen shader, including the first
      // bake, avoiding heavy per-material/local-light-count MRT variants.
      const captureStatic = captureDirect && !relight && transport!.relighting
      let replayResult: ReturnType<NonNullable<typeof transport>['read']> | undefined
      const bakeScene = sample.reflection ? captureScene.current!.scene : captureSurface ? surfaceScene.current!.scene : batch?.scene ?? captureScene.current!.scene
      const cubeCamera = sample.reflection ? resources.reflectionCamera : capture.camera
      const cubeTarget = sample.reflection ? resources.reflectionTarget : capture.target
      if (face.current === 0) {
        const near=!sample.reflection&&field.probes.find(p=>p.index===sample.probe)?.kind==='contact'?INDIRECT_CONTACT_CAPTURE_NEAR:.03
        for(const camera of cubeCamera.children)if(camera instanceof PerspectiveCamera&&camera.near!==near){camera.near=near;camera.updateProjectionMatrix()}
        cubeCamera.position.copy(sample.position)
        if (sample.probe !== undefined) cubeCamera.position.fromArray(field.positionData, sample.probe * 4)
        cubeCamera.updateMatrixWorld(true)
      }
      const target = gl.getRenderTarget(), cubeFace = gl.getActiveCubeFace(), mip = gl.getActiveMipmapLevel()
      const xr = gl.xr.enabled, autoUpdate = gl.shadowMap.autoUpdate, background = bakeScene.background, autoClear = gl.autoClear
      const shadowsEnabled = gl.shadowMap.enabled, shadowsNeedUpdate = gl.shadowMap.needsUpdate
      // Keep the same bounded point/spot slots for every probe. Distance and
      // zero power are uniforms; filtering lights per room compiled another
      // complete material family at every new light-count combination. Cached
      // visibility uses shared atlases, not one texture sampler per lamp.
      const activeLights = captureLights
      const stats = { ...gl.info.render }
      const pointIndices = uniforms.hdGIPointIndices.value.slice(), spotIndices = uniforms.hdGISpotIndices.value.slice()
      const hidden: { object: Mesh; visible: boolean }[] = []
      const transparent: { material: Material; opacity: number; visible: boolean; depthWrite: boolean }[] = []
      const seen = new Set<Material>()
      const lightIntensities: { light: PointLight | SpotLight; intensity: number; visible: boolean }[] = []
      const captureSun = indirectSurfaceSun(bakeScene)
      const capturedSunIntensity = captureSun?.intensity
      // Scale daylight sources once per diffuse capture, never the incoming
      // bounce field or the visible sun/reflection capture.
      const daylightStrength = sample.reflection ? 1 : daylightBounceStrength
      if (captureSun && sun) {
        captureSun.position.copy(sun.position); captureSun.color.copy(sun.color); captureSun.intensity = sun.intensity * daylightStrength
        captureSun.target.position.copy(sun.target.position)
        captureSun.updateMatrixWorld(true); captureSun.target.updateMatrixWorld(true)
        if (captureStatic && surfaceSunEnabled.current) captureSun.intensity = 0
      }
      // Captures represent the building, rather than camera-dependent wall fades.
      if (sample.reflection) bakeScene.traverse(object => {
        if (localLights.length && (object instanceof PointLight || object instanceof SpotLight)) {
          lightIntensities.push({ light: object, intensity: object.intensity, visible: object.visible })
          object.intensity = 0; object.visible = false
        }
        if (!(object instanceof Mesh)) return
        if (object.userData.selectionDecoration || object.userData.houseDesignerRole === 'ground-image') {
          hidden.push({ object, visible: object.visible }); object.visible = false; return
        }
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if (seen.has(material)) continue
          seen.add(material)
          if (!material.transparent) continue
          transparent.push({ material, opacity: material.opacity, visible: material.visible, depthWrite: material.depthWrite })
          // Invisible picking planes are editor helpers, not building surfaces.
          // Keep shader-defining flags untouched: compiling with transparent=false
          // bakes OPAQUE into the live shader, overriding opacity after restoration.
          if (!(material instanceof MeshStandardMaterial) || isLightingGlazing(material)) material.visible = false
          else {
            material.opacity = 1
            // Faded walls must also write depth during capture, or farther faces
            // in the same render batch can overwrite them and leak room light.
            material.depthWrite = true
          }
        }
      })
      const displayVolumeEnabled = uniforms.hdGIUseVolume.value
      updateIndirectUniforms(uniforms, !sample.reflection&&sample.pass >= 2 && bounceField.current ? bounceField.current : field)
      transport?.hydrateRetained()
      uniforms.hdGIUseVolume.value = bakeVolumeReady.current ? 1 : 0
      const captureStart = performance.now()
      try {
        gl.xr.enabled = false; gl.shadowMap.autoUpdate = false
        // Reuse sun shadows. Cached geometry visibility supplies local occlusion
        // without shadow-pass state changes or additional capture shadow maps.
        gl.shadowMap.enabled = shadowsEnabled; gl.shadowMap.needsUpdate = false
        uniforms.hdGIPointIndices.value.fill(-1); uniforms.hdGISpotIndices.value.fill(-1)
        let pointIndex = 0, spotIndex = 0
        for (const light of activeLights) {
          const index = captureLights.indexOf(light)
          const indices = light instanceof SpotLight ? uniforms.hdGISpotIndices.value : uniforms.hdGIPointIndices.value
          indices[light instanceof SpotLight ? spotIndex++ : pointIndex++] = index < INDIRECT_MAX_LOCAL_LIGHTS
            ? INDIRECT_ATLAS_SIZE ** 2 - INDIRECT_MAX_LOCAL_LIGHTS + index : -1
        }
        uniforms.hdGICapture.value = bootstrap ? 1 : sample.pass
        uniforms.hdGIDiffuseCapture.value=sample.reflection?0:1
        roomLightCaptureUniform.value = 1
        for (const light of captureStatic ? [] : activeLights) {
          bakeScene.add(light); light.updateMatrixWorld(true)
          if (light instanceof SpotLight) { bakeScene.add(light.target); light.target.updateMatrixWorld(true) }
        }
        const skyMode=cacheSettings?.skyMode??'clear'
        const base=daylightTransportSkyBase()
        const sky = resources.sky.setRGB(base.x,base.y,base.z).multiplyScalar(daylight?daylightStrength*(cacheSettings?.skyStrength??1):0)
        uniforms.hdSkyMode.value=skyMode==='overcast'?2:1
        const sunDirection=sun?new Vector3().subVectors(sun.position,sun.target.position).normalize():new Vector3()
        uniforms.hdSkyRadianceBase.value.set(sky.r,sky.g,sky.b)
        uniforms.hdSkySunIrradiance.value.set(sun?.color.r??0,sun?.color.g??0,sun?.color.b??0).multiplyScalar(daylight&&sun?sun.intensity*Math.max(0,sunDirection.y)*daylightStrength:0)
        skyEnvironment.update(skyMode,daylight?daylightStrength*(cacheSettings?.skyStrength??1):0,uniforms.hdSkySunIrradiance.value)
        // MRT background clearing must leave receiver attachments empty.
        bakeScene.background = captureSurface ? null : skyEnvironment.texture
        if (!replay) gl.setRenderTarget(captureSurface ? transport!.target : batch?.target ?? cubeTarget, batch || captureSurface ? 0 : face.current)
        const surfaceProgram = !daylight && transport?.relighting ? 'night-surface' : 'surface-radiance'
        const programKey = `${sample.reflection ? 'reflection' : captureSurface ? surfaceProgram : 'diffuse'}:${batch ? `multiview-${batch.views}:` : ''}` + (captureStatic ? [] : activeLights).map(light => light.type).sort().join(',')
        if (!replay && !relight && capturePrograms.current.get(programKey)?.signature !== signature.current) {
          // Prepare offscreen/light-count variants with parallel shader compilation
          // before their first capture. Retain the materials so programs stay cached.
          let snapshot: ReturnType<typeof createShaderWarmupSnapshot> | undefined
          const captureSignature = signature.current
          const previousPrograms = capturePrograms.current.get(programKey)
          warming.current = true
          const compileScene = new Scene()
          compileScene.environment = bakeScene.environment; compileScene.environmentIntensity = bakeScene.environmentIntensity
          compileScene.environmentRotation.copy(bakeScene.environmentRotation); compileScene.fog = bakeScene.fog
          bakeScene.traverseVisible(object => { if (object instanceof Light) compileScene.add(object.clone(false)) })
          const compileTarget = gl.getRenderTarget(), compileFace = gl.getActiveCubeFace(), compileMip = gl.getActiveMipmapLevel()
          const compileCamera = cubeCamera.children[face.current] as Camera
          void prepareShaderWarmupSnapshot(bakeScene, { fadeWalls: false, fadeRoofs: false,
            preparedRevision: previousPrograms?.revision }, () => generation.current !== version).then(async prepared => {
            if (!prepared) return
            snapshot = prepared
            const submittedMaterials = new Set<Material>()
            let ready = await compileShaderWarmup(gl, prepared.root, compileCamera, compileScene, {
            submittedMaterials,
            cancelled: () => generation.current !== version,
            // A burst of MRT programs can monopolize the driver even while
            // compileAsync leaves JavaScript responsive. Keep display frames
            // flowing by completing one capture variant before submitting another.
            batchSize: 1, maxInFlight: 1,
            compile: async group => {
              const previous = gl.getRenderTarget(), face = gl.getActiveCubeFace(), mip = gl.getActiveMipmapLevel()
              let linking: Promise<unknown>
              try {
                gl.setRenderTarget(compileTarget, compileFace, compileMip)
                const compile = () => gl.compileAsync(group, compileCamera, compileScene)
                linking = batch ? batch.withShaders(compile) : compile()
              } finally { gl.setRenderTarget(previous, face, mip) }
              await linking
              if (captureSurface && !daylight && !batch && compileTarget && generation.current === version)
                await prepareShaderWarmupPipelines(gl, group, compileCamera, compileScene, compileTarget,
                  () => generation.current !== version)
            },
            })
            // Equivalent shaders remain retained across opening edits. The new
            // capture geometry still needs uploads even when the delta is empty.
            if (ready) ready = await prepareShaderWarmupResources(gl,bakeScene,compileCamera,compileScene,true,()=>generation.current!==version,
              resourceScene => { const draw=()=>gl.render(resourceScene,compileCamera);if(batch)batch.withShaders(draw);else draw() },compileTarget,
              resourceScene => { const compile=()=>gl.compileAsync(resourceScene,compileCamera,resourceScene);return batch?batch.withShaders(compile):compile() })
            if (!ready || generation.current !== version) { prepared.dispose(); return }
            const revision = await prepareShaderWarmupSceneRevision(prepared.root, () => generation.current !== version)
            if (revision === undefined || generation.current !== version) { prepared.dispose(); return }
            const materials = previousPrograms?.materials ?? new Set<Material>()
            for (const material of prepared.takeCompiledMaterials(submittedMaterials)) materials.add(material)
            prepared.dispose()
            capturePrograms.current.set(programKey, { signature: captureSignature,
              revision: JSON.stringify([...new Set<string>([...JSON.parse(previousPrograms?.revision ?? '[]'), ...JSON.parse(revision)])].sort()), materials })
          }).catch(error => {
            snapshot?.dispose()
            if (captureSurface && generation.current === version && surfaceCache.current === transport) {
              transport!.dispose(); surfaceCache.current = null
              surfaceScene.current?.dispose(); surfaceScene.current = null; face.current = 0
            } else if (generation.current === version) {
              // A deterministic compile failure cannot heal on the next frame.
              // Preserve the available display and report the failure once.
              queue.current = []; face.current = 0
              liveSweep.current = false; liveUpdates.current.reset()
              scene.userData.indirectLighting.state = 'fallback'
              scene.userData.indirectLighting.failureReason = scene.userData.indirectLighting.shaderError = error instanceof Error ? error.message : String(error)
            }
            console.warn('GI shader preparation unavailable:', error)
          })
            .finally(() => { if (generation.current === version) warming.current = false; invalidate() })
          return
        }
        // Use available stationary-frame time; navigation retains its small budget.
        // Static captures omit local PBR/visibility work and can match the
        // three-view batch's face budget while stationary. Navigation keeps
        // one face; the existing time deadline still bounds submission.
        const maxFaces = legacyBudget ? faceBudget : batch?.views ?? (captureStatic ? Math.min(faceBudget, 3) : 1)
        let captured = 0, dataCaptured = 0
        if (relight) {
          replayResult = performanceProfile.renders('direct illumination evaluation',()=>transport!.relight(sample.probe!, cubeCamera.position.toArray(), indirectSurfaceLights(activeLights, localLights), surfaceSunEnabled.current ? sun : undefined, daylightStrength))
          face.current = 6
          scene.userData.indirectLighting.surfaceRelitProbes++
          scene.userData.indirectLighting.surfaceReusedFaces += 6
        } else if (replay) {
          replayResult = performanceProfile.renders(`diffuse bounce ${sample.pass} replay`,()=>transport!.read(sample.probe!, sample.pass)); face.current = 6
          scene.userData.indirectLighting.surfaceReplayedProbes++
          scene.userData.indirectLighting.surfaceReusedFaces += 6
        } else do {
          const renderGeometry = (captureScene: typeof bakeScene) => {
            const beforeCalls = gl.info.render.calls, beforeTriangles = gl.info.render.triangles
            performanceProfile.renders(sample.reflection?'reflection face':captureSurface?'direct + depth + normal + albedo face':'diffuse face',()=>gl.render(captureScene, cubeCamera.children[face.current] as Camera))
            scene.userData.indirectLighting.captureDrawCalls += gl.info.render.calls - (gl.info.autoReset ? 0 : beforeCalls)
            scene.userData.indirectLighting.captureTriangles += gl.info.render.triangles - (gl.info.autoReset ? 0 : beforeTriangles)
          }
          if (captureSurface) {
            gl.autoClear = false; transport!.beginFace(sample.probe!, face.current, sky)
            renderGeometry(bakeScene); dataCaptured++
            gl.autoClear = autoClear
          } else if (batch) {
            const beforeCalls = gl.info.render.calls, beforeTriangles = gl.info.render.triangles
            batch.render(cubeCamera, face.current, sky)
            scene.userData.indirectLighting.captureDrawCalls += gl.info.render.calls - (gl.info.autoReset ? 0 : beforeCalls)
            scene.userData.indirectLighting.captureTriangles += gl.info.render.triangles - (gl.info.autoReset ? 0 : beforeTriangles)
            scene.userData.indirectLighting.multiviewBatches++
          } else {
            gl.setRenderTarget(cubeTarget, face.current); gl.clear()
            renderGeometry(bakeScene)
          }
          if (captureDirect) transport!.copyFace(sample.probe!, face.current, sky, cubeTarget, captureSurface)
          const faces = batch?.views ?? 1
          face.current += faces; captured += faces
        } while (face.current < 6 && captured < maxFaces && performance.now() < deadline)
        scene.userData.indirectLighting.lastCapture = { position: cubeCamera.position.toArray(),
          calls: gl.info.render.calls - (gl.info.autoReset ? 0 : stats.calls), pass: sample.pass, face: face.current - 1, faces: captured }
        scene.userData.indirectLighting.capturedFaces += captured
        scene.userData.indirectLighting.surfaceDataFaces += dataCaptured
        lastCapture.current = performance.now()
        if (captureDirect && !relight && face.current === 6) {
          transport!.recordLights(sample.probe!, captureStatic ? [] : indirectSurfaceLights(activeLights, localLights))
          transport!.ready.add(sample.probe!); scene.userData.indirectLighting.surfaceCachedProbes = transport!.ready.size
          replayResult = captureStatic
            ? performanceProfile.renders('direct illumination evaluation',()=>transport!.relight(sample.probe!, cubeCamera.position.toArray(), indirectSurfaceLights(activeLights, localLights), surfaceSunEnabled.current ? sun : undefined, daylightStrength))
            : performanceProfile.renders('first-pass cached SH integration',()=>transport!.read(sample.probe!, 1))
          if (bootstrap) {
            scene.userData.indirectLighting.surfaceBootstrappedProbes = (scene.userData.indirectLighting.surfaceBootstrappedProbes ?? 0) + 1
            replayResult = replayResult.then(direct => {
              if (generation.current !== version || !bounceField.current) return direct
              // Relighting waits for an asynchronous readback. Rebind this
              // pass's immutable bounce input when replay is actually queued,
              // rather than using whichever display field is installed then.
              const displayVolumeEnabled = uniforms.hdGIUseVolume.value
              updateIndirectUniforms(uniforms, bounceField.current); uniforms.hdGIUseVolume.value = 1
              try { return performanceProfile.renders(`diffuse bounce ${sample.pass} bootstrap replay`, () => transport!.read(sample.probe!, sample.pass)) }
              finally { updateIndirectUniforms(uniforms, displayField.current); uniforms.hdGIUseVolume.value = displayVolumeEnabled }
            })
          }
        }
      } finally {
        uniforms.hdGICapture.value = 0
        uniforms.hdGIDiffuseCapture.value=0
        updateIndirectUniforms(uniforms, displayField.current)
        uniforms.hdGIUseVolume.value = displayVolumeEnabled
        uniforms.hdGIPointIndices.value.set(pointIndices); uniforms.hdGISpotIndices.value.set(spotIndices)
        roomLightCaptureUniform.value = 0
        for (const light of activeLights) { bakeScene.remove(light); if (light instanceof SpotLight) bakeScene.remove(light.target) }
        lightIntensities.forEach(({ light, intensity, visible }) => { light.intensity = intensity; light.visible = visible })
        if (captureSun && capturedSunIntensity !== undefined) captureSun.intensity = capturedSunIntensity
        bakeScene.background = background; gl.xr.enabled = xr; gl.shadowMap.autoUpdate = autoUpdate; gl.autoClear = autoClear
        gl.shadowMap.enabled = shadowsEnabled; gl.shadowMap.needsUpdate = shadowsNeedUpdate
        transparent.forEach(state => { Object.assign(state.material, { opacity: state.opacity, visible: state.visible, depthWrite: state.depthWrite }) })
        hidden.forEach(state => { state.object.visible = state.visible })
        gl.setRenderTarget(target, cubeFace, mip)
        Object.assign(gl.info.render, stats)
      }
      const captureMs = performance.now() - captureStart
      const captureStatus = scene.userData.indirectLighting
      captureStatus.captureMs += captureMs
      captureStatus.maxFaceMs = Math.max(captureStatus.maxFaceMs, captureMs)
      if (face.current === 6) {
        if (sample.reflection) {
          const reflectionKey = indirectRegionKey(sample.region)
          reflectionPending.current = true; reading.current = true
          queue.current.shift(); face.current = 0
          void reflectionClient.filter(gl, cubeTarget).then(reflection => {
            if (generation.current !== version) { reflection.dispose(); return }
            const previous = reflections.current.get(reflectionKey)
            reflections.current.set(reflectionKey, reflection); assignReflections(); previous?.dispose()
          }).catch(error => { if (generation.current === version) console.warn('Room reflection filtering unavailable:', error) }).finally(() => {
            if (generation.current === version) {
              reflectionPending.current = false; reading.current = readbacks.current.size > 0
              const status = scene.userData.indirectLighting
              status.completed++; status.reflections = reflections.current.size
              status.state = queue.current.length || liveUpdates.current.changedDuringSweep ? 'refining' : 'ready'
              if (queue.current.some(sample => sample.pass === 1)) status.nearReadyMs ??= performance.now() - status.bakeStartedAt
            }
            invalidate()
          })
          invalidate(); return
        }
        reading.current = true
        const read = { pass: sample.pass } as { pass: number; promise?: Promise<void> }
        readbacks.current.add(read)
        captureStatus.maxInFlight = Math.max(captureStatus.maxInFlight ?? 0, readbacks.current.size)
        if (batch) captureStatus.multiviewProbes++
        const result = performanceProfile.wait('probe reduction + asynchronous readback',performanceProfile.renders(sample.pass===1?'first-pass SH integration':'bounce replay + SH integration',()=>replayResult ?? batch?.read() ?? capture.integrator.read(gl, capture.target)))
        queue.current.shift(); face.current = 0
        read.promise = result.then(sh => {
          readbacks.current.delete(read); reading.current = readbacks.current.size > 0
          if (generation.current !== version || scene.userData.indirectLighting.state === 'fallback') return
          writeIndirectProbe(field, sample.probe!, sh)
          if(sample.pass===1&&'sky' in sh&&sh.sky){
            skySupported.current=true
            const sky=sh.sky as import('three').SphericalHarmonics3
            const skyField={...field,coefficients:skyCoefficients.current!,maps:[]}
            writeIndirectProbe(skyField,sample.probe!,sky)
          }
          if (sample.pass === 1) field.coefficients.forEach((data, colour) =>
            directCoefficients.current![colour].set(data.subarray(sample.probe! * field.coefficientCount, (sample.probe! + 1) * field.coefficientCount), sample.probe! * field.coefficientCount))
          else refinedProbes.current.add(sample.probe!)
          capturedProbes.current.add(sample.probe!)
          previewUpdated.current.add(sample.probe!)
          const status = scene.userData.indirectLighting
          status.roomMean[sample.region.id] = sh.coefficients[0].toArray().map(value => value * .886227)
          status.completed++; status.state = queue.current.length || readbacks.current.size || liveUpdates.current.changedDuringSweep ? 'refining' : 'ready'
          const passComplete = readbacks.current.size === 0 &&
            (!queue.current.length || queue.current[0].pass !== sample.pass || queue.current[0].reflection)
          if ((!passComplete || sample.pass === 1) && !previewRequest.current &&
            shouldPublishLivePreview(status.completed, lastPreview.current.completed, performance.now(), lastPreview.current.time,gpuPreview.current?300:2000,gpuPreview.current?4:16)) {
            const gpuDisplay = gpuPreview.current
            const request = {}, display = gpuDisplay?.field ?? previewField.current!
            previewRequest.current = request
            lastPreview.current = { completed: status.completed, time: performance.now() }
            const snapshot = indirectPreviewCoefficients(field, previewUpdated.current, sample.pass, baseline.current)
            if (sample.pass === 1) for (const index of refinedProbes.current) if (!previewUpdated.current.has(index))
              snapshot.coefficients.forEach((data, colour) => data.set(field.coefficients[colour].subarray(index * field.coefficientCount, (index + 1) * field.coefficientCount), index * field.coefficientCount))
            const publication = gpuDisplay ? (() => {
              gpuDisplay.seed(snapshot.coefficients, snapshot.coefficients, snapshot.positions)
              gpuDisplay.publish()
              return Promise.resolve(null)
            })() : client.preview(snapshot.coefficients, snapshot.positions)
            void publication.then(async data => {
              if (generation.current !== version || previewRequest.current !== request) return
              if (data) {
                display.volume.data=data.volume as typeof display.volume.data;display.floorLayer.data=data.floor as typeof display.floorLayer.data
                if(!await uploadDisplayVolume(display,()=>generation.current!==version||previewRequest.current!==request))return
              }
              markDisplayedLighting(daylight)
              displayField.current = display
              disposeUnusedPreviews()
              updateIndirectUniforms(uniforms, display); uniforms.hdGIUseVolume.value = 1
              const live = scene.userData.indirectLighting
              live.previewUpdates++; live.firstPreviewMs ??= performance.now() - live.bakeStartedAt
              live.lastPreviewCompleted = lastPreview.current.completed
            }).catch(error => {
              if (generation.current === version) console.warn('GI preview unavailable:', error)
            }).finally(() => { if (previewRequest.current === request) previewRequest.current = null; invalidate() })
          }
          if (passComplete) {
            void finishTransportPass(field,sample.pass,version)
          }
          invalidate()
        }).catch(error => {
          // Unsupported GPU readback keeps the conservative indoor fill usable.
          if (generation.current === version) {
            queue.current = []; face.current = 0; scene.userData.indirectLighting.state = 'fallback'
            console.warn('Indirect lighting capture unavailable:', error)
          }
        }).finally(() => {
          readbacks.current.delete(read); reading.current = readbacks.current.size > 0
          invalidate()
        })
      }
      invalidate()
    }
    captureNext()
    // Never queue another probe ahead of a newly requested display frame.
    while (!warming.current && faceBudget === 6 && face.current === 0 && queue.current.length &&
      !queue.current[0].reflection && readbacks.current.size < 4 && performance.now() < deadline &&
      [...readbacks.current].every(read => read.pass === queue.current[0].pass)) captureNext()
  }, 2)

  useEffect(() => () => { captureLights.forEach(light => light.dispose()) }, [captureLights])
  useLayoutEffect(() => () => {
    generation.current++
    gpuPreviewSetup.current = null; gpuPreview.current?.dispose(); gpuPreview.current = null
    previousGpuPreview.current?.dispose(); previousGpuPreview.current = null
    client.dispose(); performanceProfile.dispose(); skyEnvironment.dispose(); bakeTriangles.current?.dispose(); bakeTriangles.current = null
    captureScene.current?.dispose(); captureScene.current = null
    surfaceScene.current?.dispose(); surfaceScene.current = null
    surfaceCache.current?.dispose(); surfaceCache.current = null
    previousSurfaceCache.current?.dispose(); previousSurfaceCache.current = null
    capturePrograms.current.forEach(program => program.materials.forEach(material => material.dispose())); capturePrograms.current.clear()
    ownedFields.current.forEach(field => field.dispose()); ownedFields.current.clear()
    previewFields.current.clear()
    restorers.current.forEach(restore => restore()); restorers.current.clear()
    scene.userData.releaseRoomLightMaterials?.()
    // Keep the integration target alive until its asynchronous readback settles.
    const batch = multiview.current; multiview.current = null
    const disposeCaptures = () => {
      resources.diffuse.forEach(capture => { capture.target.dispose(); capture.integrator.dispose() })
      batch?.dispose()
    }
    if (readbacks.current.size) void Promise.allSettled([...readbacks.current].map(read => read.promise)).then(disposeCaptures)
    else disposeCaptures()
    resources.reflectionTarget.dispose(); reflectionClient.dispose(); restoreReflections()
    delete scene.userData.indirectLighting
    delete scene.userData.indirectReflectionPending
    delete scene.userData.indirectMaterialsReady
  }, [client, reflectionClient, resources, restoreReflections, scene, performanceProfile, skyEnvironment])
  const sunBounceIdentity = useMemo(()=>({}),[revision,settingsKey,lightKey,layoutKey,daylight])
  return <>
    {!suspendProduction&&(sunBounceStrength!==1||separateSun)&&<SunBounceExperiment strength={sunBounceStrength} separateSun={separateSun} cm={enabled&&diffuseEnabled?softFloorGICm:0} uniforms={uniforms} onStatus={onSunBounceStatus}
      snapshot={()=>({field:displayField.current,generation:generation.current,geometryKey:revision,
        identity:sunBounceIdentity,key:JSON.stringify([liveSunKey.current,liveUpdates.current.revision]),daylight:daylight&&enabled&&diffuseEnabled,
        ready:!blocked&&!liveEditPending?.()&&scene.userData.indirectLighting?.state==='ready'&&!pendingUpdate.current&&!preparing.current&&!volumePending.current&&!sceneUpdateRequested.current&&!liveUpdates.current.pending&&!queue.current.length&&!reading.current&&!floorPreparing.current})}
      prepare={async cancelled=>{
        const transport=surfaceCache.current,field=workField.current
        if(!preparedKey.current||!transport?.relighting||!surfaceSunEnabled.current){
          // A restored cache contains no capture atlas. Prepare the normal field
          // only after opting into the experiment, retaining its current display.
          separationBake.current=true;attemptedCache.current=cacheIdentity;requestSceneUpdate();return
        }
        separationBake.current=false
        separationPending.current=true
        const sourceGeneration=generation.current
        try{return await prepareSunOffField({field,transport,uniforms,client,lights:indirectSurfaceLights(captureLights,localLights),sun:sourceSun.current,
          gain:daylightBounceStrength,passes:bounceCount,cancelled,display:()=>displayField.current,upload:uploadDisplayVolume,
          restoreAllowed:()=>generation.current===sourceGeneration&&surfaceCache.current===transport,
          onPass:pass=>{if(scene.userData.sunBounceExperiment)scene.userData.sunBounceExperiment.passes=pass}})}
        finally{if(generation.current===sourceGeneration)separationPending.current=false;invalidate()}
      }}/>}
    <SoftFloorGI cm={enabled&&diffuseEnabled&&!suspendProduction?softFloorGICm:0} uniforms={uniforms} onStatus={onSoftFloorGIStatus}
      snapshot={()=>({field:displayField.current,generation:generation.current,geometryKey:revision,
        ready:!blocked&&!liveEditPending?.()&&scene.userData.indirectLighting?.state==='ready'&&!pendingUpdate.current&&!preparing.current&&!volumePending.current&&!sceneUpdateRequested.current})}/>
    <LightingDiagnostics uniforms={uniforms} snapshot={()=>({field:workField.current,display:displayField.current,generation:generation.current,ready:scene.userData.indirectLighting?.state==='ready'&&!pendingUpdate.current&&!volumePending.current,
      captured:capturedProbes.current,direct:directCoefficients.current,sky:skySupported.current?skyCoefficients.current:undefined})} buildSky={async cancelled=>{
      const field=workField.current,coefficients=skyCoefficients.current
      if(!coefficients)return
      // Restored GI has no live interpolation worker. Reproject its cached sky
      // coefficients in an inspection worker, preserving the saved layout and
      // mask exactly. This never places probes or restarts transport captures.
      const data=preparedKey.current?await client.volume(coefficients,field.positionData):await new Promise<{volume:Uint16Array;floor:Uint16Array}>((resolve,reject)=>{
        const worker=new Worker(new URL('../indirectLightingDiagnostic.worker.ts',import.meta.url),{type:'module'})
        const timer=setInterval(()=>{if(cancelled()){clearInterval(timer);worker.terminate();reject(new Error('Diagnostic projection cancelled'))}},100)
        const close=()=>{clearInterval(timer);worker.terminate()}
        worker.onmessage=({data})=>{close();if(data.ok)resolve(data);else reject(new Error(data.error))}
        worker.onerror=event=>{close();reject(new Error(event.message))}
        worker.postMessage({kind:'volume',field:serializeIndirectField(field),coefficients,geometry:snapshotIndirectGeometry(scene)})
      })
      if(cancelled())return
      const output=createIndirectBounceField(field)
      output.volume.data=data.volume as typeof output.volume.data;output.floorLayer.data=data.floor as typeof output.floorLayer.data
      if(!await uploadDisplayVolume(output,cancelled)){output.dispose();return}
      return {field:output,dispose:()=>output.dispose()}
    }}/>
    <FastGI floors={floors} revision={JSON.stringify([revision, layoutKey, lightKey, settingsKey])} enabled={enabled && !suspendProduction} blocked={blocked} featureEnabled={fastEnabled && shOrder === 1} keepFeature={modellingEnabled || modellingPrepared} fallbackToPreview={false} probesEnabled={diffuseEnabled} daylight={daylight} daylightBounceStrength={daylightBounceStrength} captureLights={captureLights} uniforms={uniforms} />
    <ModellingLighting floors={floors} revision={JSON.stringify([modellingRevision, layoutKey, lightKey, settingsKey])}
      enabled={enabled && modellingEnabled} blocked={modellingBlocked} liveEditPending={liveEditPending}
      onUnavailable={onModellingUnavailable}
      daylight={daylight} daylightBounceStrength={daylightBounceStrength}
      skyMode={cacheSettings?.skyMode} skyStrength={cacheSettings?.skyStrength}
      captureLights={captureLights} uniforms={uniforms} />
    {sixRay && enabled && diffuseEnabled && <SixRayLighting revision={sixRayRevision} layout={layoutKey}
      openings={sixRayOpenings} options={sixRay} blocked={sixRayBlocked} order={shOrder}
      daylight={daylight} gain={daylightBounceStrength} skyMode={cacheSettings?.skyMode ?? 'clear'}
      skyStrength={cacheSettings?.skyStrength ?? 1} lamps={captureLights} uniforms={uniforms} />}
    {showProbes && <IndirectLightingProbes snapshot={probeSnapshot} />}
    {inspectPoint && <IndirectLightingInspector enabled snapshot={() => ({ field: displayField.current, generation: generation.current,
      ready: scene.userData.indirectLighting?.state === 'ready' && !pendingUpdate.current && !preparing.current && !volumePending.current,
      direct: baseline.current?.direct, lights: localLights.map(light => ({ position: light.position, color: light.color })) })} />}
  </>
}

