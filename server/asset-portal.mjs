import { createHash, randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { createServer } from 'node:http'
import { basename, extname, join, normalize, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { getMaterialVariationMetadata } from './material-variation-metadata.mjs'
import { readModelMaterialNames } from './model-material-names.mjs'
import { isObjectCatalogueId, readObjectCatalogue, readObjectCatalogueEntry } from '../src/models/objectCatalogue.ts'
import { changeMaterialCatalogue, emptyMaterialCatalogue, getMaterialCatalogueFolder, readMaterialCatalogueLayout } from '../src/materials/materialCatalogueLayout.ts'
import { normalizeMaterialFolder } from '../src/materials/materialFolderPath.ts'
import { normalizeMaterialLabel, parseSurfaceCategory } from '../src/materials/materialCatalogueMetadata.ts'
import { createRuntimePortalCatalog } from '../src/portalCatalog.ts'

const PORT = Number(process.env.ASSET_PORTAL_PORT ?? 5174)
const ROOT_DIR = resolve(import.meta.dirname, '..')
const STORAGE_DIR = resolve(ROOT_DIR, process.env.ASSET_PORTAL_STORAGE_DIR ?? 'manufacturer-assets')
const DB_PATH = join(STORAGE_DIR, 'portal-db.json')
const CATALOGUE_PATH = join(STORAGE_DIR, 'catalogue-layout.json')
const MATERIAL_CATALOGUE_PATH = join(STORAGE_DIR, 'material-catalogue.json')
const defaultAdminPassword = 'admin'
const configuredAdminPassword = process.env.ASSET_PORTAL_ADMIN_PASSWORD
const MAX_UPLOAD_BYTES = 250 * 1024 * 1024
const HOUSE_DESIGNER_MANUFACTURER_NAME = 'House Designer'
const HOUSE_DESIGNER_MANUFACTURER_SLUG = 'house-designer'
const BUNDLED_MATERIAL_OWNER = { name: 'House Designer', slug: '.bundled-material-edits' }
const LEGACY_ADMIN_MANUFACTURER_SLUG = 'house-designer-admin'
const LEGACY_MATERIAL_THUMBNAIL = 'thumbnail.webp'
const MODEL_THUMBNAIL = 'catalogue-thumbnail.webp'
const modelDimensionIo = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const MATERIAL_TEXTURE_FIELDS = new Set([
  'ambientOcclusion',
  'baseColor',
  'displacement',
  'metalness',
  'normal',
  'roughness',
])

const sessions = new Map()
const processingJobs = new Set()
const assetMutations = new Map()
const pendingMaterialThumbnails = new Set()
let materialThumbnailWrites = Promise.resolve()
let catalogueWrites = Promise.resolve()
let materialCatalogueWrites = Promise.resolve()
let bundledCatalogueMaterials

function createId() {
  return randomBytes(16).toString('hex')
}

function slugify(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64)
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = createHash('sha256').update(`${salt}:${password}`).digest('hex')
  return { hash, salt }
}

function verifyPassword(password, user) {
  return hashPassword(password, user.passwordSalt).hash === user.passwordHash
}

async function pathExists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

async function ensureDb() {
  await mkdir(STORAGE_DIR, { recursive: true })

  if (await pathExists(DB_PATH)) {
    return
  }

  const { hash, salt } = hashPassword(configuredAdminPassword || defaultAdminPassword)
  const db = {
    manufacturers: [],
    users: [
      {
        email: 'admin@housedesigner.local',
        id: createId(),
        manufacturerId: null,
        name: HOUSE_DESIGNER_MANUFACTURER_NAME,
        passwordHash: hash,
        passwordSalt: salt,
        role: 'admin',
      },
    ],
  }

  await writeJson(DB_PATH, db)
}

async function readJson(path, fallback) {
  try {
    return JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))
  } catch {
    return fallback
  }
}

async function writeJson(path, data) {
  await mkdir(resolve(path, '..'), { recursive: true })
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
}

async function readDb() {
  await ensureDb()
  const db = await readJson(DB_PATH, { manufacturers: [], users: [] })
  let changed = false

  for (const user of db.users) {
    if (user.role === 'admin' && configuredAdminPassword && configuredAdminPassword !== defaultAdminPassword &&
      verifyPassword(defaultAdminPassword, user)) {
      const { hash, salt } = hashPassword(configuredAdminPassword)
      user.passwordHash = hash
      user.passwordSalt = salt
      changed = true
    }
    if (user.role === 'admin' && user.name === 'HouseDesigner Admin') {
      user.name = HOUSE_DESIGNER_MANUFACTURER_NAME
      changed = true
    }
  }

  for (const manufacturer of db.manufacturers) {
    if (manufacturer.slug === LEGACY_ADMIN_MANUFACTURER_SLUG) {
      manufacturer.name = HOUSE_DESIGNER_MANUFACTURER_NAME
      manufacturer.slug = HOUSE_DESIGNER_MANUFACTURER_SLUG
      changed = true
    }
  }

  if (changed) {
    await migrateHouseDesignerStorage()
    await writeDb(db)
  }

  return db
}

async function writeDb(db) {
  await writeJson(DB_PATH, db)
}

function sendJson(response, status, data) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
  })
  response.end(JSON.stringify(data))
}

function sendError(response, status, message) {
  sendJson(response, status, { error: message })
}

async function readRequestBody(request) {
  const chunks = []
  let size = 0

  for await (const chunk of request) {
    size += chunk.length

    if (size > MAX_UPLOAD_BYTES) {
      throw new Error('Upload is too large')
    }

    chunks.push(chunk)
  }

  return Buffer.concat(chunks)
}

async function readJsonBody(request) {
  const body = await readRequestBody(request)
  return body.length > 0 ? JSON.parse(body.toString('utf8')) : {}
}

function parseMultipart(request, body) {
  const contentType = request.headers['content-type'] ?? ''
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType)

  if (!boundaryMatch) {
    throw new Error('Missing multipart boundary')
  }

  const boundary = Buffer.from(`--${boundaryMatch[1] ?? boundaryMatch[2]}`)
  const fields = {}
  const files = []
  let cursor = body.indexOf(boundary)

  while (cursor >= 0) {
    cursor += boundary.length

    if (body.slice(cursor, cursor + 2).toString() === '--') {
      break
    }

    if (body.slice(cursor, cursor + 2).toString() === '\r\n') {
      cursor += 2
    }

    const headerEnd = body.indexOf(Buffer.from('\r\n\r\n'), cursor)

    if (headerEnd < 0) {
      break
    }

    const rawHeaders = body.slice(cursor, headerEnd).toString('utf8')
    const disposition =
      /content-disposition:\s*form-data;([^\r\n]+)/i.exec(rawHeaders)?.[1] ?? ''
    const name = /name="([^"]+)"/i.exec(disposition)?.[1]
    const filename = /filename="([^"]*)"/i.exec(disposition)?.[1]
    const contentTypeHeader =
      /content-type:\s*([^\r\n]+)/i.exec(rawHeaders)?.[1]?.trim() ??
      'application/octet-stream'
    const dataStart = headerEnd + 4
    let nextBoundary = body.indexOf(boundary, dataStart)

    if (nextBoundary < 0) {
      nextBoundary = body.length
    }

    const dataEnd =
      nextBoundary >= 2 && body.slice(nextBoundary - 2, nextBoundary).toString() ===
        '\r\n'
        ? nextBoundary - 2
        : nextBoundary
    const data = body.slice(dataStart, dataEnd)

    if (name && filename) {
      files.push({
        contentType: contentTypeHeader,
        data,
        filename: basename(filename),
        fieldName: name,
      })
    } else if (name) {
      fields[name] = data.toString('utf8')
    }

    cursor = nextBoundary
  }

  return { fields, files }
}

function getBearerToken(request) {
  const authorization = request.headers.authorization ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(authorization)
  return match?.[1] ?? null
}

