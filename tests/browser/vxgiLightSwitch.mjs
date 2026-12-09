import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5196'
const mode = process.env.VXGI_SWITCH_MODE === 'live' ? 'live' : 'vxgi'
const browser = await lightingBrowser({browserFlags:['--enable-unsafe-webgpu']})
const corners = [{x:0,y:0},{x:4,y:0},{x:4,y:4},{x:0,y:4}]
const project = {
  activeFloorId:'ground', wallKind:'external',
  threeDView:{camera:{position:{x:2,y:1.4,z:3},quaternion:{x:0,y:0,z:0,w:1}}},
  floors:[{id:'ground',name:'Ground',elevation:0,roomHeight:2.6,slabThickness:.2,rooms:[],roofs:[],
    walls:corners.map((start,i)=>({id:'wall-'+i,kind:'external',start,end:corners[(i+1)%4],height:2.6,thickness:.2})),
    models:[{id:'lamp',modelId:'point-light',position:{x:1.2,y:1.1},height:1.8,scale:1,rotation:0,lightPower:1000,lightEnabled:false}]}],
}
const status = 'perfScene().scene.userData.vxgiViewport'
const testHouse = process.env.VXGI_SWITCH_HOUSE === 'window_tests'
if (testHouse) {
  const house=JSON.parse(readFileSync(new URL('../../window_tests.json',import.meta.url),'utf8'))
  const lamp={...project.floors[0].models[0],position:{x:11.5,y:7},height:1.8}
  house.floors.find(f=>f.id===house.activeFloorId).models.push(lamp)
  Object.assign(project,house)
}
const click = label => browser.evaluate(`document.querySelector('[aria-label="${label}"]').click()`)
try {
  await browser.call('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.shaderModulesCreated=0
    const createShaderModule=GPUDevice.prototype.createShaderModule
    GPUDevice.prototype.createShaderModule=function(...args) {
      window.shaderModulesCreated++
      return createShaderModule.apply(this,args)
    }`})
  await browser.call('Page.addScriptToEvaluateOnNewDocument',{source:projectFileInputFixtureSource+
    `\nwindow.projectFileFixture=async()=>[{getFile:async()=>new File([${JSON.stringify(JSON.stringify(project))}],'switches.json')}]`})
  await browser.call('Page.navigate',{url:origin+'/tests/browser/editorRegression.html'})
  await browser.wait('!!window.perfScene?.()')
  await click('Project menu')
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Open from device...').click()`)
  await browser.wait(`(() => {
    [...document.querySelectorAll('dialog button')].find(b=>/discard changes and open/i.test(b.textContent))?.click()
    return document.body.textContent.includes('switches /') && perfScene()?.scene.userData.progressiveStartup?.phase==='full'
  })()`)
  // Select in the plan, as a user can even when a fixture starts out unlit.
  await browser.evaluate(`(() => {
    const root=document.getElementById('root')
    const container=root[Object.keys(root).find(k=>k.startsWith('__reactContainer$'))]
    window.editorProps=name=>{
      const find=f=>!f ? null : (f.type?.name??f.type?.type?.name)===name ? f : find(f.child)??find(f.sibling)
      return find(container.stateNode.current)?.memoizedProps
    }
    const plan=editorProps('FloorplanCanvas')
    plan.onSelectModel('lamp')
    plan.onOpenProperties()
  })()`)
  await browser.wait(`!!document.querySelector('[aria-label="Light enabled"]')`)
  await click('3D view menu')
  await browser.evaluate(`const mode=document.querySelector('[aria-label="Lighting mode"]');mode.value='${mode}';
    mode.dispatchEvent(new Event('change',{bubbles:true}))`)
  await browser.wait(`!!document.querySelector('[aria-label="Room lights"]')`)
  await browser.evaluate(`const master=document.querySelector('[aria-label="Room lights"]');if(!master.checked) master.click()`)
  await click('3D view menu')
  await browser.wait(`${status}?.state==='ready'`)
  await browser.evaluate(`window.originalVxgi=${status}
    window.timeSwitch=label=>{
      const button=document.querySelector('[aria-label="'+label+'"]')
      button.addEventListener('click',()=>{
        const started=performance.now(), updates=originalVxgi.lightUpdates, modules=shaderModulesCreated
        window.switchLatency=new Promise(resolve=>{
          function measure(){
            if(originalVxgi.lightUpdates>updates) resolve({ms:Math.round(performance.now()-started),newShaders:shaderModulesCreated-modules})
            else requestAnimationFrame(measure)
          }
          requestAnimationFrame(measure)
        })
      },{capture:true,once:true})
    }`)
  const bounds=await browser.evaluate(`document.querySelector('canvas[aria-label="${mode==='live'?'Real-time lighting':'VXGI preview'}"]').getBoundingClientRect().toJSON()`)
  const brightness=async()=>{
    const {data}=await browser.call('Page.captureScreenshot',{format:'png',clip:{
      x:Math.round(bounds.x+bounds.width*.23),y:Math.round(bounds.y+bounds.height*.35),
      width:Math.round(bounds.width*.27),height:Math.round(bounds.height*.22),scale:1}})
    const pixels=await sharp(Buffer.from(data,'base64')).greyscale().raw().toBuffer()
    return pixels.reduce((sum,p)=>sum+p,0)/pixels.length
  }
  await browser.wait(`${status}.frames>=20`)
  const dark=await brightness()
  async function switchLight(label) {
    const previous=await browser.evaluate(`originalVxgi.lightUpdates`)
    if (label==='Room lights') await click('3D view menu')
    await browser.evaluate(`timeSwitch(${JSON.stringify(label)})`)
    await click(label)
    if (label==='Room lights') await click('3D view menu')
    await browser.wait(`${status}!==originalVxgi || originalVxgi.lightUpdates>${previous}`,15000)
    assert.ok(await browser.evaluate(`${status}===originalVxgi`),'Switch must keep VXGI active')
    const latency=await browser.evaluate('switchLatency')
    console.log(label,'click to completed lighting frame',latency)
    assert.equal(latency.newShaders,0,'Switching a prepared lamp must reuse its shaders')
    const frames=await browser.evaluate('originalVxgi.frames')
    await browser.wait(`${status}!==originalVxgi || originalVxgi.frames>=${frames+12}`,15000)
    assert.ok(await browser.evaluate(`${status}===originalVxgi && originalVxgi.voxelBuilds===1`),'Reuse the existing voxel grid')
    return brightness()
  }
  const on=await switchLight('Light enabled'), off=await switchLight('Light enabled')
  const backOn=await switchLight('Light enabled')
  const allOff=await switchLight('Room lights'), allOn=await switchLight('Room lights')
  console.log('Rendered wall brightness',{dark,on,off,backOn,allOff,allOn})
  if (testHouse) assert.ok(on>dark && allOn>allOff,'The test-house wall responds to the lamp')
  else assert.ok(Math.min(on,backOn,allOn)>Math.max(dark,off,allOff)+20)
  assert.equal(await browser.evaluate(`document.querySelector('[aria-label="Light enabled"]').checked`),true)
  if (testHouse) console.log('Verified window_tests lighting toggles')
  else await verifyWallSwitch()
} finally {browser.close()}

