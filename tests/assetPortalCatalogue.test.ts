import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { createPublicMaterialUpload } from '../src/materials/materialTransfer.ts'
import { getMaterialCatalogueFolder } from '../src/materials/materialCatalogueLayout.ts'
import { createRuntimePortalCatalog } from '../src/portalCatalog.ts'
import { portalRequest } from '../src/assetPortalClient.ts'
import { createPictureFrameDesign, pictureFrameDefinition } from '../src/pictureFrameDesign.ts'
import { createDoorDesign, createGarageDoorDesign } from '../src/doorDesign.ts'
import { createKitchenUnitDesign } from '../src/kitchenUnitDesign.ts'
import { createWindowDesign } from '../src/windowDesign.ts'
import { createStairDesign } from '../src/stairDesign.ts'
import { getModelLibraryRoot } from '../src/models/modelLibrarySections.ts'

test('public material writes report a missing route as an outdated asset portal', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'Not found' }, { status: 404 }))
  await assert.rejects(portalRequest('/api/portal/material-catalogue', { method: 'PATCH' }), /Restart the asset portal/)
  await assert.rejects(portalRequest('/api/portal/materials/publish', { method: 'POST' }), /Restart the asset portal/)
  await assert.rejects(portalRequest('/api/portal/materials/dulux-timeless-matt', { method: 'PATCH' }), /Restart the asset portal/)
  await assert.rejects(portalRequest('/api/portal/assets/example'), /Not found/)
})

