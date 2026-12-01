import { useLayoutEffect } from 'react'
import { useThree } from '@react-three/fiber'
import type { Object3D } from 'three'
import { installCatalogueGlazing } from '../windowGlazing'

export function CatalogueWindowGlazing({ object, depthScale = 1 }: { object: Object3D; depthScale?: number }) {
  const invalidate = useThree(state => state.invalidate)
  useLayoutEffect(() => {
    const restore = installCatalogueGlazing(object, depthScale)
    invalidate()
    return restore
  }, [object, depthScale, invalidate])
  return null
}
