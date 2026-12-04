import type { ReactNode } from 'react'

export const designSunLight = { color: '#fff8f1', intensity: 2.45 }

export function DesignLighting({ sun, background, showBackground = true }: { sun?: ReactNode; background?: string | null; showBackground?: boolean }) {
  return <>
    {showBackground && <color attach="background" args={[background ?? '#dae2ec']} />}
    <ambientLight color="#ffffff" intensity={sun ? 0.08 : 1.1} />
    <hemisphereLight
      color={sun ? '#edf3ff' : '#f5f8ff'}
      groundColor={sun ? '#455066' : '#bac0c7'}
      position={sun ? [0, 1, 0] : [0.25, 1, 0.12]}
      intensity={sun ? 0.65 : 0.8}
    />
    {sun ?? <directionalLight color="#fff8f1" intensity={1.04} position={[-3, 8, 5]} />}
  </>
}
