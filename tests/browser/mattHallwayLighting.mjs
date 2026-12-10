import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5182'
const browser = await lightingBrowser({ browserFlags:['--enable-unsafe-webgpu'] })
const { call, evaluate, wait } = browser
const status = 'perfScene()?.scene.userData.vxgiViewport'
const doorButton = "document.querySelector('.nearby-door-control button')"
const menu = "document.querySelector('[aria-label=\"3D view menu\"]').click()"

try {
  await call('Emulation.setDeviceMetricsOverride', { width:1330, height:890, deviceScaleFactor:1, mobile:false })
  await call('Page.addScriptToEvaluateOnNewDocument', { source:`${projectFileInputFixtureSource}
    window.projectFileFixture = async () => [{
      getFile: async () => {
        const project = await (await fetch('/matt_house_1.json')).json()
        project.threeDView.camera = {
          position: {x:8.8175607824, y:1.6292804819, z:9.3756188485},
          quaternion: {x:-.1405756425, y:.06991165, z:.009951791, w:.9875483845},
        }
        project.sunPosition = {azimuth:-2.1910458128, elevation:.9810317205}
        return new File([JSON.stringify(project)], 'matt_house_1.json')
      }
    }]
    window.daylightFields = 0
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args)
        this.addEventListener('message', event => { if (event.data?.daylight) window.daylightFields++ })
      }
    }` })
  await call('Page.navigate', { url:origin+'/tests/browser/editorRegression.html' })
  await wait(`!!window.perfScene?.() && !!document.querySelector('[aria-label="Project menu"]')`)
  await evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Open from device...').click()`)
  await wait(`(() => {
    [...document.querySelectorAll('dialog button')].find(b=>/discard changes and open/i.test(b.textContent))?.click()
    return document.body.textContent.includes('matt_house_1 /') && perfScene()?.scene.userData.progressiveStartup?.phase === 'full'
  })()`)
  await evaluate(menu)
  await evaluate(`(() => {
    const select = document.querySelector('[aria-label="Lighting mode"]')
    select.value = 'vxgi'
    select.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  await evaluate(menu)
  await wait(`${status}?.state === 'ready'`)
  await evaluate(`(() => {
    const {invalidate} = perfScene()
    window.initialVxgi = ${status}
    invalidate()
  })()`)
  await wait(`${doorButton}?.textContent === 'Close door'`)
  async function sample(surface = [7.82,1.12,7.16], radius = 6) {
    await wait(`(() => {
      const frame = initialVxgi.frames
      if (window.measuredFrame !== frame) {
        window.measuredFrame = frame
        window.frameAt = performance.now()
      }
      return performance.now()-frameAt > 500
    })()`)
    const point = await evaluate(`(() => {
      const {camera,gl} = perfScene()
      const r = gl.domElement.getBoundingClientRect()
      const p = camera.position.clone().fromArray(${JSON.stringify(surface)}).project(camera)
      return {x:Math.round(r.left+(p.x+1)*r.width/2), y:Math.round(r.top+(1-p.y)*r.height/2)}
    })()`)
    const { data } = await call('Page.captureScreenshot', { format:'png' })
    const png = Buffer.from(data,'base64')
    const size = radius * 2 + 1
    const pixels = await sharp(png).extract({
      left:point.x-radius, top:point.y-radius, width:size, height:size,
    }).greyscale().raw().toBuffer()
    return { png, brightness:pixels.reduce((sum, value) => sum+value, 0)/pixels.length }
  }
  async function moveDoor(label) {
    const fields = await evaluate('daylightFields')
    await wait(`${doorButton}?.textContent === '${label}'`)
    await evaluate(`${doorButton}.click()`)
    await wait(`daylightFields > ${fields}`)
    assert.ok(await evaluate(`${status} === initialVxgi`))
  }
  async function capture(pose, expected) {
    const expires = Date.now()+20000
    let result = await sample()
    while (!expected(result.brightness) && Date.now() < expires) {
      await new Promise(resolve => setTimeout(resolve, 250))
      result = await sample()
    }
    if (process.env.MATT_CAPTURE_DIR) await writeFile(process.env.MATT_CAPTURE_DIR+'/matt-hall-'+pose+'.png', result.png)
    return result.brightness
  }
  const open = await capture('open', light => light > 27)
  await moveDoor('Close door')
  const closed = await capture('closed', light => light < open*.78)
  assert.ok(closed < open*.78, `The permanent hall wall should darken when the kitchen door is shut (${open} → ${closed})`)

  const originalView = await evaluate(`(() => {
    const {camera} = perfScene()
    return {position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), fov: camera.fov}
  })()`)
  async function aim(position, target) {
    const frames = await evaluate(`(() => {
      const {camera, invalidate} = perfScene()
      camera.position.fromArray(${JSON.stringify(position)})
      camera.lookAt(...${JSON.stringify(target)})
      camera.fov = 60
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      invalidate()
      return initialVxgi.frames
    })()`)
    await wait(`initialVxgi.frames > ${frames}+4`)
  }
  await aim([8.81756,1.62928,9.37562], [8.99,1.32,7.4])
  const kitchenDoor = (await sample([8.467,1.251,7.081])).brightness
  const sideDoor = (await sample([9.339,1.327,8.273])).brightness
  assert.ok(Math.abs(kitchenDoor-sideDoor) < 16,
    `The two shaded doors should read as the same satin white (${kitchenDoor}, ${sideDoor})`)

  await aim([8.65,1.63,9.50], [8.93,.57,7.15])
  const lowerSkirting = (await sample([8.99,.027,7.12645], 1)).brightness
  const upperSkirting = (await sample([8.99,.067,7.12645], 1)).brightness
  assert.ok(lowerSkirting < upperSkirting + 14,
    `The flat skirting face should shade evenly along the floor (${lowerSkirting}, ${upperSkirting})`)

  await aim([8.91,1.06,7.55], [8.23,1.14,11.5])
  const stairUnderside = (await sample([8.352,1.197,9.009])).brightness
  assert.ok(stairUnderside > 20 && stairUnderside < 90,
    `The pale stair underside should remain visible in shade (${stairUnderside})`)
  await evaluate(`(() => {
    const {camera, invalidate} = perfScene()
    const {position, quaternion, fov} = ${JSON.stringify(originalView)}
    camera.position.fromArray(position)
    camera.quaternion.fromArray(quaternion)
    camera.fov = fov
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    invalidate()
  })()`)

  await moveDoor('Open door')
  const reopened = await capture('reopened', light => Math.abs(open-light) < 5)
  console.log({open, closed, reopened, kitchenDoor, sideDoor, stairUnderside, lowerSkirting, upperSkirting})
  assert.ok(Math.abs(open-reopened) < 5, 'Reopening should restore the light on the same wall')
} finally { browser.close() }
