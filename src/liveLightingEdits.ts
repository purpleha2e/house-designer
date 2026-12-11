import type { FloorLevel, PlacedModel } from './types'

const placementFields = new Set(['position', 'rotation', 'height', 'scale', 'widthScale', 'depthScale', 'flipped', 'mirrored'])
const lightFields = new Set(['lightPower', 'lightEnabled', 'lightColor', 'lightSpread', 'lightDistance', 'lightFalloff', 'lightDiameter', 'linkedLightId'])
const materialFields = new Set(['materialOverrides', 'materialTextureTransforms'])

export const canRelightModelPlacement = (model: PlacedModel) =>
  !model.wallAttachment && !model.bayWindow && !model.roofAttachment && !model.dormerAttachment

export function isModelMaterialUpdate(updates: Partial<PlacedModel>) {
  const keys = Object.keys(updates)
  return keys.length > 0 && keys.every(key => materialFields.has(key))
}

export function classifyVoxelFloorChange(previous: FloorLevel[], next: FloorLevel[], allowDoorMotion: boolean) {
  if (previous === next) return 'relight'
  let materialsChanged = false
  const compatible = previous.length === next.length && next.every((floor, i) => {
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
      const movable = canRelightModelPlacement(model) && canRelightModelPlacement(before)
      return [...new Set([...Object.keys(model), ...Object.keys(before)])].every(key => {
        const field = key as keyof PlacedModel
        if (model[field] === before[field]) return true
        if (materialFields.has(key)) {
          materialsChanged = true
          return true
        }
        return (allowDoorMotion && key === 'doorLeafAngles') || lightFields.has(key) ||
          (movable && placementFields.has(key))
      })
    })
  })
  return !compatible ? 'geometry' : materialsChanged ? 'materials' : 'relight'
}
