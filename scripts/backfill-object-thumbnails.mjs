import { access, mkdir, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { lightingBrowser } from '../tests/browser/lightingHarness.mjs'

const root = resolve(import.meta.dirname, '..')
const editor = new URL(process.argv.find(argument => /^https?:\/\//.test(argument)) ?? 'http://127.0.0.1:5173')
const portalStorage = resolve(root, process.env.ASSET_PORTAL_STORAGE_DIR ?? 'manufacturer-assets')
const exists = async path => access(path).then(() => true, () => false)
const output = join(root, 'src', 'models', 'thumbnails')
const regenerate = process.argv.includes('--regenerate')
await mkdir(output, { recursive: true })

async function portalModels() {
  if (!process.argv.includes('--portal')) return []
  const response = await fetch(new URL('/api/portal/catalog', editor))
  if (!response.ok) throw new Error(`Could not read the portal catalogue (HTTP ${response.status}).`)
  const { manufacturers } = await response.json()
  const storage = await realpath(portalStorage)
  const result = []
  for (const { assets } of manufacturers) {
    for (const asset of assets) {
      if (asset.assetKind !== 'model' || asset.files.some(file => ['preview', 'generatedPreview'].includes(file.fieldName))) continue
      if (asset.previewUrl && !(regenerate && asset.previewUrl.endsWith('/catalogue-thumbnail.webp'))) continue
      const model = asset.files.find(file => file.fieldName === 'model' && /\.(glb|gltf)$/i.test(file.url))
      const segments = model && /^\/manufacturer-assets\/([\w-]+)\/models\/([a-f\d]{32})\/([\w-]+\.(?:glb|gltf))$/i.exec(model.url)
      if (!segments || segments[2] !== asset.id) continue
      const source = resolve(storage, segments[1], 'models', segments[2], segments[3])
      if (!await exists(source)) throw new Error(`Uploaded model file is missing from local portal storage: ${model.url}`)
      const assetDir = dirname(await realpath(source))
      if (assetDir !== dirname(source) || relative(storage, assetDir).startsWith('..')) throw new Error('Invalid model asset directory.')
      result.push({ name: asset.metadata.productName, url: model.url, destination: join(assetDir, 'catalogue-thumbnail.webp') })
    }
  }
  return result
}

const browser = await lightingBrowser({ requestTimeout: 90_000 })
let created = 0
let failed = 0
let empty = 0
try {
  const uploaded = await portalModels()
  const generated = regenerate ? (await readdir(output)).filter(file => file.endsWith('.webp')).map(file => file.slice(0, -5)) : []
  await browser.call('Page.navigate', { url: new URL('/scripts/object-thumbnails.html', editor).href })
  await browser.wait(`document.title === 'Object thumbnail renderer'`, 30_000)
  const bundled = await browser.evaluate(`import('/src/models/modelLibrary.ts').then(({ modelLibrary }) =>
    modelLibrary.filter(model => model.sourceUrl && (!model.previewUrl || ${JSON.stringify(generated)}.includes(model.id)))
      .map(({ id, name, sourceUrl: url }) => ({ id, name, url })))`)
  const renderList = [...bundled.map(model => ({ ...model, destination: join(output, `${model.id}.webp`) })), ...uploaded]
  await browser.evaluate(`import('/src/models/objectThumbnailRenderer.ts').then(({ createObjectThumbnailRenderer }) => {
    window.thumbnailRenderer = createObjectThumbnailRenderer()
  })`)
  for (const model of renderList) {
    if (!regenerate && await exists(model.destination)) continue
    const temporary = `${model.destination}.${randomUUID()}.tmp`
    try {
      const image = await browser.evaluate(`window.thumbnailRenderer.render(${JSON.stringify(model.url)})
        .then(async blob => blob && btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer()))))`)
      if (!image) {
        empty++
        console.warn(`Skipped ${model.name} because the file has no geometry.`)
        continue
      }
      await writeFile(temporary, Buffer.from(image, 'base64'), { flag: 'wx' })
      await rename(temporary, model.destination)
      created++
    } catch (error) {
      failed++
      console.warn(`Could not render ${model.name}: ${error.message}`)
    } finally { await rm(temporary, { force: true }) }
  }
  await browser.evaluate('window.thumbnailRenderer.dispose()')
} finally {
  browser.close()
}
console.log(`Created ${created} object thumbnails. ${empty} empty models skipped. ${failed} failed.`)
if (failed) process.exitCode = 1
