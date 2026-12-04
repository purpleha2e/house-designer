import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'

const joint = { x: 3, y: 3 }
const floor = { id: 'test', name: 'Ground', elevation: 0, roomHeight: 2.4, slabThickness: .3,
  rooms: [], models: [{ id: 'stair', modelId: 'simple-stairs', position: { x: 2, y: 1 }, rotation: .4, scale: 1.12 }],
  walls: [
    { id: 'left', start: { x: 0, y: 3 }, end: joint },
    { id: 'right', start: joint, end: { x: 6, y: 3 } },
    { id: 'branch', start: { x: 3.025, y: 1.7 }, end: joint },
  ].map(w => ({ ...w, kind: 'internal', thickness: .15, height: 2.4 })) }
const browser = await lightingBrowser()
const { wait, call, evaluate } = browser
async function clickButton(label) {
  const element = `[...document.querySelectorAll('button')].find(b => !b.disabled && b.textContent.trim() === ${JSON.stringify(label)})`
  await wait(`!!(${element})`, 10000)
  await evaluate(`${element}.click()`)
}
async function settings() {
  await evaluate("document.querySelector('[aria-label=\"Project menu\"]').click()")
  await clickButton('Settings')
}
try {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `window.testFloor = ${JSON.stringify(floor)}` })
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5173}/tests/browser/assistantLayout.html` })
  await wait("window.assistantPlanProps?.()?.activeFloor?.id === 'test'")
  for (const [x, y, label] of [[2.85, 3, 'Square T-junction'], [3.0125, 2.35, 'Straighten wall']]) {
    const near = await evaluate(`(() => {
      const stage = assistantPlan(), rect = stage.container().getBoundingClientRect()
      const p = stage.getAbsoluteTransform().point({ x: ${x} * 60, y: ${y} * 60 })
      return { x: rect.left + p.x, y: rect.top + p.y }
    })()`)
    for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, ...near, button: 'right', clickCount: 1 })
    await clickButton(label)
    const walls = await evaluate('assistantPlanProps().activeFloor.walls')
    assert.equal(walls[2].start.x, walls[2].end.x)
    assert.deepEqual(walls[0].end, walls[1].start)
    assert.deepEqual(walls[1].start, walls[2].end)
    await evaluate("document.querySelector('button[aria-label=\"Undo\"]').click()")
    await wait('assistantPlanProps().activeFloor.walls[2].end.x === 3')
  }
  await evaluate(`{ const s = document.querySelector('[aria-label="3D visible floors"]')
    s.value = 'test'; s.dispatchEvent(new Event('change', { bubbles: true })) }`)
  await evaluate("document.querySelector('[aria-label=\"Floor tools\"]').click()")
  await clickButton('Add empty floor')
  await wait("document.querySelector('[aria-label=\"3D visible floors\"]').value === 'all'")
  await wait("!!assistantPlan().findOne('.stairs-from-below')", 10000)
  assert.deepEqual(await evaluate(`(() => { const node = assistantPlan().findOne('.stairs-from-below')
    return [node.x(), node.y(), node.isListening(), node.findOne('Line').dash()] })()`), [120, 60, false, [5, 4]])
  await clickButton('Add empty floor')
  await wait("assistantPlanProps().floors.length === 3 && !assistantPlan().findOne('.stairs-from-below')")
  await settings()
  await evaluate(`{ const s = document.querySelectorAll('.editor-settings-dialog select')[1]
    s.value = 'texture'; s.dispatchEvent(new Event('change', { bubbles: true })) }`)
  await clickButton('Save settings')
  await wait("assistantThree()?.scene?.background?.isDataTexture && assistantThree().scene.background.image.width === 2048", 45000)
  await settings()
  await evaluate(`(async () => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 8
    const blob = await new Promise(resolve => canvas.toBlob(resolve))
    const files = new DataTransfer()
    for (const side of ['ny','nz','px','nx','py','pz']) files.items.add(new File([blob], 'Test_' + side + '.png', {type:'image/png'}))
    const input = document.querySelector('.editor-settings-dialog input[type=file]')
    input.files = files.files; input.dispatchEvent(new Event('change', { bubbles:true }))
  })()`)
  await wait("document.querySelector('.editor-settings-dialog select:last-of-type option:checked') && [...document.querySelectorAll('.editor-settings-dialog option:checked')].some(o => o.text === 'Test')", 12000)
  await clickButton('Save settings')
  await wait("assistantThree()?.scene?.background?.isCubeTexture")
  await call('Page.reload')
  await wait("window.assistantThree?.()?.scene?.background?.isCubeTexture", 45000)
  console.log('Passed square T-junction and undo, all floors, dashed stairs from directly below, HDR and persistent cubemap.')
} finally { browser.close() }
