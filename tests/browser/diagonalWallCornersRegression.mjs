import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'

const port = process.argv[2] ?? 5180
const browser = await lightingBrowser()
try {
  await browser.call('Page.navigate', { url: `http://127.0.0.1:${port}/tests/browser/objectHandlesRegression.html?basic-scene` })
  await browser.wait('!!window.handleStage?.() && !!window.handleSetFloors')
  // A short diagonal between two horizontal runs has both a convex and a concave join.
  await browser.evaluate(`(() => {
    const corners = [[1,3], [3,3], [3.52,2.48], [3.9,2.48], [3.9,1], [1,1]]
    const walls = corners.map(([x,y], i) => {
      const [endX,endY] = corners[(i + 1) % corners.length]
      return {id:'wall-' + i, start:{x,y}, end:{x:endX,y:endY}, kind:'external', thickness:.3, height:2.4}
    })
    const floor = {...handleFloor, walls, models:[]}
    const referenceWalls = walls.map(w => ({...w, start:w.end, end:w.start}))
    referenceWalls.push({...walls[0], id:'reference-only', start:{x:2.6,y:3.4}, end:{x:3.4,y:3.4}})
    handleSetFloors([floor, {...floor, id:'reference', elevation:3, walls:referenceWalls}])
  })()`)
  await browser.wait("handleFloors.length === 2 && !!handleStage().findOne('.existing-plan-rooms').findOne('Line')")
  const pixels = await browser.evaluate(`(() => {
    const stage = handleStage()
    stage.scale({x:4,y:4})
    stage.position({x:200-3*240,y:270-3*240})
    stage.findOne('.dimension-rulers').hide()
    stage.draw()
    const alpha = (layer, x, y) => {
      const canvas = stage.findOne(layer).getCanvas()
      const p = stage.getAbsoluteTransform().point({x:x*60,y:y*60})
      return canvas.getContext().getImageData(Math.round(p.x*canvas.getPixelRatio()),
        Math.round(p.y*canvas.getPixelRatio()),1,1).data[3]
    }
    const room = '.existing-plan-rooms', walls = '.existing-plan-geometry'
    return {
      roomFill:alpha(room,2.8,2.7),
      inside:[alpha(room,3.52-.125,2.48-.115),alpha(room,3.52-.01,2.48-.176)],
      outside:[alpha(walls,3+.11,3+.126),alpha(walls,3-.005,3+.184)],
      wallFill:alpha(walls,3,3),
      referenceFill:alpha(walls,3,3.4)
    }
  })()`)
  assert.ok(pixels.wallFill > 0 && pixels.roomFill > 0, 'The rendered wall and room are visible')
  assert.ok(pixels.referenceFill > 0 && pixels.referenceFill < pixels.wallFill, 'The reference floor is visible')
  assert.deepEqual({inside:pixels.inside, outside:pixels.outside},
    {inside:[pixels.roomFill,pixels.roomFill], outside:[0,0]},
    'The room fills the inside mitre and neither floor paints past the outside mitre')
  console.log('Diagonal wall corners align across the room highlight, wall and reference floor.')
} finally {
  browser.close()
}
