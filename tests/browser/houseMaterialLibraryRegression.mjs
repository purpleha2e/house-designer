// With Vite running: node tests/browser/houseMaterialLibraryRegression.mjs [port]
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'
import { projectDownloadFixtureSource } from './projectDownloadFixture.mjs'

const browser = await lightingBrowser()
const { call, evaluate, wait } = browser
const catalogue = process.argv.includes('--catalogue')
let testPortal, testProxy, testStorage
const oak = { id: 'local-material-oak', productName: 'Library oak', manufacturer: 'My materials', category: 'flooring',
  folder: 'Floors/Planks', pbr: { baseColor: '#ce9760', roughness: .6 } }
const older = { ...oak, productName: 'Earlier oak', folder: 'Wood', pbr: { ...oak.pbr, roughness: .3 } }
const extra = { ...oak, id: 'local-material-pine', productName: 'Pine' }
const house = { activeFloorId: 'ground', wallKind: 'external', floors: [{ id: 'ground', name: 'Ground', elevation: 0,
  roomHeight: 3, slabThickness: .2, models: [], rooms: [], roofs: [],
  walls: [{ id: 'wall', start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, kind: 'external', thickness: .25, height: 3 }] }],
  surfaceAssignments: [{ id: 'finish', materialId: oak.id, target: { type: 'wall-face', wallId: 'wall', side: 1 } }] }
