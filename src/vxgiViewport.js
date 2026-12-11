import {
  ACESFilmicToneMapping, AmbientLight, Box3, Color, ColorManagement, DirectionalLight, DoubleSide, EnvironmentNode, Float32BufferAttribute, HalfFloatType, InstancedMesh,
  Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshPhysicalNodeMaterial, MeshStandardMaterial,
  MeshStandardNodeMaterial, NoToneMapping, Path, PerspectiveCamera, PointLight, RenderPipeline, RGBAFormat, Scene, Shape, ShapeGeometry, Source, SpotLight,
  TangentSpaceNormalMap, UnsignedByteType, Vector3, WebGPURenderer,
} from 'three-vxgi/webgpu'
import {
  attribute, cameraPosition, context, diffuseColor, dot, float, Fn, getViewPosition, If, mat3, materialNormal, materialReference,
  mix, modelNormalMatrix, modelWorldMatrix, mrt, output,
  negateOnBackSide, normalView, normalViewGeometry, normalWorldGeometry, packNormalToRGB, pass, positionView, rtt,
  positionLocal, positionWorld, reference, sample, screenUV, uniform, unpackRGBToNormal, uv, vec2, vec3, vec4, velocity,
} from 'three-vxgi/tsl'
import { vxgi } from 'three-vxgi/addons/lighting/vxgi/VXGINode.js'
import { vxgiIrradiance } from 'three-vxgi/addons/lighting/vxgi/VXGIIrradiance.js'
import { ssao } from 'three-vxgi/addons/tsl/display/SSAONode.js'
import { traa } from 'three-vxgi/addons/tsl/display/TRAANode.js'
import { isBatchedModelSource } from './importedModelBatching'
import { isLightingGlazing } from './lightingVisibility'
import { DESIGN_CONTACT_AO_RADIUS, DESIGN_CONTACT_AO_STRENGTH, ROOM_SURFACE_SHADE_STRENGTH } from './materials/roomWallShading'
import { CEILING_SKYLIGHT_INSET } from './materials/ceilingShading'
import { retainResource } from './retainedViewportScene'
import { isSelectionDecoration } from './shaderWarmup'
import { runViewportTask } from './viewportScheduling'
import { hasViewportSurfaceVisibility } from './viewportSurfaceVisibility'
import { subtractPlanCutouts } from './planarCutouts'
import { createViewportModelTransforms } from './viewportModelTransforms'
import { createVoxelGeometry } from './liveVoxelGeometry'
import { daylightSkyBase } from './daylightSky'
import { setLiveShadowFilter } from './liveShadowFilter'
import { sunShadowFilter } from './vxgiSunShadow'
import { shareVxgiShadowSamplers } from './vxgiShadowSamplers'
import { createLiveLightRegions } from './liveLightRegions'
import { createSelectionOverlay } from '../packages/ray-preview/selectionOverlay.js'

// Layer zero contains the geometry used to size and build the voxel grid.
const displayLayer = 1
const groundBounceLayer = 2
const furnitureLayer = 3
const previewTextureLimit = 2048
const previewTexturePixels = 32 * 1024 ** 2
const roomShadowMapSize = 512
const roomShadowNormalBias = .02
// VXGI injects up to eight lights. Reserve one shadowed slot for the sun.
const roomShadowLimit = 7
const vxgiMinimumAmbient = .09
const vxgiAmbient = .17
const bounceSettleDelay = 140
const bounceSettleDuration = 220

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

// Keep the wall-head probe below the slab without moving the direct shadow receiver.
function filterVxgiBounce(gi, depth, normals, camera) {
  const inverse = uniform(camera.projectionMatrixInverse), world = uniform(camera.matrixWorld)
  const gather = vxgiIrradiance(gi.volume)
  const source = gi.getGINode()
  return rtt(Fn(() => {
    const coords = screenUV
    const surface = normals.sample(coords).toConst()
    const light = source.sample(coords).rgb.toVar()
    const distance = depth.sample(coords).r.toConst()
    If(distance.lessThan(1).and(surface.a.greaterThan(0)), () => {
      const point = world.mul(vec4(getViewPosition(coords, distance, inverse), 1)).xyz
      const n = world.mul(vec4(unpackRGBToNormal(surface.rgb), 0)).xyz.normalize()
      const clearance = gi.volume.voxelSizeNode.mul(1.5).min(.3)
      const below = point.sub(vec3(0, clearance, 0))
      light.assign(mix(light, gather(below, n, gi._frame).mul(gi.giIntensity), surface.a))
    })
    return vec4(light, 1)
  })(), null, null, {depthBuffer:false, resolutionScale:.5})
}

function smoothVxgiBounce(source, depth, normals, camera, cell, sampleResolution, fullResolution) {
  const projection = uniform(camera.projectionMatrix)
  const inverse = uniform(camera.projectionMatrixInverse)
  const viewPoint = coords => getViewPosition(coords, depth.sample(coords).r, inverse)
  const normalAt = coords => unpackRGBToNormal(normals.sample(coords).rgb).normalize()
  const radius = fullResolution ? cell.mul(1.35).min(.24) : cell.mul(.58).min(.1)
  return rtt(Fn(() => {
    const coords = screenUV
    const origin = viewPoint(coords).toConst()
    const normal = normalAt(coords).toConst()
    const footprint = vec2(projection.element(0).x, projection.element(1).y)
      .mul(radius.mul(.5).div(origin.z.abs().max(.2))).max(vec2(2.5).div(sampleResolution)).toConst()
    const centre = source.sample(coords).rgb.toConst()
    const luminance = vec3(.2126, .7152, .0722)
    const centreLuma = dot(centre, luminance).toConst()
    const surfaceWeight = adjacent => {
      const separation = viewPoint(adjacent).sub(origin).dot(normal).abs()
      return normal.dot(normalAt(adjacent)).smoothstep(.79, .99)
        .mul(separation.smoothstep(.015, .05).oneMinus())
    }
    // Smooth the refined bounce after replacing the wall-head sample. Use
    // distance from the receiving plane so the filter follows grazing walls
    // without crossing a room edge.
    const offsets = [[0, .4], [0, -.4], [.4, 0], [-.4, 0],
      [.68, .68], [-.68, .68], [.68, -.68], [-.68, -.68], [0, 1], [0, -1], [1, 0], [-1, 0]]
    const taps = offsets.map(([x, y], i) => {
      // Give the two filters different tap axes so a sparse pattern in
      // either pass is less likely to survive both.
      const offset = fullResolution ? vec2(x, y) : vec2(.924 * x - .383 * y, .383 * x + .924 * y)
      const adjacent = coords.add(footprint.mul(offset)).clamp().toConst()
      const w = surfaceWeight(adjacent).mul(i < 4 ? .65 : .33).toConst()
      const colour = source.sample(adjacent).rgb.toConst()
      return { colour, luma: dot(colour, luminance).toConst(), w }
    })
    // Limit isolated bright samples before spreading them across the surface.
    // A missed thin voxel at a wall/ceiling join can otherwise leave a streak.
    const local = [centreLuma, ...taps.slice(0, 4).map(({ luma, w }) => w.greaterThan(.18).select(luma, centreLuma))]
    for (const [a, b] of [[0, 1], [3, 4], [0, 3], [1, 4], [1, 2], [2, 3], [1, 2]]) {
      const x = local[a], y = local[b]
      local[a] = x.min(y).toConst()
      local[b] = x.max(y).toConst()
    }
    const cap = local[2].mul(1.7).add(.012).toConst()
    const limited = (colour, luma) => colour.mul(cap.div(luma.max(.0001)).min(1))
    const total = limited(centre, centreLuma).toVar(), weight = float(1).toVar()
    for (const { colour, luma, w } of taps) {
      total.addAssign(limited(colour, luma).mul(w))
      weight.addAssign(w)
    }
    return vec4(total.div(weight), 1)
  })(), null, null, {depthBuffer:false, resolutionScale:fullResolution ? 1 : .5})
}

