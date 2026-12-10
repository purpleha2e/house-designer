import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { lightingBrowser, waitForVoxelExposure } from './lightingHarness.mjs'

const browser = await lightingBrowser({browserFlags: ['--enable-unsafe-webgpu']})
try {
  const width = 820, height = 570
  await browser.call('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false})
  const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5182'
  await browser.call('Page.navigate', {url: origin + '/tests/browser/roofWallRegression.html?colin&lightingModel=vxgi'})
  await browser.wait('!!window.roofWallScene?.()')
  await browser.evaluate(`document.head.append(Object.assign(document.createElement('style'), {textContent:'#root,.editor-pane{height:100vh}'}))`)
  await browser.wait('roofWallScene().scene.userData.vxgiViewport?.frames > 0')
  const points = await browser.evaluate(`(() => {
    const s = roofWallScene()
    s.camera.position.set(2.25,1.45,8.35)
    s.camera.lookAt(2.25,1.56,4.90)
    s.camera.updateMatrixWorld()
    updateRegressionSunPosition({azimuth:Math.PI/2,elevation:.49,strength:1})
    window.startFrame = s.scene.userData.vxgiViewport.frames
    s.invalidate()
    return [2.365,2.35,2.32,2.28,2.20,2.14].map(y => {
      const v=s.camera.position.clone().set(2.3,y,5.052).project(s.camera)
      return [Math.round((v.x+1)*${width}/2),Math.round((1-v.y)*${height}/2)]
    })
  })()`)
  const sample = async name => {
    await browser.wait('roofWallScene().scene.userData.vxgiViewport.frames >= startFrame+24')
    if (name === 'dining-adapted') await waitForVoxelExposure(browser)
    const shot = await browser.call('Page.captureScreenshot', {format:'png'})
    const png = Buffer.from(shot.data,'base64')
    if (process.env.COLIN_CAPTURE_DIR) await writeFile(process.env.COLIN_CAPTURE_DIR+'/'+name+'.png',png)
    const pixels = await sharp(png).greyscale().raw().toBuffer()
    return points.map(([x,y]) => {
      let sum = 0
      for (let i=-5;i<=5;i++) sum += pixels[y*width+x+i]
      return Math.round(sum/11)
    })
  }
  const fixed = await sample('dining-fixed')
  await browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
  await browser.wait(`!!document.querySelector('[aria-label="Adapt exposure to room"]')`)
  await browser.evaluate(`document.querySelector('[aria-label="Adapt exposure to room"]').click(); document.querySelector('[aria-label="3D view menu"]').click(); window.startFrame=roofWallScene().scene.userData.vxgiViewport.frames`)
  const adapted = await sample('dining-adapted')
  console.log({fixed,adapted})
  for (const wall of [fixed,adapted]) assert.ok(Math.min(...wall.slice(0,3)) > wall[4]*.8,
    'The wall top should have a soft contact shadow')
  assert.ok(fixed[4] < 153 && adapted[4] < 178, 'The shaded dining wall should retain daylight headroom')
  assert.ok(adapted[4] > fixed[4]+2 && adapted[4] < fixed[4]+28, 'Exposure should gently lift the shaded room')

  // With the sun on the other side of the house, sky lights the floor.
  // Turning it towards the open doors should also deliver direct sunlight.
  await browser.evaluate(`(() => {
    const s = roofWallScene()
    s.camera.position.set(3.15,1.15,6.7)
    s.camera.lookAt(3.15,.02,5.8)
    s.camera.updateMatrixWorld()
    window.startFrame = s.scene.userData.vxgiViewport.frames
    s.invalidate()
  })()`)
  const floor = async () => {
    await browser.wait('roofWallScene().scene.userData.vxgiViewport.frames >= startFrame+12')
    await waitForVoxelExposure(browser)
    const shot = await browser.call('Page.captureScreenshot', {format:'png', clip:{
      x:width/2-16,y:height/2-16,width:32,height:32,scale:1,
    }})
    const pixels = await sharp(Buffer.from(shot.data,'base64')).greyscale().removeAlpha().raw().toBuffer()
    return pixels.reduce((sum, value) => sum+value, 0)/pixels.length
  }
  const shadedFloor = await floor()
  await browser.evaluate(`window.startFrame=roofWallScene().scene.userData.vxgiViewport.frames; updateRegressionSunPosition({azimuth:-Math.PI/2,elevation:.49,strength:1})`)
  const sunlitFloor = await floor()
  console.log({shadedFloor,sunlitFloor})
  assert.ok(sunlitFloor > shadedFloor+18, 'Rotating the sun towards the bifold doors should light the floor')
} finally { browser.close() }
