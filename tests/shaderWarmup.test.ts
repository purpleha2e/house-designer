import assert from 'node:assert/strict'
import test from 'node:test'
import { BackSide, BoxGeometry, DoubleSide, FrontSide, Group, HemisphereLight, InstancedMesh, Light, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Scene, SRGBColorSpace, Texture, VideoTexture, WebGLRenderTarget } from 'three'
import { getShaderWarmupResourceRevision, prepareShaderWarmupResourceRevision, compileShaderWarmup, drainShaderWarmupPrograms, createShaderWarmupSnapshot, getShaderWarmupSceneRevision, prepareShaderWarmupSceneRevision, prepareShaderWarmupResources, prepareShaderWarmupPipelines, recordViewportGeometryUpload, registerShaderFadeSource, shaderWarmupRevisionIsCovered } from '../src/shaderWarmup.ts'
import type { WebGLRenderer } from 'three'
import { roofSurfaceHighlightMaterialParameters, roofSurfaceHighlightRoles } from '../src/roofSelection.ts'

test('completed warmup releases meshes and unsubmitted duplicates while keeping the compiled material alive', async () => {
  const scene = new Scene(), geometry = new BoxGeometry(), first = new MeshBasicMaterial(), second = first.clone()
  scene.add(new Mesh(geometry, first), new Mesh(geometry, second))
  const snapshot = createShaderWarmupSnapshot(scene, { fadeRoofs: false, fadeWalls: false })
  const disposed = new Set()
  for (const object of snapshot.root.children) {
    const material = (object as Mesh<typeof geometry, MeshBasicMaterial>).material
    material.addEventListener('dispose', () => disposed.add(material))
  }
  const submitted = new Set<MeshBasicMaterial>()
  await compileShaderWarmup({} as WebGLRenderer, snapshot.root, new PerspectiveCamera(), scene,
    { submittedMaterials: submitted, compile: async () => {} })
  const retained = snapshot.takeCompiledMaterials(submitted)
  snapshot.dispose()
  assert.equal(snapshot.root.children.length, 0)
  assert.equal(disposed.size, 1)
  assert.deepEqual(retained, submitted)
  for (const material of retained) material.dispose()
  assert.equal(disposed.size, 2)
  geometry.dispose(); first.dispose(); second.dispose()
})

test('a failed warmup variant cannot release its source while another submitted program is still polling', async () => {
  const failure=new Error('linked variant failed')
  let finish:()=>void=()=>{},released=false
  const slow=new Promise<void>(resolve=>{finish=resolve})
  const work=drainShaderWarmupPrograms([Promise.reject(failure),slow])
  const owner=work.catch(()=>{released=true})
  await new Promise(resolve=>setTimeout(resolve,0))
  assert.equal(released,false,'the source must remain owned after the first failure')
  finish();await assert.rejects(work,error=>error===failure);await owner
  assert.equal(released,true)
})

for (const obsolete of ['cancel', 'detach', 'replace geometry', 'replace material'] as const) test(`resource compilation yields with restored state and rejects ${obsolete} before uploading`, async () => {
  const scene = new Scene(), geometry = new BoxGeometry(), material = new MeshStandardMaterial(), mesh = new Mesh(geometry,material)
  scene.add(mesh)
  const previous = new WebGLRenderTarget(2,2), target = new WebGLRenderTarget(1,1)
  let bound: WebGLRenderTarget|null = previous, release: (()=>void)|undefined, cancelled = false, draws = 0
  const renderer = { properties:{}, shadowMap:{autoUpdate:true,needsUpdate:true}, autoClear:true, info:{render:{calls:9}},
    getRenderTarget:()=>bound, setRenderTarget:(value: typeof bound)=>{bound=value},getActiveCubeFace:()=>3,getActiveMipmapLevel:()=>2,
    compileAsync:async (batch: Scene, _camera: PerspectiveCamera, targetScene: Scene)=>{
      assert.equal(bound,target);assert.equal(batch,targetScene)
      assert.equal(geometry.drawRange.count,Infinity,'borrowed geometry is untouched while compilation is pending')
      await new Promise<void>(resolve=>{release=resolve})
    }, render:()=>{draws++},
  } as unknown as WebGLRenderer
  const work=prepareShaderWarmupResources(renderer,scene,new PerspectiveCamera(),scene,true,()=>cancelled,undefined,target)
  try {
    for(let i=0;i<50&&!release;i++)await new Promise(resolve=>setTimeout(resolve,0))
    assert.ok(release);assert.equal(bound,previous);assert.equal(renderer.autoClear,true);assert.equal(renderer.shadowMap.autoUpdate,true)
    if(obsolete==='cancel')cancelled=true
    if(obsolete==='detach'){mesh.removeFromParent();geometry.dispose()}
    if(obsolete==='replace geometry'){mesh.geometry=new BoxGeometry();geometry.dispose()}
    if(obsolete==='replace material'){mesh.material=new MeshStandardMaterial();material.dispose()}
    release();assert.equal(await work,obsolete!=='cancel');assert.equal(draws,0)
    assert.equal(bound,previous);assert.equal(renderer.info.render.calls,9)
  } finally {release?.();geometry.dispose();material.dispose();if(mesh.geometry!==geometry)mesh.geometry.dispose();if(mesh.material!==material)mesh.material.dispose();previous.dispose();target.dispose()}
})

