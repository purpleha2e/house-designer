import assert from 'node:assert/strict'
import { fitBayWindowToWalls, makeFittedBayParts } from '../../src/bayWindowPlacement.ts'
import { createWindowDesign, windowDefinition } from '../../src/windowDesign.ts'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const corners = [[1,2], [3,2], [4,1], [6,1], [7,2], [9,2], [9,6], [1,6]].map(([x,y]) => ({ x,y }))
const walls = corners.map((start,i) => ({ id:'wall-'+i, kind:'external', start, end:corners[(i+1)%corners.length],
  height:2.6, thickness:.3 }))
const design = { ...createWindowDesign(), style:'bay', bayInstallation:'in-walls', width:2.6, frameDetail:'detailed' }
const variety = windowDefinition('bay-test', 'Test bay', design)
let serial = 0
const parts = makeFittedBayParts(variety, fitBayWindowToWalls(design, walls, 'wall-2'), 'placed-bay', () => 'part-'+ ++serial)
const floor = { id:'ground', name:'Ground', elevation:0, roomHeight:2.6, slabThickness:.2, rooms:[], roofs:[],
  models:parts.map(part => part.instance), walls }
const grain = { id:'local-material-window-grain', manufacturer:'Test', productName:'Oak grain', category:'paint',
  pbr:{ roughness:.72, baseColorTextureUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGNYUBFwfX0tA4QCAC9rBtcYg5syAAAAAElFTkSuQmCC' } }
const project = { activeFloorId:floor.id, wallKind:'external', floors:[floor], modelDefinitions:[variety,...parts.map(p=>p.definition)], materialDefinitions:[grain] }
const browser = await lightingBrowser()
const button = label => `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)})`
const click = label => browser.evaluate(`(${button(label)}).click()`)
const atHeight = height => `plan().activeFloor.models.every(m=>Math.abs(m.wallOpeningBottom-${height})<1e-6) &&
  plan().activeFloor.walls.flatMap(w=>w.openings??[]).filter(o=>Math.abs(o.bottom-${height})<1e-6).length===3`

async function checkPreviewLayout() {
  const previewBounds = () => browser.evaluate(`(() => {
    const dialog = document.querySelector('.window-builder')
    const preview = dialog.querySelector('.window-builder-preview').getBoundingClientRect()
    const header = dialog.querySelector('header').getBoundingClientRect()
    const footer = dialog.querySelector('footer').getBoundingClientRect()
    return { x: preview.x, y: preview.y, width: preview.width, height: preview.height,
      visible: preview.top >= header.bottom && preview.bottom <= footer.top && footer.bottom <= innerHeight }
  })()`)
  for (const [width, height] of [[1254, 850], [768, 750], [390, 780]]) {
    await browser.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    await click('2D layout')
    const before = await previewBounds()
    assert.ok(before.visible && before.height > 80 && before.width > 150, JSON.stringify(before))
    const scrolled = await browser.evaluate(`(() => {
      const controls = document.querySelector('.window-builder-controls')
      const panels = getComputedStyle(controls).display === 'contents' ? [...controls.children] : [controls]
      for (const panel of panels) panel.scrollTop = panel.scrollHeight
      return panels[0].scrollTop > 0 && panels.every(p => p.scrollTop + p.clientHeight >= p.scrollHeight - 1)
    })()`)
    assert.ok(scrolled, 'settings remain reachable')
    assert.deepEqual(await previewBounds(), before)
    await click('3D preview')
    await browser.wait(`(() => {
      const preview = document.querySelector('.window-builder-preview')
      const canvas = preview.querySelector('canvas')?.getBoundingClientRect()
      const bounds = preview.getBoundingClientRect()
      return canvas && ['width','height','x','y'].every(key => Math.abs(canvas[key] - bounds[key]) <= 1)
    })()`)
    assert.deepEqual(await previewBounds(), before)
    await click('2D layout')
    assert.deepEqual(await previewBounds(), before)
  }
  await browser.call('Emulation.clearDeviceMetricsOverride')
}
try {
  await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: projectFileInputFixtureSource +
    `window.projectFileFixture=async()=>[{getFile:async()=>new File([${JSON.stringify(JSON.stringify(project))}],'bay.house.json')}]` })
  await browser.call('Page.navigate', { url:`http://127.0.0.1:${process.argv[2]??5180}/tests/browser/editorRegression.html` })
  await browser.wait("!!window.perfScene?.() && !!document.querySelector('[aria-label=\"Project menu\"]')")
  await browser.evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await click('Load')
  await browser.wait(`(()=>{[...document.querySelectorAll('dialog button')].find(b=>/discard changes and open/i.test(b.textContent))?.click();
    return !!perfScene()?.scene.getObjectByName('model-transform-${parts[1].instance.id}')})()`)
  await browser.evaluate(`window.plan=()=>{
    const root=document.getElementById('root'),key=Object.keys(root).find(k=>k.startsWith('__reactContainer$'))
    function find(f){if(!f)return;if(f.type?.name==='FloorplanCanvas')return f.memoizedProps;return find(f.child)??find(f.sibling)}
    return find(root[key].stateNode.current)
  };plan().onSelectModel('${parts[0].instance.id}'); plan().onOpenProperties()`)
  await browser.wait(`(()=>{perfScene().scene.traverse(o=>{if(o.isTransformControls && o.object?.name==='model-transform-${parts[1].instance.id}')window.handle=o});return !!window.handle})()`)
  assert.deepEqual(await browser.evaluate('[handle.showX,handle.showY,handle.showZ]'), [false,true,false])
  await browser.evaluate("handle.dispatchEvent({type:'mouseDown'});handle.object.position.y=.75;handle.dispatchEvent({type:'objectChange'});perfScene().invalidate()")
  await browser.wait("plan().activeFloor.models.every(m=>Math.abs(perfScene().scene.getObjectByName('model-transform-'+m.id).position.y-.75)<1e-6)")
  await browser.evaluate("handle.dispatchEvent({type:'mouseUp'});perfScene().invalidate()")
  await browser.wait(atHeight(.75))
  const originalPositions = floor.models.map(m=>m.position)
  assert.deepEqual(await browser.evaluate('plan().activeFloor.models.map(m=>m.position)'), originalPositions)
  await browser.evaluate(`document.querySelector('[aria-label="Undo"]').click()`)
  await browser.wait(atHeight(.9))
  await browser.evaluate(`const input=document.querySelector('[aria-label="Bay cill above floor"]');input.focus();input.value='.63';input.blur()`)
  await browser.wait(atHeight(.63))
  await browser.evaluate(`document.querySelector('.window-variety-edit').click()`)
  await browser.wait("!!document.querySelector('.window-builder')")
  await browser.evaluate(`function field(label){return [...document.querySelectorAll('.window-builder label')].find(l=>l.textContent.startsWith(label)).querySelector('select,input')}
    field('Window cill').value='detailed';field('Window cill').dispatchEvent(new Event('change',{bubbles:true}))`)
  await browser.evaluate(`const n=field('Projection beyond frame');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,'85');n.dispatchEvent(new Event('input',{bubbles:true}))`)
  await browser.evaluate(`field('Match outside finish').click()`)
  await browser.evaluate(`const colour=field('Inside frame colour');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(colour,'#885533');colour.dispatchEvent(new Event('input',{bubbles:true}))`)
  assert.ok(await browser.evaluate(`field('Add internal sill').checked`), 'existing bay designs get an internal sill')
  await browser.evaluate(`document.querySelector('[aria-label="Internal sill material"]').click()`)
  await browser.wait(`!!document.querySelector('[data-material-id="${grain.id}"]')`)
  await browser.evaluate(`document.querySelector('[data-material-id="${grain.id}"]').click()`)
  await browser.evaluate(`document.querySelector('[aria-label="Paintwork material"]').click()`)
  await browser.wait(`!!document.querySelector('[data-material-id="${grain.id}"]')`)
  await browser.evaluate(`document.querySelector('[data-material-id="${grain.id}"]').click()`)
  await checkPreviewLayout()
  await click('3D preview')
  await browser.wait("!!document.querySelector('.window-builder canvas')")
  await click('Save variety')
  await browser.wait("!document.querySelector('.window-builder')")
  await browser.wait(atHeight(.63))
  await browser.wait(`plan().activeFloor.models.every(m=>{
    const g=perfScene().scene.getObjectByName('model-transform-'+m.id)?.getObjectByName('parametric-window')
    return g?.userData.windowDesign.frameMaterialId==='${grain.id}' &&
      g.getObjectByName('frame-top-inside')?.material.color.getHexString()==='885533' &&
      !g.getObjectByName('frame-top-inside').material.map && !!g.getObjectByName('internal-sill')?.material.map &&
      g.children.filter(o=>o.material?.name==='Window frame').every(o=>o.material.map && o.material.roughness===.72) &&
      g.children.filter(o=>o.name.startsWith('glass-')).every(o=>!o.material.map)
  })`)
  const exportHasTexture = await browser.evaluate(`(async()=>{
    const {exportWindowGlb}=await import('/src/windowLibrary.ts')
    const edited=perfScene().scene.getObjectByName('model-transform-'+plan().activeFloor.models[0].id).getObjectByName('parametric-window').userData.windowDesign
    const bytes=await (await exportWindowGlb(edited)).arrayBuffer()
    const json=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,new DataView(bytes).getUint32(12,true))))
    return ['Window frame','Window internal sill'].every(name=>json.materials.find(m=>m.name===name)?.pbrMetallicRoughness.baseColorTexture) &&
      json.materials.some(m=>m.name==='Window interior frame' && !m.pbrMetallicRoughness.baseColorTexture) &&
      json.images.some(image=>image.bufferView!==undefined)
  })()`)
  assert.ok(exportHasTexture, 'the exported GLB embeds the paintwork texture')
  await browser.wait(`plan().activeFloor.models.every(m=>{
    const mesh=perfScene().scene.getObjectByName('model-transform-'+m.id)?.getObjectByName('weather-sill')
    if(!mesh)return false;mesh.geometry.computeBoundingBox()
    return Math.abs(mesh.geometry.boundingBox.max.z+mesh.position.z-${design.depth}-.085)<1e-6
  })`)
  await browser.evaluate(`document.querySelector('.window-variety-edit').click()`)
  await browser.wait(`!!document.querySelector('[aria-label="Paintwork material"]')`)
  const setScale = (label, value) => browser.evaluate(`(() => {
    const input=document.querySelector('[aria-label="${label} texture scale"]')
    input.focus();input.value='${value}';input.blur()
  })()`)
  await setScale('Paintwork', 2)
  await browser.evaluate(`field('Match outside finish').click()`)
  await browser.evaluate(`field('Match outside finish').click()`)
  await browser.wait(`document.querySelector('[aria-label="Inside paintwork texture scale"]')?.value==='2'`)
  await setScale('Inside paintwork', .5)
  await setScale('Internal sill', 4)
  await click('Save variety')
  await browser.wait(`!document.querySelector('.window-builder') && plan().activeFloor.models.every(m=>{
    const g=perfScene().scene.getObjectByName('model-transform-'+m.id)
    return g?.getObjectByName('frame-top')?.material.map?.repeat.x===.5 &&
      g.getObjectByName('frame-top-inside')?.material.map?.repeat.x===2 &&
      g.getObjectByName('internal-sill')?.material.map?.repeat.x===.25
  })`)
  const scales = await browser.evaluate(`(async()=>{
    const {exportWindowGlb}=await import('/src/windowLibrary.ts')
    const g=perfScene().scene.getObjectByName('model-transform-'+plan().activeFloor.models[0].id).getObjectByName('parametric-window')
    const bytes=await (await exportWindowGlb(g.userData.windowDesign)).arrayBuffer()
    const json=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,new DataView(bytes).getUint32(12,true))))
    return ['Window frame','Window interior frame','Window internal sill'].map(name=>
      json.materials.find(m=>m.name===name).pbrMetallicRoughness.baseColorTexture.extensions.KHR_texture_transform.scale)
  })()`)
  assert.deepEqual(scales, [[.5,.5],[2,2],[.25,.25]])
  await browser.evaluate(`document.querySelector('.window-variety-edit').click()`)
  await browser.wait(`document.querySelector('[aria-label="Inside paintwork texture scale"]')?.value==='0.5'`)
  await browser.evaluate(`document.querySelector('[aria-label="Paintwork material"]').click()`)
  await click('Use original finish')
  await browser.wait(`field('Frame colour').value==='${design.color}'`)
  await browser.evaluate(`field('Match outside finish').click()`)
  await click('Save variety')
  await browser.wait(`!document.querySelector('.window-builder') && plan().activeFloor.models.every(m=>{
    const frame=perfScene().scene.getObjectByName('model-transform-'+m.id)?.getObjectByName('frame-top')?.material
    const g=perfScene().scene.getObjectByName('model-transform-'+m.id)
    return frame && !frame.map && '#'+frame.color.getHexString()==='${design.color}' &&
      !g.getObjectByName('frame-top-inside') && !!g.getObjectByName('internal-sill')?.material.map
  })`)
  await browser.evaluate(`document.querySelector('.window-variety-edit').click()`)
  await browser.wait("!!document.querySelector('.window-builder')")
  await browser.evaluate("field('Join the windows').click()")
  await browser.wait("field('Corner to frame').value==='300'")
  await browser.evaluate(`const gapField=field('Corner to frame');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(gapField,'250');gapField.dispatchEvent(new Event('input',{bubbles:true}))`)
  await click('Save variety')
  await browser.wait("!document.querySelector('.window-builder')")
  const gaps = await browser.evaluate(`(async()=>{
    const {getWallBodyFaceRange}=await import('/src/wallEngine/wallBodyPerimeter.ts')
    const {walls,models}=plan().activeFloor
    return models.flatMap(m=>{
      const wall=walls.find(w=>w.id===m.wallAttachment.wallId)
      const face=getWallBodyFaceRange(walls,wall,m.wallAttachment.side)
      const o=wall.openings.find(o=>o.id===m.id)
      return [o.center-o.width/2-face.start,face.end-o.center-o.width/2].map(v=>Math.round(v*1000))
    })
  })()`)
  assert.deepEqual(gaps, Array(6).fill(250))
  await browser.evaluate(`document.querySelector('.window-variety-edit').click()`)
  await browser.wait("field('Corner to frame').value==='250'")
  await browser.evaluate("field('Join the windows').click()")
  assert.equal(await browser.evaluate("field('Corner to frame').value"), '250')
  await click('Save variety')
  await browser.wait("!document.querySelector('.window-builder')")
  const joinedGaps = await browser.evaluate(`(async()=>{
    const {getWallBodyFaceRange}=await import('/src/wallEngine/wallBodyPerimeter.ts')
    const {walls,models}=plan().activeFloor
    return models.flatMap(m=>{
      const wall=walls.find(w=>w.id===m.wallAttachment.wallId)
      const face=getWallBodyFaceRange(walls,wall,m.wallAttachment.side)
      const o=wall.openings.find(o=>o.id===m.id)
      return [!o.junctions?.start && o.center-o.width/2-face.start, !o.junctions?.end && face.end-o.center-o.width/2]
        .filter(v=>v!==false).map(v=>Math.round(v*1000))
    })
  })()`)
  assert.deepEqual(joinedGaps, [250,250])
  assert.deepEqual(browser.errors, [])
  console.log('Passed fixed preview layout at three screen sizes, grouped bay drag, cills, paintwork, GLB export and corner distances.')
} finally { browser.close() }
