import assert from 'node:assert/strict'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'

const origin = process.env.LIVE_GI_ORIGIN ?? 'http://127.0.0.1:5196'
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
async function pixels(x,y,width,height) {
  const { data } = await browser.call('Page.captureScreenshot', { format:'png', clip:{x,y,width,height,scale:1} })
  return sharp(Buffer.from(data,'base64')).greyscale().raw().toBuffer()
}
async function brightness() {
  const image = await pixels(150,100,100,70)
  return image.reduce((sum,grey)=>sum+grey,0) / image.length
}
async function load(path, ready) {
  await browser.call('Page.navigate', {url:origin+'/tests/browser/'+path})
  await browser.wait(`!!(${ready} || window.error || window.vxgiError)`)
  assert.equal(await browser.evaluate('window.error || window.vxgiError'),undefined)
}
try {
  await load('liveLightingRoom.html','window.ready')
  const closed = await brightness()
  const switched = await browser.evaluate('drawRoom(true)')
  const illuminated = await brightness()
  const restored = await browser.evaluate('drawRoom(false)')
  const dark = await brightness()
  assert.ok(switched.relit && restored.relit && !switched.rebuilt && !restored.rebuilt)
  for (const sources of [[true,false,false],[false,true,false],[false,false,true]]) {
    await browser.evaluate('roomSources('+sources.join(',')+')')
    assert.ok(await brightness()<5,'An exterior source lit the sealed room')
  }
  await load('liveLightingRoom.html?open','window.ready')
  const open = await brightness()
  console.log({closed,illuminated,dark,open})
  assert.ok(closed<5 && dark<5 && illuminated>40 && open>30)

  const selectionPixels = async () => {
    const {data} = await browser.call('Page.captureScreenshot', {format:'png', clip:{x:0,y:0,width:400,height:280,scale:1}})
    return sharp(Buffer.from(data,'base64')).removeAlpha().raw().toBuffer()
  }
  const room = await selectionPixels()
  await browser.evaluate('moveHandle(-.85)')
  await browser.evaluate('moveHandle(0)')
  // Keep the handle fixed in world space while the camera moves past it.
  for (const cameraX of [.85,.5,.25,0]) await browser.evaluate(`moveHandle(.85,${cameraX})`)
  const selected = await selectionPixels()
  let handlePixels = 0, stalePixels = 0, backgroundError = 0
  for (let i=0; i<room.length; i+=3) {
    const x = (i/3)%400
    if (selected[i]>100 && selected[i]>2*selected[i+1] && selected[i]>2*selected[i+2]) {
      if (x>305 && x<370) handlePixels++
      else stalePixels++
    }
    if (x<300) backgroundError += Math.abs(room[i]-selected[i])
  }
  console.log('Selection composite',{handlePixels,stalePixels,meanBackgroundError:backgroundError/(300*280)})
  assert.ok(handlePixels>200 && stalePixels<10, 'Only the current move handle should be visible')
  assert.ok(backgroundError/(300*280)<3,'Selection must preserve the room behind the handles')
  await browser.evaluate('moveHandle(null)')
  const deselected = await selectionPixels()
  let residualRed = 0
  for (let i=0; i<deselected.length; i+=3) {
    if (deselected[i]>100 && deselected[i]>2*deselected[i+1] && deselected[i]>2*deselected[i+2]) residualRed++
  }
  assert.equal(residualRed,0,'Deselecting removes the last handle')

  await load('liveLightingRoom.html?penumbra','window.ready')
  const line = () => pixels(209,137,100,6)
  const narrow = await line()
  await browser.evaluate('penumbra(.55,false)')
  const broad = await line()
  assert.equal((await browser.evaluate('penumbra(.55,true)')).rebuilt,false)
  const clear = await line()
  const transition = image => image.reduce((sum,grey,i)=>sum+Number(grey>clear[i]*.2 && grey<clear[i]*.85),0)/6
  console.log('Shadow edge transition pixels',{narrow:transition(narrow),broad:transition(broad)})
  assert.ok(transition(broad)>transition(narrow)+2)

  await load('vxgiCeilingFixture.html?room-ceiling&live','window.moveRoomSun')
  const shadedCeiling = await brightness()
  assert.equal((await browser.evaluate('moveRoomSun()')).rebuilt,false)
  const bouncedCeiling = await brightness()
  console.log('Ceiling lit from the off-camera floor',{shadedCeiling,bouncedCeiling})
  assert.ok(bouncedCeiling>shadedCeiling+5)

  const status = 'window.roofWallScene?.()?.scene.userData.vxgiViewport'
  await load('roofWallRegression.html?lighting-startup&bed-gi&lightingModel=live',status+'?.state==="ready"')
  await browser.evaluate(`window.originalLighting=${status}`)
  const transforms = await browser.evaluate(`${status}.transformUpdates`)
  await browser.evaluate(`updateRegressionFloors(floors=>floors.map(f=>({...f,models:f.models.map(m=>m.id==='gi-bed'?
    {...m,position:{...m.position,x:m.position.x+.5}}:m)})))`)
  await browser.wait(`${status}?.transformUpdates>${transforms}`)
  const updates = await browser.evaluate(`${status}.lightUpdates`)
  await browser.evaluate(`updateRegressionFloors(floors=>floors.map(f=>({...f,models:f.models.map(m=>m.id==='startup-light'?
    {...m,lightEnabled:false}:m)})))`)
  await browser.wait(`${status}?.lightUpdates>${updates}`)
  assert.ok(await browser.evaluate(`${status}===originalLighting && ${status}.voxelBuilds===1`))
  await browser.evaluate(`updateRegressionFloors(floors=>floors.map(f=>({...f,walls:[...f.walls,
    {...f.walls[0],id:'live-test-partition',kind:'internal',start:{x:4,y:0},end:{x:4,y:4}}]})))`)
  await browser.wait(`!${status} && !document.querySelector('canvas[aria-label="Real-time lighting"]')`)
  console.log('Committed furniture and lamp edits reuse the volume. A wall edit exits live lighting.')
} finally { browser.close() }
