import { createHash, randomUUID } from 'node:crypto'
import { access, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getDoorMaterialIds } from '../src/doorDesign.ts'
import { catalogueFinishPrefix } from '../src/models/objectCatalogue.ts'
import { localMaterialPrefix, materialMapSlots, readLocalMaterial, remapHouseMaterialReferences } from '../src/materials/localMaterials.ts'
import { normalizeMaterialVariation } from '../src/materials/proceduralVariation.ts'

const digest = data => createHash('sha256').update(data).digest('hex')

async function copyDoorFinish(material, storageDir) {
  const pbr = {}
  for (const key of ['baseColor', 'roughness', 'metalness', 'normalStrength', 'realWorldWidthMeters', 'realWorldHeightMeters',
    'repeatX', 'repeatY', 'rotation', 'imageBasedLighting', 'normalFlipY', 'roughnessInvert']) {
    if (material.pbr[key] !== undefined) pbr[key] = material.pbr[key]
  }
  if (material.pbr.proceduralVariation) pbr.proceduralVariation = normalizeMaterialVariation(material.pbr.proceduralVariation)
  for (const { key } of materialMapSlots) {
    const url = material.pbr[key]
    if (!url) continue
    const bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
    const hash = digest(bytes)
    const file = hash + '.' + url.slice('data:image/'.length, url.indexOf(';'))
    const dir = join(storageDir, 'object-finishes')
    const path = join(dir, file)
    try { await access(path) } catch (error) {
      if (error.code !== 'ENOENT') throw error
      await mkdir(dir, { recursive: true })
      const tmp = path + '.' + randomUUID() + '.tmp'
      try { await writeFile(tmp, bytes); await rename(tmp, path) }
      finally { await rm(tmp, { force: true }) }
    }
    pbr[key] = '/manufacturer-assets/object-finishes/' + file
    pbr.textureSourceHashes ??= {}
    pbr.textureSourceHashes[key] = hash
  }
  const copy = { productName: material.productName, category: material.category, manufacturer: 'House Designer', pbr }
  return { ...copy, id: catalogueFinishPrefix + digest(JSON.stringify(copy)) }
}

// Run inside the catalogue write transaction so repeat saves can reuse existing copies.
export async function attachDoorFinishes(model, submitted, previous, storageDir) {
  const used = new Set(Object.values(getDoorMaterialIds(model.doorDesign)))
  const sources = new Map()
  if (submitted !== undefined && !Array.isArray(submitted)) throw new Error('Choose valid personal finishes for the door.')
  for (const raw of submitted ?? []) {
    if (!used.has(raw?.id) || sources.has(raw.id)) throw new Error('Only include the personal finishes selected for this door.')
    const material = readLocalMaterial(raw)
    if (material.videoClip) throw new Error('Choose a still material for the door.')
    sources.set(material.id, material)
  }
  const copies = new Map()
  const replacements = new Map()
  for (const id of used) {
    if (id.startsWith(localMaterialPrefix)) {
      if (!sources.has(id)) throw new Error('Choose the personal finish again so it can be copied with the door.')
      const copy = await copyDoorFinish(sources.get(id), storageDir)
      copies.set(copy.id, copy)
      replacements.set(id, copy.id)
    } else if (id.startsWith(catalogueFinishPrefix)) {
      const copy = previous?.catalogueFinishes?.find(finish => finish.id === id)
      if (!copy) throw new Error('This saved finish has changed. Reopen the catalogue door and choose its finish again.')
      copies.set(id, copy)
    }
  }
  remapHouseMaterialReferences(model.doorDesign, replacements)
  if (copies.size) model.catalogueFinishes = [...copies.values()]
}