test('resource preparation compiles the matching custom shader pass and restores the current state after asynchronous work', async () => {
  const scene=new Scene(),geometry=new BoxGeometry(),material=new MeshStandardMaterial();scene.add(new Mesh(geometry,material))
  const target=new WebGLRenderTarget(1,1),previous=new WebGLRenderTarget(2,2),interleaved=new WebGLRenderTarget(3,3)
  let bound: WebGLRenderTarget|null=previous,drawn=false
  const renderer={properties:{},shadowMap:{autoUpdate:true,needsUpdate:true},autoClear:true,info:{render:{calls:7}},
    getRenderTarget:()=>bound,setRenderTarget:(value:typeof bound)=>{bound=value},getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
  } as unknown as WebGLRenderer
  try {
    assert.equal(await prepareShaderWarmupResources(renderer,scene,new PerspectiveCamera(),scene,true,()=>false,
      ()=>{assert.equal(bound,target);assert.equal(geometry.drawRange.count,-1);drawn=true},target,
      async batch=>{assert.equal(bound,target);assert.ok(batch.children.some(o=>o instanceof Mesh));await Promise.resolve();assert.equal(bound,previous);bound=interleaved}),true)
    assert.equal(drawn,true);assert.equal(bound,interleaved,'a later operation owns the current target after the await')
    assert.equal(renderer.autoClear,true);assert.equal(geometry.drawRange.count,Infinity)
  } finally {geometry.dispose();material.dispose();target.dispose();previous.dispose();interleaved.dispose()}
})

test('warmup batches do not gather the target scene lights twice, including nested lights', async () => {
  const scene = new Scene(), group = new Group(), light = new HemisphereLight(), mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
  group.add(light, mesh); scene.add(group)
  let batches = 0
  try {
    assert.equal(await compileShaderWarmup({} as WebGLRenderer, scene, new PerspectiveCamera(), scene, { compile: async batch => {
      const lights: Light[] = []
      scene.traverseVisible(object => { if (object instanceof Light) lights.push(object) })
      batch.traverseVisible(object => { if (object instanceof Light) lights.push(object) })
      assert.deepEqual(lights, [light]); batches++
      assert.equal(light.parent, group); assert.equal(mesh.parent, group)
    } }), true)
    assert.equal(batches, 1)
    const addition = new Group(), newLight = new HemisphereLight()
    addition.add(newLight, mesh.clone())
    assert.equal(await compileShaderWarmup({} as WebGLRenderer, addition, new PerspectiveCamera(), scene, { compile: async batch => {
      const lights: Light[] = []
      scene.traverseVisible(object => { if (object instanceof Light) lights.push(object) })
      batch.traverseVisible(object => { if (object instanceof Light) lights.push(object) })
      assert.deepEqual(lights, [light, newLight], 'new lights outside the target scene remain available')
    } }), true)
  } finally { mesh.geometry.dispose(); mesh.material.dispose() }
})

test('warmup clones preserve constant lighting receiver attributes', () => {
  const scene = new Scene(), geometry = new BoxGeometry()
  const defaults = { hdGIReceiverOffset: [0, .1, 0], hdGIReceiverMaxBias: [.2] }
  const material = Object.assign(new MeshStandardMaterial(), { defaultAttributeValues: defaults })
  scene.add(new Mesh(geometry, material))
  const snapshot = createShaderWarmupSnapshot(scene, { fadeRoofs: false, fadeWalls: false })
  try {
    let count = 0
    snapshot.root.traverse(object => {
      if (!(object instanceof Mesh)) return
      for (const clone of Array.isArray(object.material) ? object.material : [object.material]) {
        assert.deepEqual(clone.defaultAttributeValues, defaults)
        count++
      }
    })
    assert.ok(count > 0)
  } finally { snapshot.dispose(); geometry.dispose(); material.dispose() }
})

test('project replacement tolerates temporarily detached indexed materials', () => {
  const scene = new Scene(), geometry = new BoxGeometry(), material = new MeshStandardMaterial()
  const mesh = new Mesh(geometry, [undefined as unknown as MeshStandardMaterial, material])
  scene.add(mesh)
  try {
    assert.doesNotThrow(() => getShaderWarmupSceneRevision(scene))
    assert.doesNotThrow(() => getShaderWarmupResourceRevision(scene))
    const pending = createShaderWarmupSnapshot(scene, { fadeRoofs: false, fadeWalls: false })
    assert.equal(pending.root.children.filter(o => o instanceof Mesh).length, 0)
    pending.dispose()
    delete mesh.material[0]
    const sparse = createShaderWarmupSnapshot(scene, { fadeRoofs: false, fadeWalls: false })
    assert.equal(sparse.root.children.filter(o => o instanceof Mesh).length, 0)
    sparse.dispose()
    mesh.material[0] = material
    const attached = createShaderWarmupSnapshot(scene, { fadeRoofs: false, fadeWalls: false })
    assert.ok(attached.root.children.some(o => o instanceof Mesh))
    attached.dispose()
  } finally { geometry.dispose(); material.dispose() }
})

