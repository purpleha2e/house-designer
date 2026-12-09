// Starts disposable API/Vite servers and a separate Chrome profile.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve, join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { build, preview } from 'vite'
import { createWorkspaceService } from '../../server/workspace-service.ts'
import { createBrowserTestProfile, spawnBrowserTest } from './browserTestProcess.mjs'

const parent = resolve(tmpdir()), directory = await mkdtemp(join(parent, 'workspace-browser-test-'))
const output = resolve('node_modules/.cache/workspace-browser-test')
await mkdir(output, { recursive: true })
const origins = [], service = await createWorkspaceService({ directory, allowedOrigins: origins })
let vite, child, ws, apiClosed = false
try {
  await new Promise(resolveListen => service.server.listen(0, '127.0.0.1', resolveListen))
  const apiPort = service.server.address().port
  process.env.VITE_HTTPS = '0'
  const outDir = join(directory, 'site')
  await build({ logLevel: 'error', build: { outDir, rolldownOptions: { input: {
    accountFixture: resolve('tests/browser/workspaceRegression.html'),
  } } } })
  vite = await preview({ logLevel: 'error', build: { outDir },
    preview: { host: '127.0.0.1', port: 0, strictPort: false, open: false,
      proxy: { '/api/workspace': `http://127.0.0.1:${apiPort}` } } })
  const url = `http://127.0.0.1:${vite.httpServer.address().port}`
  origins.push(url)
  child = spawnBrowserTest(process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new', '--no-sandbox', '--enable-unsafe-swiftshader', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--window-size=1280,1000', `--user-data-dir=${createBrowserTestProfile('workspace-browser-')}`, 'about:blank',
  ], { windowsHide: true })
  const endpoint = await new Promise((resolveEndpoint, reject) => {
    const timer = setTimeout(() => reject(Error('Chrome startup timed out')), 30000)
    child.stderr.on('data', data => { const match = String(data).match(/DevTools listening on (ws:\/\/\S+)/)
      if (match) { clearTimeout(timer); resolveEndpoint(match[1]) } })
    child.once('error', error => { clearTimeout(timer); reject(error) })
    child.once('exit', code => { clearTimeout(timer); reject(Error(`Chrome exited: ${code}`)) })
  })
  ws = new WebSocket(endpoint)
  await new Promise(resolveOpen => ws.addEventListener('open', resolveOpen, { once: true }))
  let id = 0
  const pending = new Map(), errors = []
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data), request = pending.get(message.id)
    if (request) { pending.delete(message.id); message.error ? request.reject(message.error) : request.resolve(message.result) }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails)
  })
  const send = (method, params = {}, sessionId) => new Promise((resolveCall, reject) => {
    const timer = setTimeout(() => {
      pending.delete(callId)
      reject(Error(`${method} timed out${params.expression ? `: ${params.expression.slice(0, 140)}` : ''}`))
    }, 60000)
    const callId = ++id
    pending.set(callId, { resolve: value => { clearTimeout(timer); resolveCall(value) }, reject: error => { clearTimeout(timer); reject(error) } })
    ws.send(JSON.stringify({ id: callId, method, params, sessionId }))
  })
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const call = (method, params) => send(method, params, sessionId)
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  const pause = milliseconds => new Promise(resolvePause => setTimeout(resolvePause, milliseconds))
  const wait = async (expression, description) => {
    for (let attempt = 0; attempt < 300; attempt++) { if (await evaluate(expression)) return; await pause(100) }
    await writeFile(join(output, 'failure.png'), Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
    throw Error(`Timed out: ${description}. ${JSON.stringify(errors)}. ${await evaluate('document.body.innerText')}`)
  }
  const click = async text => {
    const button = `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`
    await wait(`!!${button}`, `enabled ${text} button`)
    await evaluate(`${button}.click()`)
  }
  const input = (name, value) => evaluate(`(()=>{const i=document.querySelector('input[name="${name}"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  const openAccount = async () => { await evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`); await click('Account & workspace') }
  await call('Page.enable'); await call('Runtime.enable')
  await call('Page.navigate', { url: `${url}/tests/browser/workspaceRegression.html` })
  await wait(`!!document.querySelector('button[aria-label="Project menu"]')`, 'editor project menu')
  await openAccount()
  await wait(`!!document.querySelector('input[name="email"]')`, 'sign-in form')
  await click('Create account')
  await input('name', 'Workspace Tester'); await input('email', 'workspace@example.test'); await input('password', 'a sufficiently long password')
  await click('Create private workspace')
  await wait(`document.querySelector('.account-summary')?.textContent.includes('workspace@example.test')`, 'registered private workspace')
  assert.ok(await evaluate(`document.querySelector('.account-development').textContent.includes('this computer')`))
  assert.equal(await evaluate(`document.cookie.includes('hd_workspace_session')`), false, 'session cookie is inaccessible to page JavaScript')
  assert.equal(await evaluate(`!!document.querySelector('.account-dialog input[type="file"]')`), false, 'account settings do not offer generic artefact uploads')
  assert.equal(await evaluate(`document.querySelector('.account-storage progress').value`), 0)
  await writeFile(join(output, 'desktop.png'), Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  await click('Sign out'); await wait(`!!document.querySelector('input[name="email"]')`, 'signed out')
  await input('email', 'workspace@example.test'); await input('password', 'a sufficiently long password')
  await evaluate(`document.querySelector('.account-form button').click()`)
  await wait(`document.querySelector('.account-summary')?.textContent.includes('workspace@example.test')`, 'account remains available after sign-in')
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await pause(100)
  assert.ok(await evaluate(`document.documentElement.scrollWidth<=390&&document.querySelector('.account-dialog').getBoundingClientRect().right<=390`), 'account dialog fits a phone screen')
  await writeFile(join(output, 'mobile.png'), Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  await click('Sign out'); await wait(`!!document.querySelector('input[name="email"]')`, 'signed out')
  await click('Close')

  console.log('Account and mobile checks passed. Opening the full editor.')
  await call('Emulation.clearDeviceMetricsOverride')
  await call('Page.navigate', { url: `${url}/` })
  await wait(`!!document.querySelector('button[aria-label="Project menu"]')`, 'full editor')
  await evaluate(`window.devicePickerCalls=0;window.showOpenFilePicker=async()=>{
    window.devicePickerCalls++;throw new DOMException('Cancelled','AbortError')
  }`)
  const openDesigns = async () => {
    await evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
    await click('Open...')
  }
  await openDesigns()
  await wait(`!!document.querySelector('dialog[aria-label="Open design"] input[name="email"]')`, 'Open offers workspace sign-in')
  assert.equal(await evaluate('devicePickerCalls'), 0)
  await click('Open from device...')
  await wait(`window.devicePickerCalls===1`, 'explicit device action opens the file picker')
  await openDesigns()
  await wait(`!!document.querySelector('input[name="email"]')`, 'editor sign-in form')
  await input('email', 'workspace@example.test'); await input('password', 'a sufficiently long password')
  await evaluate(`document.querySelector('.account-form button').click()`)
  await wait(`!!document.querySelector('.account-summary')`, 'editor signed in')
  await click('Close')
  await evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
  await click('Save')
  await wait(`document.querySelector('.editor-dialog')?.textContent.includes('Save to cloud')`, 'Save defaults to cloud')
  await click('Save design')
  await wait(`document.body.textContent.includes('Saved ')`, 'saved private design')
  await openDesigns()
  const viewLink = 'document.querySelector(\'.workspace-designs a\')'
  await wait(`!!${viewLink}`, 'design listed with a viewer link')
  const link = await evaluate(`${viewLink}.href`)
  assert.ok(await evaluate(`!!document.querySelector('.workspace-designs time[datetime]')`), 'Designs show their creation time')
  console.log('Default save and project list passed. Opening the saved project.')
  await click('Open')
  await wait(`!document.querySelector('.account-dialog') && !document.querySelector('.editor-dialog[open]')`, 'reopen the design in the editor')
  assert.equal(await evaluate('devicePickerCalls'), 1, 'Opening a saved workspace design never invokes the local picker')
  await evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
  await click('Save to cloud')
  await wait(`document.querySelector('.project-load-feedback')?.textContent.includes('Saved ')`, 'Save to cloud updates the open workspace design')
  await openDesigns()
  await wait(`!!${viewLink}`, 'updated design is listed')
  assert.equal(await evaluate(`document.querySelectorAll('.workspace-designs li').length`), 1)
  assert.equal(await evaluate(`${viewLink}.href`), link, 'The viewer URL follows the saved design')
  const existingName = await evaluate(`document.querySelector('.workspace-design-title strong').textContent + '.json'`)
  await click('Close')
  const legacyId = await evaluate(`(async () => {
    const previouslySaved = new URL(${JSON.stringify(link)}).searchParams.get('view')
    const contents = await (await fetch('/api/workspace/assets/' + previouslySaved)).text()
    const response = await fetch('/api/workspace/assets?kind=project&name=legacy-copy.json', {
      method: 'POST', headers: { 'X-House-Designer-Client': 'editor' }, body: contents,
    })
    return (await response.json()).asset.id
  })()`)
  const database = new DatabaseSync(join(directory, 'workspace.sqlite'))
  try {
    database.prepare('UPDATE assets SET name=?,created_at=created_at-600000 WHERE id=?').run(existingName, legacyId)
  } finally { database.close() }
  const oldFloor = await evaluate(`document.querySelector('[aria-label="2D editing floor"]').value`)
  await evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
  await click('New')
  await wait(`(() => {
    [...document.querySelectorAll('.editor-dialog button')].find(button=>button.textContent==='Discard changes')?.click()
    return document.querySelector('[aria-label="2D editing floor"]').value !== ${JSON.stringify(oldFloor)}
  })()`, 'start a separate unsaved design')
  const newFloor = await evaluate(`document.querySelector('[aria-label="2D editing floor"]').value`)
  await evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
  await click('Save to cloud')
  await wait(`!!document.querySelector('.editor-dialog input')`, 'new cloud design name')
  await evaluate(`(() => {
    const field=document.querySelector('.editor-dialog input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,${JSON.stringify(existingName)})
    field.dispatchEvent(new Event('input',{bubbles:true}))
    const fetchOriginal=window.fetch
    window.fetch=(url,options)=>{
      if (url==='/api/workspace/assets' && !options?.method) {
        window.fetch=fetchOriginal
        return Promise.resolve(Response.json({assets:[]}))
      }
      return fetchOriginal(url,options)
    }
  })()`)
  await click('Save design')
  await wait(`document.querySelector('.editor-dialog h2')?.textContent==='Overwrite existing?'`, 'same-name overwrite prompt')
  assert.equal(await evaluate(`document.querySelector('.dialog-danger').disabled`), true, 'Never preselect a same-name design')
  await evaluate(`(() => {
    const select=document.querySelector('.editor-dialog select')
    select.value=${JSON.stringify(legacyId)}
    select.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  await click('Overwrite')
  await wait(`document.querySelector('.project-load-feedback')?.textContent.includes('Saved ')`, 'overwrite has completed')
  const updatedFloor = await evaluate(`fetch('/api/workspace/assets/${legacyId}').then(response=>response.json()).then(design=>design.floors[0].id)`)
  assert.equal(updatedFloor, newFloor)
  assert.equal(await evaluate(`(async () => {
    const id=new URL(${JSON.stringify(link)}).searchParams.get('view')
    const response=await fetch('/api/workspace/assets/'+id)
    return (await response.json()).floors[0].id
  })()`), oldFloor, 'The other same-name design keeps its model data')
  await openAccount()
  await wait(`!!document.querySelector('.account-summary')`, 'signed in before testing headset link')
  await click('Sign out')
  await wait(`!!document.querySelector('input[name="email"]')`, 'editor signed out')
  await call('Page.navigate', { url: link })
  await wait(`!!document.querySelector('input[name="email"]')`, 'viewer requires sign-in on a second device')
  assert.equal(await evaluate(`!!document.querySelector('.house-viewer')`), false)
  await input('email', 'workspace@example.test'); await input('password', 'a sufficiently long password')
  await evaluate(`document.querySelector('.account-form button').click()`)
  await wait(`!!document.querySelector('.house-viewer canvas')`, 'signed-in link loads the read-only viewer')
  assert.equal(await evaluate(`!!document.querySelector('button[aria-label="Project menu"]')`), false)

  await call('Page.navigate', { url: `${url}/tests/browser/workspaceRegression.html` })
  await wait(`!!document.querySelector('button[aria-label="Project menu"]')`, 'return to recovery fixture')
  service.server.closeIdleConnections()
  await new Promise(resolveClose => service.server.close(resolveClose)); service.store.close(); apiClosed = true
  await openAccount()
  await wait(`document.querySelector('.account-dialog')?.textContent.includes('keep working locally')`, 'service unavailable is recoverable')
  await click('Close')
  assert.equal(await evaluate(`!!document.querySelector('dialog[open]')`), false)
  assert.deepEqual(errors, [])
  console.log('PASS: Account flows, mobile layout, default cloud save, My designs, authenticated read-only viewer and unavailable-service recovery.')
} finally {
  ws?.close(); child?.kill()
  if (vite) await new Promise(resolveClose => {
    vite.httpServer.close(resolveClose); vite.httpServer.closeIdleConnections()
  })
  if (!apiClosed) { service.server.closeIdleConnections(); await new Promise(resolveClose => service.server.close(resolveClose)); service.store.close() }
  assert.equal(dirname(resolve(directory)), parent)
  assert.ok(directory.startsWith(join(parent, 'workspace-browser-test-')))
  await rm(directory, { recursive: true, force: true })
}
