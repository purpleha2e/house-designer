import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'

async function renderWithManyShadowSamplers() {
  const { BoxGeometry, Color, DataTexture, DirectionalLight, LinearFilter, Mesh, MeshStandardMaterial,
    PerspectiveCamera, PointLight, Scene } = await import('/node_modules/.vite/deps/three.js')
  const { openVxgiViewport } = await import('/src/vxgiViewport.js')
  const scene = new Scene()
  scene.background = new Color(0xbacada)
  const sun = new DirectionalLight('white', 2)
  sun.userData.houseDesignerRole = 'sun-light'
  sun.position.set(4, 6, 3)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: .01, far: 30 })
  scene.add(sun, sun.target)
  for (let index = 0; index < 6; index++) {
    const light = new PointLight('white', .8, 8)
    light.position.set(index % 3 - 1, 1.8, index < 3 ? -1 : 1)
    light.castShadow = true
    scene.add(light)
  }

  const material = new MeshStandardMaterial({ color: 'white' })
  for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'lightMap']) {
    const image = new DataTexture(new Uint8Array([129, 129, 255, 255]), 1, 1)
    image.minFilter = image.magFilter = LinearFilter
    image.needsUpdate = true
    material[slot] = image
  }
  const floor = new Mesh(new BoxGeometry(5, .1, 5), material)
  floor.userData.houseDesignerRole = 'room-floor-finish'
  floor.position.y = -.05
  const object = new Mesh(new BoxGeometry(1, 1, 1), material)
  object.position.y = .5
  object.castShadow = true
  scene.add(floor, object)

  const camera = new PerspectiveCamera(57, 4 / 3, .05, 20)
  camera.position.set(2, 1.8, 3)
  camera.lookAt(0, .5, 0)
  const canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas')
  const original = GPUAdapter.prototype.requestDevice
  const errors = []
  let viewport, samplerLimit
  GPUAdapter.prototype.requestDevice = async function (descriptor) {
    const device = await original.call(this, { ...descriptor,
      requiredLimits: { ...descriptor?.requiredLimits, maxSamplersPerShaderStage: 16 } })
    samplerLimit = device.limits.maxSamplersPerShaderStage
    return device
  }
  try {
    viewport = await openVxgiViewport(scene, canvas, () => false, message => errors.push(message.split('\n')[0]))
    const frame = await viewport.render(camera, 640, 480, 1, true)
    await viewport.render(camera, 640, 480, 1, false)
    return { errors, frame, samplerLimit }
  } finally {
    viewport?.dispose()
    GPUAdapter.prototype.requestDevice = original
  }
}

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5199'
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
try {
  await browser.call('Page.navigate', { url: `${origin}/favicon.svg` })
  const { errors, frame, samplerLimit } = await browser.evaluate(`(${renderWithManyShadowSamplers.toString()})()`)
  assert.deepEqual(errors, [])
  assert.equal(samplerLimit, 16)
  assert.ok(frame?.rebuilt, 'VXGI renders a textured scene with seven shadow maps on a 16-sampler device')
  console.log('PASS VXGI renders with seven shadow maps and 16 fragment samplers')
} finally { browser.close() }
