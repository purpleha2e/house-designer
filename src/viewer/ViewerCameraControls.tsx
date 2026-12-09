import { useContext, useEffect, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3 } from 'three'
import { applyCameraLook } from '../cameraLook'
import { getViewerMovement, type ViewerNavigationMode } from './viewerNavigation'
import { CameraInputTiming, markViewportNavigation } from '../viewportScheduling'
import { ViewerTouchContext, type createViewerTouchInput } from './viewerTouchInput'

export function ViewerCameraControls({ mode, headHeight, enabled, touchInput, editorTransforming, walkSpeed = 2.4 }: {
  mode: ViewerNavigationMode
  headHeight: number
  enabled: boolean
  touchInput?: ReturnType<typeof createViewerTouchInput>
  editorTransforming?: RefObject<boolean>
  walkSpeed?: number
}) {
  const { camera, gl } = useThree()
  const viewerTouch = useContext(ViewerTouchContext)
  const touch = touchInput ?? viewerTouch
  const touchOnly = editorTransforming !== undefined
  const keys = useRef(new Set<string>())
  const inputTiming = useRef(new CameraInputTiming())
  const resyncLook = useRef(false)
  const forward = useRef(new Vector3())
  const right = useRef(new Vector3())

  useEffect(() => {
    const canvas = gl.domElement
    let drag: { id: number; x: number; y: number; looking: boolean } | null = null
    const clear = () => {
      keys.current.clear()
      if (!touchOnly && drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id)
      drag = null
    }
    if (!enabled) { clear(); return }
    const down = (event: PointerEvent) => {
      if (drag || gl.xr.isPresenting || event.button !== 0 || editorTransforming?.current ||
        (touchOnly && event.pointerType !== 'touch')) return
      // A slow phone frame must not discard the start of a finger gesture.
      // Starting a drag only records its position; it cannot catch up movement.
      if (event.pointerType !== 'touch' && !inputTiming.current.accepts(event.timeStamp)) return
      const box = canvas.getBoundingClientRect()
      if (event.pointerType === 'touch' && event.clientX < box.left + box.width / 2) return
      markViewportNavigation()
      if (event.pointerType !== 'touch') canvas.focus({ preventScroll: true })
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, looking: !touchOnly }
      if (!touchOnly) {
        canvas.setPointerCapture(event.pointerId)
        event.preventDefault()
      }
    }
    const move = (event: PointerEvent) => {
      if (!drag || drag.id !== event.pointerId) return
      if (editorTransforming?.current) { drag = null; return }
      if (!drag.looking) {
        // A tap on the 3D editor must still be available for selection.
        if (Math.max(Math.abs(event.clientX - drag.x), Math.abs(event.clientY - drag.y)) <= 3) return
        drag.looking = true
      }
      const stale = event.pointerType === 'touch'
        ? performance.now() - event.timeStamp > 150
        : resyncLook.current || !inputTiming.current.accepts(event.timeStamp)
      if (stale) {
        resyncLook.current = false; drag.x = event.clientX; drag.y = event.clientY; return
      }
      resyncLook.current = false
      markViewportNavigation()
      const lookSensitivity = event.pointerType === 'touch' ? 0.006 : 0.003
      applyCameraLook(camera, -(event.clientX - drag.x) * lookSensitivity,
        -(event.clientY - drag.y) * lookSensitivity, Math.PI * .47)
      drag.x = event.clientX; drag.y = event.clientY
    }
    const up = (event: PointerEvent) => {
      if (!drag || drag.id !== event.pointerId) return
      const id = drag.id; drag = null
      if (!touchOnly && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    }
    const keyboard = (event: KeyboardEvent, pressed: boolean) => {
      if (pressed && !inputTiming.current.accepts(event.timeStamp)) return
      if (pressed && event.target instanceof Element && event.target.closest('input,textarea,select,button,[contenteditable="true"]')) return
      if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'].includes(event.code)) return
      if (pressed && mode === 'walk' && ['KeyQ', 'KeyE'].includes(event.code)) return
      event.preventDefault()
      if (pressed) { keys.current.add(event.code); markViewportNavigation() }
      else keys.current.delete(event.code)
    }
    const keyDown = (event: KeyboardEvent) => keyboard(event, true)
    const keyUp = (event: KeyboardEvent) => keyboard(event, false)
    const visibility = () => { if (document.hidden) clear() }
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    canvas.addEventListener('lostpointercapture', up)
    if (!touchOnly) {
      document.addEventListener('keydown', keyDown)
      document.addEventListener('keyup', keyUp)
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('blur', clear)
    return () => {
      clear()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('lostpointercapture', up)
      document.removeEventListener('keydown', keyDown)
      document.removeEventListener('keyup', keyUp)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('blur', clear)
    }
  }, [camera, editorTransforming, enabled, gl, mode, touchOnly])

  useFrame(({ camera: frameCamera }, delta) => {
    const timedDelta = inputTiming.current.frame(delta)
    // Thumb input is current held state, not a queued motion event. Keep it
    // usable below 10 FPS while limiting each step and skipping long pauses.
    const held = touch?.get()
    const thumbHeld = Boolean(held?.x || held?.y)
    const movementDelta = thumbHeld && delta > 0 && delta < .5
      ? Math.min(delta, .05) : timedDelta
    if (inputTiming.current.didStall) resyncLook.current = true
    if (!enabled || gl.xr.isPresenting || document.hidden || editorTransforming?.current || (touchOnly && !thumbHeld)) return
    if (keys.current.size || thumbHeld) markViewportNavigation()
    frameCamera.getWorldDirection(forward.current)
    right.current.setFromMatrixColumn(frameCamera.matrixWorld, 0)
    const movement = getViewerMovement(mode, keys.current, forward.current.toArray(), right.current.toArray(), held)
    const speed = (keys.current.has('ShiftLeft') || keys.current.has('ShiftRight')) ? 6 : walkSpeed
    frameCamera.position.addScaledVector(forward.current.set(...movement as [number, number, number]), speed * movementDelta)
    if (mode === 'walk') frameCamera.position.y = headHeight
  }, -1)
  return null
}
