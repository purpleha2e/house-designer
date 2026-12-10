import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu'] })
const { call, evaluate, wait } = browser
const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5182'
const status = 'perfScene()?.scene.userData.vxgiViewport'
const viewMenu = `document.querySelector('[aria-label="3D view menu"]').click()`

try {
  await call('Emulation.setDeviceMetricsOverride', { width:1372, height:728, deviceScaleFactor:1, mobile:false })
  await call('Page.addScriptToEvaluateOnNewDocument', { source:`${projectFileInputFixtureSource}
    window.projectFileFixture = async () => [{
      getFile: async () => {
        const project = await (await fetch('/matt_house_1.json')).json()
        project.sunPosition = {azimuth:-1.670465, elevation:.432555}
        project.threeDView.camera = {
          position: {x:7.164725, y:1.591937, z:6.049696},
          quaternion: {x:-.032698379, y:.63571486, z:.02696930, w:.77075942},
        }
        return new File([JSON.stringify(project)], 'matt_house_1.json')
      },
    }]` })
  await call('Page.navigate', { url: origin + '/tests/browser/editorRegression.html' })
  await wait(`window.perfScene?.()?.scene.userData.progressiveStartup?.phase === 'full' &&
    !!document.querySelector('[aria-label="Project menu"]')`)
  await evaluate(`document.head.append(Object.assign(document.createElement('style'), {
    textContent: '.editor-grid{grid-template-columns:360px 8px minmax(0,1fr)}'
  })); document.querySelector('[aria-label="Project menu"]').click()`)
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Open from device...').click()`)
  await wait(`(() => {
    [...document.querySelectorAll('dialog button')].find(b=>/discard changes and open/i.test(b.textContent))?.click()
    return document.body.textContent.includes('matt_house_1 /') && perfScene()?.scene.userData.progressiveStartup?.phase === 'full'
  })()`)
  await evaluate(viewMenu)
  await wait(`!!document.querySelector('[aria-label="Lighting mode"]')`)
  await evaluate(`(() => {
    const select = document.querySelector('[aria-label="Lighting mode"]')
    select.value = 'vxgi'
    select.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  await evaluate(viewMenu)
  await wait(`${status}?.frames > 12`)

  async function capture(name) {
    const { data } = await call('Page.captureScreenshot', { format:'png' })
    const png = Buffer.from(data, 'base64')
    if (process.env.MATT_CAPTURE_DIR) await writeFile(process.env.MATT_CAPTURE_DIR + '/' + name + '.png', png)
    return sharp(png).extract({left:368, top:0, width:1004, height:728}).greyscale().raw().toBuffer()
  }
  function tones(data, x, y, width, height) {
    const values = []
    for (let row=y; row<y+height; row++) for (let col=x; col<x+width; col++) values.push(data[row*1004+col])
    values.sort((a,b) => a-b)
    return [.1,.5,.9].map(fraction => values[Math.floor(fraction*values.length)])
  }
  async function aim(eye, target, fov) {
    const frames = await evaluate(`(() => {
      const {camera,invalidate} = perfScene()
      camera.position.set(...${JSON.stringify(eye)})
      camera.lookAt(...${JSON.stringify(target)})
      camera.fov = ${fov}
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      invalidate()
      return ${status}.frames
    })()`)
    await wait(`${status}.frames > ${frames}+16`)
  }
  const kitchen = await capture('matt-kitchen-junctions')
  const right = tones(kitchen, 719,162,40,365)
  const left = tones(kitchen, 105,470,67,110)
  for (const edge of [right,left]) {
    assert.ok(edge[0] > edge[1]*.62, `A dark stripe remains at an interior wall corner (${edge})`)
  }
  const ceilingContact = kitchen[79*1004+896]
  const wallAtCeiling = kitchen[85*1004+898]
  assert.ok(ceilingContact > wallAtCeiling*.75,
    `The ceiling joint should stay soft (${ceilingContact}, ${wallAtCeiling})`)
  await aim([8,1.59,4.22], [6.02,1.96,3.44], 53)
  const cabinets = await capture('matt-wall-cabinets')
  const cabinetEdge = tones(cabinets, 373,437,2,9)[1]
  const adjacentPaint = tones(cabinets, 349,437,4,9)[1]
  assert.ok(cabinetEdge > adjacentPaint*.76, `A dark halo remains alongside the cabinet (${cabinetEdge}, ${adjacentPaint})`)
  const partitionEdge = tones(cabinets, 371,190,18,3)[1]
  const adjacentCeiling = tones(cabinets, 371,177,18,3)[1]
  assert.ok(partitionEdge > adjacentCeiling*.8,
    `A dark band remains on the ceiling above the partition (${partitionEdge}, ${adjacentCeiling})`)

  await aim([7.7433,1.4712,4.7012], [6.8142,1.5678,4.3442], 44.57)
  const patio = await capture('matt-patio-junctions')
  const patioCeiling = tones(patio, 429,148,3,7)[1]
  const ceilingInterior = tones(patio, 429,134,3,7)[1]
  assert.ok(patioCeiling > ceilingInterior*.9 && patioCeiling <= ceilingInterior*1.08,
    `The ceiling join above the patio door should shade smoothly (${patioCeiling}, ${ceilingInterior})`)
  const patioCorner = tones(patio, 290,472,9,85)[1]
  const cornerInterior = tones(patio, 266,472,9,85)[1]
  assert.ok(patioCorner > cornerInterior*.93,
    `A dark strip remains at the patio corner (${patioCorner}, ${cornerInterior})`)

  await aim([6.9794,1.9704,4.4811], [6.054,2.1937,4.17475], 39.507)
  const close = await capture('matt-patio-ceiling-close-up')
  for (const [x, contactY, ceilingY] of [[478,360,346], [648,242,222]]) {
    const edge = tones(close, x,contactY,4,6)[1]
    const ceiling = tones(close, x,ceilingY,4,6)[1]
    assert.ok(edge >= ceiling*.96 && edge <= ceiling*1.08,
      `A strip remains along the close-up ceiling join (${edge}, ${ceiling})`)
  }
  const beforeTipLine = tones(close, 804,141,3,7)[1]
  const afterTipLine = tones(close, 804,154,3,7)[1]
  assert.ok(Math.abs(beforeTipLine - afterTipLine) < 6,
    `A diagonal line extends past the projecting corner (${beforeTipLine}, ${afterTipLine})`)

  await aim([5.31,1.58,10.59], [5.17,1.12,7.1], 57)
  const doors = await capture('matt-double-door-wall')
  const ceiling = tones(doors, 300,75,370,32)
  const doorLeaf = tones(doors, 465,455,60,65)
  const floor = tones(doors, 210,628,575,42)
  const paint = tones(doors, 780,180,126,390)
  for (const [surface, tones, maxSpread] of [
    ['ceiling', ceiling, 12], ['door leaf', doorLeaf, 11], ['floor', floor, 11], ['wall paint', paint, 9],
  ]) {
    assert.ok(tones[2]-tones[0] < maxSpread, `Uneven skylight on the ${surface} by the double doors (${tones})`)
  }
  console.log({ right, left, cabinetEdge, adjacentPaint, partitionEdge, adjacentCeiling, patioCeiling, ceilingInterior,
    patioCorner, cornerInterior, ceiling, doorLeaf, floor, paint })
} finally { browser.close() }
