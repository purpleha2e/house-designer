import { Data3DTexture, LinearFilter, RedFormat, RGFormat, RGBAFormat } from 'three-vxgi/webgpu'
import { mix, texture3D, vec2, vec3 } from 'three-vxgi/tsl'

// A cone can straddle both sides of a thin partition in the coarser mip
// levels. Label connected air in the architectural grid at its finest level.
// Exterior sky and an adjacent room's lamps cannot light a sealed, unlit room.
export function createLiveLightRegions() {
  const makeTexture = (data, x, y, z, format=RedFormat) => {
    const result = new Data3DTexture(data, x, y, z)
    result.format = format
    if (format !== RedFormat) result.minFilter = result.magFilter = LinearFilter
    result.needsUpdate = true
    return result
  }
  const field = texture3D(makeTexture(new Uint8Array([255,0,255,0]),1,1,1,RGBAFormat))
  const daylight = texture3D(makeTexture(new Uint8Array([255,255,255,255]),1,1,1,RGBAFormat))
  let labels, grid, origin, cell, previousLights
  let worker, cancelBuild
  async function build(volume, occupancy, live, groundElevation, isCurrent) {
    const nextGrid = volume._gridSize.clone()
    const nextOrigin = volume.boundsMinNode.value.clone()
    const nextCell = volume.voxelSizeNode.value
    worker ??= new Worker(new URL('./liveDaylight.worker.js', import.meta.url), {type:'module'})
    try {
      const result = await new Promise((resolve, reject) => {
        cancelBuild = () => resolve(undefined)
        worker.onmessage = event => resolve(event.data)
        worker.onerror = event => reject(new Error(event.message))
        const firstOutdoorRow = groundElevation === undefined ? 0 : Math.ceil((groundElevation-nextOrigin.y)/nextCell-.5)
        worker.postMessage({grid: nextGrid, cell: nextCell, occupancy, live, firstOutdoorRow}, [occupancy.buffer])
      })
      if (!result || !isCurrent()) return false
      grid = nextGrid
      origin = nextOrigin
      cell = nextCell
      labels = result.labels
      field.value.dispose()
      field.value = makeTexture(new Uint8Array(labels.length * (live ? 1 : 4)),
        grid.x, grid.y, grid.z, live ? RedFormat : RGBAFormat)
      daylight.value.dispose()
      daylight.value = makeTexture(result.daylight, grid.x, grid.y, grid.z, live ? RGFormat : RGBAFormat)
    } catch (error) {
      worker?.terminate()
      worker = undefined
      throw error
    } finally {
      // The walkthrough's skylight grid is built once. Keep the cache only
      // for the full VXGI mode, which refreshes it after edits.
      if (live) {
        worker?.terminate()
        worker = undefined
      } else if (worker) {
        worker.onmessage = worker.onerror = null
      }
      cancelBuild = undefined
    }
    previousLights = undefined
    return true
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
    if (field.value.format === RedFormat) {
      for (let i=0;i<labels.length;i++) data[i] = labels[i]===1 ? 255 : lit.has(labels[i]) ? 128 : 0
    } else {
      const skyData = daylight.value.image.data
      for (let i=0;i<labels.length;i++) {
        const index = i * 4
        // Keep connected daylight and lamp-only rooms distinct. Give solid
        // voxels little weight so interpolation primarily reads the room air.
        const weight = skyData[index+1] === 255 ? 255 : 8
        data[index] = labels[i] === 1 ? weight : 0
        data[index+1] = labels[i] !== 1 && lit.has(labels[i]) ? weight : 0
        data[index+2] = weight
      }
    }
    field.value.needsUpdate = true
  }
  function sample(volume, position, normal, sky=false, exterior, uprightReceiver) {
    const uvw = position.sub(volume.boundsMinNode).add(normal.mul(volume.voxelSizeNode.mul(1.3))).div(volume.volumeSizeNode)
    const outside = uvw.lessThan(0).any().or(uvw.greaterThan(1).any())
    if (!sky) return outside.select(1, field.sample(uvw).level(0).r)
    const weighted = daylight.sample(uvw).level(0)
    const pair = exterior ? exterior.and(weighted.a.greaterThan(.0001)).select(weighted.ba, weighted.rg) : weighted.rg
    const view = pair.x.div(pair.y.max(.0001)).pow2()
    if (!uprightReceiver) return outside.select(1, view)

    // A horizontal slab or sill can put the lowest vertical samples in the
    // dark voxel row beneath the receiving surface. Read slightly higher on
    // the same side and preserve a small falloff at the contact.
    const height = volume.voxelSizeNode.mul(.8).div(volume.volumeSizeNode.y)
    const above = daylight.sample(uvw.add(vec3(0, height, 0))).level(0).rg
    const adjacentView = above.x.div(above.y.max(.0001)).pow2()
    const correction = normal.y.abs().smoothstep(.2, .6).oneMinus().mul(uprightReceiver)
      .mul(exterior.or(uvw.y.add(height).greaterThan(1)).select(0, 1))
      .mul(view.smoothstep(0, .004))
    const softened = mix(view, view.max(adjacentView.mul(.9)), correction)
    return outside.select(1, softened)
  }
  function lighting(volume, position, normal) {
    const cell = volume.voxelSizeNode
    const uvw = position.sub(volume.boundsMinNode).add(normal.mul(cell.mul(1.3))).div(volume.volumeSizeNode)
    const outside = uvw.lessThan(0).any().or(uvw.greaterThan(1).any())
    const weighted = field.sample(uvw).level(0).rgb.toConst()
    return outside.select(vec2(1,0), weighted.rg.div(weighted.b.max(.001)))
  }
  function floorProbeOffset(volume, position) {
    const cell = volume.voxelSizeNode
    // The support channel distinguishes solid architecture from air. Sample
    // above the floor slab and use differences to find the room side of a wall.
    const point = position.add(vec3(0, cell.mul(1.35), 0)).sub(volume.boundsMinNode).div(volume.volumeSizeNode)
    const step = vec3(cell).div(volume.volumeSizeNode)
    const open = axis => {
      const direction = axis.mul(step)
      const near = daylight.sample(point.add(direction.mul(.8))).level(0).g
      const far = daylight.sample(point.add(direction.mul(1.5))).level(0).g
      return near.min(far.mul(.85).add(.15))
    }
    const away = vec2(open(vec3(1,0,0)).sub(open(vec3(-1,0,0))),
      open(vec3(0,0,1)).sub(open(vec3(0,0,-1))))
    const length = away.length()
    const weight = length.smoothstep(.09, .56)
    const shift = away.div(length.max(.001)).mul(cell.mul(1.65).min(.3)).mul(weight)
    return { shift, weight }
  }
  // Meter the daylight at the eye in world space. Looking at a bright window
  // cannot change exposure while standing still. Respect the editor's EV dial.
  function roomExposure(position, skyPower) {
    if (!labels) return 1
    const p = [(position.x-origin.x)/cell-.5,(position.y-origin.y)/cell-.5,(position.z-origin.z)/cell-.5]
    const [w,h,d] = [grid.x,grid.y,grid.z]
    const [x,y,z] = p.map(Math.floor)
    if (x<0 || x+1>=w || y<0 || y+1>=h || z<0 || z+1>=d) return 1
    const [fx,fy,fz] = p.map(v=>v-Math.floor(v))
    const data=daylight.value.image.data
    const stride = daylight.value.format === RGFormat ? 2 : 4
    let gain=0, total=0
    for (let dz=0; dz<2; dz++) for (let dy=0; dy<2; dy++) for (let dx=0; dx<2; dx++) {
      const i=x+dx+w*(y+dy+h*(z+dz))
      const skyView = (data[i*stride]/data[i*stride+1])**2
      // A room lit only by lamps gets at most half a stop. Outdoor air stays
      // at base exposure, including at night.
      const lampOnly = 1 + (Math.SQRT2-1)*(1-skyView)
      const value = labels[i]===1 && skyPower>0
        ? 1 + (1-skyView)*(1/Math.sqrt(Math.max(1/16, Math.min(1,skyView*skyPower))) - 1)
        : lampOnly
      const weight=(dx?fx:1-fx)*(dy?fy:1-fy)*(dz?fz:1-fz)*data[i*stride+1]
      gain+=value*weight
      total+=weight
    }
    return total > 0 ? gain/total : 1
  }
  return { build, update, sample, lighting, roomExposure, floorProbeOffset,
    sky: (volume, position, normal, exterior, uprightReceiver) => sample(volume, position, normal, true, exterior, uprightReceiver),
    dispose() { cancelBuild?.(); worker?.terminate(); worker = undefined; field.value.dispose(); daylight.value.dispose() } }
}
