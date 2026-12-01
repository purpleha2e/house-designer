import { useContext, useEffect, useLayoutEffect, useMemo, type ReactNode } from 'react'
import { Mesh, type MeshStandardMaterial, type Object3D } from 'three'
import { useThree } from '@react-three/fiber'
import { createWindowGeometry, disposeWindowGeometry, setSlidingSashOpening } from '../windowGeometry'
import { scaleWindowDesign, type WindowDesign } from '../windowDesign'
import { applyWindowFrameFinish } from '../windowFrameMaterial'
import { PbrEnvironmentContext } from '../pbrEnvironmentContext'

export function WindowMesh({ design, scale = 1, widthScale = 1, depthScale = 1, wallThickness, wireframe = false, sashOpening = 0,
  active = true, castsShadow = true, onObject, children }: { design: WindowDesign; scale?: number; widthScale?: number; wallThickness?: number;
    depthScale?: number; wireframe?: boolean; active?: boolean; castsShadow?: boolean; sashOpening?: number;
    children?: (object: Object3D) => ReactNode; onObject?: (object: Object3D) => () => void }) {
  const environment = useContext(PbrEnvironmentContext)
  const invalidate = useThree(state => state.invalidate)
  const sx = Math.max(0.001, scale * widthScale), sy = Math.max(0.001, scale), sz = Math.max(0.001, scale * depthScale)
  const object = useMemo(() => {
    // Rebuild at physical dimensions, then cancel the containing model transform.
    // This preserves frame thickness and fixed top lights when an instance is resized.
    const group = createWindowGeometry(scaleWindowDesign(design, sx, sy, sz), wallThickness)
    group.scale.set(1/sx, 1/sy, 1/sz)
    return group
  }, [design, sx, sy, sz, wallThickness])
  useLayoutEffect(() => {
    if (design.style !== 'sash') return
    setSlidingSashOpening(object, sashOpening)
    invalidate()
  }, [design.style, object, sashOpening, invalidate])
  const materials = useMemo(() => {
    const originals = new Map<MeshStandardMaterial, { opacity: number; transparent: boolean }>()
    object.traverse(child => {
      if (child instanceof Mesh) {
        for (const material of [child.material].flat()) originals.set(material, { opacity: material.opacity, transparent: material.transparent })
      }
    })
    return originals
  }, [object])
  useLayoutEffect(() => {
    object.traverse(child => {
      if (child instanceof Mesh) {
        child.receiveShadow = active
        child.castShadow = active && castsShadow && [child.material].flat().some(material => !materials.get(material)?.transparent)
      }
    })
  }, [object, materials, active, castsShadow])
  useEffect(() => {
    // Lighting changes update materials, never regenerate frame geometry.
    materials.forEach((original, material) => {
      if (!material.userData.houseDesignerSurfaceMaterialOverride) applyWindowFrameFinish(material, environment.map, environment.intensity)
      material.wireframe = wireframe
      material.opacity = original.opacity * (active ? 1 : 0.24)
      material.transparent = original.transparent || !active
      material.needsUpdate = true
    })
  }, [materials, environment, wireframe, active])
  useEffect(() => onObject?.(object), [object, onObject])
  useEffect(() => () => disposeWindowGeometry(object), [object])
  return <><primitive object={object} />{children?.(object)}</>
}
