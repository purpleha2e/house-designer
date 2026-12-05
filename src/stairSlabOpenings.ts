import type { FloorLevel, Point } from './types.ts'
import { getStairLayout } from './stairDesign.ts'
import { getStairGuardrailOpening } from './stairGuardrails.ts'
import { fitStairOpeningFootprints } from './stairOpeningFit.ts'
import { coverStairOpening, type StairCoverProfile } from './stairFloorCoverage.ts'
import type {
  ModelDefinition,
  ModelHorizontalBounds,
} from './models/modelLibrary.ts'

const STAIR_SLAB_REACH_TOLERANCE_METERS = 0.1

export function getStairOpeningPolygon(
  position: Point,
  rotation: number,
  width: number,
  depth: number,
  scale: number,
  localBounds?: ModelHorizontalBounds,
  widthScale = 1,
  depthScale = 1,
  mirrored = false,
) {
  const sourceMinX = (localBounds?.minX ?? -width / 2) * scale * widthScale
  const sourceMaxX = (localBounds?.maxX ?? width / 2) * scale * widthScale
  const minX = mirrored ? -sourceMaxX : sourceMinX
  const maxX = mirrored ? -sourceMinX : sourceMaxX
  const minZ = (localBounds?.minZ ?? -depth / 2) * scale * depthScale
  const maxZ = (localBounds?.maxZ ?? depth / 2) * scale * depthScale
  const cosine = Math.cos(rotation)
  const sine = Math.sin(rotation)

  return [
    { x: minX, y: minZ },
    { x: maxX, y: minZ },
    { x: maxX, y: maxZ },
    { x: minX, y: maxZ },
  ].map((point) => ({
    x: position.x + point.x * cosine - point.y * sine,
    y: position.y + point.x * sine + point.y * cosine,
  }))
}

export function getModelHorizontalBounds(
  definition: ModelDefinition,
): ModelHorizontalBounds | undefined {
  const bounds = definition.localBounds

  if (!bounds) {
    return undefined
  }

  const nativeWidth = bounds.maxX - bounds.minX
  const nativeDepth = bounds.maxZ - bounds.minZ
  const scaleX = definition.normalizeToDimensions
    ? definition.width / Math.max(nativeWidth, 0.0001)
    : 1
  const scaleZ = definition.normalizeToDimensions
    ? definition.depth / Math.max(nativeDepth, 0.0001)
    : 1

  return {
    maxX: bounds.maxX * scaleX,
    maxZ: bounds.maxZ * scaleZ,
    minX: bounds.minX * scaleX,
    minZ: bounds.minZ * scaleZ,
  }
}

export function getStairSlabOpenings(
  lowerFloor: FloorLevel,
  upperFloor: FloorLevel | null,
  floors: FloorLevel[],
  modelDefinitions: ReadonlyMap<string, ModelDefinition>,
) {
  return getStairSlabProfile(lowerFloor, upperFloor, floors, modelDefinitions).openings
}

export const CEILING_VERTICAL_OVERLAP_METERS = 0.02

export function getStairCeilingProfile(lower: FloorLevel, upper: FloorLevel | null, floors: FloorLevel[],
  definitions: ReadonlyMap<string, ModelDefinition>) {
  const bottom = lower.elevation + lower.roomHeight - CEILING_VERTICAL_OVERLAP_METERS
  const { openings, bevels } = getStairSlabProfile(lower, upper, floors, definitions, upper ? upper.elevation - bottom : 0)
  const ceilingOpenings = bevels.length ? [...openings, ...bevels.map(bevel => bevel.outline)] : openings
  return { slabOpenings: openings, bevels, ceilingOpenings }
}

export function getStairSlabProfile(
  lowerFloor: FloorLevel, upperFloor: FloorLevel | null, floors: FloorLevel[],
  modelDefinitions: ReadonlyMap<string, ModelDefinition>, bevelDepth = 0, measure = false,
): StairCoverProfile {
  const slabBottom = lowerFloor.elevation + lowerFloor.roomHeight
  const borderingWalls = [...lowerFloor.walls, ...(upperFloor?.walls ?? [])]

  const result: StairCoverProfile = { openings: [], bevels: [], length: 0 }
  result.openings = floors.flatMap((modelFloor) => {
    if (modelFloor.elevation > lowerFloor.elevation + 0.0001) {
      return []
    }

    return modelFloor.models.flatMap((model) => {
      const definition = modelDefinitions.get(model.modelId)

      if (definition?.objectType !== 'stairs' || (!measure && (model.stairFloorCoverage ?? 0) >= 100)) {
        return []
      }

      const scale = model.scale || 1
      const widthScale = model.widthScale || 1
      const depthScale = model.depthScale || 1
      const stairTop = modelFloor.elevation + definition.height * scale
      const isOnLowerFloor = modelFloor.id === lowerFloor.id

      if (
        !isOnLowerFloor &&
        stairTop < slabBottom - STAIR_SLAB_REACH_TOLERANCE_METERS
      ) {
        return []
      }

      const design = definition.stairDesign
      // Preserve legacy full apertures. An adjusted cut follows the placed
      // stair's ascent even for flipped catalogue stairs and higher slabs.
      const useFlip = measure || (isOnLowerFloor && design) || (model.stairFloorCoverage ?? 0) > 0
      const rotation = model.rotation + (useFlip && model.flipped ? Math.PI : 0)
      const opening = isOnLowerFloor && upperFloor && design?.upperGuardrail
        ? getStairGuardrailOpening(design, getStairLayout(design))
        : null
      const outlines = opening ? [opening.polygon.map(p => ({ x: p.x, y: p.z }))] : definition.stairFootprint
      let fitted: Point[][]
      if (outlines?.length) {
        const cosine = Math.cos(rotation), sine = Math.sin(rotation)
        fitted = outlines.flatMap(polygon => fitStairOpeningFootprints(polygon.map(point => {
          const x = point.x * scale * widthScale * (model.mirrored ? -1 : 1), z = point.y * scale * depthScale
          return { x: model.position.x + x * cosine - z * sine, y: model.position.y + x * sine + z * cosine }
        }), borderingWalls, opening?.fixedEdges))
      } else {
        fitted = fitStairOpeningFootprints(getStairOpeningPolygon(
          model.position,
          rotation,
          definition.width,
          definition.depth,
          scale,
          getModelHorizontalBounds(definition),
          widthScale,
          depthScale,
          model.mirrored === true,
        ), borderingWalls)
      }
      const profile = coverStairOpening(fitted, model, definition, rotation, bevelDepth, measure)
      result.bevels.push(...profile.bevels)
      result.length += profile.length
      return profile.openings
    })
  })
  return result
}
