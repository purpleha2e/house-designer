import { syncDormerWindows } from './dormerWindows.ts'
import { openingBelongsToModel, syncWallOpenings } from './modelPlacement.ts'
import type { ModelDefinition } from './models/modelLibrary'
import type { FloorLevel, SurfaceMaterialAssignment } from './types'

export type ObjectDeletion = { modelIds?: string[]; wallIds?: string[]; roofIds?: string[] }

export function deleteProjectObjects(floors: FloorLevel[], assignments: SurfaceMaterialAssignment[],
  selection: ObjectDeletion, definitions: ReadonlyMap<string, ModelDefinition>) {
  const wallIds = new Set(selection.wallIds)
  const roofIds = new Set(selection.roofIds)
  const modelIds = new Set(selection.modelIds)
  const removedOpenings = new Map<string, Set<string>>()
  const nextFloors = floors.map(floor => {
    const walls = floor.walls.filter(wall => !wallIds.has(wall.id))
    const roofs = floor.roofs?.filter(roof => !roofIds.has(roof.id))
    const removedModels = floor.models.filter(model => modelIds.has(model.id) ||
      (model.wallAttachment && wallIds.has(model.wallAttachment.wallId)) ||
      (model.roofAttachment && roofIds.has(model.roofAttachment.roofId)))
    if (!removedModels.length && walls.length === floor.walls.length && roofs?.length === floor.roofs?.length) return floor

    const removedIds = new Set(removedModels.map(model => model.id))
    const removedBays = new Set(removedModels.flatMap(model => model.bayWindow ? [model.bayWindow.id] : []))
    for (const model of floor.models) {
      if ((model.linkedLightId && removedIds.has(model.linkedLightId)) ||
          (model.bayWindow && removedBays.has(model.bayWindow.id)) ||
          (model.dormerAttachment && removedIds.has(model.dormerAttachment.dormerId))) removedIds.add(model.id)
    }
    const models = floor.models.filter(model => !removedIds.has(model.id))
    const remainingWalls = walls.map(wall => {
      const removed = wall.openings?.filter(opening => openingBelongsToModel(opening, removedIds, wall.id))
      if (!removed?.length) return wall
      const ids = new Set(removed.map(opening => opening.id))
      removedOpenings.set(wall.id, ids)
      return { ...wall, openings: wall.openings!.filter(opening => !ids.has(opening.id)) }
    })
    const wallsChanged = walls.length !== floor.walls.length || remainingWalls.some((wall, index) => wall !== walls[index])
    const nextFloor = { ...floor, models, roofs: roofs?.length === floor.roofs?.length ? floor.roofs : roofs,
      walls: wallsChanged ? remainingWalls : floor.walls }
    return wallsChanged ? syncWallOpenings(nextFloor, definitions) : syncDormerWindows(nextFloor, definitions)
  })
  if (nextFloors.every((floor, index) => floor === floors[index])) return null
  return { floors: nextFloors, assignments: assignments.filter(({ target }) =>
    !('wallId' in target && wallIds.has(target.wallId)) && !(target.type === 'roof' && roofIds.has(target.roofId)) &&
    !(target.type === 'portal-floor' && removedOpenings.get(target.wallId)?.has(target.openingId))) }
}
