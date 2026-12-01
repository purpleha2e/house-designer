import { useLayoutEffect } from 'react'
import { useStore } from '@react-three/fiber'
import { Mesh, MeshBasicMaterial, SRGBColorSpace, VideoTexture, type Material, type Object3D } from 'three'
import type { MaterialVideoClip } from '../types'
import type { ModelMaterialRegion } from '../models/modelLibrary'
import { requestShaderWarmup } from '../shaderWarmupState'

/** A screen uses an unlit display material so decoded frames stay out of the lighting bake. */
export function VideoObjectMaterial({ clip, model, region, materialId }: {
  clip: MaterialVideoClip
  model: Object3D
  region: ModelMaterialRegion
  materialId: string
}) {
  const store = useStore()

  useLayoutEffect(() => {
    const video = document.createElement('video')
    video.muted = true
    video.loop = true
    video.playsInline = true
    video.preload = 'auto'
    const texture = new VideoTexture(video)
    texture.colorSpace = SRGBColorSpace
    const replacements = new Map<Material, MeshBasicMaterial>()
    const bindings: Array<{ mesh: Mesh; original: Material | Material[]; replacement: Material | Material[] }> = []

    const replace = (original: Material) => {
      if (!region.sourceMaterialNames.includes(original.name)) return original
      const existing = replacements.get(original)
      if (existing) return existing
      const screen = new MeshBasicMaterial({ name: original.name, side: original.side, map: texture, toneMapped: false })
      screen.userData.houseDesignerSurfaceMaterialOverride = materialId
      replacements.set(original, screen)
      return screen
    }

    const attach = () => {
      model.traverse(child => {
        if (!(child instanceof Mesh)) return
        const original = child.material
        const replacement = Array.isArray(original) ? original.map(replace) : replace(original)
        const changed = Array.isArray(original) && Array.isArray(replacement)
          ? original.some((item, index) => item !== replacement[index]) : replacement !== original
        if (changed) {
          child.material = replacement
          bindings.push({ mesh: child, original, replacement })
        }
      })
      if (bindings.length) requestShaderWarmup(store.getState().scene)
      store.getState().invalidate()
    }
    const syncPlayback = () => {
      if (document.hidden || store.getState().frameloop === 'never') video.pause()
      else void video.play().catch(() => { /* Keep the first frame when autoplay is blocked. */ })
    }
    const unsubscribe = store.subscribe((state, previous) => {
      if (state.frameloop !== previous.frameloop) syncPlayback()
    })
    document.addEventListener('visibilitychange', syncPlayback)
    video.addEventListener('loadeddata', attach, { once: true })
    video.src = clip.dataUrl
    syncPlayback()

    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', syncPlayback)
      video.removeEventListener('loadeddata', attach)
      for (const { mesh, original, replacement } of bindings) {
        if (mesh.material === replacement) mesh.material = original
      }
      for (const material of replacements.values()) material.dispose()
      texture.dispose()
      video.pause()
      video.removeAttribute('src')
      video.load()
      store.getState().invalidate()
    }
  }, [clip, materialId, model, region, store])

  return null
}
