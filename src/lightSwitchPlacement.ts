import type { FloorLevel, PlacedModel } from './types'
import type { ModelDefinition } from './models/modelLibrary'
import { defaultLightSwitchId, isLightSwitch } from './models/lightSwitch.ts'
import { fitWallMountedObject, getWallLength, getWallMountForPoint, getWallMountedObjectDisplayPoint } from './modelPlacement.ts'

type Definitions = ReadonlyMap<string, ModelDefinition>

function nearestSwitchMount(floor: FloorLevel, lamp: PlacedModel, definition: ModelDefinition, definitions: Definitions) {
  let best: ReturnType<typeof fitWallMountedObject> = null
  let bestDistance = Infinity
  const half = definition.width / 2
  for (const wall of floor.walls) {
    const projected = getWallMountForPoint(lamp.position, [wall], Infinity)
    if (!projected) continue
    const mount = fitWallMountedObject(definition, wall, projected.wallAttachment, {height: 1.2 - definition.height / 2})
    if (!mount) continue
    const blocked = (wall.openings ?? []).filter(o => o.bottom < mount.height + definition.height && o.bottom + o.height > mount.height)
      .map(o => [o.center-o.width/2-half-.01, o.center+o.width/2+half+.01])
    for (const other of floor.models) {
      const a = other.wallAttachment
      const otherPlate = definitions.get(other.modelId)
      if (!otherPlate || !isLightSwitch(otherPlate) || a?.wallId !== wall.id || (a.side ?? 1) !== mount.wallAttachment.side) continue
      const gap = half + otherPlate.width * other.scale * (other.widthScale ?? 1) / 2 + .025
      blocked.push([a.offset-gap, a.offset+gap])
    }
    const max = getWallLength(wall) - half
    // The closest point on the remaining solid wall is the projection or an
    // interval endpoint (including when openings and other plates overlap).
    for (const offset of [mount.wallAttachment.offset, ...blocked.flat()]) {
      if (offset < half || offset > max || blocked.some(([a,b]) => offset > a && offset < b)) continue
      const candidate = fitWallMountedObject(definition, wall, {...mount.wallAttachment, offset}, {height:mount.height})!
      const face = getWallMountedObjectDisplayPoint(wall, candidate.wallAttachment, 0)
      const distance = Math.hypot(face.x-lamp.position.x, face.y-lamp.position.y)
      if (distance < bestDistance) { best = candidate; bestDistance = distance }
    }
  }
  return best
}

/** Apply placement, links and pending wall mounts in the same edit as the lamp. */
export function pairNewLightSwitches(before: FloorLevel[], after: FloorLevel[], definitions: Definitions, createId: () => string) {
  const plate = definitions.get(defaultLightSwitchId) ?? [...definitions.values()].find(isLightSwitch)
  if (before === after) return after
  return after.map(floor => {
    const old = before.find(item => item.id === floor.id)
    if ((old === floor || (old?.models === floor.models && old.walls === floor.walls)) &&
        !floor.models.some(m => m.awaitingLightSwitch)) return floor
    const priorIds = new Set(old?.models.map(m => m.id))
    const lamps = floor.models.filter(m => definitions.get(m.modelId)?.isLight)
    let models = floor.models
    const replace = (model: PlacedModel, next: PlacedModel) => {
      if (models === floor.models) models = [...models]
      models[models.indexOf(model)] = next
    }
    for (const model of floor.models) {
      if (!isLightSwitch(definitions.get(model.modelId)) || priorIds.has(model.id) || lamps.some(l => l.id === model.linkedLightId)) continue
      const closest = lamps.reduce<PlacedModel | undefined>((best,lamp) => {
        const distance = (m: PlacedModel) => Math.hypot(m.position.x-model.position.x, m.position.y-model.position.y)
        return !best || distance(lamp)<distance(best) ? lamp : best
      }, undefined)
      if (closest || model.linkedLightId) replace(model,{...model, linkedLightId:closest?.id})
    }
    for (const lamp of lamps) {
      if (priorIds.has(lamp.id) && !lamp.awaitingLightSwitch) continue
      if (!models.some(m => isLightSwitch(definitions.get(m.modelId)) && m.linkedLightId === lamp.id)) {
        const mount = plate && nearestSwitchMount({...floor,models},lamp,plate,definitions)
        if (!mount || !plate) {
          if (!lamp.awaitingLightSwitch) replace(lamp,{...lamp,awaitingLightSwitch:true})
          continue
        }
        models = [...models,{...mount,id:createId(),modelId:plate.id,scale:1,linkedLightId:lamp.id}]
      }
      if (lamp.awaitingLightSwitch) replace(lamp,{...lamp,awaitingLightSwitch:undefined})
    }
    return models === floor.models ? floor : {...floor,models}
  })
}
