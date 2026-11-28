import { importedModelDefinition } from '../portalCatalog'
import { materialLabelChoices as catalogueLabelChoices } from '../materials/materialCatalogueMetadata'
import type { ImportedModelGeometry } from './objectThumbnailRenderer'

export const openingObjectTypes: readonly string[] = ['exterior-door', 'interior-door', 'patio-door', 'window']

export function getModelUploadChoices(entries: { category?: string; brand?: string }[]) {
  return {
    category: catalogueLabelChoices(entries.map(entry => entry.category)),
    brand: catalogueLabelChoices(entries.map(entry => entry.brand)),
  }
}

function modelFile(data: FormData, field: string) {
  const file = data.get(field)
  return file instanceof File && file.size > 0 ? file : undefined
}

function blobDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Could not read the selected file.'))
    reader.readAsDataURL(blob)
  })
}

async function renderModelFile(file: File, onGeometry?: (geometry: ImportedModelGeometry) => void) {
  const { createObjectThumbnailRenderer } = await import('./objectThumbnailRenderer')
  const renderer = createObjectThumbnailRenderer()
  const url = URL.createObjectURL(file)
  try { return await renderer.render(url, onGeometry) }
  finally {
    URL.revokeObjectURL(url)
    renderer.dispose()
  }
}

export async function addGeneratedModelPreview(data: FormData, hasPreview = false) {
  const file = modelFile(data, 'model')
  if (!file || !/\.(glb|gltf)$/i.test(file.name) || hasPreview || modelFile(data, 'preview')) return
  try {
    const image = await renderModelFile(file)
    if (image) data.set('generatedPreview', image, 'thumbnail.webp')
  } catch (error) {
    console.warn('Could not generate an object thumbnail', error)
  }
}

async function embeddedModelType(file: File) {
  const binary = /\.glb$/i.test(file.name)
  if (!binary && !/\.gltf$/i.test(file.name)) throw new Error('Choose a GLB or self-contained glTF model.')
  let json: unknown
  try {
    if (binary) {
      const header = new DataView(await file.slice(0, 20).arrayBuffer())
      const bytes = header.getUint32(12, true)
      if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 ||
          header.getUint32(8, true) !== file.size || header.getUint32(16, true) !== 0x4e4f534a || bytes > file.size - 20) {
        throw new Error('Invalid GLB header')
      }
      json = JSON.parse(await file.slice(20, 20 + bytes).text())
    } else json = JSON.parse(await file.text())
  } catch { throw new Error('Could not read this model. Export it as glTF 2.0 and try again.') }
  const asset = json as { asset?: { version?: string }; buffers?: { uri?: string }[]; images?: { uri?: string }[] } | null
  if (asset?.asset?.version !== '2.0') throw new Error('Choose a glTF 2.0 model.')
  const dependencies = [...(Array.isArray(asset.buffers) ? asset.buffers : []), ...(Array.isArray(asset.images) ? asset.images : [])]
  if (dependencies.some(entry => entry?.uri !== undefined && (typeof entry.uri !== 'string' || !entry.uri.startsWith('data:')))) {
    throw new Error('This model links to separate files. Export it as a GLB or embed its textures and buffers before importing.')
  }
  return binary ? 'model/gltf-binary' : 'model/gltf+json'
}

export async function importPersonalModel(data: FormData, id: string) {
  const file = modelFile(data, 'model')
  if (!file) throw new Error('Choose a model file to import.')
  const type = await embeddedModelType(file)
  let geometry: ImportedModelGeometry | undefined
  let generated: Blob | null
  try { generated = await renderModelFile(file, result => { geometry = result }) }
  catch (error) { throw new Error('Could not open this model in the 3D editor.', { cause: error }) }
  if (!geometry || !generated) throw new Error('This model has no geometry to import.')
  const [sourceUrl, previewUrl] = await Promise.all([
    blobDataUrl(new Blob([file], { type })),
    blobDataUrl(modelFile(data, 'preview') ?? generated),
  ])
  const metadata = Object.fromEntries([...data.entries()].filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
  return importedModelDefinition({
    id, metadata, sourceUrl, previewUrl, inferredDimensions: geometry, materialNames: geometry.materialNames,
  })
}
