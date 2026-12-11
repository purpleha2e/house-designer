import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'
import { doorDefinition, doorTypePreset } from '../../src/doorDesign.ts'

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5182'
const door = doorDefinition('test-bifold', 'Folding door', { ...doorTypePreset('bifold'), foldPanels: 4 })
const table = { id:'test-table', name:'Test table', category:'Furniture', color:'#8a481c', shape:'box', width:1.3, depth:.8, height:.75 }
const project = {
  activeFloorId:'ground', wallKind:'external', sunPosition:{ azimuth:Math.PI/2, elevation:.6, strength:1 },
  modelDefinitions:[door, table],
  floors:[{
    id:'ground', name:'Ground', elevation:0, roomHeight:2.8, slabThickness:.2, rooms:[], roofs:[],
    walls:[{ id:'wall', kind:'external', start:{ x:6, y:4 }, end:{ x:12, y:4 }, thickness:.25, height:2.8 }],
    models:[
      { id:'folding-door', modelId:door.id, position:{ x:9, y:4 }, rotation:0, scale:1,
        wallAttachment:{ wallId:'wall', side:1, offset:3 }, doorLeafAngles:[0,0] },
      { id:'table', modelId:table.id, position:{ x:9, y:6.3 }, rotation:0, scale:1 },
    ],
  }],
}
const browser = await lightingBrowser({ browserFlags:['--enable-unsafe-webgpu'] })
const { call, evaluate, wait } = browser
const status = 'perfScene()?.scene.userData.vxgiViewport'
const visible = 'document.querySelector(\'canvas[aria-label="VXGI preview"]\')?.hidden === false'
const menu = "document.querySelector('[aria-label=\"3D view menu\"]').click()"

