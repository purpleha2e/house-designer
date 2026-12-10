import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5182'
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
try {
  await browser.call('Emulation.setDeviceMetricsOverride', { width: 760, height: 560, deviceScaleFactor: 1, mobile: false })
  for (const mode of ['vxgi', 'live']) {
    await browser.call('Page.navigate', { url: origin + '/tests/browser/roofWallRegression.html?colin&lightingModel=' + mode })
    await browser.wait('!!window.roofWallScene?.()')
    await browser.evaluate(`document.head.append(Object.assign(document.createElement('style'), {
      textContent: '#root,.editor-pane{height:100vh}'
    }))`)
    await browser.wait('roofWallScene().scene.userData.vxgiViewport?.frames >= 1')
    await browser.evaluate(`(() => {
      const s = roofWallScene()
      s.camera.position.set(.64,1.52,15.15)
      s.camera.lookAt(2.86,2.1,16.83)
      s.camera.updateMatrixWorld()
      window.cornerFrame = s.scene.userData.vxgiViewport.frames
      s.invalidate()
    })()`)
    await browser.wait('roofWallScene().scene.userData.vxgiViewport.frames >= cornerFrame + 10')
    await browser.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    const shot = await browser.call('Page.captureScreenshot', { format: 'png' })
    const image = Buffer.from(shot.data, 'base64')
    if (process.env.COLIN_CAPTURE_DIR) await writeFile(join(process.env.COLIN_CAPTURE_DIR, `colin-bay-${mode}.png`), image)
    const { data, info } = await sharp(image).greyscale().raw().toBuffer({ resolveWithObject: true })
    const mean = (x, y) => {
      let sum = 0
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += data[(y+j)*info.width+x+i]
      return sum / 9
    }
    // On each ceiling return compare the last few centimetres with the
    // ceiling just inside the room. Catch both a bright halo and a black gap.
    for (const [x, edgeY, ceilingY] of [[236,184,169], [524,231,218]]) {
      const edge = mean(x, edgeY), ceiling = mean(x, ceilingY)
      assert.ok(edge > ceiling * .5 && edge <= ceiling + 2, `${mode} ceiling at x=${x}: edge=${edge}, interior=${ceiling}`)
    }
    assert.ok(mean(620,350) > mean(524,231) + 45, 'the bay window still admits daylight')
    if (mode === 'vxgi') for (const y of [249,263,279]) {
      // Daylight increases smoothly towards the glass. Check for a local
      // paint discontinuity across the jamb throughout the shaded gradient.
      for (let x = 572; x < 587; x++) {
        const step = mean(x+1,y) - mean(x,y)
        assert.ok(Math.abs(step) < 2, `VXGI paint jumps by ${step} levels at (${x}, ${y})`)
      }
    }
    console.log(`Passed ${mode} ceiling returns in colin_house_v2.json`)
  }
} finally { browser.close() }
