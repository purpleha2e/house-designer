import {
  ACESFilmicToneMapping, AmbientLight, Box3, Color, ColorManagement, DirectionalLight, DoubleSide, HemisphereLight, InstancedMesh,
  Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshPhysicalNodeMaterial, MeshStandardMaterial,
  MeshStandardNodeMaterial, NoToneMapping, Path, PerspectiveCamera, PointLight, RenderPipeline, RGBAFormat, Scene, Shape, ShapeGeometry, Source, SpotLight,
  TangentSpaceNormalMap, UnsignedByteType, Vector3, WebGPURenderer,
} from 'three-vxgi/webgpu'
import {
  attribute, context, diffuseColor, dot, float, Fn, getViewPosition, mat3, materialNormal, materialReference, mix, mrt, output,
  negateOnBackSide, normalView, normalViewGeometry, normalWorldGeometry, packNormalToRGB, pass, positionView,
  positionLocal, positionWorld, sample, screenUV, uniform, unpackRGBToNormal, uv, vec2, vec3, vec4, velocity,
} from 'three-vxgi/tsl'
import { vxgi } from 'three-vxgi/addons/lighting/vxgi/VXGINode.js'
import { ssao } from 'three-vxgi/addons/tsl/display/SSAONode.js'
import { traa } from 'three-vxgi/addons/tsl/display/TRAANode.js'
import { isBatchedModelSource } from './importedModelBatching'
import { isLightingGlazing } from './lightingVisibility'
import { DESIGN_CONTACT_AO_RADIUS, DESIGN_CONTACT_AO_STRENGTH, ROOM_SURFACE_SHADE_STRENGTH } from './materials/roomWallShading'
import { retainResource } from './retainedViewportScene'
import { isSelectionDecoration } from './shaderWarmup'
import { runViewportTask } from './viewportScheduling'
import { hasViewportSurfaceVisibility } from './viewportSurfaceVisibility'
import { subtractPlanCutouts } from './planarCutouts'
import { createViewportModelTransforms } from './viewportModelTransforms'
import { createLiveVoxelGeometry } from './liveVoxelGeometry'
import { daylightSkyBase } from './daylightSky'
import { setLiveShadowFilter } from './liveShadowFilter'
import { sunShadowFilter } from './vxgiSunShadow'
import { createLiveLightRegions } from './liveLightRegions'
import { createSelectionOverlay } from '../packages/ray-preview/selectionOverlay.js'

// Layer zero contains the geometry used to size and build the voxel grid.
const displayLayer = 1
const groundBounceLayer = 2
const previewTextureLimit = 2048
const previewTexturePixels = 32 * 1024 ** 2
const roomShadowMapSize = 512
const roomShadowNormalBias = .02
// VXGI injects up to eight lights. Reserve one shadowed slot for the sun.
const roomShadowLimit = 7

// Upsample indirect light only from pixels on the same side of a depth or
// normal discontinuity. A bright window must not soften a dark wall outline.
function upsampleLiveBounce(gi, depth, normal, camera) {
  const projectionInverse = uniform(camera.projectionMatrixInverse)
  const viewPoint = coords => getViewPosition(coords,depth.sample(coords).r,projectionInverse)
  return Fn(() => {
    const resolution = gi._resolution
    const grid = screenUV.mul(resolution).sub(.5).toConst()
    const nearest = grid.add(.5).floor().toConst()
    const delta = grid.sub(nearest).toConst()
    const centre = viewPoint(screenUV).toConst()
    const n = normal.sample(screenUV).normalize().toConst()
    const sum = vec3(0).toVar(), weight = float(0).toVar()
    // A quadratic B-spline smooths the sparse cone samples within one
    // surface. The depth and geometric-normal weights protect silhouettes.
    const axisWeight = (distance, offset) => offset === 0 ? float(.75).sub(distance.mul(distance))
      : distance.mul(offset).add(.5).pow2().mul(.5)
    for (const y of [-1,0,1]) for (const x of [-1,0,1]) {
      const coords = nearest.add(vec2(x+.5,y+.5)).div(resolution).toConst()
      // Points on a grazing ceiling can differ substantially in depth while
      // lying on the same plane. Measure perpendicular to that plane.
      const separation = viewPoint(coords).sub(centre).dot(n).abs()
      const match = n.dot(normal.sample(coords).normalize()).smoothstep(.72,.97)
      const w = axisWeight(delta.x,x).mul(axisWeight(delta.y,y))
        .mul(match).mul(separation.div(centre.z.abs().mul(.002).add(.015)).negate().exp()).toConst()
      sum.addAssign(gi.getGINode().sample(coords).rgb.mul(w))
      weight.addAssign(w)
    }
    return sum.div(weight.max(.001))
  })()
}

