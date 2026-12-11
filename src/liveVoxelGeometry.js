import { BoxGeometry, Layers, Matrix4, Vector3 } from 'three-vxgi/webgpu'
import { collectSceneTriangles, TRIANGLE_STRIDE } from 'three-vxgi/addons/lighting/vxgi/VXGISceneCollector.js'

// Save the building occupancy for the skylight solve. Full VXGI then adds
// detailed furniture to the bounce volume. Live adds simplified bounds so
// moving furniture only requires updating its triangle ranges.
export function createVoxelGeometry(detailLayer) {
  const detailed = detailLayer !== undefined
  const box = detailed ? null : new BoxGeometry(1, 1, 1)
  const architectureLayers = new Layers(), detailLayers = new Layers()
  if (detailed) detailLayers.set(detailLayer)
  const parts = new Map(), ranges = new Map()
  let collectionOptions
  const centre = new Vector3(), size = new Vector3(), point = new Vector3()
  const minimumSize = new Vector3(.012, .012, .012)
  let staticCount = 0, dynamicKernel
  let snapshots = []
  function add(display, material) {
    if (!material?.visible || material.transparent && material.opacity < .5) return
    if (!display.geometry.boundingBox) display.geometry.computeBoundingBox()
    const bounds = display.geometry.boundingBox
    if (!bounds || bounds.isEmpty()) return
    bounds.getCenter(centre)
    bounds.getSize(size)
    if (Math.max(size.x, size.y, size.z) < .04) return
    size.max(minimumSize)
    const local = new Matrix4().makeScale(size.x, size.y, size.z).setPosition(centre)
    parts.set(display, { display, local, previous: new Matrix4() })
  }
  function collect(scene, options) {
    collectionOptions = options
    ranges.clear()
    const capture = (layers, offset = 0) => ({ ...options, layers,
      onMeshRange(mesh, start, end) { ranges.set(mesh, { start: offset + start, length: end - start, layers }) },
    })
    if (detailed) {
      architectureLayers.mask = options.layers.mask & ~detailLayers.mask
      const building = collectSceneTriangles(scene, capture(architectureLayers))
      const furniture = collectSceneTriangles(scene, capture(detailLayers, building.data.length))
      staticCount = building.count
      const data = new Float32Array(building.data.length + furniture.data.length)
      data.set(building.data)
      data.set(furniture.data, building.data.length)
      return { data, count: building.count + furniture.count }
    }
    const building = collectSceneTriangles(scene, capture(options.layers))
    staticCount = building.count
    let offset = building.data.length
    const triangles = box.index.count / 3
    const data = new Float32Array(offset + parts.size * triangles * TRIANGLE_STRIDE)
    data.set(building.data)
    for (const part of parts.values()) {
      part.previous.copy(part.display.matrixWorld)
      part.offset = offset
      part.vertices = new Float32Array(triangles * 9)
      for (let i = 0; i < triangles; i++, offset += TRIANGLE_STRIDE) {
        for (let k = 0; k < 3; k++) {
          const vertex = i*3+k
          point.fromBufferAttribute(box.attributes.position, box.index.getX(vertex)).applyMatrix4(part.local)
          point.toArray(part.vertices, vertex*3)
          point.applyMatrix4(part.previous).toArray(data, offset+k*4)
        }
        writeProxyFinish(part.display, data, offset)
      }
    }
    return { data, count: data.length / TRIANGLE_STRIDE }
  }
  function writeProxyFinish(mesh, data, offset) {
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    material.color.toArray(data, offset + 12)
    data[offset + 15] = material.side
    if (material.emissive) material.emissive.toArray(data, offset + 16)
  }
  function updateFinishes(volume, meshes) {
    const buffer = volume._triangleAttribute
    if (!buffer || !collectionOptions) return false
    const patches = []
    for (const mesh of meshes) {
      const range = ranges.get(mesh), part = parts.get(mesh)
      if (part?.vertices) {
        const length = part.vertices.length / 9 * TRIANGLE_STRIDE
        const data = buffer.array.slice(part.offset, part.offset + length)
        for (let i = 0; i < length; i += TRIANGLE_STRIDE) {
          writeProxyFinish(mesh, data, i)
          if (data[i + 15] !== buffer.array[part.offset + i + 15]) return false
        }
        patches.push({ start:part.offset, data })
      } else if (range) {
        const { start, length, layers } = range
        const single = { traverseVisible(visit) { if (mesh.visible) visit(mesh) } }
        const { data } = collectSceneTriangles(single, { ...collectionOptions, layers })
        if (data.length !== length) return false
        for (let i = 0; i < length; i += TRIANGLE_STRIDE) {
          // Texture changes can affect alpha cutouts. Keep the old voxel IDs
          // only when the new records cover the same triangles in the same order.
          for (let j = 0; j < 12; j++) if (data[i + j] !== buffer.array[start + i + j]) return false
          if (data[i + 15] !== buffer.array[start + i + 15]) return false
        }
        patches.push({ start, data })
      }
    }
    for (const { start, data } of patches) {
      if (!data.length) continue
      buffer.array.set(data, start)
      buffer.addUpdateRange(start, data.length)
      buffer.needsUpdate = true
    }
    return true
  }
  function releaseSnapshots() {
    for (const { snapshot } of snapshots) snapshot.destroy()
    snapshots = []
    dynamicKernel?.dispose()
    dynamicKernel = undefined
  }
  function copyOccupancy(device, restore) {
    const encoder = device.createCommandEncoder()
    for (const { working, snapshot } of snapshots) {
      encoder.copyBufferToBuffer(restore ? snapshot : working, 0, restore ? working : snapshot, 0, working.size)
    }
    device.queue.submit([encoder.finish()])
  }
  function build(renderer, volume, kernels) {
    releaseSnapshots()
    const movingCount = volume._triangleCount - staticCount
    if (!movingCount) {
      if (staticCount) renderer.compute(kernels.voxelize)
      return
    }
    if (staticCount) {
      const building = volume._createVoxelizeKernel(0, staticCount)
      renderer.compute(building)
      building.dispose()
    }
    const device = renderer.backend.device
    const attributes = detailed ? [volume._occupancyAttribute] : [volume._occupancyAttribute, volume._triangleIdAttribute]
    for (const attribute of attributes) {
      const working = renderer.backend.get(attribute).buffer
      const snapshot = device.createBuffer({ size: working.size, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST })
      snapshots.push({ working, snapshot })
    }
    copyOccupancy(device, false)
    dynamicKernel = volume._createVoxelizeKernel(staticCount, movingCount)
    renderer.compute(dynamicKernel)
  }
  function update(renderer, volume) {
    const buffer = volume._triangleAttribute
    if (!buffer) return false
    let changed = false
    for (const part of parts.values()) {
      if (!part.vertices?.length || part.previous.equals(part.display.matrixWorld)) continue
      const matrix = part.previous.copy(part.display.matrixWorld)
      let offset = part.offset
      for (let j = 0; j < part.vertices.length; offset += TRIANGLE_STRIDE) {
        for (let k = 0; k < 3; k++, j += 3) point.fromArray(part.vertices, j).applyMatrix4(matrix).toArray(buffer.array, offset + k * 4)
      }
      buffer.addUpdateRange(part.offset, offset - part.offset)
      changed = true
    }
    if (changed) {
      buffer.needsUpdate = true
      const kernels = volume._getKernels()
      copyOccupancy(renderer.backend.device, true)
      renderer.compute(dynamicKernel)
      renderer.compute(kernels.resolve)
      for (const kernel of kernels.opacityMips) renderer.compute(kernel)
      volume.lightingNeedsUpdate = true
    }
    return changed
  }
  async function readArchitecture(renderer, volume) {
    if (!snapshots.length) return new Uint32Array(await renderer.getArrayBufferAsync(volume._occupancyAttribute))
    const { device } = renderer.backend, source = snapshots[0].snapshot
    const staging = device.createBuffer({ size: source.size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
    try {
      const encoder = device.createCommandEncoder()
      encoder.copyBufferToBuffer(source,0,staging,0,source.size)
      device.queue.submit([encoder.finish()])
      await staging.mapAsync(GPUMapMode.READ)
      return new Uint32Array(staging.getMappedRange().slice(0))
    } finally { staging.destroy() }
  }
  return { add, remove: mesh => parts.delete(mesh), collect, build, update, updateFinishes, readArchitecture,
    dispose() { releaseSnapshots(); box?.dispose() } }
}
