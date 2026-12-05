import type { ReactNode } from 'react'

export const designSunLight = { color: '#fff8f1', intensity: 2.05 }

export function DesignLighting({ sun, background, showBackground = true }: { sun?: ReactNode; background?: string | null; showBackground?: boolean }) {
  return <>
    {showBackground && <color attach="background" args={[background ?? '#dae2ec']} />}
    {/* The shadow toggle swaps the key light. Keep the fill consistent so
        ceilings and surfaces outside the sunbeam retain their colour. */}
    <ambientLight color="#ffffff" intensity={1.1} />
    <hemisphereLight
      color="#f5f8ff"
      groundColor="#bac0c7"
      position={[0.25, 1, 0.12]}
      intensity={0.8}
    />
    {sun ?? <directionalLight color="#fff8f1" intensity={1.04} position={[-3, 8, 5]} />}
  </>
}
