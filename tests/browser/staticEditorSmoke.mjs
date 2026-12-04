import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'

const browser = await lightingBrowser()
try {
  const url = process.argv[2] ?? 'http://127.0.0.1:8194/house-designer/editor/'
  await browser.call('Page.navigate', { url })
  const { wait, evaluate } = browser
  await wait("!!document.querySelector('[aria-label=\"3D visible floors\"]')", 60000)
  await evaluate("document.querySelector('[aria-label=\"Project menu\"]').click()")
  const button = name => `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(name)})`
  assert.equal(await evaluate(`!!(${button('Save to cloud')})`), false)
  await evaluate(`${button('Settings')}.click()`)
  await wait("!!document.querySelector('.editor-settings-dialog[open]')", 5000)
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('.editor-settings-row strong'), e => e.textContent)"),
    ['Dirt', 'Concrete flooring', 'Floorboards'])
  await evaluate("document.querySelector('[aria-label=\"Ground floor material\"]').click()")
  await wait("!!document.querySelector('.context-material-chooser [title=\"Concrete flooring\"]')", 15000)
  assert.deepEqual(browser.errors, [])
  console.log('Static editor loaded with 3D controls, Settings and packaged catalogue at ' + url)
} finally { browser.close() }
