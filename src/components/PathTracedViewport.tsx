import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Scene, Vector3, type Mesh, type Object3D } from 'three'
import { createViewportSelection } from '../viewportSelection'
import type { RayDriver } from '@habreno/ray-preview'
import { authoredViewportMaterial, isSelectionDecoration } from '../shaderWarmup'
import { hasViewportSurfaceVisibility } from '../viewportSurfaceVisibility'
import { isLightingGlazing } from '../lightingVisibility'
import { isBatchedModelSource } from '../importedModelBatching'
import { daylightSkyRadiance, daylightSunAppearance, type DaylightSkyMode } from '../daylightSky'
import { normalizeSunStrength } from '../sunStrength'
import type { IndirectLocalLight } from './IndirectLighting'
import type { IndirectLiveInput } from '../indirectLiveInput'

const off: IndirectLocalLight[] = []
const blocker = (mesh: Mesh) => mesh.userData.houseDesignerSunShadowBlocker === true || mesh.userData.houseDesignerRole === 'slab-shadow-cap'
const policy = {
  original: authoredViewportMaterial, cameraHidden: hasViewportSurfaceVisibility, glazing: isLightingGlazing, blocker,
  weights: `${import.meta.env.BASE_URL}render-models/oidn/rt_hdr_calb_cnrm.tza`,
  include(mesh: Mesh) {
    if (isSelectionDecoration(mesh) || !mesh.material || mesh.userData.houseDesignerRole === 'skybox') return false
    for (let p: Object3D | null = mesh; p; p = p.parent) {
      if (p.userData.indirectLightModel || p.userData.houseDesignerRole === 'model-batches' || p.userData.houseDesignerRole === 'lower-floor-reference') return false
      if (!p.visible && !(p === mesh && blocker(mesh)) && !isBatchedModelSource(p) && !hasViewportSurfaceVisibility(p)) return false
    }
    return true
  },
}
type Direction = { azimuth: number; elevation: number; strength?: number }
type Props = {
  canvasRef: RefObject<HTMLCanvasElement | null>
  ready: boolean
  revision: unknown
  selection?: string
  daylight: boolean
  lights: boolean
  direction: Direction
  previewDirection: RefObject<Direction | null>
  skyMode: DaylightSkyMode
  skyStrength: number
  lamps: IndirectLiveInput
  exposure: number
  adaptExposure: boolean
}

export function PathTracedViewport(props: Props) {
  const scene = useThree(state => state.scene)
  const [overlay] = useState(() => ({ scene: new Scene(), selection: createViewportSelection() }))
  useLayoutEffect(() => () => overlay.selection.clear(), [overlay, props.selection])
  const state = useRef({ driver: null as RayDriver | null, dirty: true, busy: false, error: false,
    materialRevision: -1, skyKey: '', input: { azimuth: 0, elevation: 0, sunPower: 0, sunColor: 0, sky: [0,0,0], lamps: off } })
  useLayoutEffect(() => {
    const current = state.current
    const canvas = props.canvasRef.current
    if (!canvas) return
    let active = true
    const status = { stage: 'loading', builds: 0, transformUpdates: 0, lightUpdates: 0, samples: 0, error: '', presented: false }
    scene.userData.pathPreview = status
    Object.assign(current, { dirty: true, error: false, busy: false })
    const fail = (reason: string) => {
      if (!active) return
      current.error = true
      status.error = reason
      status.presented = false
      canvas.hidden = true
    }
    void import('@habreno/ray-preview').then(async module => {
      if (!active) return
      const driver = await module.createRayPreview(canvas, policy, status, fail)
      if (active && !current.error) current.driver = driver
      else driver.dispose()
    }).catch(error => fail(String(error)))
    return () => {
      active = false
      canvas.hidden = true
      current.driver?.dispose()
      current.driver = null
      delete scene.userData.pathPreview
    }
  }, [scene, props.canvasRef])
  useLayoutEffect(() => {
    state.current.dirty = true
    if (!props.ready && props.canvasRef.current) {
      props.canvasRef.current.hidden = true
      if (scene.userData.pathPreview) scene.userData.pathPreview.presented = false
    }
  }, [props.ready, props.revision, props.canvasRef, scene])
  useFrame(({ camera, size }) => {
    const current = state.current, driver = current.driver, canvas = props.canvasRef.current
    if (!driver || !canvas || !props.ready || current.busy || current.error || size.width < 1 || size.height < 1) return
    // The wall renderer can attach its final meshes after the workers settle.
    // Trace the first scene only once the editor has presented that geometry.
    if (!scene.userData.pathPreview.builds && scene.userData.progressiveStartup?.phase !== 'full') return
    const dir = props.previewDirection.current ?? props.direction
    const strength = normalizeSunStrength(dir.strength ?? props.direction.strength)
    const key = [props.daylight, dir.elevation, props.skyMode, props.skyStrength, strength].join('/')
    const input = current.input
    input.azimuth = dir.azimuth
    input.elevation = dir.elevation
    input.lamps = props.lights ? props.lamps.get().lights : off
    if (key !== current.skyKey) {
      current.skyKey = key
      const sun = daylightSunAppearance(dir.elevation, props.skyMode)
      input.sunPower = props.daylight ? sun.intensity * strength : 0
      input.sunColor = sun.color.getHex()
      input.sky = [0, 0, 0]
      if (props.daylight) {
        const irradiance = new Vector3(...sun.color.toArray()).multiplyScalar(input.sunPower * Math.max(0, Math.sin(dir.elevation)))
        const direction = new Vector3()
        input.sky = []
        for (let row = 0; row < 32; row++) {
          direction.y = Math.sin(Math.PI * ((row + .5) / 32 - .5))
          const radiance = daylightSkyRadiance(direction, props.skyMode, props.skyStrength, irradiance, dir.elevation)
          input.sky.push(radiance.x, radiance.y, radiance.z, 1)
        }
      }
    }
    const fail = (error: unknown) => {
      if (current.driver !== driver) return
      current.error = true
      scene.userData.pathPreview.error = String(error)
      scene.userData.pathPreview.presented = false
      canvas.hidden = true
    }
    const revision = scene.userData.viewportMaterialRevision ?? 0
    if (current.dirty || revision !== current.materialRevision) {
      current.dirty = false
      current.materialRevision = revision
      current.busy = true
      void driver.syncScene(scene, camera, input).catch(fail).finally(() => {
        if (current.driver === driver) current.busy = false
      })
      const status = scene.userData.pathPreview
      if (status.stage === 'building' || status.stage === 'empty') {
        canvas.hidden = true
        status.presented = false
      }
      return
    }
    try {
      if (props.selection) overlay.selection.sync(scene, overlay.scene, props.selection)
      canvas.hidden = !driver.draw(camera, size.width, size.height, props.exposure, input, props.selection ? overlay.scene : undefined, props.adaptExposure)
      scene.userData.pathPreview.presented = !canvas.hidden
    }
    catch (error) { fail(error) }
  }, 3)
  return null
}