async function getCurrentUser(request) {
  const token = getBearerToken(request)

  if (!token) {
    return null
  }

  const session = sessions.get(token)

  if (!session) {
    return null
  }

  const db = await readDb()
  const user = db.users.find((candidate) => candidate.id === session.userId)

  return user ? { db, user } : null
}

function safeStoragePath(...segments) {
  const target = normalize(resolve(STORAGE_DIR, ...segments))

  if (relative(STORAGE_DIR, target).startsWith('..')) {
    throw new Error('Invalid storage path')
  }

  return target
}

function getStoredModelFileName(metadata) {
  return metadata.files
    ?.find((file) => file.fieldName === 'model')
    ?.url.split('/')
    .pop()
}

function isProcessableModelFileName(fileName) {
  return ['.glb', '.gltf'].includes(extname(fileName ?? '').toLowerCase())
}

function hasProcessedModelFile(metadata) {
  return Boolean(
    metadata.processedFiles?.some(
      (file) => file.fieldName === 'model' && file.url.includes('/processed/'),
    ),
  )
}

function hasMaterialTextureFiles(metadata) {
  return (metadata.files ?? []).some((file) =>
    MATERIAL_TEXTURE_FIELDS.has(file.fieldName),
  )
}

function getMultipartField(fields, key, fallback = '') {
  return Object.hasOwn(fields, key) ? fields[key] : fallback
}

function getMaterialBaseColorField(fields, fallback = '') {
  const albedoColor = fields.albedoColor?.trim()
  const baseColor = fields.baseColor?.trim()

  return albedoColor || baseColor || fallback
}

function getMaterialMappingFields(fields, previous = {}) {
  return Object.fromEntries(['normalStrength', 'normalFlipY', 'displacementScale', 'repeatX', 'repeatY', 'rotation']
    .map(key => [key, fields[key] ?? previous[key] ?? '']))
}

function normalizePublicMaterialDetails(fields) {
  for (const field of ['productName', 'brand', 'collection', 'category', 'materialType']) {
    fields[field] = normalizeMaterialLabel(fields[field])
    if (fields[field].length > 100) return 'Material details can contain up to 100 characters per field'
  }
}

function normalizeSimpleMaterialMetadata(metadata) {
  if (metadata.assetKind !== 'material' || hasMaterialTextureFiles(metadata)) {
    return false
  }

  let changed = false
  metadata.metadata = metadata.metadata ?? {}

  if (!metadata.metadata.baseColor) {
    metadata.metadata.baseColor = '#ffffff'
    changed = true
  }

  if (!metadata.metadata.roughness) {
    metadata.metadata.roughness = '0.7'
    changed = true
  }

  if (!metadata.metadata.metalness) {
    metadata.metadata.metalness = '0'
    changed = true
  }

  if (metadata.conversion?.status !== 'complete') {
    metadata.conversion = {
      ...metadata.conversion,
      completedAt: new Date().toISOString(),
      status: 'complete',
    }
    changed = true
  }

  if (changed) {
    metadata.processedFiles = []
    metadata.updatedAt = new Date().toISOString()
  }

  return changed
}

async function listAssetsForManufacturer(manufacturer, assetKinds = ['materials', 'models']) {
  const assets = []

  for (const kind of assetKinds) {
    const root = safeStoragePath(manufacturer.slug, kind)

    if (!(await pathExists(root))) {
      continue
    }

    const assetDirs = await readdir(root, { withFileTypes: true })

    for (const assetDir of assetDirs) {
      if (!assetDir.isDirectory()) {
        continue
      }

      const metadataPath = join(root, assetDir.name, 'metadata.json')
      const metadata = await readJson(metadataPath, null)

      if (metadata) {
        if (normalizeSimpleMaterialMetadata(metadata)) {
          await writeJson(metadataPath, metadata)
        }
        if (metadata.assetKind === 'material' && !metadata.previewUrl &&
          await pathExists(join(root, assetDir.name, LEGACY_MATERIAL_THUMBNAIL))) {
          metadata.previewUrl = publicAssetUrl(manufacturer.slug, 'materials', metadata.id, LEGACY_MATERIAL_THUMBNAIL)
        }

        if (metadata.assetKind === 'model') {
          const modelFileName = getStoredModelFileName(metadata)

          // Backfill existing uploads once, without rerunning texture conversion.
          if (modelFileName && !Array.isArray(metadata.materialNames)) {
            metadata.materialNames = await inferModelMaterialNames(join(root, assetDir.name, modelFileName))
            await writeJson(metadataPath, metadata)
          }

          if (
            modelFileName &&
            (!metadata.inferredDimensions ||
              !Number.isFinite(metadata.inferredDimensions.minX) ||
              !Number.isFinite(metadata.inferredDimensions.maxX) ||
              !Number.isFinite(metadata.inferredDimensions.minZ) ||
              !Number.isFinite(metadata.inferredDimensions.maxZ))
          ) {
            const inferredDimensions = await inferModelDimensions(
              join(root, assetDir.name, modelFileName),
            )

            if (inferredDimensions) {
              metadata.inferredDimensions = inferredDimensions
              metadata.updatedAt = new Date().toISOString()
              await writeJson(metadataPath, metadata)
            }
          }

          const shouldQueueStaleModel =
            modelFileName &&
            isProcessableModelFileName(modelFileName) &&
            !hasProcessedModelFile(metadata) &&
            ['original', 'pending-tool', 'queued', 'running'].includes(
              metadata.conversion?.status,
            )

          if (shouldQueueStaleModel) {
            metadata.conversion = {
              ...metadata.conversion,
              queuedAt: new Date().toISOString(),
              status: 'queued',
            }
            metadata.updatedAt = new Date().toISOString()
            await writeJson(metadataPath, metadata)
            queueModelProcessing(metadataPath, join(root, assetDir.name))
          }
        }

        const previewUrl = metadata.assetKind === 'model' && await pathExists(join(root, assetDir.name, MODEL_THUMBNAIL))
          ? publicAssetUrl(manufacturer.slug, 'models', metadata.id, MODEL_THUMBNAIL)
          : metadata.previewUrl
        assets.push(previewUrl ? { ...metadata, previewUrl } : metadata)
      }
    }
  }

  return assets.sort((first, second) =>
    second.createdAt.localeCompare(first.createdAt),
  )
}

async function migrateHouseDesignerStorage() {
  const legacyPath = safeStoragePath(LEGACY_ADMIN_MANUFACTURER_SLUG)
  const nextPath = safeStoragePath(HOUSE_DESIGNER_MANUFACTURER_SLUG)

  if (await pathExists(nextPath)) {
    return
  }

  if (!(await pathExists(legacyPath))) {
    await mkdir(join(nextPath, 'materials'), { recursive: true })
    await mkdir(join(nextPath, 'models'), { recursive: true })
    return
  }

  try {
    await rename(legacyPath, nextPath)
  } catch {
    await mkdir(join(nextPath, 'materials'), { recursive: true })
    await mkdir(join(nextPath, 'models'), { recursive: true })
  }
}

async function getOrCreateAdminManufacturer(db) {
  let manufacturer = db.manufacturers.find(
    (candidate) => candidate.slug === HOUSE_DESIGNER_MANUFACTURER_SLUG,
  )

  if (manufacturer) {
    if (manufacturer.name !== HOUSE_DESIGNER_MANUFACTURER_NAME) {
      manufacturer.name = HOUSE_DESIGNER_MANUFACTURER_NAME
      await writeDb(db)
    }

    return manufacturer
  }

  manufacturer = {
    createdAt: new Date().toISOString(),
    id: createId(),
    name: HOUSE_DESIGNER_MANUFACTURER_NAME,
    slug: HOUSE_DESIGNER_MANUFACTURER_SLUG,
  }
  db.manufacturers.push(manufacturer)
  await writeDb(db)
  await mkdir(safeStoragePath(manufacturer.slug, 'materials'), { recursive: true })
  await mkdir(safeStoragePath(manufacturer.slug, 'models'), { recursive: true })

  return manufacturer
}

