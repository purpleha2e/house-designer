import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { decompress } from 'three/examples/jsm/utils/WebGLTextureUtils.js'
import { WebGLRenderer, type Object3D, type Texture } from 'three'

export async function exportModelGlb(object: Object3D, prepare?: (getRenderer: () => WebGLRenderer) => Promise<void>) {
  const exportRenderer: { current: WebGLRenderer | null } = { current: null }
  const readable = new Map<Texture, Texture>()
  const getRenderer = () => exportRenderer.current ??= new WebGLRenderer({ antialias: false })
  try {
    await prepare?.(getRenderer)
    const exporter = new GLTFExporter().setTextureUtils({ decompress: (texture, maxTextureSize) => {
      const cached = readable.get(texture)
      if (cached) return cached
      const result = decompress(texture, maxTextureSize, getRenderer())
      readable.set(texture, result)
      return result
    } })
    return await exporter.parseAsync(object, { binary: true, onlyVisible: true })
  } finally {
    readable.forEach(texture => texture.dispose())
    exportRenderer.current?.forceContextLoss(); exportRenderer.current?.dispose()
  }
}
