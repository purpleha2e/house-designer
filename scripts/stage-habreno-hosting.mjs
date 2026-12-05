// Prepare a local release. This script has no cloud credentials or upload step.
import { cp, mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { build } from 'vite'
import { bundledHostingModels, hostingModel } from './hosting-models.mjs'

const release = process.argv[2]
if (!release || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(release)) {
  throw new Error('Pass a new release name, e.g. 20261203-01.')
}
const root = resolve(import.meta.dirname, '..')
const releases = join(root, 'tmp', 'habreno-releases')
const output = join(releases, release)
const site = join(output, 'site')
const bucket = join(output, 'spaces')
const storage = await realpath(resolve(root, process.env.ASSET_PORTAL_STORAGE_DIR ?? 'manufacturer-assets'))
const port = Number(process.env.ASSET_PORTAL_PORT ?? 5174)
const response = await fetch(`http://127.0.0.1:${port}/api/portal/catalog`)
if (!response.ok) throw new Error(`Local catalogue returned HTTP ${response.status}.`)
const catalogue = await response.json()
const media = /\.(glb|gltf|jpe?g|png|webp|avif|gif|ktx2|bmp)$/i
const references = new Set()

// Keep the runtime fields. Conversion logs and original upload details can
// contain workstation paths and are unnecessary in a public manifest.
for (const group of catalogue.manufacturers) {
  delete group.manufacturer
  group.assets = group.assets.map(asset => {
    const { assetKind, bundledMaterialId, category, collection, id, inferredDimensions,
      materialNames, metadata, previewUrl, manufacturer } = asset
    const files = list => list?.map(({ fieldName, url }) => ({ fieldName, url }))
    return { assetKind, bundledMaterialId, category, collection, id, inferredDimensions,
      materialNames, metadata, previewUrl, manufacturer: { name: manufacturer.name, slug: manufacturer.slug },
      conversion: { status: asset.conversion?.status }, files: files(asset.files),
      processedFiles: files(asset.processedFiles) }
  })
}
// This includes nested finishes in catalogue-built doors as well as GLBs,
// material maps and thumbnails. Copy only media referenced by the public API.
JSON.stringify(catalogue, (_key, value) => {
  if (typeof value === 'string' && value.startsWith('/manufacturer-assets/')) references.add(value)
  return value
})
await mkdir(releases, { recursive: true })
await mkdir(output) // A failed or historical release must never be republished accidentally.
for (const url of references) {
  const parts = decodeURIComponent(url.slice('/manufacturer-assets/'.length)).split('/')
  if (!media.test(parts.at(-1)) || parts.some(p => !/^[\w.-]+$/.test(p) || p === '..' || p === '.')) {
    throw new Error(`Unexpected public media path: ${url}`)
  }
  const source = await realpath(join(storage, ...parts))
  const rel = relative(storage, source)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) throw new Error(`Media outside storage: ${url}`)
  if (extname(source).toLowerCase() === '.gltf') {
    const gltf = JSON.parse(await readFile(source, 'utf8'))
    if ([...(gltf.buffers ?? []), ...(gltf.images ?? [])].some(item => item.uri && !item.uri.startsWith('data:'))) {
      throw new Error(`Package this model as a self-contained GLB before publishing: ${url}`)
    }
  }
  const destination = join(bucket, 'manufacturer-assets', ...parts)
  await mkdir(dirname(destination), { recursive: true })
  await cp(source, destination, { preserveTimestamps: true })
}

process.env.VITE_STATIC_EDITOR = '1'
await build({ root, base: '/', plugins: [bundledHostingModels()], build: {
  outDir: site,
  assetsInlineLimit: 0,
  rolldownOptions: { output: { assetFileNames: asset =>
    media.test(asset.names[0] ?? '') ? 'catalogue-media/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]' } },
} })
await mkdir(bucket, { recursive: true })
await rename(join(site, 'catalogue-media'), join(bucket, 'catalogue-media'))
for (const group of catalogue.manufacturers) {
  for (const asset of group.assets) {
    if (asset.assetKind !== 'model') continue
    const processed = ['complete', 'partial'].includes(asset.conversion.status)
      ? asset.processedFiles?.find(file => file.fieldName === 'model') : undefined
    const file = processed ?? asset.files.find(file => file.fieldName === 'model')
    if (!references.has(file?.url) || !file.url.endsWith('.glb')) continue
    const model = await hostingModel(join(bucket, decodeURIComponent(file.url.slice(1))))
    if (!model) continue
    await writeFile(join(bucket, 'catalogue-media', model.name), model.source)
    file.url = `/catalogue-media/${model.name}`
  }
}
const manifest = JSON.stringify(catalogue)
await mkdir(join(site, 'catalogue'), { recursive: true })
await writeFile(join(site, 'catalogue', 'materials.json'), manifest)
await mkdir(join(bucket, 'releases', release), { recursive: true })
await writeFile(join(bucket, 'releases', release, 'materials.json'), manifest)
console.log(`Prepared ${references.size} portal media files. Droplet files: ${site}. Spaces files: ${bucket}.`)
