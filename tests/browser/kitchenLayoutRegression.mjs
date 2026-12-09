// With Vite running: node tests/browser/kitchenLayoutRegression.mjs [port]
import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'
import { projectDownloadFixtureSource } from './projectDownloadFixture.mjs'

const corners = [{ x: 1, y: 1 }, { x: 6.5, y: 1 }, { x: 6.5, y: 4.7 }, { x: 1, y: 4.7 }]
const walls = corners.map((start, index) => ({ id: 'wall-' + index, kind: 'external', start,
  end: corners[(index + 1) % corners.length], thickness: .3, height: 2.65 }))
const project = { activeFloorId: 'ground', wallKind: 'external',
  floors: [{ id: 'ground', name: 'Ground', elevation: 0, roomHeight: 2.65, slabThickness: .2, walls, roofs: [], rooms: [],
    models: [{ id: 'kitchen-window', modelId: 'window-large-single-pane', position: { x: 6.5, y: 2.65 },
      rotation: Math.PI / 2, scale: 1, wallOpeningBottom: 1.1, wallAttachment: { wallId: 'wall-1', offset: 1.65, side: 1 } }],
  }] }
const browser = await lightingBrowser()
const { call, evaluate } = browser
const wait = expression => browser.wait(expression, 45000)
const button = (label, scope = 'document') =>
  `[...${scope}.querySelectorAll('button')].find(item => item.textContent.trim() === ${JSON.stringify(label)})`
async function click(label, scope) {
  const expression = button(label, scope)
  await wait(`!!(${expression}) && !(${expression}).disabled`)
  await evaluate(`(${expression}).click()`)
}
async function menu(label) {
  await evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await click(label)
}
const panel = "document.querySelector('aside[aria-label=\"Kitchen layout\"]')"
const zonePanel = "document.querySelector('aside[aria-label=\"Cabinet zones\"]')"
const designer = "document.querySelector('dialog.object-builder[open]')"

async function stripPoint(name) {
  const selector = JSON.stringify('.' + name)
  await wait(`!!recoveryKonva.stages[0]?.findOne(${selector})`)
  const point = await evaluate(`(() => {
    const stage = recoveryKonva.stages[0]
    const container = stage.container()
    const rect = container.getBoundingClientRect()
    const strips = stage.find(${selector}).sort((a, b) => b.width() * b.height() - a.width() * a.height())
    for (const run of strips) {
      for (const fraction of [.5, .25, .75, .1, .9]) {
        const point = run.getAbsoluteTransform().point({ x: run.width() * fraction, y: run.height() * fraction })
        const x = rect.x + point.x, y = rect.y + point.y
        if (container.contains(document.elementFromPoint(x, y))) return { x, y }
      }
    }
    return null
  })()`)
  assert.ok(point, `No reachable ${name} strip`)
  return point
}

async function clickPlanPoint(point) {
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 })
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 })
}

async function selectRuns(count) {
  for (let index = 0; index < count; index++) {
    const before = await evaluate(`recoveryKonva.stages[0].find('.kitchen-area-selected').length`)
    await clickPlanPoint(await stripPoint('kitchen-area-run'))
    await wait(`recoveryKonva.stages[0].find('.kitchen-area-selected').length > ${before}`)
  }
}

async function drawZone(start, end) {
  const points = await evaluate(`(() => {
    const stage = recoveryKonva.stages[0]
    const rect = stage.container().getBoundingClientRect()
    return ${JSON.stringify([start, end])}.map(([x, y]) => ({
      x: rect.x + stage.x() + x * 60 * stage.scaleX(),
      y: rect.y + stage.y() + y * 60 * stage.scaleY(),
    }))
  })()`)
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...points[0], button: 'left', buttons: 1, clickCount: 1 })
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...points[1], button: 'left', buttons: 1 })
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...points[1], button: 'left', buttons: 0, clickCount: 1 })
}

