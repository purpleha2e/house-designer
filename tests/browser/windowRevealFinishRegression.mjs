// With Vite running: node tests/browser/windowRevealFinishRegression.mjs [port]
import assert from 'node:assert/strict'
import { createWindowDesign, windowDefinition } from '../../src/windowDesign.ts'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const windowModel = windowDefinition('custom-window-finish-fixture', 'Reveal window', createWindowDesign())
const finishes = [
  { id: 'local-material-reveal-exterior', productName: 'Terracotta reveal test', pbr: { baseColor: '#aa441f' } },
  { id: 'local-material-reveal-interior', productName: 'Blue reveal test', pbr: { baseColor: '#83acd1' } },
].map(material => ({ ...material, manufacturer: 'My materials', category: 'paint' }))
const corners = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }]
const walls = corners.map((start, index) => ({ id: `wall-${index}`, kind: 'external', start,
  end: corners[(index + 1) % corners.length], thickness: .3, height: 2.7 }))
const windows = [2, 4].map((x, index) => ({ id: `window-${index}`, modelId: windowModel.id,
  position: { x, y: 0 }, rotation: 0, scale: 1, wallOpeningBottom: .8, wallAttachment: { wallId: 'wall-0', offset: x, side: -1 } }))
const project = { activeFloorId: 'ground', wallKind: 'external', modelDefinitions: [windowModel], materialDefinitions: finishes,
  floors: [{ id: 'ground', name: 'Ground', elevation: 0, roomHeight: 2.7, slabThickness: .2, walls, rooms: [], roofs: [], models: windows }] }
const browser = await lightingBrowser()
const { call, evaluate } = browser
const wait = expression => browser.wait(expression, 45000)

async function paintWallSide(side, finish) {
  await evaluate(`(() => {
    const root = document.getElementById('root')
    const key = Object.keys(root).find(key => key.startsWith('__reactContainer$'))
    function find(fiber) {
      if (!fiber) return
      if (fiber.type?.name === 'ThreeDView') return fiber.memoizedProps
      return find(fiber.child) ?? find(fiber.sibling)
    }
    find(root[key].stateNode.current).onSelectSurface({
      type: 'wall-face', floorId: 'ground', wallId: 'wall-0', side: ${side},
    })
  })()`)
  await wait(`[...document.querySelectorAll('.materials-flyout button')].some(button =>
    button.textContent.trim() === 'Apply material' && !button.disabled)`)
  const swatch = `document.querySelector('.materials-flyout [data-material-id="${finish.id}"]')`
  await wait(`!!${swatch}`)
  await evaluate(`${swatch}.click()`)
  await evaluate(`[...document.querySelectorAll('.materials-flyout button')].find(b => b.textContent.trim() === 'Apply material').click()`)
  const wall = side < 0 ? 'outside' : 'inside'
  await wait(`sampleWallFinishes().${wall}.wall.color === ${JSON.stringify(finish.pbr.baseColor.slice(1))}`)
}

try {
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await call('Page.addScriptToEvaluateOnNewDocument', { source: projectFileInputFixtureSource +
    `window.projectFileFixture = async () => [{ getFile: async () => new File([${JSON.stringify(JSON.stringify(project))}], 'reveal-finishes.house.json') }]` })
  await call('Page.navigate', { url: `http://127.0.0.1:${process.argv[2] ?? 5173}/tests/browser/editorRegression.html?lightingModel=design` })
  await wait(`!!document.querySelector('[aria-label="Project menu"]')`)
  await evaluate(`document.querySelector('[aria-label="Project menu"]').click()`)
  await evaluate(`[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Open from device...').click()`)
  await wait(`(() => {
    [...document.querySelectorAll('dialog button')].find(button => /discard changes and open/i.test(button.textContent))?.click()
    return perfScene()?.scene.getObjectByName('model-transform-window-0') &&
      perfScene()?.scene.userData.progressiveStartup?.phase === 'full'
  })()`)
  await evaluate(`(async () => {
    const { Raycaster, Vector3 } = await import('/tests/browser/rendererTestModules.ts')
    window.sampleWallFinishes = () => {
      const meshes = []
      perfScene().scene.traverse(object => {
        if (object.isMesh && object.userData.houseDesignerRole === 'wall-engine-render') meshes.push(object)
      })
      const ray = (origin, direction) => {
        const hit = new Raycaster(new Vector3(...origin), new Vector3(...direction)).intersectObjects(meshes)[0]
        const material = hit?.object.material[hit.face.materialIndex]
        return { color: material?.color.getHexString(), textured: !!material?.map }
      }
      return Object.fromEntries([['inside', .08, 1], ['outside', -.14, -1]].map(([side, depth, sign]) => [side, {
        wall: ray([3, 1.4, 2 * sign], [0, 0, -sign]),
        returns: [2, 4].flatMap(x => [
          ray([x, 1.4, depth], [-1, 0, 0]),
          ray([x, 1.4, depth], [1, 0, 0]),
          ray([x, 1.4, depth], [0, 1, 0]),
        ]),
      }]))
    }
  })()`)
  await wait(`sampleWallFinishes().inside.returns.every(sample => sample.color)`)
  const before = await evaluate('sampleWallFinishes()')
  await evaluate(`document.querySelector('[aria-label="Materials"]').click()`)
  await paintWallSide(-1, finishes[0])
  const exteriorPainted = await evaluate('sampleWallFinishes()')
  assert.deepEqual(exteriorPainted.inside, before.inside, 'Painting the facade must leave both room-side window returns untouched.')
  assert.ok(exteriorPainted.outside.returns.every(sample => sample.color === 'aa441f'), 'The exterior returns follow the new facade finish.')

  await paintWallSide(1, finishes[1])
  const interiorPainted = await evaluate('sampleWallFinishes()')
  assert.deepEqual(interiorPainted.outside, exteriorPainted.outside)
  assert.ok(interiorPainted.inside.returns.every(sample => sample.color === '83acd1'), 'The room-side returns follow the interior wall finish.')
  assert.deepEqual(browser.errors, [])
  console.log('Verified shared wall finishes stay on their own side of both windows.')
} finally {
  browser.close()
}