function publicAssetUrl(manufacturerSlug, kind, assetId, fileName) {
  return `/manufacturer-assets/${manufacturerSlug}/${kind}/${assetId}/${fileName}`
}

async function renderMaterialThumbnail(asset, assetDir) {
  const { default: sharp } = await import('sharp')
  const size = 128
  const albedo = asset.files?.find(file => file.fieldName === 'baseColor')?.url.split('/').at(-1)
  let image
  if (albedo) {
    try {
      image = await sharp(join(assetDir, albedo)).rotate().resize(size, size, { fit: 'cover' }).webp({ quality: 80 }).toBuffer()
    } catch { /* Use the base colour when the source image cannot be read. */ }
  }
  const baseColor = asset.metadata?.baseColor
  const colour = /^#[\da-f]{6}$/i.test(baseColor) ? baseColor : '#ffffff'
  return image ?? sharp({ create: { width: size, height: size, channels: 3, background: colour } }).webp({ lossless: true }).toBuffer()
}

async function createMaterialThumbnail(asset, assetDir, staged) {
  const image = await renderMaterialThumbnail(asset, assetDir)
  const fileName = `thumbnail-${createId()}.webp`
  const filePath = join(assetDir, fileName)
  staged?.push(filePath)
  await mkdir(assetDir, { recursive: true })
  await writeFile(filePath, image)
  return publicAssetUrl(asset.manufacturer.slug, 'materials', asset.id, fileName)
}

function queueMissingMaterialThumbnails(manufacturers) {
  for (const { manufacturer, assets } of manufacturers) {
    for (const asset of assets) {
      if (asset.assetKind !== 'material' || asset.previewUrl) continue
      const assetDir = safeStoragePath(manufacturer.slug, 'materials', asset.id)
      if (pendingMaterialThumbnails.has(assetDir)) continue
      pendingMaterialThumbnails.add(assetDir)
      materialThumbnailWrites = materialThumbnailWrites.then(() => mutateAsset(asset.id, async () => {
        const thumbnail = join(assetDir, LEGACY_MATERIAL_THUMBNAIL)
        const current = await readJson(join(assetDir, 'metadata.json'), null)
        if (!current || current.previewUrl || await pathExists(thumbnail)) return
        // Keep the backfill independent of metadata writes by a texture conversion worker.
        const temporary = `${thumbnail}.${createId()}.tmp`
        try {
          await writeFile(temporary, await renderMaterialThumbnail(current, assetDir))
          await rename(temporary, thumbnail)
        } finally {
          await rm(temporary, { force: true })
        }
      })).catch(error => console.warn(`Could not create a thumbnail for material ${asset.id}: ${error.message}`))
        .finally(() => pendingMaterialThumbnails.delete(assetDir))
    }
  }
}

function getJsonChunkFromGlb(buffer) {
  if (buffer.toString('utf8', 0, 4) !== 'glTF') {
    return null
  }

  let offset = 12

  while (offset + 8 <= buffer.length) {
    const chunkLength = buffer.readUInt32LE(offset)
    const chunkType = buffer.readUInt32LE(offset + 4)
    offset += 8

    if (chunkType === 0x4e4f534a) {
      return JSON.parse(buffer.toString('utf8', offset, offset + chunkLength))
    }

    offset += chunkLength
  }

  return null
}

function getModelDimensionsFromGltfJson(gltf) {
  const accessors = Array.isArray(gltf?.accessors) ? gltf.accessors : []
  const meshes = Array.isArray(gltf?.meshes) ? gltf.meshes : []
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let minZ = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let maxZ = Number.NEGATIVE_INFINITY

  for (const mesh of meshes) {
    const primitives = Array.isArray(mesh?.primitives) ? mesh.primitives : []

    for (const primitive of primitives) {
      const positionAccessorIndex = primitive?.attributes?.POSITION
      const accessor =
        typeof positionAccessorIndex === 'number'
          ? accessors[positionAccessorIndex]
          : null

      if (
        !accessor ||
        !Array.isArray(accessor.min) ||
        !Array.isArray(accessor.max) ||
        accessor.min.length < 3 ||
        accessor.max.length < 3
      ) {
        continue
      }

      minX = Math.min(minX, Number(accessor.min[0]))
      minY = Math.min(minY, Number(accessor.min[1]))
      minZ = Math.min(minZ, Number(accessor.min[2]))
      maxX = Math.max(maxX, Number(accessor.max[0]))
      maxY = Math.max(maxY, Number(accessor.max[1]))
      maxZ = Math.max(maxZ, Number(accessor.max[2]))
    }
  }

  const width = maxX - minX
  const height = maxY - minY
  const depth = maxZ - minZ

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(depth) ||
    width <= 0 ||
    height <= 0 ||
    depth <= 0
  ) {
    return null
  }

  return { depth, height, maxX, maxY, maxZ, minX, minY, minZ, width }
}

function transformPoint(matrix, point) {
  const [x, y, z] = point

  return [
    matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
    matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
    matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
  ]
}

function expandBounds(bounds, point) {
  bounds.minX = Math.min(bounds.minX, point[0])
  bounds.minY = Math.min(bounds.minY, point[1])
  bounds.minZ = Math.min(bounds.minZ, point[2])
  bounds.maxX = Math.max(bounds.maxX, point[0])
  bounds.maxY = Math.max(bounds.maxY, point[1])
  bounds.maxZ = Math.max(bounds.maxZ, point[2])
}

function getAccessorLocalBounds(accessor) {
  const min = accessor.getMin([])
  const max = accessor.getMax([])

  if (
    min.length >= 3 &&
    max.length >= 3 &&
    min.every(Number.isFinite) &&
    max.every(Number.isFinite)
  ) {
    return { max, min }
  }

  const count = accessor.getCount()
  const element = []
  const bounds = {
    max: [
      Number.NEGATIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ],
    min: [
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
    ],
  }

  for (let index = 0; index < count; index += 1) {
    accessor.getElement(index, element)

    if (element.length < 3 || !element.slice(0, 3).every(Number.isFinite)) {
      continue
    }

    bounds.min[0] = Math.min(bounds.min[0], element[0])
    bounds.min[1] = Math.min(bounds.min[1], element[1])
    bounds.min[2] = Math.min(bounds.min[2], element[2])
    bounds.max[0] = Math.max(bounds.max[0], element[0])
    bounds.max[1] = Math.max(bounds.max[1], element[1])
    bounds.max[2] = Math.max(bounds.max[2], element[2])
  }

  return bounds.min.every(Number.isFinite) && bounds.max.every(Number.isFinite)
    ? bounds
    : null
}

function getModelDimensionsFromDocument(document) {
  const bounds = {
    maxX: Number.NEGATIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
    maxZ: Number.NEGATIVE_INFINITY,
    minX: Number.POSITIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    minZ: Number.POSITIVE_INFINITY,
  }

  document.getRoot().listScenes().forEach((scene) => {
    scene.traverse((node) => {
      const mesh = node.getMesh()

      if (!mesh) {
        return
      }

      const matrix = node.getWorldMatrix()

      mesh.listPrimitives().forEach((primitive) => {
        const position = primitive.getAttribute('POSITION')

        if (!position) {
          return
        }

        const localBounds = getAccessorLocalBounds(position)

        if (!localBounds) {
          return
        }

        for (const x of [localBounds.min[0], localBounds.max[0]]) {
          for (const y of [localBounds.min[1], localBounds.max[1]]) {
            for (const z of [localBounds.min[2], localBounds.max[2]]) {
              expandBounds(bounds, transformPoint(matrix, [x, y, z]))
            }
          }
        }
      })
    })
  })

  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  const depth = bounds.maxZ - bounds.minZ

  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(depth) ||
    width <= 0 ||
    height <= 0 ||
    depth <= 0
  ) {
    return null
  }

  return { ...bounds, depth, height, width }
}

async function inferModelMaterialNames(filePath) {
  try { return await readModelMaterialNames(filePath) }
  catch (error) { console.warn(`Could not inspect model materials for ${filePath}: ${error.message}`); return [] }
}

