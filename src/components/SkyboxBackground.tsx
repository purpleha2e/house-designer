import { useEffect, useState } from 'react'
import { useThree } from '@react-three/fiber'
import type { Texture } from 'three'
import { loadSkybox } from '../skyboxLibrary'

export function SkyboxBackground({ id, onError }: { id: string; onError: (message: string) => void }) {
  const [texture, setTexture] = useState<Texture>()
  const invalidate = useThree(state => state.invalidate)
  useEffect(() => {
    let active = true
    let loaded: Texture | undefined
    loadSkybox(id).then(result => {
      if (!active) { result.dispose(); return }
      loaded = result
      setTexture(result)
      invalidate()
    }).catch(() => { if (active) onError('Skybox unavailable. Choose a background in Settings.') })
    return () => { active = false; loaded?.dispose() }
  }, [id, invalidate, onError])
  return texture ? <primitive object={texture} attach="background" /> : <color attach="background" args={['#dae2ec']} />
}
