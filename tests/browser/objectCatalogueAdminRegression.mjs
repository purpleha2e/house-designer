// With Vite running: node tests/browser/objectCatalogueAdminRegression.mjs [port]
import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'

const browser = await lightingBrowser()
const { call, evaluate, wait } = browser
const url = `http://127.0.0.1:${process.argv[2] ?? 5180}/tests/browser/roofCreatePreviewRegression.html?basic-scene`
const click = async selector => {
  await wait(`!!document.querySelector(${JSON.stringify(selector)})`, 30000)
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`)
}
const setName = value => evaluate(`{
  const input = document.querySelector('dialog[open] .object-builder-settings input')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)})
  input.dispatchEvent(new Event('input', { bubbles: true }))
}`)
try {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('houseDesignerAssetPortalToken', 'test-admin')
    const fetchOriginal = window.fetch.bind(window)
    window.fetch = async (path, options) => {
      const layout = JSON.parse(sessionStorage.getItem('test-layout') ?? '{}')
      if (path === '/api/portal/session') return Response.json({ user: { role: 'admin' }, manufacturer: null })
      if (path === '/api/portal/catalog') return Response.json({ manufacturers: [], catalogueLayout: layout })
      if (path === '/api/portal/catalogue-layout') {
        if (options.headers.get('authorization') !== 'Bearer test-admin') return new Response(null, { status: 401 })
        const { id, entry } = JSON.parse(options.body)
        layout[id] = { ...layout[id], ...entry }
        sessionStorage.setItem('test-layout', JSON.stringify(layout))
        return Response.json({ entry: layout[id] })
      }
      return fetchOriginal(path, options)
    }
  ` })
  await call('Page.navigate', { url })
  await click('[aria-label="Add object"]')
  const select = '.object-browser-folder > select'
  await wait(`!!document.querySelector('${select}')`)
  const folder = await evaluate(`document.querySelector('${select}').closest('details').querySelector('summary').dataset.dropFolder`)
  await click(`summary[data-drop-folder="${folder}"]`)
  assert.equal(await evaluate(`document.querySelector('${select}').selectedOptions[0].textContent`), 'New…')
  await evaluate(`{ const el = document.querySelector('${select}'); el.value = 'picture-frame'; el.dispatchEvent(new Event('change', { bubbles: true })) }`)
  await wait("!!document.querySelector('dialog[open]') && document.querySelector('.model-selector').inert")
  await setName('Catalogue test frame')
  assert.equal(await evaluate("document.activeElement.textContent"), 'Save to catalogue')
  await click('dialog[open] [data-default-save]')
  await click('button[title="Edit Catalogue test frame"]')
  await wait("document.querySelector('dialog[open] h2')?.textContent === 'Edit picture frame'")
  await setName('Revised catalogue frame')
  await click('dialog[open] [data-default-save]')
  const revised = 'button[title="Edit Revised catalogue frame"]'
  await wait(`!!document.querySelector('${revised}') && !document.querySelector('.model-selector').inert`)
  await click(revised)
  await click('[aria-label="Close edit picture frame"]')
  const stored = await evaluate("Object.values(JSON.parse(sessionStorage.getItem('test-layout'))).find(entry => entry.model)")
  assert.equal(stored.folder, folder)
  assert.equal(stored.model.name, 'Revised catalogue frame')
  const staticPen = await evaluate(`[...document.querySelectorAll('.model-option-icon[title^="Edit "]')].find(b => b.title !== 'Edit Revised catalogue frame').title`)
  await click(`button[title="${staticPen}"]`)
  await wait("document.querySelector('dialog[open] h2')?.textContent === 'Edit object'")
  await setName('Renamed catalogue fixture')
  await click('dialog[open] [data-default-save]')
  await wait("!!document.querySelector('button[title=\"Edit Renamed catalogue fixture\"]')")
  await evaluate('window.beforeCatalogueReload = true')
  await call('Page.reload')
  await wait("!window.beforeCatalogueReload && !!window.roofCreateScene?.()")
  await click('[aria-label="Add object"]')
  await wait(`!!document.querySelector('${revised}') && !!document.querySelector('button[title="Edit Renamed catalogue fixture"]')`)
  const row = `document.querySelector('${revised}').closest('.model-option-wrap')`
  const destination = await evaluate(`[...document.querySelectorAll('summary[data-drop-folder]')].find(s => s.dataset.dropFolder !== ${JSON.stringify(folder)}).dataset.dropFolder`)
  await evaluate(`{ window.drag = new DataTransfer(); ${row}.querySelector('.model-option').dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: drag })) }`)
  await wait("!!document.querySelector('.object-browser-drop-active') || !!document.querySelector('.model-option[draggable=true]')")
  await evaluate(`document.querySelector('summary[data-drop-folder="${destination}"]').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: drag }))`)
  await wait(`document.querySelector('.object-browser-move-status')?.textContent.startsWith('Moved Revised catalogue frame')`)
  await evaluate(`${row}.querySelector('.model-option-remove').click()`)
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Confirm removal').click()`)
  await wait(`!document.querySelector('${revised}')`)
  assert.deepEqual(browser.errors, [])
  console.log('Passed admin folder build, both pencil editors, reload, drag and removal.')
} finally { browser.close() }
