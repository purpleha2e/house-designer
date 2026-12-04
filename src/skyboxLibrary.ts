import { CubeTextureLoader, EquirectangularReflectionMapping, SRGBColorSpace, type Texture } from 'three'

export const sunriseSkyId = 'spruit-sunrise'
export const sunriseSkyName = 'Spruit Sunrise'
// Greg Zaal, CC0. https://polyhaven.com/a/spruit_sunrise
const sunriseUrl = new URL('./assets/environments/spruit_sunrise_2k.hdr', import.meta.url).href
const faces = ['px', 'nx', 'py', 'ny', 'pz', 'nz']
type SkyAsset = { id: string; name: string; files: File[] }

async function skyStore<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('house-designer-skyboxes', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('skies', { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction('skies', mode)
      const request = operation(transaction.objectStore('skies'))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onabort = () => reject(transaction.error ?? request.error)
    })
  } finally { db.close() }
}

export async function listSkyboxes() {
  const all: SkyAsset[] = await skyStore('readonly', store => store.getAll())
  return all.map(({ id, name }) => ({ id, name }))
}

async function loadPanorama(url: string, exr: boolean) {
  const loader = exr ? new (await import('three/examples/jsm/loaders/EXRLoader.js')).EXRLoader()
    : new (await import('three/examples/jsm/loaders/HDRLoader.js')).HDRLoader()
  const texture = await loader.loadAsync(url)
  if (texture.image.width !== texture.image.height * 2) {
    texture.dispose()
    throw new Error('Choose a 2:1 equirectangular panorama.')
  }
  texture.mapping = EquirectangularReflectionMapping
  return texture
}

async function loadFiles(files: File[]): Promise<Texture> {
  const urls = files.map(file => URL.createObjectURL(file))
  try {
    if (files.length === 1) return await loadPanorama(urls[0], /\.exr$/i.test(files[0].name))
    const texture = await new CubeTextureLoader().loadAsync(urls)
    const images = texture.images as HTMLImageElement[]
    if (images.some(image => image.width !== image.height || image.width !== images[0].width)) {
      texture.dispose()
      throw new Error('All six cube faces must be square and the same size.')
    }
    texture.colorSpace = SRGBColorSpace
    return texture
  } finally { urls.forEach(url => URL.revokeObjectURL(url)) }
}

export async function importSkybox(input: File[]) {
  let files = input
  if (input.length !== 1 || !/\.(hdr|exr)$/i.test(input[0].name)) {
    const ordered = faces.map(face => input.find(file => new RegExp(`(?:^|[_ .-])${face}\\.(png|jpe?g|webp)$`, 'i').test(file.name)))
    if (input.length !== 6 || !ordered.every(file => file !== undefined)) {
      throw new Error('Choose one HDR or EXR panorama, or six cube images named px, nx, py, ny, pz and nz.')
    }
    files = ordered
  }
  const texture = await loadFiles(files)
  texture.dispose()
  const name = files.length === 1 ? files[0].name : files[0].name.replace(/(?:[_ .-]?px)\.[^.]+$/i, '') || 'Cubemap'
  const asset = { id: crypto.randomUUID(), name, files }
  await skyStore('readwrite', store => store.add(asset))
  return { id: asset.id, name }
}

export async function loadSkybox(id: string) {
  if (id === sunriseSkyId) return loadPanorama(sunriseUrl, false)
  const asset: SkyAsset | undefined = await skyStore('readonly', store => store.get(id))
  if (!asset) throw new Error('This skybox is missing from the browser library.')
  return loadFiles(asset.files)
}
