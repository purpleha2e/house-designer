import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useFrame, useThree, type RootState } from '@react-three/fiber'
import { Scene } from 'three'
import { createViewportSelection } from '../viewportSelection'

type VxgiRenderer = NonNullable<Awaited<ReturnType<typeof import('../vxgiViewport.js').openVxgiViewport>>>

export function VxgiViewport({ canvasRef, ready, finishRevision, aoStrength, roomLightShadowsEnabled, onUnavailable, live = false, adaptExposure, transforming, selection }: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  ready: boolean
  finishRevision: number
  aoStrength: number
  roomLightShadowsEnabled: () => boolean
  onUnavailable: () => void
  live?: boolean
  adaptExposure: boolean
  transforming: boolean
  selection?: string
}) {
  const scene = useThree(state => state.scene)
  // Preparation gates the initial snapshot. Background editor work (including
  // lamp updates) can briefly become pending again while that snapshot is valid.
  // Structural changes already unmount or re-key this viewport.
  const [hasPresented, setHasPresented] = useState(false)
  const canStart = ready || hasPresented
  const [overlay] = useState(() => ({ scene: new Scene(), selection: createViewportSelection() }))
  useLayoutEffect(() => () => overlay.selection.clear(), [overlay, selection])
  const frame = useRef<(view: RootState['camera'], width: number, height: number, exposure: number, aoStrength: number, adaptExposure: boolean, transforming: boolean, selection?: string, finishes?: string) => void>(() => {})
  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const started = performance.now()
    const status = { state: 'preparing', detail: '', live, firstFrameMs: 0, frames: 0, voxelBuilds: 0, lightUpdates: 0, transformUpdates: 0, finishUpdates: 0 }
    scene.userData.vxgiViewport = status
    let active = true, inFlight = 0, renderer: VxgiRenderer | undefined
    const fail = (message: string) => {
      if (!active || status.state === 'error') return
      status.state = 'error'
      status.detail = message
      canvas.hidden = true
      renderer?.dispose()
      onUnavailable()
    }
    if (canStart) {
      void import('../vxgiViewport.js').then(module => module.openVxgiViewport(scene, canvas, () => !active, fail, roomLightShadowsEnabled, live))
        .then(result => {
          if (!result) return
          if (!active || status.state === 'error') { result.dispose(); return }
          renderer = result
          frame.current = (view, width, height, exposure, aoStrength, adaptExposure, transforming, selection, finishes) => {
            const queueDepth = live && status.frames > 0 ? 2 : 1
            if (inFlight >= queueDepth || status.state === 'error' || width < 1 || height < 1) return
            inFlight++
            if (selection) overlay.selection.sync(scene, overlay.scene, selection)
            void result.render(view, width, height, exposure, status.frames === 0, aoStrength, selection ? overlay.scene : undefined, adaptExposure, transforming, finishes).then(presented => {
              if (!active || status.state === 'error' || !presented) return
              if (presented.rebuilt) status.voxelBuilds++
              if (presented.relit) status.lightUpdates++
              if (presented.objectMoved) status.transformUpdates++
              if (presented.finishesChanged) status.finishUpdates++
              if (status.frames++ === 0) {
                status.firstFrameMs = Math.round(performance.now() - started)
                status.state = 'ready'
                canvas.hidden = false
                setHasPresented(true)
              }
            }).catch(error => fail(error instanceof Error ? error.message : String(error)))
              .finally(() => { inFlight-- })
          }
        }).catch(error => fail(error instanceof Error ? error.message : String(error)))
    }
    return () => {
      active = false
      canvas.hidden = true
      frame.current = () => {}
      renderer?.dispose()
      delete scene.userData.vxgiViewport
    }
  }, [canvasRef, onUnavailable, canStart, roomLightShadowsEnabled, scene, live, overlay])

  useFrame(({ camera, size, gl }) => {
    const finishes = ready ? `${finishRevision}:${scene.userData.vxgiFinishRevision ?? 0}` : undefined
    frame.current(camera, Math.round(size.width), Math.round(size.height), gl.toneMappingExposure, aoStrength, adaptExposure, transforming, selection, finishes)
  }, 3)
  return null
}