test('roof surface selection neither invalidates house programs nor starts resource preparation', () => {
  const scene = new Scene(), geometry = new BoxGeometry(), material = new MeshStandardMaterial()
  scene.add(new Mesh(geometry, material))
  const programs = getShaderWarmupSceneRevision(scene), resources = getShaderWarmupResourceRevision(scene)
  const highlightMaterial = new MeshBasicMaterial(roofSurfaceHighlightMaterialParameters)
  const highlights = [...roofSurfaceHighlightRoles].map(role => {
    const highlight = new Mesh(geometry.clone(), highlightMaterial)
    highlight.userData = { houseDesignerRole: role, roofId: 'lean-to' }
    return highlight
  })
  try {
    for (const highlight of highlights) {
      scene.add(highlight)
      assert.equal(getShaderWarmupSceneRevision(scene), programs)
      assert.equal(getShaderWarmupResourceRevision(scene), resources)
      scene.remove(highlight)
    }
    const helpers = [FrontSide, BackSide, DoubleSide].map(side =>
      new Mesh(geometry, new MeshBasicMaterial({ ...roofSurfaceHighlightMaterialParameters, side })))
    const snapshot = createShaderWarmupSnapshot(scene, { fadeRoofs: false, fadeWalls: false, helpers })
    try {
      const prepared = getShaderWarmupSceneRevision(snapshot.root)
      assert.ok(helpers.every(helper => shaderWarmupRevisionIsCovered(prepared, getShaderWarmupSceneRevision(helper))),
        'all live roof highlight variants are already present in the startup snapshot')
    } finally {
      snapshot.dispose(); helpers.forEach(helper => helper.material.dispose())
    }
  } finally {
    highlights.forEach(highlight => highlight.geometry.dispose())
    highlightMaterial.dispose(); geometry.dispose(); material.dispose()
  }
})

test('resource scans yield to input and cancelled edits do not publish readiness', async () => {
  const scene = new Scene(), geometry = new BoxGeometry(), material = new MeshStandardMaterial()
  for (let i = 0; i < 200; i++) scene.add(new Mesh(geometry, material))
  let inputRan = false
  const scan = prepareShaderWarmupResourceRevision(scene, () => false)
  queueMicrotask(() => { inputRan = true })
  try {
    assert.equal(await scan, getShaderWarmupResourceRevision(scene))
    assert.equal(inputRan, true)
    let cancelled = false
    const obsolete = prepareShaderWarmupResourceRevision(scene, () => cancelled)
    cancelled = true
    assert.equal(await obsolete, undefined)
  } finally { geometry.dispose(); material.dispose() }
})

test('light uniforms reuse resource readiness while edited buffers and texture pixels still require uploads', () => {
  const scene = new Scene(), geometry = new BoxGeometry(), texture = new Texture(), material = new MeshStandardMaterial({ map: texture })
  scene.add(new Mesh(geometry, material))
  try {
    const original = getShaderWarmupResourceRevision(scene)
    const snapshotCopy = texture.clone()
    assert.equal(getShaderWarmupResourceRevision(scene), original, 'copying a texture cannot invalidate its source display')
    snapshotCopy.dispose()
    material.color.set('#ff8800'); material.roughness = .4
    assert.equal(getShaderWarmupResourceRevision(scene), original)
    geometry.attributes.position.needsUpdate = true
    assert.notEqual(getShaderWarmupResourceRevision(scene), original)
    const vertices = getShaderWarmupResourceRevision(scene)
    texture.needsUpdate = true; assert.notEqual(getShaderWarmupResourceRevision(scene), vertices)
    const pixels = getShaderWarmupResourceRevision(scene)
    geometry.setAttribute('normal', geometry.attributes.normal.clone())
    assert.notEqual(getShaderWarmupResourceRevision(scene), pixels)
  } finally { geometry.dispose(); texture.dispose(); material.dispose() }
})

test('video frames keep shader resources ready while swapping a screen texture is detected', async () => {
  const scene = new Scene(), geometry = new BoxGeometry(), still = new Texture()
  const first = new VideoTexture({} as HTMLVideoElement), second = new VideoTexture({} as HTMLVideoElement)
  for (const texture of [still, first, second]) texture.colorSpace = SRGBColorSpace
  const material = new MeshBasicMaterial({ map: still })
  scene.add(new Mesh(geometry, material))
  try {
    const stillPrograms = getShaderWarmupSceneRevision(scene)
    material.map = first
    const videoPrograms = getShaderWarmupSceneRevision(scene)
    assert.notEqual(videoPrograms, stillPrograms, 'a video map can use a different shader from a still image')
    const resources = getShaderWarmupResourceRevision(scene)
    const scan = prepareShaderWarmupResourceRevision(scene, () => false)
    first.needsUpdate = true
    assert.equal(await scan, resources)
    first.needsUpdate = true
    assert.equal(getShaderWarmupResourceRevision(scene), resources)
    assert.equal(getShaderWarmupSceneRevision(scene), videoPrograms)
    material.map = second
    assert.notEqual(getShaderWarmupResourceRevision(scene), resources)
    assert.equal(getShaderWarmupSceneRevision(scene), videoPrograms)
  } finally { geometry.dispose(); material.dispose(); [still, first, second].forEach(texture => texture.dispose()) }
})

