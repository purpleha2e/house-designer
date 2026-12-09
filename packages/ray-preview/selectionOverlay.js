export function createSelectionOverlay({ Scene, Mesh, MeshBasicMaterial }) {
  const handles = new Scene(), handleMeshes = new Map(), handleMaterials = new Map()
  function draw(renderer, camera, selection, encodeColor) {
    // The editor's Three revision uses different frustum APIs. Borrow its
    // handle geometry while drawing native WebGPU objects above the image.
    const visible = new Set()
    selection.traverseVisible(object => {
      if (!object.isMesh || !object.material?.visible) return
      let mesh = handleMeshes.get(object)
      if (!mesh) {
        mesh = new Mesh(object.geometry)
        mesh.matrixAutoUpdate = false
        mesh.frustumCulled = false
        handleMeshes.set(object, mesh)
        handles.add(mesh)
      }
      const original = object.material
      let material = handleMaterials.get(original)
      if (!material) { material = new MeshBasicMaterial(); handleMaterials.set(original, material) }
      if (original.color) {
        material.color.copy(original.color)
        encodeColor?.(material.color)
      }
      material.opacity = original.opacity
      material.transparent = original.transparent
      material.depthTest = original.depthTest
      material.depthWrite = original.depthWrite
      material.side = original.side
      mesh.material = material
      mesh.matrix.copy(object.matrixWorld)
      mesh.matrixWorldNeedsUpdate = true
      mesh.renderOrder = object.renderOrder
      visible.add(mesh)
    })
    for (const [object, mesh] of handleMeshes) if (!visible.has(mesh)) {
      handles.remove(mesh)
      handleMeshes.delete(object)
    }
    const autoClear = renderer.autoClear
    renderer.autoClear = false
    try {
      renderer.clearDepth()
      renderer.render(handles, camera)
    } finally { renderer.autoClear = autoClear }
  }
  function dispose() {
    for (const material of handleMaterials.values()) material.dispose()
    handles.clear()
    handleMeshes.clear()
    handleMaterials.clear()
  }
  return { draw, dispose }
}
