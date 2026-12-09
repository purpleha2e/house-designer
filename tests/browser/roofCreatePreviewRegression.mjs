import { projectDownloadFixtureSource } from './projectDownloadFixture.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'
// With Vite running: node tests/browser/roofCreatePreviewRegression.mjs [port]
import { createBrowserTestProfile, spawnBrowserTest as spawn } from './browserTestProcess.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { Triangle, Vector3 } from 'three'

const profile = createBrowserTestProfile('roof-create-preview-')
const child = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0',
  '--no-first-run', '--no-default-browser-check', '--window-size=1800,1000',
  `--user-data-dir=${profile}`, 'about:blank',
], { windowsHide: true })
const exited = once(child, 'exit')
let ws, send
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
try {
  const endpoint = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Chrome startup timed out')), 30000)
    child.stderr.on('data', data => {
      const match = String(data).match(/DevTools listening on (ws:\/\/\S+)/)
      if (match) { clearTimeout(timeout); resolve(match[1]) }
    })
    child.on('error', reject)
    child.on('exit', code => reject(new Error(`Chrome exited ${code}`)))
  })
  ws = new WebSocket(endpoint)
  await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }))
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', event => {
    const response = JSON.parse(event.data), request = pending.get(response.id)
    if (request) { pending.delete(response.id); response.error ? request.reject(response.error) : request.resolve(response.result) }
  })
  send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`${method} timed out`)), 30000)
    pending.set(++id, {
      resolve: value => { clearTimeout(timeout); resolve(value) },
      reject: error => { clearTimeout(timeout); reject(error) },
    })
    ws.send(JSON.stringify({ id, method, params, sessionId }))
  })
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const call = (method, params) => send(method, params, sessionId)
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  const waitFor = async expression => {
    for (let i = 0; i < 120; i++) { if (await evaluate(expression)) return; await pause(250) }
    throw new Error(`Timed out: ${expression}`)
  }
  await call('Page.enable')
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5180}/tests/browser/roofCreatePreviewRegression.html` })
  await waitFor(`!!window.roofCreateStage?.() && !!window.roofCreateScene?.() && !!document.querySelector('[aria-label="Project menu"]')`)
  const points = [{ x: 1, y: 1 }, { x: 6, y: 1 }, { x: 6, y: 10 }, { x: 1, y: 10 }]
  const floor = { id: 'creation-floor', name: 'Upper floor', elevation: 3, roomHeight: 2.4,
    slabThickness: 0.2, models: [], rooms: [], roofs: [],
    walls: points.map((start, i) => ({ id: `wall-${i}`, start, end: points[(i + 1) % points.length],
      kind: 'external', thickness: 0.2, height: 2.4, openings: [] })),
  }
  const groundPoints = [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 12 }, { x: 0, y: 12 }]
  const ground = { ...floor, id: 'ground-floor', name: 'Ground floor', elevation: 0,
    walls: groundPoints.map((start, index) => ({ ...floor.walls[index], id: `ground-wall-${index}`,
      start, end: groundPoints[(index + 1) % groundPoints.length] })) }
  const project = { activeFloorId: ground.id, floors: [ground, floor], wallKind: 'external', threeDView: { floorViewId: 'all' },
    twoDView: { viewportsByFloorId: { [ground.id]: { x: 380, y: 200, scale: 0.9 } } } }
  await evaluate(`(() => {
    ${projectFileInputFixtureSource}window.projectFileFixture = async () => [{getFile:async () => new File([${JSON.stringify(JSON.stringify(project))}], 'creation.house.json')}];
    ${projectDownloadFixtureSource}window.projectDownloadFixture = async () => ({createWritable:async () => ({write:async value => {window.savedCreationProject=JSON.parse(value)},close:async () => {}})});
  })()`)
  const menu = async name => {
    await evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
    await evaluate(`[...document.querySelectorAll('.project-menu-dropdown button')].find(el=>el.textContent.trim()===${JSON.stringify(name)}).click()`)
    await pause(400)
  }
  await menu('Open from device...')
  await waitFor('document.body.textContent.includes("creation")')
  await evaluate(`document.querySelector('[aria-label="Roof tools"]').click()`)
  await waitFor(`!!document.querySelector('[aria-label="Roof shape"]')`)
  const tab = async name => {
    await evaluate(`[...document.querySelectorAll('.roof-settings-tabs [role="tab"]')].find(el=>el.textContent===${JSON.stringify(name)}).click()`)
    await pause(200)
  }
  const change = async (label, value) => {
    await evaluate(`(() => {const el=document.querySelector('[aria-label="'+${JSON.stringify(label)}+'"]');
      if(!el?.getClientRects().length)throw new Error('Missing visible field: '+${JSON.stringify(label)});
      Object.getOwnPropertyDescriptor(el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(String(value))});
      el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));})()`)
    await pause(200)
  }
  const selectPoint = async point => {
    // Invoke the mounting marker's click handler directly: this regression
    // checks creation fidelity, independently of canvas hit-buffer timing.
    await evaluate(`(() => {const marker=window.roofCreateStage().find('Circle').find(n=>
      Math.abs(n.x()/60-${point.x})<1e-6 && Math.abs(n.y()/60-${point.y})<1e-6 && n.isListening());
      if(!marker)throw new Error('Missing mounting marker');marker.fire('click',{evt:new MouseEvent('click')});})()`)
    await pause(200)
  }
  const floorChoice = `[aria-label="Roof floor"]`
  const editingFloor = `[aria-label="2D editing floor"]`
  assert.equal(await evaluate(`document.querySelector('${floorChoice}').value`), ground.id, 'roof floor defaults to the 2D editing floor')
  await selectPoint(groundPoints[0])
  assert.equal(await evaluate(`document.querySelector('.roof-placement-actions button').disabled`), false)
  await change('Roof floor', floor.id)
  assert.equal(await evaluate(`document.querySelector('${editingFloor}').value`), ground.id)
  assert.equal(await evaluate(`document.querySelector('.roof-placement-actions button').disabled`), true, 'changing floors clears draft anchors')
  const groundAnchorIsVisible = await evaluate(`roofCreateStage().find('Circle').some(n=>n.x()===0&&n.y()===0&&n.isListening())`)
  assert.equal(groundAnchorIsVisible, false, 'roof anchors use the selected floor and its upper supports')
  for (const point of points) await selectPoint(point)
  assert.equal(await evaluate(`[...document.querySelectorAll('.roof-placement-actions button')].find(el=>el.textContent.trim()==='Create').disabled`), false)
  await evaluate(`document.querySelector('[aria-label="Asymmetric roof sides"]').click()`)
  await tab('Height & joins')
  await change('Roof ridge height', 2.1)
  await evaluate(`document.querySelector('[aria-label="Fit supporting walls to roof"]').click()`)
  await tab('Advanced')
  await change('Roof mounted side', 'side1')
  await change('Roof ridge offset', 2.25)
  await change('Roof vertical offset', -0.15)
  await evaluate(`[...document.querySelectorAll('.roof-settings-panel label')].find(el=>el.textContent.trim()==='Clip house geometry').querySelector('input').click()`)
  // The placement options reach the separate 3D React root asynchronously.
  // Wait for the final requested settings before photographing its preview.
  await waitFor(`(() => {
    const host=document.getElementById('root'),key=Object.keys(host).find(k=>k.startsWith('__reactContainer$'));
    let preview;const visit=f=>{if(!f)return;if((f.type?.name??f.type?.type?.name)==='ThreeDView')preview=f.memoizedProps.roofPlacementPreview;visit(f.child);visit(f.sibling)};
    if(key)visit(host[key].stateNode.current);const r=preview?.roof;
    return preview?.floorId===${JSON.stringify(floor.id)} && r?.asymmetricSides===true && r.mountSide==='side1' && r.ridgeOffset===2.25 && r.ridgeHeight===2.1 &&
      r.heightOffset===-.15 && r.fitSupportingWalls===true && r.clipsGeometry===false;
  })()`)
  const vertices = role => evaluate(`(() => {
    const result=[];const scene=window.roofCreateScene();scene.updateMatrixWorld(true);
    scene.traverse(o=>{if(o.userData.houseDesignerRole!==${JSON.stringify(role)})return;
      const p=o.geometry.attributes.position,index=o.geometry.index,v=o.position.clone();
      for(let i=0;i<(index?.count??p.count);i++){
        v.fromBufferAttribute(p,index?index.getX(i):i).applyMatrix4(o.matrixWorld);result.push([v.x,v.y,v.z]);}});return result;
  })()`)
  await waitFor(`(() => {let count=0;window.roofCreateScene().traverse(o=>{if(o.userData.houseDesignerRole==='roof-placement-preview' && Math.abs(o.parent.position.y-5.25)<1e-6)count+=o.geometry.attributes.position.count});return count>0})()`)
  const previewVertices = await vertices('roof-placement-preview')
  await evaluate(`[...document.querySelectorAll('.roof-placement-actions button')].find(el=>el.textContent.trim()==='Create').click()`)
  assert.equal(await evaluate(`document.querySelector('${editingFloor}').value`), ground.id)
  await menu('Save')
  await waitFor('!!window.savedCreationProject')
  const saved = await evaluate('window.savedCreationProject')
  const roof = saved.floors.find(candidate => candidate.id === floor.id).roofs[0]
  assert.ok(roof, 'the real app creates a roof on the chosen floor')
  assert.equal(saved.floors.find(candidate => candidate.id === ground.id).roofs.length, 0)
  assert.equal(saved.activeFloorId, ground.id)
  assert.equal(roof.asymmetricSides, true)
  assert.equal(roof.mountSide, 'side1')
  assert.equal(roof.ridgeOffset, 2.25)
  assert.equal(roof.ridgeHeight, 2.1)
  assert.equal(roof.heightOffset, -0.15)
  assert.equal(roof.fitSupportingWalls, true)
  assert.equal(roof.clipsGeometry, false)
  await waitFor(`(() => {let count=0;window.roofCreateScene().traverse(o=>{if(o.userData.houseDesignerRole==='roof-top')count+=o.geometry.attributes.position.count});return count>0})()`)
  // The finished mesh subdivides panels for materials and wall fitting. Check
  // surface coverage and area rather than requiring identical triangulation.
  const triangles = vertices => Array.from({ length: vertices.length / 3 }, (_, i) =>
    new Triangle(...vertices.slice(i * 3, i * 3 + 3).map(p => new Vector3(...p))))
  const sameSurface = (actualVertices, expectedVertices) => {
    const actual = triangles(actualVertices), expected = triangles(expectedVertices)
    const area = mesh => mesh.reduce((total, triangle) => total + triangle.getArea(), 0)
    assert.ok(Math.abs(area(actual) - area(expected)) < 1e-4, 'roof surface area matches the preview')
    for (const [from, to] of [[actual, expected], [expected, actual]]) {
      for (const triangle of from) {
        for (const p of [triangle.a, triangle.b, triangle.c, triangle.getMidpoint(new Vector3())]) {
          const distance = Math.min(...to.map(t => t.closestPointToPoint(p, new Vector3()).distanceTo(p)))
          assert.ok(distance < 1e-4, `roof surfaces coincide within 0.1 mm (distance ${distance})`)
        }
      }
    }
  }
  // Room cuts and the roof assembly publish independently. A non-empty mesh
  // can still be the provisional assembly; wait for the final surface rather
  // than asserting against whichever worker happened to publish first.
  const waitForCreatedSurface = async () => {
    let mismatch
    for (let i = 0; i < 120; i++) {
      try { sameSurface(await vertices('roof-top'), previewVertices); return }
      catch (error) { if (!(error instanceof assert.AssertionError)) throw error; mismatch = error }
      await pause(250)
    }
    throw mismatch
  }
  await waitForCreatedSurface()
  // Loading the saved project must retain both the settings and visible shape.
  await evaluate(`${projectFileInputFixtureSource}window.projectFileFixture=async()=>[{getFile:async()=>new File([${JSON.stringify(JSON.stringify(saved))}],'roundtrip.house.json')}]`)
  await menu('Open from device...')
  await waitFor('document.body.textContent.includes("roundtrip")')
  await waitForCreatedSurface()
  console.log('Full app creates the exact roof preview on the chosen floor and preserves the editing floor through Save and Load')
  // A canopy needs only its mounting wall. Measure the 3D roof in world
  // coordinates so a centreline offset or a second eave extension is visible.
  await evaluate(`${projectFileInputFixtureSource}window.projectFileFixture=async()=>[{getFile:async()=>new File([${JSON.stringify(JSON.stringify(project))}],'canopy.house.json')}]`)
  await menu('Open from device...')
  await waitFor('document.body.textContent.includes("canopy")')
  if (!await evaluate(`!!document.querySelector('[aria-label="Roof shape"]')`)) {
    await evaluate(`document.querySelector('[aria-label="Roof tools"]').click()`)
  }
  await change('Roof shape', 'lean-to')
  await evaluate(`[...document.querySelectorAll('.roof-settings-panel label')].find(l=>l.textContent.includes('Set projection from wall')).querySelector('input').click()`)
  await change('Wall to front edge (m)', 1.25)
  for (const point of groundPoints.slice(0, 2)) await selectPoint(point)
  const checkCanopy = async (role, projection) => {
    await waitFor(`(()=>{const zs=[];const scene=roofCreateScene();scene.updateMatrixWorld(true);
      scene.traverse(o=>{if(o.userData.houseDesignerRole!==${JSON.stringify(role)})return;
        const p=o.geometry.attributes.position,v=o.position.clone();for(let i=0;i<p.count;i++)zs.push(v.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld).z)});
      return zs.length>0&&Math.abs(Math.min(...zs)+0.1+${projection})<0.001&&Math.abs(Math.max(...zs)+0.1)<0.001})()`)
  }
  await checkCanopy('roof-placement-preview', 1.25)
  await evaluate(`[...document.querySelectorAll('.roof-placement-actions button')].find(el=>el.textContent.trim()==='Create').click()`)
  await checkCanopy('roof-top', 1.25)
  const checkPlanWidth = async projection => waitFor(`roofCreateStage().find('Rect').some(n=>n.fill()==='#dbeafe'&&Math.abs(n.width()/60-${projection})<0.001)`)
  await checkPlanWidth(1.25)
  await menu('Save')
  await waitFor('window.savedCreationProject.floors[0].roofs[0]?.leanToProjection===1.25')
  await evaluate(`${projectFileInputFixtureSource}window.projectFileFixture=async()=>[{getFile:async()=>new File([JSON.stringify(window.savedCreationProject)],'reopened-canopy.house.json')}]`)
  await menu('Open from device...')
  await waitFor('document.body.textContent.includes("reopened-canopy")')
  await checkCanopy('roof-top', 1.25)
  assert.equal(await evaluate(`roofCreateStage().find('.roof-footprint').length`), 0)
  assert.deepEqual(await evaluate(`[...document.querySelector('${editingFloor}').options].map(o=>o.value)`),
    [ground.id,'roof:' + ground.id,floor.id])
  await change('2D editing floor', 'roof:' + ground.id)
  assert.equal(await evaluate(`!!document.querySelector('[aria-label="Roof shape"]')`), false)
  const clickCanopy = async () => {
    const point = await evaluate(`(() => {
      const stage=roofCreateStage(), content=stage.getContent(), rect=content.getBoundingClientRect();
      for (let x=0.2;x<8;x+=0.2) {
        const p=stage.getAbsoluteTransform().point({x:x*60,y:-0.5*60});
        const client={x:p.x+rect.left,y:p.y+rect.top};
        if(content.contains(document.elementFromPoint(client.x,client.y)) && stage.getIntersection(p)?.findAncestor('.roof-footprint')) return client;
      }
    })()`)
    assert.ok(point, 'the canopy is clickable in the roof view')
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point })
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point })
    await waitFor(`!!document.querySelector('[aria-label="Selected roof settings"] [aria-label="Wall to front edge (m)"]') && !document.querySelector('[aria-label="Roof shape"]')`)
  }
  await clickCanopy()
  await change('Wall to front edge (m)', 0.75)
  await checkCanopy('roof-top', 0.75)
  await checkPlanWidth(0.75)
  await evaluate(`document.querySelector('button[aria-label="Roof tools"]').click()`)
  await waitFor(`!!document.querySelector('[aria-label="Roof shape"]')`)
  await clickCanopy()
  assert.equal(await evaluate(`document.querySelector('[aria-label="Wall to front edge (m)"]').value`), '0.75')
  await evaluate(`document.querySelector('button[aria-label="Roof tools"]').click()`)
  await waitFor(`!!document.querySelector('[aria-label="Roof shape"]')`)
  const pick = await evaluate(`(() => {
    const view=roofCreateStates().find(s=>s.scene===roofCreateScene()), canvas=view.gl.domElement;
    let roof;view.scene.traverse(o=>{if(o.userData.houseDesignerRole==='roof-top')roof=o});
    roof.geometry.computeBoundingBox();
    const target=roof.localToWorld(roof.geometry.boundingBox.getCenter(roof.position.clone()));
    view.camera.position.copy(target);view.camera.position.y+=3;view.camera.position.z-=1;
    view.camera.lookAt(target);view.camera.updateMatrixWorld();
    const rect=canvas.getBoundingClientRect(), coords={clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2,
      button:0,pointerId:1,pointerType:'mouse',bubbles:true};
    canvas.dispatchEvent(new PointerEvent('pointerdown',{...coords,buttons:1}));
    canvas.dispatchEvent(new PointerEvent('pointerup',{...coords,buttons:0}));
    return {canvas:rect.toJSON(),target:target.toArray()}
  })()`)
  try {
    await waitFor(`!!document.querySelector('[aria-label="Selected roof settings"] [aria-label="Wall to front edge (m)"]') && !document.querySelector('[aria-label="Roof shape"]')`)
  } catch (error) {
    console.error(pick, await evaluate(`window.houseDesignerEngineLog?.entries.filter(e=>e.type.includes('pick')||e.type==='activity').slice(-8)`))
    throw error
  }
  await change('2D editing floor', ground.id)
  assert.equal(await evaluate(`roofCreateStage().find('.roof-footprint').length`), 0)
  await menu('Save')
  await waitFor('window.savedCreationProject.floors[0].roofs[0]?.leanToProjection===0.75')
  const upperRoofs = structuredClone(saved)
  upperRoofs.floors.find(f=>f.id===floor.id).roofs.push({ ...roof, id:'overlapping-roof' })
  upperRoofs.floors.push({ ...floor, id:'loft', name:'Loft', elevation:6, roofs:[], walls:[] })
  await evaluate(`${projectFileInputFixtureSource}window.projectFileFixture=async()=>[{getFile:async()=>new File([${JSON.stringify(JSON.stringify(upperRoofs))}],'overlapping.house.json')}]`)
  await menu('Open from device...')
  await waitFor(`document.querySelector('${editingFloor} option[value="loft"]') !== null`)
  assert.deepEqual(await evaluate(`[...document.querySelector('${editingFloor}').options].map(o=>o.value)`),
    [ground.id,floor.id,'roof:' + floor.id,'loft'])
  await change('2D editing floor', 'roof:' + floor.id)
  await change('Select roof', 'overlapping-roof')
  await waitFor(`document.querySelector('[aria-label="Selected roof settings"] h2')?.textContent.includes('Roof 2')`)
  console.log('Floor roof views support selection, editing and overlapping roofs. Creation, save/load and 3D picking passed.')
} finally {
  if (send && ws?.readyState === WebSocket.OPEN) {
    try { await send('Browser.close') } catch { child.kill() }
  } else child.kill()
  ws?.close()
  await exited
  // browserTestProcess owns cleanup of its isolated profile.
}
