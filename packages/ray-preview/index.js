import { createSelectionOverlay } from './selectionOverlay.js'
import {
  ACESFilmicToneMapping, Color, DataTexture, DataUtils, DoubleSide, HalfFloatType, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, PerspectiveCamera, RectAreaLight, RenderTarget, Scene, SpotLight, TextureSource, Vector3, WebGPURenderer,
} from 'three/webgpu'
import { OIDNDenoiser, TRANSMISSIVE_BACKGROUND_ENVIRONMENT, WebGPUPathTracer } from 'three-gpu-pathtracer/webgpu'
import { GenerateMeshBVHWorker } from 'three-mesh-bvh/worker'
import GeometryWorker from 'three-mesh-bvh/src/workers/generateMeshBVH.worker.js?worker'
import { initUNetFromURL } from 'oidn-webgpu'
import { MeshBVH } from 'three-mesh-bvh/src/core/MeshBVH.js'

class PreviewWorker extends GenerateMeshBVHWorker {
  getWorker() { return new GeometryWorker() }
  async generate(geometry, options) {
    // A worker round trip costs more than building a box or a strip of trim.
    // Yield periodically even when the entire batch consists of small pieces.
    if ((geometry.index?.count ?? geometry.attributes.position.count) > 384) return super.generate(geometry, options)
    if (performance.now() - (this.lastYield ?? 0) > 3) {
      await new Promise(resolve => setTimeout(resolve, 0))
      this.lastYield = performance.now()
    }
    return new MeshBVH(geometry, options)
  }
}

// Older projects use a 6 cm bulb. The Sun subtends 0.53 degrees.
const lampRadius = .03
const sunDistance = 20000
const sunRadiusRatio = Math.tan(.53 * Math.PI / 360)

function sameAttribute(a, b) {
  if (a === b) return true
  if (!a || !b || a.itemSize !== b.itemSize || a.normalized !== b.normalized || a.offset !== b.offset ||
      a.data?.stride !== b.data?.stride) return false
  const aa = a.array, bb = b.array
  if (aa.constructor !== bb.constructor || aa.length !== bb.length) return false
  return aa === bb || aa.every((value, i) => value === bb[i])
}

// A floor reconciliation may recreate an identical ceiling or slab when
// only a chair moved. Preserve its already-built tree after an exact check.
function sameGeometry(a, b) {
  if (!a || a.drawRange.start !== b.drawRange.start || a.drawRange.count !== b.drawRange.count ||
      a.groups.length !== b.groups.length || !sameAttribute(a.index, b.index)) return false
  if (!a.groups.every((g,i) => g.start === b.groups[i].start && g.count === b.groups[i].count &&
    g.materialIndex === b.groups[i].materialIndex)) return false
  const keys = Object.keys(a.attributes)
  return keys.length === Object.keys(b.attributes).length && keys.every(key => sameAttribute(a.attributes[key], b.attributes[key]))
}

function makeLamps(slots) {
  const lights = []
  for (const slot of slots) {
    if (slot.power <= 0) continue
    // Two hemispheres give an omnidirectional bulb a finite shadow source.
    const directions = slot.kind === 'point' ? [-1, 1] : [0]
    for (const direction of directions) {
      const lamp = new SpotLight(slot.color, slot.power / (4 * Math.PI), slot.distance,
        direction ? Math.PI / 2 - .0001 : slot.angle, direction ? .0001 : slot.penumbra, slot.falloff)
      lamp.radius = Number.isFinite(slot.diameter) ? Math.max(0, slot.diameter / 2) : lampRadius
      lamp.position.fromArray(slot.position)
      lamp.target.position.fromArray(slot.target)
      if (direction) lamp.target.position.copy(lamp.position).y += direction
      lights.push(lamp, lamp.target)
    }
  }
  return lights
}

/** The editor owns its geometry, textures and materials. BVH construction
 * reorders indices, so only private geometry copies go to the workers. */
