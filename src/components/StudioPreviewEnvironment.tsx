import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useThree } from '@react-three/fiber'
import type { Texture } from 'three'
import { createStudioEnvironment } from '../materials/studioEnvironment'
import { PbrEnvironmentContext } from '../pbrEnvironmentContext'

export function StudioPreviewEnvironment({ children, intensity = .55 }: {
  children: ReactNode | ((ready: boolean) => ReactNode); intensity?: number
}) {
  const { gl, invalidate } = useThree()
  const [map, setMap] = useState<Texture | null>(null)
  useEffect(() => {
    let target: ReturnType<typeof createStudioEnvironment> | undefined
    const timer = window.setTimeout(() => {
      target = createStudioEnvironment(gl)
      setMap(target.texture)
      invalidate()
    }, 0)
    return () => { window.clearTimeout(timer); target?.dispose() }
  }, [gl, invalidate])
  const environment = useMemo(() => ({ map, intensity }), [map, intensity])
  return <PbrEnvironmentContext.Provider value={environment}>
    {typeof children === 'function' ? children(!!map) : children}
  </PbrEnvironmentContext.Provider>
}
