import { projectDownloadFixtureSource } from './projectDownloadFixture.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'
// With Vite running: node tests/browser/materialEditorRegression.mjs [port]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { createBrowserTestProfile, spawnBrowserTest } from './browserTestProcess.mjs'

const cache = resolve('node_modules/.cache')
const origin = `http://127.0.0.1:${process.argv[2] ?? 5180}`
await mkdir(cache, { recursive: true })
const downloads = await mkdtemp(join(cache, 'material-download-test-'))
const child = spawnBrowserTest('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-sandbox', '--enable-unsafe-swiftshader', '--remote-debugging-port=0',
  '--no-first-run', '--no-default-browser-check', '--window-size=1440,1000',
  `--user-data-dir=${createBrowserTestProfile('material-editor-test-')}`, 'about:blank',
], { windowsHide: true })
let ws
try {
  const endpoint = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('Chrome startup timed out')), 30000)
    child.stderr.on('data', data => { const match = String(data).match(/DevTools listening on (ws:\/\/\S+)/)
      if (match) { clearTimeout(timeout); resolve(match[1]) } })
    child.on('error', reject)
  })
  ws = new WebSocket(endpoint)
  await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }))
  let nextId = 0
  const pending = new Map(), errors = [], requests = []
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data), request = pending.get(message.id)
    if (request) { pending.delete(message.id); message.error ? request.reject(message.error) : request.resolve(message.result) }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails)
    if (message.method === 'Network.requestWillBeSent') requests.push(message.params.request.url)
  })
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error(`${method} timed out`)), 30000)
    pending.set(++nextId, { resolve: value => { clearTimeout(timeout); resolve(value) }, reject: error => { clearTimeout(timeout); reject(error) } })
    ws.send(JSON.stringify({ id: nextId, method, params, sessionId }))
  })
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const call = (method, params) => send(method, params, sessionId)
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
  const wait = async (expression, description) => {
    for (let i = 0; i < 200; i++) {
      try { if (await evaluate(expression)) return } catch (error) {
        if (!/navigated|context.*destroyed|Cannot find context/i.test(error.message ?? '')) throw error
      }
      await pause(100)
    }
    throw Error(`Timed out: ${description}. ${JSON.stringify(errors)}`)
  }
  const click = text => evaluate(`(()=>{const button=[...document.querySelectorAll('button')].find(b=>b.textContent===${JSON.stringify(text)});if(!button||button.disabled)throw Error('Missing enabled button: '+${JSON.stringify(text)});button.click()})()`)
  const newMaterialIn = path => evaluate(`document.querySelector(${JSON.stringify(`button[aria-label="New material in ${path}"]`)}).click()`)
  const setInput = (selector, value) => evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  const openFolder = async path => {
    const parts = path.split('/')
    for (let index = 0; index < parts.length; index++) {
      const label = `Folder: My materials/${parts.slice(0, index + 1).join('/')}`
      await evaluate(`document.querySelector('button[aria-label="${label}"]').click()`)
    }
  }
  await call('Page.enable'); await call('Runtime.enable'); await call('Network.enable')
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads })
  await call('Page.addScriptToEvaluateOnNewDocument', { source: 'window.showSaveFilePicker=undefined;' })
  await call('Page.navigate', { url: origin + '/tests/browser/materialEditor.html' })
  await wait(`!!window.materialPreviewState?.()?.scene`, 'material preview ready')
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Height map"],input[aria-label="Height amount (m)"]') !== null`), false)
  console.log('Preview ready; checking controls and worker image preparation.')
  const toggle = await evaluate(`(()=>{const b=document.querySelector('.material-folder-toggle'),r=b.getBoundingClientRect(),s=b.querySelector('svg').getBoundingClientRect();return {width:r.width,height:r.height,icon:s.width}})()`)
  assert.ok(toggle.width >= 28 && toggle.height >= 30 && toggle.icon >= 19, 'folder arrows have a larger visible icon and click target')
  assert.equal(await evaluate(`[...document.querySelectorAll('.material-editor label')].some(label=>label.textContent.startsWith('Category'))`), false)
  await openFolder('Bricks')
  await click('+ New folder')
  await setInput('.material-folder-create input', 'Reclaimed')
  await click('Create folder')
  await wait(`!!document.querySelector('button[aria-label="Folder: My materials/Bricks/Reclaimed"]')`, 'nested material folder created')
  await newMaterialIn('My materials/Bricks/Reclaimed')
  await setInput('input[maxlength="100"]', 'Local brick sample')
  await setInput('input[aria-label="Roughness"]', '.25')
  await wait(`window.materialPreviewState().scene.children.some(o=>o.isMesh&&o.material.roughness===.25)`, 'live roughness update')
  for (const label of ['Base colour', 'Normal', 'Roughness', 'Metalness']) {
    if (label === 'Metalness') await evaluate(`(()=>{const select=[...document.querySelectorAll('label')].find(l=>l.textContent.startsWith('Maximum saved texture size')).querySelector('select');
      select.value='2048';select.dispatchEvent(new Event('change',{bubbles:true}))})()`)
    await evaluate(`(async()=>{
      const canvas=document.createElement('canvas');canvas.width=${label === 'Roughness' ? 80 : 4096};canvas.height=${label === 'Roughness' ? 160 : 128};
      const c=canvas.getContext('2d');c.fillStyle=${JSON.stringify(label === 'Normal' ? '#8080ff' : '#b86435')};c.fillRect(0,0,4096,128);
      c.fillStyle='#999999';c.fillRect(0,60,4096,8);
      if (${label === 'Normal'}) {
        // A diagonal corrugation encoded in DirectX: both tangent components
        // have the same sign when moving across the image down and to the right.
        const patch=c.createImageData(64,64)
        for(let y=0;y<64;y++) for(let x=0;x<64;x++){
          const slope=Math.sin((x+y)*Math.PI/32), length=Math.hypot(slope,slope,1)
          const rg=127.5*(1+slope/length)
          patch.data.set([rg,rg,127.5*(1+1/length),255],4*(y*64+x))
        }
        for(let y=0;y<canvas.height;y+=64) for(let x=0;x<canvas.width;x+=64) c.putImageData(patch,x,y)
      }
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      const transfer=new DataTransfer();transfer.items.add(new File([blob],'sample.png',{type:'image/png'}));
      const input=document.querySelector('input[aria-label="${label} map"]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    })()`)
    await wait(`!!document.querySelector('img[alt="${label} map"]')&&!document.querySelector('button.material-save').disabled`, `${label} prepared off-thread`)
    if (label === 'Normal') {
      assert.match(await evaluate("document.querySelector('.material-editor-status').textContent"), /pixel pattern suggests DirectX/)
      const flip = "[...document.querySelectorAll('label')].find(l => l.textContent.includes('Flip normal green channel')).querySelector('input')"
      assert.equal(await evaluate(`(${flip}).checked`), true)
      await evaluate(`(${flip}).click()`)
      assert.equal(await evaluate(`(${flip}).checked`), false)
    }
  }
  const invertRoughness = `Array.from(document.querySelectorAll('label')).find(label => label.textContent.trim() === 'Invert roughness map').querySelector('input')`
  const roughnessSample = `(() => {
    const image = window.materialPreviewState().scene.children.find(object => object.isMesh)?.material.roughnessMap?.image
    if (!image) return undefined
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1
    const context = canvas.getContext('2d')
    context.drawImage(image, 1, 1, 1, 1, 0, 0, 1, 1)
    return context.getImageData(0, 0, 1, 1).data[1]
  })()`
  await wait(`${roughnessSample} === 100`, 'preview uses the uploaded roughness map by default')
  assert.equal(await evaluate(`(${invertRoughness}).checked`), false)
  const originalRoughnessMap = await evaluate(`document.querySelector('img[alt="Roughness map"]').src`)
  await evaluate(`(${invertRoughness}).click()`)
  await wait(`${roughnessSample} === 155`, 'preview inverts the roughness map green channel')
  await evaluate(`(${invertRoughness}).click()`)
  await wait(`${roughnessSample} === 100`, 'preview restores original roughness when inversion is turned off')
  await evaluate(`(${invertRoughness}).click()`)
  await setInput('input[aria-label="Normal strength"]', '1.5')
  await click('Save')
  await wait(`!!window.materialEditorSaved`, 'device save and local library copy')
  const savedIndicator = "document.querySelector('.material-editor-actions .material-saved[role=status]')"
  await wait(`${savedIndicator}?.textContent.trim() === '✓ Saved' && !document.querySelector('.material-editor-actions button')`, 'local save confirmation replaces the actions')
  let saved = await evaluate('window.materialEditorSaved')
  assert.equal(saved.productName, 'Local brick sample')
  assert.equal(saved.pbr.normalStrength, 1.5)
  assert.equal(saved.pbr.normalFlipY, false, 'manual choice survives saving after automatic detection')
  assert.equal(saved.pbr.metalness, 1)
  assert.equal(saved.pbr.roughness, 1)
  assert.equal(saved.pbr.roughnessInvert, true)
  assert.equal(saved.pbr.roughnessTextureUrl, originalRoughnessMap)
  assert.equal(saved.folder, 'Bricks/Reclaimed')
  assert.match(saved.pbr.textureSourceHashes.normalTextureUrl, /^[a-f0-9]{64}$/)
  assert.deepEqual(await evaluate('window.materialEditorHouse.materialDefinitions'), [saved])
  for (const [slot, width, height] of [['baseColorTextureUrl',1024,32],['normalTextureUrl',1024,32],
    ['roughnessTextureUrl',80,160],['metalnessTextureUrl',2048,64]]) {
    const png = Buffer.from(saved.pbr[slot].split(',')[1], 'base64')
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width,height], slot)
  }
  await wait(`(()=>{const s=window.materialPreviewState().scene.children.find(o=>o.isMesh)?.material;return s?.normalMap?.image?.width===1024&&s.normalScale.x===1.5&&!!s.roughnessMap&&!!s.metalnessMap})()`, 'live maps and normal strength')
  let file
  for (let i = 0; i < 100; i++) { file = (await readdir(downloads)).find(name => name.endsWith('.material.json')); if (file) break; await pause(100) }
  assert.ok(file, 'a real portable material file was downloaded')
  const fileContents = await readFile(join(downloads, file), 'utf8')
  assert.deepEqual(JSON.parse(fileContents), saved)
  console.log('Device file saved; checking preview modes and persistence.')
  await openFolder('Bricks')
  await click('+ New folder'); await setInput('.material-folder-create input', 'Spare'); await click('Create folder')
  await wait(`!!document.querySelector('button[aria-label="Folder: My materials/Bricks/Spare"]')`, 'empty folder created')
  await click('Tile'); await click('Room corner')
  await wait(`window.materialPreviewState().scene.children.some(o=>o.isGroup&&o.children.filter(c=>c.isMesh).length===3)`, 'room corner preview')
  await writeFile(join(cache, 'material-editor-desktop.png'), Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  await call('Page.reload')
  await pause(500)
  await wait(`!!document.querySelector('button[aria-label="Folder: My materials/Bricks"]')`, 'folder library restored')
  await openFolder('Bricks/Reclaimed')
  assert.ok(await evaluate(`!!document.querySelector('button[aria-label="Folder: My materials/Bricks/Spare"]')`), 'empty folders persist too')
  await wait(`document.querySelector('.material-library-list button[data-material-id]')?.textContent.includes('Local brick sample')`, 'library persists after reload')
  await evaluate(`document.querySelector('.material-library-list button[data-material-id]').click()`)
  await wait(`document.querySelector('input[maxlength="100"]').value==='Local brick sample'&&!!document.querySelector('img[alt="Normal map"]')`, 'saved maps restored')
  const normalMapBeforeEdit = await evaluate(`document.querySelector('img[alt="Normal map"]').src`)
  await click('Remove normal map')
  await click('Revert')
  assert.equal(await evaluate(`document.querySelector('img[alt="Normal map"]').src`), normalMapBeforeEdit)
  assert.equal(await evaluate(`(${invertRoughness}).checked`), true)
  await wait(`${roughnessSample} === 155`, 'saved inversion restored in the live preview')
  const sizeSelect = `[...document.querySelectorAll('label')].find(l=>l.textContent.startsWith('Maximum saved texture size')).querySelector('select')`
  assert.equal(await evaluate(`(${sizeSelect}).value`), '2048')
  await evaluate(`(()=>{const select=${sizeSelect};select.value='1024';select.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await click('Save')
  await wait(`window.materialEditorSaved?.maxTextureSize===1024`, 'existing maps saved at the reduced limit')
  const resized = await evaluate('window.materialEditorSaved')
  const metalness = Buffer.from(resized.pbr.metalnessTextureUrl.split(',')[1], 'base64')
  assert.deepEqual([metalness.readUInt32BE(16), metalness.readUInt32BE(20)], [1024,32])
  assert.notEqual(resized.pbr.textureSourceHashes.metalnessTextureUrl, saved.pbr.textureSourceHashes.metalnessTextureUrl)
  assert.equal(resized.pbr.baseColorTextureUrl, saved.pbr.baseColorTextureUrl)
  assert.deepEqual(await evaluate('window.materialEditorHouse.materialDefinitions'), [resized])
  await call('Storage.clearDataForOrigin', { origin, storageTypes: 'indexeddb' })
  await call('Page.reload')
  await pause(500)
  await wait(`!!window.materialPreviewState?.()?.scene&&document.querySelector('.material-library-list')&&!document.querySelector('.material-library-list button[data-material-id]')`, 'browser library cleared')
  await evaluate(`(()=>{const input=document.querySelector('input[aria-label="Import material file"]');const transfer=new DataTransfer();transfer.items.add(new File([${JSON.stringify(fileContents)}],'backup.material.json',{type:'application/json'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await wait(`document.querySelector('input[maxlength="100"]').value==='Local brick sample'&&!!document.querySelector('img[alt="Normal map"]')`, 'device file restores cleared library material')
  assert.equal(await evaluate(`(${invertRoughness}).checked`), true)
  await click('Save')
  await wait(`!!window.materialEditorSaved`, 'restored browser copy saved')
  await openFolder('Metals/Chrome')
  await click('Move current material here')
  await click('Save')
  await wait(`window.materialEditorSaved?.folder==='Metals/Chrome'`, 'current material moved into a nested folder')
  await evaluate(`(()=>{const transfer=new DataTransfer();document.querySelector('.material-tree-item[aria-pressed="true"]').dispatchEvent(new DragEvent('dragstart',{dataTransfer:transfer,bubbles:true}));document.querySelector('[data-folder-path="Paint"]').dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true}))})()`)
  await click('Save')
  await wait(`window.materialEditorSaved?.folder==='Paint'`, 'dragging a material to a folder updates its saved location')
  saved = await evaluate('window.materialEditorSaved')
  await setInput('.material-tree input[type="search"]', 'brick')
  assert.ok(await evaluate(`!!document.querySelector('.material-tree-item[aria-pressed="true"]')`), 'material search retains the folder hierarchy')
  await setInput('.material-tree input[type="search"]', '')
  await evaluate(`window.showSaveFilePicker=async options=>{window.nativeSaveOptions=options;return {createWritable:async()=>({write:async text=>{window.nativeSavedMaterial=text},close:async()=>{window.nativeSaveClosed=true}})}}`)
  await evaluate(`document.querySelector('.material-editor-form').dispatchEvent(new KeyboardEvent('keydown', {key:'s',ctrlKey:true,bubbles:true,cancelable:true}))`)
  assert.equal(await evaluate('window.nativeSaveOptions'), undefined)
  await setInput('input[aria-label="Roughness"]', '.9')
  await setInput('input[aria-label="Roughness"]', '1')
  await click('Save')
  await wait(`window.nativeSaveClosed && !!${savedIndicator}`, 'native save stream closed and confirmed')
  assert.deepEqual(JSON.parse(await evaluate('window.nativeSavedMaterial')), await evaluate('window.materialEditorSaved'))
  await setInput('input[aria-label="Roughness"]', '.4')
  await evaluate(`window.showSaveFilePicker=async()=>{throw new DOMException('Cancelled','AbortError')}`)
  await click('Save')
  await wait(`!document.querySelector('.material-save').disabled`, 'cancelled native save returns to editing')
  assert.equal(await evaluate(`document.querySelector('.material-editor-actions>span').textContent`), 'Unsaved changes')
  assert.equal(await evaluate('window.materialEditorSaved.pbr.roughness'), 1, 'cancelling Save must not overwrite the browser copy')
  const backup = await mkdtemp(join(cache, 'material-folder-test-'))
  await mkdir(join(backup, 'nested'))
  const wood = { ...saved, id:'local-material-restored-oak', productName:'Restored oak', folder:'Joinery/Oak' }
  const legacy = { ...wood, id:'local-material-legacy-oak', folder:undefined }
  await Promise.all([
    writeFile(join(backup, 'old-version.material.json'), JSON.stringify({ ...saved, productName:'Outdated', folder:'Old' })),
    writeFile(join(backup, 'wood.json'), JSON.stringify(wood)),
    writeFile(join(backup, 'nested', 'duplicate.material.json'), JSON.stringify(wood)),
    writeFile(join(backup, 'nested', 'legacy.material.json'), JSON.stringify(legacy)),
    writeFile(join(backup, 'broken.json'), '{'),
    writeFile(join(backup, 'notes.txt'), 'Notes'),
  ])
  const {root} = await call('DOM.getDocument')
  const {nodeId} = await call('DOM.querySelector',{nodeId:root.nodeId,selector:'input[webkitdirectory]'})
  const selectBackup = () => call('DOM.setFileInputFiles',{nodeId,files:[backup]})
  await selectBackup()
  await wait(`document.querySelector('.material-editor-status').textContent.includes('Imported 3 new materials.')`, 'folder import completed')
  assert.match(await evaluate(`document.querySelector('.material-editor-status').textContent`), /1 unreadable.*broken\.json/)
  await openFolder('Joinery/Oak')
  assert.ok(await evaluate(`!!document.querySelector('[data-material-id="${wood.id}"]')`), 'library folders are restored from JSON')
  await selectBackup()
  await wait(`document.querySelector('.material-editor-status').textContent.includes('Imported 0 new materials.')`, 'repeat import preserves the library')
  const restored = await evaluate(`(async()=>{
    const db=await new Promise(resolve=>{const r=indexedDB.open('house-designer-materials');r.onsuccess=()=>resolve(r.result)})
    try { return await new Promise(resolve=>{const r=db.transaction('materials').objectStore('materials').getAll();r.onsuccess=()=>resolve(r.result.map(({id,folder,productName})=>({id,folder,productName})))}) }
    finally {db.close()}
  })()`)
  assert.equal(restored.length,4)
  assert.ok(restored.some(m => m.productName === 'Outdated' && m.id !== saved.id))
  assert.deepEqual(restored.find(m=>m.id===saved.id),{id:saved.id,folder:saved.folder,productName:saved.productName})
  assert.equal(restored.find(m=>m.id===wood.id).folder,'Joinery/Oak')
  assert.equal(restored.find(m=>m.id===legacy.id).folder,undefined)
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Roughness"]').value`),'0.4','folder import preserves the open draft')
  await click('Back to designer')
  await wait(`document.activeElement.closest('dialog[open]') && document.activeElement.textContent === 'Keep editing'`, 'discard dialog focuses Keep editing')
  await click('Keep editing')
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Roughness"]').value`), '0.4')
  await evaluate(`document.querySelector('.material-library-list button[data-material-id]').click()`)
  await wait(`!!document.querySelector('dialog[open][role="alertdialog"]')`, 'switching materials opens discard dialog')
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await wait(`!document.querySelector('dialog[open]')`, 'Escape keeps the draft open')
  await evaluate(`document.querySelector('.material-library-list button[data-material-id]').click()`)
  await click('Discard changes')
  await wait(`!document.querySelector('dialog[open]') && !document.querySelector('.material-editor-actions').textContent.includes('Unsaved changes')`, 'discard opens the selected material')
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await pause(300)
  assert.ok(await evaluate(`document.documentElement.scrollWidth<=390`), 'narrow editor has no horizontal overflow')
  await writeFile(join(cache, 'material-editor-mobile.png'), Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  assert.equal(requests.some(url => url.includes('/api/portal')), false, 'material editing needs no asset portal or login')
  await call('Emulation.clearDeviceMetricsOverride')
  await call('Page.navigate', { url: origin + '/tests/browser/materialEditor.html?catalogue' })
  await wait(`!!document.querySelector('[aria-label="Folder: Catalogue"]')`, 'unified material browser ready')
  await newMaterialIn('Catalogue')
  await wait(`document.querySelector('.material-save')?.textContent === 'Publish to catalogue'`, 'public material editor ready')
  const destination = `document.getElementById('material-publish-destination').textContent`
  assert.equal(await evaluate(destination), 'Publish to Catalogue')
  await evaluate(`document.querySelector('button[aria-label="Expand Samples"]').click()`)
  await evaluate(`document.querySelector('button[aria-label="Expand Stone"]').click()`)
  await newMaterialIn('Catalogue/Samples/Stone')
  assert.equal(await evaluate(destination), 'Publish to Catalogue / Samples / Stone')
  await evaluate(`(() => {
    const input = document.querySelector('input[aria-label="Import material file"]')
    const transfer = new DataTransfer()
    transfer.items.add(new File([${JSON.stringify(fileContents)}], 'public-stone.material.json', { type: 'application/json' }))
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await wait(`document.querySelector('input[maxlength="100"]').value === 'Local brick sample'`, 'an imported material is ready to publish')
  await setInput('input[maxlength="100"]', 'Public stone sample')
  await evaluate(`(() => {
    const fetchOriginal = window.fetch
    window.publishAttempts = []
    window.fetch = async (url, options) => {
      if (String(url).startsWith('data:')) throw new TypeError('Failed to fetch')
      if (url === '/api/portal/session') return options.headers.get('authorization') === 'Bearer test-admin'
        ? Response.json({ user: { role: 'admin' } }) : Response.json({ error: 'Not signed in' }, { status: 401 })
      if (url === '/api/portal/login') return Response.json({ token: 'test-admin', user: { role: 'admin' } })
      if (url !== '/api/portal/materials/publish') return fetchOriginal(url, options)
      const { method, headers, body } = options
      const roughness = body.get('roughness')
      window.publishAttempts.push({ method, token: headers.get('authorization'), folder: body.get('catalogueFolder'), name: body.get('productName'),
        inverted: body.get('roughnessInvert'), roughnessSize: roughness.size })
      if (window.publishAttempts.length === 1) throw new TypeError('Failed to fetch')
      return window.publishAttempts.length === 2 ? Response.json({ error: 'Test portal rejection' }, { status: 400 })
        : Response.json({ asset: { id: 'test-public-stone' } }, { status: 201 })
    }
  })()`)
  await click('Publish to catalogue')
  await wait(`document.querySelector('.material-editor-status').textContent.includes('Your catalogue session expired')`, 'session expiration detected before uploading texture bytes')
  assert.deepEqual(await evaluate('window.publishAttempts'), [])
  await click('Sign in again')
  await setInput('.portal-account-dialog input[name="email"]', 'admin@example.invalid')
  await setInput('.portal-account-dialog input[name="password"]', 'test-password')
  await click('Sign in')
  await wait(`!document.querySelector('.portal-account-dialog')&&!document.querySelector('.material-save').disabled`, 'catalogue sign-in unlocks the same draft')
  assert.equal(await evaluate(`document.querySelector('input[maxlength="100"]').value`), 'Public stone sample')
  assert.equal(await evaluate(destination), 'Publish to Catalogue / Samples / Stone')
  await click('Publish to catalogue')
  await wait(`document.querySelector('.material-editor-status').textContent.includes('The upload did not receive a response from the asset portal.')`, 'a dropped upload shows a specific portal error')
  assert.equal(await evaluate(`document.querySelector('input[maxlength="100"]').value`), 'Public stone sample')
  const attempt = { method: 'POST', token: 'Bearer test-admin', folder: 'Samples/Stone', name: 'Public stone sample', inverted: 'true',
    roughnessSize: Buffer.from(JSON.parse(fileContents).pbr.roughnessTextureUrl.split(',')[1], 'base64').length }
  assert.deepEqual(await evaluate('window.publishAttempts'), [attempt])
  await click('Publish to catalogue')
  await wait(`document.querySelector('.material-editor-status').textContent.includes('Test portal rejection')`, 'publish failure is shown beside the action')
  assert.equal(await evaluate(`document.querySelector('input[maxlength="100"]').value`), 'Public stone sample')
  assert.deepEqual(await evaluate('window.publishAttempts'), [attempt, attempt])
  await click('Publish to catalogue')
  await wait(`window.materialCatalogueRefreshed && document.querySelector('.material-editor-status').textContent.includes('Published Public stone sample to Catalogue / Samples / Stone.')`, 'publish retry confirms the saved path and refreshes the catalogue')
  await evaluate(`localStorage.removeItem('houseDesignerAssetPortalToken')`)
  // Exercise the designer's two entry points without writing to the developer's catalogue.
  const bundled = JSON.parse(await readFile(new URL('../../src/materials/catalog/dulux-timeless-matt.json', import.meta.url), 'utf8'))
  const { identifier } = await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    const originalFetch = window.fetch.bind(window);
    const materialCatalogue = { folders: ['Test finishes'], entries: {} };
    window.fetch = (input, options) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path === '/api/portal/catalog') return Promise.resolve(Response.json({ manufacturers: [], materialCatalogue }));
      if (path === '/api/portal/material-catalogue' && options?.method === 'PATCH') {
        const token = options.headers.get('authorization');
        if (window.expiredFolderSession && token === 'Bearer test-admin') return Promise.resolve(Response.json({ error: 'Not signed in' }, { status: 401 }));
        if (!['Bearer test-admin', 'Bearer renewed-admin'].includes(token)) return Promise.resolve(new Response(null, { status: 403 }));
        const change = JSON.parse(options.body);
        if (change.action === 'create-folder') {
          materialCatalogue.folders.push(change.path);
          window.createdCatalogueFolder = change.path;
          return Promise.resolve(Response.json({ materialCatalogue }));
        }
        if (change.action === 'delete-folder') {
          materialCatalogue.folders = materialCatalogue.folders.filter(folder => folder !== change.path);
          window.lastCatalogueChange = change;
          return Promise.resolve(Response.json({ materialCatalogue }));
        }
        const entry = materialCatalogue.entries[change.id] ??= {};
        if (change.action === 'move-material') entry.folder = change.folder;
        else if (change.action === 'set-removed') entry.removed = change.removed;
        window.lastCatalogueChange = change;
        return Promise.resolve(Response.json({ materialCatalogue }));
      }
      if (path === '/api/portal/login') return Promise.resolve(Response.json({ token: 'renewed-admin', user: { role: 'admin' }, manufacturer: null }));
      if (path === '/api/portal/session') return Promise.resolve(window.portalRestarted || (window.expiredFolderSession && options.headers.get('authorization') === 'Bearer test-admin')
        ? Response.json({ error: 'Not signed in' }, { status: 401 }) : Response.json({ user: { role: 'admin' }, manufacturer: null }));
      if (path.startsWith('/api/portal/materials/') && options?.method === 'PATCH') {
        window.editedMaterialId = decodeURIComponent(path.split('/').pop());
        const material = ${JSON.stringify(bundled)};
        material.pbr.roughness = Number(options.body.get('pbrRoughness'));
        return new Promise(resolve => { window.completeMaterialSave = () => resolve(Response.json({ material })); });
      }
      return originalFetch(input, options);
    };` })
  await call('Page.navigate', { url: process.env.MATERIAL_EDITOR_APP_URL ?? origin + '/' })
  const projectMenu = 'button[aria-label="Project menu"]'
  const materialRow = `button[data-material-id="${bundled.id}"]`
  await wait(`!!document.querySelector('${projectMenu}')`, 'designer ready')
  await evaluate(`document.querySelector('${projectMenu}').click()`)
  assert.equal(await evaluate(`[...document.querySelectorAll('.project-menu-dropdown button')].some(button => button.textContent.trim() === 'Assets')`), false)
  await click('Catalogue admin sign-in')
  await wait(`!!document.querySelector('.portal-account-dialog[open]')`, 'catalogue administrator sign-in')
  assert.equal(await evaluate(`/manufacturer|create account/i.test(document.querySelector('.portal-account-dialog').textContent)`), false)
  await evaluate(`document.querySelector('.portal-account-dialog header button').click()`)
  await evaluate(`document.querySelector('${projectMenu}').click()`)
  await click('Material browser')
  await setInput('input[aria-label="Search materials"]', bundled.productName)
  await evaluate(`document.querySelector('${materialRow}').click()`)
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Roughness"]').matches(':disabled')`), true)
  assert.equal(await evaluate(`document.querySelector('.material-save').textContent`), 'Save as my copy')
  const rowAction = label => `document.querySelector('${materialRow}').parentElement.querySelector('button[aria-label="${label} ${bundled.productName}"]')`
  for (const action of ['Edit', 'Remove']) assert.equal(await evaluate(`!!(${rowAction(action)})`), false)
  assert.equal(await evaluate(`!!document.querySelector('button[aria-label^="New material in Catalogue"]')`), false)
  assert.equal(await evaluate(`document.querySelector('${materialRow}').draggable`), false)
  await evaluate(`localStorage.setItem('houseDesignerAssetPortalToken', 'test-admin'); window.dispatchEvent(new StorageEvent('storage', { key: 'houseDesignerAssetPortalToken' }))`)
  await wait(`!!(${rowAction('Edit')}) && document.querySelector('${materialRow}').draggable`, 'admin row actions enabled')
  await evaluate(`{window.rowTransfer = new DataTransfer(); document.querySelector('${materialRow}').dispatchEvent(new DragEvent('dragstart', {dataTransfer:rowTransfer,bubbles:true}))}`)
  await wait(`!!document.querySelector('[data-catalogue-folder="Test finishes"]')`, 'filtered drag reveals destination folders')
  await evaluate(`document.querySelector('[data-folder-path="Paint"]').dispatchEvent(new DragEvent('drop', {dataTransfer:rowTransfer,bubbles:true}))`)
  assert.equal(await evaluate('window.lastCatalogueChange'), undefined)
  await evaluate(`document.querySelector('[data-catalogue-folder="Test finishes"]').dispatchEvent(new DragEvent('drop', {dataTransfer:rowTransfer,bubbles:true}))`)
  await wait(`!!document.querySelector('[data-catalogue-folder="Test finishes"]')?.parentElement.querySelector('${materialRow}')`, 'admin drag saves the new public folder')
  await evaluate(`(${rowAction('Remove')}).click()`)
  await wait(`document.querySelector('dialog.editor-dialog[open] h2')?.textContent === ${JSON.stringify(`Remove ${bundled.productName}?`)}`, 'material removal confirmation')
  await click('Cancel')
  assert.equal(await evaluate('window.lastCatalogueChange.action'), 'move-material')
  await evaluate(`(${rowAction('Remove')}).click()`)
  await click('Remove from catalogue')
  await wait(`!document.querySelector('${materialRow}')`, 'confirmed removal hides the material')
  await evaluate(`Array.from(document.querySelectorAll('label')).find(l => l.textContent.trim() === 'Show removed materials').querySelector('input').click()`)
  await evaluate(`(${rowAction('Restore')}).click()`)
  await wait(`window.lastCatalogueChange.removed === false && !!(${rowAction('Edit')})`, 'restored material can be edited')
  await evaluate(`(${rowAction('Edit')}).click()`)
  await wait(`document.querySelector('[role="dialog"][aria-label="Material browser"] ${materialRow}')?.getAttribute('aria-pressed') === 'true'`, 'same public material selected')
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Search materials"]').value`), bundled.productName)
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Roughness"]').matches(':disabled')`), false)
  const revert = `document.querySelector('.material-editor-actions .material-save').previousElementSibling`
  assert.equal(await evaluate(`${revert}.textContent`), 'Revert')
  assert.equal(await evaluate(`${revert}.disabled`), true)
  await setInput('input[maxlength="100"]', 'Unsaved material name')
  await setInput('input[aria-label="Roughness"]', '.22')
  await evaluate(`{const select = [...document.querySelectorAll('.material-editor-inspector label')].find(l => l.textContent.startsWith('Brand')).querySelector('select'); select.value = ''; select.dispatchEvent(new Event('change', { bubbles: true }))}`)
  await click('Revert')
  assert.equal(await evaluate(`document.querySelector('input[maxlength="100"]').value`), bundled.productName)
  assert.equal(await evaluate(`Number(document.querySelector('input[aria-label="Roughness"]').value)`), bundled.pbr.roughness)
  assert.equal(await evaluate(`[...document.querySelectorAll('.material-editor-inspector label')].some(l => l.textContent === 'New brand')`), false)
  assert.equal(await evaluate('window.editedMaterialId'), undefined)
  await setInput('input[aria-label="Roughness"]', '.37')
  await click('Save changes')
  const saveButton = "document.querySelector('.material-editor-actions .material-save')"
  await wait(`typeof window.completeMaterialSave === 'function'`, 'catalogue save in progress')
  const saveCentre = await evaluate(`(() => {
    ${saveButton}.scrollIntoView({ block: 'nearest' })
    const r = ${saveButton}.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })()`)
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...saveCentre })
  assert.equal(await evaluate(`${saveButton}.matches(':hover')`), true)
  assert.equal(await evaluate(`getComputedStyle(${saveButton}).cursor`), 'wait')
  await evaluate('window.completeMaterialSave()')
  await wait(`${savedIndicator}?.textContent.trim() === '✓ Saved'`, 'public edit saved')
  assert.equal(await evaluate(`!!document.querySelector('.material-editor-actions button')`), false)
  assert.equal(await evaluate(`document.querySelector('.material-editor-status').textContent`), '')
  assert.equal(await evaluate('window.editedMaterialId'), bundled.id)
  await setInput('input[aria-label="Roughness"]', '.51')
  assert.equal(await evaluate(`${saveButton}.disabled`), false)
  await click('Revert')
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Roughness"]').value`), '0.37')
  assert.equal(await evaluate(`${revert}.disabled`), true)
  await setInput('input[aria-label="Search materials"]', '')
  await setInput('input[aria-label="Roughness"]', '.28')
  await newMaterialIn('My materials')
  await click('Keep editing')
  assert.equal(await evaluate(`document.querySelector('.material-editor-actions .material-save').textContent`), 'Save changes')
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Roughness"]').value`), '0.28')
  await newMaterialIn('My materials')
  await click('Discard changes')
  assert.equal(await evaluate(`document.querySelector('.material-editor-actions .material-save').textContent`), 'Save')
  await click('Back to designer')
  await evaluate(`document.querySelector('${projectMenu}').click()`)
  assert.equal(await evaluate(`[...document.querySelectorAll('.project-menu-dropdown button')].some(b => b.textContent.trim() === 'Public Materials')`), false)
  await click('Material browser')
  await setInput('input[aria-label="Search materials"]', bundled.productName)
  await evaluate(`(${rowAction('Edit')}).click()`)
  assert.equal(await evaluate(`document.querySelector('input[aria-label="Roughness"]:enabled').value`), '0.37')
  await evaluate(`document.querySelector('button[aria-label="Folder: Catalogue"]').click(); window.expiredFolderSession=true`)
  await click('+ New folder')
  await setInput('.material-folder-create input', 'Ground')
  await click('Create folder')
  await wait(`!localStorage.getItem('houseDesignerAssetPortalToken') && document.querySelector('.material-folder-create button[type="submit"]').disabled`, 'rejected folder request clears the shared catalogue sign-in')
  await click('Sign in again')
  await setInput('.portal-account-dialog input[name="email"]', 'admin@example.invalid')
  await setInput('.portal-account-dialog input[name="password"]', 'test-password')
  await click('Sign in')
  await wait(`!document.querySelector('.portal-account-dialog') && !document.querySelector('.material-folder-create button[type="submit"]').disabled`, 'folder creation is available after signing back in')
  assert.equal(await evaluate(`document.querySelector('.material-folder-create input').value`), 'Ground')
  await click('Create folder')
  await wait(`window.createdCatalogueFolder === 'Ground'`, 'catalogue folder created with the renewed session')
  await setInput('input[aria-label="Search materials"]', '')
  await wait(`!!document.querySelector('button[aria-label="Folder: Catalogue/Ground"]')`, 'new folder is selectable')
  await evaluate(`document.querySelector('button[aria-label="Folder: Catalogue/Ground"]').click()`)
  await click('Delete folder')
  await wait(`document.querySelector('dialog.editor-dialog[open] h2')?.textContent === 'Delete Ground?'`, 'folder deletion confirmation')
  await click('Cancel')
  assert.ok(await evaluate(`!!document.querySelector('button[aria-label="Folder: Catalogue/Ground"]')`))
  await click('Delete folder')
  await evaluate(`document.querySelector('dialog.editor-dialog[open] button[type="submit"]').click()`)
  await wait(`window.lastCatalogueChange?.action === 'delete-folder' && !document.querySelector('button[aria-label="Folder: Catalogue/Ground"]')`, 'confirmed deletion removes the empty folder')
  await click('Back to designer')
  await evaluate(`window.portalRestarted=true; document.querySelector('${projectMenu}').click()`)
  await click('Catalogue account')
  await wait(`!!document.querySelector('.portal-account-dialog input[name="password"]') && !localStorage.getItem('houseDesignerAssetPortalToken')`, 'opening the account rechecks the session after a portal restart')
  await call('Page.removeScriptToEvaluateOnNewDocument', { identifier })
  await evaluate(`localStorage.removeItem('houseDesignerAssetPortalToken')`)
  if (process.env.MATERIAL_EDITOR_APP_URL) {
    const project = { activeFloorId: 'local-material-floor', wallKind: 'external',
      floors: [{ id: 'local-material-floor', name: 'Floor 0', elevation: 0, roomHeight: 2.7,
        slabThickness: .2, walls: [{ id: 'local-material-wall', kind: 'external',
          start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness: .3, height: 2.7 }],
        models: [], roofs: [], rooms: [] }],
      surfaceAssignments: [{ id: 'local-material-assignment', materialId: saved.id,
        target: { type: 'wall-face', wallId: 'local-material-wall', side: 1 } }],
      materialDefinitions: [saved] }
    await call('Storage.clearDataForOrigin', { origin: new URL(process.env.MATERIAL_EDITOR_APP_URL).origin, storageTypes: 'indexeddb' })
    await call('Page.navigate', { url: process.env.MATERIAL_EDITOR_APP_URL })
    await wait(`!!document.querySelector('button[aria-label="Project menu"]')`, 'production designer ready')
    await evaluate(`${projectFileInputFixtureSource}window.projectFileFixture=async()=>[{getFile:async()=>new File([${JSON.stringify(JSON.stringify(project))}],'material-house.json',{type:'application/json'})}];${projectDownloadFixtureSource}window.projectDownloadFixture=async()=>({createWritable:async()=>({write:async text=>{window.savedHouseText=text},close:async()=>{}})});window.confirm=()=>true`)
    await evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
    await click('Open from device...')
    await wait(`document.title.includes('material-house')||!!document.querySelector('.project-menu-dropdown')===false`, 'portable house load submitted')
    await pause(700)
    await evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
    await click('Material browser')
    await wait(`!!document.querySelector('.material-editor')&&!!document.querySelector('.material-library-list')`, 'material editor opens directly from production app')
    await openFolder('Paint')
    await evaluate(`document.querySelector('.material-library-list button[data-material-id="${saved.id}"]').click()`)
    await wait(`document.querySelector('input[maxlength="100"]').value==='Local brick sample'`, 'embedded house material available without login')
    await click('Back to designer')
    await evaluate(`document.querySelector('button[aria-label="Materials"]').click()`)
    await wait(`!!document.querySelector('.materials-flyout .material-tree')`, '3D material picker uses the hierarchy')
    await setInput('.materials-flyout input[type="search"]', 'Local brick sample')
    await wait(`!!document.querySelector('.materials-flyout button[data-material-id="${saved.id}"]')`, 'personal material appears under its folder in the surface picker')
    await evaluate(`document.querySelector('.materials-flyout button[data-material-id="${saved.id}"]').click()`)
    assert.ok(await evaluate(`document.querySelector('.materials-flyout .material-tree').textContent.includes('Paint')`))
    await writeFile(join(cache, 'material-picker-folders.png'), Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
    await evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
    await click('Download copy')
    await wait(`!!window.savedHouseText`, 'production house saved')
    const roundTrip = JSON.parse(await evaluate('window.savedHouseText'))
    assert.deepEqual(roundTrip.materialDefinitions, [saved], 'the real app save path embeds the used local material and image data')
    await writeFile(join(cache, 'material-editor-house.json'), JSON.stringify(roundTrip, null, 2))
    const alternate = structuredClone(project)
    alternate.materialDefinitions[0].productName = 'Alternate material revision'
    alternate.materialDefinitions[0].pbr.roughness = .2
    await evaluate(`window.savedHouseText='';${projectFileInputFixtureSource}window.projectFileFixture=async()=>[{getFile:async()=>new File([${JSON.stringify(JSON.stringify(alternate))}],'alternate-house.json',{type:'application/json'})}]`)
    await evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
    await click('Open from device...'); await pause(700)
    await evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
    await click('Download copy'); await wait(`!!window.savedHouseText`, 'alternate revision saved')
    assert.equal(JSON.parse(await evaluate('window.savedHouseText')).materialDefinitions[0].pbr.roughness, .2)
    await evaluate(`window.savedHouseText='';document.querySelector('button[aria-label="Undo"]').click()`)
    await pause(300)
    await evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
    await click('Download copy'); await wait(`!!window.savedHouseText`, 'undo restores the earlier material values')
    assert.deepEqual(JSON.parse(await evaluate('window.savedHouseText')).materialDefinitions, [saved])
    console.log('PASS: Production app menu, portable house load, local material registration and house save round-trip.')
  }
  assert.deepEqual(errors, [])
  console.log('PASS: Material folders, device files, portable house definitions, live previews and publishing to the selected catalogue folder.')
} finally { ws?.close(); child.kill() }