test('lighting reuses displayed buffers but prepares edits, replacements, disposed buffers and new renderer contexts', async () => {
  const geometry = new BoxGeometry(), material = new MeshStandardMaterial(), scene = new Scene()
  scene.add(new Mesh(geometry, material))
  const renderer = { properties: {}, shadowMap: {}, info: { render: {} },
    getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    setRenderTarget: () => {},
  } as unknown as WebGLRenderer
  let draws = 0
  const prepare = () => prepareShaderWarmupResources(renderer, scene, new PerspectiveCamera(), scene, false, () => false, () => { draws++ })
  recordViewportGeometryUpload(renderer, geometry)
  await prepare(); assert.equal(draws, 0, 'opaque display already uploaded these buffers')
  geometry.attributes.position.needsUpdate = true
  await prepare(); assert.equal(draws, 1, 'changed vertex data must be prepared')
  await prepare(); assert.equal(draws, 1, 'unchanged data stays ready')
  geometry.setAttribute('position', geometry.attributes.position.clone())
  await prepare(); assert.equal(draws, 2, 'same-version replacement attribute must be prepared')
  geometry.dispose()
  await prepare(); assert.equal(draws, 3, 'disposed GPU buffers must be recreated')
  Object.assign(renderer, { properties: {} })
  await prepare(); assert.equal(draws, 4, 'context restoration discards previous GPU readiness')
  geometry.dispose(); material.dispose()
})

test('cooperative shader scans match synchronous features and obsolete scans stop', async () => {
  const scene=new Scene(),geometry=new BoxGeometry(),material=new MeshStandardMaterial()
  for(let i=0;i<100;i++)scene.add(new Mesh(geometry,material))
  assert.equal(await prepareShaderWarmupSceneRevision(scene,()=>false),getShaderWarmupSceneRevision(scene))
  assert.equal(await prepareShaderWarmupSceneRevision(scene,()=>true),undefined)
  geometry.dispose();material.dispose()
})

test('resource-only edits walk nested live meshes without copying the house or uploading preview guides', async () => {
  const scene = new Scene(), room = new Group(), guide = new Group()
  guide.userData.selectionDecoration = true
  const oldGeometry = new BoxGeometry(), changedGeometry = new BoxGeometry(), guideGeometry = new BoxGeometry()
  const material = new MeshStandardMaterial(), guideMaterial = new MeshBasicMaterial()
  room.add(new Mesh(oldGeometry, material), new Mesh(changedGeometry, material))
  guide.add(new Mesh(guideGeometry, guideMaterial)); scene.add(room, guide)
  const renderer = { properties: {}, shadowMap: {}, info: { render: {} },
    getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    setRenderTarget: () => {},
  } as unknown as WebGLRenderer
  const draws: unknown[] = []
  recordViewportGeometryUpload(renderer, oldGeometry)
  try {
    assert.equal(await prepareShaderWarmupResources(renderer, scene, new PerspectiveCamera(), scene, false,
      () => false, batch => batch.traverse(object => { if (object instanceof Mesh) draws.push(object.geometry) })), true)
    assert.deepEqual(draws, [changedGeometry], 'only the changed wall buffers need preparation')
    assert.equal(room.children.length, 2); assert.equal(guide.children.length, 1)
    assert.deepEqual(changedGeometry.drawRange, { start: 0, count: Infinity })
  } finally {
    oldGeometry.dispose(); changedGeometry.dispose(); guideGeometry.dispose(); material.dispose(); guideMaterial.dispose()
  }
})
for (const pipeline of [false, true]) test(`${pipeline ? 'pipeline' : 'resource'} preparation never uploads a source detached and disposed after its scan`, async () => {
  const scene=new Scene(),group=new Group(),material=new MeshStandardMaterial()
  const active=new Mesh(new BoxGeometry(),material),obsolete=new Mesh(new BoxGeometry(),material)
  group.add(active,obsolete);scene.add(group)
  const target=new WebGLRenderTarget(1,1),draws: unknown[]=[],disposed: number[]=[]
  for(const mesh of [active,obsolete])mesh.geometry.addEventListener('dispose',()=>disposed.push(mesh.geometry.id))
  const renderer={properties:{},shadowMap:{},info:{render:{}},getRenderTarget:()=>null,
    setRenderTarget:()=>{},getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
    getContext:()=>({fenceSync:()=>null,flush:()=>{}}),
  } as unknown as WebGLRenderer
  const render=(batch: Scene)=>{
    batch.traverse(object=>{if(object instanceof Mesh)draws.push(object.geometry)})
    obsolete.removeFromParent();obsolete.geometry.dispose()
  }
  try {
    const ready=pipeline
      ? await prepareShaderWarmupPipelines(renderer,scene,new PerspectiveCamera(),scene,target,()=>false,render)
      : await prepareShaderWarmupResources(renderer,scene,new PerspectiveCamera(),scene,false,()=>false,render)
    assert.equal(ready,true)
    assert.deepEqual(draws,[active.geometry], 'a detached owner has already made its final disposal')
    assert.deepEqual(disposed,[obsolete.geometry.id], 'preparation never disposes borrowed live geometry')
    assert.equal(active.parent,group);assert.deepEqual(active.geometry.drawRange,{start:0,count:Infinity})
  } finally {active.geometry.dispose();material.dispose();target.dispose()}
})

test('shader preparation yields to input and submits equivalent programs only once', async () => {
  const scene=new Scene(),geometry=new BoxGeometry(),material=new MeshStandardMaterial()
  for(let i=0;i<100;i++)scene.add(new Mesh(geometry,material.clone()))
  let submitted=0,heartbeat=false
  const work=compileShaderWarmup({} as WebGLRenderer,scene,new (await import('three')).PerspectiveCamera(),scene,
    {compile:async batch=>{submitted+=batch.children.length}})
  setTimeout(()=>{heartbeat=true},0)
  assert.equal(await work,true)
  assert.equal(heartbeat,true)
  assert.equal(submitted,1)
  scene.traverse(o=>{if(o instanceof Mesh)(o.material as MeshStandardMaterial).dispose()})
  geometry.dispose();material.dispose()
})