// Match the WebGL finish when no vertex tangents are present. The normal
// texture is sampled in its transformed UVs, so the tangent frame must use them too.
const transformedNormal = Fn(builder => {
  if (builder.hasGeometryAttribute('tangent')) return materialNormal
  const map = materialReference('normalMap', 'texture')
  const coordinates = uv(builder.material.normalMap.channel)
  const matrix = materialReference('normalMap.matrix', 'mat3')
  const transformedUv = matrix.mul(vec3(coordinates, 1)).xy
  const dx = transformedUv.dFdx(), dy = transformedUv.dFdy()
  const perpendicularX = positionView.dFdy().cross(normalView)
  const perpendicularY = normalView.cross(positionView.dFdx())
  const tangent = perpendicularX.mul(dx.x).add(perpendicularY.mul(dy.x))
  const bitangent = perpendicularX.mul(dx.y).add(perpendicularY.mul(dy.y))
  const lengthSquared = tangent.dot(tangent).max(bitangent.dot(bitangent))
  const scale = lengthSquared.equal(0).select(0, lengthSquared.inverseSqrt())
  const normal = map.xyz.mul(2).sub(1)
  let strength = materialReference('normalScale', 'vec2')
  if (builder.isFlatShading()) strength = negateOnBackSide(strength)
  return mat3(tangent.mul(scale), bitangent.mul(scale), normalView).mul(vec3(normal.xy.mul(strength), normal.z)).normalize()
})()

function copyPbrMaterial(material) {
  const normalMap = material.normalMap
  const needsTransformedNormal = material.normalMapType === TangentSpaceNormalMap && normalMap?.format === RGBAFormat &&
    (normalMap.rotation !== 0 || normalMap.repeat.x !== normalMap.repeat.y || normalMap.repeat.x < 0 || normalMap.channel !== 0)
  if (!needsTransformedNormal) {
    return (material.isMeshPhysicalMaterial ? new MeshPhysicalMaterial() : new MeshStandardMaterial()).copy(material)
  }
  const copy = (material.isMeshPhysicalMaterial ? new MeshPhysicalNodeMaterial() : new MeshStandardNodeMaterial()).copy(material)
  copy.normalNode = transformedNormal
  return copy
}

function includeObject(object, shadowOnly) {
  for (let current = shadowOnly ? object.parent : object; current; current = current.parent) {
    if (!current.visible && !isBatchedModelSource(current) && !hasViewportSurfaceVisibility(current)) return false
    if (current.userData.houseDesignerRole === 'lower-floor-reference') return false
  }
  return !isSelectionDecoration(object)
}

function scalableImage(texture) {
  if (!texture?.isTexture || texture.isDataTexture || texture.isRenderTargetTexture ||
      texture.isCompressedTexture || texture.isCubeTexture || texture.isVideoTexture || texture.mipmaps.length) return
  const image = texture.image
  const width = image?.naturalWidth ?? image?.width ?? 0
  const height = image?.naturalHeight ?? image?.height ?? 0
  if (width && height) return { image, width, height }
}

function groundBounceGeometry(ground, buildingBounds, cutouts) {
  const site = new Box3().setFromObject(ground)
  const bounds = buildingBounds.clone().expandByScalar(2).intersect(site)
  if (bounds.isEmpty()) return
  const { min, max } = bounds
  const outline = [{ x: min.x, y: min.z }, { x: max.x, y: min.z },
    { x: max.x, y: max.z }, { x: min.x, y: max.z }]
  const shapes = subtractPlanCutouts(outline, cutouts).map(footprint => {
    const shape = new Shape(footprint.outline.map(point => ({ x: point.x, y: -point.y })))
    shape.holes = footprint.holes.map(hole => new Path(hole.map(point => ({ x: point.x, y: -point.y }))))
    return shape
  })
  return shapes.length ? new ShapeGeometry(shapes) : undefined
}

