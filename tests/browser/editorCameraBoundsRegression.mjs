import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

// Exercise both canvas transforms, including a saved view far outside an off-origin house.
const browser = await lightingBrowser()
const project = {
  activeFloorId: 'offset', wallKind: 'external',
  floors: [{ id: 'offset', name: 'Offset site', elevation: 10, roomHeight: 3, slabThickness: .2,
    walls: [{ id: 'wall', start: { x: 100, y: 80 }, end: { x: 110, y: 80 }, thickness: .2, height: 3, kind: 'external' }],
    rooms: [], models: [], roofs: [] }],
  twoDView: { viewportsByFloorId: { offset: { scale: 1, x: 50000, y: 50000 } } },
  threeDView: { camera: { position: { x: -200, y: 400, z: -300 }, quaternion: { x: 0, y: 0, z: 0, w: 1 } } },
}
try {
  await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: projectFileInputFixtureSource +
    `window.projectFileFixture=async()=>[{getFile:async()=>new File([${JSON.stringify(JSON.stringify(project))}],'offset.json')}]` })
  await browser.call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5173}/` })
  await browser.wait(`!!document.querySelector('[aria-label="Reset 2D camera"]')`)
  await browser.evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await browser.evaluate(`[...document.querySelectorAll('.project-menu-dropdown button')].find(b=>b.textContent==='Open from device...').click()`)
  await browser.wait(`document.querySelector('[aria-label="2D editing floor"]')?.value==='offset'`)
  await browser.evaluate(`(async()=>{
    const {Konva,getEditorState,Box3,Vector3}=await import('/tests/browser/rendererTestModules.ts')
    window.stage=()=>Konva.stages.find(s=>s.container().isConnected)
    window.planCentre=()=>{const s=stage();return [(s.width()/2-s.x())/(60*s.scaleX()), (s.height()/2-s.y())/(60*s.scaleY())]}
    window.state3=getEditorState
    const box=new Box3(new Vector3(99.9,10,79.9),new Vector3(110.1,13,80.1))
    window.planDistance=()=>{const [x,z]=planCentre();return box.distanceToPoint(new Vector3(x,11,z))}
    window.cameraDistance=()=>box.distanceToPoint(state3().camera.position)
  })()`)
  await browser.wait(`stage() && state3() && Math.abs(planDistance()-20)<.001 && Math.abs(cameraDistance()-20)<.001`, 30000)
  await browser.evaluate(`document.querySelector('[aria-label="Reset 2D camera"]').click()`)
  await browser.wait(`Math.abs(planCentre()[0]-105)<.001 && Math.abs(planCentre()[1]-80)<.001`)
  await browser.evaluate(`document.querySelector('[aria-label="Reset 3D camera"]').click()`)
  await browser.wait(`state3().camera.getWorldDirection(state3().camera.position.clone()).dot(
    state3().camera.position.clone().set(105,11.5,80).sub(state3().camera.position).normalize())>.99999`)
  const pose = await browser.evaluate('state3().camera.position.toArray()')
  await browser.evaluate('state3().camera.position.set(1000,1000,1000)')
  await browser.wait(`Math.abs(cameraDistance()-20)<.001`)
  const pointer = await browser.evaluate(`(()=>{const r=stage().container().getBoundingClientRect();return {x:r.left+r.width*.25,y:r.top+r.height*.75,dx:r.width*.5}})()`)
  const mouse = (type, x, buttons) => browser.call('Input.dispatchMouseEvent', {type,x,y:pointer.y,button:'left',buttons})
  for (let i = 0; i < 12; i++) {
    await mouse('mousePressed',pointer.x,1)
    await mouse('mouseMoved',pointer.x+8,1)
    await mouse('mouseMoved',pointer.x+pointer.dx,1)
    await mouse('mouseReleased',pointer.x+pointer.dx,0)
  }
  await browser.wait(`Math.abs(planDistance()-20)<.001`, 5000)
  const planScale = await browser.evaluate('stage().scaleX()')
  await browser.call('Input.dispatchMouseEvent', {type:'mouseWheel',x:pointer.x,y:pointer.y,deltaX:0,deltaY:-100})
  await browser.wait(`stage().scaleX()>${planScale} && planDistance()<=20.00001`, 5000)
  const pannedCentre = await browser.evaluate('planCentre()')
  await browser.evaluate(`document.querySelector('[aria-label="Reset 3D camera"]').click()`)
  assert.deepEqual(await browser.evaluate('state3().camera.position.toArray()'),pose)
  assert.deepEqual(await browser.evaluate('planCentre()'),pannedCentre, '3D reset leaves 2D pan alone')
  await browser.evaluate(`document.querySelector('[aria-label="Reset 2D camera"]').click()`)
  await browser.wait(`Math.abs(planCentre()[0]-105)<.001`)
  assert.deepEqual(await browser.evaluate('state3().camera.position.toArray()'),pose)
  assert.deepEqual(browser.errors, [])
  console.log('PASS distant saved cameras, drag boundary, 3D movement boundary and independent resets')
} finally { browser.close() }
