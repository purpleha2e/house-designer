import type { SurfaceMaterialProduct } from '../types.ts'
import { writeProjectFile, type ProjectFileHandle } from '../projectDeviceSave.ts'
import { normalizeMaterialFolder } from './materialFolderPath.ts'
import { surfaceCategoryLabels } from './materialCatalogueMetadata.ts'
import { validateMaterialVideoClip } from './videoMaterial.ts'

export const localMaterialPrefix = 'local-material-'
export const materialMapSlots = [
  { key: 'baseColorTextureUrl', field: 'baseColor', label: 'Base colour', help: 'The colour or pattern of the surface.' },
  { key: 'normalTextureUrl', field: 'normal', label: 'Normal', help: 'Fine surface detail. Use an OpenGL normal map, or flip its green channel below.' },
  { key: 'roughnessTextureUrl', field: 'roughness', label: 'Roughness', help: 'Black is smooth; white is rough. Multiplied by the roughness setting.' },
  { key: 'metalnessTextureUrl', field: 'metalness', label: 'Metalness', help: 'White is metal; black is non-metal. Multiplied by the metalness setting.' },
  { key: 'ambientOcclusionTextureUrl', field: 'ambientOcclusion', label: 'Ambient occlusion', help: 'Shading in small creases and cavities.' },
] as const
export type MaterialMapKey = typeof materialMapSlots[number]['key']

export function isLocalMaterial(material: SurfaceMaterialProduct) {
  return material.id.startsWith(localMaterialPrefix)
}

export function materialMapCount(material: SurfaceMaterialProduct) {
  return materialMapSlots.filter(({ key }) => material.pbr[key]).length + (material.videoClip ? 1 : 0)
}

// Registering and then saving a portable material validates the same bytes
// again. Cache only successful image checks, weakly owned by its PBR record;
// metadata is always checked and a changed URL always gets a new validation.
const validatedImages = new WeakMap<object, Partial<Record<MaterialMapKey, string>>>()

/** Portable definitions contain image bytes, never a browser-session blob URL. */
export function validateLocalMaterial(value: unknown): asserts value is SurfaceMaterialProduct {
  const material = value as SurfaceMaterialProduct | null
  if (!material || typeof material.id !== 'string' || !material.id.startsWith(localMaterialPrefix) ||
    typeof material.productName !== 'string' || !material.productName.trim() ||
    typeof material.manufacturer !== 'string' ||
    !material.pbr || typeof material.pbr !== 'object' || typeof material.category !== 'string' ||
    !Object.hasOwn(surfaceCategoryLabels, material.category)) {
    throw new Error('This is not a saved local material.')
  }
  if (material.folder !== undefined) {
    if (typeof material.folder !== 'string') throw new Error('Invalid material folder.')
    normalizeMaterialFolder(material.folder)
  }
  if (material.videoClip !== undefined) validateMaterialVideoClip(material.videoClip)
  for (const { key } of materialMapSlots) {
    const url = material.pbr[key]
    if (url === undefined) delete validatedImages.get(material.pbr)?.[key]
    if (url !== undefined && validatedImages.get(material.pbr)?.[key] !== url) {
      if (typeof url !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(url)) {
        throw new Error('Local material textures must contain PNG, JPEG or WebP image data.')
      }
      const cached = validatedImages.get(material.pbr) ?? {}
      cached[key] = url; validatedImages.set(material.pbr, cached)
    }
    const hash = material.pbr.textureSourceHashes?.[key]
    if (hash !== undefined && !/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid texture source hash.')
  }
  for (const key of ['roughness', 'metalness', 'normalStrength',
    'realWorldWidthMeters', 'realWorldHeightMeters', 'repeatX', 'repeatY', 'rotation'] as const) {
    const number = material.pbr[key]
    if (number !== undefined && (typeof number !== 'number' || !Number.isFinite(number))) {
      throw new Error(`Invalid material setting: ${key}.`)
    }
    if (number !== undefined && key !== 'rotation' && (number < 0 ||
      (['realWorldWidthMeters', 'realWorldHeightMeters', 'repeatX', 'repeatY'].includes(key) && number === 0) ||
      (['roughness', 'metalness'].includes(key) && number > 1))) throw new Error(`Invalid material setting: ${key}.`)
  }
  if (material.pbr.roughnessInvert !== undefined && typeof material.pbr.roughnessInvert !== 'boolean') {
    throw new Error('Invalid material setting: roughness map inversion.')
  }
  if (material.pbr.baseColor !== undefined && !/^#[\da-f]{6}$/i.test(material.pbr.baseColor)) throw new Error('Choose a valid base colour.')
}

function materialFileName(productName: string) {
  return `${productName.replace(/[^a-z0-9_-]+/gi, '-') || 'material'}.material.json`
}

/** Older material files and house definitions can contain an embedded height map. */
export function readLocalMaterial(value: unknown): SurfaceMaterialProduct {
  validateLocalMaterial(value)
  const key = 'displacementTextureUrl'
  const hasHash = Object.hasOwn(value.pbr.textureSourceHashes ?? {}, key)
  const hasOriginal = Object.hasOwn(value.originalTextureUrls ?? {}, key)
  if (!(key in value.pbr) && !('displacementScale' in value.pbr) && !hasHash && !hasOriginal) return value
  const material = { ...value, pbr: { ...value.pbr } }
  Reflect.deleteProperty(material.pbr, key)
  Reflect.deleteProperty(material.pbr, 'displacementScale')
  if (hasHash) {
    material.pbr.textureSourceHashes = { ...material.pbr.textureSourceHashes }
    Reflect.deleteProperty(material.pbr.textureSourceHashes, key)
  }
  if (hasOriginal) {
    material.originalTextureUrls = { ...material.originalTextureUrls }
    Reflect.deleteProperty(material.originalTextureUrls, key)
  }
  return material
}

/** Open the picker during the Save gesture, before fetching any catalogue textures. */
export function chooseMaterialSaveFile(productName: string) {
  const pickerWindow = window as typeof window & { showSaveFilePicker?: (options: {
    suggestedName: string; types: { description: string; accept: Record<string, string[]> }[]
  }) => Promise<ProjectFileHandle> }
  return pickerWindow.showSaveFilePicker?.({ suggestedName: materialFileName(productName),
    types: [{ description: 'Habreno material', accept: { 'application/json': ['.json'] } }] })
}

export async function saveMaterialToDevice(material: SurfaceMaterialProduct, handle: ProjectFileHandle | undefined): Promise<'saved' | 'downloaded'> {
  const contents = JSON.stringify(readLocalMaterial(material), null, 2)
  if (handle) {
    await writeProjectFile(handle, contents)
    return 'saved'
  }
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }))
  const link = document.createElement('a'); link.href = url; link.download = materialFileName(material.productName); link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return 'downloaded'
}

