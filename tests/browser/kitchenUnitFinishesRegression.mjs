// With Vite running: node tests/browser/kitchenUnitFinishesRegression.mjs [port]
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { createKitchenUnitDesign, kitchenUnitDefinition } from '../../src/kitchenUnitDesign.ts'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'
import { projectDownloadFixtureSource } from './projectDownloadFixture.mjs'

const grain = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#a78053"/><path d="M1 0v8m4-8v8" stroke="#765331"/></svg>'))
  .png().toBuffer()
const finishes = [
  { id: 'local-material-kitchen-front', productName: 'Oak test finish', baseColor: '#aa8358' },
  { id: 'local-material-kitchen-plinth', productName: 'Walnut test finish', baseColor: '#6c4d38' },
].map(({ baseColor, ...finish }) => ({ ...finish, manufacturer: 'My materials', category: 'flooring',
  pbr: { baseColor, roughness: .48, baseColorTextureUrl: 'data:image/png;base64,' + grain.toString('base64') } }))
const definition = kitchenUnitDefinition('custom-kitchen-unit-test', 'Studio drawers',
  { ...createKitchenUnitDesign(), layout: 'three-drawers', doorStyle: 'raised-panel' })
const project = { activeFloorId: 'ground', wallKind: 'external', modelDefinitions: [definition], materialDefinitions: finishes,
  floors: [{ id: 'ground', name: 'Ground', elevation: 0, roomHeight: 2.7, slabThickness: .2, walls: [], rooms: [], roofs: [],
    models: [{ id: 'drawers', modelId: definition.id, position: { x: 2, y: 2 }, rotation: 0, scale: 1, kitchenUnitOrigin: 'back' }] }] }

const browser = await lightingBrowser()
const { call, evaluate } = browser
const wait = expression => browser.wait(expression, 45000)
const button = text => `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === ${JSON.stringify(text)})`
async function click(text) {
  await wait(`!!(${button(text)})`)
  await evaluate(`(${button(text)}).click()`)
}
async function menu(text) {
  await evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await click(text)
}
async function chooseMaterial(part, finish) {
  await evaluate(`document.querySelector('dialog[open] [aria-label="${part} material"]').click()`)
  const swatch = `document.querySelector('.context-material-chooser[open] [data-material-id="${finish.id}"]')`
  await wait(`!!${swatch}`)
  await evaluate(`${swatch}.click()`)
}
const preview = `roofCreateStates().find(state => state.gl.domElement.closest('[aria-label="Kitchen unit 3D preview"]'))`
const placed = `roofCreateScene()?.getObjectByName('model-transform-drawers')`
const matchesFinish = (root, mesh, finish) =>
  `(() => {const material = (${root})?.getObjectByName('${mesh}')?.material
    return material?.userData.houseDesignerSurfaceMaterialOverride === '${finish.id}' && !!material.map})()`

