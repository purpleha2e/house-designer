import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'

const browser = await lightingBrowser()
const { call, evaluate } = browser
const wait = (expression, timeout) => browser.wait(`Boolean(${expression})`, timeout)
const dialog = '.editor-settings-dialog[open]'
async function clickButton(label) {
  const button = `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)})`
  await wait(button)
  await evaluate(`${button}.click()`)
}
async function openSettings() {
  await wait("document.querySelector('[aria-label=\"Project menu\"]')")
  await evaluate("document.querySelector('[aria-label=\"Project menu\"]').click()")
  await clickButton('Settings')
  await wait(`document.querySelector('${dialog}')`)
}
async function chooseMaterial(label, name) {
  await evaluate(`document.querySelector('[aria-label="${label} material"]').click()`)
  await wait("document.querySelector('[aria-label=\"Search materials\"]')")
  await evaluate("document.querySelector('[aria-label=\"Search materials\"]').focus()")
  await call('Input.insertText', { text: name })
  const item = `document.querySelector('.context-material-chooser .material-tree-item[title="${name}"]')`
  await wait(item, 20000)
  const id = await evaluate(`${item}.dataset.materialId`)
  await evaluate(`${item}.click()`)
  await wait("!document.querySelector('.context-material-chooser')")
  return id
}
try {
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5173}/tests/browser/assistantLayout.html` })
  await wait('window.assistantPlanProps?.()?.floors?.length === 2')
  const walls = 'JSON.stringify(assistantPlanProps().floors.map(f => f.walls))'
  const originalWalls = await evaluate(walls)
  await openSettings()
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.editor-settings-row strong'), e => e.textContent)"),
    ['Dirt', 'Concrete flooring', 'Floorboards'])
  await evaluate(`{
    const [units, background] = document.querySelectorAll('${dialog} select')
    units.value = 'imperial'; units.dispatchEvent(new Event('change', { bubbles: true }))
    background.value = 'colour'; background.dispatchEvent(new Event('change', { bubbles: true }))
  }`)
  await wait("document.querySelector('input[type=color]') && document.querySelector('.editor-settings-dialog input[type=color]')")
  await evaluate(`{
    const colour = document.querySelector('.editor-settings-dialog input[type=color]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(colour, '#314159')
    colour.dispatchEvent(new Event('input', { bubbles: true }))
  }`)
  const groundMaterialId = await chooseMaterial('Outdoor ground', 'Concrete flooring')
  const groundFloorMaterialId = await chooseMaterial('Ground floor', 'Floorboards')
  const upperFloorMaterialId = await chooseMaterial('First floor and above', 'Dirt')
  await clickButton('Save settings')
  const saved = "JSON.parse(localStorage.getItem('house-designer.editor-settings.v1'))"
  assert.deepEqual(await evaluate(saved), {
    units: 'imperial', backgroundColor: '#314159', groundMaterialId, groundFloorMaterialId, upperFloorMaterialId,
  })
  const planUses = unit => `assistantPlan().find('Text').some(n => n.text().endsWith(' ${unit}'))`
  await wait(planUses('ft'), 12000)
  assert.match(await evaluate("document.querySelector('.floor-area-summary').textContent"), /ft²/)
  assert.equal(await evaluate(walls), originalWalls)
  await wait("assistantThree()?.scene?.background?.getHexString?.() === '314159'", 30000)
  const floorFinishes = `assistantThree().scene.getObjectsByProperty('isMesh', true)
    .map(m => JSON.parse(m.userData.floorSurfaceBatchKey ?? '[]')[2])`
  await wait(`${floorFinishes}.includes(${JSON.stringify(groundFloorMaterialId)})`, 30000)
  await evaluate(`{
    const select = document.querySelector('[aria-label="3D visible floors"]')
    select.value = 'upper'; select.dispatchEvent(new Event('change', { bubbles: true }))
  }`)
  await wait(`${floorFinishes}.includes(${JSON.stringify(upperFloorMaterialId)})`, 30000)
  await call('Page.reload')
  await wait('window.assistantPlanProps?.()?.floors?.length === 2')
  await openSettings()
  assert.equal(await evaluate(`document.querySelector('${dialog} select').value`), 'imperial')
  await clickButton('Restore defaults')
  await clickButton('Cancel')
  assert.equal(await evaluate(`${saved}.units`), 'imperial')
  await openSettings()
  await clickButton('Restore defaults')
  await clickButton('Save settings')
  await wait(planUses('m'), 12000)
  assert.equal(await evaluate(`${saved}.backgroundColor`), null)
  console.log('Passed settings menu, catalogue defaults, 3D appearance, units, persistence, cancel and restore.')
} finally {
  browser.close()
}
