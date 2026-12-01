import { useCallback, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { FloorPlanImage } from '../assistant/floorPlanImport.ts'
import type { Point } from '../types.ts'

type Props = { image: FloorPlanImage; points: Point[]; onPick: (point: Point) => void; disabled: boolean }
type Camera = { center: Point; zoom: number }
const maxZoom = 8
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max))

function constrainCenter(center: Point, image: FloorPlanImage, size: Point, scale: number): Point {
  const insetX = Math.min(image.width / 2, size.x / (2 * scale))
  const insetY = Math.min(image.height / 2, size.y / (2 * scale))
  return {
    x: clamp(center.x, insetX, image.width - insetX),
    y: clamp(center.y, insetY, image.height - insetY),
  }
}

export function FloorPlanCalibration({ image, points, onPick, disabled }: Props) {
  const viewer = useRef<SVGSVGElement>(null)
  const drag = useRef<{ id: number; client: Point; center: Point; scale: number; moved: boolean } | null>(null)
  const [panning, setPanning] = useState(false)
  const [size, setSize] = useState<Point>({ x: image.width, y: image.height })
  const [camera, setCamera] = useState<Camera>({ center: { x: image.width / 2, y: image.height / 2 }, zoom: 1 })
  const fitScale = Math.min(size.x / image.width, size.y / image.height)
  const scale = fitScale * camera.zoom
  const center = constrainCenter(camera.center, image, size, scale)
  const visibleWidth = size.x / scale
  const visibleHeight = size.y / scale

  useLayoutEffect(() => {
    const element = viewer.current
    if (!element) return
    const measure = ({ width, height }: DOMRectReadOnly) => {
      if (width > 0 && height > 0) setSize({ x: width, y: height })
    }
    measure(element.getBoundingClientRect())
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const zoomBy = useCallback((factor: number, offset: Point = { x: 0, y: 0 }) => {
    setCamera(current => {
      const zoom = clamp(current.zoom * factor, 1, maxZoom)
      if (zoom === current.zoom) return current
      const oldScale = fitScale * current.zoom
      const nextScale = fitScale * zoom
      const focus = constrainCenter(current.center, image, size, oldScale)
      const shift = 1 / oldScale - 1 / nextScale
      return { center: constrainCenter({ x: focus.x + offset.x * shift, y: focus.y + offset.y * shift }, image, size, nextScale), zoom }
    })
  }, [fitScale, image, size])

  useLayoutEffect(() => {
    const element = viewer.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return
      event.preventDefault()
      if (!event.deltaY) return
      const bounds = element.getBoundingClientRect()
      zoomBy(event.deltaY < 0 ? 1.15 : 1 / 1.15, {
        x: event.clientX - bounds.left - bounds.width / 2,
        y: event.clientY - bounds.top - bounds.height / 2,
      })
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [zoomBy])

  const startDrag = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || drag.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, client: { x: event.clientX, y: event.clientY }, center, scale, moved: false }
  }
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const pointer = drag.current
    if (!pointer || pointer.id !== event.pointerId || camera.zoom === 1) return
    const dx = event.clientX - pointer.client.x
    const dy = event.clientY - pointer.client.y
    if (!pointer.moved && Math.hypot(dx, dy) < 4) return
    if (!pointer.moved) { pointer.moved = true; setPanning(true) }
    setCamera({ center: constrainCenter({ x: pointer.center.x - dx / pointer.scale, y: pointer.center.y - dy / pointer.scale }, image, size, scale), zoom: camera.zoom })
  }
  const finish = (event: PointerEvent<SVGSVGElement>, pick: boolean) => {
    const pointer = drag.current
    if (!pointer || pointer.id !== event.pointerId) return
    drag.current = null
    setPanning(false)
    if (!pick || pointer.moved || disabled || points.length >= 2 ||
        Math.hypot(event.clientX - pointer.client.x, event.clientY - pointer.client.y) >= 4) return
    const transform = event.currentTarget.getScreenCTM()
    if (!transform) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse())
    const x = point.x / image.width, y = point.y / image.height
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) onPick({ x, y })
  }

  return <div className="floor-plan-calibration">
    <div className="floor-plan-calibration-toolbar">
      <p>Scroll to zoom · Drag to pan</p>
      <div className="design-assistant-actions" role="group" aria-label="Floor plan zoom">
        <button type="button" aria-label="Zoom out" disabled={camera.zoom === 1} onClick={() => zoomBy(1 / 1.5)}>−</button>
        <span>{Math.round(camera.zoom * 100)}%</span>
        <button type="button" aria-label="Zoom in" disabled={camera.zoom === maxZoom} onClick={() => zoomBy(1.5)}>+</button>
        <button type="button" disabled={camera.zoom === 1}
          onClick={() => setCamera({ center: { x: image.width / 2, y: image.height / 2 }, zoom: 1 })}>Fit image</button>
      </div>
    </div>
    <svg ref={viewer} className="floor-plan-import-image" aria-label="Floor plan image"
      viewBox={`${center.x - visibleWidth / 2} ${center.y - visibleHeight / 2} ${visibleWidth} ${visibleHeight}`}
      style={{ cursor: panning ? 'grabbing' : !disabled && points.length < 2 ? 'crosshair' : camera.zoom > 1 ? 'grab' : 'default' }}
      onPointerDown={startDrag} onPointerMove={move} onPointerUp={event => finish(event, true)}
      onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)}>
      <image href={image.dataUrl} width={image.width} height={image.height} />
      {points.length === 2 && <line x1={points[0].x * image.width} y1={points[0].y * image.height}
        x2={points[1].x * image.width} y2={points[1].y * image.height} stroke="#c23432" strokeWidth="2" strokeDasharray="4 3"
        vectorEffect="non-scaling-stroke" pointerEvents="none" />}
      {points.map((point, index) => <circle key={index} cx={point.x * image.width} cy={point.y * image.height} r={4 / scale}
        fill="#c23432" stroke="white" vectorEffect="non-scaling-stroke" pointerEvents="none" />)}
    </svg>
  </div>
}