function createPreviewScene(source, roomLightShadowsEnabled, live) {
  const scene = new Scene()
  const materials = new Map(), resources = new Map(), instances = []
  const mipmappedTextures = new Map()
  let textureScale = 1
  const lightPairs = []
  const bounds = new Box3()
  const transforms = createViewportModelTransforms(source)
  const dynamic = live ? createLiveVoxelGeometry() : null
  let ground, groundBounce
  const sunShadowNormalBias = uniform(0)
  const skyPower = uniform(new Vector3())
  const sky = new Vector3()
  // The editor hides these shaped ceiling lids from view, but their coverage
  // must survive in both the sun shadow map and the voxel occlusion grid.
  const ceilingBlocker = new MeshBasicMaterial({
    color: 0x000000, colorWrite: false, depthWrite: false, side: DoubleSide, shadowSide: DoubleSide,
  })
  scene.background = new Color(0xbacada)
  const ambient = new AmbientLight(0xffffff, live ? 0 : 0.17)
  const overcastSky = new HemisphereLight(0xffffff, 0x777777, 0)
  scene.add(ambient, overcastSky)
  const retain = resource => {
    if (!resources.has(resource)) resources.set(resource, retainResource(resource))
  }
  const materialFor = material => {
    if (materials.has(material)) return materials.get(material)
    let copy
    if (material.isMeshStandardMaterial) copy = copyPbrMaterial(material)
    else if (material.isMeshBasicMaterial) copy = new MeshBasicMaterial().copy(material)
    else return undefined
    // The preview uses native WebGPU materials. Clear glazing passes sunlight.
    if (isLightingGlazing(material)) {
      if (material.isMeshPhysicalMaterial) copy.transmission = 0
      copy.transparent = true
      copy.opacity = Math.min(copy.opacity, 0.22)
      copy.depthWrite = false
    } else if (hasViewportSurfaceVisibility(material)) {
      copy.visible = true
    }
    for (const [slot, texture] of Object.entries(copy)) {
      if (!texture?.isTexture) continue
      retain(texture)
      if (texture.isRenderTargetTexture || texture.isCompressedTexture || texture.isCubeTexture ||
          texture.isVideoTexture || texture.mipmaps.length > 0) continue
      const size = scalableImage(texture)
      const scale = size ? Math.min(textureScale, previewTextureLimit / Math.max(size.width, size.height)) : 1
      const needsMipmaps = texture.generateMipmaps && texture.mipmapsAutoUpdate === undefined
      if (scale >= 1 && !needsMipmaps) continue
      let previewTexture = mipmappedTextures.get(texture)
      if (!previewTexture) {
        previewTexture = texture.clone()
        // The editor uses r185 textures. r187 needs this flag to generate mip levels.
        if (needsMipmaps) previewTexture.mipmapsAutoUpdate = true
        if (size && scale < 1) {
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(size.width * scale))
          canvas.height = Math.max(1, Math.round(size.height * scale))
          const context = canvas.getContext('2d')
          // Some renderer-provided image types cannot be drawn into a canvas.
          try {
            if (context) {
              context.drawImage(size.image, 0, 0, canvas.width, canvas.height)
              previewTexture.source = new Source(canvas)
              previewTexture.needsUpdate = true
            }
          } catch { /* Use the original image for this texture. */ }
        }
        mipmappedTextures.set(texture, previewTexture)
      }
      copy[slot] = previewTexture
    }
    materials.set(material, copy)
    return copy
  }
  function* prepare() {
    source.updateMatrixWorld(true)
    const objects = []
    source.traverse(object => objects.push(object))
    // Both renderers coexist in the editor. Bound the second GPU copy on
    // heavily textured projects, before WebGPU allocates the mip chains.
    const textures = new Set()
    let pixels = 0
    for (const object of objects) {
      yield
      if (!object.isMesh || object.isBatchedMesh || object.isSkinnedMesh || !includeObject(object, false) ||
          object.userData.houseDesignerRole === 'skybox') continue
      for (const material of [object.material].flat()) {
        for (const texture of Object.values(material)) {
          if (textures.has(texture)) continue
          const size = scalableImage(texture)
          if (!size) continue
          textures.add(texture)
          pixels += size.width * size.height
        }
      }
    }
    if (pixels > previewTexturePixels) textureScale = Math.sqrt(previewTexturePixels / pixels)
    for (const object of objects) {
      yield
      const role = object.userData.houseDesignerRole
      const shadowOnly = object.castShadow && (object.userData.houseDesignerSunShadowBlocker === true || role === 'slab-shadow-cap')
      if (!includeObject(object, shadowOnly)) continue
      if (role === 'sun-light' || object.isPointLight || object.isSpotLight) {
        const light = role === 'sun-light' ? new DirectionalLight() : object.isSpotLight ? new SpotLight() : new PointLight()
        light.shadow.autoUpdate = false
        if (light.isDirectionalLight) {
          light.shadow.camera.copy(object.shadow.camera)
          light.shadow.mapSize.copy(object.shadow.mapSize).min({ x: 2048, y: 2048 })
          // Apply the bias with the geometric surface normal in the colour pass.
          sunShadowNormalBias.value = object.shadow.normalBias
          if (!live) light.shadow.filterNode = sunShadowFilter
        } else {
          // The editor shadows room lights with a WebGL atlas. The WebGPU
          // preview needs its own maps so walls and floors block those lights.
          light.shadow.camera.near = object.shadow.camera.near
          light.shadow.camera.updateProjectionMatrix()
          light.shadow.mapSize.set(roomShadowMapSize, roomShadowMapSize)
          light.shadow.bias = object.shadow.bias
          // The smaller room shadow maps need extra receiver clearance at
          // grazing angles. Keep this offset local to the lamp shadows.
          light.shadow.normalBias = Math.max(object.shadow.normalBias, roomShadowNormalBias)
        }
        scene.add(light)
        if (light.target) scene.add(light.target)
        lightPairs.push({ source: object, light, aperture: live ? setLiveShadowFilter(light) : undefined })
        continue
      }
      if (!object.isMesh || object.isBatchedMesh || object.isSkinnedMesh || !object.geometry.attributes.position) continue
      if (role === 'skybox') continue
      let model
      if (live) {
        let duplicate = false
        for (let p = object; p; p = p.parent) {
          if (p.userData.houseDesignerRole === 'model-batches' || p.userData.indirectLightModel) duplicate = true
          if (p.name.startsWith('model-transform-')) model = p
        }
        if (duplicate) continue
      }
      const originals = Array.isArray(object.material) ? object.material : [object.material]
      // Invisible picking planes still participate in editor raycasts. Their
      // normals/albedo must never replace the painted ceiling in the MRT.
      if (live && !shadowOnly && originals.every(material => material.transparent && material.opacity === 0)) continue
      const copies = shadowOnly ? originals.map(() => ceilingBlocker) : originals.map(materialFor)
      if (copies.some(copy => !copy) || (!shadowOnly && !copies.some(copy => copy.visible && copy.colorWrite))) continue
      retain(object.geometry)
      const material = Array.isArray(object.material) ? copies : copies[0]
      const mesh = object.isInstancedMesh
        ? new InstancedMesh(object.geometry, material, object.count)
        : new Mesh(object.geometry, material)
      if (mesh.isInstancedMesh) {
        mesh.instanceMatrix = object.instanceMatrix.clone()
        mesh.instanceColor = object.instanceColor?.clone() ?? null
        instances.push(mesh)
      }
      mesh.matrixAutoUpdate = false
      mesh.matrix.copy(object.matrixWorld)
      mesh.matrixWorld.copy(object.matrixWorld)
      // The copied local matrix does not dirty matrixWorld in Three r187.
      // Bounds and the outdoor ground footprint are read before the first draw.
      mesh.matrixWorldNeedsUpdate = true
      mesh.renderOrder = object.renderOrder
      const glazing = originals.some(isLightingGlazing)
      if (model) {
        transforms.bind(object, mesh)
        if (!model.userData.exteriorSkyReceiver && !model.userData.modellingArchitectureContainer &&
            !mesh.isInstancedMesh && !shadowOnly && !glazing) {
          mesh.layers.set(displayLayer)
          dynamic.add(mesh, copies[0])
          bounds.expandByObject(mesh)
        }
      }
      // This lid uses the exact room-ceiling footprint. Keep it in the sun
      // shadow pass, but let the painted surface represent it in the voxels.
      // Otherwise one voxel can choose the invisible black lid as its finish.
      if (role === 'room-ceiling-shadow-blocker' ||
          (!shadowOnly && (glazing || role === 'ground-plane' || copies.every(copy => copy.isMeshBasicMaterial)))) {
        mesh.layers.set(displayLayer)
      }
      mesh.castShadow = !glazing && role !== 'ground-plane' && object.castShadow
      mesh.receiveShadow = true
      scene.add(mesh)
      if (role === 'ground-plane' && object.userData.groundBounceCutouts?.length) {
        ground = { mesh, cutouts: object.userData.groundBounceCutouts }
      }
      if (mesh.layers.mask === 1) bounds.expandByObject(mesh)
    }
    // Use only nearby outdoor ground for reflected sunlight. Overlapping the
    // interior floor would let the ground replace its material in the voxels.
    if (ground && !bounds.isEmpty()) {
      const geometry = groundBounceGeometry(ground.mesh, bounds, ground.cutouts)
      if (geometry) {
        groundBounce = new Mesh(geometry, ground.mesh.material)
        groundBounce.position.y = ground.mesh.getWorldPosition(new Vector3()).y
        groundBounce.rotation.x = -Math.PI / 2
        groundBounce.layers.set(groundBounceLayer)
        scene.add(groundBounce)
        bounds.expandByObject(groundBounce)
      }
    }
  }
  const position = new Vector3(), target = new Vector3()
  const lamps = []
  let retained = new Set()
  function syncLights(objectMoved) {
    let changed = false
    let roomShadowConfigurationChanged = false
    let lampPowerChanged = false
    let skyIntensity = 0
    sky.setScalar(0)
    let sunDragging = false
    const useRoomShadows = roomLightShadowsEnabled()
    // The source pool persists across power switches. Keep the corresponding
    // native light/shadow pipelines alive and give powered lamps first claim.
    if (!lamps.length) lamps.push(...lightPairs.filter(pair => !pair.light.isDirectionalLight))
    let assignmentsChanged = false
    for (const pair of lamps) {
      const priority = (pair.source.visible && pair.source.intensity > 0 ? 8 : 0) +
        (pair.source.name !== 'local-light:spare' ? 2 : 0)
      if (pair.priority !== priority) assignmentsChanged = true
      pair.priority = priority
    }
    if (assignmentsChanged) {
      // Keep installed lamps and their shadow maps in the shader even at zero
      // power. Reconsider the limited slots only when lamp priorities change.
      const candidates = live ? lamps : lamps.filter(pair => pair.priority || retained.has(pair))
      const rank = pair => pair.priority + Number(retained.has(pair))
      retained = new Set(candidates.toSorted((a,b)=>rank(b)-rank(a)).slice(0, roomShadowLimit))
    }
    for (const pair of lightPairs) {
      const { source: original, light, aperture } = pair
      if (aperture && !light.isDirectionalLight) {
        const radius = (original.userData.lightDiameter ?? .06) / 2
        changed ||= aperture.value !== radius
        aperture.value = radius
      }
      original.getWorldPosition(position)
      const intensity = original.visible ? original.intensity : 0
      const persistentLamp = retained.has(pair)
      const parked = original.name === 'local-light:spare'
      if (parked && persistentLamp) position.copy(light.position)
      const visible = light.isDirectionalLight || persistentLamp || (!live && intensity > 0)
      let shadowChanged = !light.position.equals(position)
      if (!light.isDirectionalLight && (light.intensity > 0) !== (intensity > 0)) lampPowerChanged = true
      changed ||= light.visible !== visible || light.intensity !== intensity || !light.color.equals(original.color)
      light.position.copy(position)
      light.intensity = intensity
      light.visible = visible
      light.color.copy(original.color)
      if (light.target) {
        original.target.getWorldPosition(target)
        if (parked && persistentLamp) target.copy(light.target.position)
        shadowChanged ||= !light.target.position.equals(target)
        if (light.isDirectionalLight) {
          sunDragging ||= original.userData.indirectPreview === true
          if (live && (original.userData.daylightEnabled ?? intensity > 0)) {
            daylightSkyBase(original.userData.daylightSkyMode, original.userData.daylightElevation, sky)
              .multiplyScalar(original.userData.daylightSkyStrength ?? 1)
          }
          if (!live && intensity > 0 && original.userData.daylightSkyMode === 'overcast') {
            // The editor's cloudy-day budget comes mainly from the sky. VXGI
            // injects direct lights only, so supply this diffuse fill separately.
            skyIntensity = Math.max(0, (source.userData.ambientFillBudget?.applied ?? .62) - ambient.intensity)
          }
        }
        light.target.position.copy(target)
      }
      if (!parked && (light.isPointLight || light.isSpotLight)) {
        shadowChanged ||= light.distance !== original.distance
        changed ||= light.decay !== original.decay
        light.distance = original.distance
        light.decay = original.decay
      }
      if (!parked && light.isSpotLight) {
        shadowChanged ||= light.angle !== original.angle
        changed ||= light.penumbra !== original.penumbra
        light.angle = original.angle
        light.penumbra = original.penumbra
      }
      const casts = light.isDirectionalLight ? original.castShadow && original.shadow.intensity > 0
        : useRoomShadows && persistentLamp
      if (light.castShadow !== casts) {
        shadowChanged = true
        if (!light.isDirectionalLight) roomShadowConfigurationChanged = true
      }
      changed ||= shadowChanged
      // Power does not change the shadow depth. Refresh on geometry or
      // projection changes, including while the lamp is switched off.
      if (casts && (shadowChanged || objectMoved)) light.shadow.needsUpdate = true
      light.castShadow = casts
    }
    changed ||= skyIntensity !== overcastSky.intensity
    const skyChanged = !skyPower.value.equals(sky)
    changed ||= skyChanged
    skyPower.value.copy(sky)
    overcastSky.intensity = skyIntensity
    const background = source.background
    if (background?.isColor) {
      changed ||= !scene.background.equals(background)
      scene.background.copy(background)
    }
    return { changed, skyChanged, sunDragging, roomShadowConfigurationChanged, lampPowerChanged }
  }
  return {
    scene, bounds, prepare, syncLights, sunShadowNormalBias, skyPower, transforms, dynamic, lightPairs,
    dispose() {
      groundBounce?.geometry.dispose()
      dynamic?.dispose()
      instances.forEach(mesh => mesh.dispose())
      materials.forEach(material => material.dispose())
      mipmappedTextures.forEach(texture => texture.dispose())
      ceilingBlocker.dispose()
      lightPairs.forEach(({ light }) => light.dispose())
      resources.forEach(release => release())
      scene.clear()
    },
  }
}

