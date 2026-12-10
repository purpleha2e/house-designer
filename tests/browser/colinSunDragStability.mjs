import assert from 'node:assert/strict'
import sharp from 'sharp'
import { lightingBrowser, waitForVoxelExposure } from './lightingHarness.mjs'

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5182'
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })

async function windowFrameEdge() {
  // Measure the sloping white lintel against the glass at the saved rear view.
  const clip = { x:590, y:96, width:85, height:32, scale:1 }
  const { data } = await browser.call('Page.captureScreenshot', { format:'png', clip })
  const gray = await sharp(Buffer.from(data,'base64')).greyscale().raw().toBuffer()
  let sum = 0, count = 0
  for (let x = 0; x < clip.width; x++) {
    const y = Math.round(14 + .09*x)
    const pixel = row => gray[row*clip.width+x]
    const frame = pixel(y-3), glass = pixel(y+5)
    if (frame-glass < 35) continue
    const mid = (frame+glass)/2
    for (let row = y-4; row < y+5; row++) {
      const a = pixel(row), b = pixel(row+1)
      if (a >= mid && b < mid) {
        sum += row + (a-mid)/(a-b)
        count++
        break
      }
    }
  }
  assert.ok(count >= 65, `Only ${count} columns contain the expected window-frame edge`)
  return sum/count
}

try {
  await browser.call('Emulation.setDeviceMetricsOverride', { width:864, height:576, deviceScaleFactor:1, mobile:false })
  await browser.call('Page.navigate', { url:origin+'/tests/browser/roofWallRegression.html?colin&lightingModel=vxgi&materials' })
  await browser.wait('!!window.roofWallScene?.()')
  await browser.evaluate(`document.head.append(Object.assign(document.createElement('style'), {
    textContent:'#root,.editor-pane{height:100vh}'
  }))`)
  await browser.wait('roofWallScene().scene.userData.vxgiViewport?.frames > 0')
  const pad = await browser.evaluate(`(() => {
    const s = roofWallScene()
    s.camera.position.set(4.206563,1.582911,2.114555)
    s.camera.quaternion.set(-.022498704,.950453024,.070842714,.301851235)
    s.camera.updateMatrixWorld()
    s.invalidate()
    const rect = document.querySelector('.light-gimbal-pad').getBoundingClientRect()
    return {x:rect.x+rect.width/2, y:rect.y+rect.height/2, radius:rect.width/2}
  })()`)
  await waitForVoxelExposure(browser)
  for (const [name,radius] of [['low',.83],['high',.43]]) {
    const x = pad.x + radius*pad.radius, y = pad.y
    await browser.call('Input.dispatchMouseEvent', { type:'mousePressed', x, y, button:'left', buttons:1, clickCount:1 })
    await browser.evaluate(`(() => {
      const pad = document.querySelector('.light-gimbal-pad'), status = roofWallScene().scene.userData.vxgiViewport
      window.startUpdates = status.lightUpdates
      const start = performance.now()
      function move(now) {
        const angle = .28*Math.sin((now-start)/650)
        const r = ${pad.radius}*(${radius}+.035*Math.sin((now-start)/530))
        window.dragPoint = { x:${pad.x}+r*Math.cos(angle), y:${pad.y}+r*Math.sin(angle) }
        pad.dispatchEvent(new PointerEvent('pointermove', { bubbles:true, pointerId:1, buttons:1,
          clientX:dragPoint.x, clientY:dragPoint.y }))
        window.dragFrame = requestAnimationFrame(move)
      }
      window.dragFrame = requestAnimationFrame(move)
    })()`)
    await browser.wait('roofWallScene().scene.userData.vxgiViewport.lightUpdates >= startUpdates+6')
    const edges = []
    for (let i=0; i<20; i++) edges.push(await windowFrameEdge())
    const end = await browser.evaluate('cancelAnimationFrame(dragFrame); dragPoint')
    await browser.call('Input.dispatchMouseEvent', {type:'mouseReleased', ...end, button:'left', buttons:0, clickCount:1})
    await waitForVoxelExposure(browser)
    const largestStep = Math.max(...edges.slice(1).map((edge, i) => Math.abs(edge-edges[i])))
    const releaseStep = Math.abs(await windowFrameEdge() - edges.at(-1))
    console.log(name, { largestStep, range:Math.max(...edges)-Math.min(...edges), releaseStep })
    assert.ok(largestStep < .35, `Stationary window edge jumped ${largestStep} pixels during the ${name} sun drag`)
    assert.ok(releaseStep < .4, `Stationary window edge moved ${releaseStep} pixels on release`)
  }
} finally { browser.close() }
