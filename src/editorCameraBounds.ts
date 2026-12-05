import { Box3, Vector3, type PerspectiveCamera } from 'three'
import { MIN_FITTED_PLAN_SCALE } from './projectViewState.ts'
import type { ModelDefinition } from './models/modelLibrary.ts'
import { getRoofPanelLocalExtents, getRoofRidgeHeight, getRoofWorldPointFromLocal } from './roofBuildingGeometry.ts'
import { getModelHorizontalBounds, getStairOpeningPolygon } from './stairSlabOpenings.ts'
import type { FloorLevel, FloorplanViewportState, Point } from './types.ts'

export const CAMERA_MARGIN_METRES = 20

/** Authored geometry only. The renderer's sky, infinite ground and helpers must never enlarge navigation. */
export function modelCameraBounds(floors: readonly FloorLevel[], models: ReadonlyMap<string, ModelDefinition>, showImages: boolean, fallback?: Box3) {
  const bounds = new Box3()
  const point = new Vector3()
  const include = (plan: Point, bottom: number, top: number, pad = 0) => {
    bounds.expandByPoint(point.set(plan.x - pad, bottom, plan.y - pad))
    bounds.expandByPoint(point.set(plan.x + pad, top, plan.y + pad))
  }
  for (const floor of floors) {
    const base = floor.elevation
    for (const wall of floor.walls) {
      for (const end of [wall.start, wall.end]) include(end, base, base + wall.height, wall.thickness / 2)
    }
    for (const ring of floor.floorFootprints ?? []) {
      for (const vertex of ring) include(vertex, base - floor.slabThickness, base)
    }
    for (const roof of floor.roofs ?? []) {
      const extents = getRoofPanelLocalExtents(roof)
      const eaves = base + floor.roomHeight + (roof.heightOffset ?? 0)
      const ridge = eaves + getRoofRidgeHeight(roof)
      for (const x of [extents.minX, extents.maxX]) for (const y of [extents.minY, extents.maxY]) {
        include(getRoofWorldPointFromLocal(roof, { x, y }), eaves, ridge)
      }
    }
    for (const model of floor.models) {
      const definition = models.get(model.modelId)
      const bottom = base + (definition?.placement === 'ceiling-mounted' ? floor.roomHeight : model.wallOpeningBottom ?? model.height ?? 0)
      const top = bottom + (definition?.height ?? 0) * model.scale
      if (!definition) { include(model.position, bottom, top); continue }
      for (const corner of getStairOpeningPolygon(model.position, model.rotation, definition.width, definition.depth,
        model.scale, getModelHorizontalBounds(definition), model.widthScale, model.depthScale, model.mirrored)) {
        include(corner, bottom, top)
      }
    }
    const image = floor.groundImage
    if (showImages && image?.visible) {
      include(image.position, base, base)
      include({ x: image.position.x + image.width, y: image.position.y + image.length }, base, base)
    }
  }
  if (!bounds.isEmpty()) return bounds
  return fallback ?? bounds.expandByPoint(point.set(0, floors[0]?.elevation ?? 0, 0))
}

/** Project onto the 20 m shell around the nearest point of the model's bounding box. */
export function limitCameraPosition(position: Vector3, bounds: Box3) {
  const x = Math.max(bounds.min.x, Math.min(bounds.max.x, position.x))
  const y = Math.max(bounds.min.y, Math.min(bounds.max.y, position.y))
  const z = Math.max(bounds.min.z, Math.min(bounds.max.z, position.z))
  const dx = position.x - x, dy = position.y - y, dz = position.z - z
  const squared = dx * dx + dy * dy + dz * dz
  if (squared <= CAMERA_MARGIN_METRES ** 2 + 1e-8) return false
  const ratio = CAMERA_MARGIN_METRES / Math.sqrt(squared)
  position.set(x + dx * ratio, y + dy * ratio, z + dz * ratio)
  return true
}

type ViewSize = { width: number; height: number }

export function limitPlanViewport(view: FloorplanViewportState, size: ViewSize, pixelsPerMetre: number, bounds: Box3) {
  if (size.width <= 0 || size.height <= 0) return view
  const factor = pixelsPerMetre * view.scale
  const centre = new Vector3((size.width / 2 - view.x) / factor, bounds.min.y, (size.height / 2 - view.y) / factor)
  return limitCameraPosition(centre, bounds)
    ? { scale: view.scale, x: size.width / 2 - centre.x * factor, y: size.height / 2 - centre.z * factor }
    : view
}

export function framePlan(bounds: Box3, size: ViewSize, pixelsPerMetre: number) {
  const centre = bounds.getCenter(new Vector3())
  const span = bounds.getSize(new Vector3())
  const scale = Math.max(MIN_FITTED_PLAN_SCALE, Math.min(1,
    size.width * .85 / (Math.max(1, span.x) * pixelsPerMetre),
    size.height * .85 / (Math.max(1, span.z) * pixelsPerMetre)))
  return { scale, x: size.width / 2 - centre.x * pixelsPerMetre * scale, y: size.height / 2 - centre.z * pixelsPerMetre * scale }
}

export function framePerspectiveCamera(camera: PerspectiveCamera, bounds: Box3, headHeight?: number) {
  const centre = bounds.getCenter(new Vector3())
  const vertical = camera.getEffectiveFOV() * Math.PI / 360
  const halfAngle = Math.min(vertical, Math.atan(Math.tan(vertical) * camera.aspect))
  const radius = Math.max(2, bounds.getSize(new Vector3()).length() / 2)
  const distance = radius * 1.08 / Math.sin(halfAngle)
  camera.position.set(1, headHeight === undefined ? .85 : 0, 1).normalize().multiplyScalar(distance).add(centre)
  if (headHeight !== undefined) camera.position.y = headHeight
  limitCameraPosition(camera.position, bounds)
  camera.lookAt(centre)
  camera.updateMatrixWorld()
}