test('large shader hook source does not inflate every mesh feature entry', () => {
  const scene = new Scene(), geometry = new BoxGeometry(), material = new MeshStandardMaterial()
  material.customProgramCacheKey = () => 'shader-code'.repeat(10000)
  for (let i = 0; i < 200; i++) scene.add(new Mesh(geometry, material))
  const revision = getShaderWarmupSceneRevision(scene)
  assert.ok(revision.length < 10000)
  material.customProgramCacheKey = () => 'a different program'
  assert.notEqual(getShaderWarmupSceneRevision(scene), revision)
  geometry.dispose(); material.dispose()
})

test('transparent double-sided shaders retain independent readiness checks for both draw sides', () => {
  const scene=new Scene(),geometry=new BoxGeometry(),material=new MeshStandardMaterial({transparent:true,side:DoubleSide})
  scene.add(new Mesh(geometry,material))
  const snapshot=createShaderWarmupSnapshot(scene,{fadeWalls:false,fadeRoofs:false})
  const sides=snapshot.root.children.map(object=>(object as Mesh).material as MeshStandardMaterial)
  assert.ok(sides.some(m=>m.side===FrontSide&&m.forceSinglePass))
  assert.ok(sides.some(m=>m.side!==FrontSide&&m.side!==DoubleSide&&m.forceSinglePass))
  assert.equal(material.side,DoubleSide)
  snapshot.dispose();material.dispose();geometry.dispose()
})

test('selection decorations are ignored through ancestors, including transform handles', () => {
  const scene = new Scene(), geometry = new BoxGeometry(), material = new MeshStandardMaterial()
  scene.add(new Mesh(geometry, material))
  const initial = getShaderWarmupSceneRevision(scene)
  const bounds = new Group(), handles = new Group(), nested = new Group(), currentHandles = new Group()
  bounds.userData.selectionDecoration = true
  Object.assign(handles, { isTransformControls: true })
  Object.assign(currentHandles, { isTransformControlsRoot: true })
  const helperMaterial = new MeshBasicMaterial({ transparent: true })
  currentHandles.add(new Mesh(geometry, helperMaterial))
  bounds.add(new Mesh(geometry, helperMaterial))
  nested.add(new Mesh(geometry, helperMaterial)); handles.add(nested)
  scene.add(bounds, handles, currentHandles)
  assert.equal(getShaderWarmupSceneRevision(scene), initial)
  helperMaterial.opacity = .5
  assert.equal(getShaderWarmupSceneRevision(scene), initial, 'hover/drag handle opacity does not restart compilation')
  scene.remove(bounds, handles, currentHandles)
  assert.equal(getShaderWarmupSceneRevision(scene), initial)
  material.dispose(); helperMaterial.dispose(); geometry.dispose()
})

test('warmup retains explicit helper prototypes without depending on the current selection', () => {
  const scene = new Scene(), geometry = new BoxGeometry(), material = new MeshBasicMaterial()
  const selected = new Group(); selected.userData.selectionDecoration = true
  selected.add(new Mesh(geometry, material)); scene.add(selected)
  const prototype = new Group(); Object.assign(prototype, { isTransformControls: true })
  prototype.add(new Mesh(geometry, material))
  const snapshot = createShaderWarmupSnapshot(scene, { fadeWalls: false, fadeRoofs: false, helpers: [prototype] })
  assert.equal(snapshot.root.children.length, 1, 'only the stable helper prototype is compiled')
  const retained = (snapshot.root.children[0] as Mesh).material as MeshBasicMaterial
  let disposed = false; retained.addEventListener('dispose', () => { disposed = true })
  assert.notEqual(retained, material)
  assert.equal(disposed, false)
  snapshot.dispose(); assert.equal(disposed, true)
  material.dispose(); geometry.dispose()
})

test('late meshes and composed shader hooks invalidate warmup while camera fades reuse it', () => {
  const scene = new Scene(), geometry = new BoxGeometry(), original = new MeshStandardMaterial()
  original.customProgramCacheKey = () => 'wall'
  const wall = new Mesh(geometry, original)
  scene.add(wall)
  const initial = getShaderWarmupSceneRevision(scene)
  const fade = original.clone()
  fade.customProgramCacheKey = original.customProgramCacheKey.bind(original)
  fade.transparent = true
  registerShaderFadeSource(fade, original)
  wall.material = [original, fade] as never
  wall.visible = false; wall.position.x = 4
  assert.equal(getShaderWarmupSceneRevision(scene), initial)
  original.customProgramCacheKey = () => 'wall:room:gi'
  const patched = getShaderWarmupSceneRevision(scene)
  assert.notEqual(patched, initial)
  const late = new Mesh(geometry, new MeshStandardMaterial())
  scene.add(late)
  assert.notEqual(getShaderWarmupSceneRevision(scene), patched)
  original.dispose(); fade.dispose(); late.material.dispose(); geometry.dispose()
})

