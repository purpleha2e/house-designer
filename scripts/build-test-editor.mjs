import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { build } from 'vite'
import { concreteFlooringId, floorboardsId, outdoorDirtId } from '../src/materials/defaultFloorFinishes.ts'

// The friend-test deployment is a static editor with a small public catalogue.
const base = '/house-designer/editor/'
const source = resolve('manufacturer-assets/house-designer/materials')
const output = resolve('dist/catalogue')
process.env.VITE_STATIC_EDITOR = '1'
await build({ base })
await mkdir(output, { recursive: true })
const assets = []
for (const product of [concreteFlooringId, floorboardsId, outdoorDirtId]) {
  const id = product.replace('portal-material-', '')
  const dir = join(source, id)
  const asset = JSON.parse(await readFile(join(dir, 'metadata.json'), 'utf8'))
  if (asset.id !== id || !asset.published || asset.assetKind !== 'material') throw Error(`Missing published default finish: ${product}`)
  await mkdir(join(output, id), { recursive: true })
  const files = []
  for (const file of asset.files) {
    if (!['baseColor', 'normal', 'roughness', 'metalness', 'ambientOcclusion'].includes(file.fieldName)) continue
    const name = basename(file.url)
    if (!/^[\w.-]+\.(png|jpe?g|webp)$/i.test(name)) throw Error(`Unexpected texture filename: ${name}`)
    await copyFile(join(dir, name), join(output, id, name))
    files.push({ fieldName: file.fieldName, contentType: file.contentType, originalName: name, url: `${base}catalogue/${id}/${name}` })
  }
  assets.push({ id, assetKind: 'material', category: asset.category, collection: asset.collection,
    manufacturer: { name: asset.manufacturer.name, slug: asset.manufacturer.slug }, metadata: asset.metadata, files })
}
await writeFile(join(output, 'materials.json'), JSON.stringify({ manufacturers: [{ assets }] }))
