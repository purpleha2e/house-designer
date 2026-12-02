import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Box3, DirectionalLight, InstancedMesh, Mesh, Vector3 } from 'three'

/** Fit the shadow map and receiving plane to the visible preview, including asynchronously loaded assets. */
export function ObjectPreviewLighting({ fromBehind = false }: { fromBehind?: boolean }) {
  const key = useRef<DirectionalLight>(null!)
  const ground = useRef<Mesh>(null!)
  const { bounds, part, centre, size } = useMemo(() => ({
    bounds: new Box3(), part: new Box3(), centre: new Vector3(), size: new Vector3(),
  }), [])
  useFrame(({ scene }) => {
    bounds.makeEmpty()
    scene.updateMatrixWorld(true)
    scene.traverseVisible(object => {
      if (!(object instanceof Mesh) || object === ground.current) return
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      object.castShadow = materials.some(m => m.visible && (!m.transparent || m.opacity >= .98) && !(m.transmission > 0))
      object.receiveShadow = true
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
      if (object instanceof InstancedMesh && !object.boundingBox) object.computeBoundingBox()
      const box = object instanceof InstancedMesh ? object.boundingBox : object.geometry.boundingBox
      if (box) bounds.union(part.copy(box).applyMatrix4(object.matrixWorld))
    })
    ground.current.visible = !bounds.isEmpty()
    if (bounds.isEmpty()) return
    bounds.getCenter(centre)
    const radius = Math.max(.05, bounds.getSize(size).length() / 2)
    const light = key.current
    light.position.set(-1.4, 2.3, fromBehind ? -1.6 : 1.6).multiplyScalar(radius).add(centre)
    light.target.position.copy(centre)
    light.target.updateMatrixWorld()
    const camera = light.shadow.camera
    if (camera.right !== 1.5 * radius) {
      camera.right = camera.top = 1.5 * radius
      camera.left = camera.bottom = -camera.right
      camera.near = .1 * radius
      camera.far = 7 * radius
      camera.updateProjectionMatrix()
      // Offset receivers by the filtered shadow footprint as the preview changes scale.
      const shadowTexel = (camera.right - camera.left) / light.shadow.mapSize.x
      light.shadow.normalBias = 1.5 * shadowTexel
    }
    ground.current.position.set(centre.x, bounds.min.y - radius * .001, centre.z)
    ground.current.scale.setScalar(8 * radius)
  }, -1)
  return <>
    <hemisphereLight args={['#f4f8ff', '#c1b3a5', 1.05]} />
    <directionalLight ref={key} name="preview-key-light" castShadow intensity={2.6}
      shadow-mapSize-width={1024} shadow-mapSize-height={1024} shadow-bias={-.00015} />
    <mesh ref={ground} name="preview-shadow-ground" receiveShadow rotation={[-Math.PI / 2, 0, 0]} raycast={() => {}}>
      <planeGeometry /><shadowMaterial transparent opacity={.26} depthWrite={false} />
    </mesh>
  </>
}
