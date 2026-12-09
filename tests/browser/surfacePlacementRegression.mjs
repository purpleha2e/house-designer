// With Vite running: node tests/browser/surfacePlacementRegression.mjs [port]
import assert from 'node:assert/strict'
import { createKitchenUnitDesign, kitchenUnitDefinition } from '../../src/kitchenUnitDesign.ts'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'
import { projectDownloadFixtureSource } from './projectDownloadFixture.mjs'

const corners = [{ x: 1, y: 1 }, { x: 7, y: 1 }, { x: 7, y: 5 }, { x: 1, y: 5 }]
const cabinet = kitchenUnitDefinition('local-model-test-worktop', 'Test worktop', { ...createKitchenUnitDesign(), width: 1 })
const toaster = { id: 'local-model-test-toaster', name: 'Test toaster', category: 'Appliances', color: '#888888',
  height: .2, width: .32, depth: .22, shape: 'box' }
const project = { activeFloorId: 'ground', wallKind: 'external', modelDefinitions: [cabinet, toaster],
  floors: [{ id: 'ground', name: 'Ground', elevation: 0, roomHeight: 2.65, slabThickness: .2, rooms: [], roofs: [],
    walls: corners.map((start, index) => ({ id: `w${index}`, kind: 'external', start,
      end: corners[(index + 1) % corners.length], thickness: .3, height: 2.65 })),
    models: [{ id: 'worktop', modelId: cabinet.id, position: { x: 3.8, y: 2 }, rotation: 0, scale: 1, kitchenUnitOrigin: 'back' }],
  }] }
const browser = await lightingBrowser()
const { call, evaluate } = browser
const wait = expression => browser.wait(expression, 45000)
const button = label => `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === ${JSON.stringify(label)})`
async function click(label) {
  await wait(`!!(${button(label)}) && !(${button(label)}).disabled`)
  await evaluate(`(${button(label)}).click()`)
}
async function menu(label) {
  await evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await click(label)
}
async function openToaster() {
  await evaluate(`document.querySelector('[aria-label="Add object"]').click()`)
  await wait(`!!document.querySelector('.object-rollout-browser')`)
  await evaluate(`document.querySelector('.object-rollout-browser').click()`)
  await wait(`!!document.querySelector('.model-selector-library-row select')`)
  await evaluate(`{
    const library = document.querySelector('.model-selector-library-row select')
    library.value = 'mine'
    library.dispatchEvent(new Event('change', { bubbles: true }))
  }`)
  await click('Filter')
  await click(toaster.name)
}
async function screenPoint(x, y, z) {
  return evaluate(`(() => {
    const { camera, gl, invalidate } = perfScene()
    camera.position.set(4.5, 2.15, 4.2)
    camera.lookAt(${x}, ${y}, ${z})
    camera.updateMatrixWorld(true)
    invalidate()
    const rect = gl.domElement.getBoundingClientRect()
    const p = camera.position.clone().set(${x}, ${y}, ${z}).project(camera)
    return { x: rect.left + (1 + p.x) * rect.width / 2, y: rect.top + (1 - p.y) * rect.height / 2 }
  })()`)
}
async function clickAt(point) {
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 })
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 })
}

async function aimAt(x, y, z) {
  // The canvas defers mounting the placement controller after the sidebar closes.
  for (let attempt = 0; attempt < 25; attempt++) {
    const point = await screenPoint(x, y, z)
    point.x += attempt % 2
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
    const ready = await evaluate(`new Promise(resolve => setTimeout(() => {
      const scene = perfScene().scene
      let placedPreview = false
      scene.traverse(object => {
        if (object.userData.houseDesignerRole === 'opening-placement-preview')
          placedPreview = Math.abs(object.position.y - ${y}) < .002
      })
      resolve(placedPreview)
    }, 100))`)
    if (ready) return point
  }
  assert.fail(`No surface preview at ${x}, ${y}, ${z}`)
}

try {
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}${projectDownloadFixtureSource}
    window.fixture = ${JSON.stringify(project)}
    window.projectFileFixture = async () => [{ getFile: async () =>
      new File([JSON.stringify(window.fixture)], 'surface-placement.house.json') }]
    window.projectDownloadFixture = async () => ({ createWritable: async () => ({
      write: async value => { window.savedHouse = JSON.parse(value) }, close: async () => {}
    }) })` })
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5173}/tests/browser/editorRegression.html?basic-scene` })
  await wait(`!!document.querySelector('[aria-label="Project menu"]')`)
  await menu('Open from device...')
  await wait(`!!perfScene()?.scene.getObjectByName('model-transform-worktop')`)
  await openToaster()
  await evaluate(`document.querySelector('button[title="Edit Test toaster"]').click()`)
  await wait(`!!document.querySelector('dialog[open] .object-builder-settings select')`)
  await evaluate(`{
    const placement = document.querySelector('dialog[open] .object-builder-settings select')
    placement.value = 'any-surface'
    placement.dispatchEvent(new Event('change', { bubbles: true }))
  }`)
  await click('Save')
  await wait(`document.querySelector('.object-browser-details')?.textContent.includes('Any surface')`)
  await click('Add to scene')
  await wait(`document.querySelector('.three-host .model-placement-hint')?.textContent.includes('Test toaster')`)
  await wait(`!document.querySelector('.viewport-preparing-overlay')`)
  await clickAt(await aimAt(3.8, .9, 2.3))
  await wait(`!document.querySelector('.three-host .model-placement-hint')`)
  await openToaster()
  await click('Add to scene')
  await wait(`!!document.querySelector('.three-host .model-placement-hint')`)
  await clickAt(await aimAt(4.65, 0, 2.35))
  await wait(`!document.querySelector('.three-host .model-placement-hint')`)
  await menu('Save to device')
  await wait(`!!window.savedHouse`)
  const models = await evaluate(`window.savedHouse.floors[0].models.filter(model => model.modelId === ${JSON.stringify(toaster.id)})`)
  assert.equal(models.length, 2)
  assert.ok(Math.abs(models[0].height - .9) < .002)
  assert.ok(Math.abs(models[1].height) < .002)
  assert.equal(await evaluate(`window.savedHouse.modelDefinitions.find(model => model.id === ${JSON.stringify(toaster.id)}).placement`), 'any-surface')
  const renderedToaster = `perfScene()?.scene.getObjectByName(${JSON.stringify('model-transform-' + models[0].id)})`
  await wait(`Math.abs(${renderedToaster}?.position.y - .9) < .002`)
  assert.deepEqual(browser.errors, [])
  console.log('Any surface places the same object at worktop and floor height and saves both placements.')
} finally {
  browser.close()
}
