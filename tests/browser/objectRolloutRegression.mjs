// With Vite running: node tests/browser/objectRolloutRegression.mjs [port]
import assert from 'node:assert/strict'
import { doorDefinition, doorTypePreset } from '../../src/doorDesign.ts'
import { personalCatalogueKey } from '../../src/models/objectCatalogue.ts'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const chair = { id: 'quick-rollout-chair', name: 'Rollout Chair', category: 'Furniture', objectType: 'furniture',
  width: .6, height: 1, depth: .6, shape: 'box', color: '#b88f69',
  previewUrl: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#b88f69"/></svg>') }
const door = doorDefinition('custom-door-rollout', 'Rollout Door', doorTypePreset('interior'))
const removed = { ...chair, id: 'local-model-rollout-removed', name: 'Rollout Removed' }
const project = { activeFloorId: 'ground', wallKind: 'external', modelDefinitions: [chair, door, removed],
  floors: [{ id: 'ground', name: 'Ground', elevation: 0, roomHeight: 2.4, slabThickness: .2, models: [], rooms: [], roofs: [],
    walls: [{ id: 'wall', start: { x: 1, y: 1 }, end: { x: 6, y: 1 }, kind: 'internal', thickness: .15, height: 2.4 }] }] }
const personalCatalogue = { [removed.id]: { removed: true }, [door.id]: { folder: 'Workshop / Test doors' } }
const browser = await lightingBrowser()
const { call, evaluate } = browser
const wait = expression => browser.wait(expression, 30000)
const rollout = 'document.querySelector(".object-rollout")'
const addObject = 'document.querySelector(\'[aria-label="Add object"]\')'
const button = label => `[...${rollout}.querySelectorAll('button')].find(button => button.textContent === ${JSON.stringify(label)})`
const openRollout = async () => {
  await evaluate(`${addObject}.click()`)
  await wait(`!!${rollout}`)
}
const search = value => evaluate(`(() => {
  const input = ${rollout}.querySelector('input[type="search"]')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)})
  input.dispatchEvent(new Event('input', { bubbles: true }))
})()`)

try {
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}
    localStorage.setItem(${JSON.stringify(personalCatalogueKey)}, ${JSON.stringify(JSON.stringify(personalCatalogue))})
    window.projectFileFixture = async () => [{ getFile: async () =>
      new File([${JSON.stringify(JSON.stringify(project))}], 'object-rollout.house.json') }]` })
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5173}/tests/browser/editorRegression.html?lightingModel=design` })
  await wait(`!!document.querySelector('[aria-label="Project menu"]')`)
  await evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await evaluate(`[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Open from device...').click()`)
  await wait(`(() => {
    [...document.querySelectorAll('dialog button')].find(button => /discard changes and open/i.test(button.textContent))?.click()
    return document.querySelector('.viewport-caption')?.textContent.includes('object-rollout')
  })()`)
  await evaluate(`window.planProps = () => {
    const root = document.getElementById('root')
    const key = Object.keys(root).find(key => key.startsWith('__reactContainer$'))
    function find(fiber) {
      if (!fiber) return
      if (fiber.type?.name === 'FloorplanCanvas') return fiber.memoizedProps
      return find(fiber.child) ?? find(fiber.sibling)
    }
    return find(root[key].stateNode.current)
  }`)

  await openRollout()
  assert.equal(await evaluate(`(${button('Add to scene')}).disabled`), true)
  await search('Rollout Removed')
  assert.equal(await evaluate(`${rollout}.querySelector('nav').textContent`), 'No matching objects')
  await search('Rollout Chair')
  await evaluate(`(${button(chair.name)}).click()`)
  await wait(`${rollout}.querySelector('img')?.naturalWidth > 0`)
  await evaluate(`(${button('Add to scene')}).click()`)
  await wait(`!${rollout} && planProps().activeFloor.models.some(model => model.modelId === ${JSON.stringify(chair.id)})`)

  await openRollout()
  await search('')
  await evaluate(`[...${rollout}.querySelectorAll('summary')].find(summary => summary.textContent === 'My objects').click()`)
  for (const folder of ['Workshop', 'Test doors']) {
    await evaluate(`[...${rollout}.querySelectorAll('summary')].find(summary => summary.textContent === ${JSON.stringify(folder)}).click()`)
  }
  await evaluate(`(${button(door.name)}).click()`)
  await wait(`!!${rollout}.querySelector('canvas')`)
  await evaluate(`(${button('Add to scene')}).click()`)
  await wait(`!${rollout} && planProps().placementModel?.id === ${JSON.stringify(door.id)}`)
  await evaluate(`document.querySelector('[aria-label="Reset 2D camera"]').click()`)
  await wait(`recoveryKonva.stages[0].container().querySelector('canvas')?.isConnected`)
  const point = await evaluate(`(() => {
    const stage = recoveryKonva.stages[0]
    const rect = stage.container().getBoundingClientRect()
    return { x: rect.x + stage.x() + 210 * stage.scaleX(), y: rect.y + stage.y() + 60 * stage.scaleY() }
  })()`)
  assert.equal(await evaluate(`document.elementFromPoint(${point.x}, ${point.y})?.tagName`), 'CANVAS',
    'The wall midpoint should be directly clickable on the plan')
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 })
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 })
  await wait(`planProps().activeFloor.models.some(model => model.modelId === ${JSON.stringify(door.id)} && model.wallAttachment?.wallId === 'wall')`)

  await openRollout()
  await evaluate(`(${button('Object browser')}).click()`)
  await wait(`!${rollout} && !!document.querySelector('[aria-label="Close model selector"]')`)
  assert.deepEqual(browser.errors, [])
  console.log('Object rollout filters both libraries, previews and places objects, and opens the full browser.')
} finally {
  browser.close()
}
