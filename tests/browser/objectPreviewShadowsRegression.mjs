// With Vite running: node tests/browser/objectPreviewShadowsRegression.mjs [port]
import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'

const browser = await lightingBrowser()
const { call, wait, evaluate } = browser
try {
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5180}/tests/browser/roofCreatePreviewRegression.html?basic-scene` })
  const addObject = `document.querySelector('[aria-label="Add object"]')`
  await wait(`!!${addObject}`)
  await evaluate(`${addObject}.click()`)
  await wait(`!!document.querySelector('.object-rollout-browser')`)
  await evaluate(`document.querySelector('.object-rollout-browser').click()`)
  await evaluate(`{
    const search = document.querySelector('[aria-label="Search objects"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, 'washer')
    search.dispatchEvent(new Event('input', { bubbles: true }))
  }`)
  const washer = `[...document.querySelectorAll('.model-option')].find(el => /washer/i.test(el.textContent) && !/stack/i.test(el.textContent))`
  await wait(`!!(${washer})`)
  await evaluate(`(${washer}).click()`)
  await evaluate(`window.washerPreview = () => roofCreateStates().find(s => s.gl.domElement.closest('.object-browser-preview-viewport'))`)
  await wait(`washerPreview()?.scene.getObjectByName('preview-key-light')?.shadow.map && document.querySelector('.object-browser-details')?.textContent.includes('Material names')`)
  const result = await evaluate(`(() => {
    const { scene, camera, gl } = washerPreview()
    const light = scene.getObjectByName('preview-key-light')
    const ground = scene.getObjectByName('preview-shadow-ground')
    const canvas = document.createElement('canvas')
    canvas.width = gl.domElement.width
    canvas.height = gl.domElement.height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    function capture() {
      gl.render(scene, camera)
      ctx.drawImage(gl.domElement, 0, 0)
      return ctx.getImageData(0, 0, canvas.width, canvas.height).data
    }
    // Project points on the exposed lid into the default three-quarter view.
    const lidY = 2 * light.target.position.y - ground.position.y
    const angled = capture()
    light.shadow.intensity = 0
    const angledReference = capture()
    let darkAngledPixels = 0
    for (let z = -5; z <= 5; z++) for (let x = -5; x <= 5; x++) {
      const p = camera.position.clone().set(x * .025, lidY, z * .025).project(camera)
      const col = Math.floor((1 + p.x) * canvas.width / 2)
      const row = Math.floor((1 - p.y) * canvas.height / 2)
      const i = (row * canvas.width + col) * 4
      if (angledReference[i] - angled[i] > 3) darkAngledPixels++
    }
    light.shadow.intensity = 1
    camera.position.set(0, 1.45, .0001)
    camera.lookAt(0, 0, 0)
    const shadows = capture()
    light.shadow.intensity = 0
    const reference = capture()
    let lidPixels = 0, darkLidPixels = 0, groundShadowPixels = 0
    const side = Math.min(canvas.width, canvas.height)
    for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
      const i = (y * canvas.width + x) * 4
      const difference = reference[i] - shadows[i]
      if (Math.abs(x - canvas.width / 2) < side * .10 && Math.abs(y - canvas.height / 2) < side * .10) {
        if (difference > 3) darkLidPixels++
        lidPixels++
      } else if (difference > 3 && reference[i] === reference[0]) groundShadowPixels++
    }
    return { darkAngledPixels, darkFraction: darkLidPixels / lidPixels, groundShadowPixels, groundVisible: ground.visible }
  })()`)
  console.log(result)
  assert.equal(result.darkAngledPixels, 0, 'The lid should also be evenly lit at the default preview angle.')
  assert.ok(result.darkFraction < .005, 'The exposed washer lid should have uniform lighting.')
  assert.ok(result.groundVisible && result.groundShadowPixels > 5, 'The washer should still cast a ground shadow.')
  assert.deepEqual(browser.errors, [])
} finally { browser.close() }
