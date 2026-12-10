import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5182'
const outline = [[0,0], [5,0], [5,4], [0,4]]
const floors = [0, 2.8].map((elevation, index) => ({
  id: `level-${index}`, name: `Level ${index}`, elevation, roomHeight: 2.6, slabThickness: .2,
  models: [], roofs: [], rooms: [],
  walls: outline.map(([x,y], side) => {
    const [endX,endY] = outline[(side + 1) % outline.length]
    return { id: `wall-${index}-${side}`, kind: 'external', thickness: .2, height: 2.6,
      start: { x, y }, end: { x: endX, y: endY } }
  }),
}))
const project = { activeFloorId: floors[0].id, wallKind: 'external', floors,
  threeDView: { floorViewId: 'all' } }
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
const { call, evaluate, wait } = browser
const button = label => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)})`
const menu = `document.querySelector('[aria-label="Project menu"]').click()`
const dialog = `document.querySelector('.model-preferences-dialog[open]')`
const profile = `${dialog}?.querySelector('input:checked')?.value`
const status = 'perfScene()?.scene.userData.vxgiViewport'

try {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}
    window.inputContents = ${JSON.stringify(JSON.stringify(project))}
    window.projectFileFixture = async () => [{ getFile: async () => new File([inputContents], window.inputName ?? 'trim-legacy.json') }]
    window.showSaveFilePicker = async () => ({
      name: 'trim-saved.json',
      createWritable: async () => ({
        write: async text => { window.savedModel = text },
        close: async () => {},
        abort: async () => {},
      }),
    })
    window.trimHeights = () => {
      const heights = []
      perfScene().scene.traverseVisible(object => {
        if (object.userData.houseDesignerRole !== 'skirting') return
        const {min,max} = object.geometry.boundingBox
        heights.push(Math.round(1000 * (max.y - min.y)))
      })
      return heights.sort((a,b)=>a-b)
    }` })
  await call('Page.navigate', { url: origin + '/tests/browser/editorRegression.html' })
  await wait(`!!window.perfScene?.() && !!document.querySelector('[aria-label="Project menu"]')`)
  async function openModel(name) {
    await evaluate(menu)
    await evaluate(`(${button('Open from device...')} ?? ${button('Open...')}).click()`)
    await wait(`(() => {
      [...document.querySelectorAll('dialog button')].find(b=>/discard changes and open/i.test(b.textContent))?.click()
      return document.body.textContent.includes('${name} /') && perfScene()?.scene.userData.progressiveStartup?.phase === 'full'
    })()`)
  }
  async function edit() {
    await evaluate(menu)
    await evaluate(`${button('Model preferences')}.click()`)
    await wait(`!!${dialog}`)
  }
  async function apply(id) {
    await evaluate(`${dialog}.querySelector('input[value="${id}"]').click(); ${dialog}.querySelector('button[type=submit]').click()`)
  }
  async function checkHeight(height) {
    await wait(`JSON.stringify(trimHeights()) === '${height ? JSON.stringify([height,height]) : '[]'}'`)
  }

  await openModel('trim-legacy')
  await checkHeight(90)
  await edit()
  assert.equal(await evaluate(profile), 'basic')
  await apply('modern')
  await checkHeight(115)
  await edit()
  await apply('traditional')
  await checkHeight(180)

  // The VXGI viewport owns a retained scene and must pick up the new trim
  // when the model preference changes, just as the main editor does.
  const viewMenu = `document.querySelector('[aria-label="3D view menu"]').click()`
  await evaluate(viewMenu)
  await wait(`!!document.querySelector('[aria-label="Lighting mode"]')`)
  await evaluate(`(() => {
    const select = document.querySelector('[aria-label="Lighting mode"]')
    select.value = 'vxgi'
    select.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  await evaluate(viewMenu)
  await wait(`${status}?.state === 'ready'`)
  await evaluate(`window.oldVxgi = ${status}`)
  await edit()
  await apply('none')
  await checkHeight(0)
  await wait(`${status} !== oldVxgi && ${status}?.state === 'ready'`)

  await evaluate(menu)
  await evaluate(`${button('Save to device')}.click()`)
  await wait('!!window.savedModel')
  assert.equal(await evaluate('JSON.parse(savedModel).modelPreferences.skirtingProfile'), 'none')
  await evaluate(`inputContents = savedModel; window.inputName = 'trim-reopened.json'`)
  await openModel('trim-reopened')
  await checkHeight(0)
  await edit()
  assert.equal(await evaluate(profile), 'none')
  console.log('All four skirting choices and project save/reopen passed')
} finally { browser.close() }
