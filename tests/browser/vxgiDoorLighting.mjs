import assert from 'node:assert/strict'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'
import { doorDefinition, doorTypePreset } from '../../src/doorDesign.ts'

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5182'
const interior = doorDefinition('hall-door', 'Hall door', doorTypePreset('interior'))
const patio = doorDefinition('sunroom-doors', 'Patio doors', doorTypePreset('french'))
const wall = (id, x1, z1, x2, z2, kind='external') => ({
  id, kind, start:{ x:x1, y:z1 }, end:{ x:x2, y:z2 }, thickness:.26, height:2.6,
})
const project = {
  activeFloorId:'ground', wallKind:'external', sunPosition:{ azimuth:-Math.PI/2, elevation:.36, strength:1 },
  modelDefinitions:[interior, patio],
  floors:[{ id:'ground', name:'Ground', elevation:0, roomHeight:2.6, slabThickness:.2, rooms:[], roofs:[],
    walls:[wall('south',7,0,11,0), wall('east',11,0,11,8), wall('north',11,8,7,8), wall('west',7,8,7,0),
      wall('partition',7,4,11,4,'internal')],
    models:[
      { id:'door', modelId:interior.id, position:{ x:9, y:4 }, rotation:0, scale:1,
        wallAttachment:{ wallId:'partition', side:1, offset:2 }, doorLeafAngles:[90,0] },
      { id:'patio', modelId:patio.id, position:{ x:9, y:0 }, rotation:0, scale:1,
        wallAttachment:{ wallId:'south', side:1, offset:2 } },
      { id:'hall-lamp', modelId:'point-light', position:{ x:9, y:6.2 }, rotation:0, scale:1,
        height:1.95, lightEnabled:true, lightPower:250 },
    ],
  }],
}
const browser = await lightingBrowser({ browserFlags:['--enable-unsafe-webgpu'] })
const { call, evaluate, wait } = browser
const status = 'perfScene()?.scene.userData.vxgiViewport'
const menu = "document.querySelector('[aria-label=\"3D view menu\"]').click()"
const doorButton = "document.querySelector('.nearby-door-control button')"
const roomLights = "document.querySelector('[aria-label=\"Room lights\"]')"

try {
  await call('Emulation.setDeviceMetricsOverride', { width:1084, height:725, deviceScaleFactor:1, mobile:false })
  await call('Page.addScriptToEvaluateOnNewDocument', { source:`${projectFileInputFixtureSource}
    window.projectFileFixture = async () => [{
      getFile: async () => new File([${JSON.stringify(JSON.stringify(project))}], 'vxgi-hall.house.json')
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
    return document.body.textContent.includes('vxgi-hall / Ground') && perfScene()?.scene.userData.progressiveStartup?.phase === 'full'
  })()`)
  await evaluate(menu)
  await evaluate(`(() => {
    const select = document.querySelector('[aria-label="Lighting mode"]')
    select.value = 'vxgi'
    select.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  await wait(`!!${roomLights}`)
  await evaluate(`if (${roomLights}.checked) ${roomLights}.click()`)
  await evaluate(menu)
  await wait(`${status}?.state === 'ready'`)
  await evaluate(`(() => {
    const {camera, invalidate} = perfScene()
    camera.position.set(9,1.42,7.1)
    camera.lookAt(9,1.02,3.75)
    camera.updateMatrixWorld()
    window.initialVxgi = ${status}
    invalidate()
  })()`)
  async function sample(point = [8.3,1.05,4.13]) {
    await wait(`(() => {
      const frame = initialVxgi.frames
      if (window.measuredFrame !== frame) {
        window.measuredFrame = frame
        window.frameAt = performance.now()
      }
      return performance.now()-frameAt > 500
    })()`)
    // Compare a fixed surface across both poses, clear of the moving leaf.
    const clip = await evaluate(`(() => {
      const {camera,gl} = perfScene()
      const rect = gl.domElement.getBoundingClientRect()
      const p = camera.position.clone().fromArray(${JSON.stringify(point)}).project(camera)
      return {x:Math.round(rect.left+(p.x+1)*rect.width/2)-7,
        y:Math.round(rect.top+(1-p.y)*rect.height/2)-7,width:15,height:15,scale:1}
    })()`)
    const { data } = await call('Page.captureScreenshot', { format:'png', clip })
    const pixels = await sharp(Buffer.from(data,'base64')).greyscale().raw().toBuffer()
    return pixels.reduce((sum, value) => sum+value, 0)/pixels.length
  }
  async function moveDoor(label) {
    const fields = await evaluate('daylightFields')
    await wait(`${doorButton}?.textContent === '${label}'`)
    await evaluate(`${doorButton}.click()`)
    await wait(`daylightFields > ${fields}`)
    assert.ok(await evaluate(`${status} === initialVxgi`), 'A door pose keeps the original VXGI viewport')
    const frame = await evaluate('initialVxgi.frames')
    await wait(`initialVxgi.frames >= ${frame}+12`)
  }
  const open = await sample()
  const openFloor = await sample([9.19,.005,4.51])
  await moveDoor('Close door')
  const closed = await sample()
  const closedFloor = await sample([9.19,.005,4.51])
  async function switchLamp() {
    const updates = await evaluate('initialVxgi.lightUpdates')
    await evaluate(menu)
    await wait(`!!${roomLights}`)
    await evaluate(`${roomLights}.click()`)
    await evaluate(menu)
    await wait(`initialVxgi.lightUpdates > ${updates}`)
  }
  await switchLamp()
  const lampOn = await sample()
  await switchLamp()
  await moveDoor('Open door')
  const reopened = await sample()
  console.log({open, closed, openFloor, closedFloor, lampOn, reopened})
  assert.ok(closed < .85*open && closed > 10, 'The closed hallway wall should darken and retain a visible baseline')
  assert.ok(closedFloor < .65*openFloor, 'Closing the door should remove the daylight patch on the hallway floor')
  assert.ok(lampOn > closed+25, 'The hallway lamp should light the room with the door closed')
  assert.ok(Math.abs(reopened-open) < 8, 'Reopening the door should restore the original hallway lighting')

  await evaluate(menu)
  await evaluate(`document.querySelector('[aria-label="Adapt exposure to room"]').click()`)
  await evaluate(menu)
  const adaptedOpen = await sample()
  await moveDoor('Close door')
  const adaptedClosed = await sample()
  console.log({adaptedOpen, adaptedClosed})
  assert.ok(adaptedClosed < .9*adaptedOpen, 'Room exposure should preserve the drop in hallway lighting')
} finally { browser.close() }
