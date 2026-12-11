import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5199'
const browser = await lightingBrowser()
try {
  await browser.call('Page.navigate', {
    url: `${origin}/tests/browser/roofWallRegression.html?lighting-startup&light-ranges&lightingModel=existing`,
  })
  await browser.wait(`!!window.roofWallScene?.()?.scene.getObjectByName('local-light:range-spot')`)
  await browser.evaluate(`window.selectRegressionModel('range-spot')`)

  // Both heights are above the old ceiling clearance in this 2.4 m room.
  for (const { height, spread } of [{ height: 2.35, spread: 36 }, { height: 2.1, spread: 80 }]) {
    await browser.evaluate(`window.updateRegressionFloors(floors => floors.map(floor => ({
      ...floor,
      models: floor.models.map(model => model.id === 'range-spot'
        ? { ...model, height: ${height}, lightSpread: ${spread} } : model),
    })))`)
    await browser.wait(`(() => {
      const { scene } = window.roofWallScene();
      return scene.getObjectByName('model-transform-range-spot')?.position.y === ${height} &&
        scene.getObjectByName('spotlight-beam-guide') &&
        scene.getObjectByName('local-light:range-spot')?.position.y === ${height};
    })()`, 15000)
    const { position, target, angle, guide } = await browser.evaluate(`(() => {
      const { scene } = window.roofWallScene();
      const light = scene.getObjectByName('local-light:range-spot');
      const mesh = scene.getObjectByName('spotlight-beam-guide');
      const tip = mesh.position.clone().set(0, mesh.geometry.parameters.height / 2, 0);
      return { position: light.position.toArray(), target: light.target.position.toArray(), angle: light.angle,
        guide: { tip: mesh.localToWorld(tip).toArray(), ...mesh.geometry.parameters } };
    })()`)
    assert.deepEqual(target, [position[0], height - 1, position[2]], 'The beam follows the emitter vertically')
    assert.deepEqual(guide.tip, position, 'The downward guide starts at the emitter')
    assert.ok(Math.abs(Math.atan(guide.radius / guide.height) - angle) < 1e-10, 'The guide matches the actual spread')
  }
  assert.deepEqual(browser.errors, [])
  console.log('PASS spotlight emitter and downward aim follow near-ceiling placement')
} finally { browser.close() }
