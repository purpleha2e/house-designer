import type { FloorLevel } from './types'

const placementFields = new Set(['position', 'rotation', 'height', 'scale', 'widthScale', 'depthScale', 'flipped', 'mirrored'])
const lightFields = new Set(['lightPower', 'lightEnabled', 'lightColor', 'lightSpread', 'lightDistance', 'lightFalloff', 'lightDiameter', 'linkedLightId'])

export function canRelightFloorChanges(previous: FloorLevel[], next: FloorLevel[], allowPlacement: boolean) {
  if (previous === next) return true
  return previous.length === next.length && next.every((floor, i) => {
    const old = previous[i]
    if (old === floor) return true
    const sameRooms = old.rooms === floor.rooms || old.rooms?.length === floor.rooms?.length &&
      floor.rooms.every((room, j) => room.signature === old.rooms[j].signature && room.ceilingMode === old.rooms[j].ceilingMode)
    if (old.id !== floor.id || old.walls !== floor.walls || old.roofs !== floor.roofs || !sameRooms ||
        old.floorFootprints !== floor.floorFootprints || old.elevation !== floor.elevation || old.roomHeight !== floor.roomHeight ||
        old.slabThickness !== floor.slabThickness || old.ceilingMode !== floor.ceilingMode || old.models.length !== floor.models.length) return false
    return floor.models.every((model, j) => {
      const before = old.models[j]
      if (model === before) return true
      const movable = allowPlacement && !model.wallAttachment && !model.bayWindow && !model.roofAttachment && !model.dormerAttachment
      return [...new Set([...Object.keys(model), ...Object.keys(before)])].every(key =>
        lightFields.has(key) || (movable && placementFields.has(key)) || model[key as keyof typeof model] === before[key as keyof typeof model])
    })
  })
}
