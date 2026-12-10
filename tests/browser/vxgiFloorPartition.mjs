import assert from 'node:assert/strict'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5182'
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
try {
  await browser.call('Emulation.setDeviceMetricsOverride', { width: 825, height: 575, deviceScaleFactor: 1, mobile: false })
  await browser.call('Page.navigate', { url: `${origin}/tests/browser/vxgiFloorPartitionFixture.html` })
  await browser.wait('!!window.floorPartitionSamples || !!window.vxgiError')
  const error = await browser.evaluate('window.vxgiError')
  assert.ok(!error, error)
  const { behindWall, inBeam } = await browser.evaluate('floorPartitionSamples')
  const { data } = await browser.call('Page.captureScreenshot', { format: 'png' })
  const { data: pixels, info } = await sharp(Buffer.from(data, 'base64')).greyscale().raw().toBuffer({ resolveWithObject: true })
  const brightness = ([x, y]) => {
    let sum = 0
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) sum += pixels[(y + dy) * info.width + x + dx]
    return sum / 25
  }
  const darkFloor = Math.max(...behindWall.map(brightness))
  const sunbeam = Math.min(...inBeam.map(brightness))
  assert.ok(darkFloor < 18, `Reflected sun spills across the wall onto the floor (${darkFloor})`)
  assert.ok(sunbeam > 55, `The beam through the doorway should light the floor (${sunbeam})`)
  console.log({ darkFloor, sunbeam })
} finally { browser.close() }
