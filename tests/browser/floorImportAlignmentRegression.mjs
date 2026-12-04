import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'

const browser = await lightingBrowser({ requestTimeout: 45_000 })
const port = process.argv[2] ?? '5173'
const clickButton = async label => {
  const query = `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled)`
  await browser.wait(`!!(${query})`, 15_000)
  await browser.evaluate(`(${query}).click()`)
}
const clickAt = async (x, y) => {
  for (const type of ['mousePressed', 'mouseReleased']) {
    await browser.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
  }
}
try {
  await browser.call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: `
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      if (input === '/api/workspace/assistant/agent' && !init?.method) return Response.json({ demo: true, live: true });
      if (input !== '/api/workspace/assistant/floor-plan') return originalFetch(input, init);
      window.traceCount = (window.traceCount ?? 0) + 1;
      window.traceReference = JSON.parse(init.body).reference;
      const ring = [[24,23],[256,23],[256,207],[24,207]].map(([x,y]) => ({ x: x/280, y: (y/230 - .025)/1.2 }));
      const walls = ring.map((p,i) => ({ start:p, end:ring[(i+1)%4], kind:'external' }));
      return Response.json({ walls: window.incompleteOutline ? walls.slice(0, 3) : walls, labels:[], openings:[] });
    };` })
  await browser.call('Page.navigate', { url: `http://127.0.0.1:${port}/tests/browser/assistantLayout.html` })
  await browser.wait('!!window.assistantPlanProps?.()?.floors', 90_000)
  await browser.evaluate(`document.querySelector('button[aria-label="Floor tools"]').click()`)
  await clickButton('Add empty floor')
  await browser.evaluate(`if (document.querySelector('.flyout-select')) document.querySelector('button[aria-label="Floor tools"]').click()`)
  await browser.evaluate(`document.querySelector('button[aria-label="Project menu"]').click()`)
  await clickButton('AI Design Assistant')
  await clickButton('Import floor plan')
  const chooseImage = () => browser.evaluate(`(async () => {
    const c = document.createElement('canvas'); c.width=280; c.height=230;
    const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,280,230);ctx.lineWidth=5;ctx.strokeRect(24,23,232,184);
    const file = new File([await new Promise(r=>c.toBlob(r))], 'upper.png', {type:'image/png'});
    const dt=new DataTransfer();dt.items.add(file);
    const input=document.querySelector('.floor-plan-import input[type=file]'); input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
  })()`)
  await chooseImage()
  await browser.wait('!!document.querySelector(".floor-plan-scale-method")')
  await browser.evaluate(`document.querySelectorAll('.floor-plan-scale-method input')[1].click()`)
  assert.equal(await browser.evaluate('!!document.querySelector(".floor-plan-import-scale")'), false)
  await clickButton('Trace floor plan')
  await browser.wait('!!document.querySelector(".floor-plan-alignment")')
  assert.equal(await browser.evaluate('traceReference.basis'), 'lower-boundary')
  assert.ok(await browser.evaluate('document.querySelector(".floor-plan-import").textContent.includes("fitted to the exterior boundary of First floor")'))
  await clickButton('Apply proposed floor')
  await browser.wait('assistantPlanProps().activeFloor.walls.length === 4')
  assert.ok(await browser.evaluate(`assistantPlanProps().activeFloor.walls.every((w,i) => {
    const lower = assistantPlanProps().floors[1].walls[i]
    return Math.hypot(w.start.x-lower.start.x,w.start.y-lower.start.y)<.001
  })`), 'the boundary sets the imported scale and position despite padding around the image')
  await browser.evaluate(`document.querySelector('button[aria-label="Undo"]').click()`)
  await browser.wait('assistantPlanProps().activeFloor.walls.length === 0')
  await clickButton('Import floor plan')
  await chooseImage()
  await browser.wait('!!document.querySelector(".floor-plan-import-image")')
  const measureImage = async () => {
    for (const [index, x] of [24,256].entries()) {
      const pt = await browser.evaluate(`(()=>{const p=new DOMPoint(${x},23).matrixTransform(document.querySelector('.floor-plan-import-image').getScreenCTM());return [p.x,p.y]})()`)
      await clickAt(...pt)
      await browser.wait(`document.querySelectorAll('.floor-plan-import-image circle').length === ${index + 1}`, 5_000)
    }
    await browser.evaluate(`document.querySelector('.floor-plan-import-scale input').focus()`)
    await browser.call('Input.insertText', { text: '10.8' })
  }
  await measureImage()
  await clickButton('Trace floor plan')
  await browser.wait('!!document.querySelector(".floor-plan-alignment")')
  assert.equal(await browser.evaluate('traceReference.walls.length'), 4)
  const currentCorner = () => browser.evaluate(`(() => { const l=document.querySelector('.floor-plan-alignment line'); return [+l.getAttribute('x1'),+l.getAttribute('y1')] })()`)
  await clickButton('Trace again')
  await browser.wait('traceCount === 3 && !!document.querySelector(".floor-plan-alignment")')
  await clickButton('Match corners')
  const chooseCorner = async index => {
    const pt = await browser.evaluate(`(() => {
      const el=document.querySelectorAll('.floor-plan-alignment circle')[${index}];
      const p=new DOMPoint(el.cx.baseVal.value,el.cy.baseVal.value).matrixTransform(el.getScreenCTM());return [p.x,p.y]
    })()`)
    await clickAt(...pt)
  }
  await chooseCorner(0)
  await browser.wait('document.querySelector(".floor-plan-alignment").textContent.includes("Select the same corner")')
  await chooseCorner(0)
  await browser.wait('!document.querySelector(".floor-plan-alignment circle")')
  assert.ok((await currentCorner()).every(v => Math.abs(v) < .001), 'the first corner snaps exactly')
  const right = () => browser.evaluate(`+document.querySelector('.floor-plan-alignment line').getAttribute('x2')`)
  assert.ok(Math.abs((await right()) - 11.6) > .5, 'matching one point leaves the scale error on the opposite wall')
  await clickButton('Apply proposed floor')
  await browser.wait('assistantPlanProps().activeFloor.walls.length === 4')
  const previous = await browser.evaluate('assistantPlanProps().activeFloor.walls')
  await clickButton('Align imported floor')
  for (const index of [0, 2]) {
    await clickButton('Match corners')
    await chooseCorner(index)
    await browser.wait('document.querySelector(".floor-plan-alignment").textContent.includes("Select the same corner")')
    await chooseCorner(index)
    await browser.wait('!document.querySelector(".floor-plan-alignment circle")')
  }
  await browser.wait('document.querySelector(".floor-plan-alignment").textContent.includes("2 exterior corners matched")')
  assert.ok((await currentCorner()).every(v => Math.abs(v) < .001) && Math.abs(await right()-11.6) < .001, 'both selected corners stay pinned')
  await clickButton('Reset matches')
  await clickButton('Use lower floor outline')
  await browser.wait('document.querySelector(".floor-plan-alignment").textContent.includes("4 exterior corners matched")')
  await clickButton('Apply alignment')
  await browser.wait('Math.abs(assistantPlanProps().activeFloor.walls[0].end.x-11.6)<.001')
  const error = await browser.evaluate(`(async () => {
    const {getFloorSlabFootprints} = await import('/src/ceilingSlabFootprint.ts')
    const {floors,activeFloor}=assistantPlanProps()
    const [upper]=getFloorSlabFootprints(activeFloor), [lower]=getFloorSlabFootprints(floors[1])
    return Math.max(...upper.map(p => Math.min(...lower.map(q=>Math.hypot(p.x-q.x,p.y-q.y)))))
  })()`)
  assert.ok(error < .001, 'the 3D slab perimeter matches the lower exterior faces')
  assert.equal(await browser.evaluate('assistantPlanProps().floors[1].walls[0].start.x'), 0)
  assert.equal(await browser.evaluate('traceCount'), 3, 'manual registration reuses the existing trace')
  await browser.evaluate(`document.querySelector('button[aria-label="Undo"]').click()`)
  await browser.wait('Math.abs(assistantPlanProps().activeFloor.walls[0].end.x-11.6)>.5')
  assert.deepEqual(await browser.evaluate('assistantPlanProps().activeFloor.walls'), previous)
  await browser.evaluate(`document.querySelector('button[aria-label="Undo"]').click(); window.incompleteOutline = true`)
  await browser.wait('assistantPlanProps().activeFloor.walls.length === 0')
  await clickButton('Import floor plan')
  await chooseImage()
  await browser.wait('!!document.querySelector(".floor-plan-scale-method")')
  await browser.evaluate(`document.querySelectorAll('.floor-plan-scale-method input')[1].click()`)
  await clickButton('Trace floor plan')
  await browser.wait('document.querySelector(".floor-plan-import-error")?.textContent.includes("Choose two points")')
  await browser.evaluate(`document.querySelectorAll('.floor-plan-scale-method input')[0].click()`)
  await measureImage()
  await clickButton('Preview measured floor')
  await browser.wait('!!document.querySelector(".floor-plan-alignment")')
  assert.equal(await browser.evaluate('traceCount'), 4, 'measured fallback reuses the trace')
  console.log('Passed boundary and measured import, mismatched outline fallback, exterior matches, 3D perimeter alignment and undo')
} catch (error) {
  console.error(await browser.evaluate(`document.querySelector('.floor-plan-import')?.innerText`))
  throw error
} finally { browser.close() }