test('rebuilt walls reuse warmup while shader feature changes still invalidate it', () => {
  const scene = new Scene(), material = new MeshStandardMaterial({ side: DoubleSide })
  material.customProgramCacheKey = () => 'wall:gi'
  const wall = new Mesh(new BoxGeometry(), material)
  scene.add(wall)
  const original = getShaderWarmupSceneRevision(scene)
  const copy = material.clone(); copy.customProgramCacheKey = material.customProgramCacheKey
  copy.needsUpdate = true
  wall.material = copy
  const oldGeometry = wall.geometry; wall.geometry = new BoxGeometry(2, 3, 1); oldGeometry.dispose()
  assert.equal(getShaderWarmupSceneRevision(scene), original, 'material identity and vertex positions do not require new shaders')
  copy.side = FrontSide
  assert.notEqual(getShaderWarmupSceneRevision(scene), original)
  copy.side = DoubleSide; copy.map = new Texture()
  const textured = getShaderWarmupSceneRevision(scene)
  assert.notEqual(textured, original)
  copy.map.channel = 1
  assert.notEqual(getShaderWarmupSceneRevision(scene), textured, 'UV-channel changes need a different program')
  copy.map.dispose(); copy.dispose(); material.dispose(); wall.geometry.dispose()
})

test('selection removing an instanced batch reuses retained shaders while new features still require warmup', () => {
  const scene = new Scene(), material = new MeshStandardMaterial(), geometry = new BoxGeometry()
  const ordinary = new Mesh(geometry, material), batch = new InstancedMesh(geometry, material, 2)
  material.customProgramCacheKey = () => 'finish|with|separators'
  scene.add(ordinary, batch)
  const prepared = getShaderWarmupSceneRevision(scene)
  scene.remove(batch)
  assert.ok(shaderWarmupRevisionIsCovered(prepared, getShaderWarmupSceneRevision(scene)))
  material.normalMap = new Texture()
  assert.equal(shaderWarmupRevisionIsCovered(prepared, getShaderWarmupSceneRevision(scene)), false)
  assert.equal(shaderWarmupRevisionIsCovered('obsolete HMR revision', prepared), false)
  material.normalMap.dispose(); material.dispose(); geometry.dispose(); batch.dispose()
})

test('uniform changes reuse shaders while physical branch and clipping changes need preparation', () => {
  const scene = new Scene(), material = new MeshStandardMaterial(), geometry = new BoxGeometry()
  scene.add(new Mesh(geometry, material))
  const original = getShaderWarmupSceneRevision(scene)
  material.opacity = .5; material.roughness = .3; material.metalness = .8; material.envMapIntensity = .2
  assert.equal(getShaderWarmupSceneRevision(scene), original)
  material.alphaTest = .1
  const cutout = getShaderWarmupSceneRevision(scene)
  assert.notEqual(cutout, original)
  material.alphaTest = .5; assert.equal(getShaderWarmupSceneRevision(scene), cutout)
  material.transparent = true; assert.notEqual(getShaderWarmupSceneRevision(scene), cutout)
  material.dispose(); geometry.dispose()
})

test('feature checks notice in-place texture, define and geometry changes without version increments', () => {
  const scene = new Scene(), material = new MeshStandardMaterial(), geometry = new BoxGeometry()
  scene.add(new Mesh(geometry, material))
  material.envMap = new Texture({ height: 8 })
  material.defines.TEST_BRANCH = 1
  const initial = getShaderWarmupSceneRevision(scene)
  assert.equal(getShaderWarmupSceneRevision(scene), initial, 'unchanged scans retain their revision')
  material.defines.TEST_BRANCH = 2
  const define = getShaderWarmupSceneRevision(scene)
  assert.notEqual(define, initial)
  material.envMap.image.height = 16
  const texture = getShaderWarmupSceneRevision(scene)
  assert.notEqual(texture, define)
  geometry.attributes.uv.itemSize = 3
  const attributes = getShaderWarmupSceneRevision(scene)
  assert.notEqual(attributes, texture)
  geometry.morphTargetsRelative = true
  assert.notEqual(getShaderWarmupSceneRevision(scene), attributes)
  material.envMap.dispose(); material.dispose(); geometry.dispose()
})

test('warm-up includes hidden surfaces and fade variants without altering the live scene', () => {
  const scene = new Scene()
  const geometry = new BoxGeometry()
  const material = new MeshStandardMaterial({ side: DoubleSide })
  let hooks = 0
  material.onBeforeCompile = () => { hooks++ }
  material.customProgramCacheKey = () => 'wall-custom-shader'
  const wall = new Mesh(geometry, material)
  wall.visible = false
  wall.userData.houseDesignerRole = 'wall-engine-render'
  scene.add(wall)
  let geometryDisposed = false
  geometry.addEventListener('dispose', () => { geometryDisposed = true })
  const snapshot = createShaderWarmupSnapshot(scene, { fadeWalls: true, fadeRoofs: false })
  assert.equal(snapshot.root.children.length, 2)
  const opaque = snapshot.root.children[0] as Mesh<BoxGeometry, MeshStandardMaterial>
  const fade = snapshot.root.children[1] as Mesh<BoxGeometry, MeshStandardMaterial>
  assert.equal(opaque.geometry, geometry)
  assert.notEqual(opaque.material, material)
  assert.equal(opaque.material.customProgramCacheKey(), 'wall-custom-shader')
  opaque.material.onBeforeCompile({} as never, {} as never)
  assert.equal(hooks, 1)
  assert.equal(fade.material.side, FrontSide)
  assert.equal(fade.material.transparent, true)
  assert.equal(fade.material.forceSinglePass, true)
  assert.equal(material.transparent, false)
  assert.equal(material.side, DoubleSide)
  assert.equal(wall.visible, false)
  // Edits may dispose the live material during asynchronous compilation.
  material.dispose()
  assert.equal(opaque.material.customProgramCacheKey(), 'wall-custom-shader')
  let releases = 0
  opaque.material.addEventListener('dispose', () => { releases++ })
  fade.material.addEventListener('dispose', () => { releases++ })
  snapshot.dispose()
  snapshot.dispose()
  assert.equal(releases, 2)
  assert.equal(geometryDisposed, false)
})

