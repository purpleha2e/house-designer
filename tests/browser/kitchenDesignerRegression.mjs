// With Vite running: node tests/browser/kitchenDesignerRegression.mjs [port]
import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'
import { projectDownloadFixtureSource } from './projectDownloadFixture.mjs'

const corners = [{ x: 1, y: 1 }, { x: 7, y: 1 }, { x: 7, y: 5 }, { x: 1, y: 5 }]
const walls = corners.map((start, index) => ({ id: 'wall-' + index, kind: 'external', start,
  end: corners[(index + 1) % corners.length], thickness: .3, height: 2.7 }))
const project = { activeFloorId: 'ground', wallKind: 'external',
  floors: [{ id: 'ground', name: 'Ground', elevation: 0, roomHeight: 2.7, slabThickness: .2, walls, models: [], roofs: [], rooms: [] }] }
const browser = await lightingBrowser()
const { call, evaluate } = browser
const wait = expression => browser.wait(expression, 45000)
const dialog = "document.querySelector('dialog.object-builder[open]')"
const button = (text, scope = 'document') =>
  `[...${scope}.querySelectorAll('button')].find(button => button.textContent.trim() === ${JSON.stringify(text)})`
async function click(text, scope = 'document') {
  await wait(`!!(${button(text, scope)})`)
  await evaluate(`(${button(text, scope)}).click()`)
}
async function menu(text) {
  await evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await click(text)
}
const field = (label, selector) => `[...${dialog}.querySelectorAll('label')].find(label =>
  label.firstChild.textContent.trim() === ${JSON.stringify(label)}).querySelector(${JSON.stringify(selector)})`
const change = (label, value, selector = 'select') => evaluate(`(() => {
  const element = ${field(label, selector)}
  const type = element.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement
  Object.getOwnPropertyDescriptor(type.prototype, 'value').set.call(element, ${JSON.stringify(value)})
  element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
})()`)
async function openDesigner(family = 'Base') {
  await menu('Kitchen designer')
  await wait(`${dialog}?.querySelector('h2').textContent === 'Kitchen designer'`)
  await click(family, dialog)
}

try {
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}${projectDownloadFixtureSource}
    window.fixture = ${JSON.stringify(project)}
    window.fixtureName = 'kitchen-demo.house.json'
    window.projectFileFixture = async () => [{ getFile: async () => new File([JSON.stringify(window.fixture)], window.fixtureName) }]
    window.projectDownloadFixture = async () => ({ createWritable: async () => ({
      write: async value => { window.savedKitchen = JSON.parse(value) }, close: async () => {}
    }) })` })
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5173}/tests/browser/editorRegression.html?lightingModel=design` })
  await wait(`!!document.querySelector('[aria-label="Project menu"]')`)
  await menu('Open from device...')
  await wait("document.querySelector('.viewport-caption')?.textContent.includes('kitchen-demo')")
  await evaluate(`(async () => {
    const { modelsById } = await import('/src/models/modelLibrary.ts')
    window.plan = () => {
      const root = document.getElementById('root')
      const key = Object.keys(root).find(key => key.startsWith('__reactContainer$'))
      function find(fiber) {
        if (!fiber) return
        if (fiber.type?.name === 'FloorplanCanvas') return fiber.memoizedProps
        return find(fiber.child) ?? find(fiber.sibling)
      }
      return find(root[key].stateNode.current)
    }
    window.units = () => plan().activeFloor.models.map(model => ({
      model, design: modelsById.get(model.modelId)?.kitchenUnitDesign,
    })).filter(unit => unit.design)
  })()`)

  await evaluate(`document.querySelector('[aria-label="Add object"]').click()`)
  await click('Kitchen designer', "document.querySelector('.object-rollout')")
  await change('Style name', 'Willow kitchen', 'input')
  await change('Panel style', 'raised-panel')
  await change('Handle finish', 'brushed-bronze')
  await click('Save style', dialog)
  await wait(`${dialog}.querySelector('[role="status"]').textContent === 'Saved Willow kitchen.'`)
  await change('Unit', 'base-drawers')
  const widths = await evaluate(`[...${field('Width', 'select')}.options].map(option => Number(option.value))`)
  for (const width of [400, 500, 600]) assert.ok(widths.includes(width))
  await change('Width', '500')
  await click('Add to scene', dialog)
  await wait("units().some(unit => unit.design.layout === 'three-drawers' && unit.design.width === .5)")

  await openDesigner('Tall')
  await change('Width', '600')
  await click('Add to scene', dialog)
  await wait("units().some(unit => unit.design.unitType === 'tall' && unit.design.height === 2.1)")

  await openDesigner('Corner')
  await change('Unit', 'corner-right')
  await change('Width', '900')
  await click('Add to scene', dialog)
  await wait("units().some(unit => unit.design.layout === 'blind-right' && unit.design.width === .9)")

  await openDesigner('Wall')
  await change('Width', '400')
  await click('Place on wall', dialog)
  await wait("plan().placementModel?.placement === 'wall-mounted' && plan().placementModel.width === .4")
  await evaluate(`document.querySelector('[aria-label="Reset 2D camera"]').click()`)
  const point = await evaluate(`(() => {
    const stage = recoveryKonva.stages[0]
    const rect = stage.container().getBoundingClientRect()
    return { x: rect.x + stage.x() + 240 * stage.scaleX(), y: rect.y + stage.y() + 64 * stage.scaleY() }
  })()`)
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 })
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 })
  await wait("units().some(unit => unit.design.unitType === 'wall' && !!unit.model.wallAttachment)")
  const before = await evaluate('units()')
  assert.equal(before.length, 4)
  assert.ok(before.every(({ design }) => design.styleName === 'Willow kitchen' &&
    design.doorStyle === 'raised-panel' && design.handleFinish === 'brushed-bronze'))

  await openDesigner()
  await change('Panel style', 'slab')
  await click('Save style', dialog)
  await wait(`${dialog}.querySelector('[role="status"]').textContent.includes('updated 4 matching units')`)
  const after = await evaluate('units()')
  assert.deepEqual(after.map(({ model }) => model), before.map(({ model }) => model))
  assert.deepEqual(after.map(({ design }) => design.layout), before.map(({ design }) => design.layout))
  assert.ok(after.every(({ design }) => design.doorStyle === 'slab'))
  await evaluate(`document.querySelector('[aria-label="Close kitchen designer"]').click()`)
  await menu('Save to device')
  await wait('!!window.savedKitchen')
  const saved = await evaluate('window.savedKitchen')
  const definitions = saved.modelDefinitions.filter(definition => definition.kitchenUnitDesign?.styleName === 'Willow kitchen')
  assert.equal(definitions.length, 4)
  await evaluate(`window.fixture = window.savedKitchen; window.fixtureName = 'kitchen-reopened.house.json';
    localStorage.removeItem('houseDesignerKitchenStyles')`)
  await menu('Open from device...')
  await wait("document.querySelector('.viewport-caption')?.textContent.includes('kitchen-reopened')")
  await openDesigner('Corner')
  assert.equal(await evaluate(`${field('Style name', 'input')}.value`), 'Willow kitchen')
  assert.equal(await evaluate(`${field('Panel style', 'select')}.value`), 'slab')
  assert.deepEqual(browser.errors, [])
  console.log('Kitchen designer saves one style, places four families with their selected sizes, and restores the style from the saved house.')
} finally {
  browser.close()
}