test('public catalogue mutations require admin approval and preserve model records', { timeout: 30000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'hd-catalogue-'))
  const password = 'catalogue-test-password'
  const portal = spawn(process.execPath, [fileURLToPath(new URL('../server/asset-portal.mjs', import.meta.url))], {
    env: { ...process.env, ASSET_PORTAL_PORT: '0', ASSET_PORTAL_STORAGE_DIR: directory, ASSET_PORTAL_ADMIN_PASSWORD: password, NODE_ENV: 'production' },
    windowsHide: true,
  })
  t.after(async () => {
    if (portal.exitCode === null && portal.signalCode === null && portal.pid !== undefined) {
      const closed = once(portal, 'close')
      portal.kill()
      await closed
    }
    assert.equal(dirname(directory), tmpdir())
    await rm(directory, { recursive: true, force: true })
  })
  const port = await new Promise<string>((resolve, reject) => {
    portal.once('error', reject)
    portal.once('exit', code => reject(new Error(`Asset portal exited with code ${code}`)))
    portal.stdout.setEncoding('utf8')
    portal.stdout.on('data', (chunk: string) => {
      const match = /listening on http:\/\/localhost:(\d+)/.exec(chunk)
      if (match) resolve(match[1])
    })
  })
  const request = (path: string, options: RequestInit = {}) => fetch(`http://127.0.0.1:${port}/api/portal/${path}`,
    { ...options, signal: AbortSignal.timeout(5000) })
  const readAsset = (path: string) => fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(5000) })
  const previewPixel = async (url: string) => {
    const response = await readAsset(url)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'image/webp')
    const preview = sharp(Buffer.from(await response.arrayBuffer()))
    const { width, height, format } = await preview.metadata()
    assert.deepEqual([width, height, format], [128, 128, 'webp'])
    return [...await preview.extract({ left: 64, top: 64, width: 1, height: 1 }).removeAlpha().raw().toBuffer()]
  }
  const json = (path: string, body: unknown, token?: string, method = 'POST') => request(path, { method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) })
  const owner = { name: 'Test fixtures', email: 'owner@example.invalid', password: 'supplier-test-password' }
  assert.equal((await json('signup', owner)).status, 404)
  assert.equal((await json('login', { email: 'admin@housedesigner.local', password: 'admin' })).status, 401)
  const login = await json('login', { email: 'admin@housedesigner.local', password })
  assert.equal(login.status, 200)
  const admin = await login.json()
  // Simulate an installation with a previously registered supplier and their stored assets.
  const dbPath = join(directory, 'portal-db.json')
  const db = JSON.parse(await readFile(dbPath, 'utf8'))
  const legacyOwner = { id: 'legacy-owner', name: owner.name, slug: 'legacy-owner' }
  db.manufacturers.push(legacyOwner)
  db.users.push({ ...db.users.find((user: { role: string }) => user.role === 'admin'),
    id: 'former-supplier', manufacturerId: legacyOwner.id, role: 'manufacturer', email: owner.email })
  await writeFile(dbPath, JSON.stringify(db))
  assert.equal((await json('login', { email: owner.email, password })).status, 401)
  assert.equal((await request('assets', { headers: { authorization: `Bearer ${admin.token}` } })).status, 404)
  const expiredUpload = new FormData()
  expiredUpload.set('baseColor', new Blob([new Uint8Array(12 * 1024 * 1024)]), 'texture.png')
  const expiredResponse = await request('materials/publish', { method: 'POST', headers: {
    authorization: 'Bearer expired-test-session', connection: 'close',
  }, body: expiredUpload })
  assert.equal(expiredResponse.status, 401)
  assert.deepEqual(await expiredResponse.json(), { error: 'Not signed in' })
  const oversized = await new Promise<{ status?: number; error: string }>((resolve, reject) => {
    const upload = httpRequest(`http://127.0.0.1:${port}/api/portal/materials/publish`, { method: 'POST', headers: {
      authorization: `Bearer ${admin.token}`, 'content-length': 251 * 1024 * 1024,
    } }, response => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', chunk => { body += chunk })
      response.on('end', () => resolve({ status: response.statusCode, error: JSON.parse(body).error }))
      response.on('error', reject)
    })
    upload.on('error', reject)
    upload.setTimeout(5000, () => upload.destroy(new Error('Timed out waiting for the upload limit response.')))
    upload.end()
  })
  assert.equal(oversized.status, 413)
  assert.match(oversized.error, /250 MB limit/)
  const change = (id: string, entry: object, token?: string) => json('catalogue-layout', { id, entry }, token, 'PATCH')
  assert.equal((await change('sofa', { folder: 'Furniture/Seating' })).status, 401)
  assert.equal((await change('sofa', { folder: ' Furniture / Seating ' }, admin.token)).status, 200)
  assert.equal((await change('sofa', { removed: true }, admin.token)).status, 200)
  const restored = await change('sofa', { removed: false }, admin.token)
  assert.deepEqual((await restored.json()).entry, { folder: 'Furniture/Seating', removed: false })
  assert.deepEqual(JSON.parse(await readFile(join(directory, 'catalogue-layout.json'), 'utf8')).sofa,
    { folder: 'Furniture/Seating', removed: false })

  const createObjectFolder = (path: string, token?: string) => json('catalogue-folders', { path }, token)
  assert.equal((await createObjectFolder('Furniture/Empty')).status, 401)
  assert.equal((await createObjectFolder('Furniture/Empty', 'expired-test-session')).status, 401)
  assert.equal((await createObjectFolder('Furniture/../Empty', admin.token)).status, 400)
  const createdFolder = await createObjectFolder(' Furniture / Empty ', admin.token)
  assert.equal(createdFolder.status, 201)
  assert.deepEqual((await createdFolder.json()).catalogueFolders, ['Furniture/Empty'])
  assert.equal((await createObjectFolder('furniture/empty', admin.token)).status, 409)
  assert.deepEqual(createRuntimePortalCatalog(await (await request('catalog')).json()).catalogueFolders, ['Furniture/Empty'])
  assert.deepEqual(JSON.parse(await readFile(join(directory, 'catalogue-folders.json'), 'utf8')), ['Furniture/Empty'])
  assert.deepEqual(JSON.parse(await readFile(join(directory, 'catalogue-layout.json'), 'utf8')).sofa,
    { folder: 'Furniture/Seating', removed: false })

  const paint = { id: 'local-material-kitchen-paint', folder: 'Private/Paint', manufacturer: 'My materials', productName: 'Kitchen paint',
    category: 'paint', pbr: { baseColor: '#3a624b', roughness: .42, imageBasedLighting: true,
      baseColorTextureUrl: 'data:image/png;base64,' + (await sharp({ create: { width: 1, height: 1, channels: 3, background: '#3a624b' } }).png().toBuffer()).toString('base64') } }
  const door = { id: 'portal-model-built-painted-door', name: 'Green door', doorDesign: { ...createDoorDesign(),
    oakMaterialId: paint.id, handleMaterialId: paint.id } }
  const publishDoor = (finishes: unknown[]) => json('catalogue-layout', { id: door.id, entry: { model: door }, finishes }, admin.token, 'PATCH')
  assert.equal((await publishDoor([])).status, 400)
  assert.equal((await publishDoor([paint, { ...paint, id: 'local-material-unused' }])).status, 400)
  const publishedDoor = await publishDoor([paint])
  assert.equal(publishedDoor.status, 200)
  const painted = (await publishedDoor.json()).entry.model
  const [copy] = painted.catalogueFinishes
  assert.equal(painted.catalogueFinishes.length, 1)
  assert.match(copy.id, /^object-finish-/)
  assert.equal(painted.doorDesign.oakMaterialId, copy.id)
  assert.equal(painted.doorDesign.handleMaterialId, copy.id)
  assert.equal(copy.pbr.roughness, .42)
  assert.equal(copy.pbr.imageBasedLighting, true)
  assert.equal(copy.folder, undefined)
  assert.equal(JSON.stringify(painted).includes(paint.id), false)
  assert.deepEqual(Buffer.from(await (await readAsset(copy.pbr.baseColorTextureUrl)).arrayBuffer()),
    Buffer.from(paint.pbr.baseColorTextureUrl.split(',')[1], 'base64'))
  assert.deepEqual((await (await publishDoor([paint])).json()).entry.model, painted)
  assert.equal((await change(door.id, { model: { ...painted, name: 'Renamed green door' } }, admin.token)).status, 200)
  assert.deepEqual(createRuntimePortalCatalog(await (await request('catalog')).json()).models.find(m => m.id === door.id)?.catalogueFinishes, [copy])

  const frame = pictureFrameDefinition('portal-model-built-frame-test', 'Oak frame', createPictureFrameDesign())
  assert.equal((await change(frame.id, { model: frame, folder: 'Decoration/Frames' })).status, 401)
  assert.equal((await change(frame.id, { model: frame, folder: 'Decoration/Frames' }, admin.token)).status, 200)
  assert.equal((await change(frame.id, { folder: 'Furniture' }, admin.token)).status, 200)
  const revised = { ...frame, name: 'Wide frame', pictureFrameDesign: { ...frame.pictureFrameDesign!, openingWidth: .9 } }
  const frameEdit = await change(frame.id, { model: revised }, admin.token)
  assert.equal(frameEdit.status, 200)
  assert.equal((await frameEdit.json()).entry.folder, 'Furniture')
  assert.equal((await change('sofa', { model: revised }, admin.token)).status, 400)
  const built = createRuntimePortalCatalog(await (await request('catalog')).json()).models.find(model => model.id === frame.id)!
  assert.equal(built.name, 'Wide frame')
  assert.equal(built.pictureFrameDesign?.openingWidth, .9)
  assert.equal(getModelLibraryRoot(built), 'public')
  assert.equal((await change('sofa', { name: 'Green sofa', tags: ['seating'] }, admin.token)).status, 200)
  for (const [label, design] of Object.entries({
    window: { windowDesign: createWindowDesign() }, stairs: { stairDesign: createStairDesign() },
    door: { doorDesign: createDoorDesign() }, garage: { doorDesign: createGarageDoorDesign() },
    kitchen: { kitchenUnitDesign: createKitchenUnitDesign() },
  })) {
    const id = 'portal-model-built-' + label
    const response = await change(id, { model: { id, name: label, ...design } }, admin.token)
    assert.equal(response.status, 200, label)
    assert.equal((await response.json()).entry.model.name, label)
  }
  const modelForm = new FormData()
  modelForm.set('assetKind', 'model')
  modelForm.set('productName', 'Catalogue test chair')
  modelForm.set('catalogueFolder', ' Furniture / Test models ')
  modelForm.set('category', 'Living room')
  modelForm.set('brand', 'Studio fixtures')
  modelForm.set('objectType', 'furniture')
  modelForm.set('placement', 'any-surface')
  modelForm.set('model', new Blob(['v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n']), 'chair.obj')
  const publishModel = (token: string) => request('models/publish', {
    method: 'POST', body: modelForm, headers: { authorization: `Bearer ${token}` },
  })
  assert.equal((await publishModel('former-session')).status, 401)
  const publishedModel = await publishModel(admin.token)
  assert.equal(publishedModel.status, 201)
  const { asset: modelAsset } = await publishedModel.json()
  const { models } = createRuntimePortalCatalog(await (await request('catalog')).json())
  const publicModel = models.find(model => model.id === `portal-model-${modelAsset.id}`)
  assert.equal(publicModel?.catalogueFolder, 'Furniture/Test models')
  assert.equal(publicModel?.category, 'Living room')
  assert.equal(publicModel?.catalogueDetails?.brand, 'Studio fixtures')
  assert.equal(publicModel?.placement, 'any-surface')
  assert.equal((await change(publicModel!.id, { placement: 'floor' }, admin.token)).status, 200)
  assert.equal(createRuntimePortalCatalog(await (await request('catalog')).json()).models
    .find(model => model.id === publicModel!.id)?.placement, 'floor')
  const asset = { id: '1'.repeat(32), manufacturer: legacyOwner }
  const assetDirectory = join(directory, asset.manufacturer.slug, 'materials', asset.id)
  const assetMetadataPath = join(assetDirectory, 'metadata.json')
  await mkdir(assetDirectory, { recursive: true })
  const legacyAsset = { ...asset, assetKind: 'material', published: false, category: 'paint', collection: '',
    createdAt: '2025-01-01', updatedAt: '2025-01-01', conversion: { status: 'complete' },
    files: [{ fieldName: 'displacement', url: '/legacy-height.png' }],
    processedFiles: [{ fieldName: 'displacement', url: '/legacy-height.ktx2' }],
    metadata: { productName: 'Test matte', baseColor: '#ccddee', roughness: '0.7', metalness: '0', displacementScale: '0.012' } }
  await writeFile(assetMetadataPath, JSON.stringify(legacyAsset))
  const appearsInCatalogue = async () => {
    const catalogue = await (await request('catalog')).json()
    return catalogue.manufacturers.some((group: { assets: { id: string }[] }) => group.assets.some(item => item.id === asset.id))
  }
  assert.equal(await appearsInCatalogue(), false)
  await assert.rejects(readFile(join(assetDirectory, 'thumbnail.webp')), { code: 'ENOENT' })
  assert.equal((await change(`portal-material-${asset.id}`, { published: true }, admin.token)).status, 400)
  // A catalogue approval recorded by older versions still exposes the same asset.
  const layoutPath = join(directory, 'catalogue-layout.json')
  const layout = JSON.parse(await readFile(layoutPath, 'utf8'))
  layout[`portal-material-${asset.id}`] = { published: true }
  await writeFile(layoutPath, JSON.stringify(layout))
  assert.equal(await appearsInCatalogue(), true)
  const publicAssets = (await (await request('catalog')).json()).manufacturers.flatMap((group: { assets: typeof legacyAsset[] }) => group.assets)
  const publicRecord = publicAssets.find((record: typeof legacyAsset) => record.id === asset.id)
  assert.ok(publicRecord)
  assert.equal(JSON.stringify(publicRecord).includes('displacement'), false)
  let legacyPreview: string | undefined
  for (let attempt = 0; attempt < 40 && !legacyPreview; attempt++) {
    const { materials } = createRuntimePortalCatalog(await (await request('catalog')).json())
    legacyPreview = materials.find(material => material.id === `portal-material-${asset.id}`)?.previewUrl
    if (!legacyPreview) await new Promise(resolve => setTimeout(resolve, 50))
  }
  assert.ok(legacyPreview?.endsWith('/thumbnail.webp'))
  assert.deepEqual(await previewPixel(legacyPreview!), [0xcc, 0xdd, 0xee])
  assert.deepEqual(JSON.parse(await readFile(assetMetadataPath, 'utf8')), legacyAsset)
  assert.equal(createRuntimePortalCatalog(await (await request('catalog')).json()).materials
    .find(material => material.id === `portal-material-${asset.id}`)?.previewUrl, legacyPreview)
  const protectedPath = `assets/${asset.manufacturer.slug}/materials/${asset.id}`
  for (const [method, path] of [['POST', 'assets'], ['PATCH', protectedPath], ['DELETE', protectedPath],
    ['POST', `process/${legacyOwner.slug}/materials/${asset.id}`]]) {
    assert.equal((await request(path, { method, headers: { authorization: `Bearer ${admin.token}` } })).status, 404)
  }
  assert.equal(await appearsInCatalogue(), true)

  const workingCopy = { id: 'local-material-sample', productName: 'Personal paint', manufacturer: 'My materials', category: 'paint' as const,
    materialType: 'Decorative paint',
    pbr: { baseColor: '#ab9876', roughness: .25, roughnessInvert: true, normalStrength: 1.5, normalFlipY: true, rotation: 90,
      repeatX: 2, realWorldWidthMeters: 1.4 } }
  const publishing = await createPublicMaterialUpload(workingCopy, {
    name: 'Published paint', brand: ' Test  Brand ', collection: 'Test collection',
    category: 'Heritage finishes',
  })
  publishing.set('catalogueFolder', 'Samples/Imported')
  const publish = (token?: string) => request('materials/publish', { method: 'POST', body: publishing,
    headers: token ? { authorization: `Bearer ${token}` } : undefined })
  assert.equal((await publish()).status, 401)
  assert.equal((await publish('former-session')).status, 401)
  publishing.set('displacement', new Blob(['retired']), 'old-height.png')
  assert.equal((await publish(admin.token)).status, 400)
  publishing.delete('displacement')
  const published = await publish(admin.token)
  assert.equal(published.status, 201)
  const { asset: publicCopy } = await published.json()
  const catalogue = createRuntimePortalCatalog(await (await request('catalog')).json())
  const material = catalogue.materials.find(candidate => candidate.id === `portal-material-${publicCopy.id}`)!
  assert.equal(material.productName, 'Published paint')
  assert.equal(workingCopy.productName, 'Personal paint')
  assert.equal(material.manufacturer, 'Test Brand')
  assert.equal(publicCopy.manufacturer.name, 'Habreno')
  assert.equal(publicCopy.category, 'Heritage finishes')
  assert.equal(material.catalogueCategory, 'Heritage finishes')
  assert.equal(material.category, 'paint')
  assert.equal(material.collection, 'Test collection')
  assert.equal(material.materialType, 'Decorative paint')
  assert.equal(material.catalogueFolder, 'Samples/Imported')
  assert.equal(material.previewUrl, publicCopy.previewUrl)
  const solidColour = [0xab, 0x98, 0x76]
  assert.deepEqual(await previewPixel(publicCopy.previewUrl), solidColour)
  for (const key of Object.keys(workingCopy.pbr) as Array<keyof typeof workingCopy.pbr>) {
    assert.equal(material.pbr[key], workingCopy.pbr[key])
  }
  assert.equal(catalogue.materials.find(candidate => candidate.id === `portal-material-${asset.id}`)?.pbr.baseColor, '#ccddee')

  const albedo = await sharp({ create: { width: 16, height: 8, channels: 3, background: '#2050a0' } }).png().toBuffer()
  const albedoUrl = `data:image/png;base64,${albedo.toString('base64')}`
  const textured = await createPublicMaterialUpload({ ...workingCopy, pbr: { ...workingCopy.pbr, baseColorTextureUrl: albedoUrl } }, {
    name: 'Textured fixture', brand: 'Test Brand', collection: '', category: 'Tile',
  })
  const texturedResponse = await request('materials/publish', { method: 'POST', body: textured, headers: { authorization: `Bearer ${admin.token}` } })
  assert.equal(texturedResponse.status, 201)
  const { asset: texturedAsset } = await texturedResponse.json()
  const albedoPixel = [0x20, 0x50, 0xa0]
  const assertAlbedoPreview = async (url: string) => {
    const pixel = await previewPixel(url)
    assert.equal(pixel.length, albedoPixel.length)
    assert.ok(pixel.every((value, index) => Math.abs(value - albedoPixel[index]) <= 4), `Unexpected thumbnail pixel ${pixel}`)
  }
  await assertAlbedoPreview(texturedAsset.previewUrl)

  const editMaterials = (body: unknown, token?: string) => json('material-catalogue', body, token, 'PATCH')
  const createFolder = { action: 'create-folder', path: 'New arrivals' }
  assert.equal((await editMaterials(createFolder)).status, 401)
  assert.equal((await editMaterials(createFolder, 'former-session')).status, 401)
  assert.equal((await editMaterials(createFolder, admin.token)).status, 200)
  const moveFolder = { action: 'move-folder', from: 'Samples', to: 'New arrivals/Samples' }
  assert.equal((await editMaterials(moveFolder, admin.token)).status, 200)
  const moveBundled = { action: 'move-material', id: 'dulux-timeless-matt', folder: 'New arrivals' }
  assert.equal((await editMaterials(moveBundled, admin.token)).status, 200)
  const deleteFolder = { action: 'delete-folder', path: 'New arrivals/Samples' }
  assert.equal((await editMaterials(deleteFolder, admin.token)).status, 400)
  const remove = { action: 'set-removed', id: material.id, removed: true }
  assert.equal((await editMaterials(remove, admin.token)).status, 200)
  assert.equal((await editMaterials(deleteFolder, admin.token)).status, 200)
  const updated = createRuntimePortalCatalog(await (await request('catalog')).json())
  assert.deepEqual(updated.materialCatalogue?.entries[material.id], { folder: 'New arrivals/Samples/Imported', removed: true })
  assert.equal(updated.materials.find(candidate => candidate.id === material.id)?.pbr.baseColor, workingCopy.pbr.baseColor)
  assert.deepEqual(JSON.parse(await readFile(join(directory, 'material-catalogue.json'), 'utf8')).entries, updated.materialCatalogue?.entries)
  assert.equal((await editMaterials({ ...remove, removed: false }, admin.token)).status, 200)
  const restoredCatalogue = createRuntimePortalCatalog(await (await request('catalog')).json())
  assert.equal(getMaterialCatalogueFolder(material, restoredCatalogue.materialCatalogue!), 'New arrivals/Samples/Imported')
  assert.equal(restoredCatalogue.materialCatalogue?.entries[material.id]?.removed, undefined)

  const editMaterial = (id: string, body: FormData, token?: string) => request(`materials/${id}`, { method: 'PATCH', body,
    headers: token ? { authorization: `Bearer ${token}` } : undefined })
  const editedDetails = { name: 'Renamed paint', brand: 'New Brand', category: 'Traditional finishes', collection: 'New collection' }
  const image = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#8181ff' } }).png().toBuffer()
  const normal = `data:image/png;base64,${image.toString('base64')}`
  const appearance = { ...material, pbr: { ...material.pbr, roughness: .72, roughnessInvert: false, normalTextureUrl: normal, baseColorTextureUrl: albedoUrl } }
  const edit = await createPublicMaterialUpload(appearance, editedDetails, material)
  assert.equal((await editMaterial(material.id, edit)).status, 401)
  assert.equal((await editMaterial(material.id, edit, 'former-session')).status, 401)
  const editResponse = await editMaterial(material.id, edit, admin.token)
  assert.equal(editResponse.status, 200)
  const { material: edited } = await editResponse.json()
  assert.equal(edited.id, material.id)
  assert.equal(edited.productName, editedDetails.name)
  assert.equal(edited.manufacturer, editedDetails.brand)
  assert.equal(edited.catalogueCategory, editedDetails.category)
  assert.equal(edited.materialType, material.materialType)
  assert.equal(edited.pbr.roughness, .72)
  assert.equal(edited.pbr.roughnessInvert, false)
  assert.equal(edited.pbr.rotation, 90)
  assert.match(edited.pbr.normalTextureUrl, /normal-[a-f0-9]+\.ktx2$/)
  assert.deepEqual(Buffer.from(await (await readAsset(edited.originalTextureUrls.normalTextureUrl)).arrayBuffer()), image)
  assert.notEqual(edited.previewUrl, material.previewUrl)
  await assertAlbedoPreview(edited.previewUrl)

  const unchangedMaps = await createPublicMaterialUpload(edited, { ...editedDetails, name: 'Edited again' }, edited)
  assert.equal(unchangedMaps.has('normal'), false)
  const renamed = await (await editMaterial(material.id, unchangedMaps, admin.token)).json()
  assert.equal(renamed.material.pbr.normalTextureUrl, edited.pbr.normalTextureUrl)
  assert.equal(renamed.material.previewUrl, edited.previewUrl)
  const invalidImage = await createPublicMaterialUpload(edited, { ...editedDetails, name: 'Failed change' }, edited)
  invalidImage.set('normal', new Blob(['invalid image'], { type: 'image/png' }), 'invalid.png')
  assert.equal((await editMaterial(material.id, invalidImage, admin.token)).status, 400)
  const afterFailure = createRuntimePortalCatalog(await (await request('catalog')).json()).materials.find(candidate => candidate.id === material.id)!
  assert.equal(afterFailure.productName, 'Edited again')
  assert.equal(afterFailure.pbr.normalTextureUrl, edited.pbr.normalTextureUrl)
  const removeTexture = await createPublicMaterialUpload({ ...edited, pbr: { ...edited.pbr, baseColorTextureUrl: undefined, normalTextureUrl: undefined } }, editedDetails, edited)
  assert.equal(removeTexture.get('removeMaps'), 'baseColor,normal')
  const cleared = await (await editMaterial(material.id, removeTexture, admin.token)).json()
  assert.equal(cleared.material.pbr.normalTextureUrl, undefined)
  assert.deepEqual(await previewPixel(cleared.material.previewUrl), solidColour)
  assert.equal((await readAsset(edited.pbr.normalTextureUrl)).status, 200, 'earlier texture URLs still resolve')

  const bundledId = 'dulux-timeless-matt'
  const bundled = JSON.parse(await readFile(fileURLToPath(new URL(`../src/materials/catalog/${bundledId}.json`, import.meta.url)), 'utf8'))
  const bundledBody = await createPublicMaterialUpload({ ...bundled, pbr: { ...bundled.pbr, baseColor: '#aabbcc' } }, editedDetails, bundled)
  const bundleResponse = await editMaterial(bundledId, bundledBody, admin.token)
  assert.equal(bundleResponse.status, 200)
  const updatedCatalogue = createRuntimePortalCatalog(await (await request('catalog')).json())
  const shared = updatedCatalogue.materials.find(candidate => candidate.id === material.id)!
  assert.equal(shared.pbr.roughness, .72)
  assert.equal(getMaterialCatalogueFolder(shared, updatedCatalogue.materialCatalogue!), 'New arrivals/Samples/Imported')
  const bundledEdit = updatedCatalogue.materials.find(candidate => candidate.id === bundledId)!
  assert.equal(bundledEdit.pbr.baseColor, '#aabbcc')
  assert.equal(getMaterialCatalogueFolder(bundledEdit, updatedCatalogue.materialCatalogue!), 'New arrivals')
})