try {
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}${projectDownloadFixtureSource}
    window.fixture = ${JSON.stringify(project)}
    window.kitchenAiRequests = []
    window.kitchenReviewRequests = []
    window.generalAgentRequests = []
    const realFetch = window.fetch.bind(window)
    window.fetch = async (url, init) => {
      if (url === '/api/workspace/assistant/agent') {
        if (init?.method !== 'POST') return Response.json({ demo: true, live: true })
        generalAgentRequests.push(JSON.parse(init.body))
        return Response.json({ error: 'Kitchen request reached the general agent.' }, { status: 400 })
      }
      if (url === '/api/workspace/assistant/kitchen/review') {
        kitchenReviewRequests.push(JSON.parse(init.body))
        return Response.json({ message: 'The low cabinets leave the window visually clear.', usage: { inputTokens: 411, outputTokens: 33 } })
      }
      if (url !== '/api/workspace/assistant/kitchen') return realFetch(url, init)
      const request = JSON.parse(init.body)
      kitchenAiRequests.push(request)
      const choice = request.choices.at(-1)
      const runs = request.walls.filter(wall => wall.freeMm.length).map(wall => ({
        wall: wall.id, startMm: wall.freeMm[0][0], endMm: wall.freeMm[0][1],
      }))
      const asksForEyeLevel = request.brief.includes('eye-level')
      const layout = request.requirements.pantriesAtEnds || asksForEyeLevel ? { shape: 'straight', runs: [runs[0]] }
        : choice?.shape === 'u-shaped' && runs.length === 3 ? { shape: 'u-shaped', runs } : null
      const cabinetSettings = request.requirements.pantriesAtEnds || asksForEyeLevel ? { uppers: false } : undefined
      return Response.json({ choice: layout ? null : choice?.id ?? null, layout, cabinetSettings, message: 'An unfitted layout description.',
        usage: { inputTokens: 651, outputTokens: 43 } })
    }
    window.fixtureName = 'assistant-kitchen.house.json'
    window.projectFileFixture = async () => [{ getFile: async () => new File([JSON.stringify(window.fixture)], window.fixtureName) }]
    window.projectDownloadFixture = async () => ({ createWritable: async () => ({
      write: async value => { window.savedKitchen = JSON.parse(value) }, close: async () => {}
    }) })` })
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5173}/tests/browser/editorRegression.html?lightingModel=design` })
  await browser.wait(`!!document.querySelector('[aria-label="Project menu"]')`, 180_000)
  await menu('Open from device...')
  await wait("document.querySelector('.viewport-caption')?.textContent.includes('assistant-kitchen')")
  await evaluate(`(async () => {
    const { createKitchenUnitDesign } = await import('/src/kitchenUnitDesign.ts')
    const { getKitchenAppearance, saveKitchenStyle } = await import('/src/kitchenUnitTemplates.ts')
    const { modelsById } = await import('/src/models/modelLibrary.ts')
    for (const [id, name, frontColor] of [['willow', 'Willow', '#476755'], ['other', 'Other', '#f0e4c2']]) {
      saveKitchenStyle({ id, name, appearance: getKitchenAppearance({ ...createKitchenUnitDesign(),
        doorStyle: 'raised-panel', handleFinish: 'brushed-bronze', frontColor }) })
    }
    window.previewMeshes = () => perfScene()?.scene.getObjectByName('assistant-kitchen-preview')
    window.kitchenModels = () => [...modelsById.values()].filter(model => model.id.startsWith('custom-kitchen-unit-kitchen-layout-'))
  })()`)

  await menu('AI Design Assistant')
  const firstBrief = 'Plan a straight kitchen with my Willow style and base units only.'
  await evaluate(`(() => {
    const field = document.querySelector('#design-assistant-request')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify(firstBrief)})
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await click('Send')
  await wait(`${panel}?.textContent.includes('Preview whole room')`)
  assert.equal(await evaluate('kitchenAiRequests.length'), 0)
  await click('Choose on plan', panel)
  await click('Use marked areas', panel)
  await click('Draw a custom area', panel)
  await wait(`!!recoveryKonva.stages[0]?.findOne('.kitchen-zone-drawing-surface')`)
  await drawZone([3, 1.151], [3, 1.151])
  await wait(`${zonePanel}.textContent.includes('1 area marked')`)
  await click('Cancel', zonePanel)
  await wait(`${panel}?.textContent.includes('Draw a custom area')`)
  await click('Draw a custom area', panel)
  await wait(`!!recoveryKonva.stages[0]?.findOne('.kitchen-zone-drawing-surface')`)
  await drawZone([3, 1.151], [3, 1.151])
  await wait(`${zonePanel}.textContent.includes('1 area marked')`)
  await click('Done drawing', zonePanel)
  await selectRuns(1)
  await click('Continue', panel)
  await wait(`${panel}?.textContent.includes('1 cabinet area')`)
  assert.equal(await evaluate(`${panel}.querySelector('textarea').value`), firstBrief)
  assert.equal(await evaluate('kitchenAiRequests.length'), 0)
  await click('Preview kitchen', panel)
  await wait(`!!${panel}.querySelector('[aria-label="Kitchen preview"]')`)
  assert.equal(await evaluate('kitchenAiRequests[0].zones.length'), 1)
  await evaluate(`${panel}.querySelector('[aria-label="Back to AI Design Assistant"]').click()`)
  await evaluate(`document.querySelector('button[aria-label="Undo"]').click()`)
  await wait(`!recoveryKonva.stages[0]?.findOne('.kitchen-cabinet-zone')`)
  await click('Kitchen Assistant')
  await click('Use marked areas', panel)
  await wait(`${panel}?.querySelector('[aria-label="Choose the kitchen area"]') && !!recoveryKonva.stages[0]?.findOne('.kitchen-area-run')`)
  assert.doesNotMatch(await evaluate(`${panel}.textContent`), /\b(?:Base|Wall) \d+\b/)
  assert.equal(await evaluate(`recoveryKonva.stages[0].findOne('.kitchen-area-picker').find('Text').length`), 0)
  assert.equal(await evaluate(`recoveryKonva.stages[0].findOne('.kitchen-area-dim')?.fill()`), '#f8fafc66')
  assert.equal(await evaluate(`!!recoveryKonva.stages[0].findOne('.dimension-rulers')`), false)
  assert.equal(await evaluate(`!!document.querySelector('.floor-area-summary')`), false)
  assert.equal(await evaluate(`recoveryKonva.stages[0].findOne('.existing-plan-rooms')
    .find('Text').some(label => label.text().includes('m²'))`), false)
  const unmarked = `recoveryKonva.stages[0].find('.kitchen-area-run')`
  const marked = `recoveryKonva.stages[0].find('.kitchen-area-selected')`
  const outlined = `${unmarked}.every(strip => strip.fill() === 'transparent' && strip.stroke() && strip.dash()?.[0] === 1)`
  const hover = `${unmarked}.some(strip => strip.stroke() === '#2563eb' && !strip.dash()?.length)`
  const pickedGreen = `${marked}.some(strip => strip.fill() === '#05966966' && strip.stroke() === '#047857')`
  const continueButton = button('Continue', panel)
  assert.equal(await evaluate(outlined), true)
  assert.equal(await evaluate(`(() => {
    const layer = recoveryKonva.stages[0].findOne('.kitchen-area-picker')
    const strips = layer.find('.kitchen-area-run')
      .map(strip => ({ x: strip.x(), y: strip.y(), width: strip.width(), height: strip.height() }))
    return strips.some((first, index) => strips.slice(index + 1).some(second =>
      Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x) > .001 &&
      Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y) > .001))
  })()`), false)
  const point = await stripPoint('kitchen-area-run')
  const away = { x: 1100, y: 500 }
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  await wait(hover)
  assert.equal(await evaluate(`getComputedStyle(recoveryKonva.stages[0].getContent()).cursor`), 'pointer')
  assert.equal(await evaluate(`${marked}.length`), 0)
  assert.equal(await evaluate(`(${continueButton}).disabled`), true)
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...away })
  await wait(outlined)
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  await wait(hover)
  const panBefore = await evaluate('recoveryKonva.stages[0].position()')
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 })
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x + 5, y: point.y, button: 'left', buttons: 1 })
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x + 5, y: point.y, button: 'left', buttons: 0, clickCount: 1 })
  await wait(`${pickedGreen} && !(${continueButton}).disabled`)
  assert.deepEqual(await evaluate('recoveryKonva.stages[0].position()'), panBefore)
  await clickPlanPoint({ x: point.x + 5, y: point.y })
  await wait(`${marked}.length === 0 && ${hover} && (${continueButton}).disabled`)
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...away })
  await wait(outlined)
  await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
  await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await wait(pickedGreen)
  await clickPlanPoint(point)
  await wait(`${marked}.length === 0`)
  await selectRuns(1)
  const zoomLabel = '[aria-label="Reset zoom"]'
  const beforeZoom = await evaluate(`document.querySelector(${JSON.stringify(zoomLabel)}).textContent`)
  const zoomPoint = await stripPoint('kitchen-area-selected')
  await call('Input.dispatchMouseEvent', { type: 'mouseWheel', ...zoomPoint, deltaX: 0, deltaY: -100 })
  await wait(`document.querySelector(${JSON.stringify(zoomLabel)}).textContent !== ${JSON.stringify(beforeZoom)}`)
  const zoomedPoint = await stripPoint('kitchen-area-selected')
  await clickPlanPoint(zoomedPoint)
  await wait(`${marked}.length === 0 && (${continueButton}).disabled`)
  await clickPlanPoint(zoomedPoint)
  await wait(pickedGreen)
  assert.equal(await evaluate('kitchenAiRequests.length'), 1)
  await click('Continue', panel)
  await wait(`!!${panel}.querySelector('textarea')`)
  assert.equal(await evaluate(`!!recoveryKonva.stages[0].findOne('.kitchen-area-dim')`), false)
  assert.equal(await evaluate(`!!recoveryKonva.stages[0].findOne('.dimension-rulers')`), true)
  await evaluate(`(() => {
    const style = ${panel}.querySelectorAll('select')[1]
    style.value = 'willow'
    style.dispatchEvent(new Event('change', { bubbles: true }))
    const brief = ${panel}.querySelector('textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(brief, 'Plan a practical kitchen.')
    brief.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await click('Preview kitchen', panel)
  await wait(`!!${panel}.querySelector('[aria-label="Kitchen preview"]')`)
  assert.equal(await evaluate('kitchenAiRequests.at(-1).zones.length'), 1)
  assert.equal(await evaluate('kitchenAiRequests.at(-1).wallZones'), undefined)
  assert.equal(await evaluate('kitchenAiRequests.at(-1).requirements.uppersOnAllRuns'), true)
  assert.ok(await evaluate(`kitchenAiRequests.at(-1).choices.some(choice =>
    choice.cabinets.some(cabinet => cabinet.type.includes('base')) &&
    choice.cabinets.some(cabinet => cabinet.type.includes('wall unit')))`))
  await click('Choose on plan', panel)
  await click('Back to brief', panel)
  await wait(`!!${panel}.querySelector('[aria-label="Kitchen preview"]')`)
  assert.equal(await evaluate('kitchenAiRequests.length'), 2)
  await click('Choose on plan', panel)
  await click('Use whole room', panel)
  await wait(`!!${panel}.querySelector('[aria-label="Kitchen preview"]')`)
  assert.equal(await evaluate('kitchenAiRequests.length'), 3)
  assert.equal(await evaluate('kitchenAiRequests.at(-1).zones.length'), 0)
  assert.equal(await evaluate('kitchenAiRequests.at(-1).wallZones'), undefined)
  await evaluate(`${panel}.querySelector('[aria-label="Back to AI Design Assistant"]').click()`)
  await evaluate('window.kitchenAiRequests.length = 0')

  await menu('Kitchen designer')
  const controls = await evaluate(`(() => {
    const measure = selector => ${designer}.querySelector(selector).getBoundingClientRect().height
    return { family: measure('.kitchen-template-groups button'), select: measure('.kitchen-designer-options select'),
      preview: measure('.kitchen-designer-preview') }
  })()`)
  assert.ok(controls.family < 48 && controls.select < 48, JSON.stringify(controls))
  assert.ok(controls.preview > 220, JSON.stringify(controls))
  await click('Draw cabinet zones', designer)
  await wait(`!!recoveryKonva.stages[0]?.findOne('.kitchen-zone-drawing-surface')`)
  await drawZone([2.25, 1.02], [6.39, 1.85])
  await wait(`${zonePanel}.textContent.includes('1 area marked')`)
  await drawZone([5.65, 1.02], [6.39, 4.48])
  await wait(`${zonePanel}.textContent.includes('2 areas marked')`)
  await click('Done drawing', zonePanel)
  await wait(`${designer}?.textContent.includes('2 boxes on this floor')`)
  await evaluate(`document.querySelector('[aria-label="Close kitchen designer"]').click()`)
  await menu('AI Design Assistant')
  await wait(`!!document.querySelector('select[aria-label="Assistant mode"] option[value="live"]')`)
  await evaluate(`(() => {
    const select = document.querySelector('select[aria-label="Assistant mode"]')
    select.value = 'live'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await evaluate(`(() => {
    const field = document.querySelector('#design-assistant-request')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field,
      'Put the L-shaped kitchen at the windowed end of Room 1 on Floor 0, with my Willow style and base units only, with units flowing under the window')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await click('Send')
  await wait(`!!${panel}`)
  assert.deepEqual(await evaluate(`[...${panel}.querySelectorAll('select')].slice(1).map(select => select.value)`), ['willow', 'l-shaped'])
  assert.equal(await evaluate(`${panel}.querySelectorAll('input[type="checkbox"]').length`), 0)
  assert.equal(await evaluate(`recoveryKonva.stages[0].find('.kitchen-cabinet-zone').length`), 2)
  await wait(`${panel}.textContent.includes('continuous worktop beneath the window')`)
  await wait(`${panel}.querySelector('[aria-label="Kitchen token usage"]')?.textContent.includes('651 input')`)
  assert.equal(await evaluate('kitchenAiRequests.length'), 1)
  assert.equal(await evaluate('generalAgentRequests.length'), 0)
  const ai = await evaluate('kitchenAiRequests[0]')
  assert.match(ai.brief, /units flowing under the window/)
  assert.equal(ai.requirements.underWindow, true)
  assert.equal(ai.zones.length, 2)
  assert.equal(ai.windows.length, 1)
  assert.ok(ai.choices.every(choice => choice.underWindow))
  await wait(`!!recoveryKonva.stages[0]?.findOne('.assistant-kitchen-cabinet')`)
  await wait(`!!previewMeshes()?.getObjectByName('corner-front-join') && !!previewMeshes()?.getObjectByName('corner-plinth-join')`)
  const count = await evaluate('previewMeshes().children.length')
  assert.ok(count >= 4)
  assert.equal(await evaluate('kitchenModels().length'), 0)
  await click('View in 3D', panel)
  await wait('perfScene()?.camera.position.y > 1.6 && perfScene()?.camera.position.y < 1.7')
  await evaluate(`[...${panel}.querySelectorAll('summary')].find(el => el.textContent === 'AI visual review').click()`)
  await click('Capture 3D crop', panel)
  await wait(`${panel}.querySelector('.kitchen-review-image')?.naturalWidth === 512`)
  const crop = await evaluate(`(() => {
    const image = ${panel}.querySelector('.kitchen-review-image')
    const canvas = document.createElement('canvas')
    canvas.width = 512; canvas.height = 384
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    return { height: image.naturalHeight, colours: new Set(ctx.getImageData(100, 100, 312, 184).data).size }
  })()`)
  assert.equal(crop.height, 384)
  assert.ok(crop.colours > 25, JSON.stringify(crop))
  assert.equal(await evaluate('kitchenReviewRequests.length'), 0)
  await click('Send image to OpenAI', panel)
  await wait(`${panel}.textContent.includes('The low cabinets leave the window visually clear.')`)
  assert.equal(await evaluate('kitchenReviewRequests.length'), 1)
  assert.ok(await evaluate(`kitchenReviewRequests[0].image.startsWith('data:image/jpeg;base64,')`))
  assert.ok(await evaluate(`${panel}.querySelector('[aria-label="Visual review token usage"]').textContent.includes('411 input')`))
  await click('Discard', panel)
  await wait(`!previewMeshes() && !recoveryKonva.stages[0]?.findOne('.assistant-kitchen-cabinet')`)
  assert.equal(await evaluate('kitchenModels().length'), 0)

  await click('Preview kitchen', panel)
  await click('Apply kitchen', panel)
  const applied = `document.querySelector('aside[aria-label="AI Design Assistant"]')?.textContent.includes('Undo removes the whole kitchen')`
  await wait(`${applied} || !!${panel}?.querySelector('.kitchen-layout-notice')`)
  assert.equal(await evaluate(applied), true, await evaluate(`${panel}?.querySelector('.kitchen-layout-notice')?.textContent`))
  await wait('!previewMeshes()')
  await menu('Save to device')
  await wait('!!window.savedKitchen')
  const saved = await evaluate('window.savedKitchen')
  assert.equal(saved.floors[0].models.length, count + 1)
  assert.equal(saved.floors[0].kitchenZones.length, 2)
  assert.deepEqual(saved.floors[0].walls.map(({ openings, ...wall }) => wall), walls)
  const definitions = saved.modelDefinitions.filter(definition => definition.kitchenUnitDesign?.styleId === 'willow')
  assert.equal(definitions.length, count)
  assert.ok(definitions.every(({ kitchenUnitDesign }) => kitchenUnitDesign.frontColor === '#476755' &&
    kitchenUnitDesign.doorStyle === 'raised-panel' && kitchenUnitDesign.handleFinish === 'brushed-bronze'))
  assert.ok(definitions.some(({ kitchenUnitDesign }) => kitchenUnitDesign.fittedCorner))
  assert.ok(saved.floors[0].models.filter(model => model.id !== 'kitchen-window')
    .every(model => model.position.x > 6.3 || model.position.y < 1.2))

  await evaluate(`window.savedKitchen = null; document.querySelector('button[aria-label="Undo"]').click()`)
  await menu('Save to device')
  await wait('!!window.savedKitchen')
  assert.deepEqual(await evaluate('window.savedKitchen.floors[0].models.map(model => model.id)'), ['kitchen-window'])
  assert.equal(await evaluate('window.savedKitchen.floors[0].kitchenZones.length'), 2)

  await evaluate(`(() => {
    const field = document.querySelector('#design-assistant-request')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field,
      'Can you lay out a kitchen in the space provided using Willow? I’d like two tall units either side to frame the kitchen. Please ensure units run along both available walls. Keep the wall above the worktop bare.')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await click('Send')
  await wait(`${panel}?.textContent.includes('marked zones.') && ${panel}.textContent.includes('one at each end')`)
  const pantryRequest = await evaluate('kitchenAiRequests.at(-1)')
  assert.equal(pantryRequest.requirements.pantriesAtEnds, true)
  assert.equal(pantryRequest.requirements.fillSpace, true)
  assert.equal(pantryRequest.requirements.twoWalls, true)
  assert.equal(pantryRequest.walls.length, 2)
  assert.equal(pantryRequest.requirements.uppers, true)
  assert.ok(pantryRequest.choices.length && pantryRequest.choices.every(choice => choice.shape === 'l-shaped'))
  assert.equal(await evaluate(`${panel}.textContent.includes('An unfitted layout description.')`), false)
  await click('Apply kitchen', panel)
  await wait(`!previewMeshes() && !!document.querySelector('aside[aria-label="AI Design Assistant"]')`)
  await evaluate('window.savedKitchen = null')
  await menu('Save to device')
  await wait('!!window.savedKitchen')
  const framedProject = await evaluate('window.savedKitchen')
  assert.ok(framedProject.modelDefinitions.every(definition => definition.kitchenUnitDesign?.unitType !== 'wall'))
  const pantries = framedProject.modelDefinitions.filter(definition => definition.kitchenUnitDesign?.unitType === 'tall')
  assert.equal(pantries.length, 2)
  const positions = framedProject.floors[0].models.filter(model => pantries.some(pantry => pantry.id === model.modelId)).map(model => model.position)
  assert.ok(positions.some(position => position.y < 1.2 && position.x < 3))
  assert.ok(positions.some(position => position.x > 6.3 && position.y > 3.8))
  await evaluate(`document.querySelector('button[aria-label="Undo"]').click()`)

  await evaluate(`(() => {
    const field = document.querySelector('#design-assistant-request')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field,
      "Layout a kitchen in the available space using Willow. Please use both walls. I'd like wall units on both walls too.")
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await click('Send')
  await wait(`${panel}?.textContent.includes('Wall cabinets fit on both walls.')`)
  assert.equal(await evaluate('kitchenAiRequests.at(-1).requirements.uppersOnAllRuns'), true)
  await click('Apply kitchen', panel)
  await wait(`!previewMeshes() && !!document.querySelector('aside[aria-label="AI Design Assistant"]')`)
  await evaluate('window.savedKitchen = null')
  await menu('Save to device')
  await wait('!!window.savedKitchen')
  const upperProject = await evaluate('window.savedKitchen')
  const upperDefinitions = upperProject.modelDefinitions.filter(definition => definition.kitchenUnitDesign?.unitType === 'wall')
  const upperIds = new Set(upperDefinitions.map(definition => definition.id))
  const upperWalls = new Set(upperProject.floors[0].models.filter(model => upperIds.has(model.modelId)).map(model => model.wallAttachment.wallId))
  assert.deepEqual([...upperWalls].sort(), ['wall-0', 'wall-1'])
  await evaluate(`document.querySelector('button[aria-label="Undo"]').click()`)

  const zoneBrief = 'please use the available kitchen zones to create a nice rich kitchen. use wall units where possible and include balanced tall units where appropriate'
  await evaluate(`(() => {
    const field = document.querySelector('#design-assistant-request')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, ${JSON.stringify(zoneBrief)})
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await click('Send')
  await wait(`${panel}?.querySelector('textarea')?.value === ${JSON.stringify(zoneBrief)}`)
  await evaluate(`(() => {
    const style = ${panel}.querySelectorAll('select')[1]
    style.value = 'willow'
    style.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await click('Preview kitchen', panel)
  await wait(`!!${panel}?.querySelector('[aria-label="Kitchen preview"]') && !!previewMeshes()`)
  const zoneRequest = await evaluate('kitchenAiRequests.at(-1)')
  assert.equal(zoneRequest.brief, zoneBrief)
  assert.equal(zoneRequest.requirements.fillSpace, true)
  assert.equal(zoneRequest.requirements.uppersOnAllRuns, true)
  assert.equal(zoneRequest.requirements.balancedTall, true)
  assert.equal(await evaluate('generalAgentRequests.length'), 0)
  await evaluate(`${panel}.querySelector('[aria-label="Back to AI Design Assistant"]').click()`)

  await menu('Kitchen designer')
  await click('Edit cabinet zones', designer)
  await wait(`!!recoveryKonva.stages[0]?.findOne('.kitchen-zone-drawing-surface')`)
  await drawZone([2.25, 3.83], [6.39, 4.65])
  await wait(`${zonePanel}.textContent.includes('3 areas marked')`)
  await click('Done drawing', zonePanel)
  await wait(`${designer}?.textContent.includes('3 boxes on this floor')`)
  await evaluate(`document.querySelector('[aria-label="Close kitchen designer"]').click()`)
  await evaluate(`(() => {
    const field = document.querySelector('#design-assistant-request')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field,
      'Please design a kitchen in the zones given. Should be a galley style with units in a U-shape using Willow and base units only.')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await click('Send')
  await wait(`${panel}?.querySelector('[aria-label="Kitchen preview"]')?.textContent.includes('U-shaped kitchen')`)
  const uRequest = await evaluate('kitchenAiRequests.at(-1)')
  assert.equal(uRequest.zones.length, 3)
  assert.ok(uRequest.choices.every(choice => choice.shape === 'u-shaped' && choice.aisleMm >= 950))
  await wait(`(() => {
    let corners = 0
    previewMeshes()?.traverse(object => { if (object.name === 'corner-front-join') corners++ })
    return corners === 2 && !!previewMeshes()?.getObjectByName('end-filler')
  })()`)
  assert.match(await evaluate('previewMeshes().userData.kitchenPreviewId'), /-designed-/)
  await click('Apply kitchen', panel)
  await wait(`!previewMeshes() && !!document.querySelector('aside[aria-label="AI Design Assistant"]')`)
  await evaluate('window.savedKitchen = null')
  await menu('Save to device')
  await wait('!!window.savedKitchen')
  const uProject = await evaluate('window.savedKitchen')
  assert.equal(uProject.floors[0].kitchenZones.length, 3)
  assert.equal(uProject.modelDefinitions.filter(definition => definition.kitchenUnitDesign?.fittedCorner).length, 2)
  assert.ok(uProject.modelDefinitions.some(definition => definition.kitchenUnitDesign?.endFiller))
  await evaluate(`document.querySelector('button[aria-label="Undo"]').click()`)
  await click('Kitchen Assistant')
  await click('Use marked areas', panel)
  await selectRuns(3)
  await click('Continue', panel)
  await evaluate(`(() => {
    const style = ${panel}.querySelectorAll('select')[1]
    style.value = 'willow'
    style.dispatchEvent(new Event('change', { bubbles: true }))
    const field = ${panel}.querySelector('textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, 'Please use base and eye-level wall cabinets')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await click('Preview kitchen', panel)
  await wait(`${panel}?.textContent.includes('all 3 marked zones')`)
  await wait(`(() => {
    let blanks = 0
    previewMeshes()?.traverse(object => { if (object.name === 'corner-blank') blanks++ })
    return blanks > 2
  })()`)
  const eyeLevelRequest = await evaluate('kitchenAiRequests.at(-1)')
  assert.equal(eyeLevelRequest.requirements.uppers, true)
  assert.equal(eyeLevelRequest.requirements.tall, false)
  await click('Apply kitchen', panel)
  await wait(`!previewMeshes() && !!document.querySelector('aside[aria-label="AI Design Assistant"]')`)
  await evaluate('window.savedKitchen = null')
  await menu('Save to device')
  await wait('!!window.savedKitchen')
  const eyeLevelProject = await evaluate('window.savedKitchen')
  const eyeLevelDefinitions = eyeLevelProject.modelDefinitions.filter(definition => definition.kitchenUnitDesign?.unitType === 'wall')
  assert.ok(eyeLevelDefinitions.some(definition => definition.kitchenUnitDesign.fittedCorner))
  assert.ok(eyeLevelDefinitions.some(definition => definition.kitchenUnitDesign.endFiller?.width === .05))
  assert.ok(eyeLevelProject.modelDefinitions.every(definition => definition.kitchenUnitDesign?.unitType !== 'tall'))
  await evaluate(`document.querySelector('button[aria-label="Undo"]').click()`)
  await click('Kitchen Assistant')
  await click('Use marked areas', panel)
  await click('Draw a custom area', panel)
  await wait(`!!recoveryKonva.stages[0]?.findOne('.kitchen-zone-drawing-surface')`)
  await drawZone([3, 2.08], [3.7, 2.59])
  await wait(`${zonePanel}.textContent.includes('4 areas marked')`)
  await click('Done drawing', zonePanel)
  await selectRuns(4)
  await click('Continue', panel)
  await evaluate(`(() => {
    const style = ${panel}.querySelectorAll('select')[1]
    style.value = 'willow'
    style.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await click('Preview kitchen', panel)
  await wait(`${panel}?.textContent.includes('3 of the 4 chosen areas')`)
  assert.equal(await evaluate(`!!${panel}.querySelector('[aria-label="Kitchen preview"]')`), false)
  assert.equal(await evaluate('kitchenAiRequests.at(-1).choices.length'), 0)
  assert.deepEqual(browser.errors, [])
  console.log('Kitchen assistant reveals wall runs on hover, fits both cabinet levels in marked areas and saves applied layouts.')
} finally {
  browser.close()
}
