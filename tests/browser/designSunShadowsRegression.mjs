// With Vite running: node tests/browser/designSunShadowsRegression.mjs [port]
import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'
import { doorDefinition, doorTypePreset } from '../../src/doorDesign.ts'

const browser = await lightingBrowser()
const { call, evaluate, wait } = browser
const foldingDoor = doorDefinition('folding-test', 'Folding door', { ...doorTypePreset('bifold'), foldPanels: 2 })
const project = {
  activeFloorId: 'ground', wallKind: 'external', sunPosition: { azimuth: Math.PI / 2, elevation: .6 },
  modelDefinitions: [foldingDoor],
  floors: [{ id: 'ground', name: 'Ground', elevation: 0, roomHeight: 2.8, slabThickness: .2,
    walls: [
      { id: 'wall', start: { x: -2, y: 0 }, end: { x: 2, y: 0 }, thickness: .25, height: 2.5, kind: 'external' },
      { id: 'door-wall', start: { x: 6, y: 4 }, end: { x: 12, y: 4 }, thickness: .25, height: 2.5, kind: 'external' },
    ],
    models: [{ id: 'folding-door', modelId: foldingDoor.id, position: { x: 9, y: 4 }, scale: 1, rotation: 0,
      wallAttachment: { wallId: 'door-wall', side: 1, offset: 3 }, doorLeafAngles: [90, 0] }],
    rooms: [], roofs: [] }],
}
const ceilingCorners = [{ x: 7, y: 5 }, { x: 11, y: 5 }, { x: 11, y: 9 }, { x: 7, y: 9 }]
const ceilingProject = {
  ...project,
  modelDefinitions: [],
  floors: [{
    ...project.floors[0],
    models: [],
    walls: ceilingCorners.map((start, index) => ({
      id: `room-wall-${index}`, start, end: ceilingCorners[(index + 1) % ceilingCorners.length],
      thickness: .25, height: 2.8, kind: 'external',
    })),
  }],
}
const grazingProject = {
  ...ceilingProject,
  sunPosition: { azimuth: -.33, elevation: .25 },
  floors: [{
    ...ceilingProject.floors[0],
    walls: [
      ...[{ x: -2, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 3 }, { x: -2, y: 3 }].map((start, index, corners) => ({
        id: `grazing-wall-${index}`, start, end: corners[(index + 1) % corners.length],
        thickness: .25, height: 2.8, kind: 'external',
      })),
      { id: 'shadow-caster', start: { x: 3, y: -2 }, end: { x: 3, y: -.4 }, thickness: .25, height: 3.2, kind: 'external' },
    ],
  }],
}
const toggle = 'document.querySelector(\'[aria-label="Sunlight shadows"]\')'
const sunDial = 'document.querySelector(\'[aria-label="Move light source"]\')'
const sunLight = "perfScene().scene.getObjectsByProperty('isDirectionalLight', true).find(light => light.userData.houseDesignerRole === 'sun-light')"
const engineIdle = "document.querySelector('[aria-label=\"3D engine status\"]')?.textContent === 'Engine idle'"
const lightingBadge = "document.querySelector('[aria-label=\"Lighting preview progress\"]')"
const selectProject = (fixture, name) => `window.projectFileFixture = async () => [{ getFile: async () =>
  new File([${JSON.stringify(JSON.stringify(fixture))}], ${JSON.stringify(name + '.house.json')}) }]`
