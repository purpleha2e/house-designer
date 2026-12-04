import assert from 'node:assert/strict'
import { lightingBrowser } from './lightingHarness.mjs'

const browser = await lightingBrowser()
const { call, evaluate, wait } = browser
try {
  const catalogue = process.argv.includes('--catalogue')
  const view = process.argv.includes('--all-floors') ? '' : '&edit-floor'
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5180}/tests/browser/roofWallRegression.html?lighting-startup&pbr-materials${view}${catalogue ? '&materials' : ''}` })
  await wait('!!window.roofWallScene?.()?.scene && !!window.regressionTools')
  await evaluate(`(async () => {
    window.findSurface = role => roofWallScene().scene.getObjectsByProperty('isMesh', true)
      .find(mesh => mesh.userData.houseDesignerRole === role)
    window.floorMesh = () => findSurface('room-floor-finish')
    window.floorFinishId = () => JSON.parse(floorMesh()?.userData.floorSurfaceBatchKey ?? '[]')[2]
    window.groundMesh = () => findSurface('ground-plane')
    window.finishes = await import('/src/materials/defaultFloorFinishes.ts')
  })()`)
  if (catalogue) {
    await wait('floorMesh()?.material.map && groundMesh()?.material.map', 60000)
    assert.deepEqual(await evaluate('[finishes.concreteFlooringId, finishes.floorboardsId, finishes.outdoorDirtId].map(id => regressionTools.surfaceMaterialsById.get(id).productName)'), ['Concrete flooring', 'Floorboards', 'Dirt'])
    await evaluate('updateRegressionFloors(current => current.map(f => ({ ...f, elevation: 3 })))')
    await wait('floorFinishId() === finishes.floorboardsId && !!floorMesh().material.map', 60000)
    await evaluate('updateRegressionFloors(current => current.map(f => ({ ...f, elevation: 0 })))')
    await wait('floorFinishId() === finishes.concreteFlooringId')
  }
  await evaluate(`{
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 2
    const ctx = canvas.getContext('2d')
    ctx.fillRect(0, 0, 1, 1)
    const texture = canvas.toDataURL()
    window.registerTestFinishes = width => {
      const product = (id, w, h) => ({ id, productName: id, manufacturer: 'Test', category: 'flooring',
        pbr: { baseColorTextureUrl: texture, normalTextureUrl: texture, realWorldWidthMeters: w, realWorldHeightMeters: h } })
      regressionTools.registerRuntimeSurfaceMaterials([product(finishes.concreteFlooringId, width, 2),
        product(finishes.outdoorDirtId, .25, 1), product(finishes.floorboardsId, 1, 1)])
      updateRegressionAssignments([])
    }
    registerTestFinishes(.5)
  }`)
  await wait('floorMesh()?.material.map?.repeat.x === 2 && groundMesh()?.material.map?.repeat.x === 4', 30000)
  assert.deepEqual(await evaluate('floorMesh().material.normalMap.repeat.toArray()'), [2, .5])
  assert.deepEqual(await evaluate('groundMesh().material.map.repeat.toArray()'), [4, 1])
  assert.ok(await evaluate(`(() => {
    const { position, uv } = groundMesh().geometry.attributes
    return Math.abs(uv.getX(1) - uv.getX(0)) === Math.abs(position.getX(1) - position.getX(0))
  })()`))
  await evaluate('registerTestFinishes(2)')
  await wait('floorMesh()?.material.map?.repeat.x === .5')
  assert.deepEqual(await evaluate('floorMesh().material.normalMap.repeat.toArray()'), [.5, .5])
  await evaluate(`(async () => {
    const floor = regressionFloors[0]
    const { rooms } = (await import('/src/wallTopology.ts')).buildWallTopology(floor.walls)
    updateRegressionAssignments([
      { id: 'override', materialId: finishes.outdoorDirtId, textureScale: 2,
        target: { type: 'room-floor', floorId: floor.id, roomSignature: rooms[0].signature } },
      { id: 'wall', materialId: finishes.concreteFlooringId, textureScale: 2,
        target: { type: 'wall-face', floorId: floor.id, wallId: 'south', side: 'both' } },
    ])
  })()`)
  await wait('floorMesh()?.material.map?.repeat.x === 2')
  assert.deepEqual(await evaluate('floorMesh().material.map.repeat.toArray()'), [2, .5])
  await wait(`roofWallScene().scene.getObjectsByProperty('isMesh', true)
    .filter(mesh => mesh.userData.houseDesignerRole === 'wall-engine-render')
    .flatMap(mesh => mesh.material).some(m => m?.map?.repeat.x === .25 && m.map.repeat.y === .25)`, 30000)
  await evaluate('updateRegressionFloors(current => current.map(floor => ({ ...floor, elevation: 3 })))')
  await wait('floorMesh()?.position.y === 3 && floorFinishId() === finishes.outdoorDirtId')
  await evaluate('updateRegressionAssignments([])')
  await wait('floorFinishId() === finishes.floorboardsId && floorMesh().material.map?.repeat.x === 1')
  assert.deepEqual(browser.errors, [])
  console.log('Passed default materials, floor overrides and real-world tile dimensions.')
} finally {
  browser.close()
}