export async function openVxgiViewport(source, canvas, cancelled, onError, roomLightShadowsEnabled = () => true, live = false) {
  if (!navigator.gpu) throw new Error('VXGI needs WebGPU')
  const renderer = new WebGPURenderer({ canvas, antialias: false })
  const preview = createPreviewScene(source, roomLightShadowsEnabled, live)
  const overlay = live ? createSelectionOverlay({ Scene, Mesh, MeshBasicMaterial }) : null
  const regions = live ? createLiveLightRegions() : null
  let releasePipeline = () => {}
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    releasePipeline()
    overlay?.dispose()
    regions?.dispose()
    preview.dispose()
    void renderer.dispose().catch(() => {})
  }
  try {
    await renderer.init()
    if (cancelled()) { dispose(); return }
    if (!renderer.backend.isWebGPUBackend) throw new Error('VXGI needs a WebGPU adapter')
    await runViewportTask(preview.prepare(), cancelled)
    if (cancelled()) { dispose(); return }
    if (preview.bounds.isEmpty()) throw new Error('Add house geometry to preview VXGI')

    renderer.shadowMap.enabled = true
    renderer.toneMapping = ACESFilmicToneMapping
    const camera = new PerspectiveCamera()
    camera.layers.enable(displayLayer)
    const prePass = pass(preview.scene, camera)
    prePass.transparent = live
    const packedNormal = packNormalToRGB(negateOnBackSide(normalViewGeometry))
    if (!live) prePass.setMRT(mrt({ output: packedNormal, velocity }))
    const depth = prePass.getTextureNode('depth')
    const normalName = live ? 'normal' : 'output'
    prePass.getTexture(normalName).type = UnsignedByteType
    if (live) prePass.getTexture('albedo').type = UnsignedByteType
    const normal = sample(uv => unpackRGBToNormal(prePass.getTextureNode(normalName).sample(uv).rgb))
    const gi = vxgi(depth, normal, preview.scene, camera, live ? 80 : 128)
    const ceilingShade = materialReference('lightMap', 'texture').context({ getUV: () => positionWorld.xz }).r
    // Coarse radiance levels can blend across a junction. Use the room's real
    // ceiling perimeter and interior wall planes to limit bounce near joins.
    const junctionVisibility = Fn(builder => {
      if (builder.material.lightMap?.name === 'Room ceiling shading') {
        return ceilingShade.smoothstep(.06, .44).mul(.28).oneMinus()
      }
      if (!builder.hasGeometryAttribute('hdGICorner0')) return float(1)
      const width = gi.volume.voxelSizeNode.mul(1.5).clamp(.06, .28)
      const clearance = name => {
        const plane = attribute(name, 'vec3')
        const distance = dot(plane.xy, positionLocal.xz).sub(plane.z)
        return dot(plane.xy, plane.xy).greaterThan(.5).select(distance.smoothstep(0, width), 1)
      }
      return mix(.72, 1, clearance('hdGICorner0').min(clearance('hdGICorner1')))
    })()
    if (live) {
      const worldNormal = negateOnBackSide(normalWorldGeometry)
      const region = regions.sample(gi.volume, positionWorld, worldNormal)
      const skyView = regions.sky(gi.volume,positionWorld,worldNormal)
      const daylight = skyView.mul(mix(1,worldNormal.y.mul(.38).add(.62),skyView))
      prePass.setMRT(mrt({output, normal: vec4(packedNormal.rgb,daylight.sqrt()),
        albedo: vec4(diffuseColor.rgb.mul(junctionVisibility), region), velocity}))
      gi.volume.collectLiveTriangles = preview.dynamic.collect
      gi.volume.buildLiveOccupancy = preview.dynamic.build
      gi.bounces = 0 // The screen gather still returns one diffuse bounce.
      gi.coneCount.value = 3
      gi.directionalRadiance = true
      gi.aoDistance.value = 0
      const sizeGI = gi.setSize.bind(gi)
      gi.setSize = (w, h) => sizeGI(Math.max(1, Math.ceil(w / 2)), Math.max(1, Math.ceil(h / 2)))
    }
    const settledBounces = gi.bounces
    gi.volume.layers.enable(groundBounceLayer)
    gi.volume.bounds.copy(preview.bounds).expandByScalar(0.25)
    gi.giIntensity.value = 1.5
    const contactAO = ssao(depth, normal, camera)
    if (live) contactAO.samples.value = 6
    contactAO.radius.value = DESIGN_CONTACT_AO_RADIUS
    const aoStrength = uniform(DESIGN_CONTACT_AO_STRENGTH)
    const occlusion = contactAO.getTextureNode().sample(screenUV).r
    const validOcclusion = occlusion.greaterThanEqual(0).and(occlusion.lessThanEqual(1)).select(occlusion, 1)
    const contactVisibility = mix(1, validOcclusion, aoStrength.min(1))
    const roomStrength = aoStrength.div(DESIGN_CONTACT_AO_STRENGTH).min(1).mul(ROOM_SURFACE_SHADE_STRENGTH)
    const wallUv = attribute('hdRoomMaskUv', 'vec3').xy
    const squared = wallUv.mul(wallUv)
    const wallShade = dot(squared, squared).negate().exp().oneMinus()
    const colour = pass(preview.scene, camera)
    // Match the Design view's room masks and short-range contact shading. Use
    // the stronger of the two at each pixel so overlapping creases stay soft.
    const transport = live ? upsampleLiveBounce(gi, depth, normal, camera) : null
    const irradiance = transport ? transport.rgb : gi.getGINode().sample(screenUV).rgb
    // A failed half-float sample must not wipe out the direct light and sky fill.
    const validIrradiance = value => value.greaterThanEqual(0).and(value.lessThanEqual(65504)).select(value, 0)
    const bounce = vec3(validIrradiance(irradiance.r), validIrradiance(irradiance.g), validIrradiance(irradiance.b))
    colour.contextNode = context(null, {
      shadowPositionWorld: positionWorld.add(negateOnBackSide(normalWorldGeometry).mul(preview.sunShadowNormalBias)),
      getGI(input, builder) {
        if (builder.material.transparent) return input
        const received = bounce.mul(junctionVisibility)
        return input ? input.add(received) : received
      },
      getAO(input, builder) {
        if (builder.material.transparent) return input
        const roomShade = builder.material.lightMap?.name === 'Room ceiling shading' ? ceilingShade
          : builder.hasGeometryAttribute('hdRoomMaskUv') ? wallShade : float(0)
        const visibility = contactVisibility.min(roomShade.mul(roomStrength).oneMinus())
        return input ? input.mul(visibility) : visibility
      },
    })
    // Keep the full material and shadow evaluation in one geometry pass. The
    // diffuse bounce is irradiance and must be multiplied by the local albedo / pi.
    const escape = live ? prePass.getTextureNode(normalName).a.pow2() : gi.getAONode().sample(screenUV).r
    const localAlbedo = prePass.getTextureNode(live ? 'albedo' : 'output')
    const indirect = bounce
      .mul(localAlbedo.a.greaterThan(.25).select(1,0))
      .add(escape.mul(preview.skyPower).mul(Math.PI).mul(localAlbedo.a.greaterThan(.75).select(1,0)))
    const direct = prePass.getTextureNode('output')
    const composite = vec4(direct.rgb.add(localAlbedo.rgb
      .mul(indirect).mul(contactVisibility).mul(1 / Math.PI)), direct.a)
    if (live) prePass.contextNode = context(null, {
      shadowPositionWorld: positionWorld.add(negateOnBackSide(normalWorldGeometry).mul(preview.sunShadowNormalBias)),
    })
    const temporal = traa(live ? composite : colour, depth, prePass.getTextureNode('velocity'), camera)
    if (live) temporal.useSubpixelCorrection = false
    const pipeline = new RenderPipeline(renderer, temporal)
    const device = renderer.backend.device
    const onGpuError = event => onError(event.error.message)
    device.addEventListener('uncapturederror', onGpuError)
    renderer.onDeviceLost = () => { if (!disposed) onError('The WebGPU device was lost') }
    releasePipeline = () => {
      device.removeEventListener('uncapturederror', onGpuError)
      pipeline.dispose()
      temporal.dispose()
      colour.dispose()
      contactAO.dispose()
      gi.dispose()
      prePass.dispose()
    }
    let width = 0, height = 0, remainingFrames = 0
    let pixelBudget = 480000, appliedBudget = 0, measuredFrames = 0, windowStart = 0
    let hadSelection = false
    return {
      dispose,
      async render(view, nextWidth, nextHeight, exposure, force, nextAoStrength = DESIGN_CONTACT_AO_STRENGTH, selection) {
        view.updateMatrixWorld()
        const moved = !camera.position.equals(view.position) || !camera.quaternion.equals(view.quaternion)
        const resized = nextWidth !== width || nextHeight !== height
        const projectionChanged = resized || camera.fov !== view.fov || camera.near !== view.near || camera.far !== view.far
        const objectMoved = live && preview.transforms.sync()
        if (objectMoved) preview.dynamic.update(renderer, gi.volume)
        const { changed, skyChanged, sunDragging, roomShadowConfigurationChanged, lampPowerChanged } = preview.syncLights(objectMoved)
        const meterDaylight = live && preview.skyPower.value.lengthSq()>0
        const displayExposure = meterDaylight ? exposure * regions.daylightExposure(view.position) : exposure
        if (changed) regions?.update(preview.lightPairs)
        if (skyChanged) gi.volume.lightingNeedsUpdate = true
        // The view can show the first bounce straight from sunlit surfaces.
        // Run the extra whole-volume bounce when the sun control is released.
        const bounces = sunDragging ? 0 : settledBounces
        const relit = objectMoved || changed || gi.bounces !== bounces
        gi.bounces = bounces
        if (force || moved || projectionChanged || relit || selection || hadSelection || renderer.toneMappingExposure !== displayExposure ||
            aoStrength.value !== nextAoStrength) remainingFrames = 24
        aoStrength.value = nextAoStrength
        if (remainingFrames === 0) return
        remainingFrames--
        camera.position.copy(view.position)
        camera.quaternion.copy(view.quaternion)
        if (resized || live && appliedBudget !== pixelBudget) {
          width = nextWidth
          height = nextHeight
          appliedBudget = pixelBudget
          const scale = live ? Math.min(1, Math.sqrt(pixelBudget / (width * height))) : 1
          renderer.setSize(Math.max(1,Math.round(width*scale)), Math.max(1,Math.round(height*scale)), false)
        }
        if (projectionChanged) {
          camera.aspect = width / height
          camera.fov = view.fov
          camera.near = view.near
          camera.far = view.far
          camera.updateProjectionMatrix()
        }
        renderer.toneMappingExposure = displayExposure
        const rebuilt = gi.volume.needsUpdate
        // Present the new power state without blending in frames from before
        // the switch, and discard old visibility if room shadows changed.
        if ((roomShadowConfigurationChanged || lampPowerChanged) && !force) temporal.setSize(1, 1)
        if (live && force) {
          // Pay the first-use shader and vertex upload costs before the user
          // can turn toward unseen furniture. Restore culling for navigation.
          const culled = preview.scene.children.filter(object => object.isMesh && object.frustumCulled)
          culled.forEach(mesh => { mesh.frustumCulled = false })
          try { pipeline.render() } finally { culled.forEach(mesh => { mesh.frustumCulled = true }) }
          if (rebuilt) {
            const occupancy = await preview.dynamic.readArchitecture(renderer, gi.volume)
            if (disposed || cancelled()) return
            await regions.build(gi.volume, occupancy)
            if (disposed || cancelled()) return
            regions.update(preview.lightPairs)
            if (meterDaylight) renderer.toneMappingExposure = exposure * regions.daylightExposure(view.position)
            gi.volume.lightingNeedsUpdate = true
            temporal.setSize(1,1)
            pipeline.render()
          }
        } else pipeline.render()
        if (selection && overlay) {
          // RenderPipeline already presented the display-encoded room to the canvas.
          // Match its final pass so a second tone-mapping framebuffer cannot replace it.
          const { toneMapping, outputColorSpace } = renderer
          renderer.toneMapping = NoToneMapping
          renderer.outputColorSpace = ColorManagement.workingColorSpace
          try {
            overlay.draw(renderer, camera, selection, color => ColorManagement.workingToColorSpace(color, outputColorSpace))
          } finally {
            renderer.outputColorSpace = outputColorSpace
            renderer.toneMapping = toneMapping
          }
        }
        hadSelection = !!selection
        await device.queue.onSubmittedWorkDone()
        if (live && moved && !relit && !force) {
          // Two frames may be queued. Measure delivered frame intervals,
          // because the latency of one fence includes work for the other.
          const now = performance.now()
          if (!measuredFrames) windowStart = now
          if (++measuredFrames === 32) {
            const average = (now - windowStart) / (measuredFrames - 1)
            if (average > 27) pixelBudget = Math.max(110000, Math.min(pixelBudget, width*height) * .72)
            else if (average < 18.4) pixelBudget = Math.max(pixelBudget, Math.min(width*height, 1600000, pixelBudget * 1.20))
            measuredFrames = 0
          }
        } else measuredFrames = 0
        return live ? { rebuilt, relit, objectMoved } : { rebuilt, relit }
      },
    }
  } catch (error) {
    dispose()
    throw error
  }
}
