import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const browser = await lightingBrowser()
const corners = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }]
const project = {
  activeFloorId: 'ground', wallKind: 'external',
  twoDView: { viewportsByFloorId: { ground: { x: 100, y: 130, scale: 1 } } },
  floors: [{ id: 'ground', name: 'Ground', elevation: 0, roomHeight: 2.6, slabThickness: .2,
    models: [], roofs: [], rooms: [],
    walls: corners.map((start, index) => ({ id: `wall-${index}`, kind: 'external',
      start, end: corners[(index + 1) % corners.length], height: 2.6, thickness: .2 })),
  }],
}

try {
  await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: projectFileInputFixtureSource + `
    window.fixtureContents = ${JSON.stringify(JSON.stringify(project))}
    window.projectFileFixture = async () => [{
      getFile: async () => new File([fixtureContents], 'labels.json'),
    }]
    window.showSaveFilePicker = async () => ({
      name: 'label-save.json',
      createWritable: async () => ({
        write: async contents => { window.savedLabels = contents },
        close: async () => {},
      }),
    })
  ` })
  const origin = process.env.HABRENO_TEST_ORIGIN ?? 'http://127.0.0.1:5196'
  await browser.call('Page.navigate', { url: `${origin}/tests/browser/editorRegression.html` })
  await browser.wait('!!window.recoveryKonva && !!document.querySelector(\'[aria-label="Project menu"]\')')

  async function menu(action) {
    await browser.evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
    const button = `[...document.querySelectorAll('.project-menu-dropdown button')].find(
      button => button.textContent.trim() === ${JSON.stringify(action)})`
    await browser.wait(`!!${button}`)
    await browser.evaluate(`${button}.click()`)
  }
  await browser.evaluate(`
    window.roomLabel = () => recoveryKonva.stages.find(stage => stage.findOne('.room-label'))?.findOne('.room-label')
    window.labelActionPoint = () => {
      const label = roomLabel(), stage = label.getStage(), bounds = stage.container().getBoundingClientRect()
      const point = label.getAbsolutePosition()
      if (stage.getIntersection(point) !== label) throw new Error('Room label was covered by another plan object')
      return { x: bounds.left + point.x, y: bounds.top + point.y }
    }
    window.confirmOpen = () => [...document.querySelectorAll('.editor-dialog button')]
      .find(button => button.textContent === 'Discard changes and open')?.click()
  `)
  await menu('Open from device...')
  await browser.wait(`(confirmOpen(), document.body.textContent.includes('labels / Ground') && roomLabel()?.draggable())`)
  const original = await browser.evaluate('roomLabel().position()')
  const stagePosition = await browser.evaluate('roomLabel().getStage().position()')
  const mouse = (type, point, clickCount = 1) => browser.call('Input.dispatchMouseEvent', {
    type, ...point, button: 'left', clickCount, buttons: type === 'mouseReleased' ? 0 : 1,
  })
  const start = await browser.evaluate('labelActionPoint()')
  const end = { x: start.x + 43, y: start.y - 31 }
  await mouse('mousePressed', start)
  await mouse('mouseMoved', { x: start.x + 16, y: start.y - 10 })
  await mouse('mouseMoved', end)
  await mouse('mouseReleased', end)
  const moved = await browser.evaluate('roomLabel().position()')
  assert.ok(moved.x > original.x && moved.y < original.y)
  assert.deepEqual(await browser.evaluate('roomLabel().getStage().position()'), stagePosition, 'Dragging a label must leave the plan in place')

  const point = await browser.evaluate('labelActionPoint()')
  for (const count of [1, 2]) {
    await mouse('mousePressed', point, count)
    await mouse('mouseReleased', point, count)
  }
  await browser.wait(`document.querySelector('.editor-dialog input')?.value === 'Room 1'`)
  await browser.call('Input.insertText', { text: 'Reading room' })
  await browser.evaluate(`document.querySelector('.editor-dialog form').requestSubmit()`)
  await browser.wait(`roomLabel()?.text().startsWith('Reading room\\n')`)
  const clickTool = async label => {
    const button = `document.querySelector('[aria-label="${label}"]')`
    await browser.wait(`!!${button} && !${button}.disabled`)
    await browser.evaluate(`${button}.click()`)
  }
  await clickTool('Undo')
  await browser.wait(`roomLabel()?.text().startsWith('Room 1\\n')`)
  await clickTool('Undo')
  await browser.wait(`roomLabel()?.x() === ${original.x} && roomLabel().y() === ${original.y}`)
  await clickTool('Redo')
  await clickTool('Redo')
  await browser.wait(`roomLabel()?.text().startsWith('Reading room\\n') && roomLabel().x() === ${moved.x}`)

  await menu('Save to device')
  await browser.wait(`!!window.savedLabels`)
  const saved = await browser.evaluate('JSON.parse(savedLabels).floors[0].rooms[0]')
  assert.equal(saved.name, 'Reading room')
  assert.ok(Number.isFinite(saved.labelPosition.x) && Number.isFinite(saved.labelPosition.y))
  await browser.evaluate('window.fixtureContents = savedLabels')
  await menu('Open from device...')
  await browser.wait(`(confirmOpen(), document.body.textContent.includes('labels / Ground') &&
    roomLabel()?.text().startsWith('Reading room\\n') && roomLabel().x() === ${moved.x})`)
  console.log('PASS room label drag, double-click rename, undo/redo and saved position')
} finally {
  browser.close()
}
