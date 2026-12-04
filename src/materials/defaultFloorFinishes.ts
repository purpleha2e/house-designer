// Public catalogue identities survive renames and folder moves.
export const concreteFlooringId = 'portal-material-9e625ccfb007111dee1f87d9584ebba2'
export const floorboardsId = 'portal-material-13e9f55301bad0141e95ba6554559006'
export const outdoorDirtId = 'portal-material-bd5c51084d382fb6334d2b3847d4ccf8'

export const defaultFloorMaterials = { groundFloorMaterialId: concreteFlooringId, upperFloorMaterialId: floorboardsId }
export const defaultFloorFinishId = (elevation: number, materials = defaultFloorMaterials) =>
  Math.abs(elevation) < 0.001 ? materials.groundFloorMaterialId : materials.upperFloorMaterialId
