import assert from 'node:assert/strict'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5182'
const browser = await lightingBrowser({ browserFlags:['--enable-unsafe-webgpu'] })
try {
  const { call, evaluate, wait } = browser
  await call('Emulation.setDeviceMetricsOverride', { width:1084, height:725, deviceScaleFactor:1, mobile:false })
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}
    window.projectFileFixture = async () => [{
      getFile: async () => new File([await (await fetch('/springfield_15.json')).blob()], 'springfield_15.json')
    }]` })
  await call('Page.navigate', { url:origin + '/tests/browser/editorRegression.html' })
  await wait(`!!window.perfScene?.() && !!document.querySelector('[aria-label="Project menu"]')`)
  await evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Open from device...').click()`)
  await wait(`(() => {
    [...document.querySelectorAll('dialog button')].find(b => /discard changes and open/i.test(b.textContent))?.click()
    return document.body.textContent.includes('springfield_15 /') && perfScene()?.scene.userData.progressiveStartup?.phase === 'full'
  })()`)
  await evaluate(`
    document.querySelector('.editor-grid').style.gridTemplateColumns = '38px 8px minmax(360px,1fr)'
    document.querySelector('[aria-label="3D view menu"]').click()
  `)
  await wait(`!!document.querySelector('[aria-label="Lighting mode"]')`)
  await evaluate(`(() => {
    const mode = document.querySelector('[aria-label="Lighting mode"]')
    mode.value = 'vxgi'
    mode.dispatchEvent(new Event('change', { bubbles:true }))
    document.querySelector('[aria-label="3D view menu"]').click()
    const { camera, invalidate } = perfScene()
    camera.position.set(8.58, 1.42, 3.27)
    camera.lookAt(6.5, .48, 2.27)
    camera.updateMatrixWorld()
    invalidate()
  })()`)
  await wait(`perfScene()?.scene.userData.vxgiViewport?.frames >= 20 &&
    !document.querySelector('canvas[aria-label="VXGI preview"]')?.hidden`)
  const { data } = await call('Page.captureScreenshot', { format:'png' })
  const { data:pixels, info } = await sharp(Buffer.from(data, 'base64')).greyscale().raw().toBuffer({ resolveWithObject:true })
  const brightness = (x, y) => {
    let sum = 0
    for (let dy = -2; dy <= 2; dy++) for (let dx = -1; dx <= 1; dx++) {
      sum += pixels[(y + dy) * info.width + x + dx]
    }
    return sum / 15
  }

  const nearRail = brightness(1058, 500)
  const farRail = brightness(525, 263)
  const mullion = brightness(1058, 434)
  const jamb = brightness(806, 563)
  const sofa = brightness(265, 517)
  console.log('Springfield door and sofa bases', { nearRail, farRail, mullion, jamb, sofa })
  assert.ok(farRail > 150, 'The far door should keep its daylight')
  assert.ok(nearRail > .8 * farRail, 'The near door should receive comparable daylight at its base')
  assert.ok(mullion > .65 * brightness(1058, 410), 'The mullion should receive light below the former cutoff')
  assert.ok(jamb > .65 * brightness(806, 535), 'The opening reveal should stay lit down to the threshold')
  assert.ok(sofa > .45 * brightness(265, 493), 'The sofa fabric should stay lit down to its base')
} finally { browser.close() }
