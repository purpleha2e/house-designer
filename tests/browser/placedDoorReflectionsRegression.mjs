// With Vite running: node tests/browser/placedDoorReflectionsRegression.mjs [port]
import assert from 'node:assert/strict'
import { doorDefinition, doorTypePreset } from '../../src/doorDesign.ts'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const gold = { id: 'local-material-reflective-gold', productName: 'Polished gold', manufacturer: 'My materials',
  category: 'paint', pbr: { baseColor: '#d6ae4d', roughness: .14, metalness: 1, imageBasedLighting: true } }
const flat = { ...gold, id: 'local-material-flat-gold', pbr: { ...gold.pbr, imageBasedLighting: false } }
const design = { ...doorTypePreset('front'), handleStyle: 'round-knob', handleFinish: 'gold' }
const doors = [doorDefinition('authored', 'Authored', { ...design, handleMaterialId: gold.id,
  letterbox: { ...design.letterbox, materialId: flat.id }, knocker: { style: 'urn', height: 1.4, center: .5, materialId: gold.id } }),
  doorDefinition('preset', 'Preset', { ...design, knocker: { style: 'ring', height: 1.4, center: .5 } })]
const project = { activeFloorId: 'ground', wallKind: 'external', modelDefinitions: doors, materialDefinitions: [gold, flat],
  floors: [{ id: 'ground', name: 'Ground', elevation: 0, roomHeight: 3, slabThickness: .2, roofs: [], rooms: [],
    walls: [{ id: 'wall', start: { x: 0, y: 0 }, end: { x: 8, y: 0 }, kind: 'external', thickness: .25, height: 3 }],
    models: ['authored', 'preset', 'override'].map((id, index) => ({ id, modelId: doors[index === 1 ? 1 : 0].id,
      position: { x: 2 + 2 * index, y: 0 }, scale: 1, rotation: 0, wallAttachment: { wallId: 'wall', side: 1, offset: 2 + 2 * index },
      ...(id === 'override' && { materialOverrides: { hd_handle: flat.id } }) })) }] }

const browser = await lightingBrowser()
const { call, evaluate, wait } = browser
try {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}
    window.projectFileFixture = async () => [{ getFile: async () => new File([${JSON.stringify(JSON.stringify(project))}], 'handles.house.json') }]
    window.door = id => window.perfScene()?.scene.getObjectByName('model-transform-' + id)
    window.handle = id => door(id)?.getObjectByName('door-handle')?.material` })
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5180}/tests/browser/editorRegression.html` })
  await wait('!!document.querySelector(\'[aria-label="Project menu"]\')')
  await evaluate('document.querySelector(\'[aria-label="Project menu"]\').click()')
  await evaluate("[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Open from device...').click()")
  await wait("!!handle('authored')?.envMap && !!handle('override') && perfScene().scene.userData.progressiveStartup?.phase === 'full'")
  assert.deepEqual(await evaluate(`(() => {
    const m = handle('authored')
    return [m.color.getHexString(), m.metalness, m.roughness, m.envMapIntensity,
      handle('preset').envMap === m.envMap, handle('override').envMap === null,
      door('authored').getObjectByName('handle-backplate').material === m,
      door('authored').getObjectByName('letterbox-flap').material.userData.houseDesignerSurfaceMaterialOverride,
      door('override').getObjectByName('urn-pull').material.envMap === m.envMap]
  })()`), ['d6ae4d', 1, .14, .55, true, true, true, flat.id, true])

  // Render the actual placed knob close up. Isolate the reflected contribution
  // by rendering the same pixels with the material's reflection strength at zero.
  const highlight = await evaluate(`(async () => {
    const { Vector3, PerspectiveCamera, WebGLRenderTarget } = await import('/tests/browser/rendererTestModules.ts')
    const { gl, scene } = perfScene()
    const [a, b] = door('authored').getObjectsByProperty('name', 'door-handle').map(m => m.getWorldPosition(new Vector3()))
    const camera = new PerspectiveCamera(28, 1, .01, 1)
    camera.position.copy(a).addScaledVector(a.clone().sub(b).normalize(), .14)
    camera.lookAt(a)
    const target = new WebGLRenderTarget(64, 64), previous = gl.getRenderTarget()
    const material = handle('authored'), intensity = material.envMapIntensity
    const sample = strength => {
      material.envMapIntensity = strength
      gl.render(scene, camera)
      const pixels = new Uint8Array(64 * 64 * 4)
      gl.readRenderTargetPixels(target, 0, 0, 64, 64, pixels)
      return pixels
    }
    try {
      gl.setRenderTarget(target)
      const on = sample(intensity), off = sample(0)
      return on.filter((v, i) => i % 4 === 0 && v - off[i] > 60).length
    } finally { material.envMapIntensity = intensity; gl.setRenderTarget(previous); target.dispose() }
  })()`)
  assert.ok(highlight > 50, `Expected visible reflected highlights on the placed knob, got ${highlight} pixels`)
  await evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
  for (const mode of ['existing', 'design']) {
    await evaluate(`{
      const select = document.querySelector('[aria-label="Lighting mode"]')
      select.value = '${mode}'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    }`)
    await wait(`handle('authored')?.envMap?.image.height === ${mode === 'existing' ? 256 : 1024} &&
      handle('preset')?.envMap === handle('authored').envMap && handle('override')?.envMap === null`)
    assert.ok(await evaluate(`['door-handle', 'handle-backplate', 'letterbox-flap', 'door-knocker']
      .every(part => door('preset').getObjectByName(part).material.envMap === handle('authored').envMap)`))
    assert.equal(await evaluate("door('authored').getObjectByName('letterbox-plate').material.envMap"), null)
  }
  assert.deepEqual(browser.errors, [])
  console.log('Passed placed gold handle, backplate, preset and reflection opt-out. Highlight pixels:', highlight)
} finally { browser.close() }
