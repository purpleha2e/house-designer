import { ObjectPreviewLighting } from './ObjectPreviewLighting'
import { Component, Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls, useGLTF } from '@react-three/drei'
import { ACESFilmicToneMapping, Box3, InstancedMesh, Mesh, Sphere, Vector3, type Group, type Material, type Texture } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { getDoorMaterialIds } from '../doorDesign'
import { getModelAssetUrl, isBundledWindow, type ModelDefinition } from '../models/modelLibrary'
import { CatalogueWindowSills } from './CatalogueWindowSills'
import { CatalogueWindowGlazing } from './CatalogueWindowGlazing'
import { getSharedSurfaceKtx2Loader } from '../materials/surfaceKtx2Loader'
import { createStudioEnvironment } from '../materials/studioEnvironment'
import { applyImportedPbrEnvironment, normalizeImportedPbrMaterial } from '../importedPbrMaterials'
import { PbrEnvironmentContext } from '../pbrEnvironmentContext'
import { DoorMesh } from './DoorMesh'
import { KitchenUnitMesh } from './KitchenUnitMesh'
import { PictureFrameMesh } from './PictureFrameMesh'
import { ParametricModelMaterials, StairContent, WindowContent } from './ThreeDView'

export type ObjectPreviewGeometry = {
  width: number; height: number; depth: number
  triangles: number; materials: number; materialNames: string[]
}

function readPreviewGeometry(group: Group, bounds: Box3): ObjectPreviewGeometry {
  const size = bounds.getSize(new Vector3())
  const materials = new Set<Material>()
  let triangles = 0
  group.traverseVisible(node => {
    if (!(node instanceof Mesh)) return
    const available = node.geometry.index?.count ?? node.geometry.getAttribute('position')?.count ?? 0
    const { start, count } = node.geometry.drawRange
    const drawn = Math.max(0, Math.min(count, available - start))
    triangles += Math.floor(drawn / 3) * (node instanceof InstancedMesh ? node.count : 1)
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) materials.add(material)
  })
  return {
    width: size.x, height: size.y, depth: size.z, triangles, materials: materials.size,
    materialNames: [...new Set([...materials].map(material => material.name.trim()).filter(Boolean))].sort(),
  }
}