export async function withLocalTextureHashes(material: unknown) {
  const copy = structuredClone(readLocalMaterial(material))
  copy.pbr.textureSourceHashes = {}
  await Promise.all(materialMapSlots.map(async ({ key }) => {
    const url = copy.pbr[key]
    if (!url) return
    const response = await fetch(url)
    const digest = await crypto.subtle.digest('SHA-256', await response.arrayBuffer())
    copy.pbr.textureSourceHashes![key] = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
  }))
  return copy
}

/** Only materials referenced by this house travel with it, including model overrides and roofs. */
export function collectLocalMaterialDefinitions(project: unknown, materials: Iterable<SurfaceMaterialProduct>) {
  const ids = new Set<string>()
  const visit = (value: unknown) => {
    if (typeof value === 'string' && value.startsWith(localMaterialPrefix)) ids.add(value)
    else if (value && typeof value === 'object') Object.values(value).forEach(visit)
  }
  visit(project)
  return [...materials].filter(material => ids.has(material.id)).sort((a, b) => a.id.localeCompare(b.id))
}

function openLibrary(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('house-designer-materials', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('materials', { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

type PersonalLibrary = { materials: SurfaceMaterialProduct[]; removedIds: Set<string> }
let loadingMaterials: Promise<PersonalLibrary> | undefined
export function loadPersonalMaterialLibrary() {
  if (!loadingMaterials) {
    const read = readLocalMaterials().finally(() => {
      if (loadingMaterials === read) loadingMaterials = undefined
    })
    loadingMaterials = read
  }
  return loadingMaterials
}

export async function loadLocalMaterials() {
  return (await loadPersonalMaterialLibrary()).materials
}

const libraryListeners = new Set<() => void>()
const libraryChannelName = 'house-designer-material-library'
let libraryChannel: BroadcastChannel | undefined
function libraryChanged() {
  loadingMaterials = undefined
  for (const listener of libraryListeners) listener()
}
export function subscribeLocalMaterials(listener: () => void) {
  libraryListeners.add(listener)
  if (!libraryChannel && typeof BroadcastChannel !== 'undefined') {
    libraryChannel = new BroadcastChannel(libraryChannelName)
    libraryChannel.onmessage = libraryChanged
  }
  return () => {
    libraryListeners.delete(listener)
    if (!libraryListeners.size) { libraryChannel?.close(); libraryChannel = undefined }
  }
}
function notifyMaterialWrite() {
  libraryChanged()
  if (typeof BroadcastChannel === 'undefined') return
  const channel = libraryChannel ?? new BroadcastChannel(libraryChannelName)
  channel.postMessage(null)
  if (!libraryChannel) channel.close()
}

// Materials in a house are snapshots. A newer library finish (or its folder)
// can have changed since the house was saved.
export function equalMaterialData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const left = Object.entries(a).filter(([, value]) => value !== undefined)
  const right = Object.entries(b).filter(([, value]) => value !== undefined)
  return left.length === right.length && left.every(([key, value]) => Object.hasOwn(b, key) && equalMaterialData(value, Reflect.get(b, key)))
}

function sameLibraryFinish(a: SurfaceMaterialProduct, b: SurfaceMaterialProduct) {
  // Hashes can be missing in old files. The maps themselves are compared.
  return a === b || equalMaterialData({ ...a, id: b.id, folder: b.folder,
    pbr: { ...a.pbr, textureSourceHashes: b.pbr.textureSourceHashes, imageBasedLighting: a.pbr.imageBasedLighting ?? false } },
    { ...b, pbr: { ...b.pbr, imageBasedLighting: b.pbr.imageBasedLighting ?? false } })
}

// Older houses may reference a revision of a revision, for example oak-house-2-house-2.
function originalMaterialId(id: string) {
  return id.replace(/(?:-house-\d+)+$/, '')
}

async function restoreMaterialRevision(material: SurfaceMaterialProduct, known: Map<string, SurfaceMaterialProduct>, db?: IDBDatabase, onAdded = () => {}, importRemoved = false) {
  const root = originalMaterialId(material.id)
  // null denotes a deliberate removal from My materials.
  const stored = new Map<string, SurfaceMaterialProduct | null>()
  const matching = (id: string) => {
    const current = known.get(id)
    const record = stored.get(id)
    if ((current && !sameLibraryFinish(current, material)) || (record && !sameLibraryFinish(record, material))) return
    return record ?? current
  }
  const choose = () => {
    const exact = matching(material.id)
    if (exact) return exact
    const family = new Set([...stored.keys(), ...known.keys()].filter(id => originalMaterialId(id) === root))
    for (const id of family) {
      if (stored.get(id) === null) continue
      const sibling = matching(id)
      if (sibling) return sibling
    }
    if (!known.has(material.id) && !stored.get(material.id)) return material
    let revision = 2
    while (family.has(`${root}-house-${revision}`)) revision++
    return { ...material, id: `${root}-house-${revision}` }
  }
  if (!db) return choose()
  // Check all versions and reserve a free ID in the same transaction, including
  // legacy versions present on disk before this tab's library has finished loading.
  return new Promise<SurfaceMaterialProduct>((resolve, reject) => {
    const tx = db.transaction('materials', 'readwrite')
    const store = tx.objectStore('materials')
    let saved: SurfaceMaterialProduct, added = false
    const finish = (result: SurfaceMaterialProduct) => {
      saved = result
      if (!stored.has(saved.id) || (importRemoved && stored.get(saved.id) === null)) {
        store.put(saved)
        added = true
      }
    }
    const remember = (id: string, value: unknown) => {
      try {
        stored.set(id, (value as { removed?: boolean }).removed ? null : readLocalMaterial(value))
        return true
      } catch (error) { tx.abort(); reject(error); return false }
    }
    const get = store.get(material.id)
    get.onsuccess = () => {
      if (get.result !== undefined) {
        if (!remember(material.id, get.result)) return
        const exact = matching(material.id)
        if (exact) { finish(exact); return }
        if (stored.get(material.id) === null && (!importRemoved || !known.has(material.id))) { finish(material); return }
      }
      const cursor = store.openCursor(IDBKeyRange.bound(root, root + '\uffff'))
      cursor.onsuccess = () => {
        const row = cursor.result
        if (!row) { finish(choose()); return }
        const id = String(row.key)
        if (id !== material.id && originalMaterialId(id) === root && !remember(id, row.value)) return
        row.continue()
      }
    }
    tx.oncomplete = () => { if (added) onAdded(); resolve(saved) }
    tx.onabort = () => reject(tx.error ?? new Error('Could not restore the house materials to the library.'))
  })
}

export async function restoreHouseMaterials(materials: SurfaceMaterialProduct[], library: ReadonlyMap<string, SurfaceMaterialProduct>) {
  const definitions: SurfaceMaterialProduct[] = []
  const replacements = new Map<string, string>()
  const known = new Map(library)
  let db: IDBDatabase | undefined
  let storageError: unknown
  let added = false
  try {
    if (materials.length) db = await openLibrary()
  } catch (error) { storageError = error }
  try {
    for (const material of materials) {
      let saved: SurfaceMaterialProduct
      try { saved = await restoreMaterialRevision(material, known, db, () => { added = true }) }
      catch (error) { storageError = error; saved = await restoreMaterialRevision(material, known) }
      definitions.push(saved)
      known.set(saved.id, saved)
      if (saved.id !== material.id) replacements.set(material.id, saved.id)
    }
  } finally {
    db?.close()
    if (added) notifyMaterialWrite()
  }
  return { definitions, replacements, storageError }
}

/** Update material references only in the freshly parsed project, including model slots and nested hardware finishes. */
export function remapHouseMaterialReferences(value: unknown, replacements: ReadonlyMap<string, string>) {
  if (!replacements.size || !value || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) {
    if (key === 'materialOverrides' && child && typeof child === 'object') {
      for (const [slot, id] of Object.entries(child)) {
        if (typeof id === 'string' && replacements.has(id)) Reflect.set(child, slot, replacements.get(id))
      }
    } else if (/materialId$/i.test(key) && typeof child === 'string' && replacements.has(child)) {
      Reflect.set(value, key, replacements.get(child))
    } else if (child && typeof child === 'object') remapHouseMaterialReferences(child, replacements)
  }
}

async function readLocalMaterials(): Promise<PersonalLibrary> {
  const db = await openLibrary()
  try {
    // Each record can carry several full-resolution maps. Read one record at
    // a time so the browser never has to deliver the entire library in one result.
    return await new Promise<PersonalLibrary>((resolve, reject) => {
      const records: SurfaceMaterialProduct[] = []
      const removedIds = new Set<string>()
      const tx = db.transaction('materials')
      const request = tx.objectStore('materials').openCursor()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return
        const record: unknown = cursor.value
        try {
          if (cursor.value?.removed === true) removedIds.add(String(cursor.key))
          else records.push(readLocalMaterial(record))
        }
        catch (error) { console.warn('Could not read local material', cursor.key, error) }
        cursor.continue()
      }
      tx.oncomplete = () => resolve({ materials: records, removedIds })
      tx.onabort = () => reject(tx.error ?? new Error('Could not read the material library.'))
    })
  } finally { db.close() }
}

/** Restore portable files by material ID. Keep the folder recorded in each file. */
export async function importLocalMaterialFolder(files: File[], library: SurfaceMaterialProduct[]) {
  const known = new Map(library.map(material => [material.id, material]))
  const imported: SurfaceMaterialProduct[] = []
  const skippedFiles: string[] = []
  let existing = 0
  let storageError: string | undefined
  let added = false
  const db = await openLibrary()
  try {
    for (const file of files) {
      if (!file.name.toLowerCase().endsWith('.json')) continue
      let material: SurfaceMaterialProduct
      try {
        const parsed: unknown = JSON.parse(await file.text())
        validateLocalMaterial(parsed)
        material = await withLocalTextureHashes(parsed)
      } catch {
        skippedFiles.push(file.webkitRelativePath || file.name)
        continue
      }
      const saved = await restoreMaterialRevision(material, known, db, () => { added = true }, true).catch(error => {
        storageError = error instanceof Error ? error.message : 'Browser storage is unavailable.'
        return undefined
      })
      if (!saved) break
      if (known.has(saved.id)) existing++
      else imported.push(saved)
      known.set(saved.id, saved)
    }
  } finally {
    db.close()
    if (added) notifyMaterialWrite()
  }
  return { imported, existing, skippedFiles, storageError }
}

export function saveLocalMaterial(material: SurfaceMaterialProduct) {
  return writeLibraryRecord(readLocalMaterial(material))
}

export function removeLocalMaterial(id: string) {
  if (!id.startsWith(localMaterialPrefix)) throw new Error('Choose a material from My materials.')
  return writeLibraryRecord({ id, removed: true })
}

async function writeLibraryRecord(record: SurfaceMaterialProduct | { id: string; removed: true }) {
  const db = await openLibrary()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('materials', 'readwrite')
      tx.objectStore('materials').put(record)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('Could not save your local material.'))
    })
  } finally { db.close() }
  notifyMaterialWrite()
}
