import { Box3, BoxGeometry, Matrix4, Mesh, MeshStandardMaterial, Vector3, type Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const glazingThickness = .03
const sheetThickness = .004

/** Two 4 mm sheets around a 22 mm cavity. Dimensions are physical metres. */
export function doubleGlazingGeometry(width: number, height: number) {
  const offset = (glazingThickness - sheetThickness) / 2
  const front = new BoxGeometry(width, height, sheetThickness).translate(0, 0, offset)
  const back = new BoxGeometry(width, height, sheetThickness).translate(0, 0, -offset)
  const unit = mergeGeometries([front, back])!
  front.dispose()
  back.dispose()
  return unit
}

/** Upgrade a mounted catalogue clone without changing the cached GLB or its mounting bounds. */
export function installCatalogueGlazing(root: Object3D, depthScale: number) {
  root.updateWorldMatrix(true, true)
  const inverseRoot = root.matrixWorld.clone().invert()
  const bounds = new Box3()
  const panes: { mesh: Mesh; box: Box3; transform: Matrix4 }[] = []
  root.traverse(child => {
    if (!(child instanceof Mesh)) return
    const transform = new Matrix4().multiplyMatrices(inverseRoot, child.matrixWorld)
    child.geometry.computeBoundingBox()
    const box = child.geometry.boundingBox!.clone().applyMatrix4(transform)
    bounds.union(box)
    if (/glass/i.test(child.name) || [child.material].flat().some(m => /glass/i.test(m.name))) panes.push({ mesh: child, box, transform })
  })
  if (bounds.isEmpty()) return
  const restore: (() => void)[] = []
  if (!panes.length) {
    // One catalogue window includes the frame and glazing bars alone.
    const material = new MeshStandardMaterial({ name: 'Window glass', color: '#b8dfec', transparent: true, opacity: .17, depthWrite: false })
    const mesh = new Mesh(undefined, material)
    mesh.name = 'window-glass'
    const box = bounds.clone()
    box.min.x += .05; box.max.x -= .05
    box.min.y += .05; box.max.y -= .05
    root.add(mesh)
    panes.push({ mesh, box, transform: new Matrix4() })
    restore.push(() => { root.remove(mesh); mesh.geometry.dispose(); material.dispose() })
  }
  for (const { mesh, box, transform } of panes) {
    const size = box.getSize(new Vector3()), centre = box.getCenter(new Vector3())
    const geometry = doubleGlazingGeometry(size.x, size.y).scale(1, 1, 1 / depthScale)
      .translate(centre.x, centre.y, centre.z).applyMatrix4(transform.clone().invert())
    const original = mesh.geometry
    mesh.geometry = geometry
    restore.push(() => { mesh.geometry = original; geometry.dispose() })
  }
  return () => { for (let i = restore.length - 1; i >= 0; i--) restore[i]() }
}