function settleVxgiBounce(source, depth, normals, camera, settling) {
  const inverse = uniform(camera.projectionMatrixInverse)
  const viewPoint = (coords, distance) => getViewPosition(coords, distance, inverse)
  const normalAt = coords => unpackRGBToNormal(normals.sample(coords).rgb).normalize()
  return rtt(Fn(() => {
    const coords = screenUV
    const centre = source.sample(coords).rgb.toConst()
    const result = centre.toVar()
    If(settling.greaterThan(0), () => {
      const distance = depth.sample(coords).r.toConst()
      If(distance.lessThan(1), () => {
        const origin = viewPoint(coords, distance).toConst()
        const normal = normalAt(coords).toConst()
        const pixel = vec2(1).div(source.size()).toConst()
        const sum = vec3(0).toVar(), weights = float(1).toVar()
        sum.assign(centre)
        // Filter the already denoised irradiance at a fixed pixel scale,
        // which also handles a camera close enough to fill the view with a wall.
        const taps = [[3, 0], [-3, 0], [0, 3], [0, -3], [3, 3], [-3, 3], [3, -3], [-3, -3],
          [7, 0], [-7, 0], [0, 7], [0, -7], [5, 5], [-5, 5], [5, -5], [-5, -5]]
        for (const [x, y] of taps) {
          const adjacent = coords.add(pixel.mul(vec2(x, y))).clamp().toConst()
          const neighbourDepth = depth.sample(adjacent).r.toConst()
          const separation = viewPoint(adjacent, neighbourDepth).sub(origin).dot(normal).abs()
          const gaussian = Math.exp(-(x * x + y * y) / 32)
          const w = normal.dot(normalAt(adjacent)).smoothstep(.9, .995)
            .mul(separation.smoothstep(.012, .045).oneMinus())
            .mul(neighbourDepth.lessThan(1).select(gaussian, 0)).toConst()
          sum.addAssign(source.sample(adjacent).rgb.mul(w))
          weights.addAssign(w)
        }
        result.assign(mix(centre, sum.div(weights), settling))
      })
    })
    return vec4(result, 1)
  })(), null, null, {depthBuffer:false})
}

