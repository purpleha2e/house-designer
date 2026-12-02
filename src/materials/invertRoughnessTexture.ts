import { CanvasTexture, CompressedTexture, DataTexture, NoColorSpace, type Texture } from 'three'
import { decompress } from 'three/examples/jsm/utils/WebGLTextureUtils.js'

export function invertRoughnessTexture(source: Texture): Texture {
  const readable = source instanceof CompressedTexture || source instanceof DataTexture
    ? decompress(source)
    : undefined
  const image = source.image as HTMLImageElement
  const canvas = readable ? readable.image as HTMLCanvasElement : document.createElement('canvas')
  if (!readable) {
    canvas.width = image.width
    canvas.height = image.height
  }
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Could not read the roughness map.')
  if (!readable) context.drawImage(image, 0, 0)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  const { data } = pixels
  // Three and glTF both read roughness from the green channel.
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = 255 - data[i + 1]
    data[i + 3] = 255
  }
  context.putImageData(pixels, 0, 0)
  const inverted = readable ?? new CanvasTexture(canvas)
  inverted.colorSpace = NoColorSpace
  inverted.flipY = readable?.flipY ?? source.flipY
  return inverted
}