try {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}${projectDownloadFixtureSource}
    window.fixture = ${JSON.stringify(project)}
    window.fixtureName = 'kitchen-finish.house.json'
    window.projectFileFixture = async () => [{ getFile: async () => new File([JSON.stringify(window.fixture)], window.fixtureName) }]
    window.projectDownloadFixture = async () => ({ createWritable: async () => ({
      write: async value => { window.savedKitchenProject = JSON.parse(value) }, close: async () => {}
    }) })` })
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5173}/tests/browser/roofCreatePreviewRegression.html?lightingModel=design` })
  await wait(`!!document.querySelector('[aria-label="Project menu"]')`)
  await menu('Open from device...')
  await wait(`!!${placed}?.getObjectByName('handle-bar')?.material.envMap`)
  await menu('Object browser')
  await wait(`!!document.querySelector('.model-selector-library-row select')`)
  await evaluate(`(() => {
    const library = document.querySelector('.model-selector-library-row select')
    library.value = 'mine'
    library.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await evaluate(`(() => {
    const search = document.querySelector('.model-selector [aria-label="Search objects"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, 'Studio drawers')
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  const edit = `document.querySelector('[aria-label="Edit unit Studio drawers"]')`
  await wait(`!!${edit}`)
  await evaluate(`${edit}.click()`)
  await wait(`!!(${preview})?.scene.getObjectByName('handle-bar')?.material.envMap`)
  assert.equal(await evaluate(`[...document.querySelectorAll('dialog[open] label')].find(l=>l.textContent.startsWith('Panel style'))?.querySelector('select').value`), 'raised-panel')
  assert.equal(await evaluate(`(${preview}).scene.getObjectByName('handle-bar').material.envMapIntensity`), .65)
  assert.ok(await evaluate(`(() => {
    const viewport = document.querySelector('[aria-label="Kitchen unit 3D preview"]')
    const body = viewport.closest('.object-builder-body')
    const visible = body.getBoundingClientRect()
    const before = viewport.getBoundingClientRect()
    body.scrollTop = 100
    const after = viewport.getBoundingClientRect()
    body.scrollTop = 0
    return before.bottom <= visible.bottom + 1 && Math.abs(before.top - after.top) < 1
  })()`), 'The preview should stay fully in view while scrolling the finish and cabinet settings.')

  const reflectedPixels = await evaluate(`(async () => {
    const { Vector3, PerspectiveCamera, WebGLRenderTarget } = await import('/tests/browser/rendererTestModules.ts')
    const { gl, scene } = ${preview}
    const handle = scene.getObjectsByProperty('name', 'handle-bar')[1]
    const material = handle.material, intensity = material.envMapIntensity
    const centre = handle.getWorldPosition(new Vector3())
    const camera = new PerspectiveCamera(28, 1, .01, 2)
    camera.position.copy(centre).add(new Vector3(.06, .035, .12))
    camera.lookAt(centre)
    const target = new WebGLRenderTarget(64, 64), previous = gl.getRenderTarget()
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
      return on.filter((value, index) => index % 4 === 0 && value - off[index] > 8).length
    } finally { material.envMapIntensity = intensity; gl.setRenderTarget(previous); target.dispose() }
  })()`)
  assert.ok(reflectedPixels > 30, `Cabinet handle reflections should be visible, got ${reflectedPixels} pixels`)

  await evaluate(`(() => {
    const finish = [...document.querySelectorAll('dialog[open] label')].find(label => label.textContent.startsWith('Handle finish')).querySelector('select')
    finish.value = 'black'
    finish.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await wait(`(() => {const material = (${preview})?.scene.getObjectByName('handle-bar')?.material
    return material?.metalness === .34 && !!material.envMap})()`)

  await chooseMaterial('Front panel', finishes[0])
  await chooseMaterial('Plinth', finishes[1])
  for (const [index, mesh] of ['raised-panel', 'plinth'].entries()) await wait(matchesFinish(`(${preview})?.scene`, mesh, finishes[index]))
  await evaluate(`document.querySelector('dialog[open] [data-default-save]').click()`)
  for (const [index, mesh] of ['raised-panel', 'plinth'].entries()) await wait(matchesFinish(placed, mesh, finishes[index]))
  assert.ok(await evaluate(`!!${placed}.getObjectByName('handle-bar').material.envMap`))
  await click('Close')
  await menu('Save to device')
  await wait('!!window.savedKitchenProject')
  const saved = await evaluate('window.savedKitchenProject')
  const savedDesign = saved.modelDefinitions.find(model => model.id === definition.id).kitchenUnitDesign
  assert.equal(savedDesign.frontMaterialId, finishes[0].id)
  assert.equal(savedDesign.plinthMaterialId, finishes[1].id)
  assert.ok(finishes.every(finish => saved.materialDefinitions.some(material => material.id === finish.id)))
  await evaluate("window.fixture = window.savedKitchenProject; window.fixtureName = 'kitchen-reloaded.house.json'")
  await menu('Open from device...')
  await wait("document.querySelector('.viewport-caption')?.textContent.includes('kitchen-reloaded')")
  for (const [index, mesh] of ['raised-panel', 'plinth'].entries()) await wait(matchesFinish(placed, mesh, finishes[index]))
  assert.deepEqual(browser.errors, [])
  console.log(`Passed moulded kitchen preview, handle reflections (${reflectedPixels} pixels), and saved panel and plinth finishes.`)
} finally {
  browser.close()
}
