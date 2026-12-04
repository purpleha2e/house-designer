import { detectNormalMap, type NormalMapDetection } from './normalMapConvention.ts'

export const defaultMaterialTextureSize = 1024

async function imageHash(blob: Blob) {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function prepareMaterialImage(file: Blob, maxEdge = defaultMaterialTextureSize, options: {
  embedded?: { url: string; hash?: string }; normalMapName?: string
} = {}) {
  const { embedded, normalMapName } = options
  if (!embedded && file.size > 25 * 1024 * 1024) throw new Error('Choose an image smaller than 25 MB.')
  const image = await createImageBitmap(file)
  let blob: Blob
  let width: number, height: number
  let normalMapDetection: NormalMapDetection | undefined
  try {
    const scale = Math.min(1, maxEdge / Math.max(image.width, image.height))
    if (embedded && scale === 1) return { url: embedded.url, hash: embedded.hash ?? await imageHash(file), width: image.width, height: image.height }
    width = Math.max(1, Math.round(image.width * scale))
    height = Math.max(1, Math.round(image.height * scale))
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image processing is unavailable in this browser.')
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, width, height)
    if (normalMapName !== undefined) {
      normalMapDetection = detectNormalMap(normalMapName, () => context.getImageData(0, 0, width, height))
    }
    blob = await canvas.convertToBlob({ type: 'image/png' })
  } finally { image.close() }
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  return { url, hash: await imageHash(blob), width, height, normalMapDetection }
}
