import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { lightingBrowser } from './lightingHarness.mjs'

const wall = (number, kind, start, end) => ({
  id: `wall-${number}`, kind, start, end, height: 2.4, thickness: kind === 'external' ? 0.3 : 0.15,
})
const corner = { x: 6, y: 3.8 }, otherCorner = { x: 12.2, y: 3.8 }
const walls = process.argv[3] ? JSON.parse(readFileSync(process.argv[3], 'utf8')).floors[1].walls : [
  wall(0, 'external', { x: 2.6, y: 3.8 }, corner),
  wall(1, 'external', corner, { x: 6, y: 1.9 }),
  wall(3, 'external', { x: 12.2, y: 1.9 }, otherCorner),
  wall(4, 'external', otherCorner, { x: 13, y: 3.8 }),
  wall(8, 'internal', corner, { x: 6.1, y: 5.86 }),
  wall(9, 'internal', { x: 6.1, y: 5.86 }, { x: 6.1, y: 7.1 }),
  wall(19, 'internal', { x: 9.82, y: 3.92 }, otherCorner),
  { ...wall(24, 'internal', { x: 8.4, y: 8.3 }, { x: 9.65, y: 8.3 }), openings: [
    { id: 'trace-gap', modelId: 'unfitted-opening', center: 0.98, width: 0.47, height: 2.02, bottom: 0, unfitted: true },
  ] },
]
const find = (items, number) => items.find(item => item.id.endsWith(`wall-${number}`))
const partition = find(walls, 8), exterior = find(walls, 1), angled = find(walls, 19)
const browser = await lightingBrowser()
try {
  await browser.call('Emulation.setDeviceMetricsOverride', { width: 2400, height: 920, deviceScaleFactor: 1, mobile: false })
  const floor = { id: 'upper', name: 'Floor 1', elevation: 2.7, walls, roomHeight: 2.4, slabThickness: 0.3, rooms: [], models: [] }
  floor.groundImage = { name: 'plan', position: { x: 0, y: 0 }, width: 1, length: 1, opacity: 0.45, visible: false,
    dataUrl: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' }
  const fixtureUrl = `http://127.0.0.1:${process.argv[2] ?? 5173}/tests/browser/assistantLayout.html`
  const { identifier } = await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: `window.testFloor = ${JSON.stringify(floor)}` })
  await browser.call('Page.navigate', { url: fixtureUrl })
  await browser.wait(`window.assistantPlanProps?.()?.activeFloor.walls.length === ${walls.length}`)

  async function screenPoint(point) {
    return browser.evaluate(`(() => {
      const stage = assistantPlan(), rect = stage.container().getBoundingClientRect()
      const p = stage.getAbsoluteTransform().point({x: ${point.x * 60}, y: ${point.y * 60}})
      return { x: rect.left + p.x, y: rect.top + p.y }
    })()`)
  }
  async function click(point) {
    const location = await screenPoint(point)
    await browser.call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...location })
    for (const type of ['mousePressed', 'mouseReleased']) {
      await browser.call('Input.dispatchMouseEvent', { type, ...location, button: 'left', clickCount: 1 })
    }
  }
  async function dragEndpoint(fromPoint, toPoint) {
    const grab = await screenPoint(fromPoint), drop = await screenPoint(toPoint)
    await browser.call('Input.dispatchMouseEvent', { type: 'mousePressed', ...grab, button: 'left', clickCount: 1 })
    for (const t of [.25, .5, .75, 1]) {
      await browser.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: grab.x + (drop.x - grab.x) * t, y: grab.y + (drop.y - grab.y) * t, buttons: 1 })
      await new Promise(resolve => setTimeout(resolve, 40))
    }
    return () => browser.call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...drop, button: 'left', clickCount: 1 })
  }
  const showsThreeAlignments = `(() => {
    const stage = assistantPlan()
    const labels = [...stage.find('.wall-snap-choice-label'), ...stage.find('.active-wall-snap-label')].map(n => n.text())
    return labels.filter(label => label === 'Centre').length === 1 && labels.filter(label => label === 'Flush').length === 2
  })()`
  const midpoint = w => ({ x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 })
  await click(midpoint(angled))
  await browser.wait('!!assistantPlan().findOne(".selected-wall-outline")', 5000)
  const outline = await browser.evaluate('assistantPlan().findOne(".selected-wall-outline").points()')
  const rightEdge = angled.end.x - find(walls, 3).thickness / 2
  assert.equal(outline.filter((x, index) => index % 2 === 0 && Math.abs(x / 60 - rightEdge) < 1e-6).length, 2,
    'both sides of the selected angled wall meet the same exterior face')

  await click(midpoint(partition))
  await browser.wait(`Math.abs(assistantPlan().findOne(".wall-start-handle")?.x() - ${partition.start.x * 60}) < .001`, 5000)
  await click(partition.start)
  await browser.wait('assistantPlan().find(".partition-mount").length > 0', 5000)
  assert.equal(await browser.evaluate('assistantPlan().find(".partition-mount").length'), 3)
  const flush = { ...exterior.start, x: exterior.start.x + (exterior.thickness - partition.thickness) / 2 }
  await click(flush)
  await browser.wait('assistantPlan().find(".partition-mount").length === 0', 5000)
  const result = await browser.evaluate('assistantPlanProps().activeFloor.walls')
  assert.deepEqual(find(result, 8).start, flush)
  assert.deepEqual(find(result, 8).end, partition.end)
  assert.deepEqual(find(result, 9).start, find(result, 8).end)
  for (const w of result.filter(w => w.kind === 'external')) {
    const original = walls.find(host => host.id === w.id)
    assert.deepEqual([w.start, w.end], [original.start, original.end])
  }
  const from = await screenPoint(midpoint(exterior))
  await click(midpoint(exterior))
  await browser.wait(`assistantPlanProps().selectedWallId === ${JSON.stringify(exterior.id)}`, 5000)
  const step = await browser.evaluate('0.04 * 60 * assistantPlan().scaleX()')
  await browser.call('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, modifiers: 2, button: 'left', clickCount: 1 })
  for (const dx of [4, 4 + step / 2, 4 + step]) {
    await browser.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + dx, y: from.y, modifiers: 2, buttons: 1 })
    await new Promise(resolve => setTimeout(resolve, 40))
  }
  await browser.call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: from.x + 4 + step, y: from.y, modifiers: 2, button: 'left', clickCount: 1 })
  await new Promise(resolve => setTimeout(resolve, 160))
  const moved = await browser.evaluate('assistantPlanProps().activeFloor.walls')
  const displacement = find(moved, 1).start.x - exterior.start.x
  assert.ok(Math.abs(displacement) > 0.01)
  assert.ok(Math.abs(find(moved, 8).start.x - flush.x - displacement) < 1e-7, 'dragging the exterior carries the flush-mounted endpoint')
  await browser.evaluate(`document.querySelector('button[aria-label="Undo"]').click()`)
  await browser.wait(`assistantPlanProps().activeFloor.walls.find(w => w.id === ${JSON.stringify(exterior.id)}).start.x === ${exterior.start.x}`, 5000)
  await browser.evaluate(`document.querySelector('button[aria-label="Undo"]').click()`)
  await browser.wait(`assistantPlanProps().activeFloor.walls.find(w => w.id === ${JSON.stringify(partition.id)}).end.x === ${partition.end.x}`)
  const clickButton = async label => {
    const query = `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled)`
    await browser.wait(`!!(${query})`, 5000)
    await browser.evaluate(`(${query}).click()`)
  }
  await browser.evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
  await clickButton('AI Design Assistant')
  await clickButton('Align imported floor')
  await clickButton('Straighten wall angles')
  await clickButton('Apply alignment')
  const straight = await browser.evaluate('assistantPlanProps().activeFloor.walls')
  assert.ok(Math.abs(find(straight, 8).start.x - find(straight, 8).end.x) < 1e-7)
  assert.ok(Math.abs(find(straight, 19).start.y - find(straight, 19).end.y) < 1e-7)
  await browser.evaluate(`document.querySelector('button[aria-label="Undo"]').click()`)
  await browser.wait(`assistantPlanProps().activeFloor.walls.find(w => w.id === ${JSON.stringify(angled.id)}).start.y === ${angled.start.y}`, 5000)
  await browser.evaluate(`document.querySelector('[aria-label="Collapse AI Design Assistant"]')?.click()`)
  const gapWall = find(walls, 24), gap = gapWall.openings.find(o => o.unfitted)
  const gapCenter = await screenPoint({ x: gapWall.start.x + gap.center, y: gapWall.start.y })
  for (const type of ['mousePressed', 'mouseReleased']) {
    await browser.call('Input.dispatchMouseEvent', { type, ...gapCenter, button: 'right', clickCount: 1 })
  }
  await clickButton('Fill opening')
  const gapQuery = `assistantPlanProps().activeFloor.walls.find(w => w.id === ${JSON.stringify(gapWall.id)}).openings.some(o => o.id === ${JSON.stringify(gap.id)})`
  await browser.wait(`!(${gapQuery})`, 5000)
  await browser.evaluate(`document.querySelector('button[aria-label="Undo"]').click()`)
  await browser.wait(gapQuery, 5000)
  const anchor = await screenPoint(angled.end)
  for (let i = 0; i < 18; i++) {
    await browser.call('Input.dispatchMouseEvent', { type: 'mouseWheel', ...anchor, deltaY: -100, deltaX: 0 })
  }
  await browser.wait('assistantPlan().scaleX() === 4', 5000)
  await click({ x: angled.end.x - .4, y: angled.end.y + .4 * (angled.start.y - angled.end.y) / (angled.end.x - angled.start.x) })
  await browser.wait(`assistantPlanProps().selectedWallId === ${JSON.stringify(angled.id)}`, 5000)
  const cornerMount = { x: angled.end.x, y: angled.end.y + (find(walls, 4).thickness - angled.thickness) / 2 }
  const releaseAngled = await dragEndpoint(angled.end, { ...cornerMount, x: cornerMount.x - find(walls, 3).thickness / 2 })
  await browser.wait(`assistantPlan().findOne('.active-wall-snap-label')?.text() === 'Flush' && ${showsThreeAlignments}`, 5000)
  assert.equal(await browser.evaluate('assistantPlan().find(".partition-mount").length'), 0,
    'dragging shows choices without opening the click-to-mount mode')
  await releaseAngled()
  const mounted = find(await browser.evaluate('assistantPlanProps().activeFloor.walls'), 19)
  assert.ok(Math.hypot(mounted.end.x - cornerMount.x, mounted.end.y - cornerMount.y) < 1e-6, 'drag reaches the rendered exterior corner mount')
  assert.deepEqual(mounted.start, angled.start, 'mounting the other end leaves the start where it was')

  const join = { x: 4, y: 4 }
  const narrow = wall(33, 'internal', { x: 2.85, y: 4 }, join)
  const cornerFloor = { ...floor, id: 'corner', walls: [
    wall(32, 'external', join, { x: 4, y: 1 }),
    wall(31, 'external', join, { x: 8, y: 4 }),
    narrow,
  ] }
  await browser.call('Page.removeScriptToEvaluateOnNewDocument', { identifier })
  const cornerFixture = await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: `window.testFloor = ${JSON.stringify(cornerFloor)}` })
  await browser.call('Page.navigate', { url: `${fixtureUrl}?horizontal-corner` })
  await browser.wait(`window.assistantPlanProps?.()?.activeFloor.id === 'corner'`)
  const cornerScreen = await screenPoint(join)
  for (let i = 0; i < 18; i++) {
    await browser.call('Input.dispatchMouseEvent', { type: 'mouseWheel', ...cornerScreen, deltaX: 0, deltaY: -100 })
  }
  await browser.wait('assistantPlan().scaleX() === 4', 5000)
  await click({ x: 3.4, y: 4 })
  await browser.wait(`assistantPlanProps().selectedWallId === '${narrow.id}'`, 5000)
  const readChoices = `assistantPlan().find('.wall-snap-choice').map(n => [n.getParent().x(), n.getParent().y()])`
  let movingEnd = join, anchoredChoices
  for (const [cursorY, snapY, label] of [[3.85, 3.925, 'Flush'], [4, 4, 'Centre'], [4.15, 4.075, 'Flush']]) {
    const releaseHorizontal = await dragEndpoint(movingEnd, { x: join.x - 0.15, y: cursorY })
    await browser.wait(`assistantPlan().findOne('.active-wall-snap-label')?.text() === '${label}' && ${showsThreeAlignments}`, 5000)
    const positions = await browser.evaluate(readChoices)
    assert.equal(positions.length, 3)
    anchoredChoices ??= positions
    assert.deepEqual(positions, anchoredChoices, 'the corner keeps the same three points while selecting any of them')
    await releaseHorizontal()
    await browser.wait(`Math.abs(assistantPlanProps().activeFloor.walls[2].end.y - ${snapY}) < 1e-6`, 5000)
    const aligned = (await browser.evaluate('assistantPlanProps().activeFloor.walls'))[2]
    assert.equal(aligned.end.x, join.x)
    assert.deepEqual(aligned.start, narrow.start, 'the other end stays fixed during every fractional snap')
    movingEnd = aligned.end
  }

  await browser.evaluate(`document.querySelector('[aria-label="Reset 2D camera"]').click()`)
  await browser.evaluate(`document.querySelector('[aria-label="Wall tools"]').click()`)
  await clickButton('Internal')
  await clickButton('Add wall')
  const drawPoint = { x: 6.1, y: 4.07 }
  await click({ x: drawPoint.x, y: 5.4 })
  await browser.call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await screenPoint(drawPoint) })
  assert.deepEqual(await browser.evaluate(readChoices), [], 'ordinary T joins have no face alignment markers')
  await click(drawPoint)
  await browser.wait('assistantPlanProps().activeFloor.walls.length === 4', 5000)
  const drawn = (await browser.evaluate('assistantPlanProps().activeFloor.walls'))[3]
  assert.ok(Math.abs(drawn.end.y - 4) < 1e-6, 'ordinary T joins still meet the outside wall')

  const attached = wall(35, 'internal', join, { x: 7, y: 4 })
  const attachedFloor = { ...floor, id: 'attached-partition', walls: [wall(34, 'external', join, { x: 4, y: 8 }), attached] }
  await browser.call('Page.removeScriptToEvaluateOnNewDocument', { identifier: cornerFixture.identifier })
  const sideFixture = await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: `window.testFloor = ${JSON.stringify(attachedFloor)}` })
  await browser.call('Page.navigate', { url: `${fixtureUrl}?attached-partition` })
  await browser.wait(`window.assistantPlanProps?.()?.activeFloor.id === 'attached-partition'`)
  const joinScreen = await screenPoint(join)
  for (let i = 0; i < 18; i++) {
    await browser.call('Input.dispatchMouseEvent', { type: 'mouseWheel', ...joinScreen, deltaX: 0, deltaY: -100 })
  }
  await browser.wait('assistantPlan().scaleX() === 4', 5000)
  await click({ x: 5.5, y: 4 })
  await browser.wait(`assistantPlanProps().selectedWallId === '${attached.id}'`, 5000)
  await dragEndpoint(join, { x: 4, y: 4.04 })
  assert.deepEqual(await browser.evaluate(readChoices), [], 'perpendicular approaches do not show end-on choices')
  await browser.call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await screenPoint({ x: 4, y: 4.055 }), buttons: 1 })
  await new Promise(resolve => setTimeout(resolve, 120))
  assert.deepEqual(await browser.evaluate(readChoices), [], 'no markers track the pointer along a side join')
  const farPointer = await screenPoint({ x: 4, y: 4.55 })
  await browser.call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...farPointer, buttons: 1 })
  await browser.wait(`(${readChoices}).length === 0`, 5000)
  await browser.call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...farPointer, button: 'left', clickCount: 1 })
  const wallsAfterDrag = await browser.evaluate('assistantPlanProps().activeFloor.walls')
  assert.deepEqual(wallsAfterDrag[1].start, join, 'the direction-locked endpoint remains attached')
  assert.deepEqual(wallsAfterDrag[1].end, attached.end, 'the opposite endpoint stays put')

  const draftFloor = { ...floor, id: 'new-corner-partition', walls: [
    { ...wall(37, 'external', { x: 1, y: 4 }, join), thickness: 0.36 },
    { ...wall(38, 'external', join, { x: 4, y: 7 }), thickness: 0.36 },
  ] }
  await browser.call('Page.removeScriptToEvaluateOnNewDocument', { identifier: sideFixture.identifier })
  await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: `window.testFloor = ${JSON.stringify(draftFloor)}` })
  await browser.call('Page.navigate', { url: `${fixtureUrl}?new-corner-partition` })
  await browser.wait(`window.assistantPlanProps?.()?.activeFloor.id === '${draftFloor.id}'`)
  await browser.evaluate(`document.querySelector('[aria-label="Wall tools"]').click()`)
  await clickButton('Internal')
  await clickButton('Add wall')
  await click({ x: 6, y: 4 })
  const nearFace = { x: 4.18, y: 4.18 }
  await browser.call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...await screenPoint(nearFace) })
  await browser.wait(`assistantPlan().findOne('.active-wall-snap-label')?.text() === 'Flush' && ${showsThreeAlignments}`, 5000)
  await click(nearFace)
  await browser.wait('assistantPlanProps().activeFloor.walls.length === 3', 5000)
  const newPartition = (await browser.evaluate('assistantPlanProps().activeFloor.walls'))[2]
  assert.equal(newPartition.end.x, join.x)
  assert.ok(Math.abs(newPartition.end.y - (join.y + (0.36 - newPartition.thickness) / 2)) < 1e-6)
  console.log('Passed three stable mixed-width corner stops, ordinary side joins, fixed opposite endpoints, new-wall alignment, click-to-mount and Undo.')
} finally {
  browser.close()
}
