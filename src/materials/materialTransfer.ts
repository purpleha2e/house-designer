import type { SurfaceMaterialProduct } from '../types.ts'
import { isLocalMaterial, localMaterialPrefix, materialMapSlots, validateLocalMaterial } from './localMaterials.ts'
import { defaultMaterialTextureSize, prepareMaterialImage } from './prepareMaterialImage.ts'
import { materialCategoryLabel, materialLabelChoices, normalizeMaterialLabel, parseSurfaceCategory, surfaceCategoryLabels } from './materialCatalogueMetadata.ts'

/** Apply the saved size limit to every map, including maps already embedded in older materials. */
export async function prepareLocalMaterialForSave(draft: SurfaceMaterialProduct, source: SurfaceMaterialProduct | null, maxEdge = defaultMaterialTextureSize) {
  const copy = { ...draft, maxTextureSize: maxEdge, pbr: { ...draft.pbr } }
  if (source) {
    delete copy.originalTextureUrls
    delete copy.previewUrl
  }
  const hashes = copy.pbr.textureSourceHashes = { ...copy.pbr.textureSourceHashes }
  for (const { key, label } of materialMapSlots) {
    const preview = copy.pbr[key]
    if (!preview) continue
    const original = source && preview === source.pbr[key] ? source.originalTextureUrls?.[key] ?? preview : preview
    try {
      const response = await fetch(original)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const embedded = original === preview && preview.startsWith('data:') ? { url: preview, hash: hashes[key] } : undefined
      const image = await prepareMaterialImage(await response.blob(), maxEdge, embedded)
      copy.pbr[key] = image.url
      hashes[key] = image.hash
    } catch {
      throw new Error(`Could not prepare the ${label.toLowerCase()} map. Choose a replacement image or remove the map to save the material.`)
    }
  }
  validateLocalMaterial(copy)
  return copy
}

export type PublicMaterialDetails = { name: string; brand: string; collection: string; category: string }

const defaultBrand = 'House Designer'
const collectionName = (value?: string) => value === 'Local library' || value === 'Portal uploads' ? undefined : value
const matchLabel = (value: string, options: string[]) => {
  const label = normalizeMaterialLabel(value)
  return options.find(option => option.toLowerCase() === label.toLowerCase()) ?? label
}

export function getPublicMaterialDetails(material: SurfaceMaterialProduct): PublicMaterialDetails {
  const category = material.catalogueCategory ?? materialCategoryLabel(material)
  return { name: material.productName, brand: isLocalMaterial(material) && (!material.manufacturer || material.manufacturer === 'My materials') ? defaultBrand : material.manufacturer,
    collection: collectionName(material.collection) ?? '', category }
}

export function getPublicMaterialChoices(materials: SurfaceMaterialProduct[], initial: PublicMaterialDetails, brand: string) {
  const published = materials.filter(material => !isLocalMaterial(material))
  return {
    brand: materialLabelChoices([defaultBrand, ...published.map(material => material.manufacturer)]),
    category: materialLabelChoices([...Object.values(surfaceCategoryLabels), ...published.map(materialCategoryLabel), initial.category]),
    collection: materialLabelChoices(published.filter(material => normalizeMaterialLabel(material.manufacturer).toLowerCase() === normalizeMaterialLabel(brand).toLowerCase())
      .map(material => collectionName(material.collection))),
  }
}

export function matchPublicMaterialDetails(details: PublicMaterialDetails, choices: ReturnType<typeof getPublicMaterialChoices>): PublicMaterialDetails {
  return { name: details.name, brand: matchLabel(details.brand, choices.brand), collection: matchLabel(details.collection, choices.collection),
    category: matchLabel(details.category, choices.category) }
}

export async function createPublicMaterialUpload(material: SurfaceMaterialProduct, details: PublicMaterialDetails, source?: SurfaceMaterialProduct) {
  if (material.videoClip) throw new Error('Video materials are available in My materials and in saved houses.')
  const pbr = { ...material.pbr }
  const removed: string[] = []
  if (source) {
    for (const { field, key, label } of materialMapSlots) {
      const url = material.pbr[key]
      if (!url) {
        if (source.pbr[key]) removed.push(field)
      } else if (url === source.pbr[key] && (source.id.startsWith('portal-material-') || source.originalTextureUrls?.[key])) {
        // The server already owns this map and can preserve it without an upload.
        delete pbr[key]
      } else if (!url.startsWith('data:')) {
        const response = await fetch(url)
        if (!response.ok) throw new Error(`Could not read the ${label.toLowerCase()} map.`)
        pbr[key] = (await prepareMaterialImage(await response.blob())).url
      }
    }
  }
  validateLocalMaterial({ ...material, id: source ? `${localMaterialPrefix}edit` : material.id, pbr })
  const name = normalizeMaterialLabel(details.name)
  const brand = normalizeMaterialLabel(details.brand)
  const category = normalizeMaterialLabel(details.category)
  if (!name || !brand || !category) throw new Error('Enter a name, brand and category.')
  const surfaceCategory = parseSurfaceCategory(category) ?? material.category
  const materialType = normalizeMaterialLabel(source?.materialType ?? material.materialType) || surfaceCategory
  const form = new FormData()
  form.set('assetKind', 'material')
  form.set('productName', name)
  form.set('brand', brand)
  form.set('category', category)
  form.set('surfaceCategory', surfaceCategory)
  form.set('materialType', materialType)
  form.set('collection', normalizeMaterialLabel(details.collection))
  if (removed.length) form.set('removeMaps', removed.join(','))
  form.set('albedoColor', material.pbr.baseColor ?? '#ffffff')
  for (const key of ['finish', 'colourFamily', 'productUrl', 'sku'] as const) {
    const value = material[key]
    if (value) form.set(key, value)
  }
  if (material.tags?.length) form.set('tags', material.tags.join(', '))
  if (material.pbr.roughness !== undefined) form.set('pbrRoughness', String(material.pbr.roughness))
  if (material.pbr.metalness !== undefined) form.set('pbrMetalness', String(material.pbr.metalness))
  for (const key of ['normalStrength', 'normalFlipY', 'roughnessInvert', 'realWorldHeightMeters', 'realWorldWidthMeters',
    'repeatX', 'repeatY', 'rotation', 'imageBasedLighting'] as const) {
    const value = material.pbr[key]
    if (value !== undefined) form.set(key, String(value))
  }
  for (const [key, value] of Object.entries(material.pbr.proceduralVariation ?? {})) form.set(`variation_${key}`, String(value))
  for (const { field, key } of materialMapSlots) {
    const url = pbr[key]
    if (!url) continue
    // Validation guarantees an embedded base64 image. Decode its bytes directly.
    const comma = url.indexOf(',')
    const type = url.slice('data:'.length, url.indexOf(';'))
    const decoded = atob(url.slice(comma + 1))
    const bytes = new Uint8Array(decoded.length)
    for (let index = 0; index < decoded.length; index++) bytes[index] = decoded.charCodeAt(index)
    const extension = type === 'image/jpeg' ? 'jpg' : type.slice('image/'.length)
    form.append(field, new Blob([bytes], { type }), `${field}.${extension}`)
  }
  return form
}