try {
  await call('Page.addScriptToEvaluateOnNewDocument', { source:`${projectFileInputFixtureSource}
    window.projectFileFixture = async () => [{
      getFile: async () => new File([${JSON.stringify(JSON.stringify(project))}], 'vxgi-edits.house.json')
    }]` })
  await call('Page.navigate', { url:origin+'/tests/browser/editorRegression.html' })
  await wait(`!!window.perfScene?.() && !!document.querySelector('[aria-label="Project menu"]')`)
  await evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Open from device...').click()`)
  await wait(`(() => {
    [...document.querySelectorAll('dialog button')].find(b=>/discard changes and open/i.test(b.textContent))?.click()
    return document.body.textContent.includes('vxgi-edits / Ground') && perfScene()?.scene.userData.progressiveStartup?.phase === 'full'
  })()`)
  await evaluate(`(() => {
    const {camera,invalidate}=perfScene()
    camera.position.set(9,1.32,8)
    camera.lookAt(9,1.15,4)
    camera.updateMatrixWorld()
    invalidate()
  })()`)
  await evaluate(menu)
  await evaluate(`(() => {
    const select=document.querySelector('[aria-label="Lighting mode"]')
    select.value='vxgi'
    select.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  await evaluate(menu)
  await wait(`${status}?.state === 'ready' && ${visible}`)
  await evaluate(`window.initialVxgi = ${status}`)
  const doorButton = "document.querySelector('.nearby-door-control button')"
  await wait(`${doorButton}?.textContent === 'Open folding doors'`)
  await evaluate(`${doorButton}.click()`)
  await wait(`${status}?.transformUpdates > 0`)
  assert.ok(await evaluate(`${status} === initialVxgi && ${visible}`))
  await wait(`${status}?.voxelBuilds === 2`)
  assert.ok(await evaluate(`${status} === initialVxgi && ${visible}`))
  await wait(`${doorButton}?.textContent === 'Close folding doors' &&
    Math.abs(perfScene().scene.getObjectByName('door-leaf-3').rotation.y) > 1`)
  console.log('Folding door animates and refreshes lighting in the existing VXGI viewport')

  const point = await evaluate(`(() => {
    const {camera,gl,invalidate}=perfScene()
    camera.position.set(9,4,9.8)
    camera.lookAt(9,.65,6.3)
    camera.updateMatrixWorld()
    invalidate()
    const project=p=>{
      const r=gl.domElement.getBoundingClientRect()
      p.project(camera)
      return {x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2}
    }
    window.projectVxgiPoint=project
    return project(camera.position.clone().set(9,.75,6.3))
  })()`)
  await wait(`!${doorButton}`)
  const mouse = (type, point, buttons) => call('Input.dispatchMouseEvent', { type, ...point, button:'left', buttons, clickCount:1 })
  await mouse('mousePressed', point, 1)
  await mouse('mouseReleased', point, 0)
  await wait(`(() => {
    perfScene().scene.traverse(o=>{if(o.isTransformControls && o.object?.name==='model-transform-table') window.tableControl=o})
    return !!window.tableControl
  })()`)
  const handle = await evaluate(`(() => {
    const mesh=tableControl.gizmo.gizmo.translate.children.find(o=>o.name==='X' && o.visible && o.isMesh)
    mesh.geometry.computeBoundingBox()
    const point=mesh.geometry.boundingBox.getCenter(perfScene().camera.position.clone()).applyMatrix4(mesh.matrixWorld)
    return projectVxgiPoint(point)
  })()`)
  const previous = await evaluate(`${status}.transformUpdates`)
  await mouse('mouseMoved', handle, 0)
  await mouse('mousePressed', handle, 1)
  for (let x=8; x<=48; x+=8) await mouse('mouseMoved', { x:handle.x+x, y:handle.y }, 1)
  await wait(`${status}?.transformUpdates > ${previous} && tableControl.dragging`)
  assert.ok(await evaluate(`${status} === initialVxgi && ${visible} && ${status}.voxelBuilds === 2`))
  await mouse('mouseReleased', { x:handle.x+48, y:handle.y }, 0)
  await wait(`${status}?.voxelBuilds === 3`)
  assert.ok(await evaluate(`${status} === initialVxgi && ${visible} && tableControl.object.position.x > 9.1`))
  console.log('Furniture follows the gizmo and refreshes lighting after the drag')

  await evaluate(`window.editorProps = predicate => {
    const root = document.getElementById('root')
    const key = Object.keys(root).find(key => key.startsWith('__reactContainer$'))
    const find = fiber => fiber && (predicate(fiber.memoizedProps) ? fiber.memoizedProps :
      find(fiber.child) || find(fiber.sibling))
    return find(root[key].stateNode.current)
  }
  window.viewProps = () => editorProps(props => props?.onSelectSurface && props.floors)
  window.finishCanvas = document.querySelector('canvas[aria-label="VXGI preview"]')
  window.finishBefore = initialVxgi.finishUpdates
  window.finishRefreshes = 0
  new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType === Node.ELEMENT_NODE && node.matches('.lighting-preparing-overlay[data-lighting-mode="vxgi"]')) finishRefreshes++
    }
  }).observe(document.querySelector('.three-host'), { childList:true })
  viewProps().onSelectSurface({ type:'wall-face', floorId:'ground', wallId:'wall', side:1 })`)
  await wait(`!!editorProps(props => props?.onApplyMaterial && props.selectedSurface?.type === 'wall-face')`)
  await evaluate(`editorProps(props => props?.onApplyMaterial && props.selectedSurface?.type === 'wall-face')
    .onApplyMaterial({ materialId:'dulux-blush-matt', customColor:'#ff2020', textureScale:1, textureRotation:0, wallMode:'full', wallSide:'both' })`)
  await wait(`initialVxgi.finishUpdates > finishBefore`)
  assert.ok(await evaluate(`${status} === initialVxgi && ${visible} &&
    document.querySelector('canvas[aria-label="VXGI preview"]') === finishCanvas`))
  assert.ok(await evaluate(`viewProps().surfaceAssignments.some(assignment => assignment.materialId === 'dulux-blush-matt')`))
  await evaluate(`window.finishBefore = initialVxgi.finishUpdates; window.wallsBeforeFinish = viewProps().floors[0].walls`)
  const region = door.materialRegions[0].id
  await evaluate(`viewProps().onUpdateModel('folding-door', { materialOverrides:{ ${JSON.stringify(region)}:'dulux-green-matt' } })`)
  await wait(`initialVxgi.finishUpdates > finishBefore`)
  assert.ok(await evaluate(`${status} === initialVxgi && ${visible} &&
    document.querySelector('canvas[aria-label="VXGI preview"]') === finishCanvas`))
  assert.ok(await evaluate(`viewProps().floors[0].walls === wallsBeforeFinish &&
    viewProps().floors[0].models.find(model => model.id === 'folding-door').materialOverrides[${JSON.stringify(region)}] === 'dulux-green-matt'`))
  assert.equal(await evaluate('finishRefreshes'), 0, 'Applying a finish should keep presenting VXGI')
  console.log('Wall and fitted door finishes refresh the selected VXGI preview')
} finally { browser.close() }