export async function createRayPreview(canvas, policy, status, fail) {
  const started = performance.now()
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter) throw Error('Path tracing requires a WebGPU adapter')
  const renderer = new WebGPURenderer({ canvas, antialias: false, trackTimestamp: true,
    requiredLimits: { maxStorageBuffersPerShaderStage: adapter.limits.maxStorageBuffersPerShaderStage,
      maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
      maxBufferSize: adapter.limits.maxBufferSize } })
  let tracer, denoiser, device, disposed = false, building = false
  // Sample the linear traced image before display exposure, including window
  // and lamp light. A small async read leaves the progressive render running.
  let meter, reading = false, meterVersion = 0, lastMeter = 0, lastExposureUpdate = 0, meteredComplete = false
  let targetStops = 0, adaptedStops = 0
  function meterExposure(now) {
    meter ??= new RenderTarget(32, 16, { type: HalfFloatType, depthBuffer: false })
    tracer.renderTo(meter, { resize: false })
    lastMeter = now
    reading = true
    const version = meterVersion
    void renderer.readRenderTargetPixelsAsync(meter, 0, 0, meter.width, meter.height).then(pixels => {
      if (disposed || version !== meterVersion) return
      let sum = 0, weights = 0
      for (let y = 0; y < meter.height; y++) for (let x = 0; x < meter.width; x++) {
        const i = 4 * (y * meter.width + x)
        const luminance = .2126 * DataUtils.fromHalfFloat(pixels[i]) + .7152 * DataUtils.fromHalfFloat(pixels[i+1])
          + .0722 * DataUtils.fromHalfFloat(pixels[i+2])
        if (!Number.isFinite(luminance)) continue
        const u = (x + .5)/meter.width - .5, v = (y + .5)/meter.height - .5
        const weight = 1 + 2*Math.exp(-8*(u*u + v*v))
        sum += weight*Math.log2(Math.max(2**-16, luminance))
        weights += weight
      }
      if (weights) targetStops = Math.max(0, Math.min(2, Math.log2(.12) - sum/weights))
    }).catch(error => { if (!disposed) fail(String(error)) }).finally(() => { reading = false })
  }
  const scene = new Scene(), camera = new PerspectiveCamera()
  const selectionOverlay = createSelectionOverlay({ Scene, Mesh, MeshBasicMaterial })
  const geometries = new Map(), materials = new Map(), meshes = new Map()
  const finishKeys = new WeakMap()
  let skyTexture
  const smallTextures = new Map(), smallSources = new WeakMap()
  const solid = new MeshStandardMaterial({ color: 0xeeeeee, side: DoubleSide })
  const absent = new MeshStandardMaterial({ transparent: true, opacity: 0, side: DoubleSide })
  const gpuError = event => { if (!disposed) fail(event.error.message) }
  function release() {
    device?.removeEventListener('uncapturederror', gpuError)
    tracer?.dispose()
    meter?.dispose()
    denoiser?.dispose()
    for (const { geometry } of geometries.values()) geometry.dispose()
    for (const material of materials.values()) material.dispose()
    skyTexture?.dispose()
    for (const entry of smallTextures.values()) entry.texture.dispose()
    selectionOverlay.dispose()
    solid.dispose()
    absent.dispose()
    for (const mesh of meshes.values()) if (mesh.isInstancedMesh) mesh.dispose()
    scene.clear()
    void renderer.dispose().catch(() => {})
  }
  function dispose() {
    if (disposed) return
    disposed = true
    // The worker batch still owns the BVH inputs until setScene settles.
    if (!building) release()
  }
  try {
    await renderer.init()
    if (!renderer.backend.isWebGPUBackend) throw Error('Path tracing requires WebGPU compute shaders')
    device = renderer.backend.device
    status.adapter = [adapter.info?.vendor, adapter.info?.architecture, adapter.info?.description].filter(Boolean).join(' ')
    device.addEventListener('uncapturederror', gpuError)
    renderer.onDeviceLost = () => { if (!disposed) fail('The WebGPU device was lost') }
    renderer.toneMapping = ACESFilmicToneMapping
    tracer = new WebGPUPathTracer(renderer)
    tracer.setBVHWorker(PreviewWorker)
    tracer.maxBounces = 6
    tracer.maxSamples = 12
    tracer.targetFrameTime = 12
    tracer.frameBudget = 65536
    tracer.transmissiveBackground = TRANSMISSIVE_BACKGROUND_ENVIRONMENT
    denoiser = new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: policy.weights, maxTileSize: 256 })
    denoiser.addEventListener('error', event => {
      status.denoiseError = event.error.message
      tracer.setDenoiser(null)
    })
    tracer.setDenoiser(denoiser)
    tracer.addEventListener('progress', event => {
      status.stage = event.stage
      if (event.samples) status.samples = event.samples.avg
    })
    status.completedFrames = 0
    tracer.addEventListener('complete', () => {
      status.stage = 'complete'
      status.completedFrames++
      status.renderMs = Math.round(tracer.getRenderTime())
    })
  } catch (error) { dispose(); throw error }

  const sun = new RectAreaLight(0xffffff, 1, 2 * sunDistance * sunRadiusRatio, 2 * sunDistance * sunRadiusRatio)
  sun.isCircular = true
  scene.add(sun)
  let lamps = [], lampSlots, skySource, sunKey = '', width = 0, height = 0
  let geometryReady = false, forceDraw = false, drewSelection = false
  let pixelBudget = 360000
  const world = new Matrix4(), projection = new Matrix4(), origin = new Vector3()
  function syncLighting(input) {
    let relight = false
    if (input.lamps !== lampSlots) {
      lampSlots = input.lamps
      if (lamps.length) scene.remove(...lamps)
      lamps = makeLamps(lampSlots)
      if (lamps.length) scene.add(...lamps)
      relight = true
    }
    const nextSun = [input.azimuth, input.elevation, input.sunPower, input.sunColor].join('/')
    if (nextSun !== sunKey) {
      sunKey = nextSun
      const horizontal = sunDistance * Math.cos(input.elevation)
      sun.position.set(horizontal * Math.cos(input.azimuth), sunDistance * Math.sin(input.elevation), horizontal * Math.sin(input.azimuth))
      sun.lookAt(origin)
      sun.intensity = input.sunPower / (Math.PI * sunRadiusRatio ** 2)
      sun.color.setHex(input.sunColor)
      sun.visible = sun.intensity > 0
      sun.updateMatrixWorld(true)
      relight = true
    }
    if (input.sky !== skySource) {
      skySource = input.sky
      if (input.sky.length === 3) {
        scene.environment = new Color().fromArray(input.sky)
      } else {
        skyTexture ??= new DataTexture(new Uint16Array(input.sky.length), 1, input.sky.length / 4)
        skyTexture.type = HalfFloatType
        skyTexture.image.data.set(input.sky.map(value => DataUtils.toHalfFloat(value)))
        skyTexture.needsUpdate = true
        scene.environment = skyTexture
      }
      scene.background = scene.environment
      if (geometryReady) tracer.updateEnvironment()
    }
    if (relight && geometryReady) {
      for (const lamp of lamps) lamp.updateMatrixWorld(true)
      tracer.updateLights()
      status.samples = 0
      status.stage = 'rendering'
      status.lightUpdates++
    }
  }

  function finish(attached, visited) {
    const original = policy.original(attached)
    if (!original?.colorWrite || (!original.visible && !policy.cameraHidden(original))) return absent
    let copy = materials.get(original)
    if (visited.has(original)) return copy
    visited.add(original)
    const maps = Object.entries(original).filter(([, value]) => value?.isTexture)
    const signature = [original.version, original.color?.getHex(), original.emissive?.getHex(), original.emissiveIntensity,
      original.roughness, original.metalness, original.opacity, original.transparent, original.alphaTest, original.transmission,
      ...maps.map(([slot, texture]) => [slot, texture.uuid, texture.version, texture.rotation, ...texture.repeat, ...texture.offset].join('/'))].join('|')
    if (copy && finishKeys.get(original) === signature) return copy
    copy?.dispose()
    if (policy.glazing(original)) {
      copy = new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0, transmission: 1, ior: 1.5, thickness: 0 })
    } else if (original.isMeshStandardMaterial) {
      copy = (original.isMeshPhysicalMaterial ? new MeshPhysicalMaterial() : new MeshStandardMaterial()).copy(original)
    } else if (original.isMeshBasicMaterial) {
      copy = new MeshStandardMaterial({ color: original.color, map: original.map, opacity: original.opacity,
        transparent: original.transparent, alphaMap: original.alphaMap, alphaTest: original.alphaTest })
    } else { visited.delete(original); return absent }
    copy.visible = true
    copy.side = DoubleSide
    copy.lightMap = null
    copy.envMap = null
    // The full-resolution textures remain in the editor. Bound the second
    // renderer's atlas and share resized image data across UV transforms.
    for (const [slot, texture] of Object.entries(copy)) {
      if (!texture?.isTexture || texture.isCompressedTexture || texture.isDataTexture || texture.isCubeTexture ||
        texture.isRenderTargetTexture || texture.isVideoTexture) continue
      const image = texture.image
      const longest = Math.max(image?.width ?? 0, image?.height ?? 0)
      if (longest <= 768) continue
      const key = [texture.version, texture.rotation, ...texture.repeat, ...texture.offset].join('/')
      let entry = smallTextures.get(texture)
      if (entry?.key !== key) {
        entry?.texture.dispose()
        let source = smallSources.get(texture.source)
        if (!source || source.bitmap !== image || source.version !== texture.version) {
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(image.width * 768 / longest))
          canvas.height = Math.max(1, Math.round(image.height * 768 / longest))
          const context = canvas.getContext('2d')
          if (!context) continue
          context.drawImage(image, 0, 0, canvas.width, canvas.height)
          source = { image: new TextureSource(canvas), bitmap: image, version: texture.version }
          smallSources.set(texture.source, source)
        }
        const small = texture.clone()
        small.source = source.image
        small.needsUpdate = true
        entry = { texture: small, key }
        smallTextures.set(texture, entry)
      }
      copy[slot] = entry.texture
    }
    materials.set(original, copy)
    finishKeys.set(original, signature)
    return copy
  }

  async function syncScene(source, view, input) {
    source.updateMatrixWorld(true)
    const seen = new Set(), usedGeometry = new Set(), usedMaterials = new Set(), changedMeshes = []
    let topology = false, transforms = false, finishes = false
    source.traverse(object => {
      if (!object.isMesh || !object.geometry?.attributes.position?.count || !policy.include(object)) return
      const blocker = policy.blocker(object)
      const originals = Array.isArray(object.material) ? object.material : [object.material]
      const copies = originals.map(material => blocker ? solid : finish(material, usedMaterials))
      if (copies.every(material => material === absent)) return
      const g = object.geometry
      const version = [g.index?.version, g.drawRange.start, g.drawRange.count, JSON.stringify(g.groups),
        ...Object.values(g.attributes).map(attribute => attribute.version ?? attribute.data?.version)].join('/')
      let cached = geometries.get(g)
      let mesh = meshes.get(object)
      if (cached?.version !== version) {
        const previous = mesh?.userData.sourceGeometry
        const reuse = !cached && previous !== g && sameGeometry(previous, g)
        if (cached) cached.geometry.dispose()
        cached = { version, geometry: reuse ? mesh.geometry : g.clone() }
        geometries.set(g, cached)
      }
      usedGeometry.add(g)
      if (!mesh || mesh.geometry !== cached.geometry || (mesh.isInstancedMesh && mesh.count !== object.count)) {
        if (geometryReady) changedMeshes.push([mesh ? 'changed' : 'added', object.userData.houseDesignerRole ?? object.name, g.attributes.position.count])
        if (mesh) { scene.remove(mesh); if (mesh.isInstancedMesh) mesh.dispose() }
        mesh = object.isInstancedMesh ? new InstancedMesh(cached.geometry, copies[0], object.count) : new Mesh(cached.geometry, copies[0])
        mesh.matrixAutoUpdate = false
        meshes.set(object, mesh)
        scene.add(mesh)
        topology = true
      }
      mesh.userData.sourceGeometry = g
      seen.add(object)
      const previous = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      if (copies.length !== previous.length || copies.some((m, i) => previous[i] !== m)) finishes = true
      mesh.material = Array.isArray(object.material) ? copies : copies[0]
      if (!mesh.matrix.equals(object.matrixWorld)) {
        mesh.matrix.copy(object.matrixWorld)
        mesh.matrixWorldNeedsUpdate = true
        transforms = true
      }
      if (mesh.isInstancedMesh && mesh.userData.instanceVersion !== object.instanceMatrix.version) {
        mesh.instanceMatrix.copy(object.instanceMatrix)
        mesh.instanceColor = object.instanceColor?.clone() ?? null
        mesh.userData.instanceVersion = object.instanceMatrix.version
        transforms = true
      }
    })
    for (const [object, mesh] of meshes) if (!seen.has(object)) {
      if (geometryReady) changedMeshes.push(['removed', object.userData.houseDesignerRole ?? object.name])
      scene.remove(mesh)
      if (mesh.isInstancedMesh) mesh.dispose()
      meshes.delete(object)
      topology = true
    }
    const liveCopies = new Set([...usedGeometry].map(g => geometries.get(g).geometry))
    for (const [original, cached] of geometries) if (!usedGeometry.has(original)) {
      if (!liveCopies.has(cached.geometry)) cached.geometry.dispose()
      geometries.delete(original)
    }
    for (const [original, copy] of materials) if (!usedMaterials.has(original)) {
      copy.dispose()
      materials.delete(original)
    }
    syncLighting(input)
    if (topology || !geometryReady) {
      if (changedMeshes.length) status.geometryChanges = changedMeshes.slice(0, 15)
      status.stage = 'building'
      geometryReady = false
      if (!meshes.size) { status.stage = 'empty'; return }
      camera.copy(view, false)
      let triangles = 0
      for (const mesh of meshes.values()) triangles += (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3 * (mesh.count ?? 1)
      if (status.builds === 0 && triangles > 350000) {
        tracer.useMegakernel(true)
        tracer.maxBounces = 6
        tracer.clampDirect = 8
        tracer.clampIndirect = 3
        tracer.frameBudget = 4096
      }
      building = true
      const buildStarted = performance.now()
      try { await tracer.setScene(scene, camera) }
      finally { building = false; if (disposed) release() }
      if (disposed) return
      status.builds++
      status.buildMs = Math.round(performance.now() - buildStarted)
      status.meshes = meshes.size
      status.triangles = triangles
      // Spend a bounded number of pixels on the interactive denoised result.
      // The large house still contributes all its geometry and all six bounces.
      pixelBudget = triangles > 350000 ? 160000 : 360000
      tracer.maxSamples = status.targetSamples = triangles > 350000 ? 24 : 12
      width = 0
      geometryReady = true
    } else {
      if (transforms) { tracer.updateTransforms(); status.transformUpdates++ }
      if (finishes) tracer.updateMaterials()
    }
  }
  function draw(view, w, h, exposure, input, selection, adaptExposure = false) {
    if (disposed || !geometryReady) return
    syncLighting(input)
    view.updateMatrixWorld()
    if (!world.equals(view.matrixWorld) || !projection.equals(view.projectionMatrix)) {
      camera.copy(view, false)
      world.copy(view.matrixWorld)
      projection.copy(view.projectionMatrix)
      tracer.updateCamera()
    }
    if (w !== width || h !== height) {
      width = w
      height = h
      const scale = Math.min(1, Math.sqrt(pixelBudget / (w * h)), 960 / Math.max(w, h))
      renderer.setSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), false)
      forceDraw = true
    }
    const now = performance.now()
    if (adaptExposure) {
      const elapsed = Math.min(.25, (now-lastExposureUpdate)/1000)
      const rate = targetStops < adaptedStops ? 3 : 1.25
      adaptedStops += (targetStops-adaptedStops)*(1-Math.exp(-elapsed*rate))
      if (Math.abs(targetStops-adaptedStops) < .001) adaptedStops = targetStops
      exposure *= 2**adaptedStops
    } else if (reading || adaptedStops || targetStops) {
      meterVersion++
      adaptedStops = targetStops = 0
    }
    lastExposureUpdate = now
    const exposureChanged = renderer.toneMappingExposure !== exposure
    renderer.toneMappingExposure = exposure
    // Denoising finishes asynchronously. Present the completed texture once
    // before idling, so the completion event and the image agree.
    const sampling = forceDraw || !tracer.complete || status.stage !== 'complete'
    if (sampling) tracer.renderSample()
    else if (exposureChanged || selection || drewSelection) tracer.renderTo(null)
    forceDraw = false
    const presented = status.stage === 'rendering' || status.stage === 'denoising' || status.stage === 'complete'
    if (!adaptExposure || sampling) meteredComplete = false
    if (presented && adaptExposure && !reading && now-lastMeter > 250 && !meteredComplete) {
      meterExposure(now)
      meteredComplete = !sampling
    }
    if (presented && selection) {
      selectionOverlay.draw(renderer, camera, selection)
    }
    drewSelection = !!selection
    if (presented && !status.firstFrameMs) status.firstFrameMs = Math.round(performance.now() - started)
    return presented
  }
  return { syncScene, draw, dispose }
}