async function inferModelDimensions(filePath) {
  const extension = extname(filePath).toLowerCase()

  try {
    if (extension === '.glb' || extension === '.gltf') {
      return getModelDimensionsFromDocument(await modelDimensionIo.read(filePath))
    }

    if (extension === '.glb') {
      return getModelDimensionsFromGltfJson(
        getJsonChunkFromGlb(await readFile(filePath)),
      )
    }

    if (extension === '.gltf') {
      return getModelDimensionsFromGltfJson(
        JSON.parse(await readFile(filePath, 'utf8')),
      )
    }
  } catch (error) {
    console.warn(
      `Could not infer model dimensions for ${filePath}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    )
  }

  return null
}

async function markProcessingStartFailed(metadataPath, error) {
  const metadata = await readJson(metadataPath, null)

  if (!metadata) {
    return
  }

  metadata.conversion = {
    ...metadata.conversion,
    completedAt: new Date().toISOString(),
    errors: [
      {
        fieldName: 'asset',
        message: error instanceof Error ? error.message : String(error),
      },
    ],
    status: 'failed',
  }
  metadata.updatedAt = new Date().toISOString()
  await writeJson(metadataPath, metadata)
}

function queueMaterialProcessing(metadataPath, assetDir) {
  const jobKey = metadataPath

  if (processingJobs.has(jobKey)) {
    return
  }

  processingJobs.add(jobKey)

  let worker

  try {
    worker = spawn(
      process.execPath,
      [join(import.meta.dirname, 'material-conversion-worker.mjs'), metadataPath, assetDir],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    )
  } catch (error) {
    processingJobs.delete(jobKey)
    void markProcessingStartFailed(metadataPath, error)
    return
  }

  worker.stdout.on('data', (chunk) => {
    process.stdout.write(chunk)
  })
  worker.stderr.on('data', (chunk) => {
    process.stderr.write(chunk)
  })
  worker.on('error', async (error) => {
    processingJobs.delete(jobKey)
    const metadata = await readJson(metadataPath, null)

    if (metadata) {
      metadata.conversion = {
        ...metadata.conversion,
        completedAt: new Date().toISOString(),
        errors: [
          {
            fieldName: 'asset',
            message: error instanceof Error ? error.message : String(error),
          },
        ],
        status: 'failed',
      }
      metadata.updatedAt = new Date().toISOString()
      await writeJson(metadataPath, metadata)
    }
  })
  worker.on('exit', () => {
    processingJobs.delete(jobKey)
  })
}

function queueModelProcessing(metadataPath, assetDir) {
  const jobKey = metadataPath

  if (processingJobs.has(jobKey)) {
    return
  }

  processingJobs.add(jobKey)

  let worker

  try {
    worker = spawn(
      process.execPath,
      [join(import.meta.dirname, 'model-conversion-worker.mjs'), metadataPath, assetDir],
      {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    )
  } catch (error) {
    processingJobs.delete(jobKey)
    void markProcessingStartFailed(metadataPath, error)
    return
  }

  worker.stdout.on('data', (chunk) => {
    process.stdout.write(chunk)
  })
  worker.stderr.on('data', (chunk) => {
    process.stderr.write(chunk)
  })
  worker.on('error', async (error) => {
    processingJobs.delete(jobKey)
    const metadata = await readJson(metadataPath, null)

    if (metadata) {
      metadata.conversion = {
        ...metadata.conversion,
        completedAt: new Date().toISOString(),
        errors: [
          {
            fieldName: 'asset',
            message: error instanceof Error ? error.message : String(error),
          },
        ],
        status: 'failed',
      }
      metadata.updatedAt = new Date().toISOString()
      await writeJson(metadataPath, metadata)
    }
  })
  worker.on('exit', () => {
    processingJobs.delete(jobKey)
  })
}

async function handleSignup(request, response) {
  const payload = await readJsonBody(request)
  const name = String(payload.name ?? '').trim()
  const email = String(payload.email ?? '').trim().toLowerCase()
  const password = String(payload.password ?? '')

  if (!name || !email || password.length < 6) {
    sendError(response, 400, 'Name, email and a password of at least 6 characters are required')
    return
  }

  const db = await readDb()

  if (db.users.some((user) => user.email === email)) {
    sendError(response, 409, 'A user with that email already exists')
    return
  }

  const baseSlug = slugify(name) || `manufacturer-${Date.now()}`
  let slug = baseSlug
  let suffix = 2

  while (db.manufacturers.some((manufacturer) => manufacturer.slug === slug)) {
    slug = `${baseSlug}-${suffix}`
    suffix += 1
  }

  const manufacturer = {
    createdAt: new Date().toISOString(),
    id: createId(),
    name,
    slug,
  }
  const { hash, salt } = hashPassword(password)
  const user = {
    email,
    id: createId(),
    manufacturerId: manufacturer.id,
    name,
    passwordHash: hash,
    passwordSalt: salt,
    role: 'manufacturer',
  }

  db.manufacturers.push(manufacturer)
  db.users.push(user)
  await writeDb(db)
  await mkdir(safeStoragePath(slug, 'materials'), { recursive: true })
  await mkdir(safeStoragePath(slug, 'models'), { recursive: true })

  sendJson(response, 201, { manufacturer })
}

async function handleLogin(request, response) {
  const payload = await readJsonBody(request)
  const email = String(payload.email ?? '').trim().toLowerCase()
  const password = String(payload.password ?? '')
  const db = await readDb()
  const user = db.users.find((candidate) => candidate.email === email)

  if (!user || !verifyPassword(password, user) ||
    (process.env.NODE_ENV === 'production' && user.role === 'admin' && password === defaultAdminPassword)) {
    sendError(response, 401, 'Invalid email or password')
    return
  }

  const token = createId()
  const manufacturer =
    user.manufacturerId
      ? db.manufacturers.find((candidate) => candidate.id === user.manufacturerId)
      : user.role === 'admin'
        ? await getOrCreateAdminManufacturer(db)
        : null

  sessions.set(token, { userId: user.id })
  sendJson(response, 200, {
    manufacturer,
    token,
    user: {
      email: user.email,
      id: user.id,
      name: user.name,
      role: user.role,
    },
  })
}

async function handleSession(request, response) {
  const current = await getCurrentUser(request)

  if (!current) {
    sendError(response, 401, 'Not signed in')
    return
  }

  const manufacturer =
    current.user.manufacturerId
      ? current.db.manufacturers.find(
          (candidate) => candidate.id === current.user.manufacturerId,
        )
      : current.user.role === 'admin'
        ? await getOrCreateAdminManufacturer(current.db)
        : null

  sendJson(response, 200, {
    manufacturer,
    user: {
      email: current.user.email,
      id: current.user.id,
      name: current.user.name,
      role: current.user.role,
    },
  })
}

async function handleListAssets(request, response) {
  const current = await getCurrentUser(request)

  if (!current) {
    sendError(response, 401, 'Not signed in')
    return
  }

  const manufacturers =
    current.user.role === 'admin'
      ? current.db.manufacturers
      : current.db.manufacturers.filter(
          (manufacturer) => manufacturer.id === current.user.manufacturerId,
        )
  const layout = await readCatalogueLayout()
  const assetsByManufacturer = await Promise.all(
    manufacturers.map(async (manufacturer) => ({
      assets: (await listAssetsForManufacturer(manufacturer)).map(asset => ({ ...asset, published: isPublishedAsset(asset, layout) })),
      manufacturer,
    })),
  )

  sendJson(response, 200, {
    manufacturers: assetsByManufacturer,
  })
}

async function readCatalogueLayout() {
  return readObjectCatalogue(await readJson(CATALOGUE_PATH, {}))
}

function isPublishedAsset(asset, layout) {
  return layout[`portal-${asset.assetKind}-${asset.id}`]?.published ?? (asset.published !== false)
}

async function handleCatalog(response) {
  const db = await readDb()
  const catalogueLayout = await readCatalogueLayout()
  const manufacturers = await Promise.all(
    db.manufacturers.map(async (manufacturer) => ({
      assets: (await listAssetsForManufacturer(manufacturer)).filter(asset => isPublishedAsset(asset, catalogueLayout)),
      manufacturer,
    })),
  )
  const bundledEdits = await listAssetsForManufacturer(BUNDLED_MATERIAL_OWNER, ['materials'])
  if (bundledEdits.length) manufacturers.push({ assets: bundledEdits, manufacturer: BUNDLED_MATERIAL_OWNER })
  queueMissingMaterialThumbnails(manufacturers)

  sendJson(response, 200, {
    manufacturers,
    catalogueLayout,
    materialCatalogue: await readMaterialCatalogue(),
  })
}

async function readMaterialCatalogue() {
  return readMaterialCatalogueLayout(await readJson(MATERIAL_CATALOGUE_PATH, {}))
}

function getBundledCatalogueMaterials() {
  bundledCatalogueMaterials ??= (async () => {
    const files = await readdir(join(ROOT_DIR, 'src', 'materials', 'catalog'), { recursive: true, withFileTypes: true })
    const definitions = await Promise.all(files.filter(file => file.isFile() && file.name.endsWith('.json'))
      .map(file => readJson(join(file.parentPath, file.name), null)))
    return definitions.filter(material => material?.id)
  })()
  return bundledCatalogueMaterials
}

async function handleMaterialCatalogueUpdate(request, response) {
  const current = await getCurrentUser(request)
  if (!current) return sendError(response, 401, 'Not signed in')
  if (current.user.role !== 'admin') return sendError(response, 403, 'An administrator account is required')
  const change = await readJsonBody(request).catch(() => null)
  const write = materialCatalogueWrites.catch(() => undefined).then(async () => {
    const [layout, objectLayout, bundled] = await Promise.all([readMaterialCatalogue(), readCatalogueLayout(), getBundledCatalogueMaterials()])
    const manufacturers = await Promise.all(current.db.manufacturers.map(async manufacturer => ({
      assets: (await listAssetsForManufacturer(manufacturer, ['materials'])).filter(asset => isPublishedAsset(asset, objectLayout)),
    })))
    manufacturers.push({ assets: await listAssetsForManufacturer(BUNDLED_MATERIAL_OWNER, ['materials']) })
    const { materials } = createRuntimePortalCatalog({ manufacturers })
    let next
    try { next = changeMaterialCatalogue(layout, [...new Map([...bundled, ...materials].map(material => [material.id, material])).values()], change) }
    catch (error) { return { error: error.message } }
    const temporary = `${MATERIAL_CATALOGUE_PATH}.${createId()}.tmp`
    try {
      await writeJson(temporary, next)
      await rename(temporary, MATERIAL_CATALOGUE_PATH)
    } finally { await rm(temporary, { force: true }) }
    return { materialCatalogue: next }
  })
  materialCatalogueWrites = write
  const result = await write
  if (result.error) return sendError(response, 400, result.error)
  sendJson(response, 200, result)
}

async function handleCatalogueUpdate(request, response) {
  const current = await getCurrentUser(request)
  if (!current) return sendError(response, 401, 'Not signed in')
  if (current.user.role !== 'admin') return sendError(response, 403, 'An administrator account is required')

  const payload = await readJsonBody(request).catch(() => null)
  const entry = readObjectCatalogueEntry(payload?.entry)
  const id = payload?.id
  if (!isObjectCatalogueId(id) || !entry || !Object.keys(entry).length) return sendError(response, 400, 'Invalid catalogue change')
  const publishedAsset = entry.published !== undefined && /^portal-(?:model|material)-([a-f\d]{32})$/.exec(id)
  if (entry.published !== undefined && !publishedAsset) return sendError(response, 400, 'Invalid asset to publish')

  const update = () => {
    const write = catalogueWrites.catch(() => undefined).then(async () => {
      const layout = await readCatalogueLayout()
      layout[id] = { ...layout[id], ...entry }
      const temporary = `${CATALOGUE_PATH}.${createId()}.tmp`
      try {
        await writeJson(temporary, layout)
        await rename(temporary, CATALOGUE_PATH)
      } finally { await rm(temporary, { force: true }) }
      return layout[id]
    })
    catalogueWrites = write
    return write
  }
  sendJson(response, 200, { entry: await (publishedAsset ? mutateAsset(publishedAsset[1], update) : update()) })
}

// Approval and manufacturer changes to the same upload must see the latest role restrictions.
async function mutateAsset(id, operation) {
  const task = (assetMutations.get(id) ?? Promise.resolve()).catch(() => undefined).then(operation)
  assetMutations.set(id, task)
  try { return await task }
  finally { if (assetMutations.get(id) === task) assetMutations.delete(id) }
}

async function mayEditAsset(current, asset, response) {
  if (current.user.role === 'admin' || !isPublishedAsset(asset, await readCatalogueLayout())) return true
  sendError(response, 403, 'Only an administrator can change a published asset')
  return false
}

async function handleEditPublicMaterial(request, response, materialId) {
  const current = await getCurrentUser(request)
  if (!current) return sendError(response, 401, 'Not signed in')
  if (current.user.role !== 'admin') return sendError(response, 403, 'An administrator account is required')
  const uploadedId = /^portal-material-([a-f\d]{32})$/.exec(materialId)?.[1]
  const bundled = uploadedId ? undefined : (await getBundledCatalogueMaterials()).find(material => material.id === materialId)
  if (!uploadedId && !bundled) return sendError(response, 404, 'That public material is no longer available')

  const { fields, files } = parseMultipart(request, await readRequestBody(request))
  const invalidDetails = normalizePublicMaterialDetails(fields)
  if (invalidDetails) return sendError(response, 400, invalidDetails)
  if (!fields.productName || !fields.brand || !fields.category || !fields.materialType) {
    return sendError(response, 400, 'Enter a name, brand, category and material type')
  }
  const baseColor = getMaterialBaseColorField(fields)
  if (!/^#[\da-f]{6}$/i.test(baseColor)) return sendError(response, 400, 'Choose a valid base colour')
  const removeMaps = (fields.removeMaps ?? '').split(',').filter(Boolean)
  const changedMaps = new Set([...removeMaps, ...files.map(file => file.fieldName)])
  if ([...changedMaps].some(field => !MATERIAL_TEXTURE_FIELDS.has(field)) || changedMaps.size !== removeMaps.length + files.length ||
    files.some(file => !/^\.(png|jpe?g|webp)$/i.test(extname(file.filename)))) {
    return sendError(response, 400, 'Choose one PNG, JPEG or WebP replacement per texture map')
  }

  const assetId = uploadedId ?? materialId
  await mutateAsset(assetId, async () => {
    let asset, assetDir
    if (bundled) {
      assetDir = safeStoragePath(BUNDLED_MATERIAL_OWNER.slug, 'materials', assetId)
      asset = await readJson(join(assetDir, 'metadata.json'), null) ?? {
        id: assetId, bundledMaterialId: materialId, manufacturer: BUNDLED_MATERIAL_OWNER,
        assetKind: 'material', published: true, files: [], createdAt: new Date().toISOString(),
        conversion: { status: 'complete', target: 'ktx2-2048' }, metadata: {},
      }
    } else {
      for (const manufacturer of current.db.manufacturers) {
        const directory = safeStoragePath(manufacturer.slug, 'materials', assetId)
        asset = await readJson(join(directory, 'metadata.json'), null)
        if (asset) { assetDir = directory; break }
      }
      if (asset?.assetKind !== 'material' || !isPublishedAsset(asset, await readCatalogueLayout())) {
        return sendError(response, 404, 'That public material is no longer available')
      }
    }
    const metadataPath = join(assetDir, 'metadata.json')
    if (processingJobs.has(metadataPath)) return sendError(response, 409, 'Textures are still processing. Try saving again in a moment.')
    const original = bundled ?? createRuntimePortalCatalog({ manufacturers: [{ assets: [asset] }] }).materials[0]
    if (!original) return sendError(response, 404, 'That public material is no longer available')

    // Keep previous versions available to readers until the new record is committed.
    const stored = asset.files.filter(file => !changedMaps.has(file.fieldName))
    const processed = (asset.processedFiles ?? []).filter(file => !changedMaps.has(file.fieldName))
    const staged = []
    const temporary = `${metadataPath}.${createId()}.tmp`
    let committed = false
    try {
      if (files.length) {
        const { convertMaterialTextureToKtx2 } = await import('./material-conversion-worker.mjs')
        await mkdir(join(assetDir, 'processed'), { recursive: true })
        for (const file of files) {
          const version = `${slugify(file.fieldName)}-${createId()}`
          const name = `${version}${extname(file.filename).toLowerCase()}`
          const raw = join(assetDir, name), compressed = join(assetDir, 'processed', `${version}.ktx2`)
          staged.push(raw, compressed)
          await writeFile(raw, file.data)
          let processing
          try { processing = await convertMaterialTextureToKtx2(raw, compressed, file.fieldName) }
          catch { return sendError(response, 400, `Could not process the ${file.fieldName} texture. Choose a valid image.`) }
          const url = publicAssetUrl(asset.manufacturer.slug, 'materials', assetId, name)
          stored.push({ contentType: file.contentType, fieldName: file.fieldName, originalName: file.filename, size: file.data.length, url })
          processed.push({ contentType: 'image/ktx2', fieldName: file.fieldName, originalName: file.filename,
            size: (await stat(compressed)).size, processing, sourceUrl: url,
            url: publicAssetUrl(asset.manufacturer.slug, 'materials', assetId, `processed/${version}.ktx2`) })
        }
      }
      const timestamp = new Date().toISOString()
      const textureCount = stored.filter(file => MATERIAL_TEXTURE_FIELDS.has(file.fieldName)).length
      const previous = { ...asset.metadata }
      delete previous.category
      delete previous.collection
      const next = { ...asset,
        category: fields.category, collection: fields.collection, files: stored, processedFiles: processed, updatedAt: timestamp,
        conversion: changedMaps.size ? { ...asset.conversion, completedAt: timestamp, errors: [],
          status: processed.length === textureCount ? 'complete' : 'partial' } : asset.conversion,
        metadata: { ...previous, ...getMaterialMappingFields(fields, previous), ...getMaterialVariationMetadata(fields, previous),
          catalogueFolder: previous.catalogueFolder ?? getMaterialCatalogueFolder(original, emptyMaterialCatalogue),
          brand: fields.brand, productName: fields.productName,
          surfaceCategory: parseSurfaceCategory(fields.surfaceCategory) ?? original.category,
          materialType: fields.materialType, baseColor,
          roughness: getMultipartField(fields, 'pbrRoughness', previous.roughness),
          metalness: getMultipartField(fields, 'pbrMetalness', previous.metalness),
          imageBasedLighting: getMultipartField(fields, 'imageBasedLighting', previous.imageBasedLighting),
          realWorldWidthMeters: getMultipartField(fields, 'realWorldWidthMeters', previous.realWorldWidthMeters),
          realWorldHeightMeters: getMultipartField(fields, 'realWorldHeightMeters', previous.realWorldHeightMeters),
          ...Object.fromEntries(['colourFamily', 'finish', 'productUrl', 'sku', 'tags'].map(key => [key, getMultipartField(fields, key, previous[key])])),
        },
      }
      if (!next.previewUrl || changedMaps.has('baseColor') || baseColor !== original.pbr.baseColor) {
        next.previewUrl = await createMaterialThumbnail(next, assetDir, staged)
      }
      await writeJson(temporary, next)
      await rename(temporary, metadataPath)
      committed = true
      const { materials: [material] } = createRuntimePortalCatalog({ manufacturers: [{ assets: [next] }] })
      sendJson(response, 200, { material })
    } finally {
      await rm(temporary, { force: true })
      if (!committed) await Promise.all(staged.map(path => rm(path, { force: true })))
    }
  })
}

async function handleUpload(request, response, publishingKind) {
  const current = await getCurrentUser(request)

  if (!current) {
    sendError(response, 401, 'Not signed in')
    return
  }
  if (publishingKind && current.user.role !== 'admin') return sendError(response, 403, 'An administrator account is required')

  const body = await readRequestBody(request)
  const { fields, files } = parseMultipart(request, body)
  const publishingMaterial = publishingKind === 'material'
  if (publishingKind === 'model' && (fields.assetKind !== 'model' || !fields.productName?.trim() ||
      !files.some(file => file.fieldName === 'model' && /\.(glb|gltf|fbx|obj)$/i.test(file.filename)))) {
    return sendError(response, 400, 'Choose a named model file to publish')
  }
  let surfaceCategory
  if (publishingMaterial) {
    const invalidDetails = normalizePublicMaterialDetails(fields)
    if (invalidDetails) return sendError(response, 400, invalidDetails)
    if (fields.assetKind !== 'material' || !fields.productName) return sendError(response, 400, 'Choose a named material to publish')
    surfaceCategory = parseSurfaceCategory(fields.surfaceCategory)
  }
  let catalogueFolder
  if (publishingMaterial && Object.hasOwn(fields, 'catalogueFolder')) {
    try { catalogueFolder = normalizeMaterialFolder(fields.catalogueFolder) }
    catch (error) { return sendError(response, 400, error.message) }
  }
  if (fields.assetKind === 'model' && current.user.role === 'admin' && Object.hasOwn(fields, 'catalogueFolder')) {
    const entry = readObjectCatalogueEntry({ folder: fields.catalogueFolder })
    if (!entry) return sendError(response, 400, 'Choose a valid catalogue folder')
    catalogueFolder = entry.folder
  }
  const assetKind = fields.assetKind === 'model' ? 'models' : 'materials'
  let manufacturer =
    current.user.role === 'admin'
      ? fields.manufacturerId
        ? current.db.manufacturers.find(
            (candidate) => candidate.id === fields.manufacturerId,
          )
        : await getOrCreateAdminManufacturer(current.db)
      : current.db.manufacturers.find(
          (candidate) => candidate.id === current.user.manufacturerId,
        )

  if (!manufacturer) {
    sendError(response, 400, 'Manufacturer is required')
    return
  }

  const assetId = createId()
  const assetDir = safeStoragePath(manufacturer.slug, assetKind, assetId)
  await mkdir(assetDir, { recursive: true })

  const storedFiles = []

  for (const file of files) {
    const extension = extname(file.filename).toLowerCase()
    const safeName = `${slugify(file.fieldName)}${extension || '.bin'}`
    const filePath = join(assetDir, safeName)
    await writeFile(filePath, file.data)
    storedFiles.push({
      contentType: file.contentType,
      fieldName: file.fieldName,
      originalName: file.filename,
      size: file.data.length,
      url: publicAssetUrl(manufacturer.slug, assetKind, assetId, safeName),
    })
  }

  const metadataAssetKind = assetKind === 'models' ? 'model' : 'material'
  const modelFile = storedFiles.find((file) => file.fieldName === 'model')
  const inferredDimensions =
    metadataAssetKind === 'model' && modelFile
      ? await inferModelDimensions(join(assetDir, modelFile.url.split('/').pop() ?? ''))
      : null
  const metadata = {
    assetKind: metadataAssetKind,
    published: current.user.role === 'admin',
    category: fields.category ?? '',
    collection: fields.collection ?? '',
    conversion: {
      status: 'queued',
      target: assetKind === 'models' ? 'optimized-glb-with-ktx2' : 'ktx2-2048',
    },
    createdAt: new Date().toISOString(),
    files: storedFiles,
    id: assetId,
    manufacturer: {
      id: manufacturer.id,
      name: manufacturer.name,
      slug: manufacturer.slug,
    },
    inferredDimensions,
    materialNames: metadataAssetKind === 'model' && modelFile
      ? await inferModelMaterialNames(join(assetDir, modelFile.url.split('/').pop() ?? '')) : undefined,
    metadata: {
      ...getMaterialVariationMetadata(fields),
      ...(metadataAssetKind === 'material' && getMaterialMappingFields(fields)),
      ...(catalogueFolder !== undefined && { catalogueFolder }),
      ...((publishingMaterial || metadataAssetKind === 'model') && fields.brand && { brand: fields.brand }),
      ...(surfaceCategory && { surfaceCategory }),
      baseColor: getMaterialBaseColorField(fields),
      colourFamily: fields.colourFamily ?? '',
      depth: fields.depth ?? '',
      doorLeafCount: ['1', '2'].includes(fields.doorLeafCount) ? fields.doorLeafCount : '',
      finish: fields.finish ?? '',
      height: fields.height ?? '',
      imageBasedLighting: fields.imageBasedLighting === 'true' ? 'true' : 'false',
      materialType: fields.materialType ?? '',
      metalness: fields.pbrMetalness ?? fields.metalness ?? '',
      modelBehavior: fields.modelBehavior ?? '',
      objectType: fields.objectType ?? '',
      openingWidth: fields.openingWidth ?? '',
      placement: ['floor', 'wall-mounted', 'ceiling-mounted'].includes(fields.placement) ? fields.placement : '',
      productName: fields.productName ?? '',
      productUrl: fields.productUrl ?? '',
      realWorldHeightMeters: fields.realWorldHeightMeters ?? '',
      realWorldWidthMeters: fields.realWorldWidthMeters ?? '',
      roughness: fields.pbrRoughness ?? fields.roughness ?? '',
      sku: fields.sku ?? '',
      tags: fields.tags ?? '',
      width: fields.width ?? '',
    },
    updatedAt: new Date().toISOString(),
  }

  const metadataPath = join(assetDir, 'metadata.json')
  if (metadata.assetKind === 'material') metadata.previewUrl = await createMaterialThumbnail(metadata, assetDir)
  await writeJson(metadataPath, metadata)

  if (metadata.assetKind === 'material' && !hasMaterialTextureFiles(metadata)) {
    metadata.conversion = {
      ...metadata.conversion,
      completedAt: new Date().toISOString(),
      status: 'complete',
    }
    metadata.updatedAt = new Date().toISOString()
    await writeJson(metadataPath, metadata)
  } else if (metadata.assetKind === 'material') {
    queueMaterialProcessing(metadataPath, assetDir)
  } else {
    queueModelProcessing(metadataPath, assetDir)
  }

  sendJson(response, 201, { asset: metadata })
}

async function handleProcessAsset(request, response, pathname) {
  const current = await getCurrentUser(request)

  if (!current) {
    sendError(response, 401, 'Not signed in')
    return
  }

  const [, , , , manufacturerSlug, kind, assetId] = pathname.split('/')
  const manufacturer = current.db.manufacturers.find(
    (candidate) => candidate.slug === manufacturerSlug,
  )

  if (!manufacturer) {
    sendError(response, 404, 'Manufacturer was not found')
    return
  }

  if (
    current.user.role !== 'admin' &&
    current.user.manufacturerId !== manufacturer.id
  ) {
    sendError(response, 403, 'You cannot process assets for this manufacturer')
    return
  }

  if (!['materials', 'models'].includes(kind)) {
    sendError(response, 400, 'Invalid asset kind')
    return
  }

  const assetDir = safeStoragePath(manufacturerSlug, kind, assetId)
  const metadataPath = join(assetDir, 'metadata.json')
  const metadata = await readJson(metadataPath, null)

  if (!metadata) {
    sendError(response, 404, 'Asset was not found')
    return
  }
  if (!await mayEditAsset(current, metadata, response)) return

  if (kind === 'materials' && !hasMaterialTextureFiles(metadata)) {
    metadata.processedFiles = []
    metadata.conversion = {
      ...metadata.conversion,
      completedAt: new Date().toISOString(),
      status: 'complete',
    }
    metadata.updatedAt = new Date().toISOString()
    await writeJson(metadataPath, metadata)
    sendJson(response, 200, { asset: metadata })
    return
  }

  metadata.conversion = {
    ...metadata.conversion,
    queuedAt: new Date().toISOString(),
    status: 'queued',
  }
  metadata.updatedAt = new Date().toISOString()
  await writeJson(metadataPath, metadata)
  if (kind === 'materials') {
    queueMaterialProcessing(metadataPath, assetDir)
  } else {
    queueModelProcessing(metadataPath, assetDir)
  }
  sendJson(response, 202, { asset: metadata })
}

async function handleUpdateAsset(request, response, pathname) {
  const current = await getCurrentUser(request)

  if (!current) {
    sendError(response, 401, 'Not signed in')
    return
  }

  const [, , , , manufacturerSlug, kind, assetId] = pathname.split('/')
  const manufacturer = current.db.manufacturers.find(
    (candidate) => candidate.slug === manufacturerSlug,
  )

  if (!manufacturer) {
    sendError(response, 404, 'Manufacturer was not found')
    return
  }

  if (
    current.user.role !== 'admin' &&
    current.user.manufacturerId !== manufacturer.id
  ) {
    sendError(response, 403, 'You cannot modify assets for this manufacturer')
    return
  }

  if (!['materials', 'models'].includes(kind)) {
    sendError(response, 400, 'Invalid asset kind')
    return
  }

  const assetDir = safeStoragePath(manufacturerSlug, kind, assetId)
  const metadataPath = join(assetDir, 'metadata.json')
  const metadata = await readJson(metadataPath, null)

  if (!metadata) {
    sendError(response, 404, 'Asset was not found')
    return
  }
  if (!await mayEditAsset(current, metadata, response)) return

  const body = await readRequestBody(request)
  const { fields, files } = parseMultipart(request, body)
  const expectedAssetKind = kind === 'models' ? 'model' : 'material'

  if (fields.assetKind && fields.assetKind !== expectedAssetKind) {
    sendError(response, 400, 'Asset kind cannot be changed')
    return
  }

  const previousBaseColor = metadata.metadata?.baseColor
  const replacementFields = new Set(files.map((file) => file.fieldName))
  if (expectedAssetKind === 'model' && replacementFields.has('model')) {
    replacementFields.add('generatedPreview')
    await rm(join(assetDir, MODEL_THUMBNAIL), { force: true })
  }
  const retainedFiles = (metadata.files ?? []).filter(
    (file) => !replacementFields.has(file.fieldName),
  )
  const storedFiles = []

  for (const file of files) {
    const extension = extname(file.filename).toLowerCase()
    const safeName = `${slugify(file.fieldName)}${extension || '.bin'}`
    const filePath = join(assetDir, safeName)
    const previousFile = metadata.files?.find(
      (candidate) => candidate.fieldName === file.fieldName,
    )
    const previousFileName = previousFile?.url.split('/').pop()

    if (previousFileName && previousFileName !== safeName) {
      await rm(join(assetDir, previousFileName), { force: true })
    }

    await writeFile(filePath, file.data)
    storedFiles.push({
      contentType: file.contentType,
      fieldName: file.fieldName,
      originalName: file.filename,
      size: file.data.length,
      url: publicAssetUrl(manufacturer.slug, kind, assetId, safeName),
    })
  }

  metadata.category = fields.category ?? ''
  metadata.collection = fields.collection ?? ''
  metadata.files = [...retainedFiles, ...storedFiles]
  const placement = getMultipartField(fields, 'placement', metadata.metadata?.placement)
  metadata.metadata = {
    ...metadata.metadata,
    ...(expectedAssetKind === 'model' && Object.hasOwn(fields, 'brand') && { brand: fields.brand }),
    ...getMaterialVariationMetadata(fields, metadata.metadata),
    ...(expectedAssetKind === 'material' && getMaterialMappingFields(fields, metadata.metadata)),
    baseColor: getMaterialBaseColorField(
      fields,
      metadata.metadata?.baseColor ?? '',
    ),
    colourFamily: fields.colourFamily ?? '',
    depth: fields.depth ?? '',
    doorLeafCount: fields.doorLeafCount === undefined ? metadata.metadata?.doorLeafCount ?? '' :
      ['1', '2'].includes(fields.doorLeafCount) ? fields.doorLeafCount : '',
    finish: fields.finish ?? '',
    height: fields.height ?? '',
    imageBasedLighting:
      fields.imageBasedLighting ??
      metadata.metadata?.imageBasedLighting ??
      'false',
    materialType: fields.materialType ?? '',
    metalness: fields.pbrMetalness ??
      getMultipartField(fields, 'metalness', metadata.metadata?.metalness ?? ''),
    modelBehavior: fields.modelBehavior ?? '',
    objectType: fields.objectType ?? '',
    openingWidth: fields.openingWidth ?? '',
    placement: ['floor', 'wall-mounted', 'ceiling-mounted'].includes(placement) ? placement : '',
    productName: fields.productName ?? '',
    productUrl: fields.productUrl ?? '',
    realWorldHeightMeters: fields.realWorldHeightMeters ?? '',
    realWorldWidthMeters: fields.realWorldWidthMeters ?? '',
    roughness: fields.pbrRoughness ??
      getMultipartField(fields, 'roughness', metadata.metadata?.roughness ?? ''),
    sku: fields.sku ?? '',
    tags: fields.tags ?? '',
    width: fields.width ?? '',
  }
  metadata.updatedAt = new Date().toISOString()

  if (files.length > 0) {
    await rm(join(assetDir, 'processed'), { force: true, recursive: true })
    metadata.processedFiles = []
    metadata.conversion = {
      ...metadata.conversion,
      queuedAt: new Date().toISOString(),
      status: 'queued',
    }

    if (expectedAssetKind === 'model' && replacementFields.has('model')) {
      const modelFile = metadata.files.find((file) => file.fieldName === 'model')
      metadata.inferredDimensions = modelFile
        ? await inferModelDimensions(join(assetDir, modelFile.url.split('/').pop() ?? ''))
        : null
      metadata.materialNames = modelFile
        ? await inferModelMaterialNames(join(assetDir, modelFile.url.split('/').pop() ?? '')) : []
    }
  }

  if (expectedAssetKind === 'material' && !hasMaterialTextureFiles(metadata)) {
    metadata.processedFiles = []
    metadata.conversion = {
      ...metadata.conversion,
      completedAt: new Date().toISOString(),
      status: 'complete',
    }
  }
  if (expectedAssetKind === 'material' && (!metadata.previewUrl || replacementFields.has('baseColor') ||
    metadata.metadata.baseColor !== previousBaseColor)) {
    metadata.previewUrl = await createMaterialThumbnail(metadata, assetDir)
  }

  await writeJson(metadataPath, metadata)

  if (files.length > 0) {
    if (expectedAssetKind === 'material' && hasMaterialTextureFiles(metadata)) {
      queueMaterialProcessing(metadataPath, assetDir)
    } else if (expectedAssetKind === 'model') {
      queueModelProcessing(metadataPath, assetDir)
    }
  }

  sendJson(response, 200, { asset: metadata })
}

async function handleDeleteAsset(request, response, pathname) {
  const current = await getCurrentUser(request)

  if (!current) {
    sendError(response, 401, 'Not signed in')
    return
  }

  const [, , , , manufacturerSlug, kind, assetId] = pathname.split('/')
  const manufacturer = current.db.manufacturers.find(
    (candidate) => candidate.slug === manufacturerSlug,
  )

  if (!manufacturer) {
    sendError(response, 404, 'Manufacturer was not found')
    return
  }

  if (
    current.user.role !== 'admin' &&
    current.user.manufacturerId !== manufacturer.id
  ) {
    sendError(response, 403, 'You cannot delete assets for this manufacturer')
    return
  }

  if (!['materials', 'models'].includes(kind)) {
    sendError(response, 400, 'Invalid asset kind')
    return
  }

  const assetDir = safeStoragePath(manufacturerSlug, kind, assetId)
  const metadata = await readJson(join(assetDir, 'metadata.json'), null)
  if (!metadata) return sendError(response, 404, 'Asset was not found')
  if (!await mayEditAsset(current, metadata, response)) return
  await rm(assetDir, {
    force: true,
    recursive: true,
  })
  sendJson(response, 200, { deleted: true })
}

async function serveStoredAsset(request, response, pathname) {
  const relativePath = decodeURIComponent(pathname.replace(/^\/manufacturer-assets\//, ''))
  const target = safeStoragePath(...relativePath.split('/'))

  if (!(await pathExists(target))) {
    sendError(response, 404, 'File was not found')
    return
  }

  const extension = extname(target).toLowerCase()
  const contentTypes = {
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.json': 'application/json',
    '.ktx2': 'image/ktx2',
    '.png': 'image/png',
    '.webp': 'image/webp',
  }

  response.writeHead(200, {
    'content-type': contentTypes[extension] ?? 'application/octet-stream',
  })
  createReadStream(target).pipe(response)
}

async function route(request, response) {
  const url = new URL(request.url ?? '/', `http://${request.headers.host}`)
  const { pathname } = url

  try {
    if (request.method === 'GET' && pathname === '/api/portal/health') {
      sendJson(response, 200, { ok: true, storageDir: STORAGE_DIR })
      return
    }

    if (request.method === 'POST' && pathname === '/api/portal/signup') {
      await handleSignup(request, response)
      return
    }

    if (request.method === 'POST' && pathname === '/api/portal/login') {
      await handleLogin(request, response)
      return
    }

    if (request.method === 'GET' && pathname === '/api/portal/session') {
      await handleSession(request, response)
      return
    }

    if (request.method === 'GET' && pathname === '/api/portal/assets') {
      await handleListAssets(request, response)
      return
    }

    if (request.method === 'GET' && pathname === '/api/portal/catalog') {
      await handleCatalog(response)
      return
    }

    if (request.method === 'PATCH' && pathname === '/api/portal/catalogue-layout') {
      await handleCatalogueUpdate(request, response)
      return
    }

    if (request.method === 'PATCH' && pathname === '/api/portal/material-catalogue') {
      await handleMaterialCatalogueUpdate(request, response)
      return
    }

    if (request.method === 'POST' && pathname === '/api/portal/assets') {
      await handleUpload(request, response)
      return
    }

    if (request.method === 'POST' && pathname === '/api/portal/materials/publish') {
      await handleUpload(request, response, 'material')
      return
    }

    if (request.method === 'POST' && pathname === '/api/portal/models/publish') {
      await handleUpload(request, response, 'model')
      return
    }

    const publicMaterialEdit = /^\/api\/portal\/materials\/([a-z\d][a-z\d_-]{0,159})$/i.exec(pathname)
    if (request.method === 'PATCH' && publicMaterialEdit) {
      await handleEditPublicMaterial(request, response, publicMaterialEdit[1])
      return
    }

    if (request.method === 'PATCH' && pathname.startsWith('/api/portal/assets/')) {
      await mutateAsset(pathname.split('/')[6], () => handleUpdateAsset(request, response, pathname))
      return
    }

    if (
      request.method === 'POST' &&
      pathname.startsWith('/api/portal/process/')
    ) {
      await mutateAsset(pathname.split('/')[6], () => handleProcessAsset(request, response, pathname))
      return
    }

    if (request.method === 'DELETE' && pathname.startsWith('/api/portal/assets/')) {
      await mutateAsset(pathname.split('/')[6], () => handleDeleteAsset(request, response, pathname))
      return
    }

    if (request.method === 'GET' && pathname.startsWith('/manufacturer-assets/')) {
      await serveStoredAsset(request, response, pathname)
      return
    }

    sendError(response, 404, 'Not found')
  } catch (error) {
    sendError(response, 500, error instanceof Error ? error.message : String(error))
  }
}

await ensureDb()

const server = createServer(route).listen(PORT, () => {
  console.log(`Asset portal server listening on http://localhost:${server.address().port}`)
  console.log(`Storage directory: ${pathToFileURL(STORAGE_DIR).href}`)
})
