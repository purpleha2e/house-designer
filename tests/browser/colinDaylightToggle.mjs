import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { lightingBrowser, waitForVoxelExposure } from './lightingHarness.mjs'

const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
try {
  await browser.call('Emulation.setDeviceMetricsOverride', { width: 760, height: 560, deviceScaleFactor: 1, mobile: false })
  const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5182'
  await browser.call('Page.navigate', { url: origin + '/tests/browser/roofWallRegression.html?colin&lightingModel=vxgi&lightingView=custom' })
  await browser.wait('!!window.roofWallScene?.()')
  await browser.evaluate(`document.head.append(Object.assign(document.createElement('style'), {textContent:'#root,.editor-pane{height:100vh}'}))`)
  await browser.wait('roofWallScene().scene.userData.vxgiViewport?.frames > 0')
  await browser.evaluate(`(() => {
    const s = roofWallScene()
    // Face the white, divided kitchen window above the sink.
    s.camera.position.set(3.4,1.4,12.42)
    s.camera.lookAt(6.37,1.4,12.42)
    s.camera.updateMatrixWorld()
    window.startFrame = s.scene.userData.vxgiViewport.frames
    s.invalidate()
  })()`)
  const sample = async name => {
    await browser.wait('roofWallScene().scene.userData.vxgiViewport.frames >= startFrame + 12')
    if (name === 'adapted') await waitForVoxelExposure(browser)
    const { data } = await browser.call('Page.captureScreenshot', { format: 'png' })
    const png = Buffer.from(data, 'base64')
    if (process.env.COLIN_CAPTURE_DIR) await writeFile(process.env.COLIN_CAPTURE_DIR + '/' + name + '.png', png)
    const pixels = await sharp(png).greyscale().raw().toBuffer()
    const mean = (x,y) => {
      let sum = 0
      for (let j=-1;j<=1;j++) for (let i=-1;i<=1;i++) sum += pixels[(y+j)*760+x+i]
      return sum/9
    }
    return { glass: mean(420,280), wall: mean(215,260), frame: mean(380,280) }
  }
  const toggle = async label => {
    await browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
    await browser.wait(`!!document.querySelector('[aria-label="${label}"]')`)
    await browser.evaluate(`document.querySelector('[aria-label="${label}"]').click();document.querySelector('[aria-label="3D view menu"]').click();window.startFrame=roofWallScene().scene.userData.vxgiViewport.frames`)
  }
  const day = await sample('day')
  await toggle('Daylight')
  const night = await sample('night')
  await toggle('Daylight')
  const restored = await sample('restored')
  await toggle('Adapt exposure to room')
  const adapted = await sample('adapted')
  await toggle('Daylight')
  const adaptedNight = await sample('adapted-night')
  await toggle('Daylight')
  const adaptedDay = await sample('adapted-day')
  await toggle('Adapt exposure to room')
  const manual = await sample('manual')
  console.log({ day, night, restored, adapted, manual })
  assert.ok(restored.glass > night.glass + 60)
  assert.ok(Math.abs(restored.glass - day.glass) < 8)
  assert.ok(restored.frame > night.frame + 12 && restored.wall > night.wall + 12)
  assert.ok(adapted.wall > manual.wall + 8, 'VXGI room exposure should lift the dim interior')
  assert.ok(adaptedDay.glass > adaptedNight.glass + 60 && adaptedDay.frame > adaptedNight.frame + 30,
    'The sky and kitchen frame should respond to daylight with room adaptation enabled')
  assert.ok(Math.abs(manual.wall - day.wall) < 4)

  await browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
  const control = `document.querySelector('[aria-label="Adapt exposure to room"]')`
  const models = `document.querySelector('[aria-label="Lighting mode"]')`
  await browser.wait(`!!${control}`)
  await browser.evaluate(`${control}.click()`)
  for (const mode of await browser.evaluate(`Array.from(${models}.options, option => option.value)`)) {
    await browser.evaluate(`(() => {
      const select = ${models}
      select.value = ${JSON.stringify(mode)}
      select.dispatchEvent(new Event('change', {bubbles:true}))
    })()`)
    await browser.wait(`${models}?.value === ${JSON.stringify(mode)} && ${control}?.checked && !${control}.matches(':disabled')`)
  }
} finally { browser.close() }
