import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const project = process.argv[2] ?? 'montys_room.json'
const origin = process.env.RAY_PREVIEW_ORIGIN ?? 'http://127.0.0.1:5196'
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
const status = 'window.perfScene?.()?.scene.userData.pathPreview'
const stats = () => browser.evaluate(status)
async function waitFor(condition, timeout = 120000) {
  const start = Date.now()
  while (!await browser.evaluate(condition)) {
    const state = await stats()
    if (state?.error || Date.now() - start > timeout) throw Error(JSON.stringify({ condition, state, errors: browser.errors.slice(-3) }))
    await new Promise(resolve => setTimeout(resolve, 200))
  }
}
async function benchmarkProject() {
  await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}
    window.projectFileFixture=async()=>[{getFile:async()=>new File([await (await fetch(${JSON.stringify('/' + project)})).text()],${JSON.stringify(project)})}]` })
  await browser.call('Page.navigate', { url: origin + '/tests/browser/editorRegression.html' })
  await waitFor('!!window.perfScene?.() && !!document.querySelector(\'[aria-label="Project menu"]\')')
  await browser.evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Open from device...').click()`)
  await waitFor(`(() => {
    [...document.querySelectorAll('dialog button')].find(b=>/discard changes and open/i.test(b.textContent))?.click()
    return document.body.textContent.includes(${JSON.stringify(project.replace('.json', '') + ' /')}) &&
      perfScene()?.scene.userData.progressiveStartup?.phase === 'full'
  })()`)
  const choose = async value => browser.evaluate(`(() => {
    const s=document.querySelector('[aria-label="Lighting mode"]')
    s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  const menu = () => browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
  await menu()
  if (project === 'springfield_15.json') await browser.evaluate(`(() => {
    const {camera,invalidate}=perfScene()
    camera.position.set(9.45,1.4,4.05); camera.lookAt(5.1,1.3,3.65); camera.updateMatrixWorld(); invalidate()
  })()`)
  const started = Date.now()
  await choose('path')
  await menu()
  await waitFor(`document.querySelector('[aria-label="Path-traced preview"]')?.hidden === false && ${status}?.samples > 0`)
  const firstSampleMs = Date.now() - started
  console.log('First path-traced sample', firstSampleMs, await stats())
  await waitFor(`${status}?.stage === 'complete'`, 240000)
  const finishedMs = Date.now() - started
  const rect = await browser.evaluate(`document.querySelector('[aria-label="Path-traced preview"]').getBoundingClientRect().toJSON()`)
  const directory = 'tmp/ray-preview'
  mkdirSync(directory,{ recursive:true })
  async function capture(suffix = '') {
    const { data } = await browser.call('Page.captureScreenshot', { format:'png', clip:{ x:rect.x, y:rect.y, width:rect.width, height:rect.height, scale:1 } })
    const png = Buffer.from(data,'base64')
    writeFileSync(`${directory}/${project.replace('.json',suffix + '.png')}`, png)
    return png
  }
  const screenshot = await capture()
  if (project === 'springfield_15.json') {
    // This framing shows the unlit television and its wall. A single invalid
    // sample used to bloom into white spots covering hundreds of pixels.
    const { data, info } = await sharp(screenshot).removeAlpha().raw().toBuffer({ resolveWithObject:true })
    let hotPixels = 0
    for (let y = Math.round(info.height * .36); y < info.height * .62; y++) {
      for (let x = Math.round(info.width * .08); x < info.width * .72; x++) {
        const i = (y * info.width + x) * info.channels
        if (Math.min(data[i], data[i+1], data[i+2]) > 235) hotPixels++
      }
    }
    assert.ok(hotPixels < 5, `Bright specks on the dark living-room wall: ${hotPixels}`)
  }
  const before = await stats()
  assert.equal(before.denoiseError, undefined)
  await menu()
  const switched = Date.now()
  await browser.evaluate(`document.querySelector('[aria-label="Room lights"]').click()`)
  await waitFor(`${status}.lightUpdates > ${before.lightUpdates}`)
  await waitFor(`${status}.samples > 0`)
  const switchFirstSampleMs = Date.now() - switched
  await waitFor(`${status}?.stage === 'complete' && ${status}.completedFrames > ${before.completedFrames}`, 180000)
  const switchToFinishedMs = Date.now() - switched
  assert.equal((await stats()).builds, before.builds, 'Light switch rebuilt geometry')
  await menu()
  await capture('-switched')
  await menu()
  if (process.argv.includes('--compare')) {
    const prior = await stats()
    await browser.evaluate(`document.querySelector('[aria-label="Daylight"]').click()`)
    await waitFor(`${status}.completedFrames > ${prior.completedFrames}`)
    await menu()
    await capture('-daylight-toggled')
    await menu()
  }
  await choose('design')
  await waitFor(`!${status} && !document.querySelector('[aria-label="Path-traced preview"]')`)
  const report = { project, firstSampleMs, finishedMs, switchFirstSampleMs, switchToFinishedMs, ...before }
  writeFileSync(`${directory}/${project.replace('.json','-timing.json')}`, JSON.stringify(report,null,2))
  console.log(report)
}
async function verifyProduction(live = false) {
  await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.showOpenFilePicker = undefined
    const click = HTMLInputElement.prototype.click
    HTMLInputElement.prototype.click = function () {
      if (this.type === 'file') window.renderProjectInput = this
      else click.call(this)
    }` })
  await browser.call('Page.navigate', { url: process.env.RAY_PREVIEW_ORIGIN ?? 'http://127.0.0.1:5197' })
  await waitFor(`!!document.querySelector('[aria-label="Project menu"]')`)
  await browser.evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Open from device...').click()`)
  await waitFor('!!window.renderProjectInput')
  const input = await browser.call('Runtime.evaluate', { expression:'renderProjectInput' })
  await browser.call('DOM.setFileInputFiles', { objectId:input.result.objectId, files:[resolve('montys_room.json')] })
  await waitFor(`(() => {
    [...document.querySelectorAll('dialog button')].find(b=>/discard changes and open/i.test(b.textContent))?.click()
    return document.body.textContent.includes('montys_room /')
  })()`)
  await browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
  if (live) {
    await browser.evaluate(`const m=document.querySelector('[aria-label="Lighting mode"]');m.value='live';m.dispatchEvent(new Event('change',{bubbles:true}))`)
    await waitFor(`document.querySelector('canvas[aria-label="Real-time lighting"]')?.hidden===false`)
    console.log('Production editor rendered Monty’s Room with real-time lighting')
    return
  }
  await browser.evaluate(`(() => {const mode=document.querySelector('[aria-label="Lighting mode"]');mode.value='path';mode.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await waitFor(`/complete|unavailable/.test(document.querySelector('[aria-label="Lighting preview progress"]')?.textContent ?? '')`)
  assert.equal(await browser.evaluate(`document.querySelector('[aria-label="Lighting preview progress"]').textContent`), 'Path tracing complete')
  assert.equal(await browser.evaluate(`document.querySelector('[aria-label="Path-traced preview"]').hidden`), false)
  console.log('Production editor loaded and denoised Monty’s Room')
}
try {
  if (project === '--production' || project === '--live-production') await verifyProduction(project === '--live-production')
  else if (project !== '--edits') await benchmarkProject()
  if (project === 'montys_room.json' || project === '--edits') {
    // Exercise the same controlled ThreeDView props that receive edits from
    // the floor plan, including React reconciliation and selection handles.
    await browser.call('Page.navigate', { url: origin + '/tests/browser/roofWallRegression.html?lighting-startup&bed-gi&lightingModel=path' })
    const result = 'window.roofWallScene?.()?.scene.userData.pathPreview'
    await browser.wait(`${result}?.error || ${result}?.samples > 0`)
    const initial = await browser.evaluate(result)
    assert.equal(initial.error, '')
    await browser.evaluate(`updateRegressionFloors(floors=>floors.map(floor=>({...floor, models:floor.models.map(m=>
      m.id==='gi-bed'?{...m,position:{...m.position,x:m.position.x+.4}}:m)})))`)
    await browser.wait(`${result}?.error || ${result}.transformUpdates > 0 || ${result}.builds > ${initial.builds}`, 30000)
    const moved = await browser.evaluate(result)
    assert.equal(moved.error, '')
    assert.equal(moved.builds, initial.builds, 'Furniture edit should reuse the house geometry ' + JSON.stringify(moved.geometryChanges))
    assert.ok(moved.transformUpdates > 0)
    await browser.evaluate(`updateRegressionSunPosition(sun=>({...sun,azimuth:sun.azimuth+.4}))`)
    await browser.wait(`${result}.lightUpdates > ${moved.lightUpdates}`)
    await browser.evaluate(`updateRegressionFloors(floors=>floors.map(floor=>({...floor,models:floor.models.map(m=>
      m.id==='startup-light'?{...m,lightEnabled:false}:m)})))`)
    await browser.wait(`${result}.lightUpdates > ${moved.lightUpdates+1}`)
    assert.equal((await browser.evaluate(result)).builds, initial.builds)
    await browser.evaluate(`updateRegressionFloors(floors=>floors.map(floor=>({...floor,models:floor.models.map(m=>
      m.id==='startup-light'?{...m,lightEnabled:true,lightDiameter:.12}:m)})))`)
    await browser.wait(`${result}.lightUpdates > ${moved.lightUpdates+2}`)
    assert.equal((await browser.evaluate(result)).builds, initial.builds)
    await browser.evaluate(`updateRegressionFloors(floors=>floors.map(floor=>({...floor,walls:[...floor.walls,
      {...floor.walls[0],id:'preview-partition',kind:'internal',start:{x:4,y:0},end:{x:4,y:4}}]})))`)
    await browser.wait(`${result}.builds > ${initial.builds} && ${result}.stage === 'complete'`, 120000)
    console.log('Editor furniture, sunlight, fixture and partition-wall edits passed')
  }
} finally { browser.close() }
