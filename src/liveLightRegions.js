import { Data3DTexture, LinearFilter, RedFormat } from 'three-vxgi/webgpu'
import { texture3D } from 'three-vxgi/tsl'

// A cone can straddle both sides of a thin partition in the coarser mip
// levels. Label connected air in the architectural grid at its finest level.
// Exterior sky and an adjacent room's lamps cannot light a sealed, unlit room.
export function createLiveLightRegions() {
  const makeTexture = (data, x, y, z, linear=false) => {
    const result = new Data3DTexture(data, x, y, z)
    result.format = RedFormat
    if (linear) result.minFilter = result.magFilter = LinearFilter
    result.needsUpdate = true
    return result
  }
  const field = texture3D(makeTexture(new Uint8Array([255]),1,1,1))
  const daylight = texture3D(makeTexture(new Uint8Array([255]),1,1,1,true))
  let labels, grid, origin, cell, previousLights
  let worker, cancelBuild
  async function build(volume, occupancy) {
    grid = volume._gridSize.clone()
    origin = volume.boundsMinNode.value.clone()
    cell = volume.voxelSizeNode.value
    worker = new Worker(new URL('./liveDaylight.worker.js', import.meta.url), {type:'module'})
    try {
      const result = await new Promise((resolve, reject) => {
        cancelBuild = () => resolve(undefined)
        worker.onmessage = event => resolve(event.data)
        worker.onerror = event => reject(new Error(event.message))
        worker.postMessage({grid: {x:grid.x, y:grid.y, z:grid.z}, cell, occupancy}, [occupancy.buffer])
      })
      if (!result) return
      labels = result.labels
      field.value.dispose()
      field.value = makeTexture(new Uint8Array(labels.length), grid.x, grid.y, grid.z)
      daylight.value.dispose()
      daylight.value = makeTexture(result.daylight, grid.x, grid.y, grid.z, true)
    } finally {
      worker?.terminate()
      worker = undefined
      cancelBuild = undefined
    }
    previousLights = undefined
  }
  function update(lightPairs) {
    if (!labels) return
    const lit = new Set()
    for (const { light } of lightPairs) {
      if (light.isDirectionalLight || !light.visible || light.intensity <= 0) continue
      const x = Math.floor((light.position.x-origin.x)/cell)
      const y = Math.floor((light.position.y-origin.y)/cell)
      const z = Math.floor((light.position.z-origin.z)/cell)
      // A ceiling fitting may lie in the same voxel as the slab above it.
      for (const dy of [0,-1,1]) {
        if (x<0 || x>=grid.x || y+dy<0 || y+dy>=grid.y || z<0 || z>=grid.z) continue
        const label = labels[x + grid.x*(y+dy + grid.y*z)]
        if (label) { lit.add(label); break }
      }
    }
    const key = [...lit].sort((a,b)=>a-b).join(',')
    if (previousLights===key) return
    previousLights = key
    const data = field.value.image.data
    for (let i=0;i<data.length;i++) data[i] = labels[i]===1 ? 255 : lit.has(labels[i]) ? 128 : 0
    field.value.needsUpdate = true
  }
  function sample(volume, position, normal, texture=field) {
    const uvw = position.sub(volume.boundsMinNode).add(normal.mul(volume.voxelSizeNode.mul(1.3))).div(volume.volumeSizeNode)
    const outside = uvw.lessThan(0).any().or(uvw.greaterThan(1).any())
    return outside.select(1, texture.sample(uvw).level(0).r)
  }
  // Meter the daylight at the eye in world space. Looking at a bright window
  // cannot change exposure while standing still. Respect the editor's EV dial.
  function daylightExposure(position) {
    if (!labels) return 1
    const p = [(position.x-origin.x)/cell-.5,(position.y-origin.y)/cell-.5,(position.z-origin.z)/cell-.5]
    const [w,h,d] = [grid.x,grid.y,grid.z]
    const [x,y,z] = p.map(Math.floor)
    if (x<0 || x+1>=w || y<0 || y+1>=h || z<0 || z+1>=d) return 1
    const [fx,fy,fz] = p.map(v=>v-Math.floor(v))
    let level=0
    for (let dz=0; dz<2; dz++) for (let dy=0; dy<2; dy++) for (let dx=0; dx<2; dx++) {
      const i=x+dx+w*(y+dy+h*(z+dz))
      // Keep lamp-only regions at the authored exposure.
      const value=labels[i]===1 ? (daylight.value.image.data[i]/255)**2 : 1
      level+=value*(dx?fx:1-fx)*(dy?fy:1-fy)*(dz?fz:1-fz)
    }
    return 1/Math.sqrt(Math.max(1/16,level))
  }
  return { build, update, sample, daylightExposure, sky: (volume,position,normal)=>sample(volume,position,normal,daylight).pow2(),
    dispose() { cancelBuild?.(); worker?.terminate(); field.value.dispose(); daylight.value.dispose() } }
}
