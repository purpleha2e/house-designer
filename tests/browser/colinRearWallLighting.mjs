import assert from 'node:assert/strict'
import sharp from 'sharp'
import { lightingBrowser, waitForVoxelExposure } from './lightingHarness.mjs'

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5182'
const width = 864, height = 576
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
async function openScene(materials = false) {
  const url = origin + '/tests/browser/roofWallRegression.html?colin&lightingModel=vxgi'
  await browser.call('Page.navigate', { url: materials ? url + '&materials' : url })
  await browser.wait('!!window.roofWallScene?.()')
  await browser.evaluate(`document.head.append(Object.assign(document.createElement('style'), {
    textContent: '#root,.editor-pane{height:100vh}'
  }))`)
  await browser.wait('roofWallScene().scene.userData.vxgiViewport?.frames > 0')
  await browser.evaluate('updateRegressionSunPosition({ azimuth: 2.804917834, elevation: .660627852, strength: 1 })')
}
try {
  await browser.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await openScene()
  await browser.evaluate(`(() => {
    const s = roofWallScene()
    s.camera.position.set(4.206563, 1.582911, 2.114555)
    s.camera.quaternion.set(-.022498704, .950453024, .070842714, .301851235)
    s.camera.updateMatrixWorld()
    s.invalidate()
  })()`)
  await waitForVoxelExposure(browser)
  const { data } = await browser.call('Page.captureScreenshot', { format: 'png' })
  // Use the untextured fixture so a mortar joint cannot mask a lighting change.
  const pixels = await sharp(Buffer.from(data, 'base64')).greyscale().raw().toBuffer()
  function mean(x, y, halfHeight) {
    let sum = 0
    for (let j = -halfHeight; j <= halfHeight; j++) {
      for (let i = -3; i <= 3; i++) sum += pixels[(y + j) * width + x + i]
    }
    return sum / (7 * (2 * halfHeight + 1))
  }
  const wallReturn = mean(346, 184, 3), adjacentWall = mean(406, 179, 3)
  const base = mean(695, 418, 1), aboveBase = mean(695, 409, 1)
  assert.ok(wallReturn < adjacentWall + 25, `Sunlit exterior bleeds onto the return (${wallReturn} vs ${adjacentWall})`)
  assert.ok(base > aboveBase * .9, `Dark band along the exterior ground line (${base} vs ${aboveBase})`)
  console.log({ wallReturn, adjacentWall, base, aboveBase })

  await browser.call('Emulation.setDeviceMetricsOverride', { width:720, height:600, deviceScaleFactor:1, mobile:false })
  async function exteriorView(position, target) {
    await browser.evaluate(`(() => {
      const s = roofWallScene()
      window.startFrame = s.scene.userData.vxgiViewport.frames
      s.camera.position.fromArray(${JSON.stringify(position)})
      s.camera.lookAt(...${JSON.stringify(target)})
      s.camera.updateMatrixWorld()
      s.invalidate()
    })()`)
    await browser.wait('roofWallScene().scene.userData.vxgiViewport.frames > startFrame + 3')
    await waitForVoxelExposure(browser)
    const shot = await browser.call('Page.captureScreenshot', {format:'png'})
    const image = await sharp(Buffer.from(shot.data,'base64')).greyscale().raw().toBuffer()
    return (x,y) => {
      let sum = 0
      for (let j=-1; j<=1; j++) for (let i=-1; i<=1; i++) sum += image[(y+j)*720+x+i]
      return sum/9
    }
  }
  const rear = await exteriorView([10,1.75,-4.8], [6.67,1,-1.03])
  assert.ok(rear(289,461) > .85 * rear(304,468), 'The soil should retain skylight beside the extension')
  const entry = await exteriorView([11.5,3.65,2.65], [8.23,1.65,5.95])
  assert.ok(entry(349,320) > .80 * entry(345,320), 'The recessed doorway should retain skylight along its brick corner')
  assert.ok(entry(519,214) > .85 * entry(517,195), 'The roof intersection should retain skylight on the brick above it')

  // The saved finishes reproduce the bright wall head. This variant uses
  // the material catalogue provided by the local asset portal.
  if (process.argv.includes('--materials')) {
    await openScene(true)
    const room = await exteriorView([3.8,1.5,2.7], [.35,1.55,7.9])
    for (const [x,y] of [[375,222], [346,226]]) {
      const head = room(x,y), below = room(x,260)
      assert.ok(head <= below+6 && head > below*.8, `Wall head at x=${x}: ${head} vs ${below}`)
    }
  }
} finally { browser.close() }
