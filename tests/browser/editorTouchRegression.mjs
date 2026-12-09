import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'

const browser = await lightingBrowser()
const origin = process.env.EDITOR_ORIGIN ?? 'http://127.0.0.1:5199'
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
const state = () => browser.evaluate(`(() => {
  const { camera } = perfScene();
  return { position: camera.position.toArray(), rotation: camera.quaternion.toArray() };
})()`)
const touch = (type, points) => browser.call('Input.dispatchTouchEvent', {
  type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })),
})

try {
  await browser.call('Page.navigate', { url: origin + '/tests/browser/editorRegression.html' })
  await browser.wait('!!window.perfScene?.()', 60000)
  assert.equal(await browser.evaluate("!!document.querySelector('.viewer-joystick')"), false)
  await browser.call('Emulation.setDeviceMetricsOverride', { width: 390, height: 667, deviceScaleFactor: 1, mobile: true })
  await browser.call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await browser.wait(`(() => {
    const pad = document.querySelector('.viewer-joystick');
    return pad && !pad.disabled && !document.querySelector('.viewport-preparing-overlay') &&
      pad.getBoundingClientRect().bottom <= innerHeight;
  })()`, 60000)
  const [x, y, lookX, lookY] = await browser.evaluate(`(() => {
    const pad = document.querySelector('.viewer-joystick').getBoundingClientRect();
    const canvas = perfScene().gl.domElement;
    const view = canvas.getBoundingClientRect();
    const candidates = [.42, .30, .55, .65].flatMap(height => [.72, .63, .82].map(width => [
      view.x + view.width * width, view.y + view.height * height,
    ]));
    const look = candidates.find(([x, y]) => document.elementFromPoint(x, y) === canvas);
    if (!look) throw Error(JSON.stringify(candidates.map(([x, y]) => [
      x, y, document.elementFromPoint(x, y)?.outerHTML.slice(0, 140),
    ])));
    return [pad.x + pad.width / 2, pad.y + pad.height / 2, ...look];
  })()`)
  const initial = await state()
  await touch('touchStart', [[1, x, y - 27]])
  await delay(300)
  assert.notDeepEqual((await state()).position, initial.position, 'left thumb moves the editor camera')

  await touch('touchStart', [[1, x, y - 27], [2, lookX, lookY]])
  for (let i = 1; i <= 4; i++) {
    await touch('touchMove', [[1, x, y - 27], [2, lookX + i * 12, lookY - i * 4]])
    await delay(45)
  }
  assert.notDeepEqual((await state()).rotation, initial.rotation, 'right finger turns while the left thumb moves')
  await touch('touchCancel', [])
  await delay(120)
  const stopped = await state()
  await delay(200)
  assert.deepEqual(await state(), stopped, 'cancelling finger input stops movement and look')
  console.log('PASS editor phone touch navigation and desktop control visibility')
} finally {
  browser.close()
}
