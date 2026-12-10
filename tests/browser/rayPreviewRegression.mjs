import assert from 'node:assert/strict'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'

const origin = process.env.RAY_PREVIEW_ORIGIN ?? 'http://127.0.0.1:5196'
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
try {
  await browser.call('Log.enable')
  await browser.call('Page.navigate', { url: origin + '/tests/browser/rayPreviewFixture.html' })
  const started = Date.now()
  async function sample() {
    await browser.wait('window.rayError || window.rayStats?.stage === "complete"', 120000)
    assert.equal(await browser.evaluate('window.rayError'), undefined)
    const { data } = await browser.call('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 144, height: 96, scale: 1 } })
    const pixels = await sharp(Buffer.from(data, 'base64')).removeAlpha().raw().toBuffer()
    return { pixels, mean: pixels.reduce((a,b) => a+b, 0) / pixels.length }
  }
  const dark = await sample()
  const initialMs = Date.now() - started
  assert.ok(dark.mean < 1, `A lamp crossed the closed partition: ${dark.mean}`)
  await browser.evaluate('editRayRoom("lamp")')
  const lit = await sample()
  assert.ok(lit.mean > 20, `Interior lamp failed to illuminate the room: ${lit.mean}`)
  await browser.evaluate('editRayRoom("dim")')
  const dim = await sample()
  await browser.evaluate('window.adaptRayExposure = true')
  let adapted = await sample()
  const deadline = Date.now() + 10000
  while (adapted.mean < dim.mean + 3 && Date.now() < deadline) adapted = await sample()
  assert.ok(adapted.mean > dim.mean + 3, `Room exposure should lift a dim, lamp-lit traced image (${dim.mean} to ${adapted.mean})`)
  await browser.evaluate('window.adaptRayExposure = false; new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
  assert.ok(Math.abs((await sample()).mean - dim.mean) < 1, 'Turning exposure off restores the completed trace')
  await browser.evaluate('editRayRoom("lamp")')
  await sample()
  await browser.evaluate('editRayRoom("move")')
  const moved = await sample()
  const difference = moved.pixels.reduce((sum, value, i) => sum + Math.abs(value - lit.pixels[i]), 0) / moved.pixels.length
  assert.ok(difference > 0.5, `Moving furniture should change its shading and shadow: ${difference}`)
  await browser.evaluate('editRayRoom("off")')
  await browser.evaluate('editRayRoom("sun")')
  const sun = await sample()
  assert.ok(sun.mean < 1, `The enclosure admitted sunlight: ${sun.mean}`)
  const stats = await browser.evaluate('rayStats')
  assert.equal(stats.builds, 1)
  assert.equal(stats.transformUpdates, 1)
  assert.ok(stats.lightUpdates >= 2)
  assert.equal(stats.denoiseError, undefined)
  const change = async action => { await browser.evaluate(`editRayRoom(${JSON.stringify(action)})`); return sample() }
  const windowLit = await change('window')
  assert.ok(windowLit.mean > 10, 'Daylight through glazing should illuminate the adjacent opaque wall')
  const bounce = await change('bounce')
  const absorbed = await change('blackFloor')
  assert.ok(bounce.mean > absorbed.mean + 8, `Floor reflectance should affect a ceiling outside the spotlight cone: ${bounce.mean}, ${absorbed.mean}`)
  // Compare the transition between dark and lit on the receiver with a finite
  // source. Moving the blocker toward the receiver narrows the penumbra.
  function edgeWidth(frame) {
    const line = Array.from({length:144}, (_,x) => {
      let sum = 0
      for (let y=36; y<60; y++) sum += frame.pixels[(y*144+x)*3]
      return sum/24
    })
    const dark = Math.min(...line), range = Math.max(...line)-dark
    assert.ok(range > 60)
    return line.filter(value=>value>dark+.15*range && value<dark+.85*range).length
  }
  const soft = edgeWidth(await change('softShadow'))
  const wider = edgeWidth(await change('widerEmitter'))
  const contact = edgeWidth(await change('contact'))
  assert.ok(wider > soft * 1.5, `Doubling the fixture diameter should widen the penumbra: ${soft}, ${wider}`)
  assert.ok(soft >= contact * 2 && contact >= 1, `Penumbra widths: ${soft}, ${contact}`)
  const left = await change('sunLeft'), right = await change('sunRight')
  assert.ok(Math.abs(left.mean-right.mean)>10, 'Changing solar azimuth must move the shadow')
  assert.equal((await browser.evaluate('rayStats')).builds, stats.builds+1)
  console.log({ initialMs, sealed: dark.mean, lamp: lit.mean, movedDifference: difference, sealedSun: sun.mean,
    glazedRoom: windowLit.mean, ceiling: bounce.mean, absorbingFloorCeiling: absorbed.mean, soft, wider, contact, sunLeft:left.mean, sunRight:right.mean, stats })
} catch (error) {
  console.error(await browser.evaluate('({status:window.rayStats,error:window.rayError})'), browser.errors, browser.logs.slice(-4))
  throw error
} finally { browser.close() }