const button = label => `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)})`
async function menu(label) {
  await evaluate('document.querySelector(\'[aria-label="Project menu"]\').click()')
  await wait(`!!(${button(label)})`, 15000)
  await evaluate(`(${button(label)}).click()`)
}
async function openHouse(name, materialDefinitions, applied = oak.id) {
  const surfaceAssignments = house.surfaceAssignments.map(s => ({ ...s, materialId: applied }))
  await evaluate(`window.fixtureName = ${JSON.stringify(name)}; window.fixtureHouse = ${JSON.stringify({ ...house, surfaceAssignments, materialDefinitions })}`)
  await menu('Open from device...')
  await wait(`document.body.textContent.includes('${name} / Ground')`, 20000)
}
async function savedHouse() {
  await evaluate('window.savedHouse = null')
  await menu('Download copy')
  await wait('!!window.savedHouse', 15000)
  return evaluate('window.savedHouse')
}
async function savePaintedDoor(paintName) {
  await menu('Object browser')
  const library = "document.querySelector('.model-selector-library-row select')"
  await wait(`!!${library}`)
  if (catalogue) {
    const build = "document.querySelector('.object-browser-folder select')"
    await wait(`!!${build}`)
    await evaluate(`{ const el = ${build}; el.closest('details').open = true; el.value = 'doors'; el.dispatchEvent(new Event('change', { bubbles: true })) }`)
  } else {
    await evaluate(`{ const el = ${library}; el.value = 'mine'; el.dispatchEvent(new Event('change', { bubbles: true })) }`)
    for (const label of ['+ New object', 'Build a door']) {
      await wait(`!!(${button(label)})`)
      await evaluate(`(${button(label)}).click()`)
    }
  }
  const finish = "document.querySelector('.object-builder [aria-label=\"Oak material\"]')"
  await wait(`!!${finish}`)
  if (catalogue) await evaluate(`{ const input = document.querySelector('.object-builder-settings input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Catalogue paint test door')
    input.dispatchEvent(new Event('input', { bubbles: true })) }`)
  await evaluate(`${finish}.click()`)
  const folder = "document.querySelector('.context-material-chooser [data-folder-path=\"Paint\"] .material-folder-toggle')"
  await wait(`!!${folder}`)
  await evaluate(`if (${folder}.getAttribute('aria-expanded') !== 'true') ${folder}.click()`)
  const row = `[...${folder}.closest('li').querySelectorAll('[data-material-id]')].find(el => el.textContent === ${JSON.stringify(paintName)})`
  await wait(`!!(${row})`, 8000)
  const id = await evaluate(`(${row}).dataset.materialId`)
  await evaluate(`(${row}).click()`)
  await wait(`${finish}.textContent.includes(${JSON.stringify(paintName)})`)
  await evaluate(`(${button(catalogue ? 'Save to catalogue' : 'Save to My openings')}).click()`)
  await wait("!document.querySelector('.object-builder[open]')", 15000)
  if (catalogue) {
    const door = await evaluate(`(async () => Object.values((await (await fetch('/api/portal/catalog')).json()).catalogueLayout).find(entry => entry.model?.doorDesign).model)()`)
    const [copy] = door.catalogueFinishes
    assert.equal(copy.productName, paintName)
    assert.equal(copy.id, door.doorDesign.oakMaterialId)
    assert.notEqual(copy.id, id)
    const origin = await evaluate('location.origin')
    console.log('Saved catalogue door with', copy.productName)
    await call('Page.navigate', { url: 'about:blank' })
    const reader = await lightingBrowser()
    try {
      await reader.call('Page.navigate', { url: origin + '/tests/browser/roofCreatePreviewRegression.html?basic-scene&pbr-materials' })
      await reader.wait('!!window.roofCreateScene?.()')
      await reader.evaluate(`document.querySelector('[aria-label="Add object"]').click()`)
      await reader.wait(`!!document.querySelector('.object-rollout-browser')`)
      await reader.evaluate(`document.querySelector('.object-rollout-browser').click()`)
      await reader.wait(`!!(${button('Filter')})`)
      await reader.evaluate(`(${button('Filter')}).click()`)
      const option = `document.querySelector('.model-option-name[title="Catalogue paint test door"]')`
      await reader.wait(`!!${option}`, 20000)
      await reader.evaluate(`${option}.closest('button').click()`)
      const finish = "window.roofCreateStates().find(s => s.gl.domElement.closest('.object-browser-preview-viewport'))?.scene.getObjectByName('door-leaf-woodwork')?.material"
      await reader.wait(`${finish}?.userData.houseDesignerSurfaceMaterialOverride === ${JSON.stringify(copy.id)}`, 30000)
      assert.equal(await reader.evaluate(`${finish}.roughness`), copy.pbr.roughness)
      assert.equal(await reader.evaluate(`(async () => (await (await import('/src/materials/localMaterials.ts')).loadLocalMaterials()).length)()`), 0)
      assert.deepEqual(reader.errors, [])
    } finally { reader.close() }
    console.log('Public door resolves', paintName, 'with an empty personal library.')
  } else {
    assert.ok(await evaluate(`(async () => (await (await import('/src/doorLibrary.ts')).loadDoorLibrary()).some(door => door.doorDesign.oakMaterialId === ${JSON.stringify(id)}))()`))
  }
}
// A second designer tab writes to the same IndexedDB without touching this tab's scene.
async function saveInOtherTab(material) {
  const { targetId } = await browser.browserCall('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await browser.browserCall('Target.attachToTarget', { targetId, flatten: true })
  const other = (method, params) => browser.browserCall(method, params, sessionId)
  try {
    const origin = await evaluate('location.origin')
    await other('Page.navigate', { url: origin + '/src/materials/localMaterials.ts' })
    const result = await other('Runtime.evaluate', { awaitPromise: true, expression:
      `(async () => (await import('/src/materials/localMaterials.ts')).saveLocalMaterial(${JSON.stringify(material)}))()` })
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails))
  } finally { await browser.browserCall('Target.closeTarget', { targetId }) }
}
try {
  let origin = `http://127.0.0.1:${process.argv[2] ?? 5180}`
  if (catalogue) {
    // Run actual publication only against this disposable portal.
    testStorage = await mkdtemp(resolve(tmpdir(), 'hd-door-catalogue-'))
    const password = randomUUID()
    testPortal = spawn(process.execPath, ['server/asset-portal.mjs'], { windowsHide: true,
      env: { ...process.env, ASSET_PORTAL_PORT: '0', ASSET_PORTAL_STORAGE_DIR: testStorage, ASSET_PORTAL_ADMIN_PASSWORD: password } })
    const port = await new Promise((resolve, reject) => {
      testPortal.once('error', reject)
      testPortal.once('exit', code => reject(Error('Test portal exited: ' + code)))
      testPortal.stdout.on('data', chunk => { const port = String(chunk).match(/listening on http:\/\/localhost:(\d+)/); if (port) resolve(port[1]) })
    })
    const target = 'http://127.0.0.1:' + port
    const { preview } = await import('vite')
    testProxy = await preview({ configFile: false, logLevel: 'error', preview: { host: '127.0.0.1', port: 0,
      proxy: { '/api/portal/': target, '/manufacturer-assets/': target, '/': { target: origin, ws: true } } } })
    origin = 'http://127.0.0.1:' + testProxy.httpServer.address().port
    assert.equal((await (await fetch(origin + '/api/portal/health')).json()).storageDir, testStorage)
    const login = await fetch(target + '/api/portal/login', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@housedesigner.local', password }) })
    assert.equal(login.status, 200)
    await call('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.origin === ${JSON.stringify(origin)} && !sessionStorage.testAuthenticated) {
      localStorage.setItem('houseDesignerAssetPortalToken', ${JSON.stringify((await login.json()).token)}); sessionStorage.testAuthenticated = '1'
    }` })
  }
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}
    ${projectDownloadFixtureSource}
    window.projectFileFixture = async () => [{getFile: async () => document.querySelector('#house-fixture')?.files[0]
      ?? new File([JSON.stringify(fixtureHouse)], fixtureName + '.house.json')}]
    window.projectDownloadFixture = async () => ({createWritable: async () => ({write: text => {window.savedHouse = JSON.parse(text)}, close() {} })})
  ` })
  await call('Page.navigate', { url: origin + '/tests/browser/roofCreatePreviewRegression.html?basic-scene' })
  await wait('!!window.roofCreateScene?.()')
  if (process.argv.includes('--saved-houses')) {
    const files = ['window_tests.json', 'springfield_15.json']
    if (!catalogue) files.push('springfield_15.json')
    for (const file of files) {
      await evaluate(`if (!document.querySelector('#house-fixture')) {
        const input = document.createElement('input'); input.type = 'file'; input.hidden = true; input.id = 'house-fixture'; document.body.append(input)
      }`)
      const { root } = await call('DOM.getDocument')
      const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: '#house-fixture' })
      await call('DOM.setFileInputFiles', { nodeId, files: [resolve(file)] })
      await menu('Open from device...')
      await wait(`document.body.textContent.includes('${file.slice(0, -5)} / ')`, 120000)
      await menu('Material browser')
      const paint = "document.querySelector('[data-folder-path=\"Paint\"] button.material-folder-toggle')"
      await wait(`${paint}?.parentElement.textContent.includes('4')`, 30000)
      await evaluate(`if (${paint}.getAttribute('aria-expanded') !== 'true') ${paint}.click()`)
      const names = () => evaluate(`Array.from(${paint}.closest('li').querySelectorAll('.material-tree-item'), b => b.textContent)`)
      for (const name of ["Matt's Kitchen", "Dark grey window paint", "Satin White", "Satin White wood paint"])
        assert.ok((await names()).includes(name), `${file} should show ${name}`)
      console.log(file, 'My materials / Paint:', await names())
      await evaluate(`(${button('Back to designer')}).click()`)
      if (!catalogue && file.startsWith('springfield') && !await evaluate('!!sessionStorage.testedSpringfieldReload')) {
        await evaluate("sessionStorage.testedSpringfieldReload = '1'; window.beforeReload = true")
        await call('Page.reload')
        await wait('!window.beforeReload && !!window.roofCreateScene?.()')
      }
    }
    await savePaintedDoor("Matt's Kitchen")
  } else {
    await openHouse('first', [oak, extra])
    await openHouse('older', [older])
    const saved = await savedHouse()
    const variant = saved.surfaceAssignments[0].materialId
    assert.notEqual(variant, oak.id)
    assert.deepEqual(saved.materialDefinitions, [{ ...older, id: variant }])
    await openHouse('old-folder', [{ ...oak, folder: 'Former folder' }])
    assert.deepEqual((await savedHouse()).materialDefinitions, [oak])
    await openHouse('repeat', [older])
    assert.equal((await savedHouse()).surfaceAssignments[0].materialId, variant)
    const legacyId = variant + '-house-2-house-2'
    await openHouse('nested-revision', [{ ...older, id: legacyId }], legacyId)
    assert.equal((await savedHouse()).surfaceAssignments[0].materialId, variant)
    await openHouse('edited-revision', [{ ...oak, id: variant, pbr: { ...oak.pbr, imageBasedLighting: false } }], variant)
    assert.deepEqual((await savedHouse()).materialDefinitions, [oak])
    await openHouse('empty-library', [])
    await evaluate('window.beforeReload = true')
    await call('Page.reload')
    await wait('!window.beforeReload && !!window.roofCreateScene?.()')
    await menu('Material browser')
    for (const path of ['Floors', 'Floors/Planks', 'Wood']) {
      const toggle = `document.querySelector('[data-folder-path="${path}"] .material-folder-toggle')`
      await wait(`!!${toggle}`, 20000)
      await evaluate(`if (${toggle}.getAttribute('aria-expanded') === 'false') ${toggle}.click()`)
    }
    for (const m of [oak, extra, { ...older, id: variant }]) {
      await wait(`document.querySelector('.material-library-list [data-material-id="${m.id}"]')?.textContent === ${JSON.stringify(m.productName)}`, 15000)
    }
    const records = await evaluate("(async () => (await import('/src/materials/localMaterials.ts')).loadLocalMaterials())()")
    assert.equal(records.length, 3)
    assert.deepEqual(records.find(m => m.id === oak.id), oak)
    const editOak = 'document.querySelector(\'button[aria-label="Edit Library oak"]\')'
    const removeOak = 'document.querySelector(\'button[aria-label="Remove Library oak"]\')'
    await evaluate(`${editOak}.click()`)
    await wait("document.activeElement?.value === 'Library oak'")
    await evaluate(`${removeOak}.click()`)
    await wait("document.querySelector('dialog.editor-dialog[open] h2')?.textContent === 'Remove Library oak?'")
    await evaluate(`(${button('Cancel')}).click()`)
    await evaluate(`${removeOak}.click()`)
    await evaluate(`(${button('Remove from My materials')}).click()`)
    await wait(`!${removeOak}`)
    await evaluate(`(${button('Back to designer')}).click()`)
    await openHouse('removed-finish', [oak])
    assert.deepEqual((await savedHouse()).materialDefinitions, [oak])
    const personalLibrary = "(async () => (await import('/src/materials/localMaterials.ts')).loadLocalMaterials())()"
    assert.ok(!(await evaluate(personalLibrary)).some(material => material.id === oak.id))
    const paint = { ...oak, id: 'local-material-test-paint', productName: 'Kitchen paint', folder: 'Paint' }
    await saveInOtherTab(paint)
    await openHouse('without-paint', [])
    await menu('Material browser')
    const paintFolder = "document.querySelector('[data-folder-path=\"Paint\"] .material-folder-toggle')"
    await wait(`!!${paintFolder}`)
    await evaluate(`if (${paintFolder}.getAttribute('aria-expanded') === 'false') ${paintFolder}.click()`)
    const paintRow = `document.querySelector('.material-library-list [data-material-id="${paint.id}"]')`
    await wait(`${paintRow}?.textContent === 'Kitchen paint'`, 10000)
    await saveInOtherTab({ ...paint, productName: 'Updated kitchen paint' })
    await wait(`${paintRow}?.textContent === 'Updated kitchen paint'`, 10000)
    await evaluate(`(${button('Back to designer')}).click()`)
    await savePaintedDoor('Updated kitchen paint')
  }
  assert.deepEqual(browser.errors, [])
  console.log('Passed personal material library checks.')
} catch (error) {
  console.error((await evaluate('document.body.innerText')).slice(0, 1100))
  throw error
} finally {
  browser.close()
  await testProxy?.close()
  if (testPortal?.pid && testPortal.exitCode === null && testPortal.signalCode === null) {
    const closed = once(testPortal, 'close')
    testPortal.kill()
    await closed
  }
  if (testStorage) await rm(testStorage, { recursive: true, force: true })
}
