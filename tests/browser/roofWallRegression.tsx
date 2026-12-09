import React, { startTransition, StrictMode, useState } from 'react'
import { createLocalLightControl } from '../../src/localLightControl'
import { wallSurfaceMeshes } from './wallSurfaceInspection.js'
import { createRoot } from 'react-dom/client'
import { _roots } from '@react-three/fiber'
import { DoubleSide, Mesh, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { ThreeDView } from '../../src/components/ThreeDView'
import { ContextPanel } from '../../src/components/ContextPanel'
import { roomViews } from './lumenRoomViews.mjs'
import redHouse from '../../red_house_3.json'
import redHouse4 from '../../red_house_4.json'
import redHouse5 from '../../red_house_5.json'
import roofTests from '../../roof_tests.json'
import roofTests1 from '../../roof_tests_1.json'
import roofTests2 from '../../roof_tests_2.json'
import roofTests3 from '../../roof_tests_3.json'
const springfield = new URLSearchParams(location.search).has('springfield')
  ? await (await fetch('/springfield_13.json')).json() : undefined
const springfield14 = new URLSearchParams(location.search).has('springfield-14')
  ? await (await fetch('/springfield_14.json')).json() : undefined
import colin from '../../colin_house_v2.json'
import loftTest from '../../loft_test.json'
import floorTest from '../../floor_test.json'
import roofClippingFixture from '../fixtures/roofClippingRegression.json'
import { RoofPitchFields } from '../../src/components/RoofPitchFields'
import '../../src/App.css'
import { loadPortalCatalog } from '../../src/portalCatalog'
import { registerRuntimeSurfaceMaterials, surfaceMaterialCatalog, surfaceMaterialsById } from '../../src/materials/materialCatalog'
import { modelsById, registerRuntimeModels, type ModelDefinition } from '../../src/models/modelLibrary'
import { normalizeFloor, syncWallOpenings } from '../../src/modelPlacement'
import { createDormerWindow, syncDormerWindows, updateDormerWindow } from '../../src/dormerWindows'
import { getSurfaceSelectionFloorId } from '../../src/surfaceSelection'
import type { FloorLevel, PlacedModel, SelectableSurface, SurfaceMaterialAssignment } from '../../src/types'
import type { PublishedHouse } from '../../src/viewer/viewerProject'

const noop = () => {}
const searchParams = new URLSearchParams(location.search)
if (searchParams.has('profileMaterialCost')) {
  const { installMainShaderFeatures } = await import('./rendererAuditFeatures.js')
  installMainShaderFeatures()
}
const kitchenCamera=new PerspectiveCamera();kitchenCamera.position.set(4.65,1.6,9.95);kitchenCamera.lookAt(2.1,1.25,4.95)
const kitchenCameraState={position:{x:kitchenCamera.position.x,y:kitchenCamera.position.y,z:kitchenCamera.position.z},quaternion:{x:kitchenCamera.quaternion.x,y:kitchenCamera.quaternion.y,z:kitchenCamera.quaternion.z,w:kitchenCamera.quaternion.w}}
const stairwellCamera=new PerspectiveCamera();stairwellCamera.position.set(4,4.25,15.8);stairwellCamera.lookAt(6.22,3.25,15.31785)
const stairwellCameraState={position:{x:stairwellCamera.position.x,y:stairwellCamera.position.y,z:stairwellCamera.position.z},quaternion:{x:stairwellCamera.quaternion.x,y:stairwellCamera.quaternion.y,z:stairwellCamera.quaternion.z,w:stairwellCamera.quaternion.w}}
const regressionSavedGI = (window as unknown as { regressionSavedGI?: PublishedHouse }).regressionSavedGI
const isSpringfield = searchParams.has('springfield')
const isRoofTests = searchParams.has('roof-tests')
const isRoofTests1 = searchParams.has('roof-tests-1')
const isRoofTests2 = searchParams.has('roof-tests-2')
const isRoofTests3 = searchParams.has('roof-tests-3')
const isRedHouseDoor = searchParams.has('red-house-door')
const isLoftTest = searchParams.has('loft-test')
const lightingRoom = searchParams.has('lighting-room')
const reviewPose=roomViews[searchParams.get('review-view') as keyof typeof roomViews]
const reviewCamera=reviewPose && {
  position:{x:reviewPose.position[0],y:reviewPose.position[1],z:reviewPose.position[2]},
  quaternion:{x:reviewPose.quaternion[0],y:reviewPose.quaternion[1],z:reviewPose.quaternion[2],w:reviewPose.quaternion[3]},
}
if (lightingRoom) {
  const style=document.createElement('style')
  style.textContent='#root,.editor-pane{height:100vh}'
  document.head.append(style)
}
const savedProject = lightingRoom ? await (await fetch('/lighting-test.json')).json() as typeof colin : searchParams.has('bedroom-daylight') ? await (await fetch(searchParams.has('bedroom-live')?'/tmp/bedroom-live-project.json':'/tmp/bedroom-daylight-project.json')).json() as typeof colin : searchParams.has('gi-l2-house') ? await (await fetch('/tmp/gi-l2-house-project.json')).json() as typeof colin : searchParams.has('artefact-audit') ? await (await fetch('/tmp/render-artefacts/project.json')).json() as typeof colin : searchParams.has('gi-test') ? await (await fetch('/gi-test.json')).json() as typeof colin : searchParams.has('new-test') ? await (await fetch('/new_test.json')).json() as typeof colin : searchParams.has('colin') ? colin : searchParams.has('roof-clipping') ? roofClippingFixture : searchParams.has('floor-test') ? floorTest : searchParams.has('loft-test') ? loftTest : searchParams.has('springfield-14') ? springfield14 : searchParams.has('red-house-5') ? redHouse5 : searchParams.has('red-house-4') ? redHouse4 : isRoofTests3 ? roofTests3 : isRoofTests2 ? roofTests2 : isRoofTests1 ? roofTests1 : isRoofTests ? roofTests : isSpringfield ? springfield : redHouse
if(searchParams.has('bedroom-daylight')){
  Object.assign(savedProject.sunPosition,{strength:1})
  Object.assign(savedProject.indirectLighting.settings,{skyStrength:Number(searchParams.get('skyStrength')??1)})
}
// Match the editor's load path: model definitions determine doorway reveals
// and therefore the solid boundaries used when closing roof junctions.
if ('modelDefinitions' in savedProject && Array.isArray(savedProject.modelDefinitions)) {
  registerRuntimeModels(savedProject.modelDefinitions as unknown as ModelDefinition[])
}
if (searchParams.has('materials')) {
  const catalog = await loadPortalCatalog()
  registerRuntimeSurfaceMaterials([...catalog.materials, ...('materialDefinitions' in savedProject && Array.isArray(savedProject.materialDefinitions) ? savedProject.materialDefinitions : [])])
  registerRuntimeModels(catalog.models)
}
if (!searchParams.has('materials') && 'materialDefinitions' in savedProject && Array.isArray(savedProject.materialDefinitions)) {
  registerRuntimeSurfaceMaterials(savedProject.materialDefinitions)
}
if (searchParams.has('published-materials')) {
  const snapshot = await (await fetch('/.viewer-data/public/house.json')).text()
  const house: PublishedHouse = JSON.parse(snapshot.replaceAll('./published-assets/', '/.viewer-data/public/published-assets/'))
  registerRuntimeSurfaceMaterials(house.materials)
  registerRuntimeModels(house.project.modelDefinitions ?? [])
}
const groundOnly = searchParams.has('ground')
const showPreview = searchParams.has('preview')
const lightingStartup = searchParams.has('lighting-startup')
const reflectionHandover = searchParams.has('reflection-handover')
if (reflectionHandover) registerRuntimeSurfaceMaterials([{
  id: 'reflection-handover', manufacturer: 'Regression', productName: 'Reflective wall', category: 'paint',
  pbr: { baseColor: '#c5b9a8', roughness: .3, metalness: 0, imageBasedLighting: true },
}])
const lightingStartupFloors: FloorLevel[] = [{ id: 'lighting-startup', name: 'Lighting startup', elevation: 0,
  roomHeight: 2.4, slabThickness: .2, rooms: [], roofs: [],
  walls: [
    { id: 'south', start: { x: 0, y: 0 }, end: { x: 8, y: 0 } },
    { id: 'east', start: { x: 8, y: 0 }, end: { x: 8, y: 4 } },
    { id: 'north', start: { x: 8, y: 4 }, end: { x: 0, y: 4 } },
    { id: 'west', start: { x: 0, y: 4 }, end: { x: 0, y: 0 } },
  ].map(wall => ({ ...wall, height: 2.4, thickness: .2, kind: 'external' as const, openings: [] })),
  models: [{ id: 'startup-light', modelId: 'point-light', position: { x: 2, y: 2 }, elevation: 1.8,
    rotation: 0, scale: 1, lightPower: 1000 }],
}]
if (lightingStartup && searchParams.has('bed-gi')) {
  lightingStartupFloors[0].models.push({ id: 'gi-bed', modelId: 'king-bed', position: { x: 4, y: 2 }, rotation: 0, scale: 1 })
}
if (lightingStartup && searchParams.has('many-lights')) {
  lightingStartupFloors[0].models = Array.from({ length: 26 }, (_, i) => ({
    id: `many-light-${i}`, modelId: i < 20 ? 'point-light' : 'spotlight',
    position: { x: (i % 2 ? 5 : 1) + (i % 3) * .7, y: .6 + (i % 5) * .65 },
    height: 1.8, rotation: 0, scale: 1, lightPower: 30, lightEnabled: true,
  }))
}
if (lightingStartup && searchParams.has('live-gi')) {
  lightingStartupFloors[0].walls.push({ id: 'sealed-partition', start: { x: 4, y: 0 }, end: { x: 4, y: 4 },
    height: 2.4, thickness: .2, kind: 'internal', openings: [] })
}
if (lightingStartup && searchParams.has('light-ranges')) {
  lightingStartupFloors[0].models[0].lightDistance = 24.5
  lightingStartupFloors[0].models.push({ id: 'range-spot', modelId: 'spotlight',
    position: { x: 6, y: 2 }, height: 1.8, elevation: 0, rotation: 0, scale: 1,
    lightDistance: 24.5, lightPower: 1000, lightSpread: 80 })
}
if (lightingStartup && searchParams.has('selection-shaders')) {
  lightingStartupFloors[0].models.push(...[
    { id: 'selection-window-1', modelId: 'window', position: { x: 2, y: 0 }, elevation: .8, wallAttachment: { wallId: 'south', offset: 2, side: 1 as const } },
    { id: 'selection-window-2', modelId: 'window', position: { x: 5, y: 0 }, elevation: .8, wallAttachment: { wallId: 'south', offset: 5, side: 1 as const } },
    { id: 'selection-door', modelId: 'interior-door-closed', position: { x: 6, y: 4 }, elevation: 0, wallAttachment: { wallId: 'north', offset: 2, side: 1 as const } },
  ].map(model => ({ ...model, rotation: 0, scale: 1 })))
}
if (lightingStartup && searchParams.has('phase5-edits')) {
  const ground = lightingStartupFloors[0]
  if (searchParams.has('phase5-partition')) ground.walls.push({
    id: 'phase5-partition', start: { x: 4, y: 0 }, end: { x: 4, y: 4 }, kind: 'internal',
    height: 2.4, thickness: .14, openings: [],
  })
  lightingStartupFloors.push({
    ...ground, id: 'phase5-upper', name: 'Upper storey', elevation: 2.6,
    walls: ground.walls.filter(wall => wall.kind === 'external').map(wall => ({ ...wall, id: 'upper-' + wall.id })),
    models: [],
  })
}
const sourceFloors = (lightingStartup ? lightingStartupFloors : groundOnly ? [savedProject.floors[0]] : savedProject.floors)
  .map(floor => normalizeFloor(floor as unknown as FloorLevel, modelsById))
if ((springfield14 || lightingRoom) && searchParams.has('daylight-only')) {
  for (const floor of sourceFloors) {
    for (const model of floor.models) model.lightEnabled = false
  }
}
const previewSource = sourceFloors[0].roofs?.[0]
const floors = showPreview && previewSource
  ? sourceFloors.map((floor, index) => index === 0 ? { ...floor, roofs: [] } : floor)
  : sourceFloors
// Isolated GI diagnostic fixture. The authored project file is never written.
if(searchParams.has('furniture-occlusion-removed'))for(const floor of floors)
  floor.models=floor.models.filter(model=>model.id!=='46781408-4e43-455d-971c-4d580142191c')
const furnitureDisplacement=Number(searchParams.get('furniture-occlusion-displacement')??0)
if(furnitureDisplacement)for(const floor of floors)floor.models=floor.models.map(model=>model.id==='46781408-4e43-455d-971c-4d580142191c'
  ?{...model,position:{...model.position,x:model.position.x-furnitureDisplacement}}:model)
// Door-confidence experiments change only the isolated in-memory fixture.
const confidencePose=searchParams.get('door-confidence-pose')
if(confidencePose==='moved'||confidencePose==='rotated')for(const floor of floors)
  floor.models=floor.models.map(model=>model.id!=='a05cbb5f-52ea-4231-94ef-19667bc1c609'?model:{...model,
    position:{...model.position,x:model.position.x-(confidencePose==='moved'?.4:0)},
    rotation:model.rotation+(confidencePose==='rotated'?Math.PI/6:0),wallAttachment:undefined})
const confidenceFreshCache=searchParams.has('door-confidence-fresh')
  ?{...savedProject.indirectLighting,projectKey:'diagnostic-force-fresh-door-confidence'}:undefined
function RegressionScene() {
  const [skyPreferences,setSkyPreferences]=useState((window as unknown as {regressionSkyPreferences?: React.ComponentProps<typeof ThreeDView>['ambientLighting']}).regressionSkyPreferences)
  if(searchParams.has('sky-preferences'))Object.assign(window,{regressionSkyPreferences:skyPreferences})
  const [lightingMode,setLightingMode]=useState<'preview'|'automatic'>(searchParams.has('preview-lighting')?'preview':'automatic')
  const [lightControl] = useState(createLocalLightControl)
  const [activeFloorId, setActiveFloorId] = useState(searchParams.has('upper-selection') ? floors[1].id : groundOnly || lightingStartup ? floors[0].id : savedProject.activeFloorId)
  const [sunPosition, setSunPosition] = useState(savedProject.sunPosition)
  const [sceneFloors, setSceneFloors] = useState(floors as unknown as FloorLevel[])
  const [selection, setSelection] = useState<string | null>(searchParams.has('bed-gi') ? 'gi-bed' : null)
  const [placementDefinition, setPlacementDefinition] = useState<ModelDefinition | null>(null)
  const [surfaceSelection, setSurfaceSelection] = useState<SelectableSurface | null>(null)
  const [assignments, setAssignments] = useState(reflectionHandover ? lightingStartupFloors[0].walls.map(wall => ({
    id: `reflection-${wall.id}`, materialId: 'reflection-handover',
    target: { type: 'wall-face' as const, wallId: wall.id, side: 'both' as const },
  })) : savedProject.surfaceAssignments as SurfaceMaterialAssignment[])
  Object.assign(window, {
    updateRegressionFloors: setSceneFloors,
    regressionSetLightingMode: setLightingMode,
    regressionTools: { Mesh, modelsById, syncWallOpenings, registerRuntimeSurfaceMaterials, surfaceMaterialsById },
    selectRegressionModel: setSelection,
    selectRegressionSurface: setSurfaceSelection,
    chooseRegressionOpening: (id: string | null) => setPlacementDefinition(id ? modelsById.get(id) ?? null : null),
    regressionSelectedModelId: selection,
    updateRegressionActiveFloor: setActiveFloorId,
    regressionActiveFloorId: activeFloorId,
    regressionFloors: sceneFloors,
    regressionSurface: surfaceSelection,
    regressionAssignments: assignments,
    updateRegressionAssignments: setAssignments,
    regressionSunPosition: sunPosition,
    updateRegressionSunPosition: setSunPosition,
    regressionMoveWindow: (delta: number) => setSceneFloors(current => {
      const owner = current.find(floor => floor.models.some(model => /window/i.test(model.modelId) && model.wallAttachment))
      const model = owner?.models.find(model => /window/i.test(model.modelId) && model.wallAttachment)
      const wall = owner?.walls.find(wall => wall.id === model?.wallAttachment?.wallId)
      if (!owner || !model?.wallAttachment || !wall) throw new Error('No attached window in fixture')
      const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y)
      return current.map(floor => floor !== owner ? floor : syncWallOpenings({ ...floor,
        models: floor.models.map(candidate => candidate !== model ? candidate : { ...model,
          position: { x: model.position.x + delta * (wall.end.x - wall.start.x) / length,
            y: model.position.y + delta * (wall.end.y - wall.start.y) / length },
          wallAttachment: { ...model.wallAttachment!, offset: model.wallAttachment!.offset + delta },
        }),
      }, modelsById))
    }),
  })
  const selectedModel = sceneFloors.flatMap(floor => floor.models).find(model => model.id === selection)
  const selectedDefinition = selectedModel ? modelsById.get(selectedModel.modelId) : undefined
  const commitModel = (id: string, updates: Partial<PlacedModel>) => setSceneFloors(current => current.map(floor => syncWallOpenings(syncDormerWindows({
    ...floor, models: floor.models.map(model => model.id === id
      ? model.dormerAttachment ? updateDormerWindow(floor, model, updates, modelsById) : { ...model, ...updates } : model),
  }, modelsById), modelsById)))
  const updateModel = (id: string, updates: Partial<PlacedModel>) => {
    if (typeof updates.lightEnabled === 'boolean') {
      lightControl.setEnabled(id, updates.lightEnabled)
      startTransition(() => commitModel(id, updates))
    } else commitModel(id, updates)
  }
  return <>
  {searchParams.has('roof-clipping') ? <div style={{ position: 'absolute', zIndex: 10, top: 80, left: 10 }}>
    <RoofPitchFields roof={sceneFloors[0].roofs![1]} onChange={updates => setSceneFloors(current => current.map((floor, index) => index === 0
      ? { ...floor, roofs: floor.roofs!.map((roof, roofIndex) => roofIndex === 1 ? { ...roof, ...updates } : roof) } : floor))} />
  </div> : null}
  {searchParams.has('dormer-materials') ? <ContextPanel
    activeFloor={sceneFloors.find(floor => floor.id === activeFloorId)!} floors={sceneFloors}
    selectedModel={selectedModel && selectedDefinition ? { model: selectedModel, definition: selectedDefinition } : null}
    selectedRoom={null} selectedSurface={null} selectedWall={undefined} canVaultRoom={false}
    surfaceAssignments={assignments} surfaceMaterials={surfaceMaterialCatalog}
    onDeleteModel={id => { setSceneFloors(current => current.map(floor => syncDormerWindows({ ...floor,
      models: floor.models.filter(model => model.id !== id && model.dormerAttachment?.dormerId !== id) }, modelsById))); setSelection(null) }}
    onAddDormerWindow={(id, modelId) => {
      const childId = crypto.randomUUID()
      setSceneFloors(current => current.map(floor => {
        const child = createDormerWindow(floor, id, modelId, childId, modelsById)
        return child ? syncDormerWindows({ ...floor, models: [...floor.models, child] }, modelsById) : floor
      }))
      setSelection(childId)
    }}
    onSelectDormerWindow={setSelection}
    onRenameRoom={noop} onUpdateRoomCeilingMode={noop} onUpdateModel={updateModel} onUpdateWall={noop}
  /> : null}
  <ThreeDView
  {...((springfield14 || lightingRoom) && searchParams.has('daylight-only') ? {ambientLighting:{daylight:true,ambientTerm:0,nightAmbientTerm:0}} : {})}
  {...(searchParams.has('sky-preferences')?{ambientLighting:skyPreferences,onAmbientLightingChange:setSkyPreferences}:{})}
  lightingUpdateMode={lightingMode}
  lightControl={lightControl}
  placementModel={placementDefinition} onPlaceModel={noop} onCancelModelPlacement={() => setPlacementDefinition(null)}
  roofPlacementPreview={showPreview && previewSource ? {
    floorId: sourceFloors[0].id,
    roof: { ...previewSource, id: '__roof-placement-preview__' },
  } : null}
  activeFloorId={activeFloorId} floors={sceneFloors}
  cameraRestoreRevision={1} cameraViewState={reviewCamera??(searchParams.has('stairwell-diagnostics')?stairwellCameraState:searchParams.has('kitchen-diagnostics')?kitchenCameraState:savedProject.threeDView.camera)}
  isEngineConsoleOpen={false} lightDirection={sunPosition}
  modelAssetVersion={1} onCameraViewStateChange={noop} onClearSelection={() => { setSelection(null); setSurfaceSelection(null) }}
  onEngineConsoleOpenChange={noop} onLightDirectionChange={position => {
    const counters = window as unknown as { regressionSunCommits?: number }
    counters.regressionSunCommits = (counters.regressionSunCommits ?? 0) + 1
    setSunPosition(position)
  }}
  onSelectFloor={noop} onSelectModel={(modelId, floorId) => { setActiveFloorId(floorId); setSelection(modelId) }} onSelectRoof={(roofId, floorId) => setSurfaceSelection({ type: 'roof', roofId, floorId })} onSelectSurface={surface => {
    setActiveFloorId(getSurfaceSelectionFloorId(surface, activeFloorId, sceneFloors))
    const next = searchParams.has('toggle-selection') && JSON.stringify(surfaceSelection) === JSON.stringify(surface) ? null : surface
    const metrics = window as unknown as { regressionSurfaceChanges?: (SelectableSurface | null)[] }
    ;(metrics.regressionSurfaceChanges ??= []).push(next)
    setSurfaceSelection(next)
  }}
  savedIndirectLighting={confidenceFreshCache ?? (searchParams.has('new-test') || searchParams.has('saved-colin') ? savedProject.indirectLighting : searchParams.has('saved-gi') ? regressionSavedGI?.project.indirectLighting : undefined)}
  onUpdateModel={updateModel} selectedModelId={selection} selectedRoofId={null}
  selectedSurface={surfaceSelection} selectedWallId={null} sceneRevision={1} showAllFloors={!searchParams.has('edit-floor')}
  surfaceAssignments={assignments}
/></>
}
createRoot(document.getElementById('root')!).render(searchParams.has('strict') ? <StrictMode><RegressionScene /></StrictMode> : <RegressionScene />)