test('warm-up waits for separate instancing variants while equivalent ordinary meshes share a retained material', () => {
  const scene = new Scene()
  const material = new MeshStandardMaterial()
  const mesh = new InstancedMesh(new BoxGeometry(), material, 2)
  scene.scale.x = -1
  scene.add(mesh, new Mesh(mesh.geometry, material), new Mesh(mesh.geometry, material))
  const snapshot = createShaderWarmupSnapshot(scene, { fadeWalls: false, fadeRoofs: false })
  const copy = snapshot.root.children[0] as InstancedMesh
  assert.equal(copy.isInstancedMesh, true)
  assert.equal(copy.count, 2)
  assert.ok(copy.matrixWorld.determinant() < 0)
  assert.notEqual(copy.material, (snapshot.root.children[1] as Mesh).material,
    'each different program variant gets its own currentProgram readiness check')
  assert.equal((snapshot.root.children[1] as Mesh).material, (snapshot.root.children[2] as Mesh).material)
  snapshot.dispose()
})

test('selection variants are prepared and retained with each material slot until scene cleanup', () => {
  const scene = new Scene()
  const originals = [new MeshStandardMaterial(), new MeshStandardMaterial({ side: DoubleSide })]
  const mesh = new Mesh(new BoxGeometry(), originals)
  mesh.visible = false
  scene.add(mesh)
  let releases = 0
  const snapshot = createShaderWarmupSnapshot(scene, {
    fadeWalls: false, fadeRoofs: false,
    createExtraMaterials(source) {
      const material = new MeshBasicMaterial({ side: source.side, transparent: true, opacity: 0.28 })
      material.addEventListener('dispose', () => releases++)
      return [material]
    },
  })
  const selection = snapshot.root.children[1] as Mesh<BoxGeometry, MeshBasicMaterial[]>
  assert.equal(selection.visible, true)
  assert.equal(selection.geometry, mesh.geometry)
  assert.equal(selection.material.length, 2)
  assert.equal(selection.material[1].side, DoubleSide)
  assert.equal(mesh.visible, false)
  assert.equal(mesh.material, originals)
  assert.equal(releases, 0)
  snapshot.dispose()
  snapshot.dispose()
  assert.equal(releases, 2)
})


test('capture pipeline preparation drains each real draw and restores shared geometry and renderer state', async () => {
  const scene = new Scene(), geometry = new BoxGeometry(), materials = [new MeshStandardMaterial(), new MeshStandardMaterial()]
  scene.add(new Mesh(geometry, materials)); geometry.setDrawRange(3, 12)
  const target = new WebGLRenderTarget(16, 16), previous = new WebGLRenderTarget(2, 2)
  let bound = previous, active = false, draws = 0, polls = 0, deleted = 0
  const context = {
    SYNC_GPU_COMMANDS_COMPLETE: 1, ALREADY_SIGNALED: 2, CONDITION_SATISFIED: 3, WAIT_FAILED: 4,
    fenceSync: () => { active = true; return {} }, flush() {}, isContextLost: () => false,
    clientWaitSync: () => { polls++; if (polls % 2) return 0; active = false; return 3 },
    deleteSync: () => { deleted++ },
  }
  const renderer = { autoClear: true, shadowMap: { autoUpdate: true, needsUpdate: true }, info: { render: { calls: 7 } },
    getContext: () => context, getRenderTarget: () => bound, setRenderTarget: (value: typeof bound) => { bound = value },
    getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    render: (batch: Scene) => {
      assert.equal(active, false, 'drain the preceding native pipeline before submitting another')
      assert.equal(bound, target); assert.deepEqual(geometry.drawRange, { start: 3, count: 3 })
      const mesh = batch.children.find(object => object instanceof Mesh) as Mesh
      assert.equal(mesh.frustumCulled, false); assert.equal(mesh.material, materials[draws++])
    },
  } as unknown as WebGLRenderer
  try {
    assert.equal(await prepareShaderWarmupPipelines(renderer, scene, new PerspectiveCamera(), scene, target, () => false), true)
    assert.equal(draws, 2); assert.equal(deleted, 2); assert.equal(bound, previous)
    assert.deepEqual(geometry.drawRange, { start: 3, count: 12 }); assert.equal(scene.children.length, 1)
    assert.equal(renderer.autoClear, true); assert.equal(renderer.shadowMap.autoUpdate, true); assert.equal(renderer.shadowMap.needsUpdate, true)
    assert.equal(await prepareShaderWarmupPipelines(renderer, scene, new PerspectiveCamera(), scene, target, () => true), false)
    assert.equal(draws, 2)
  } finally { geometry.dispose(); materials.forEach(material => material.dispose()); target.dispose(); previous.dispose() }
})