// The editor supplies a receiving plane on the room side of embedded frames
// and thresholds. Apply it after accounting for VXGI's normal offset.
function mountedSkyProbe(normal, cell) {
  const sample = positionWorld.add(normal.mul(cell.mul(1.3)))
  const receiveFrom = name => {
    const plane = attribute(name, 'vec4')
    const transformed = modelNormalMatrix.mul(plane.xyz).toConst()
    const axis = transformed.div(transformed.length().max(.0001)).toConst()
    const point = modelWorldMatrix.mul(vec4(plane.xyz.mul(plane.w), 1)).xyz
    const facing = dot(axis, normal)
    const visibleSide = facing.greaterThan(.35).or(facing.greaterThanEqual(-.35)
      .and(dot(axis, cameraPosition.sub(positionWorld)).greaterThan(0)))
    const active = dot(plane.xyz, plane.xyz).greaterThan(.5).and(visibleSide)
    return { active, offset: axis.mul(dot(axis, point.sub(sample)).max(0)) }
  }
  const first = receiveFrom('hdGIWallMount0')
  const second = receiveFrom('hdGIWallMount1')
  const offset = first.active.select(first.offset, second.active.select(second.offset, vec3(0)))
  return positionWorld.add(offset)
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

class VxgiEnvironmentNode extends EnvironmentNode {
  setup(builder) {
    super.setup(builder)
    const lighting = builder.context
    const { diffuse, reflection } = lighting.getEnvironmentVisibility()
    // The environment map supplies these terms. Leave the real lights and
    // voxel irradiance in their separate accumulators.
    lighting.iblIrradiance.mulAssign(diffuse)
    lighting.radiance.mulAssign(reflection)
    lighting.lightingModel.clearcoatRadiance?.mulAssign(reflection)
  }
}

function setupVxgiEnvironment(builder) {
  const environment = MeshStandardNodeMaterial.prototype.setupEnvironment.call(this, builder)
  return environment && builder.context.getEnvironmentVisibility
    ? new VxgiEnvironmentNode(environment.envNode) : environment
}

function copyPbrMaterial(material, live) {
  const normalMap = material.normalMap
  const needsTransformedNormal = material.normalMapType === TangentSpaceNormalMap && normalMap?.format === RGBAFormat &&
    (normalMap.rotation !== 0 || normalMap.repeat.x !== normalMap.repeat.y || normalMap.repeat.x < 0 || normalMap.channel !== 0)
  if (live && !needsTransformedNormal) {
    return (material.isMeshPhysicalMaterial ? new MeshPhysicalMaterial() : new MeshStandardMaterial()).copy(material)
  }
  const copy = (material.isMeshPhysicalMaterial ? new MeshPhysicalNodeMaterial() : new MeshStandardNodeMaterial()).copy(material)
  if (needsTransformedNormal) copy.normalNode = transformedNormal
  if (!live) copy.setupEnvironment = setupVxgiEnvironment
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
  const materials = new Map(), resources = new Map()
  const floorMaterials = new Map()
  const mipmappedTextures = new Map()
  const meshBindings = new Map()
  const staleMaterials = new Set()
  let materialEpoch = 0
  let textureScale = 1
  const lightPairs = []
  const reflectiveMaterials = new Map()
  const bounds = new Box3()
  let transforms = createViewportModelTransforms(source)
  const voxelGeometry = createVoxelGeometry(live ? undefined : furnitureLayer)
  let ground, groundBounce, groundGeometry, groundElevation
  const sunShadowNormalBias = uniform(0)
  const skyPower = uniform(new Vector3())
  const sky = new Vector3()
  // The editor hides these shaped ceiling lids from view, but their coverage
  // must survive in both the sun shadow map and the voxel occlusion grid.
  const ceilingBlocker = new MeshBasicMaterial({
    color: 0x000000, colorWrite: false, depthWrite: false, side: DoubleSide, shadowSide: DoubleSide,
  })
  const backgroundColor = new Color(0xbacada)
  const fallbackColor = new Color()
  let backgroundVersion
  scene.background = backgroundColor
  const ambient = new AmbientLight(0xffffff, live ? 0 : vxgiMinimumAmbient)
  scene.add(ambient)
  const retain = resource => {
    if (!resources.has(resource)) resources.set(resource, retainResource(resource))
  }
  const materialFor = (material, roomFloor) => {
    const cache = roomFloor ? floorMaterials : materials
    const previous = cache.get(material)
    if (previous?.epoch === materialEpoch) return previous.copy
    const textures = Object.entries(material).filter(([, value]) => value?.isTexture)
    const stamp = [material.version, material.color?.getHex(), material.emissive?.getHex(),
      material.roughness, material.metalness, material.opacity, material.side, material.alphaTest,
      ...textures.filter(([slot]) => slot !== 'envMap').flatMap(([slot, value]) => [
        slot, value.uuid, value.version, value.offset.x, value.offset.y, value.repeat.x, value.repeat.y, value.rotation,
      ]),
    ].join(':')
    if (previous?.stamp === stamp) {
      previous.epoch = materialEpoch
      return previous.copy
    }
    let copy
    if (material.isMeshStandardMaterial) copy = copyPbrMaterial(material, live)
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
    if ('envMapIntensity' in copy) reflectiveMaterials.set(copy, {
      source: material, copy, release: copy.envMap ? retainResource(copy.envMap) : undefined,
    })
    if (roomFloor) {
      copy.userData.vxgiRoomFloor = true
      const getKey = copy.customProgramCacheKey.bind(copy)
      copy.customProgramCacheKey = () => getKey() + ':room-floor-bounce'
    }
    for (const [slot, texture] of Object.entries(copy)) {
      if (slot === 'envMap' && 'envMapIntensity' in copy) continue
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
    if (previous) staleMaterials.add(previous.copy)
    cache.set(material, { copy, stamp, epoch: materialEpoch })
    return copy
  }
  function retireMaterial(copy) {
    reflectiveMaterials.get(copy)?.release?.()
    reflectiveMaterials.delete(copy)
    copy.dispose()
  }
  function pruneResources() {
    for (const cache of [materials, floorMaterials]) {
      for (const [original, entry] of cache) {
        if (entry.epoch !== materialEpoch) {
          cache.delete(original)
          staleMaterials.add(entry.copy)
        }
      }
    }
    staleMaterials.forEach(retireMaterial)
    staleMaterials.clear()
    const used = new Set()
    const previewTextures = new Set()
    for (const binding of meshBindings.values()) used.add(binding.source.geometry)
    for (const cache of [materials, floorMaterials]) for (const [original, { copy }] of cache) {
      for (const [slot, value] of Object.entries(original)) if (slot !== 'envMap' && value?.isTexture) used.add(value)
      for (const value of Object.values(copy)) if (value?.isTexture) previewTextures.add(value)
    }
    for (const [original, texture] of mipmappedTextures) {
      if (!previewTextures.has(texture)) { mipmappedTextures.delete(original); texture.dispose() }
    }
    for (const [resource, release] of resources) {
      if (!used.has(resource)) { resources.delete(resource); release() }
    }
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
    }
    yield* syncMeshes(objects, true)
  }
  function* syncMeshes(objects, initial = false) {
    materialEpoch++
    const keys = new Map(), active = new Set(), edited = new Set()
    const nextTransforms = createViewportModelTransforms(source)
    let topology = false, shadows = false
    for (const object of objects) {
      if (initial) yield
      if (!object.isMesh || object.isBatchedMesh || object.isSkinnedMesh || !object.geometry.attributes.position) continue
      const role = object.userData.houseDesignerRole
      const shadowOnly = object.castShadow && (object.userData.houseDesignerSunShadowBlocker === true || role === 'slab-shadow-cap')
      if (role === 'skybox' || !includeObject(object, shadowOnly)) continue
      let model, duplicate = false
      for (let p = object; p; p = p.parent) {
        if (p.userData.houseDesignerRole === 'model-batches' || (live && p.userData.indirectLightModel)) duplicate = true
        if (p.name.startsWith('model-transform-')) model = p
      }
      if (duplicate) continue
      const originals = Array.isArray(object.material) ? object.material : [object.material]
      // Invisible picking planes still participate in editor raycasts. Their
      // normals/albedo must never replace the painted ceiling in the MRT.
      if (live && !shadowOnly && originals.every(material => material.transparent && material.opacity === 0)) continue
      const roomFloor = !live && (role === 'room-floor-finish' || role === 'room-floor-base')
      const copies = shadowOnly ? originals.map(() => ceilingBlocker) : originals.map(material => materialFor(material, roomFloor))
      if (copies.some(copy => !copy) || (!shadowOnly && !copies.some(copy => copy.visible && copy.colorWrite))) continue
      retain(object.geometry)
      const material = Array.isArray(object.material) ? copies : copies[0]
      // Imported models recreate their child meshes on an override. Pair the
      // authored children with their preview counterparts across that remount.
      const stem = model ? `${model.name}/${object.name}` : role === 'wall-engine-render'
        ? `${role}/${object.userData.floorId}` : object.uuid
      const index = keys.get(stem) ?? 0
      const key = `${stem}:${index}`
      keys.set(stem, index + 1)
      active.add(key)
      const previous = meshBindings.get(key)
      let mesh = previous?.mesh
      if (mesh && (Boolean(mesh.isInstancedMesh) !== Boolean(object.isInstancedMesh) ||
        mesh.isInstancedMesh && mesh.instanceMatrix.count < object.count)) {
        voxelGeometry.remove(mesh)
        scene.remove(mesh)
        if (mesh.isInstancedMesh) mesh.dispose()
        mesh = undefined
      }
      const isNew = !mesh
      mesh ??= object.isInstancedMesh ? new InstancedMesh(object.geometry, material, object.count) : new Mesh(object.geometry, material)
      const before = previous?.materials
      const finishChanged = !before || before.length !== copies.length || copies.some((copy, i) => copy !== before[i])
      const geometryChanged = previous?.sourceGeometry !== object.geometry
      const shapeChanged = previous && (previous.sourceGeometry.attributes.position !== object.geometry.attributes.position ||
        previous.sourceGeometry.index !== object.geometry.index)
      const poseChanged = mesh.matrixWorld.elements.some((value, i) => Math.abs(value - object.matrixWorld.elements[i]) > 1e-7)
      const oldLayers = mesh.layers.mask
      const wasCasting = mesh.castShadow
      const instanceChanged = mesh.isInstancedMesh && (isNew || previous.source !== object ||
        previous.matrixVersion !== object.instanceMatrix.version || previous.colorVersion !== object.instanceColor?.version ||
        mesh.count !== object.count)
      if (instanceChanged) {
        mesh.instanceMatrix = object.instanceMatrix.clone()
        mesh.instanceColor = object.instanceColor?.clone() ?? null
        mesh.count = object.count
        mesh.boundingBox = null
        mesh.boundingSphere = null
      }
      if (finishChanged) mesh.material = material
      if (geometryChanged && role !== 'ground-plane') mesh.geometry = object.geometry
      mesh.matrixAutoUpdate = false
      if (isNew || poseChanged) {
        mesh.matrix.copy(object.matrixWorld)
        mesh.matrixWorld.copy(object.matrixWorld)
      }
      // The copied local matrix does not dirty matrixWorld in Three r187.
      // Bounds and the outdoor ground footprint are read before the first draw.
      mesh.matrixWorldNeedsUpdate = true
      mesh.renderOrder = object.renderOrder
      const glazing = originals.some(isLightingGlazing)
      mesh.layers.set(0)
      const proxy = live && model && !model.userData.exteriorSkyReceiver && !model.userData.modellingArchitectureContainer &&
        !mesh.isInstancedMesh && !shadowOnly && !glazing
      if (model) {
        nextTransforms.bind(object, mesh, mesh.matrixWorld)
        if (!live && !model.userData.daylightStructure) mesh.layers.set(furnitureLayer)
        if (proxy) {
          mesh.layers.set(displayLayer)
          if (isNew || geometryChanged || !previous.proxy) voxelGeometry.add(mesh, copies[0])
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
      mesh.userData.lightingFloorElevation = model?.userData.lightingFloorElevation ?? -1e4
      if (isNew) scene.add(mesh)
      if (initial && role === 'ground-plane') {
        groundElevation = mesh.matrixWorld.elements[13]
        if (!live) {
          groundGeometry = mesh.geometry.clone()
          const mask = new Float32BufferAttribute(new Float32Array(groundGeometry.attributes.position.count * 3), 3)
          for (let i=0; i<mask.count; i++) mask.setZ(i, 1)
          groundGeometry.setAttribute('hdRoomMaskUv', mask)
          mesh.geometry = groundGeometry
        }
        if (object.userData.groundBounceCutouts?.length) ground = { mesh, cutouts: object.userData.groundBounceCutouts }
      }
      if (initial && (proxy || mesh.layers.isEnabled(0) || mesh.layers.isEnabled(furnitureLayer))) bounds.expandByObject(mesh)
      if (previous?.proxy && !proxy) voxelGeometry.remove(mesh)
      if (finishChanged || geometryChanged) edited.add(mesh)
      topology ||= isNew || oldLayers !== mesh.layers.mask || instanceChanged || poseChanged || Boolean(previous?.proxy) !== Boolean(proxy)
      shadows ||= isNew || Boolean(shapeChanged) || instanceChanged || poseChanged || wasCasting !== mesh.castShadow ||
        finishChanged && copies.some((copy, i) => copy.alphaTest !== before?.[i]?.alphaTest ||
          copy.side !== before?.[i]?.side || copy.transparent !== before?.[i]?.transparent ||
          copy.alphaTest > 0 && (copy.map !== before?.[i]?.map || copy.alphaMap !== before?.[i]?.alphaMap))
      meshBindings.set(key, { source:object, mesh, sourceGeometry:object.geometry, materials:copies, proxy,
        matrixVersion:object.instanceMatrix?.version, colorVersion:object.instanceColor?.version })
    }
    for (const [key, binding] of meshBindings) {
      if (active.has(key)) continue
      meshBindings.delete(key)
      voxelGeometry.remove(binding.mesh)
      scene.remove(binding.mesh)
      if (binding.mesh.isInstancedMesh) binding.mesh.dispose()
      topology = shadows = true
    }
    transforms = nextTransforms
    // Use only nearby outdoor ground for reflected sunlight. Overlapping the
    // interior floor would let the ground replace its material in the voxels.
    if (initial && ground && !bounds.isEmpty()) {
      const geometry = groundBounceGeometry(ground.mesh, bounds, ground.cutouts)
      if (geometry) {
        groundBounce = new Mesh(geometry, ground.mesh.material)
        groundBounce.position.y = ground.mesh.getWorldPosition(new Vector3()).y
        groundBounce.rotation.x = -Math.PI / 2
        groundBounce.layers.set(groundBounceLayer)
        scene.add(groundBounce)
        bounds.expandByObject(groundBounce)
      }
    } else if (groundBounce) {
      if (groundBounce.material !== ground.mesh.material) edited.add(groundBounce)
      groundBounce.material = ground.mesh.material
    }
    if (!initial) pruneResources()
    return { edited, topology, shadows }
  }
  const position = new Vector3(), target = new Vector3()
  const lamps = []
  let retained = new Set()
  function syncLights(objectMoved) {
    let changed = false
    // The editor swaps its reflection map and intensity as daylight changes.
    // A retained window frame must not keep reflecting the first daytime map.
    for (const pair of reflectiveMaterials.values()) {
      const { source, copy } = pair
      if (copy.envMap !== source.envMap) {
        pair.release?.()
        copy.envMap = source.envMap
        pair.release = copy.envMap ? retainResource(copy.envMap) : undefined
        copy.needsUpdate = true
        changed = true
      }
      changed ||= copy.envMapIntensity !== source.envMapIntensity
      copy.envMapIntensity = source.envMapIntensity
    }
    let roomShadowConfigurationChanged = false
    let lampPowerChanged = false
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
          // A sun without a sky setting is also used for direct-only previews.
          const hasSky = live || original.userData.daylightSkyMode !== undefined
          if (original.userData.daylightEnabled ?? (hasSky && intensity > 0)) {
            daylightSkyBase(original.userData.daylightSkyMode, original.userData.daylightElevation, sky)
              .multiplyScalar(original.userData.daylightSkyStrength ?? 1)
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
    const skyChanged = !skyPower.value.equals(sky)
    const skyToggled = (skyPower.value.lengthSq() > 0) !== (sky.lengthSq() > 0)
    changed ||= skyChanged
    skyPower.value.copy(sky)
    const background = source.background
    if (background?.isTexture) {
      changed ||= scene.background !== background || backgroundVersion !== background.version
      scene.background = background
      backgroundVersion = background.version
    } else {
      // The WebGL sky dome is display-only and is excluded from voxelization.
      // With no background texture, restore its daylight colour on every switch.
      const color = background?.isColor ? background : sky.lengthSq() > 0
        ? fallbackColor.setRGB(sky.x, sky.y, sky.z) : fallbackColor.set(0x020617)
      changed ||= scene.background !== backgroundColor || !backgroundColor.equals(color)
      scene.background = backgroundColor.copy(color)
    }
    return { changed, skyChanged, skyToggled, sunDragging, roomShadowConfigurationChanged, lampPowerChanged }
  }
  return {
    scene, bounds, prepare, syncLights, sunShadowNormalBias, skyPower, voxelGeometry, lightPairs,
    syncTransforms: () => transforms.sync(),
    refreshFinishes() {
      source.updateMatrixWorld(true)
      const objects = []
      source.traverse(object => objects.push(object))
      return syncMeshes(objects).next().value
    },
    get groundElevation() { return groundElevation },
    dispose() {
      groundBounce?.geometry.dispose()
      groundGeometry?.dispose()
      voxelGeometry.dispose()
      meshBindings.forEach(({ mesh }) => { if (mesh.isInstancedMesh) mesh.dispose() })
      materials.forEach(({ copy }) => copy.dispose())
      floorMaterials.forEach(({ copy }) => copy.dispose())
      staleMaterials.forEach(copy => copy.dispose())
      mipmappedTextures.forEach(texture => texture.dispose())
      reflectiveMaterials.forEach(pair => pair.release?.())
      ceilingBlocker.dispose()
      lightPairs.forEach(({ light }) => light.dispose())
      resources.forEach(release => release())
      scene.clear()
    },
  }
}

export async function openVxgiViewport(source, canvas, cancelled, onError, roomLightShadowsEnabled = () => true, live = false) {
  if (!navigator.gpu) throw new Error('VXGI needs WebGPU')
  // Match the renderer's adapter options. Material maps, shadows and the
  // voxel lighting passes can together exceed the default texture limit.
  const adapter = await navigator.gpu.requestAdapter({ featureLevel: 'compatibility' })
  if (cancelled()) return
  if (!adapter) throw new Error('VXGI needs a WebGPU adapter')
  const renderer = new WebGPURenderer({
    canvas,
    antialias: false,
    requiredLimits: {
      maxSampledTexturesPerShaderStage: adapter.limits.maxSampledTexturesPerShaderStage,
      maxSamplersPerShaderStage: adapter.limits.maxSamplersPerShaderStage,
    },
  })
  const preview = createPreviewScene(source, roomLightShadowsEnabled, live)
  const overlay = createSelectionOverlay({ Scene, Mesh, MeshBasicMaterial })
  const regions = createLiveLightRegions()
  let releasePipeline = () => {}
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    releasePipeline()
    overlay?.dispose()
    regions.dispose()
    preview.dispose()
    void renderer.dispose().catch(() => {})
  }
  try {
    await renderer.init()
    if (cancelled()) { dispose(); return }
    if (!renderer.backend.isWebGPUBackend) throw new Error('VXGI needs a WebGPU adapter')
    shareVxgiShadowSamplers(renderer)
    await runViewportTask(preview.prepare(), cancelled)
    if (cancelled()) { dispose(); return }
    if (preview.bounds.isEmpty()) throw new Error('Add house geometry to preview VXGI')

    renderer.shadowMap.enabled = true
    renderer.toneMapping = ACESFilmicToneMapping
    const camera = new PerspectiveCamera()
    camera.layers.enable(displayLayer)
    if (!live) camera.layers.enable(furnitureLayer)
    const prePass = pass(preview.scene, camera)
    prePass.transparent = live
    const packedNormal = packNormalToRGB(negateOnBackSide(normalViewGeometry))
    const isRoomCeiling = builder => builder.material.lightMap?.name === 'Room ceiling shading'
    const ceilingContact = materialReference('lightMap', 'texture').context({ getUV: () => positionWorld.xz })
    const ceilingShade = ceilingContact.r
    const depth = prePass.getTextureNode('depth')
    const normalName = live ? 'normal' : 'output'
    // Keep the geometry normals precise at shallow viewing angles. Live
    // also carries skylight in alpha, where eight bits show bands in dim rooms.
    prePass.getTexture(normalName).type = HalfFloatType
    if (live) prePass.getTexture('albedo').type = UnsignedByteType
    const normal = sample(uv => unpackRGBToNormal(prePass.getTextureNode(normalName).sample(uv).rgb))
    const gi = vxgi(depth, normal, preview.scene, camera, live ? 80 : 128)
    gi.volume.refineBounceVisibility = !live
    // Spend the screen-space budget on gathering from neighbouring receivers.
    // The fine world-space occupancy and the full-resolution depth stay intact.
    const sizeGI = gi.setSize.bind(gi)
    gi.setSize = (w, h) => sizeGI(Math.max(1, Math.ceil(w / 2)), Math.max(1, Math.ceil(h / 2)))
    // Coarse radiance levels can blend across a junction. Use the room's real
    // ceiling perimeter and interior wall planes to limit bounce near joins.
    const junctionVisibility = Fn(builder => {
      if (isRoomCeiling(builder)) {
        // Follow the ceiling mask's falloff. A threshold here flattens the
        // bounce across a broad dark band around projecting walls.
        return ceilingShade.mul(.24).oneMinus()
      }
      if (!builder.hasGeometryAttribute('hdGICorner0')) return float(1)
      const width = gi.volume.voxelSizeNode.mul(1.5).clamp(.06, .28)
      const clearance = name => {
        const plane = attribute(name, 'vec3')
        const distance = dot(plane.xy, positionLocal.xz).sub(plane.z)
        return dot(plane.xy, plane.xy).greaterThan(.5).select(distance.smoothstep(0, width), 1)
      }
      return mix(live ? .72 : .9, 1, clearance('hdGICorner0').min(clearance('hdGICorner1')))
    })()
    const worldNormal = negateOnBackSide(normalWorldGeometry)
    const floorElevation = reference('userData.lightingFloorElevation', 'float')
    const aboveFloor = Fn(([position], builder) => {
      const wall = builder.hasGeometryAttribute('hdRoomMaskUv')
      if (wall && !builder.hasGeometryAttribute('hdGIReceiverOffset')) return position
      const floorY = wall ? positionWorld.y.sub(positionLocal.y) : floorElevation
      const receiverOffset = wall ? attribute('hdGIReceiverOffset', 'vec3') : null
      const reveal = receiverOffset ? dot(receiverOffset, receiverOffset).smoothstep(0, .0004) : float(1)
      // A slab can occupy both of the bottom voxel rows. Sample low
      // vertical faces of openings and models above their own storey's
      // slab. Direct light and contact AO still use the surface.
      const clearance = gi.volume.voxelSizeNode.mul(1.75).min(.42)
      const upright = worldNormal.y.abs().smoothstep(.2, .6).oneMinus()
      const lift = floorY.add(clearance).sub(position.y).max(0).mul(upright).mul(reveal)
      return vec3(position.x, position.y.add(lift), position.z)
    })
    // On the room side of a wall, keep the skylight sample in air as it
    // approaches the ceiling. The slab can occupy the top row of voxel centres.
    const skyPosition = live ? positionWorld : aboveFloor(Fn(builder => {
      const cell = gi.volume.voxelSizeNode
      if (builder.hasGeometryAttribute('hdSkirtingFloorY')) {
        const height = attribute('hdSkirtingFloorY', 'float').add(cell.mul(1.3))
        return vec3(positionWorld.x, positionWorld.y.max(height), positionWorld.z)
      }
      if (!builder.hasGeometryAttribute('hdRoomMaskUv')) return positionWorld
      const mask = attribute('hdRoomMaskUv', 'vec3')
      // Reveal normals point along the opening. The authored receiver offset
      // puts their lighting samples on the owning side of the wall.
      const receiver = builder.hasGeometryAttribute('hdGIReceiverOffset')
        ? positionWorld.add(attribute('hdGIReceiverOffset', 'vec3')) : positionWorld
      const height = receiver.y.sub(cell.mul(mask.y.smoothstep(.65, 1)))
      if (!builder.hasGeometryAttribute('hdGICorner0')) return vec3(receiver.x, height, receiver.z)
      const sample = positionLocal.xz.add(worldNormal.xz.mul(cell.mul(1.3)))
      const cornerOffset = name => {
        const plane = attribute(name, 'vec3')
        const distance = dot(plane.xy, sample).sub(plane.z)
        return plane.xy.mul(distance.smoothstep(0, cell).oneMinus()).mul(cell)
      }
      // The normal offset clears this wall. At an inward turn, also clear
      // the adjoining wall so the lighting comes from this room's air.
      const room = receiver.xz.add(cornerOffset('hdGICorner0')).add(cornerOffset('hdGICorner1'))
      return vec3(room.x, height, room.y)
    })())
    const exterior = live ? undefined : Fn(builder => builder.hasGeometryAttribute('hdRoomMaskUv')
      ? attribute('hdRoomMaskUv', 'vec3').z : float(0))().greaterThan(.5)
    const uprightReceiver = live ? undefined : Fn(builder => {
      // Limit the correction on continuous walls to the base. Opening
      // reveals and model surfaces also have contacts above floor level.
      if (!builder.hasGeometryAttribute('hdRoomMaskUv') || builder.hasGeometryAttribute('hdGIReceiverOffset')) return float(1)
      return attribute('hdRoomMaskUv', 'vec3').y.smoothstep(-.98, -.75).oneMinus()
    })()
    const localSky = regions.sky(gi.volume, skyPosition, worldNormal, exterior, uprightReceiver)
    const ceilingProbe = depth => {
      const inset = ceilingContact.gb.mul(255).sub(128).mul(CEILING_SKYLIGHT_INSET / 127)
      return skyPosition.add(vec3(inset.x, depth.negate(), inset.y))
    }
    const skyView = live ? localSky : Fn(builder => {
      const cell = gi.volume.voxelSizeNode
      if (builder.hasGeometryAttribute('hdGIWallMount0')) {
        const roomSide = regions.sky(gi.volume, aboveFloor(mountedSkyProbe(worldNormal, cell)), worldNormal, exterior, uprightReceiver)
        return localSky.max(roomSide.mul(.9))
      }
      if (!isRoomCeiling(builder)) return localSky
      // Move the sky probe away from both the slab and the neighbouring
      // wall. The plan-space offset follows the room around projecting tips.
      const near = ceilingProbe(cell.mul(.5).min(.08))
      const far = ceilingProbe(cell.mul(1.15).min(.18))
      return regions.sky(gi.volume, near, worldNormal, exterior).add(
        regions.sky(gi.volume, far, worldNormal, exterior)).mul(.5)
    })()
    const daylight = skyView.mul(mix(1,worldNormal.y.mul(.38).add(.62),skyView))
    // Composite fine voxels front to back along each axis. Isotropic mips
    // let the sunlit side of an opaque wall illuminate its shaded returns.
    gi.directionalRadiance = true
    if (live) {
      const region = regions.sample(gi.volume, positionWorld, worldNormal)
      prePass.setMRT(mrt({output, normal: vec4(packedNormal.rgb,daylight.sqrt()),
        albedo: vec4(diffuseColor.rgb.mul(junctionVisibility), region), velocity}))
      gi.bounces = 0 // The screen gather still returns one diffuse bounce.
      gi.coneCount.value = 3
      gi.aoDistance.value = 0
    } else {
      gi.coneCount.value = 6
      const wallHead = Fn(builder => builder.hasGeometryAttribute('hdRoomMaskUv')
        ? attribute('hdRoomMaskUv', 'vec3').y.smoothstep(.65, 1) : float(0))()
      prePass.setMRT(mrt({ output: vec4(packedNormal, wallHead), velocity }))
    }
    // Keep detailed furniture in the lighting volume and shadow maps. Use
    // the architectural occupancy for the broad sky field, so coarse props
    // do not print dark outlines on adjacent walls and ceilings.
    gi.volume.collectLiveTriangles = preview.voxelGeometry.collect
    gi.volume.buildLiveOccupancy = preview.voxelGeometry.build
    if (!live) gi.volume.layers.enable(furnitureLayer)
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
    const normals = prePass.getTextureNode(normalName)
    const settling = uniform(0)
    const wallHeadBounce = live ? null : filterVxgiBounce(gi, depth, normals, camera)
    const neighbourhood = live ? null : smoothVxgiBounce(wallHeadBounce, depth, normals, camera,
      gi.volume.voxelSizeNode, gi._resolution, false)
    const filtered = live ? null : smoothVxgiBounce(neighbourhood, depth, normals, camera,
      gi.volume.voxelSizeNode, gi._resolution, true)
    const resolvedBounce = live ? null : settleVxgiBounce(filtered, depth, normals, camera, settling)
    const indirectSample = live ? upsampleLiveBounce(gi, depth, normal, camera) : resolvedBounce.sample(screenUV)
    const irradiance = indirectSample.rgb
    // A failed half-float sample must not wipe out the direct light and sky fill.
    const validIrradiance = value => value.greaterThanEqual(0).and(value.lessThanEqual(65504)).select(value, 0)
    const bounce = vec3(validIrradiance(irradiance.r), validIrradiance(irradiance.g), validIrradiance(irradiance.b))
    const roomSideGather = live ? null : vxgiIrradiance(gi.volume, { coneCount: 4 })
    const diffuseBounce = live ? bounce : Fn(builder => {
      const cell = gi.volume.voxelSizeNode
      const roomFloor = builder.material.userData.vxgiRoomFloor
      const clearance = cell.mul(1.7).min(.32)
      let probe, influence
      if (roomFloor) {
        const { shift, weight } = regions.floorProbeOffset(gi.volume, positionWorld)
        probe = positionWorld.add(vec3(shift.x, 0, shift.y))
        influence = weight
      } else if (builder.hasGeometryAttribute('hdSkirtingRoomNormal')) {
        const side = positionWorld.xz.add(attribute('hdSkirtingRoomNormal', 'vec2').mul(clearance))
        const floorY = attribute('hdSkirtingFloorY', 'float')
        probe = vec3(side.x, floorY.add(.025), side.y)
        influence = float(1)
      } else if (builder.hasGeometryAttribute('hdRoomMaskUv')) {
        const mask = attribute('hdRoomMaskUv', 'vec3')
        const wallFace = worldNormal.y.abs().smoothstep(.1, .4).oneMinus()
        influence = exterior.select(0, mask.y.smoothstep(-.94, -.6).oneMinus().mul(wallFace))
        const side = skyPosition.xz.add(worldNormal.xz.mul(clearance))
        // Wall geometry uses storey-local heights. Use the same floor-side
        // reference as the moulding and fade the correction up the wall.
        const floorY = positionWorld.y.sub(positionLocal.y)
        probe = vec3(side.x, floorY.add(.025), side.y)
      } else return bounce
      const result = bounce.toVar()
      If(influence.greaterThan(.001), () => {
        // A coarse cone near a partition can pick up the bright floor on its
        // far side. Limit that contribution using a probe within this room.
        const estimated = roomSideGather(probe, roomFloor ? worldNormal : vec3(0, 1, 0), gi._frame).mul(gi.giIntensity)
        const finite = value => value.greaterThanEqual(0).and(value.lessThanEqual(65504))
        if (!roomFloor) {
          // Bound each colour channel so warm spill cannot survive a
          // brightness-only limit on pale paint or timber.
          const bound = (original, reference) => finite(reference).select(original.min(reference), original)
          const limited = vec3(bound(bounce.r, estimated.r), bound(bounce.g, estimated.g), bound(bounce.b, estimated.b))
          result.assign(mix(bounce, limited, influence))
          return
        }
        const color = vec3(.2126, .7152, .0722)
        const reference = dot(estimated, color)
        const original = dot(bounce, color)
        const scale = finite(reference).select(reference.div(original.max(.0001)).min(1), 1)
        result.mulAssign(mix(1, scale, influence))
      })
      return result
    })()
    const roomLight = live ? null : Fn(builder => {
      // Use the same room-side position to decide whether reflected light
      // reaches the ceiling. Sampling the masonry row produces a hard band
      // even when the skylight itself already comes from the correct room.
      const probe = isRoomCeiling(builder) ? ceilingProbe(gi.volume.voxelSizeNode.mul(.8).min(.09)) : skyPosition
      return regions.lighting(gi.volume, probe, worldNormal)
    })()
    const lit = live ? null : exterior.select(1, roomLight.x.max(roomLight.y.mul(.5)).smoothstep(.025, .25))
    colour.contextNode = context(null, {
      shadowPositionWorld: positionWorld.add(negateOnBackSide(normalWorldGeometry).mul(preview.sunShadowNormalBias)),
      getEnvironmentVisibility() {
        // An outdoor environment map is unoccluded by default, even behind a
        // closed door. Use the same local sky visibility as diffuse daylight
        // and retain a little reflected detail where local bounce lights it.
        const sky = exterior.select(1, skyView.clamp())
        const localLight = dot(bounce, vec3(.2126, .7152, .0722)).mul(lit)
        const reflection = sky.sqrt().max(localLight.mul(.35)).clamp(.02, 1)
        return { diffuse: sky, reflection }
      },
      getGI(input, builder) {
        // A closed, unlit room keeps a dim baseline. Suppress cone spill
        // through its solid boundaries while preserving connected lamps.
        // A trace of sky around a corner should not turn on the entire fill.
        // Reserve the extra daylight lift for surfaces with appreciable sky.
        const fillWeight = exterior.select(1, skyView.smoothstep(0, .05).max(roomLight.y))
        const fill = vec3(fillWeight.mul(vxgiAmbient - vxgiMinimumAmbient))
        const skylight = daylight.mul(preview.skyPower).mul(Math.PI)
        const received = builder.material.transparent ? fill
          : diffuseBounce.mul(lit).add(skylight).mul(junctionVisibility).add(fill)
        return input ? input.add(received) : received
      },
      getAO(input, builder) {
        if (builder.material.transparent) return input
        const roomShade = isRoomCeiling(builder) ? ceilingShade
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
    // The subpixel phase weighting can imprint a repeating pattern during a pan.
    temporal.useSubpixelCorrection = false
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
      resolvedBounce?.dispose()
      filtered?.dispose()
      neighbourhood?.dispose()
      wallHeadBounce?.dispose()
      contactAO.dispose()
      gi.dispose()
      prePass.dispose()
    }
    let width = 0, height = 0, remainingFrames = 0
    let lastBounceActivity = performance.now()
    const lastMovingPosition = camera.position.clone()
    const lastMovingOrientation = camera.quaternion.clone()
    let pixelBudget = 480000, appliedBudget = 0, measuredFrames = 0, windowStart = 0
    let hadSelection = false
    let adaptedStops = 0, targetStops = 0, lastMeterTime = 0, wasAdapting = false
    let refreshAt = Infinity, refreshingRegions = false, regionsChanged = false, poseRevision = 0
    let displayedFinish
    async function refreshRegions() {
      const revision = poseRevision
      const occupancy = await preview.voxelGeometry.readArchitecture(renderer, gi.volume)
      const isCurrent = () => !disposed && !cancelled() && revision === poseRevision
      if (!isCurrent() || !await regions.build(gi.volume, occupancy, live, preview.groundElevation, isCurrent)) return
      regions.update(preview.lightPairs)
      regionsChanged = true
    }
    const meteredStops = position => {
      const stops = Math.log2(regions.roomExposure(position, preview.skyPower.value.y / .72))
      // The sky meter misses sunlit surfaces and lamp bounce in the VXGI
      // image. Use a partial correction, capped at half a stop.
      return live ? stops : Math.min(.5, .35 * stops)
    }
    return {
      dispose,
      async render(view, nextWidth, nextHeight, exposure, force, nextAoStrength = DESIGN_CONTACT_AO_STRENGTH, selection, adaptExposure = live, transforming = false, finishRevision) {
        view.updateMatrixWorld()
        const moved = !camera.position.equals(view.position) || !camera.quaternion.equals(view.quaternion)
        const resized = nextWidth !== width || nextHeight !== height
        const projectionChanged = resized || camera.fov !== view.fov || camera.near !== view.near || camera.far !== view.far
        const objectMoved = preview.syncTransforms()
        const now = performance.now()
        if (objectMoved) {
          if (live) preview.voxelGeometry.update(renderer, gi.volume)
          else if (!force) {
            poseRevision++
            refreshAt = now + 90
          }
        }
        // Render moved objects and update their direct shadows immediately.
        // Rebuild diffuse transport once the door or drag comes to rest.
        if (!transforming && !refreshingRegions && now >= refreshAt) {
          refreshAt = Infinity
          gi.volume.needsUpdate = true
        }
        let finishesChanged = false, materialShadowsChanged = false
        if (finishRevision !== undefined && finishRevision !== displayedFinish) {
          if (!force) {
            const { edited, topology, shadows } = preview.refreshFinishes()
            finishesChanged = topology || edited.size > 0
            materialShadowsChanged = shadows
            if (topology || finishesChanged && !gi.volume.needsUpdate && !preview.voxelGeometry.updateFinishes(gi.volume, edited)) {
              poseRevision++
              if (refreshingRegions) refreshAt = now
              else gi.volume.needsUpdate = true
            }
            if (finishesChanged) gi.volume.lightingNeedsUpdate = true
          }
          displayedFinish = finishRevision
        }
        const { changed, skyChanged, skyToggled, sunDragging, roomShadowConfigurationChanged, lampPowerChanged } = preview.syncLights(objectMoved || materialShadowsChanged)
        const updatedRegions = regionsChanged
        regionsChanged = false
        if (adaptExposure && (force || moved || changed || updatedRegions || !wasAdapting)) targetStops = meteredStops(view.position)
        // Live walkthroughs already interpolate throughout the room grid.
        // Revisiting a position should reproduce its exposure on that frame.
        if (live && adaptExposure) adaptedStops = targetStops
        else if (adaptExposure) {
          const rate = targetStops < adaptedStops ? 3 : 1.25
          adaptedStops += (targetStops-adaptedStops)*(1-Math.exp(-rate*Math.min(.25,(now-lastMeterTime)/1000)))
          if (Math.abs(targetStops-adaptedStops) < .001) adaptedStops = targetStops
        } else adaptedStops = 0
        lastMeterTime = now
        wasAdapting = adaptExposure
        const displayExposure = exposure * 2**adaptedStops
        if (changed) regions.update(preview.lightPairs)
        if (skyChanged) gi.volume.lightingNeedsUpdate = true
        // The view can show the first bounce straight from sunlit surfaces.
        // Run the extra whole-volume bounce when the sun control is released.
        const bounces = sunDragging ? 0 : settledBounces
        const relit = objectMoved || finishesChanged || changed || updatedRegions || gi.volume.needsUpdate || gi.bounces !== bounces
        gi.bounces = bounces
        if (!live) {
          // Ignore the tiny tail of orbit damping, but accumulate motion
          // against the last active pose so a slow pan still ends settling.
          const cameraActive = lastMovingPosition.distanceToSquared(view.position) > 1e-8 ||
            Math.abs(lastMovingOrientation.dot(view.quaternion)) < 1 - 1.25e-9
          if (force || cameraActive || projectionChanged || relit || transforming || sunDragging) {
            lastBounceActivity = now
            lastMovingPosition.copy(view.position)
            lastMovingOrientation.copy(view.quaternion)
          }
          const progress = Math.min(1, Math.max(0, (now - lastBounceActivity - bounceSettleDelay) / bounceSettleDuration))
          const amount = progress * progress * (3 - 2 * progress)
          if (settling.value !== amount) {
            settling.value = amount
            // Present the settling pass even if the navigation frames have
            // already run out on a high-refresh display.
            remainingFrames = Math.max(remainingFrames, 12)
          }
        }
        if (force || moved || projectionChanged || relit || selection || hadSelection || renderer.toneMappingExposure !== displayExposure ||
            aoStrength.value !== nextAoStrength) remainingFrames = live ? 24 : 32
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
        // A power or shadow switch invalidates old lighting. Keep history as
        // the sun moves so each new sky tint retains accumulated edge coverage.
        if ((finishesChanged || skyToggled || roomShadowConfigurationChanged || lampPowerChanged || updatedRegions) && !force) temporal.setSize(1, 1)
        if (live && force) {
          // Pay the first-use shader and vertex upload costs before the user
          // can turn toward unseen furniture. Restore culling for navigation.
          const culled = preview.scene.children.filter(object => object.isMesh && object.frustumCulled)
          culled.forEach(mesh => { mesh.frustumCulled = false })
          try { pipeline.render() } finally { culled.forEach(mesh => { mesh.frustumCulled = true }) }
        } else pipeline.render()
        if (rebuilt && force) {
          await refreshRegions()
          if (disposed || cancelled()) return
          regionsChanged = false
          if (adaptExposure) {
            adaptedStops = targetStops = meteredStops(view.position)
            renderer.toneMappingExposure = exposure * 2**adaptedStops
          }
          gi.volume.lightingNeedsUpdate = true
          temporal.setSize(1,1)
          pipeline.render()
        } else if (rebuilt) {
          refreshingRegions = true
          void refreshRegions()
            .catch(error => { if (!disposed && !cancelled()) onError(error.message) })
            .finally(() => { refreshingRegions = false })
        }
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
        return { rebuilt, relit, objectMoved, finishesChanged }
      },
    }
  } catch (error) {
    dispose()
    throw error
  }
}
