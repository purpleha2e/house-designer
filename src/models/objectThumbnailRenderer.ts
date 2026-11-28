import {
  ACESFilmicToneMapping, Box3, Color, DirectionalLight, HemisphereLight, Mesh, PerspectiveCamera, Scene, Sphere, Texture, WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { getSharedSurfaceKtx2Loader } from '../materials/surfaceKtx2Loader'
import { createStudioEnvironment } from '../materials/studioEnvironment'
import { applyImportedPbrEnvironment, normalizeImportedPbrMaterial } from '../importedPbrMaterials'

const size = 192

export type ImportedModelGeometry = {
  width: number; depth: number; height: number
  minX: number; maxX: number; minZ: number; maxZ: number
  materialNames: string[]
}

export function createObjectThumbnailRenderer() {
  const canvas = document.createElement('canvas')
  const renderer = new WebGLRenderer({ canvas, antialias: true })
  renderer.setSize(size, size, false)
  renderer.toneMapping = ACESFilmicToneMapping
  const environment = createStudioEnvironment(renderer)
  const draco = new DRACOLoader().setWorkerLimit(1)
  const loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(getSharedSurfaceKtx2Loader(renderer)).setMeshoptDecoder(MeshoptDecoder)
  const scene = new Scene()
  scene.background = new Color('#e7edf4')
  const key = new DirectionalLight('#fff5ea', 2.3)
  key.position.set(3, 5, 4)
  const fill = new DirectionalLight('#edf4ff', 1.3)
  fill.position.set(-4, 3, -3)
  scene.add(new HemisphereLight('#f7faff', '#8b8177', 1.8), key, fill)
  const camera = new PerspectiveCamera(34, 1, .01, 20)
  camera.position.set(1.15, .76, 1.85)
  camera.lookAt(0, 0, 0)

  return {
    async render(url: string, onGeometry?: (geometry: ImportedModelGeometry) => void) {
      const { scene: object } = await loader.loadAsync(url)
      scene.add(object)
      try {
        const bounds = new Box3().setFromObject(object)
        if (bounds.isEmpty()) return null
        if (onGeometry) {
          const materialNames = new Set<string>()
          object.traverse(node => {
            if (!(node instanceof Mesh)) return
            for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
              if (material.name) materialNames.add(material.name)
            }
          })
          onGeometry({
            width: bounds.max.x - bounds.min.x, height: bounds.max.y - bounds.min.y, depth: bounds.max.z - bounds.min.z,
            minX: bounds.min.x, maxX: bounds.max.x, minZ: bounds.min.z, maxZ: bounds.max.z, materialNames: [...materialNames],
          })
        }
        const { center, radius } = bounds.getBoundingSphere(new Sphere())
        const scale = .58 / Math.max(radius, .0001)
        object.scale.multiplyScalar(scale)
        object.position.multiplyScalar(scale).addScaledVector(center, -scale)
        object.traverse(node => {
          if (!(node instanceof Mesh)) return
          for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
            normalizeImportedPbrMaterial(material)
            applyImportedPbrEnvironment(material, environment.texture, .65)
          }
        })
        renderer.render(scene, camera)
        return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
          if (blob?.type === 'image/webp') resolve(blob)
          else reject(new Error('This browser could not create a WebP thumbnail.'))
        }, 'image/webp', .86))
      } finally {
        scene.remove(object)
        object.traverse(node => {
          if (!(node instanceof Mesh)) return
          node.geometry.dispose()
          for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
            for (const property of Object.values(material)) {
              if (property instanceof Texture && property !== environment.texture) property.dispose()
            }
            material.dispose()
          }
        })
      }
    },
    dispose() {
      environment.dispose()
      draco.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
