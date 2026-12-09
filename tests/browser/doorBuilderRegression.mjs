// With Vite running: node tests/browser/doorBuilderRegression.mjs [port]
import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const browser = await lightingBrowser()
const { evaluate, wait, call } = browser
const localHandleMaterial = { id: 'local-material-door-handle-test', productName: 'Test handle enamel',
  manufacturer: 'My materials', category: 'paint', pbr: { baseColor: '#316477', metalness: .25, roughness: .36 } }
const polishedGold = { ...localHandleMaterial, id: 'local-material-test-polished-gold', productName: 'Polished gold',
  pbr: { baseColor: '#d6ae4d', metalness: 1, roughness: .14, imageBasedLighting: true } }
const floor = { id: 'ground', name: 'Ground', elevation: 0, roomHeight: 3, slabThickness: .2, rooms: [],
  walls: [{ id: 'wall', start: { x: 0, y: 0 }, end: { x: 6, y: 0 }, kind: 'external', thickness: .25, height: 3 }],
  models: [], roofs: [] }
const project = { activeFloorId: 'ground', wallKind: 'external', floors: [floor], materialDefinitions: [localHandleMaterial, polishedGold] }
const button = label => `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled)`
const field = label => `[...document.querySelectorAll('dialog[open] label')].find(l => l.textContent.trim().startsWith(${JSON.stringify(label)}))?.querySelector('select, input')`
const clickAria = async label => {
  const control = `document.querySelector(${JSON.stringify(`[aria-label="${label}"]`)})`
  await wait(`!!(${control})`, 20000)
  await evaluate(`(${control}).click()`)
}
const click = async label => {
  await wait(`!!(${button(label)})`, 20000)
  await evaluate(`(${button(label)}).click()`)
}
const choose = async (label, value) => {
  const control = field(label)
  await wait(`!!(${control})`, 20000)
  await evaluate(`{ const el = ${control}; el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', { bubbles: true })) }`)
}
const selectHardwareMaterial = async (label, id = localHandleMaterial.id) => {
  await clickAria(label + ' material')
  const material = `document.querySelector('dialog[open] [data-material-id="${id}"]')`
  await wait(`!!${material}`, 4000)
  await evaluate(`${material}.click()`)
}
const loadProject = async data => {
  await evaluate(`window.doorProjectFixture = ${JSON.stringify(data)}`)
  await clickAria('Project menu')
  await click('Open from device...')
}
try {
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5180}/tests/browser/roofCreatePreviewRegression.html?basic-scene&pbr-materials` })
  await wait("!!window.roofCreateScene?.()", 60000)
  await evaluate(`${projectFileInputFixtureSource}
    window.projectFileFixture = async () => [{ getFile: async () => new File([JSON.stringify(doorProjectFixture)], 'handles.house.json') }]`)
  await loadProject(project)
  await wait("document.body.textContent.includes('handles / Ground')", 20000)
  const addObject = 'document.querySelector(\'[aria-label="Add object"]\')'
  await wait(`!!${addObject}`, 60000)
  await evaluate(`${addObject}.click()`)
  await click('Object browser')
  const library = "document.querySelector('.model-selector-library-row select')"
  await wait(`${library}?.value === 'public'`)
  assert.equal(await evaluate("!!document.querySelector('.model-option[draggable=true], .model-option-remove, [data-drop-folder]')"), false)
  for (const label of ['+ New object', 'Import model', '+ New folder']) {
    assert.equal(await evaluate(`!!(${button(label)})`), false)
  }
  for (const label of ['Filter', 'Browse folders']) assert.ok(await evaluate(`!!(${button(label)})`))
  assert.ok(await evaluate(`!!document.querySelector('[aria-label="Search objects"]')`))
  await evaluate(`{${library}.value = 'mine'; ${library}.dispatchEvent(new Event('change', { bubbles: true }))}`)
  await click('+ New folder')
  await evaluate(`{
    const input = document.querySelector('.object-browser-form input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Workshop/Prototypes')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }`)
  await click('Create folder')
  const buildHere = `document.querySelector('[aria-label="Build in Workshop/Prototypes"]')`
  await wait(`!!${buildHere}?.offsetWidth`)
  await clickAria('Close model selector')
  await clickAria('Add object')
  await click('Object browser')
  await wait(`!!${buildHere}?.offsetWidth`)
  assert.deepEqual(await evaluate(`Array.from(${buildHere}.options, option => option.value).filter(Boolean)`),
    ['stairs', 'picture-frame', 'kitchen-unit', 'windows', 'doors', 'garage-door'])
  await evaluate(`{${buildHere}.value = 'doors'; ${buildHere}.dispatchEvent(new Event('change', { bubbles: true }))}`)
  await choose('Door type', 'front')
  await choose('Door knocker', 'urn')
  await evaluate("window.doorPreview = () => window.roofCreateStates().find(s => s.gl.domElement.closest('.door-builder-preview'))?.scene")
  await wait("!!doorPreview()?.getObjectByName('urn-pull')", 30000)
  await wait("!!doorPreview()?.getObjectByName('handle-backplate')", 4000)
  await choose('Handle style', 'decorative-knob')
  await choose('Knob position', 'centre')
  await choose('Handle finish', 'brushed-gold')
  await wait(`(() => {
    const leaf = doorPreview()?.getObjectByName('door-leaf-0')
    const handle = leaf?.getObjectByName('door-handle')
    return handle?.geometry.type === 'LatheGeometry' && Math.abs(leaf.position.x + handle.position.x) < .001 &&
      handle.material.color.getHexString() === 'd6af64'
  })()`, 4000)
  await selectHardwareMaterial('Handle', polishedGold.id)
  const handleMaterial = "doorPreview()?.getObjectByName('door-handle')?.material"
  await wait(`${handleMaterial}?.envMap?.isRenderTargetTexture === true`, 10000)
  assert.deepEqual(await evaluate(`(() => { const m = ${handleMaterial}; return [m.color.getHexString(), m.metalness, m.roughness, m.anisotropy, m.envMapIntensity] })()`),
    ['d6ae4d', 1, .14, 0, .55])
  await selectHardwareMaterial('Handle')
  await wait("doorPreview()?.getObjectByName('door-handle')?.material.color.getHexString() === '316477'", 4000)
  assert.equal(await evaluate(`${handleMaterial}.envMap === null`), true)
  assert.equal(await evaluate("doorPreview().getObjectByName('door-knocker').material.color.getHexString()"), 'd6af64')
  await selectHardwareMaterial('Letterbox')
  await selectHardwareMaterial('Knocker', polishedGold.id)
  await wait("doorPreview()?.getObjectByName('door-knocker')?.material.envMap?.isRenderTargetTexture === true")
  assert.deepEqual(await evaluate(`['letterbox-flap', 'letterbox-plate', 'knocker-striker', 'urn-pull', 'door-handle']
    .map(name => doorPreview().getObjectByName(name).material.color.getHexString())`),
    ['316477', '316477', 'd6ae4d', 'd6ae4d', '316477'])
  await clickAria('Letterbox material')
  await click('Use original finish')
  await wait("doorPreview()?.getObjectByName('letterbox-flap')?.material.color.getHexString() === 'd6af64'")
  await clickAria('Handle material')
  await click('Use original finish')
  await wait("doorPreview()?.getObjectByName('door-handle')?.material.color.getHexString() === 'd6af64'", 4000)
  await choose('Door type', 'back')
  await choose('Panel layout preset', 'full')
  await wait("!!doorPreview()?.getObjectByName('door-glazing')")
  const paneHeight = () => evaluate(`(() => {
    const geometry = doorPreview().getObjectByName('door-glazing').geometry
    geometry.computeBoundingBox()
    return geometry.boundingBox.max.y - geometry.boundingBox.min.y
  })()`)
  const fullHeight = await paneHeight()
  await wait(`!!(${field('Stable door')})`)
  const toggleStable = () => evaluate(`(${field('Stable door')}).click()`)
  await toggleStable()
  await wait("!!doorPreview()?.getObjectByName('door-leaf-1')", 4000)
  assert.ok(await evaluate(`!!(${button('Save to My openings')})`))
  assert.ok(await paneHeight() < fullHeight)
  const setSplit = value => evaluate(`{
    const input = ${field('Split above leaf bottom')}
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }`)
  await setSplit('1600')
  await wait("document.querySelector('.door-preview-controls p')?.textContent === 'Last valid preview'", 4000)
  assert.ok(await evaluate("!!doorPreview().getObjectByName('door-leaf-1')"))
  assert.equal(await evaluate(`!!(${button('Save to My openings')})`), false)
  await setSplit('1025')
  await wait(`!!(${button('Save to My openings')})`, 4000)
  await toggleStable()
  await wait("!!doorPreview()?.getObjectByName('door-glazing') && !doorPreview().getObjectByName('door-leaf-1')", 4000)
  assert.equal(await paneHeight(), fullHeight)
  await choose('Panel layout preset', 'half')
  await choose('Selected panel', '1')
  await choose('Glass columns', '2')
  await choose('Glass rows', '3')
  await wait("document.querySelectorAll('.door-panel-diagram span').length === 3", 4000)
  await wait("doorPreview()?.getObjectByName('door-glazing')?.geometry.attributes.position.count > 100", 4000)
  await toggleStable()
  await choose('Panel layout preset', 'grid')
  await wait(`!!(${button('Save to My openings')})`, 4000)
  await choose('Lower handle style', 'round-knob')
  await choose('Upper handle style', 'ring-pull')
  await wait("doorPreview()?.getObjectByName('door-leaf-1')?.getObjectByName('door-handle')?.geometry.type === 'TorusGeometry'", 4000)
  assert.equal(await evaluate("doorPreview().getObjectByName('door-leaf-0').getObjectByName('door-handle').geometry.type"), 'SphereGeometry')
  await click('Preview open')
  await wait("Math.abs(doorPreview()?.getObjectByName('door-leaf-1')?.rotation.y) > 1")
  assert.equal(await evaluate("Math.abs(doorPreview().getObjectByName('door-leaf-0').rotation.y)"), 0)
  await choose('Door type', 'bifold')
  await choose('Folding panels', '5')
  await choose('Stacking side', 'right')
  await click('Preview open')
  await wait("Math.abs(doorPreview()?.getObjectByName('door-leaf-4')?.rotation.y) > 1.56")
  await click('Save to My openings')
  await wait("!document.querySelector('.door-builder-preview')")
  await wait(`!!${buildHere}?.parentElement.querySelector('.model-option')`)
  const objectRow = `${buildHere}.parentElement.querySelector('.model-option-wrap')`
  assert.equal(await evaluate(`!!(${button('Manage')})`), false)
  await evaluate(`${objectRow}.querySelector('button[title^="Edit "] svg').closest('button').click()`)
  await wait("!!document.querySelector('dialog[open]') && document.querySelector('.model-selector').inert")
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('dialog[open] footer button'), b => b.textContent.trim())`),
    ['Save and place', 'Save'])
  assert.equal(await evaluate('document.activeElement.textContent.trim()'), 'Save')
  await clickAria('Close edit door')
  await wait(`!!${buildHere}?.offsetWidth && !document.querySelector('.model-selector').inert`)
  await evaluate(`${objectRow}.querySelector('button[title^="Edit "]').click()`)
  await wait("document.activeElement.matches('dialog[open] button[data-default-save]')")
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', windowsVirtualKeyCode: 13 })
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await wait(`!!${buildHere}?.offsetWidth && !document.querySelector('.model-selector').inert`, 10000)
  await evaluate(`{
    const source = ${objectRow}.querySelector('.model-option[draggable=true]')
    window.folderMove = new DataTransfer()
    source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: folderMove }))
  }`)
  await wait("!!document.querySelector('.object-browser-drop-list')")
  await evaluate(`document.querySelector('summary[data-drop-folder="Workshop"]').dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: folderMove }))`)
  await wait("document.querySelector('.object-browser-move-status').textContent.endsWith(' to Workshop.')")
  await click('All folders')
  const workshop = `document.querySelector('[aria-label="Build in Workshop"]').parentElement`
  const removeButton = `${workshop}.querySelector('.model-option-remove')`
  await wait(`!!${removeButton}?.offsetWidth`)
  await evaluate(`${removeButton}.click()`)
  await wait("document.querySelector('dialog.editor-dialog[open] h2')?.textContent.startsWith('Remove ')")
  assert.equal(await evaluate("document.activeElement.textContent"), 'Cancel')
  await click('Remove from My objects')
  await wait("document.querySelector('.object-browser-move-status').textContent.endsWith(' from My objects.')")
  await evaluate("document.querySelector('.object-browser-scope input').click()")
  await click('Restore')
  await wait(`!!${removeButton}?.offsetWidth`)
  // Reload through the same local library entry point used when opening a new house.
  const doors = await evaluate("(async () => (await (await import('/src/doorLibrary.ts')).loadDoorLibrary()).map(d => ({ type: d.doorDesign.type, count: d.doorDesign.foldPanels, side: d.doorDesign.handing, mount: d.wallMount })))()")
  assert.ok(doors.some(d => d.type === 'bifold' && d.count === 5 && d.side === 'right' && d.mount === 'patio-door'))
  await click('+ New object')
  await click('Build a door')
  await choose('Door type', 'french')
  await choose('Glass columns', '2')
  await choose('Glass rows', '4')
  await choose('Handle style', 'rosette-lever')
  await selectHardwareMaterial('Handle')
  await wait(`[0, 1].every(index => doorPreview()?.getObjectByName('door-leaf-' + index)?.getObjectByName('door-glazing')?.geometry.attributes.position.count > 100)`, 4000)
  await wait(`[0, 1].every(index => !!doorPreview()?.getObjectByName('door-leaf-' + index)?.getObjectByName('handle-escutcheon'))`, 4000)
  await click('Save to My openings')
  await wait("!document.querySelector('.door-builder-preview')")
  const french = await evaluate("(async () => (await (await import('/src/doorLibrary.ts')).loadDoorLibrary()).find(d => d.doorDesign.type === 'french')?.doorDesign)()")
  assert.deepEqual(french.panels[0].glazingGrid, { columns: 2, rows: 4 })
  assert.equal(french.handleStyle, 'rosette-lever')
  assert.equal(french.handleMaterialId, localHandleMaterial.id)
  const definition = await evaluate("(async () => (await (await import('/src/doorLibrary.ts')).loadDoorLibrary()).find(d => d.doorDesign.type === 'french'))()")
  await clickAria('Close model selector')
  await loadProject({ ...project, modelDefinitions: [definition], floors: [{ ...floor, models: [{
    id: 'material-door', modelId: definition.id, position: { x: 3, y: 0 }, scale: 1, rotation: 0,
    wallAttachment: { wallId: 'wall', side: 1, offset: 3 },
  }] }] })
  const placedDoor = "roofCreateScene()?.getObjectByName('model-transform-material-door')"
  await wait(`${placedDoor}?.getObjectByName('door-handle')?.material.color.getHexString() === '316477'`, 20000)
  assert.equal(await evaluate(`${placedDoor}.getObjectByName('hinge').material.color.getHexString()`), 'bdc3c8')
  assert.deepEqual(browser.errors, [])
  console.log('Passed exterior fittings, handle styles and custom materials, stable and folding animation, and glazing grids.')
} finally {
  browser.close()
}