async function verifyWallSwitch() {
  await browser.evaluate(`editorProps('LeftToolRail').onOpenModelSelector()`)
  await browser.wait(`!!editorProps('ModelSelector')`)
  await browser.evaluate(`editorProps('ModelSelector').onSelectModel('point-light')`)
  const plateId='portal-model-7c1ef3460bb3100c5c19514393a90126'
  await browser.wait(`editorProps('FloorplanCanvas').floors[0].models.some(m=>m.modelId==='${plateId}')`,20000)
  const plate=await browser.evaluate(`editorProps('FloorplanCanvas').floors[0].models.find(m=>m.modelId==='${plateId}')`)
  assert.ok(plate.linkedLightId && plate.linkedLightId!=='lamp' && plate.wallAttachment,'Auto plate must target the newly added lamp')
  console.log('Auto-mounted catalogue plate',plate.id,plate.wallAttachment)
  // Adding fixture geometry exits the old preview. Wait for the deferred
  // canvas to accept that edit before starting and timing the next preview.
  await browser.wait(`!${status} && !!perfScene().scene.getObjectByName('model-transform-${plate.id}')`)
  await browser.evaluate(`editorProps('ThreeDView').onClearSelection()`)
  await browser.evaluate(`window.placeCamera=distance=>{
    const floor=editorProps('FloorplanCanvas').floors[0], plate=floor.models.find(m=>m.modelId==='${plateId}')
    const wall=floor.walls.find(w=>w.id===plate.wallAttachment.wallId), a=plate.wallAttachment
    const camera=perfScene().camera, angle=Math.atan2(wall.end.y-wall.start.y,wall.end.x-wall.start.x)
    const nx=-Math.sin(angle)*a.side,nz=Math.cos(angle)*a.side
    const face=wall.thickness/2+.017
    const x=plate.position.x+nx*face,z=plate.position.y+nz*face,y=plate.height+.04
    camera.position.set(x+nx*distance,y,z+nz*distance)
    camera.lookAt(x,y,z);camera.updateMatrixWorld();perfScene().invalidate()
  };placeCamera(1.8)`)
  await click('3D view menu')
  await browser.evaluate(`const m=document.querySelector('[aria-label="Lighting mode"]');m.value='${mode}';m.dispatchEvent(new Event('change',{bubbles:true}))`)
  await click('3D view menu')
  await browser.wait(`${status}?.state==='ready' && ${status}.frames>=20`)
  await browser.evaluate(`window.originalVxgi=${status};placeCamera(1.8)`)
  const turnOff='Turn Point Light off',turnOn='Turn Point Light on'
  const button=label=>`document.querySelector('[aria-label="${label}"]')`
  await browser.wait(`(placeCamera(1.8),!!${button(turnOff)})`,15000)
  console.log('Control visible on the room side')
  await browser.evaluate('placeCamera(2.05)')
  await browser.wait(`!${button(turnOff)}`,5000)
  await browser.evaluate('placeCamera(-.6)')
  await new Promise(resolve=>setTimeout(resolve,250))
  assert.equal(await browser.evaluate(`!!${button(turnOff)}`),false)
  await browser.evaluate('placeCamera(1.95)')
  await browser.wait(`!!${button(turnOff)}`,5000)
  for (const [label,enabled] of [[turnOff,false],[turnOn,true]]) {
    const updates=await browser.evaluate('originalVxgi.lightUpdates')
    await browser.evaluate(`timeSwitch(${JSON.stringify(label)})`)
    const box=await browser.evaluate(`${button(label)}.getBoundingClientRect().toJSON()`)
    const mouse={x:box.x+box.width/2,y:box.y+box.height/2,button:'left',clickCount:1}
    await browser.call('Input.dispatchMouseEvent',{...mouse,type:'mousePressed',buttons:1})
    await browser.call('Input.dispatchMouseEvent',{...mouse,type:'mouseReleased',buttons:0})
    await browser.wait(`editorProps('FloorplanCanvas').floors[0].models.find(m=>m.id==='${plate.linkedLightId}').lightEnabled===${enabled}`,5000)
    await browser.wait(`${status}!==originalVxgi || originalVxgi.lightUpdates>${updates}`,15000)
    const frame=await browser.evaluate('originalVxgi.frames')
    await browser.wait(`${status}!==originalVxgi || originalVxgi.frames>=${frame+12}`,15000)
    const state=await browser.evaluate(`({same:${status}===originalVxgi, builds:${status}?.voxelBuilds,
      other:editorProps('FloorplanCanvas').floors[0].models.find(m=>m.id==='lamp').lightEnabled})`)
    assert.deepEqual(state,{same:true,builds:1,other:true},'Keep the other lamp and active renderer')
    const latency=await browser.evaluate('switchLatency')
    console.log(label,'click to completed lighting frame',latency)
    assert.equal(latency.newShaders,0,'The wall switch must reuse the prepared shaders')
  }
  console.log('Catalogue switch mounted, correct two-metre range, linked lamp toggled in VXGI')
}
