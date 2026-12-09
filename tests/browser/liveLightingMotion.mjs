import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'

const project = process.argv[2] ?? 'montys_room.json'
const origin = process.env.LIVE_GI_ORIGIN ?? 'http://127.0.0.1:5196'
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
const state = 'perfScene()?.scene.userData.vxgiViewport'
async function waitFor(test, timeout = 120000) {
  const start = Date.now()
  while (!await browser.evaluate(test)) {
    if (Date.now()-start > timeout) throw Error(test+' '+JSON.stringify(await browser.evaluate('window.perfScene?.()?.scene.userData.vxgiViewport'))+' '+browser.errors.slice(-2))
    await new Promise(r => setTimeout(r, 150))
  }
}
try {
  if (process.argv.includes('--fullscreen')) await browser.call('Emulation.setDeviceMetricsOverride',
    {width:1920,height:1080,deviceScaleFactor:1,mobile:false})
  await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}
    window.projectFileFixture=async()=>[{getFile:async()=>new File([await (await fetch(${JSON.stringify('/'+project)})).text()],${JSON.stringify(project)})}]` })
  await browser.call('Page.navigate',{url:origin+'/tests/browser/editorRegression.html'})
  await waitFor(`!!window.perfScene?.() && !!document.querySelector('[aria-label="Project menu"]')`)
  await browser.evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Open from device...').click()`)
  await waitFor(`(() => {
    [...document.querySelectorAll('dialog button')].find(b=>/discard changes and open/i.test(b.textContent))?.click()
    return document.body.textContent.includes(${JSON.stringify(project.replace('.json','')+' /')}) && perfScene()?.scene.userData.progressiveStartup?.phase === 'full'
  })()`)
  if (project.startsWith('springfield')) await browser.evaluate(`const c=perfScene().camera;c.position.set(9.45,1.4,4.05);c.lookAt(5.1,1.3,3.65);c.updateMatrixWorld()`)
  if (process.argv.includes('--fullscreen')) {
    const rect=await browser.evaluate(`document.querySelector('[aria-label="Enter fullscreen"]').getBoundingClientRect().toJSON()`)
    const mouse={x:rect.x+rect.width/2,y:rect.y+rect.height/2,button:'left',clickCount:1}
    await browser.call('Input.dispatchMouseEvent',{...mouse,type:'mousePressed',buttons:1})
    await browser.call('Input.dispatchMouseEvent',{...mouse,type:'mouseReleased',buttons:0})
    await waitFor('!!document.fullscreenElement')
  }
  const start = Date.now()
  await browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
  await browser.evaluate(`const m=document.querySelector('[aria-label="Lighting mode"]');m.value='live';m.dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[aria-label="3D view menu"]').click()`)
  await waitFor(`${state}?.state === 'ready' || ${state}?.state === 'error'`,180000)
  const initial=await browser.evaluate(state)
  assert.equal(initial.state,'ready',JSON.stringify(initial))
  console.log('First live frame',Date.now()-start,initial)
  const navigation = await browser.evaluate(`(async () => {
    const {camera,scene} = perfScene(), status = scene.userData.vxgiViewport
    const canvas = document.querySelector('canvas[aria-label="Real-time lighting"]')
    const start = camera.position.clone(), facing = camera.quaternion.clone()
    const times = []
    let count = status.frames
    Object.defineProperty(status,'frames',{configurable:true,get:()=>count,set:n=>{count=n;times.push(performance.now())}})
    const began = performance.now(), builds = status.voxelBuilds
    while (performance.now()-began < 8000) {
      await new Promise(requestAnimationFrame)
      const t=(performance.now()-began)*Math.PI/4000
      camera.position.copy(start)
      camera.quaternion.copy(facing)
      camera.translateX(.55*Math.sin(t))
      camera.translateZ(-.8*(1-Math.cos(t)))
      camera.rotateY(.45*Math.sin(t))
      camera.updateMatrixWorld()
    }
    camera.position.copy(start); camera.quaternion.copy(facing); camera.updateMatrixWorld()
    Object.defineProperty(status,'frames',{value:count,writable:true,configurable:true})
    const timespan=times.at(-1)-times[0]
    const minimumSecond=Math.min(...times.filter(time=>time+1000<=times.at(-1)).map(time=>times.filter(t=>t>=time&&t<time+1000).length))
    const gaps=times.slice(1).map((time,i)=>time-times[i]).sort((a,b)=>a-b)
    const adapter=await navigator.gpu.requestAdapter()
    return {fps:1000*(times.length-1)/timespan,p95:gaps[Math.floor(gaps.length*.95)],worst:gaps.at(-1),minimumSecond,frames:times.length,
      rebuilds:status.voxelBuilds-builds,renderSize:[canvas.width,canvas.height],viewport:[canvas.clientWidth,canvas.clientHeight],gpu:adapter?.info?.description||adapter?.info?.architecture}
  })()`)
  console.log('Camera navigation', navigation)
  const bounds = await browser.evaluate(`document.querySelector('[aria-label="Real-time lighting"]').getBoundingClientRect().toJSON()`)
  mkdirSync('tmp/live-gi',{recursive:true})
  const {data} = await browser.call('Page.captureScreenshot',{format:'png',clip:{x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height,scale:1}})
  writeFileSync('tmp/live-gi/'+project.replace('.json','.png'),Buffer.from(data,'base64'))
  const pad=await browser.evaluate(`document.querySelector('[aria-label="Move light source"]').getBoundingClientRect().toJSON()`)
  const center={x:pad.x+pad.width/2,y:pad.y+pad.height/2}
  await browser.call('Input.dispatchMouseEvent',{type:'mousePressed',...center,button:'left',buttons:1,clickCount:1})
  const result=await browser.evaluate(`(async()=>{
    const scene=perfScene().scene, status=scene.userData.vxgiViewport, pad=document.querySelector('[aria-label="Move light source"]')
    const models=[];scene.traverse(o=>{if(o.name.startsWith('model-transform-') && !o.userData.indirectLightModel)models.push(o)})
    const model=models.find(o=>/bed|sofa|portal-model/.test(o.userData.lightingModelId)) ?? models[0]
    const x=model?.position.x
    let frames=status.frames,times=[]
    Object.defineProperty(status,'frames',{configurable:true,get:()=>frames,set:n=>{frames=n;times.push(performance.now())}})
    const run=async moving=>{
      const began=performance.now(), updates=moving?status.transformUpdates:status.lightUpdates
      times=[]
      while(performance.now()-began<4500){
        await new Promise(requestAnimationFrame)
        const a=(performance.now()-began)*.002
        if(moving){model.position.x=x+.6*Math.sin(a);model.updateWorldMatrix(true,true)}
        else pad.dispatchEvent(new PointerEvent('pointermove',{bubbles:true,pointerId:1,buttons:1,clientX:${center.x}+26*Math.cos(a),clientY:${center.y}+26*Math.sin(a)}))
      }
      const gaps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b)
      return {fps:1000*(times.length-1)/(times.at(-1)-times[0]),p95:gaps[Math.floor(gaps.length*.95)],worst:gaps.at(-1),frames:times.length,updates:(moving?status.transformUpdates:status.lightUpdates)-updates}
    }
    await run(false)
    const sunlight=await run(false), furniture=model?await run(true):undefined
    if(model)model.position.x=x
    Object.defineProperty(status,'frames',{value:frames,writable:true,configurable:true})
    return {sunlight,furniture,status:{...status},model:model?.userData.lightingModelId}
  })()`)
  await browser.call('Input.dispatchMouseEvent',{type:'mouseReleased',...center,button:'left',buttons:0,clickCount:1})
  await browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
  await browser.evaluate(`window.liveBeforeSwitch=perfScene().scene.userData.vxgiViewport`)
  const beforeSwitch=await browser.evaluate(state)
  const switchStarted=Date.now()
  await browser.evaluate(`document.querySelector('[aria-label="Room lights"]').click()`)
  await waitFor(`${state}?.lightUpdates > ${beforeSwitch.lightUpdates}`,30000)
  result.lightSwitchMs=Date.now()-switchStarted
  assert.equal(await browser.evaluate(`window.liveBeforeSwitch===${state}`),true,'The room light switch must keep the renderer')
  assert.equal((await browser.evaluate(state)).voxelBuilds,initial.voxelBuilds)
  result.firstFrameMs=initial.firstFrameMs
  result.navigation=navigation
  writeFileSync('tmp/live-gi/'+project.replace('.json','-motion.json'),JSON.stringify(result,null,2))
  console.log(JSON.stringify(result,null,2))
  assert.ok(result.sunlight.updates>10 && result.furniture?.updates>10)
  assert.equal(result.status.voxelBuilds,initial.voxelBuilds)
  assert.ok(navigation.fps>=30 && navigation.minimumSecond>=30 && navigation.p95<34,'30 fps navigation target')
  assert.equal(navigation.rebuilds,0,'Camera movement must reuse the lighting volume')
} finally { browser.close() }
