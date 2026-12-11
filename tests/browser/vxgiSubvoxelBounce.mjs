import assert from 'node:assert/strict'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'

async function preparePartition() {
  const { BoxGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial, PerspectiveCamera,
    PointLight, Scene, Vector3 } = await import('/node_modules/.vite/deps/three.js')
  const { createCeilingShadeMap } = await import('/src/materials/ceilingShading.ts')
  const { openVxgiViewport } = await import('/src/vxgiViewport.js')
  const width = 790, height = 520
  const scene = new Scene()
  scene.background = new Color(0x493a38)
  const paint = new MeshStandardMaterial({ color: 0xddd5c9, roughness: 1 })
  function box(x, y, z, sx, sy, sz, material = paint) {
    const mesh = new Mesh(new BoxGeometry(sx, sy, sz), material)
    mesh.position.set(x, y, z)
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
    return mesh
  }
  box(0, -.1, 0, 8.2, .2, 6.2)
  // Include the rest of the building in the bounds. The partition is then
  // thinner than a voxel, just as it is in the full Colin project.
  box(-16, -.1, 0, 8, .2, 3)
  for (const side of [-1, 1]) {
    const ceiling = paint.clone()
    ceiling.lightMap = createCeilingShadeMap([
      { x: side * .05, y: -3 }, { x: side * 4, y: -3 }, { x: side * 4, y: 3 }, { x: side * .05, y: 3 },
    ])
    ceiling.lightMapIntensity = 0
    box(side * 2.025, 2.51, 0, 3.95, .24, 6.2, ceiling)
  }
  box(0, 2.51, 0, .1, .24, 6.2)
  box(0, 1.2, -3, 8.1, 2.4, .2)
  box(0, 1.2, 3, 8.1, 2.4, .2)
  box(-4, 1.2, 0, .2, 2.4, 6)
  box(4, 1.2, 0, .2, 2.4, 6)
  const wall = box(0, 0, -1, .1, 2.4, 4)
  const position = wall.geometry.attributes.position
  const mask = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++) mask[3 * i + 1] = position.getY(i) / 1.2
  wall.geometry.setAttribute('hdRoomMaskUv', new Float32BufferAttribute(mask, 3))
  wall.geometry.translate(0, 1.2, 0)
  box(0, 1.2, 2.55, .1, 2.4, .9)
  box(0, 2.27, 1.55, .1, .26, 1.1)

  const lamp = new PointLight(0xffe7a8, 0, 20, .5)
  lamp.position.set(1.3, 1.8, -.7)
  lamp.castShadow = true
  scene.add(lamp)
  const camera = new PerspectiveCamera(60, width / height, .03, 45)
  camera.position.set(-3.5, 1.45, -.2)
  camera.lookAt(0, 1.5, .4)
  camera.updateMatrixWorld()
  const project = point => {
    const p = new Vector3(...point).project(camera)
    return [Math.round((p.x + 1) * width / 2), Math.round((1 - p.y) * height / 2)]
  }
  document.body.style.margin = '0'
  const canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas')
  document.body.replaceChildren(canvas)
  window.vxgiErrors = []
  const viewport = await openVxgiViewport(scene, canvas, () => false, message => vxgiErrors.push(message))
  await viewport.render(camera, width, height, 1, true)
  window.renderLamp = async intensity => {
    lamp.intensity = intensity
    for (let i = 0; i < 27; i++) await viewport.render(camera, width, height, 1, false)
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  }
  window.panCamera = async frame => {
    camera.position.set(-3.5, 1.45 + .025 * frame, -.2 + .026 * frame)
    camera.lookAt(0, 1.5, .4)
    camera.updateMatrixWorld()
    await viewport.render(camera, width, height, 1, false)
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    return [[-.5, 2.388, .25], [-.42, 2.388, -1.25]].map(project)
  }
  window.settleCamera = async () => {
    const start = performance.now()
    do {
      await new Promise(resolve => requestAnimationFrame(resolve))
      await viewport.render(camera, width, height, 1, false)
    } while (performance.now() - start < 750)
  }
  return {
    width, height,
    behindPartition: [[-.05, 2.26, -1.5], [-.25, 2.386, -.8], [-.45, 2.386, .2]].map(project),
    besideDoorway: project([-.3, 2.386, 1.6]),
    beyondDoorway: project([2, 2.386, 2.1]),
  }
}

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5199'
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
try {
  const { frameId } = await browser.call('Page.navigate', { url: origin + '/favicon.svg' })
  await browser.wait(`location.origin === '${origin}'`)
  await browser.call('Page.setDocumentContent', { frameId, html: '<!doctype html><body></body>' })
  const { width, height, behindPartition, besideDoorway, beyondDoorway } =
    await browser.evaluate(`(${preparePartition.toString()})()`)
  async function capturePixels() {
    const error = await browser.evaluate('vxgiErrors[0]')
    assert.ok(!error, error)
    const { data } = await browser.call('Page.captureScreenshot', {
      format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 },
    })
    return sharp(Buffer.from(data, 'base64')).greyscale().raw().toBuffer()
  }
  async function measure(power) {
    await browser.evaluate(`renderLamp(${power})`)
    const pixels = await capturePixels()
    const sample = ([x, y]) => {
      let sum = 0
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) sum += pixels[(y + dy) * width + x + dx]
      return sum / 81
    }
    return [...behindPartition, besideDoorway, beyondDoorway].map(sample)
  }
  const off = await measure(0), on = await measure(2)
  const gain = on.map((value, i) => Math.round(value - off[i]))
  assert.ok(Math.max(...gain.slice(0, 3)) < 35, `Bounced light crossed the solid partition (${gain})`)
  assert.ok(gain[3] > 40 && gain[4] > 100, `The lamp should still light the open doorway and kitchen (${gain})`)

  const frames = []
  for (let i = 0; i < 10; i++) {
    const points = await browser.evaluate(`panCamera(${i})`)
    frames.push({ points, pixels: await capturePixels() })
  }
  // Follow the same patches of flat ceiling through the pan. Subtract the
  // neighbouring frames to reject smooth shifts in the lighting.
  let error = 0, count = 0
  for (let i = 1; i < frames.length - 1; i++) {
    for (let patch = 0; patch < frames[i].points.length; patch++) {
      for (let y = -10; y <= 10; y++) for (let x = -10; x <= 10; x++) {
        const at = ({ points, pixels }) => pixels[(points[patch][1] + y) * width + points[patch][0] + x]
        const residual = at(frames[i]) - (at(frames[i - 1]) + at(frames[i + 1])) / 2
        error += residual * residual
        count++
      }
    }
  }
  const flicker = Math.sqrt(error / count)
  assert.ok(flicker < .78, `The ceiling should stay smooth as the camera moves (${flicker.toFixed(2)})`)
  const roughness = (pixels, points) => {
    let sum = 0, count = 0
    for (const [cx, cy] of points) {
      for (let y = -10; y <= 10; y++) for (let x = -10; x <= 10; x++) {
        const i = (cy + y) * width + cx + x
        const localAverage = (pixels[i - 2] + pixels[i + 2] + pixels[i - width * 2] + pixels[i + width * 2]) / 4
        sum += (pixels[i] - localAverage) ** 2
        count++
      }
    }
    return Math.sqrt(sum / count)
  }
  const last = frames.at(-1)
  const movingRoughness = roughness(last.pixels, last.points)
  await browser.evaluate('settleCamera()')
  const settledRoughness = roughness(await capturePixels(), last.points)
  assert.ok(settledRoughness < movingRoughness + .01, 'Flat ceiling patches should smooth out when the camera stops')
  console.log('VXGI subvoxel bounce regression passed', { gain, flicker, movingRoughness, settledRoughness })
} finally { browser.close() }