// Expose camera controls for repeatable inspection from both roof ends.
Object.assign(window, { roofWallScene: () => [..._roots.values()][0]?.store.getState() })
if(reviewPose){
  const setFieldOfView=()=>{
    const root=[..._roots.values()][0]?.store.getState()
    if(root?.scene.userData.progressiveStartup?.phase!=='full' || !(root.camera instanceof PerspectiveCamera)){
      requestAnimationFrame(setFieldOfView);return
    }
    root.camera.fov=reviewPose.fov;root.camera.updateProjectionMatrix();root.invalidate()
  }
  requestAnimationFrame(setFieldOfView)
}
Object.assign(window, { regressionPickTargets: () => {
  const root = [..._roots.values()][0]?.fiber.current
  const visit = (node: typeof root): unknown => {
    if (!node) return undefined
    if (node.memoizedProps?.pickTargetsRef) return node.memoizedProps.pickTargetsRef.current
    return visit(node.child) ?? visit(node.sibling)
  }
  return visit(root)
} })

setTimeout(() => {
  const state = [..._roots.values()][0]?.store.getState()
  const boundaries: Array<{ role: string; roofId: string; minX: number; maxX: number }> = []
  state?.scene.traverse((object) => {
    if (!(object instanceof Mesh) || !['roof-top', 'roof-shell', 'roof-eaves'].includes(object.userData.houseDesignerRole)) return
    const positions = object.geometry.getAttribute('position')
    let minX = Infinity
    let maxX = -Infinity
    for (let i = 0; i < positions.count; i++) {
      const world = object.localToWorld(new Vector3().fromBufferAttribute(positions, i))
      minX = Math.min(minX, world.x)
      maxX = Math.max(maxX, world.x)
    }
    boundaries.push({ role: object.userData.houseDesignerRole, roofId: object.userData.roofId, minX, maxX })
  })
  const infillMeshes: Mesh[] = state ? wallSurfaceMeshes(state.scene) : []
  const wallSolidShadows = (() => {
    const walls: Mesh[] = []
    state?.scene.traverse(object => {
      if (object instanceof Mesh && object.userData.houseDesignerRole === 'wall-engine-render') walls.push(object)
    })
    return walls.length > 0 && walls.every(mesh =>
      (Array.isArray(mesh.material) ? mesh.material : [mesh.material])
        .every(material => material.shadowSide === DoubleSide))
  })()
  const gableFilled = new Raycaster(new Vector3(16, 5.8, 7.3), new Vector3(-1, 0, 0))
    .intersectObjects(infillMeshes, false).some((hit) => hit.point.x > 14.8 && hit.point.x < 15)
  const springfieldGable = boundaries.filter(({ roofId }) => roofId === '03233f9a-f497-49c7-ac08-cc12e288c142')
  const leanToId = '50d9f27a-ff90-4121-88dc-08d2bbb09e32'
  const leanToTop = boundaries.find(({ roofId, role }) => roofId === leanToId && role === 'roof-top')
  const leanToMeetsFacade = !!leanToTop && Math.abs(leanToTop.maxX - 5.359627581803311) < 1e-5
  const leanToInfill = infillMeshes.filter((mesh) => mesh.userData.roofId === leanToId)
  const leanToInfillBounded = leanToInfill.length > 0 && leanToInfill.every((mesh) => {
    const positions = mesh.geometry.getAttribute('position')
    for (let i = 0; i < positions.count; i++) {
      if (mesh.localToWorld(new Vector3().fromBufferAttribute(positions, i)).y > 3.5) return false
    }
    return true
  })
  const roofTests2JoinedTop = (() => {
    let extended = false
    state?.scene.traverse(object => {
      if (!(object instanceof Mesh) || object.userData.houseDesignerRole !== 'roof-top' ||
        object.userData.roofId !== '5ce7ce3c-c5d2-4a22-8032-bed5d337e865') return
      const positions = object.geometry.getAttribute('position')
      for (let i = 0; i < positions.count; i++) {
        if (positions.getZ(i) < -2.8) extended = true
      }
    })
    return extended
  })()
  const roofTests2CeilingShadows = (() => {
    const blockers: Mesh[] = []
    state?.scene.traverse(object => {
      if (object instanceof Mesh && object.userData.houseDesignerRole === 'room-ceiling-shadow-blocker') {
        blockers.push(object)
      }
    })
    return blockers.some(mesh => mesh.castShadow && !mesh.visible) &&
      new Raycaster(new Vector3(2.4, 4, 5.4), new Vector3(0, -1, 0))
        .intersectObjects(blockers, false).some(hit => Math.abs(hit.point.y - 2.38) < 0.01)
  })()
  const roofTests3EavesClipped = (() => {
    const maximumX = new Map([
      ['a5d8e966-ed6d-44eb-8147-4d4c9f635b36', 1.4],
      ['8d8264dd-442f-4b50-9c52-ce770459687c', 4.82],
      ['55806fea-ee63-48a9-a0b2-90da668991f8', 8.87],
    ])
    const seen = new Set<string>()
    let clipped = true
    state?.scene.traverse(object => {
      if (!(object instanceof Mesh) || object.userData.houseDesignerRole !== 'roof-eaves' ||
        !maximumX.has(object.userData.roofId)) return
      seen.add(object.userData.roofId)
      const positions = object.geometry.getAttribute('position')
      for (let i = 0; i < positions.count; i++) {
        if (object.localToWorld(new Vector3().fromBufferAttribute(positions, i)).x > maximumX.get(object.userData.roofId)! + 1e-4) clipped = false
      }
    })
    return clipped && seen.size === maximumX.size
  })()
  const roofTests3FacadeBands = (() => {
    const walls: Mesh[] = []
    state?.scene.traverse(object => {
      if (object instanceof Mesh && object.userData.houseDesignerRole === 'wall-engine-render') walls.push(object)
    })
    return [4.7, 7.95].every(y => new Raycaster(new Vector3(3, y, 12), new Vector3(0, 0, -1))
      .intersectObjects(walls, false).some(hit => Math.abs(hit.point.z - 5.561111111) < 0.002))
  })()
  // The crossing roof in roof_tests_1 has only a partial supporting wall at
  // this end. Its gable must still close the opening above the other roof.
  // Below the adjoining roof this end is an open attic connection. Only the
  // exposed tip above that roof should be closed by an automatic gable.
  const gableTarget = new Vector3(4.312, 4.7, 5.85)
  const roofTestsGableHit = state ? new Raycaster(
    state.camera.position.clone(),
    gableTarget.sub(state.camera.position).normalize(),
  ).intersectObjects(infillMeshes, false)
    .some(hit => hit.object.userData.roofId === 'f6df8580-9ce1-48ce-88b4-3d2e03d357cc' &&
      Math.abs(hit.point.x - 4.312) < 0.02 && hit.point.y > 4.1) : false
  const roofTestsAtticOpen = !new Raycaster(new Vector3(5, 4.25, 5.85), new Vector3(-1, 0, 0))
    .intersectObjects(infillMeshes, false).some(hit => hit.point.x > 4 && hit.point.x < 4.4)
  const doorHeight = 3.7
  const doorDepth = 5.24313
  const nearDoorGable = new Raycaster(
    new Vector3(2, doorHeight, doorDepth), new Vector3(-1, 0, 0),
  ).intersectObjects(infillMeshes, false).some(hit =>
    hit.object.userData.roofId === 'b490e12e-e2cc-4509-801c-33d0e68a1aa2' &&
    hit.point.x > 1 && hit.point.x < 1.2)
  const nearDoorLooseStrip = infillMeshes.some(mesh => {
    if (mesh.userData.roofId !== 'b490e12e-e2cc-4509-801c-33d0e68a1aa2' ||
      mesh.userData.wallId !== '4046e47d-aaec-4ec1-a7f4-c63f146eeea2') return false
    const positions = mesh.geometry.getAttribute('position')
    for (let i = 0; i < positions.count; i++) {
      if (positions.getY(i) < 5) return true
    }
    return false
  })
  const farGable = new Raycaster(
    new Vector3(7, 5.7, 4.7), new Vector3(-1, 0, 0),
  ).intersectObjects(infillMeshes, false).some(hit =>
    hit.object.userData.roofId === 'b490e12e-e2cc-4509-801c-33d0e68a1aa2' &&
    hit.point.x > 5.8 && hit.point.x < 6)
  const passed = isSpringfield
    ? springfieldGable.length === 3 && springfieldGable.every(({ minX }) => minX < 5.36) && gableFilled && leanToMeetsFacade && leanToInfillBounded
    : isLoftTest ? wallSolidShadows
    : isRoofTests3 ? roofTests3EavesClipped && roofTests3FacadeBands
    : isRoofTests2 ? roofTests2JoinedTop && roofTests2CeilingShadows
    : isRoofTests1 ? roofTestsGableHit && roofTestsAtticOpen
    : isRedHouseDoor ? !nearDoorGable && !nearDoorLooseStrip && farGable
    : boundaries.length === 3 && boundaries.every(({ minX }) => Math.abs(minX - 1.35) < 1e-5)
  document.documentElement.dataset.regression = passed ? 'passed' : 'failed'
  Object.assign(window, { roofWallRegression: { passed, groundOnly, isSpringfield, gableFilled,
    roofTests2JoinedTop, roofTests2CeilingShadows, roofTests3EavesClipped, roofTests3FacadeBands,
    roofTestsGableHit, roofTestsAtticOpen, nearDoorGable, nearDoorLooseStrip, farGable,
    leanToMeetsFacade, leanToInfillBounded, wallSolidShadows, boundaries } })
}, 12000)
