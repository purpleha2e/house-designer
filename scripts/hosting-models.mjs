import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { Logger, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions'
import { compressTexture, listTextureSlots, meshopt } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer/encoder'
import sharp from 'sharp'

const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN))
  .registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })

// Only generate delivery copies of large, self-contained, plain static models.
// Previously compressed assets and authored extensions retain their original representation.
export async function hostingModel(path) {
  if ((await stat(path)).size < 1024 * 1024) return
  const bytes = await readFile(path)
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)))
  if (json.extensionsUsed?.length || json.animations?.length || json.skins?.length ||
      json.buffers?.some(buffer => buffer.uri) || json.images?.some(image => image.uri) ||
      json.meshes?.some(mesh => mesh.primitives.some(primitive => primitive.targets?.length))) return

  const document = await io.readBinary(bytes)
  for (const texture of document.getRoot().listTextures()) {
    if (!['image/jpeg', 'image/png'].includes(texture.getMimeType())) continue
    const colorOnly = listTextureSlots(texture).every(slot => ['baseColorTexture', 'emissiveTexture'].includes(slot))
    await compressTexture(texture, { encoder: sharp, targetFormat: 'webp', quality: 90,
      lossless: !colorOnly, resize: [2048, 2048] })
    document.createExtension(EXTTextureWebP).setRequired(true)
  }
  await MeshoptEncoder.ready
  await document.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium',
    quantizePosition: 16, quantizeTexcoord: 16, quantizeNormal: 12 }))
  const source = await io.writeBinary(document)
  if (source.byteLength >= bytes.byteLength) return
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 16)
  return { source, name: `${basename(path, '.glb')}-${hash}.glb` }
}

export function bundledHostingModels() {
  return {
    name: 'habreno-hosted-models',
    enforce: 'pre',
    async load(id) {
      const [path, query] = id.split('?')
      if (!path.endsWith('.glb') || !new URLSearchParams(query).has('url')) return null
      const model = await hostingModel(path)
      if (!model) return null
      const fileName = `catalogue-media/${model.name}`
      this.emitFile({ type: 'asset', fileName, source: model.source })
      return `export default ${JSON.stringify('/' + fileName)}`
    },
  }
}
