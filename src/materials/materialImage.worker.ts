import { prepareMaterialImage } from './prepareMaterialImage'

// Decode, resize and encode away from the editor's input/render thread.
self.onmessage = async (event: MessageEvent<{ id: number; file: File; maxEdge: number; isNormalMap: boolean }>) => {
  const { id, file, maxEdge, isNormalMap } = event.data
  try {
    self.postMessage({ id, ...await prepareMaterialImage(file, maxEdge, { normalMapName: isNormalMap ? file.name : undefined }) })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : 'Could not read this image.' })
  }
}
