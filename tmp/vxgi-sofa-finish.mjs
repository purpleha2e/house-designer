import assert from 'node:assert/strict'
import sharp from 'sharp'
import { lightingBrowser } from '../tests/browser/lightingHarness.mjs'
import { projectFileInputFixtureSource } from '../tests/browser/projectFileInputFixture.mjs'

const origin = 'http://127.0.0.1:5204'
const browser = await lightingBrowser({ browserFlags:['--enable-unsafe-webgpu'] })
const { call, evaluate, wait } = browser
const id = '889b315f-555a-4457-b6e3-312940163d3e'
const status = 'perfScene().scene.userData.vxgiViewport'
const menu = label => evaluate(`document.querySelector('[aria-label="${label}"]').click()`)
try {
  await call('Emulation.setDeviceMetricsOverride', { width:1084, height:725, deviceScaleFactor:1, mobile:false })
  await call('Page.addScriptToEvaluateOnNewDocument', { source: projectFileInputFixtureSource + `
    window.projectFileFixture = async () => [{getFile: async () => new File([await (await fetch('/springfield_15.json')).blob()], 'springfield_15.json')}]
    window.editorProps = predicate => {
      const root = document.getElementById('root')
      const key = Object.keys(root).find(key => key.startsWith('__reactContainer$'))
      const find = fiber => fiber && (predicate(fiber.memoizedProps) ? fiber.memoizedProps : find(fiber.child) || find(fiber.sibling))
      return find(root[key].stateNode.current)
    }
    window.viewProps = () => editorProps(props => props?.onSelectSurface && props.floors)
  ` })
  await call('Page.navigate',{url:origin+'/tests/browser/editorRegression.html'})
  await wait('!!window.perfScene?.() && !!document.querySelector(\'[aria-label="Project menu"]\')')
  await menu('Project menu')
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Open from device...').click()`)
  await wait(`(() => {
    [...document.querySelectorAll('dialog button')].find(b=>/discard changes and open/i.test(b.textContent))?.click()
    return document.body.textContent.includes('springfield_15 /') && perfScene()?.scene.userData.progressiveStartup?.phase === 'full'
  })()`)
  await evaluate(`document.querySelector('.editor-grid').style.gridTemplateColumns='38px 8px minmax(360px,1fr)'`)
  await menu('3D view menu')
  await wait(`!!document.querySelector('[aria-label="Lighting mode"]')`)
  await evaluate(`{const mode=document.querySelector('[aria-label="Lighting mode"]');mode.value='vxgi';mode.dispatchEvent(new Event('change',{bubbles:true}))}`)
  await menu('3D view menu')
  await evaluate(`{const {camera,invalidate}=perfScene();camera.position.set(8.58,1.42,3.27);camera.lookAt(6.5,.48,2.27);camera.updateMatrixWorld();invalidate()}`)
  await wait(`${status}?.frames>=20`)
  console.log('Initial Springfield VXGI', await evaluate(status))
  await evaluate(`viewProps().onSelectModel('${id}', viewProps().floors[0].id); viewProps().onOpenProperties()`)
  await wait(`!!document.querySelector('.context-material-choice')`)
  const patch = async () => {
    const { data } = await call('Page.captureScreenshot',{format:'png'})
    const { data:px, info } = await sharp(Buffer.from(data,'base64')).removeAlpha().raw().toBuffer({resolveWithObject:true})
    const sums = [0,0,0]
    for (let y=412;y<477;y++) for (let x=230;x<305;x++) {
      const i = (y*info.width+x)*info.channels
      for (let c=0;c<3;c++) sums[c] += px[i+c]
    }
    return sums.map(sum=>sum/(65*75))
  }
  const before = await patch()
  await evaluate(`document.querySelector('.context-material-choice').click()`)
  await wait('!!document.querySelector(".context-material-chooser[open]")')
  await evaluate(`(() => {
    const choice = editorProps(p=>p?.onChoose && p.materials?.some(m=>m.id==='dulux-green-matt'))
    window.initial = ${status};window.canvas = document.querySelector('canvas[aria-label="VXGI preview"]')
    window.builds = initial.voxelBuilds;window.finish = initial.finishUpdates;window.started = performance.now()
    choice.onChoose('dulux-green-matt')
  })()`)
  await wait(`initial.finishUpdates > finish`)
  const result = await evaluate(`({elapsed:Math.round(performance.now()-started),same:${status}===initial,
    visible:canvas===document.querySelector('canvas[aria-label="VXGI preview"]')&&!canvas.hidden,
    originalBuilds:builds,voxelBuilds:initial.voxelBuilds,finishes:initial.finishUpdates})`)
  const after = await patch()
  console.log('Sofa colour update', { ...result, before, after })
  assert.ok(result.same && result.visible)
  assert.equal(result.voxelBuilds,result.originalBuilds)
  assert.ok(after[1]-after[0] > before[1]-before[0]+8, 'The sofa renders the new fabric colour')
} finally { browser.close() }