class PreviewBoundary extends Component<{ children: ReactNode; fallback: ReactNode; modelKey: string }, { failed: boolean; modelKey: string }> {
  state = { failed: false, modelKey: this.props.modelKey }
  static getDerivedStateFromProps({ modelKey }: { modelKey: string }, state: { modelKey: string }) {
    return modelKey === state.modelKey ? null : { failed: false, modelKey }
  }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

function FitPreview({ children, onThumbnail, onGeometry }: {
  children: ReactNode
  onThumbnail?: (image: string) => void
  onGeometry: (geometry: ObjectPreviewGeometry | null) => void
}) {
  const group = useRef<Group>(null!)
  const captured = useRef(false)
  const reported = useRef(false)
  const aspect = useThree(state => state.size.width / Math.max(1, state.size.height))
  const invalidate = useThree(state => state.invalidate)
  useLayoutEffect(() => {
    const model = group.current
    model.position.set(0, 0, 0)
    model.scale.setScalar(1)
    model.updateWorldMatrix(true, true)
    const bounds = new Box3().setFromObject(model)
    if (!reported.current) {
      reported.current = true
      onGeometry(readPreviewGeometry(model, bounds))
    }
    if (bounds.isEmpty()) return
    const { center, radius } = bounds.getBoundingSphere(new Sphere())
    const scale = .64 * Math.min(1, aspect) / Math.max(radius, .001)
    model.scale.setScalar(scale)
    model.position.copy(center).multiplyScalar(-scale)
    invalidate()
  }, [aspect, invalidate, onGeometry])
  useFrame(({ gl, scene, camera }) => {
    if (!onThumbnail || captured.current) return
    const source = gl.domElement
    const side = Math.min(source.width, source.height)
    if (!side) return
    captured.current = true
    gl.render(scene, camera)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const context = canvas.getContext('2d')
    if (!context) return
    context.drawImage(source, (source.width - side) / 2, (source.height - side) / 2, side, side, 0, 0, 128, 128)
    onThumbnail(canvas.toDataURL('image/webp', .8))
  })
  return <group ref={group}>{children}</group>
}

function ImportedPreview({ url, windowSills, onGeometry }: { url: string; windowSills: boolean; onGeometry: (geometry: ObjectPreviewGeometry | null) => void }) {
  const { gl, invalidate } = useThree()
  const { map, intensity } = useContext(PbrEnvironmentContext)
  const { scene } = useGLTF(url, true, true, loader => loader.setKTX2Loader(getSharedSurfaceKtx2Loader(gl) as never))
  const { object, materials } = useMemo(() => {
    const object = clone(scene)
    const materials = new Map<Material, Material>()
    const copyMaterial = (original: Material) => {
      const existing = materials.get(original)
      if (existing) return existing
      const material = original.clone()
      normalizeImportedPbrMaterial(material)
      materials.set(original, material)
      return material
    }
    object.traverse(node => {
      if (!(node instanceof Mesh)) return
      node.material = Array.isArray(node.material) ? node.material.map(copyMaterial) : copyMaterial(node.material)
    })
    return { object, materials: [...materials.values()] }
  }, [scene])
  useLayoutEffect(() => {
    for (const material of materials) applyImportedPbrEnvironment(material, map, intensity)
    invalidate()
  }, [materials, map, intensity, invalidate])
  useEffect(() => () => { for (const material of materials) material.dispose() }, [materials])
  const sillBounds = useMemo(() => windowSills ? new Box3().setFromObject(object) : null, [object, windowSills])
  return <FitPreview onGeometry={onGeometry}><primitive object={object} dispose={null} />
    {windowSills && <CatalogueWindowGlazing object={object} />}
    {sillBounds && <CatalogueWindowSills bounds={sillBounds} />}</FitPreview>
}

function ObjectPreviewEnvironment({ children }: { children: (ready: boolean) => ReactNode }) {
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
  const environment = useMemo(() => ({ map, intensity: .65 }), [map])
  return <PbrEnvironmentContext.Provider value={environment}>{children(!!map)}</PbrEnvironmentContext.Provider>
}

function BuiltObjectPreview({ model }: { model: ModelDefinition }) {
  const { doorDesign, kitchenUnitDesign, pictureFrameDesign, stairDesign, windowDesign } = model
  if (doorDesign) return <DoorMesh design={doorDesign} wallThickness={.15}>
    {root => <ParametricModelMaterials root={root} regions={model.materialRegions} materials={getDoorMaterialIds(doorDesign)} />}
  </DoorMesh>
  if (kitchenUnitDesign) return <KitchenUnitMesh design={kitchenUnitDesign}>
    {root => <ParametricModelMaterials root={root} regions={model.materialRegions}
      materials={kitchenUnitDesign.worktopMaterialId ? { hd_worktop: kitchenUnitDesign.worktopMaterialId } : undefined} />}
  </KitchenUnitMesh>
  if (pictureFrameDesign) return <PictureFrameMesh design={pictureFrameDesign} />
  if (stairDesign) return <StairContent design={stairDesign} />
  if (windowDesign) return <WindowContent design={windowDesign} />
  return <mesh scale={[model.width, model.height, model.depth]}>
    {model.shape === 'round' || model.shape === 'light'
      ? <cylinderGeometry args={[.5, .5, 1, 32]} />
      : <boxGeometry />}
    <meshStandardMaterial color={model.color} />
  </mesh>
}

function UnavailablePreview({ model, onGeometry }: {
  model: ModelDefinition
  onGeometry: (geometry: ObjectPreviewGeometry | null) => void
}) {
  useEffect(() => { onGeometry(null) }, [onGeometry])
  return model.previewUrl ? <img src={model.previewUrl} alt={model.name} /> : <p>3D preview unavailable.</p>
}

export function ObjectPreview({ model, modelAssetVersion, onThumbnail, onGeometry }: {
  model: ModelDefinition
  modelAssetVersion: number
  onThumbnail?: (image: string) => void
  onGeometry: (geometry: ObjectPreviewGeometry | null) => void
}) {
  const url = model.sourceUrl && getModelAssetUrl(model.sourceUrl, modelAssetVersion)
  const fallback = <UnavailablePreview model={model} onGeometry={onGeometry} />
  return <div className="object-browser-preview-viewport" aria-label={`${model.name} 3D preview`}>
    <PreviewBoundary modelKey={url || model.id} fallback={fallback}>
      <Canvas shadows frameloop="demand" dpr={[1, 1.5]} camera={{ position: [1.6, .92, 2.05], fov: 39 }}
        gl={{ toneMapping: ACESFilmicToneMapping }} fallback={fallback}>
        <color attach="background" args={['#242c38']} />
        <ObjectPreviewLighting />
        <ObjectPreviewEnvironment>{ready =>
          <Suspense fallback={<Html center><div className="object-preview-status" role="status">
            {model.previewUrl && <img src={model.previewUrl} alt="" width={144} height={144} />}
            <span>Loading 3D preview…</span>
          </div></Html>}>
            {url ? <ImportedPreview key={url} url={url} windowSills={isBundledWindow(model)} onGeometry={onGeometry} /> :
              <FitPreview key={`${model.id}:${modelAssetVersion}`} onThumbnail={ready ? onThumbnail : undefined} onGeometry={onGeometry}>
              <BuiltObjectPreview model={model} />
            </FitPreview>}
          </Suspense>}
        </ObjectPreviewEnvironment>
        <OrbitControls makeDefault enablePan={false} enableDamping={false} minDistance={1.4} maxDistance={5} />
      </Canvas>
    </PreviewBoundary>
  </div>
}
