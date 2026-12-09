import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const points = [[0,0],[4,0],[4,2.2],[6,2.2],[6,5],[0,5],
  [0,3.9],[.46,3.9],[.46,2.6],[0,2.6]].map(([x,y])=>({x,y}))
const project = { activeFloorId:'room', wallKind:'external', floors:[
  {id:'basement',name:'Basement',elevation:-3,roomHeight:2.8,slabThickness:.2,walls:[],roofs:[],rooms:[],models:[]},{
  id:'room', name:'Corner', elevation:0, roomHeight:2.6, slabThickness:.2, roofs:[], rooms:[],
  walls:points.map((start,i)=>({id:'w'+i, kind:'external', start, end:points[(i+1)%points.length], height:2.6, thickness:.2})),
  models:[{id:'door',modelId:'panel-interior-door-closed',position:{x:.85,y:0},rotation:0,scale:1,wallAttachment:{wallId:'w0',offset:.85}},
    {id:'window',modelId:'window-three-pane',position:{x:6,y:3.7},rotation:Math.PI/2,scale:1,wallAttachment:{wallId:'w3',offset:1.5}}],
}] }
const out = 'node_modules/.cache/design-corner-shading'
mkdirSync(out,{recursive:true})
const browser = await lightingBrowser()
try {
  await browser.call('Emulation.setDeviceMetricsOverride',{width:1640,height:825,deviceScaleFactor:1,mobile:false})
  await browser.call('Page.addScriptToEvaluateOnNewDocument',{source: projectFileInputFixtureSource +
    `window.projectFileFixture=async()=>[{getFile:async()=>new File([${JSON.stringify(JSON.stringify(project))}],'corner.json')}]`})
  await browser.call('Page.navigate',{url:`http://127.0.0.1:${process.argv[2]??5173}/?lightingModel=design`})
  await browser.wait(`!!document.querySelector('[aria-label="Project menu"]')`)
  await browser.evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await browser.evaluate(`[...document.querySelectorAll('.project-menu-dropdown button')].find(b=>b.textContent==='Open from device...').click()`)
  await browser.wait(`document.querySelector('[aria-label="2D editing floor"]')?.value==='room'`)
  await browser.evaluate(`(async()=>{
    const {getEditorFiber,getEditorState}=await import('/tests/browser/rendererTestModules.ts')
    window.state3=getEditorState
    window.composer=()=>{let c;function visit(f){if(!f)return;if(f.ref?.current?.passes)c=f.ref.current;visit(f.child);visit(f.sibling)}visit(getEditorFiber());return c}
    window.mask=()=>{const s=state3(), mesh=s?.scene.getObjectByProperty('type','Mesh')
      if (!mesh) return
      let uniform
      s.scene.traverse(o=>{if(o.userData.houseDesignerRole==='wall-engine-render') {
        for(const m of o.material) uniform??=s.gl.properties.get(m).uniforms?.hdRoomMaskStrength
      }})
      return uniform
    }
  })()`)
  await browser.wait(`!!mask() && state3().scene.userData.progressiveStartup?.phase==='full' && !state3().scene.userData.shaderWarmupPending`,60000)
  await browser.evaluate(`window.pose=(position,target)=>{const s=state3(),c=s.camera;c.fov=68;c.updateProjectionMatrix();c.position.set(...position);c.lookAt(...target);c.updateMatrixWorld();s.invalidate()}`)
  const clip = await browser.evaluate(`(()=>{const r=state3().gl.domElement.getBoundingClientRect();return {x:r.left+5,y:r.top+50,width:Math.floor(r.width-10),height:Math.floor(r.height-112),scale:1}})()`)
  const samplePixels = points => browser.evaluate(`(()=>{
    const s=state3(), r=s.gl.domElement.getBoundingClientRect()
    return ${JSON.stringify(points)}.map(([x,y,z])=>{
      const p=s.camera.position.clone().set(x,y,z).project(s.camera)
      const col=Math.round((p.x+1)*r.width/2+r.left-${clip.x})
      const row=Math.round((1-p.y)*r.height/2+r.top-${clip.y})
      if(col<0 || col>=${clip.width} || row<0 || row>=${clip.height}) throw Error('Sample falls outside the captured view')
      return row*${clip.width}+col
    })
  })()`)
  const samples = []
  const enabledStrength = await browser.evaluate('mask().value')
  for (const [name,strength] of [['contact',0],['wall-mask',enabledStrength]]) {
    await browser.wait(`!document.querySelector('.viewport-preparing-overlay') && !state3().scene.userData.shaderWarmupPending &&
      !!state3().scene.getObjectByName('model-transform-door')`,60000)
    await browser.evaluate(`(async()=>{pose([2.03,1.4,3.79],[2,1.32,0]);mask().value=${strength};state3().scene.userData.displayEffectRevision++;
      state3().invalidate();for(let i=0;i<8;i++)await new Promise(requestAnimationFrame)})()`)
    await browser.wait(`!document.querySelector('.viewport-preparing-overlay') && !state3().scene.userData.shaderWarmupPending`,60000)
    const shot=Buffer.from((await browser.call('Page.captureScreenshot',{format:'png',clip})).data,'base64')
    writeFileSync(`${out}/${name}.png`,shot)
    samples.push(await sharp(shot).greyscale().raw().toBuffer())
  }
  const darker = samples[0].reduce((n,v,i)=>n+Number(v-samples[1][i]>=3),0)
  if(darker < samples[0].length*.005) console.log(await browser.evaluate(`(()=>{const summary=[];state3().scene.traverse(o=>{if(o.userData.houseDesignerRole==='wall-engine-render')summary.push([o.userData.floorId,o.geometry.getAttribute('hdRoomMaskUv')?.array.some(Boolean),o.geometry.getAttribute('position').count,mask().value])});return summary})()`))
  assert.ok(darker>samples[0].length*.005, 'broad shading must produce a visible difference in the interior')
  // Probe the centre, sides, and upper corner of the same wall. The door
  // splits its triangles but must not move the highlight towards the jamb.
  const pixels = await samplePixels([[2,1.3,.101],[3.65,1.3,.101],[3.65,2.45,.101],[.85,1.3,.12],[2,0,1]])
  const [middle,side,corner,door,floor] = pixels.map(i=>samples[0][i]-samples[1][i])
  assert.ok(Math.abs(middle)<=1 && side>=3 && corner>side+2, JSON.stringify({middle,side,corner}))
  assert.ok([door,floor].every(delta=>Math.abs(delta)<=1), JSON.stringify({door,floor}))
  const ceilingSamples = []
  for (const strength of [0,enabledStrength]) {
    await browser.evaluate(`(async()=>{pose([2.6,.72,4.6],[2.8,2.58,1.45]);mask().value=${strength};
      state3().scene.userData.displayEffectRevision++;state3().invalidate();
      for(let i=0;i<8;i++)await new Promise(requestAnimationFrame)})()`)
    const shot=Buffer.from((await browser.call('Page.captureScreenshot',{format:'png',clip})).data,'base64')
    writeFileSync(`${out}/ceiling-${strength ? 'shaded' : 'contact'}.png`,shot)
    ceilingSamples.push(await sharp(shot).greyscale().raw().toBuffer())
  }
  const ceilingPixels = await samplePixels([[2.4,2.58,1.75],[2,2.58,.30],[3.70,2.58,.30],[3.78,2.58,2.37],[3.99,2.58,2.42]])
  const [centre,edge,recess,...tip] = ceilingPixels.map(i=>ceilingSamples[0][i]-ceilingSamples[1][i])
  assert.ok(Math.abs(centre)<=1 && edge>=3 && recess>edge+1 && tip.every(d=>Math.abs(d)<=2),
    JSON.stringify({centre,edge,recess,tip}))
  // A shallow boxed-out wall brings a recessed corner within the shading
  // radius of its projecting tip. Compare that ceiling with contact AO held on.
  const returnSamples = []
  for (const strength of [0, enabledStrength]) {
    await browser.evaluate(`(async()=>{pose([3.7,1.2,4.25],[.55,2.35,2.6]);mask().value=${strength};
      state3().scene.userData.displayEffectRevision++;state3().invalidate();
      for(let i=0;i<8;i++)await new Promise(requestAnimationFrame)})()`)
    const shot = Buffer.from((await browser.call('Page.captureScreenshot',{format:'png',clip})).data,'base64')
    writeFileSync(`${out}/shallow-return-${strength ? 'shaded' : 'contact'}.png`,shot)
    returnSamples.push(await sharp(shot).greyscale().raw().toBuffer())
  }
  const returnPixels = await samplePixels([[.60,2.58,2.49],[.61,2.58,2.54],[.61,2.58,2.47],
    [.73,2.58,2.44],[.73,2.58,2.56],[.22,2.58,2.25]])
  const returnShade = returnPixels.map(i => returnSamples[0][i] - returnSamples[1][i])
  assert.ok(returnShade.slice(0,5).every(delta => Math.abs(delta) <= 2) && returnShade[5] >= 6,
    'A shallow projecting tip should stay clear while the nearby back wall shades the ceiling: ' + returnShade)
  await browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
  await browser.evaluate(`document.querySelector('[aria-label="Design ambient occlusion"]').click()`)
  await browser.wait(`mask().value===0 && composer().passes.some(p=>'renderTransparency' in p && !p.enabled)`,5000)
  await browser.evaluate(`document.querySelector('[aria-label="Design ambient occlusion"]').click()`)
  await browser.wait(`mask().value>0 && composer().passes.some(p=>'renderTransparency' in p && p.enabled)`,5000)
  await browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
  const edgeSamples = []
  for (const enabled of [true, false]) {
    if (!enabled) {
      await browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
      await browser.evaluate(`document.querySelector('[aria-label="Design ambient occlusion"]').click()`)
      await browser.wait('mask().value===0')
      await browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
    }
    await browser.evaluate(`(async()=>{pose([2.3,1.4,4.65],[3.94,1.32,2.2]);for(let i=0;i<8;i++)await new Promise(requestAnimationFrame)})()`)
    const shot = Buffer.from((await browser.call('Page.captureScreenshot', {format:'png',clip})).data,'base64')
    writeFileSync(`${out}/projecting-edge-${enabled ? 'on' : 'off'}.png`,shot)
    edgeSamples.push(await sharp(shot).greyscale().raw().toBuffer())
  }
  const edgePixels = await samplePixels([[3.899,1.35,2.22],[4.00,1.35,2.301]])
  const edgeDarkening = edgePixels.map(i=>edgeSamples[1][i]-edgeSamples[0][i])
  assert.ok(edgeDarkening.every(d => Math.abs(d)<=2), 'both projecting faces should stay bright: '+edgeDarkening)
  assert.deepEqual(browser.errors,[])
  console.log('PASS interior comparison and AO toggle;', darker, 'pixels darkened by at least three levels')
} finally { browser.close() }
