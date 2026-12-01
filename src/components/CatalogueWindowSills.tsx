import { useEffect, useMemo } from 'react'
import type { Box3 } from 'three'
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { defaultInternalSillProjection, defaultWindowCill, internalSillDepth } from '../windowDesign'
import { exteriorCillGeometry, internalSillGeometry, windowCillInset, windowSillHeight } from '../windowSillGeometry'

export function CatalogueWindowSills({ bounds, wallThickness, heightScale = 1, depthScale = 1, wireframe = false,
  exterior = true, active = true, castsShadow = true }: { bounds: Box3; wallThickness?: number; heightScale?: number; depthScale?: number; exterior?: boolean;
    wireframe?: boolean; active?: boolean; castsShadow?: boolean }) {
  const width = bounds.max.x - bounds.min.x
  const frameDepth = (bounds.max.z - bounds.min.z) * depthScale
  const depth = internalSillDepth(frameDepth, defaultInternalSillProjection, wallThickness)
  const inner = useMemo(() => toCreasedNormals(internalSillGeometry(width, depth), Math.PI / 6), [width, depth])
  const outer = useMemo(() => exteriorCillGeometry(width, defaultWindowCill), [width])
  useEffect(() => () => inner.dispose(), [inner])
  useEffect(() => () => outer.dispose(), [outer])
  const finish = <meshStandardMaterial color="#f4f3ee" roughness={.38} wireframe={wireframe} transparent={!active} opacity={active ? 1 : .24} />
  return <group position={[(bounds.max.x + bounds.min.x) / 2, bounds.min.y, bounds.max.z]} scale={[1, 1 / heightScale, 1 / depthScale]}>
    <mesh name="internal-sill" position={[0, windowSillHeight / 2, -frameDepth]} geometry={inner} castShadow={active && castsShadow} receiveShadow={active}>{finish}</mesh>
    {exterior && <mesh name="weather-sill" position={[0, windowSillHeight / 2, -windowCillInset]} geometry={outer} castShadow={active && castsShadow} receiveShadow={active}>{finish}</mesh>}
  </group>
}
