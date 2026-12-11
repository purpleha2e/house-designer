import assert from 'node:assert/strict'
import sharp from 'sharp'
import { lightingBrowser } from './lightingHarness.mjs'
import { projectFileInputFixtureSource } from './projectFileInputFixture.mjs'

const origin = process.env.VXGI_ORIGIN ?? 'http://127.0.0.1:5199'
const browser = await lightingBrowser({ browserFlags: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'] })

try {
  await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: `
    const requestDevice = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (descriptor) {
      const device = await requestDevice.call(this, descriptor);
      window.vxgiTextureLimits = {
        adapter: this.limits.maxSampledTexturesPerShaderStage,
        requested: descriptor?.requiredLimits?.maxSampledTexturesPerShaderStage,
        device: device.limits.maxSampledTexturesPerShaderStage,
      };
      return device;
    };` })
  await browser.call('Page.navigate', { url: origin + '/tests/browser/vxgiCeilingFixture.html' })
  await browser.wait('!!(window.vxgiTextureLimits || window.vxgiError)', 90000)
  const textureLimits = await browser.evaluate('window.vxgiTextureLimits')
  assert.ok(textureLimits, await browser.evaluate('window.vxgiError'))
  assert.equal(textureLimits.requested, textureLimits.adapter, 'VXGI requests the full adapter texture limit')
  assert.equal(textureLimits.device, textureLimits.adapter, 'VXGI can sample up to the adapter texture limit')
  console.log('VXGI texture limit matches the adapter', textureLimits.device)
  await browser.wait('!!(window.vxgiCeiling || window.vxgiError)', 90000)
  const { result, error } = await browser.evaluate('({ result: window.vxgiCeiling, error: window.vxgiError })')
  assert.ok(!error, error)
  for (const frame of result) {
    assert.equal(frame.first.rebuilt, true)
    assert.deepEqual(frame.relit, { rebuilt: false, relit: true })
  }

  const { data } = await browser.call('Page.captureScreenshot', {
    format: 'png', clip: { x: 0, y: 0, width: 960, height: 220, scale: 1 },
  })
  const image = Buffer.from(data, 'base64')
  const brightness = async left => {
    const pixels = await sharp(image).extract({ left, top: 128, width: 80, height: 55 }).removeAlpha().raw().toBuffer()
    return pixels.reduce((sum, byte) => sum + byte, 0) / pixels.length
  }
  const [open, covered, skylight] = await Promise.all([brightness(120), brightness(440), brightness(760)])
  assert.ok(covered < open * 0.7, `The hidden ceiling must block sunlight (${covered} vs ${open})`)
  assert.ok(skylight > open * 0.8, `The opening must admit sunlight (${skylight} vs ${open})`)
  const alcoveSample = async top => {
    const { data } = await browser.call('Page.captureScreenshot', {
      format: 'png', clip: { x: 115, y: 220 + top, width: 90, height: 12, scale: 1 },
    })
    const pixels = await sharp(Buffer.from(data, 'base64')).removeAlpha().raw().toBuffer()
    return pixels.reduce((sum, byte) => sum + byte, 0) / pixels.length
  }
  const before = await alcoveSample(104)
  const afterToggle = await browser.evaluate('window.renderAlcove(0.42)')
  const after = await alcoveSample(104)
  assert.equal(afterToggle.rebuilt, false, 'Changing AO must reuse the voxel grid')
  assert.ok(after < before * .8 && after > before * .4, `Room mask should soften indirect light (${before} → ${after})`)
  const weather = await browser.evaluate('window.renderOvercastAlcove()')
  const cloudy = await alcoveSample(104)
  assert.deepEqual(weather, { rebuilt: false, relit: true })
  assert.ok(cloudy > after * 1.3, `The overcast sky should supply daylight with a weak sun (${after} → ${cloudy})`)
  assert.equal(await browser.evaluate('window.vxgiError'), undefined)
  console.log('VXGI ceiling, skylight and live sun regression passed', { open, covered, skylight })
  console.log('VXGI alcove mask and live AO settings passed', { before, after })
  console.log('VXGI overcast sky passed', { cloudy })

  await browser.call('Page.navigate', { url: origin + '/tests/browser/vxgiCeilingFixture.html?room-ceiling' })
  await browser.wait('!!(window.moveRoomSun || window.vxgiError)', 90000)
  assert.equal(await browser.evaluate('window.vxgiError'), undefined)
  const centreSample = async () => {
    const { data } = await browser.call('Page.captureScreenshot', {
      format: 'png', clip: { x: 120, y: 72, width: 80, height: 56, scale: 1 },
    })
    const pixels = await sharp(Buffer.from(data, 'base64')).removeAlpha().raw().toBuffer()
    return pixels.reduce((sum, byte) => sum + byte, 0) / pixels.length
  }
  const coveredCeiling = await centreSample()
  assert.deepEqual(await browser.evaluate('window.moveRoomSun()'), { rebuilt: false, relit: true })
  const sunlitFloorCeiling = await centreSample()
  assert.ok(sunlitFloorCeiling > coveredCeiling + 5,
    `The room ceiling should pick up sunlight reflected from the floor (${coveredCeiling} → ${sunlitFloorCeiling})`)
  assert.deepEqual(await browser.evaluate('window.releaseRoomSun()'), { rebuilt: false, relit: true },
    'Releasing the sun control restores the full bounce pass on the existing grid')
  assert.equal(await browser.evaluate('window.vxgiError'), undefined)
  console.log('VXGI room ceiling picks up bounced sunlight', { coveredCeiling, sunlitFloorCeiling })

  await browser.call('Page.navigate', { url: origin + '/tests/browser/vxgiCeilingFixture.html?room-ceiling&furniture' })
  await browser.wait('!!(window.moveRoomSun || window.vxgiError)', 90000)
  assert.equal(await browser.evaluate('window.vxgiError'), undefined)
  const shadedTabletop = await centreSample()
  await browser.evaluate('window.moveRoomSun()')
  const litTabletop = await centreSample()
  assert.ok(litTabletop > shadedTabletop + 5,
    `The underside of furniture should pick up sunlight reflected by the floor (${shadedTabletop} → ${litTabletop})`)

  await browser.call('Page.navigate', { url: origin + '/tests/browser/vxgiCeilingFixture.html?room-light-shadows' })
  await browser.wait('!!(window.roomLightShadowsReady || window.vxgiError)', 90000)
  assert.equal(await browser.evaluate('window.vxgiError'), undefined)
  const blockedLamp = await centreSample()
  assert.deepEqual(await browser.evaluate('window.setRoomLightShadows(false)'), { rebuilt: false, relit: true })
  const unshadowedLamp = await centreSample()
  assert.ok(blockedLamp < unshadowedLamp * .8,
    `Room light shadows should keep an upstairs lamp from lighting through the slab (${blockedLamp}, ${unshadowedLamp})`)
  assert.deepEqual(await browser.evaluate('window.setRoomLightShadows(true)'), { rebuilt: false, relit: true })
  const restoredLampShadow = await centreSample()
  assert.ok(Math.abs(blockedLamp - restoredLampShadow) < 8,
    `Restoring lamp shadows should bring back the shaded wall (${blockedLamp}, ${restoredLampShadow})`)
  assert.equal(await browser.evaluate('window.vxgiError'), undefined)
  console.log('VXGI room light shadows block light through the slab', { blockedLamp, unshadowedLamp })

  await browser.call('Page.navigate', { url: origin + '/tests/browser/vxgiCeilingFixture.html?grazing-sun' })
  await browser.wait('!!(window.grazingSunReady || window.vxgiError)', 90000)
  assert.equal(await browser.evaluate('window.vxgiError'), undefined)
  const grazing = await browser.evaluate('grazingSunReady')
  const grazingCapture = await browser.call('Page.captureScreenshot', {
    format: 'png', clip: { x: 0, y: 0, width: 640, height: 220, scale: 1 },
  })
  const grazingImage = Buffer.from(grazingCapture.data, 'base64')
  const grazingSample = ([x, y], panel) => sharp(grazingImage)
    .extract({ left: x + 320 * panel - 23, top: y - 7, width: 47, height: 15 })
    .greyscale().raw().toBuffer()
  const [unshadowedWall, shadowCastingWall, behindPost] = await Promise.all([
    grazingSample(grazing.lit, 0), grazingSample(grazing.lit, 1), grazingSample(grazing.shaded, 1),
  ])
  const selfShadow = shadowCastingWall.reduce((sum, pixel, i) => sum + Math.abs(pixel - unshadowedWall[i]), 0) / shadowCastingWall.length
  const average = pixels => pixels.reduce((sum, pixel) => sum + pixel, 0) / pixels.length
  assert.ok(selfShadow < 3, `A flat wall should not shadow itself under grazing light (${selfShadow})`)
  assert.ok(average(behindPost) < average(shadowCastingWall) * .7, 'A nearby post should still cast a shadow onto the wall')

  await browser.call('Page.navigate', { url: origin + '/tests/browser/vxgiCeilingFixture.html?wall-junction' })
  await browser.wait('!!(window.junctionReady || window.vxgiError)', 90000)
  assert.equal(await browser.evaluate('window.vxgiError'), undefined)
  const samples = await browser.evaluate('junctionReady')
  const junctionCapture = await browser.call('Page.captureScreenshot', {
    format: 'png', clip: { x: 0, y: 72, width: 640, height: 70, scale: 1 },
  })
  const junctionImage = Buffer.from(junctionCapture.data, 'base64')
  const junctionSample = async (x, panel) => {
    const pixels = await sharp(junctionImage).extract({ left: x + 320 * panel - 1, top: 0, width: 3, height: 70 })
      .greyscale().raw().toBuffer()
    return pixels.reduce((sum, byte) => sum + byte, 0) / pixels.length
  }
  const [near, shadedNear, centre, shadedCentre] = await Promise.all([
    junctionSample(samples.near, 0), junctionSample(samples.near, 1),
    junctionSample(samples.centre, 0), junctionSample(samples.centre, 1),
  ])
  assert.ok(shadedNear < near - 1.5, `Limit excess bounce at the wall join (${near} → ${shadedNear})`)
  assert.ok(Math.abs(centre - shadedCentre) < 3, `Keep bounce in the middle of the wall (${centre}, ${shadedCentre})`)

  await browser.call('Page.navigate', { url: origin + '/tests/browser/vxgiPaintFixture.html' })
  await browser.wait('!!(window.paintReady || window.paintError)', 90000)
  assert.equal(await browser.evaluate('window.paintError'), undefined)
  for (const [x, y] of [[0, 1.8], [-2, -1.8], [4, 3]]) {
    await browser.evaluate(`paintSweep(${x}, ${y})`)
    const { data } = await browser.call('Page.captureScreenshot', {
      format: 'png', clip: { x: 8, y: 8, width: 720, height: 420, scale: 1 },
    })
    const image = Buffer.from(data, 'base64')
    const [paint, zeroBump, decoded, flat] = await Promise.all([40, 205, 370, 535].map(async left => {
      const pixels = await sharp(image).extract({ left, top: 100, width: 125, height: 200 }).removeAlpha().raw().toBuffer()
      return pixels.reduce((sum, byte) => sum + byte, 0) / pixels.length
    }))
    assert.ok(Math.min(paint, zeroBump, decoded, flat) > 150, 'All four white panels should receive sunlight')
    assert.ok(Math.abs(zeroBump - flat) < 35, 'A normal map at zero strength should match flat paint')
    assert.ok(Math.abs(paint - decoded) < 35, 'Image- and byte-backed normal maps should light consistently')
  }
  console.log('VXGI paint mipmaps passed at three sun angles')

  const corners = [{ x: -2, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 4 }, { x: -2, y: 4 }]
  const project = { activeFloorId: 'ground', wallKind: 'external', floors: [{
    id: 'ground', name: 'Ground', elevation: 0, roomHeight: 2.8, slabThickness: .2, rooms: [], roofs: [], models: [],
    walls: corners.map((start, index) => ({ id: `wall-${index}`, start, end: corners[(index + 1) % corners.length],
      kind: 'external', height: 2.8, thickness: .3 })),
  }] }
  await browser.call('Page.addScriptToEvaluateOnNewDocument', { source: `${projectFileInputFixtureSource}
    window.projectFileFixture = async () => [{ getFile: async () =>
      new File([${JSON.stringify(JSON.stringify(project))}], 'vxgi-editor.house.json') }]
    window.lightingPreparations = new Set()
    new MutationObserver(() => {
      const graphic = document.querySelector('[data-lighting-mode] .bricklaying-progress')
      if (graphic) window.lightingPreparations.add(graphic.closest('[data-lighting-mode]').dataset.lightingMode)
    }).observe(document, { childList: true, subtree: true })` })
  await browser.call('Page.navigate', { url: origin + '/tests/browser/editorRegression.html' })
  await browser.wait('!!window.perfScene?.() && !!document.querySelector(\'[aria-label="Project menu"]\')', 60000)
  await browser.evaluate(`document.head.append(Object.assign(document.createElement('style'), {
    textContent: '.editor-grid { grid-template-columns: minmax(0, 1fr) 8px 320px !important; height: 400px !important; }',
  })); document.querySelector('[aria-label="Project menu"]').click()`)
  await browser.evaluate(`[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Open from device...').click()`)
  await browser.wait(`(() => {
    [...document.querySelectorAll('dialog button')].find(button => /discard changes and open/i.test(button.textContent))?.click()
    return document.body.textContent.includes('vxgi-editor / Ground') &&
      perfScene()?.scene.userData.progressiveStartup?.phase === 'full'
  })()`, 60000)

  const selectLighting = async mode => {
    await browser.evaluate(`document.querySelector('[aria-label="3D view menu"]').click()`)
    await browser.wait(`!!document.querySelector('[aria-label="Lighting mode"]')`, 5000)
    await browser.evaluate(`(() => {
      const select = document.querySelector('[aria-label="Lighting mode"]')
      select.value = ${JSON.stringify(mode)}
      select.dispatchEvent(new Event('change', { bubbles: true }))
      document.querySelector('[aria-label="3D view menu"]').click()
    })()`)
  }
  const webGLWork = `(() => {
    const state = perfScene().scene.userData
    return { probes: state.viewportLightingWork.preview.probeSessions,
      warmup: state.shaderWarmupProfile?.at(-1)?.startedAt, roomMasks: !!state.prepareRoomLightMaterials }
  })()`
  const beforeVxgi = await browser.evaluate(webGLWork)
  await selectLighting('vxgi')
  await browser.wait(`lightingPreparations.has('vxgi')`, 5000)
  await browser.wait(`perfScene()?.scene.userData.vxgiViewport?.state === 'ready'`, 90000)
  await browser.wait(`!document.querySelector('[data-lighting-mode="vxgi"]')`, 5000)
  assert.deepEqual(await browser.evaluate(webGLWork), beforeVxgi,
    'VXGI should reach its first frame without starting the other preview renderer')
  await selectLighting('existing')
  await browser.wait(`lightingPreparations.has('existing')`, 5000)
  await browser.wait(`perfScene().scene.userData.viewportLightingWork.preview.probeSessions > ${beforeVxgi.probes}`, 30000)
  await browser.wait(`!document.querySelector('[data-lighting-mode="existing"]')`, 90000)
  assert.equal(await browser.evaluate('!!perfScene().scene.userData.vxgiViewport'), false)
  const existingProbeSessions = (await browser.evaluate(webGLWork)).probes
  await browser.evaluate(`Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true })`)
  await selectLighting('vxgi')
  await browser.wait(`perfScene()?.scene.userData.vxgiViewport?.state === 'error' &&
    !!perfScene().scene.userData.prepareRoomLightMaterials && !perfScene().scene.userData.shaderWarmupPending`, 30000)
  await browser.wait(`!document.querySelector('[data-lighting-mode="vxgi"]')`, 5000)
  assert.equal((await browser.evaluate(webGLWork)).probes, existingProbeSessions,
    'Unavailable WebGPU should restore the WebGL display without starting a probe bake')
  console.log('VXGI and the existing preview start independently')
} finally {
  browser.close()
}
