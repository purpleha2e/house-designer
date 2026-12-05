import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { lightingBrowser } from './lightingHarness.mjs'

const browser = await lightingBrowser()
const house = process.argv.includes('--house')
const design = process.argv.includes('--design')
try {
  await browser.call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5180}/tests/browser/roofWallRegression.html?lighting-startup&lightingModel=${design ? 'design' : 'existing'}` })
  await browser.wait('!!window.updateRegressionSunPosition && !!window.roofWallScene?.()?.scene')
  if (house) {
    await browser.evaluate(`(async () => {
      const project = await (await fetch('/matt_house_1.json')).json()
      updateRegressionFloors(project.floors.map(floor => ({ ...floor, models: [] })))
      updateRegressionActiveFloor(project.activeFloorId)
      updateRegressionAssignments([])
    })()`)
  }
  await browser.evaluate('updateRegressionSunPosition({ azimuth: -2.19, elevation: .98 })')
  if (design) await browser.evaluate(`document.querySelector('[aria-label="Sunlight shadows"]').click()`)
  const ready = `(() => { const d = roofWallScene().scene.userData
    return d.progressiveStartup?.phase === 'full' && !d.shaderWarmupPending &&
      ${design ? 'true' : 'd.ambientFillBudget?.exteriorSkyReady && !d.indirectScanPending'} })()`
  try {
    await browser.wait(ready, 300000)
  } catch (error) {
    console.error(await browser.evaluate(`(() => { const d = roofWallScene().scene.userData; return { phase: d.progressiveStartup?.phase, ambient: d.ambientFillBudget, bake: d.indirectLighting?.state, status: document.body.innerText.slice(-600) } })()`))
    throw error
  }
  const points = house
    ? { eye: [22, 10, -13], target: [8, 3, 6], lit: [8.45, 3.45, 1.73], shade: [13.12, 3.45, 7.45] }
    : { eye: [13, 5, -7], target: [4, 1.2, 2], lit: [5.45, 1.45, -.1], shade: [8.1, 1.45, 1.45] }
  const samples = await browser.evaluate(`(async () => {
    const { camera, gl, scene, invalidate } = roofWallScene()
    const p = ${JSON.stringify(points)}
    camera.position.set(...p.eye)
    camera.lookAt(...p.target)
    camera.updateMatrixWorld(true)
    invalidate()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const rect = gl.domElement.getBoundingClientRect()
    const surfaces = [p.lit, p.shade]
    if (${house}) {
      const { Raycaster, Vector3 } = await import('/tests/browser/rendererTestModules.ts')
      const roofs = scene.getObjectsByProperty('isMesh', true).filter(o => o.userData.houseDesignerRole === 'roof-top')
      for (const [x,z] of [[8.45, 2.6], [12.1, 7.45]]) {
        const hit = new Raycaster(new Vector3(x, 20, z), new Vector3(0, -1, 0)).intersectObjects(roofs, false)[0]
        if (!hit) throw Error('Missing roof slope')
        surfaces.push(hit.point.toArray())
      }
      if (${design}) surfaces.push([8.45, 4.56, 1.73])
    }
    return surfaces.map(point => {
      const v = camera.position.clone().set(...point).project(camera)
      return { x: Math.round(rect.x + (1 + v.x) * rect.width / 2), y: Math.round(rect.y + (1 - v.y) * rect.height / 2) }
    })
  })()`)
  const { data } = await browser.call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1080, height: 900, scale: 1 } })
  const output = process.argv.find(arg => arg.startsWith('--png='))?.slice(6)
  if (output) writeFileSync(output, Buffer.from(data, 'base64'))
  const [lit, shade, roofLit, roofShade, eaveShade] = await browser.evaluate(`(async () => {
    const img = new Image()
    img.src = 'data:image/png;base64,${data}'
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    const context = canvas.getContext('2d')
    context.drawImage(img, 0, 0)
    return ${JSON.stringify(samples)}.map(({ x, y }) => {
      const pixels = context.getImageData(x-2, y-2, 5, 5).data
      let sum = 0
      for (let i = 0; i < pixels.length; i += 4) sum += .2126*pixels[i] + .7152*pixels[i+1] + .0722*pixels[i+2]
      return Math.round(sum / 25)
    })
  })()`)
  console.log({ lit, shade, roofLit, roofShade, eaveShade, samples })
  assert.ok(lit >= 180 && lit - shade >= 35, 'Adjacent white façades should have distinct values in oblique clear sunlight')
  if (house) assert.ok(roofLit - roofShade >= 15, 'The two roof slopes should show the direction of the sun')
  if (house && design) assert.ok(Math.abs(eaveShade - shade) <= 6, 'Cast eave shadow and the shaded wall receive similar skylight')
  assert.deepEqual(browser.errors, [])
} finally {
  browser.close()
}
