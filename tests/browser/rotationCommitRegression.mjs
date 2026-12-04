// With Vite running: node tests/browser/rotationCommitRegression.mjs [port]
import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'

const browser = await lightingBrowser()
const { call, evaluate } = browser
const wait = expression => browser.wait(expression, 30000)
try {
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5180}/tests/browser/objectHandlesRegression.html?basic-scene` })
  await wait("!!window.handleThreeScene?.()?.scene.getObjectByName('model-transform-handle-box')")
  await evaluate(`window.handleSetFloor(f => ({...f,
    walls:[{id:'nearby-wall',start:{x:0,y:3.7},end:{x:6,y:3.7},height:2.4,thickness:.1,kind:'internal'}],
    models:f.models.map(m => ({...m,scale:.45}))}))
    document.querySelector('[aria-label="3D transform mode"] [aria-label="Rotate"]').click()
    window.controls = () => window.handleThreeScene().scene.getObjectsByProperty('isTransformControls',true)[0]
    window.box = () => window.handleThreeScene().scene.getObjectByName('model-transform-handle-box')`)
  await wait("controls()?.mode === 'rotate' && controls().object === box() && box().scale.x === .45")
  await evaluate(`controls().dispatchEvent({type:'mouseDown'})
    // TransformControls writes a quaternion during a world-Y drag.
    box().quaternion.setFromAxisAngle(box().position.clone().set(0,1,0), -2.6)
    controls().dispatchEvent({type:'objectChange'})`)
  await wait("!!handlePreview() && !handlePreview().committed")
  assert.equal(await evaluate('window.handleCommits ?? 0'), 0)
  await evaluate("controls().dispatchEvent({type:'mouseUp'})")
  await wait('window.handleCommits === 1')
  const model = await evaluate('window.handleFloor.models[0]')
  assert.ok(Math.abs(model.rotation - 2.6) < 1e-8)
  assert.deepEqual(model.position, { x: 3, y: 3 })
  assert.equal(model.scale, .45)
  await evaluate('window.handleSelectModel(null)')
  await wait('!controls()')
  const forward = await evaluate("box().position.clone().set(0,0,1).applyQuaternion(box().quaternion).toArray()")
  assert.ok(Math.abs(Math.atan2(-forward[0], forward[2]) - model.rotation) < 1e-8)
  assert.deepEqual(browser.errors, [])
  console.log('3D rotation beyond 90 degrees near a wall persists after release and deselection.')
} catch (error) {
  console.error(await evaluate(`({selection:window.handleSelection, model:window.handleFloor?.models[0], mode:window.controls?.()?.mode,
    target:window.controls?.()?.object?.name, preview:window.handlePreview?.(), commits:window.handleCommits})`))
  throw error
} finally { browser.close() }
