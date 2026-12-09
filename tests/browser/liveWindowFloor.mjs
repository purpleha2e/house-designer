import assert from 'node:assert/strict'
import sharp from 'sharp'
import {lightingBrowser} from './lightingHarness.mjs'
import {projectFileInputFixtureSource} from './projectFileInputFixture.mjs'

const origin = process.env.LIVE_GI_ORIGIN ?? 'http://127.0.0.1:5196'
const browser = await lightingBrowser({browserFlags:['--enable-unsafe-webgpu']})
try {
  await browser.call('Page.addScriptToEvaluateOnNewDocument',{source:projectFileInputFixtureSource+
    `\nwindow.projectFileFixture=async()=>[{getFile:async()=>new File([await (await fetch('/window_tests.json')).text()],'window_tests.json')}]`})
  await browser.call('Page.navigate',{url:origin+'/tests/browser/editorRegression.html'})
  await browser.wait('!!window.perfScene?.() && !!document.querySelector(\'[aria-label="Project menu"]\')')
  await browser.evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Open from device...').click()`)
  await browser.wait(`(() => {
    [...document.querySelectorAll('dialog button')].find(b=>/discard changes and open/i.test(b.textContent))?.click()
    return document.body.textContent.includes('window_tests /') && perfScene()?.scene.userData.progressiveStartup?.phase==='full'
  })()`)
  const clip = await browser.evaluate(`perfScene().gl.domElement.getBoundingClientRect().toJSON()`)
  async function capture(label) {
    const {data} = await browser.call('Page.captureScreenshot',{format:'png',clip:{x:clip.x,y:clip.y,width:clip.width,height:clip.height,scale:1}})
    const image=sharp(Buffer.from(data,'base64'))
    if(process.env.LIVE_GI_CAPTURES) await image.png().toFile(process.env.LIVE_GI_CAPTURES+'/'+label+'.png')
    return image
  }
  if (process.env.LIVE_GI_CAPTURES) await capture('design')
  await browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
  await browser.evaluate(`const mode=document.querySelector('[aria-label="Lighting mode"]');mode.value='live';mode.dispatchEvent(new Event('change',{bubbles:true}));
    document.querySelector('[aria-label="3D view menu"]').click()`)
  await browser.wait(`['ready','error'].includes(perfScene()?.scene.userData.vxgiViewport?.state)`)
  const status='perfScene().scene.userData.vxgiViewport'
  assert.equal(await browser.evaluate(status+'.state'),'ready')
  await browser.wait(status+'.frames>=20')
  const image=await capture('live')
  const {width,height}=await image.metadata()
  async function patch(x,y,w,h) {
    const crop={left:Math.round(x*width),top:Math.round(y*height),width:Math.round(w*width),height:Math.round(h*height)}
    return image.clone().extract(crop).greyscale().raw().toBuffer({resolveWithObject:true})
  }
  const floor=await patch(.12,.64,.58,.17)
  const sorted=floor.data.sort()
  const quantile=q=>sorted[Math.floor(q*sorted.length)]
  const ceiling=await patch(.30,.095,.37,.115)
  let roughness=0
  const {width:cw,height:ch}=ceiling.info, pixels=ceiling.data
  for(let y=1;y<ch-1;y++) for(let x=1;x<cw-1;x++) {
    const i=x+y*cw
    roughness+=Math.abs(4*pixels[i]-pixels[i-1]-pixels[i+1]-pixels[i-cw]-pixels[i+cw])/4
  }
  roughness/=(cw-2)*(ch-2)
  console.log('Shaded oak and flat ceiling',{floorMedian:quantile(.5),floorContrast:quantile(.9)-quantile(.1),ceilingRoughness:roughness})
  assert.ok(quantile(.5)>48 && quantile(.9)-quantile(.1)>12,'Shaded floorboards must retain their colour and grain')
  assert.ok(roughness<.85,'The painted ceiling should be smooth at pixel scale')

  if (process.argv.includes('--fullscreen')) {
    await browser.call('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false})
    const rect=await browser.evaluate(`document.querySelector('[aria-label="Enter fullscreen"]').getBoundingClientRect().toJSON()`)
    const mouse={x:rect.x+rect.width/2,y:rect.y+rect.height/2,button:'left',clickCount:1}
    await browser.call('Input.dispatchMouseEvent',{...mouse,type:'mousePressed',buttons:1})
    await browser.call('Input.dispatchMouseEvent',{...mouse,type:'mouseReleased',buttons:0})
    await browser.wait('!!document.fullscreenElement')
  }
  const motion=await browser.evaluate(`(async()=>{
    const {camera,scene}=perfScene(), initial=camera.position.clone(), status=scene.userData.vxgiViewport
    const builds=status.voxelBuilds, bins=[]
    for(let n=0;n<6;n++) {
      const frames=status.frames, start=performance.now()
      while(performance.now()-start<1000) {
        await new Promise(requestAnimationFrame)
        camera.position.z=initial.z+.4*Math.sin((n+(performance.now()-start)/1000)*Math.PI/3)
        camera.updateMatrixWorld()
      }
      bins.push((status.frames-frames)*1000/(performance.now()-start))
    }
    return {fps:bins,builds:status.voxelBuilds-builds}
  })()`)
  console.log('Camera navigation',motion)
  assert.equal(motion.builds,0)
  assert.ok(Math.min(...motion.fps.slice(1))>=30,'Continuous camera movement must sustain 30 FPS')
} finally {browser.close()}