test('capture compilation can serialize individual variants to bound driver pressure', async () => {
  const scene = new Scene(), geometry = new BoxGeometry()
  for (let i = 0; i < 5; i++) {
    const material = new MeshStandardMaterial(); material.defines = { VARIANT: i }
    scene.add(new Mesh(geometry, material))
  }
  let active = 0, maximum = 0, submitted = 0
  try {
    assert.equal(await compileShaderWarmup({} as WebGLRenderer, scene, new PerspectiveCamera(), scene, {
      batchSize: 1, maxInFlight: 1,
      compile: async batch => {
        assert.equal(batch.children.length, 1); submitted++
        maximum = Math.max(maximum, ++active)
        await new Promise(resolve => setTimeout(resolve, 5)); active--
      },
    }), true)
    assert.equal(submitted, 5); assert.equal(maximum, 1)
  } finally {
    scene.traverse(o => { if (o instanceof Mesh) (o.material as MeshStandardMaterial).dispose() })
    geometry.dispose()
  }
})

test('shader compilation overlaps bounded batches and cancellation drains outstanding polls', async () => {
  const scene = new Scene(), geometry = new BoxGeometry()
  for (let i=0;i<24;i++) {
    const material = new MeshStandardMaterial(); material.defines = { VARIANT: i }
    scene.add(new Mesh(geometry,material))
  }
  const releases: (() => void)[] = []
  let cancelled = false, settled = false, active = 0, maximum = 0
  const result = compileShaderWarmup({} as WebGLRenderer,scene,new (await import('three')).PerspectiveCamera(),scene,{
    cancelled: () => cancelled,
    compile: () => new Promise<void>(resolve => {
      active++; maximum=Math.max(maximum,active)
      releases.push(() => { active--; resolve() })
    }),
  }).then(value => { settled=true; return value })
  for(let i=0;i<100 && releases.length<4;i++) await new Promise(resolve=>setTimeout(resolve,2))
  assert.equal(releases.length,4,'submit four batches before waiting for the first to finish')
  assert.equal(maximum,4,'bounded driver queue')
  cancelled=true; releases[0]()
  await new Promise(resolve=>setTimeout(resolve,10))
  assert.equal(settled,false,'snapshot stays alive until every outstanding poll finishes')
  releases.slice(1).forEach(release=>release())
  assert.equal(await result,false)
  assert.equal(releases.length,4,'cancellation prevents further submission')
  scene.traverse(o=>{if(o instanceof Mesh)(o.material as MeshStandardMaterial).dispose()})
  geometry.dispose()
})

test('a first-use wall finish prepares only new variants and retains coverage for switching back', async () => {
  const scene = new Scene(), geometry = new BoxGeometry(), oldMaterial = new MeshStandardMaterial()
  const wall = new Mesh(geometry, oldMaterial)
  wall.userData.houseDesignerRole = 'wall-engine-render'
  scene.add(wall)
  for (let i = 0; i < 100; i++) scene.add(new Mesh(geometry, oldMaterial))
  const sourceRevision = getShaderWarmupSceneRevision(scene)
  const original = createShaderWarmupSnapshot(scene, { fadeWalls: true, fadeRoofs: false, shadows: true })
  const compiledRevision = getShaderWarmupSceneRevision(original.root)
  const normal = new Texture(), newMaterial = new MeshStandardMaterial({ normalMap: normal })
  // Real wall batches can contain both unchanged and replaced material slots.
  wall.material = [oldMaterial, newMaterial] as unknown as MeshStandardMaterial
  const delta = createShaderWarmupSnapshot(scene, { fadeWalls: true, fadeRoofs: false, shadows: true, preparedRevision: sourceRevision })
  try {
    assert.equal(delta.root.children.length, 2, 'only the changed wall and its fade prototype are copied')
    assert.ok(delta.root.children.every(object => (object as Mesh).geometry === geometry))
    let submitted = 0
    assert.equal(await compileShaderWarmup({} as WebGLRenderer, delta.root, new PerspectiveCamera(), scene, {
      preparedRevision: compiledRevision, compile: async batch => { submitted += batch.children.length },
    }), true)
    assert.equal(submitted, 2, 'one changed wall variant and its fade, without resubmitting furnished rooms')
    const union = JSON.stringify([...new Set([...JSON.parse(sourceRevision), ...JSON.parse(getShaderWarmupSceneRevision(scene))])])
    wall.material = oldMaterial
    assert.ok(shaderWarmupRevisionIsCovered(union, getShaderWarmupSceneRevision(scene)), 'switching back reuses retained programs')
    const reused = createShaderWarmupSnapshot(scene, { fadeWalls: true, fadeRoofs: false, preparedRevision: union })
    assert.equal(reused.root.children.length, 0)
    reused.dispose()
    newMaterial.customProgramCacheKey = () => 'changed-finish-hook'
    wall.material = newMaterial
    const changedHook = createShaderWarmupSnapshot(scene, { fadeWalls: true, fadeRoofs: false, preparedRevision: union })
    assert.equal(changedHook.root.children.length, 2, 'different shader hooks must still prepare both variants')
    changedHook.dispose()
  } finally { delta.dispose(); original.dispose(); geometry.dispose(); oldMaterial.dispose(); newMaterial.dispose(); normal.dispose() }
})
