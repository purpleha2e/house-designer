import assert from 'node:assert/strict'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'

async function prepareWall() {
  const { BoxGeometry, DirectionalLight, DoubleSide, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3 } =
    await import('/node_modules/.vite/deps/three.js')
  const { openVxgiViewport } = await import('/src/vxgiViewport.js')
  const width = 740, height = 510
  const scene = new Scene()
  const paint = new MeshStandardMaterial({ color: 0xeee9e2, roughness: 1, side:DoubleSide })
  const box = (x, y, z, w, h, d) => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), paint)
    mesh.position.set(x, y, z)
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
    return mesh
  }
  box(0, 1.3, -.1, 7, 2.6, .2)
  box(0, -.1, 1.5, 7, .2, 3.3)
  box(0, .065, .012, 7, .13, .024)
  box(1.1, 1.47, .25, .3, .8, .5)
  const sun = new DirectionalLight(0xffffff, 3.5)
  sun.userData.houseDesignerRole = 'sun-light'
  sun.position.set(16, 10, 3.35)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.normalBias = .015
  Object.assign(sun.shadow.camera, { left:-14, right:14, top:14, bottom:-14, near:.5, far:55 })
  sun.shadow.camera.updateProjectionMatrix()
  scene.add(sun, sun.target)
  const camera = new PerspectiveCamera(45, width / height, .03, 40)
  camera.position.set(-.3, 2.2, 4.7)
  camera.lookAt(.1, 1.0, 0)
  camera.updateMatrixWorld()
  const project = (x, y) => {
    const p = new Vector3(x, y, 0).project(camera)
    return [Math.round((p.x + 1) * width / 2), Math.round((1 - p.y) * height / 2)]
  }
  const canvas = document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas')
  document.body.style.margin = '0'
  document.body.replaceChildren(canvas)
  window.vxgiErrors = []
  const viewport = await openVxgiViewport(scene, canvas, () => false, message => vxgiErrors.push(message))
  await viewport.render(camera, width, height, 1, true)
  window.drawWall = async (shadows, sunZ) => {
    sun.position.z = sunZ
    sun.castShadow = shadows
    for (let i = 0; i < 28; i++) await viewport.render(camera, width, height, 1, false)
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  }
  return { width, height, wall:project(-2.35, 1.65), blocker:project(.83, 1.36) }
}

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5202'
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
try {
  const { frameId } = await browser.call('Page.navigate', { url:origin + '/favicon.svg' })
  await browser.wait(`location.origin === '${origin}'`)
  await browser.call('Page.setDocumentContent', { frameId, html:'<!doctype html><body></body>' })
  const { width, height, wall, blocker } = await browser.evaluate(`(${prepareWall.toString()})()`)
  const capture = async (shadows, sunZ) => {
    await browser.evaluate(`drawWall(${shadows}, ${sunZ})`)
    const error = await browser.evaluate('vxgiErrors[0]')
    assert.ok(!error, error)
    const { data } = await browser.call('Page.captureScreenshot', { format:'png', clip:{ x:0, y:0, width, height, scale:1 } })
    return sharp(Buffer.from(data, 'base64')).greyscale().raw().toBuffer()
  }
  const patch = (shadowed, reference, [x, y], radius) => {
    const differences = []
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      const i = (y + dy) * width + x + dx
      differences.push(reference[i] - shadowed[i])
    }
    return differences.reduce((sum, value) => sum + value, 0) / differences.length
  }
  const shadowed = await capture(true, 3.35), reference = await capture(false, 3.35)
  const realShadow = patch(shadowed, reference, blocker, 8)
  const acne = []
  for (const z of [3.35, 2.5, 1.75, 1, .66]) {
    const sunlit = z === 3.35 ? shadowed : await capture(true, z)
    const baseline = z === 3.35 ? reference : await capture(false, z)
    acne.push(patch(sunlit, baseline, wall, 22))
  }
  console.log('VXGI grazing sun', { acne, realShadow })
  assert.ok(Math.max(...acne) < 3, 'The sunlit wall should not receive its own shadow')
  assert.ok(realShadow > 25, 'A nearby blocker must still cast a shadow')
} finally { browser.close() }
