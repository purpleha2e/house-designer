import assert from 'node:assert/strict'
import test from 'node:test'
import { collectLocalMaterialDefinitions, materialMapSlots, readLocalMaterial, remapHouseMaterialReferences, restoreHouseMaterials, validateLocalMaterial } from '../src/materials/localMaterials.ts'
import type { SurfaceMaterialProduct } from '../src/types.ts'

const material = (id: string): SurfaceMaterialProduct => ({
  id: `local-material-${id}`, manufacturer: 'My materials', productName: id, category: 'tile',
  pbr: { baseColor: '#ffffff', roughness: .6, normalStrength: 1.4,
    baseColorTextureUrl: 'data:image/png;base64,aGVsbG8=' },
})

test('portable houses include local materials used by surfaces, roofs and model overrides, excluding unrelated library items', () => {
  const paint = material('paint'), roof = material('roof'), chair = material('chair'), stairs = material('stairs'), handle = material('handle'), unused = material('unused')
  const project = { floors: [{ models: [{ materialOverrides: { seat: chair.id } }], roofs: [{ materialId: roof.id }] }],
    surfaceAssignments: [{ materialId: paint.id }, { materialId: paint.id }],
    modelDefinitions: [{ stairDesign: { finishes: { treads: { materialId: stairs.id } } } }, { doorDesign: { handleMaterialId: handle.id } }] }
  const saved = collectLocalMaterialDefinitions(project, [unused, roof, paint, chair, stairs, handle])
  assert.deepEqual(saved.map(value => value.id), [chair.id, handle.id, paint.id, roof.id, stairs.id])
  const restored = JSON.parse(JSON.stringify(saved)) as SurfaceMaterialProduct[]
  restored.forEach(validateLocalMaterial)
  const restoredHandle = restored.find(value => value.id === handle.id)!
  assert.equal(restoredHandle.pbr.baseColorTextureUrl, handle.pbr.baseColorTextureUrl)
  assert.equal(restoredHandle.pbr.normalStrength, 1.4)
})

test('house finish revisions update nested assignments and overrides without changing object IDs or names', () => {
  const id = 'local-material-brass', revision = id + '-house-2'
  const project = { id, name: id, surfaceAssignments: [{ materialId: id }], models: [{ materialOverrides: { knob: id } }],
    doorDesign: { handleMaterialId: id, letterbox: { materialId: id } }, kitchenUnitDesign: { worktopMaterialId: id } }
  remapHouseMaterialReferences(project, new Map([[id, revision]]))
  assert.deepEqual(project, { id, name: id, surfaceAssignments: [{ materialId: revision }], models: [{ materialOverrides: { knob: revision } }],
    doorDesign: { handleMaterialId: revision, letterbox: { materialId: revision } }, kitchenUnitDesign: { worktopMaterialId: revision } })
})

test('local material files reject session URLs and external resources that cannot travel with the house', () => {
  for (const url of ['blob:http://localhost/temporary', 'http://localhost:5174/private.png', '/local/path.png', 'data:image/svg+xml;base64,aGVsbG8=']) {
    assert.throws(() => validateLocalMaterial({ ...material('test'), pbr: { normalTextureUrl: url } }), /image data/)
  }
  assert.throws(() => validateLocalMaterial({ ...material('test'), pbr: { normalStrength: NaN } }), /setting/)
})

test('house revisions reuse matching oak finishes and allocate new versions from the original ID', async () => {
  const oak = material('oak')
  const legacy = { ...oak, id: oak.id + '-house-2-house-2', pbr: { ...oak.pbr, imageBasedLighting: true } }
  const unrelated = { ...oak, id: 'local-material-another-oak' }
  const library = new Map([unrelated, oak, legacy].map(m => [m.id, m]))
  const revised = { ...legacy, pbr: { ...legacy.pbr, imageBasedLighting: false } }
  const reused = await restoreHouseMaterials([revised], library)
  assert.deepEqual(reused.definitions, [oak])
  assert.equal(reused.replacements.get(legacy.id), oak.id)
  const changed = { ...legacy, pbr: { ...legacy.pbr, roughness: .1 } }
  const { definitions: [fresh] } = await restoreHouseMaterials([changed], library)
  assert.equal(fresh.id, oak.id + '-house-2')
  assert.deepEqual(fresh.pbr, changed.pbr)
  library.set(fresh.id, fresh)
  assert.deepEqual((await restoreHouseMaterials([changed], library)).definitions, [fresh])
})

test('older finishes shed displacement on load and save while preserving their other texture data', () => {
  const current = material('legacy')
  const normal = 'data:image/png;base64,YWJj'
  current.pbr.normalTextureUrl = normal
  current.pbr.textureSourceHashes = { normalTextureUrl: 'a'.repeat(64) }
  current.originalTextureUrls = { normalTextureUrl: normal }
  const legacy = { ...current, pbr: { ...current.pbr, displacementScale: .012, displacementTextureUrl: normal,
    textureSourceHashes: { ...current.pbr.textureSourceHashes, displacementTextureUrl: 'b'.repeat(64) } },
    originalTextureUrls: { ...current.originalTextureUrls, displacementTextureUrl: normal } }
  const restored = readLocalMaterial(legacy)
  assert.deepEqual(restored, current)
  assert.deepEqual(collectLocalMaterialDefinitions({ materialId: current.id }, [restored]), [current])
  assert.equal(legacy.pbr.displacementTextureUrl, normal)
  assert.deepEqual(materialMapSlots.map(slot => slot.field), ['baseColor', 'normal', 'roughness', 'metalness', 'ambientOcclusion'])
})

test('a movie assigned to an Image slot travels in the saved house with its material', () => {
  const video = { ...material('screen'), videoClip: {
    name: 'loop.webm', dataUrl: 'data:video/webm;base64,YWJj', sha256: 'a'.repeat(64),
  } }
  const project = { floors: [{ models: [{ materialOverrides: { hd_image: video.id } }] }] }
  const restored = JSON.parse(JSON.stringify(collectLocalMaterialDefinitions(project, [material('unused'), video])))
  restored.forEach(validateLocalMaterial)
  assert.deepEqual(restored, [video])
  for (const dataUrl of ['blob:http://localhost/clip', 'https://example.invalid/clip.mp4', 'data:video/mpeg;base64,YWJj']) {
    assert.throws(() => validateLocalMaterial({ ...video, videoClip: { ...video.videoClip, dataUrl } }), /embedded MP4 or WebM/)
  }
})

test('reusing a validated image never bypasses changed image bytes, hashes or material settings', () => {
  const value = material('cached')
  validateLocalMaterial(value); validateLocalMaterial(value)
  value.pbr.normalStrength = NaN
  assert.throws(() => validateLocalMaterial(value), /setting/)
  value.pbr.normalStrength = 1
  value.pbr.baseColorTextureUrl = 'data:image/png;base64,invalid!'
  assert.throws(() => validateLocalMaterial(value), /image data/)
  value.pbr.baseColorTextureUrl = 'data:image/webp;base64,YWJj=='
  validateLocalMaterial(value)
  value.pbr.textureSourceHashes = { baseColorTextureUrl: 'invalid' }
  assert.throws(() => validateLocalMaterial(value), /hash/)
})