async function loadProject(name) {
  await evaluate("document.querySelector('[aria-label=\"Project menu\"]').click()")
  await evaluate("[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Open from device...').click()")
  await wait(`(() => {
    [...document.querySelectorAll('dialog button')].find(button => /discard changes and open/i.test(button.textContent))?.click()
    return document.body.textContent.includes(${JSON.stringify(name + ' / Ground')}) &&
      perfScene()?.scene.userData.progressiveStartup?.phase === 'full'
  })()`, 60000)
  await wait(engineIdle, 12000)
}
const setCamera = (position, target) => evaluate(`{
  const { camera, invalidate } = perfScene()
  camera.position.set(...${JSON.stringify(position)})
  camera.lookAt(...${JSON.stringify(target)})
  camera.updateMatrixWorld(true)
  invalidate()
}`)
const castingLights = () => evaluate(`(() => {
  const lights = []
  perfScene().scene.traverse(object => {
    if (object.isLight && object.castShadow) lights.push(object.userData.houseDesignerRole ?? object.type)
  })
  return lights
})()`)
async function sampleBrightness(x, y, z) {
  await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
  const clip = await evaluate(`(() => {
    const { camera, gl } = perfScene()
    const rect = gl.domElement.getBoundingClientRect()
    const p = camera.position.clone().set(${x}, ${y}, ${z}).project(camera)
    return { x: Math.round(rect.left + (p.x + 1) * rect.width / 2) - 2,
      y: Math.round(rect.top + (1 - p.y) * rect.height / 2) - 2, width: 5, height: 5, scale: 1 }
  })()`)
  const { data } = await call('Page.captureScreenshot', { format: 'png', clip })
  return evaluate(`(async () => {
    const img = new Image()
    img.src = ${JSON.stringify('data:image/png;base64,' + data)}
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const pixels = ctx.getImageData(0, 0, img.width, img.height).data
    return pixels.reduce((sum, value, index) => index % 4 === 3 ? sum : sum + value, 0) / (img.width * img.height * 3)
  })()`)
}
try {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}
    ${selectProject(project, 'design-shadows')}` })
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5180}/tests/browser/editorRegression.html` })
  await wait(`!!${toggle}`, 60000)
  await loadProject('design-shadows')
  assert.equal(await evaluate(`!!${lightingBadge}`), false)
  assert.equal(await evaluate(`${toggle}.getAttribute('aria-pressed')`), 'false')
  assert.deepEqual(await castingLights(), [])
  assert.equal(await evaluate(`!!${sunDial}`), false)
  await setCamera([5, 5.5, -8], [0, .4, -.2])
  const groundBrightness = () => sampleBrightness(.2, -.01, -1.5)
  const wallBrightness = () => sampleBrightness(.4, 1.45, -.125)
  const unshadowed = await groundBrightness()
  await evaluate(`${toggle}.click()`)
  await wait(`(() => {
    const { scene, gl } = perfScene()
    let sun
    scene.traverse(object => { if (object.userData.houseDesignerRole === 'sun-light') sun = object })
    return gl.shadowMap.enabled && sun?.shadow.map && sun.shadow.intensity === 1 && !scene.userData.shaderWarmupPending &&
      Math.abs(sun.position.x - sun.target.position.x) < .001 && sun.position.z > sun.target.position.z
  })()`, 30000)
  assert.equal(await evaluate(`${toggle}.getAttribute('aria-pressed')`), 'true')
  assert.deepEqual(await castingLights(), ['sun-light'])
  const shadowed = await groundBrightness()
  const shadedWall = await wallBrightness()
  assert.ok(unshadowed - shadowed > 20, `Expected a visible shadow on the ground (${unshadowed} → ${shadowed}).`)
  await wait(`!!${sunDial}`, 4000)
  const dialPoint = await evaluate(`(() => {
    const r = ${sunDial}.getBoundingClientRect()
    return { x: r.left + r.width * .5, y: r.top + r.height * .2 }
  })()`)
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1, ...dialPoint })
  await wait(`(${sunLight})?.position.z < 0`, 4000)
  assert.ok(await groundBrightness() - shadowed > 20, 'Moving the dial should move the shadow while dragging.')
  const litWall = await wallBrightness()
  console.log({ shadedWall, litWall, shadowed, unshadowed })
  assert.ok(litWall - shadedWall > 20 && litWall < 245,
    'Sunlight should visibly brighten the white wall without washing it out.')
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1, ...dialPoint })

  const door = "perfScene().scene.getObjectByName('model-transform-folding-door')"
  const doorControls = ".nearby-door-control"
  await wait(`!!${door}?.getObjectByName('door-leaf-0')`, 4000)
  assert.deepEqual(await evaluate(`['door-frame', 'door-leaf-woodwork', 'door-glazing'].map(name => ${door}.getObjectByName(name).castShadow)`),
    [true, true, false], 'The door frame and leaf cast shadows while the glass transmits light.')
  await evaluate(`{
    const { camera, gl, invalidate } = perfScene()
    const leaf = ${door}.getObjectByName('door-leaf-0')
    const wood = leaf.getObjectByName('door-leaf-woodwork')
    const shadowCamera = (${sunLight}).shadow.camera
    window.foldingShadowAngles = []
    const draw = gl.renderBufferDirect
    gl.renderBufferDirect = function (...args) {
      if (args[0] === shadowCamera && args[4] === wood) window.foldingShadowAngles.push(Math.abs(leaf.rotation.y))
      return draw.apply(this, args)
    }
    camera.position.set(9, 1.32, 8)
    camera.lookAt(9, 1.15, 4)
    camera.updateMatrixWorld(true)
    invalidate()
  }`)
  await wait(`document.querySelector('${doorControls} button')?.textContent === 'Close folding doors'`, 8000)
  await evaluate(`document.querySelector('${doorControls} button').click()`)
  await wait('window.foldingShadowAngles.some(angle => angle > .05 && angle < 1.52) && window.foldingShadowAngles.some(angle => angle < .01)', 8000)
  await wait(`document.querySelector('${doorControls} button')?.textContent === 'Open folding doors'`, 4000)
  await evaluate(`{
    const { camera, invalidate } = perfScene()
    camera.position.z = 8.7
    camera.updateMatrixWorld(true)
    invalidate()
  }`)
  await wait(`!document.querySelector('${doorControls}')`, 4000)

  await evaluate(`${toggle}.click()`)
  await wait(`${toggle}.getAttribute('aria-pressed') === 'false' && !${sunDial} && !(${sunLight})`, 4000)
  assert.deepEqual(await castingLights(), [])
  await evaluate("document.querySelector('[aria-label=\"3D view menu\"]').click()")
  await wait("!!document.querySelector('[aria-label=\"Lighting mode\"]')", 4000)
  await evaluate(`{
    const select = document.querySelector('[aria-label="Lighting mode"]')
    select.value = 'existing'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  }`)
  await wait(`${lightingBadge}?.textContent === 'Realistic Preview ready'`, 45000)
  await wait(engineIdle, 12000)
  await evaluate(`{
    const select = document.querySelector('[aria-label="Lighting mode"]')
    select.value = 'design'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  }`)
  await wait(`(${engineIdle}) && !${lightingBadge}`, 12000)
  await evaluate("document.querySelector('[aria-label=\"3D view menu\"]').click()")
  await evaluate(selectProject(ceilingProject, 'design-ceiling'))
  await loadProject('design-ceiling')
  await setCamera([9, 1.38, 8], [9, 2.6, 6.25])
  const ceilingInDesign = await sampleBrightness(9, 2.799, 6.25)
  await evaluate(`${toggle}.click()`)
  await wait(`(${sunLight})?.shadow.map && !perfScene().scene.userData.shaderWarmupPending`, 30000)
  const ceilingWithShadows = await sampleBrightness(9, 2.799, 6.25)
  assert.ok(ceilingWithShadows > 150 && Math.abs(ceilingWithShadows - ceilingInDesign) <= 5,
    `Turning on sun shadows should preserve ceiling brightness (${ceilingInDesign} → ${ceilingWithShadows}).`)

  await evaluate(selectProject(grazingProject, 'design-grazing-sun'))
  await loadProject('design-grazing-sun')
  await setCamera([.3, 3.6, -6], [.4, 1.55, 0])
  await evaluate(`if (${toggle}.getAttribute('aria-pressed') === 'false') ${toggle}.click()`)
  await wait(`(${sunLight})?.shadow.map && !perfScene().scene.userData.shaderWarmupPending`, 30000)
  const grazingShadow = await sampleBrightness(.4, 1.45, -.125)
  // Keep the same material, sun angle and sky fill while removing the occluder's shadow.
  await evaluate(`(${sunLight}).shadow.intensity = 0; perfScene().invalidate()`)
  const grazingSun = await sampleBrightness(.4, 1.45, -.125)
  assert.ok(grazingSun - grazingShadow > 5,
    `A shadow must darken the same exterior patch under oblique sun (${grazingSun} in sun, ${grazingShadow} in shadow).`)
  assert.deepEqual(browser.errors, [])
  console.log({ ceilingInDesign, ceilingWithShadows, grazingSun, grazingShadow })
  console.log('Sunlight shadows follow the dial and folding doors, preserve ceiling brightness and darken exterior walls at oblique angles.')
} finally {
  browser.close()
}
