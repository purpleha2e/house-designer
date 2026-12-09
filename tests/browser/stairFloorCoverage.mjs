import assert from 'node:assert/strict'
import { createStairDesign } from '../../src/stairDesign.ts'
import { stairDefinition } from '../../src/stairDefinition.ts'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'
import { projectDownloadFixtureSource } from './projectDownloadFixture.mjs'

const definition = stairDefinition('custom-stairs-test', 'Test stairs', createStairDesign())
const corners = [[0,0],[6,0],[6,6],[0,6]].map(([x,y]) => ({x,y}))
const floors = ['ground','upper'].map((id,i) => ({
  id, name:id, elevation:i*2.7, roomHeight:2.4, slabThickness:.3, rooms:[], roofs:[],
  walls:corners.map((start,j) => ({id:id+j,kind:'external',height:2.4,thickness:.2,start,end:corners[(j+1)%4]})),
  models:i ? [] : [{id:'flight',modelId:definition.id,position:{x:3,y:3},rotation:0,scale:1}],
}))
const project = {activeFloorId:'ground',floors,modelDefinitions:[definition],wallKind:'internal',threeDView:{floorViewId:'all'}}
const browser = await lightingBrowser()
try {
  await browser.call('Emulation.setDeviceMetricsOverride',{width:1500,height:900,deviceScaleFactor:1,mobile:false})
  await browser.call('Page.addScriptToEvaluateOnNewDocument',{source:projectFileInputFixtureSource + projectDownloadFixtureSource +
    `window.projectFileFixture=async()=>[{getFile:async()=>new File([window.savedStairs ?? ${JSON.stringify(JSON.stringify(project))}],'stairs.json')}];
      window.projectDownloadFixture=async()=>({name:'stairs.json',createWritable:async()=>({
        write:async text=>{window.savedStairs=text},close:async()=>{}
      })})`})
  await browser.call('Page.navigate',{url:`http://127.0.0.1:${process.argv[2] ?? 5173}/tests/browser/editorRegression.html`})
  await browser.wait('!!window.perfScene?.()')
  await browser.evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await browser.wait(`!!document.querySelector('.project-menu-dropdown button')`)
  await browser.evaluate(`[...document.querySelectorAll('.project-menu-dropdown button')].find(b=>b.textContent==='Open from device...').click()`)
  await browser.wait(`document.querySelector('[aria-label="2D editing floor"]')?.value==='ground' &&
    !!perfScene()?.scene.getObjectByName('model-transform-flight')`)
  const point = await browser.evaluate(`(()=>{const stage=recoveryKonva.stages[0],r=stage.container().getBoundingClientRect();
    return {x:r.x+stage.x()+180*stage.scaleX(),y:r.y+stage.y()+180*stage.scaleY()}})()`)
  for (const [type,buttons] of [['mousePressed',2],['mouseReleased',0]]) {
    await browser.call('Input.dispatchMouseEvent',{type,...point,button:'right',buttons,clickCount:1})
  }
  await browser.wait(`!!document.querySelector('.canvas-context-menu')`)
  await browser.evaluate(`[...document.querySelectorAll('.canvas-context-menu button')].find(b=>b.textContent==='Properties').click()`)
  await browser.wait(`!!document.querySelector('#stair-floor-coverage')`)
  await browser.evaluate(`(async()=>{
    const {Raycaster,Vector3}=await import('/tests/browser/rendererTestModules.ts')
    window.coverageSlider=()=>document.querySelector('#stair-floor-coverage')
    window.bevelAt=z=>{
      const meshes=[]
      perfScene()?.scene.traverse(o=>{if(o.userData.houseDesignerStairCoverChamfer){o.updateWorldMatrix(true,false);meshes.push(o)}})
      return new Raycaster(new Vector3(3,2,z),new Vector3(0,1,0),0,1).intersectObjects(meshes,false)[0]?.point.y
    }
    window.solidAt=(z,ceiling)=>{
      const s=perfScene(),ray=new Raycaster(new Vector3(3,ceiling?2:3,z),new Vector3(0,ceiling?1:-1,0),0,1)
      const meshes=[]
      s?.scene.traverse(o=>{if((ceiling?['room-ceiling-finish']:['room-floor-finish','room-floor-base'])
        .includes(o.userData.houseDesignerRole)){o.updateWorldMatrix(true,false);meshes.push(o)}})
      return ray.intersectObjects(meshes,false).length>0
    }
  })()`)
  await browser.wait(`solidAt(.6,true) && solidAt(.6,false)`)
  for (const [value,atFoot,atHead] of [[0,false,false],[25,true,false],[100,true,true],[0,false,false],[25,true,false]]) {
    await browser.evaluate(`(()=>{const slider=coverageSlider();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,'${value}');
      slider.dispatchEvent(new Event('input',{bubbles:true}))})()`)
    await browser.wait(`coverageSlider()?.value==='${value}' && [true,false].every(ceiling =>
      solidAt(1.45,ceiling)===${atFoot} && solidAt(4.6,ceiling)===${atHead})`,30000)
  }
  await browser.evaluate(`{const input=document.getElementById('stair-cover-distance');input.focus();input.select()}`)
  await browser.call('Input.insertText', { text: '0.90' })
  await browser.wait(`document.activeElement.id==='stair-cover-distance' && coverageSlider().value==='24'`)
  await browser.call('Input.insertText', { text: '5' })
  const pitch = definition.stairDesign.totalRise / (definition.stairDesign.going * definition.stairDesign.riserCount)
  const edge = 3 - definition.depth / 2 + .905
  const preciseGeometry = `solidAt(${edge - .001},false) && !solidAt(${edge + .001},false) &&
    !solidAt(${edge - .2},true) && Math.abs(bevelAt(${edge - .2}) - ${2.7 - .2*pitch}) < .0001 &&
    Math.abs(bevelAt(${edge - .1}) - ${2.7 - .1*pitch}) < .0001`
  await browser.wait(`document.activeElement.id==='stair-cover-distance' && (${preciseGeometry})`,30000)
  const menuAction = async label => {
    await browser.evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
    await browser.wait(`!!document.querySelector('.project-menu-dropdown button')`)
    await browser.evaluate(`[...document.querySelectorAll('.project-menu-dropdown button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}).click()`)
  }
  await menuAction('Save to device')
  await browser.wait(`typeof savedStairs==='string'`)
  assert.ok(Math.abs(await browser.evaluate(`JSON.parse(savedStairs).floors[0].models[0].stairFloorCoverage`) - .905 / definition.depth * 100) < .000001)
  await menuAction('Open from device...')
  await browser.wait(`!!perfScene() && !coverageSlider() && (${preciseGeometry})`,30000)
  assert.deepEqual(browser.errors,[])
  console.log('PASS stair Properties slider, millimetre distance, bevel pitch and saved geometry')
} finally {browser.close()}
