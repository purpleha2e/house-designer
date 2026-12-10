const skyBoundary = 256, gridBoundary = 512
const rayCount = 96
const skyFractions = new Float32Array(rayCount+1)
for (let i=1; i<=rayCount; i++) skyFractions[i] = skyFractions[i-1] + 1/rayCount
let rayCache

function skyRays({x:w,y:h,z:d}) {
  return Array.from({length:rayCount}, (_, k) => {
    const dy=2*(k+.5)/rayCount-1, phi=k*Math.PI*(3-Math.sqrt(5)), ring=Math.sqrt(1-dy*dy)
    const dx=ring*Math.cos(phi), dz=ring*Math.sin(phi)
    const step=[dx,dy,dz].map(v=>v<0?-1:1)
    const delta=[dx,dy,dz].map(v=>1/Math.max(1e-9,Math.abs(v)))
    const next=delta.slice(), offset=step.map(sign=>sign>0 ? 1 : 0)
    const offsets=[], masks=[]
    // Start at the voxel centre (a subcell corner). Every cell uses the same
    // traversal for a given direction, so only compute its intersections once.
    while (Math.abs(offset[0])<2*w && Math.abs(offset[1])<2*h && Math.abs(offset[2])<2*d) {
      const axis=next[0]<next[1] ? (next[0]<next[2]?0:2) : (next[1]<next[2]?1:2)
      offset[axis]+=step[axis]; next[axis]+=delta[axis]
      const [x,y,z]=offset.map(v=>v>>1)
      offsets.push(x+y*w+z*w*h)
      masks.push(1<<((offset[0]&1)+2*(offset[1]&1)+4*(offset[2]&1)))
    }
    return {offsets:Int32Array.from(offsets), masks:Uint8Array.from(masks)}
  })
}

function traceSky(grid, cells, unknown, divisor) {
  const key = `${grid.x}:${grid.y}:${grid.z}`
  const previous = rayCache?.key === key ? rayCache : undefined
  const rays = previous?.rays ?? skyRays(grid)
  const changed = [], newAir = []
  if (previous) {
    for (let i=0; i<cells.length; i++) if (cells[i] !== previous.cells[i]) changed.push(i)
    for (const i of unknown) if (!previous.divisor[i]) newAir.push(i)
  }
  const incremental = previous && changed.length + newAir.length <= unknown.length/40
  const counts = incremental ? previous.counts : new Uint8Array(cells.length)
  const hits = previous?.hits ?? rays.map(() => new Uint8Array(Math.ceil(cells.length/8)))
  const visited = incremental ? new Uint8Array(cells.length) : null
  for (const i of newAir) counts[i] = 0
  for (let k=0; k<rays.length; k++) {
    const {offsets, masks} = rays[k]
    const bits = hits[k]
    function trace(i) {
      let hit = 0
      for (let j=0; j<offsets.length; j++) {
        const mask = cells[i+offsets[j]]
        if (mask & masks[j]) break
        if (mask & skyBoundary) { hit = 1; break }
        if (mask & gridBoundary) break
      }
      const byte=i>>3, shift=i&7, bit=1<<shift
      const old = incremental && previous.divisor[i] ? (bits[byte]>>shift)&1 : 0
      counts[i] += hit-old
      bits[byte] = (bits[byte] & ~bit) | (hit<<shift)
    }
    if (!incremental) {
      for (const i of unknown) trace(i)
      continue
    }
    for (const i of newAir) {
      visited[i] = k+1
      trace(i)
    }
    // A changed cell can only affect rays that cross it. Step backwards
    // along this direction to find their origins. Re-trace each origin once,
    // including rays previously stopped by the door that has just opened.
    for (const j of changed) for (const offset of offsets) {
      const i = j-offset
      if (!divisor[i] || visited[i] === k+1) continue
      visited[i] = k+1
      trace(i)
    }
  }
  rayCache = {key, rays, cells, divisor, counts, hits}
  return counts
}

function smoothInteriorSky(energy, unknown, divisor, width, slice, cell) {
  // Exchange light within indoor air. Keep the outdoor source and solid
  // boundaries fixed, so smoothing does not transmit light through a door.
  const step = .125
  const passes = Math.min(32, Math.ceil((.4 / cell) ** 2 / (2 * step)))
  let current = energy, next = energy.slice()
  for (let pass = 0; pass < passes; pass++) {
    for (const i of unknown) {
      const centre = current[i]
      const flux =
        (divisor[i-1] ? current[i-1] - centre : 0) + (divisor[i+1] ? current[i+1] - centre : 0) +
        (divisor[i-width] ? current[i-width] - centre : 0) + (divisor[i+width] ? current[i+width] - centre : 0) +
        (divisor[i-slice] ? current[i-slice] - centre : 0) + (divisor[i+slice] ? current[i+slice] - centre : 0)
      next[i] = centre + flux * step
    }
    const previous = current
    current = next
    next = previous
  }
  return current
}

// Unobstructed columns supply daylight. Each relaxation step exchanges it
// through open faces only, so illumination decays into deep rooms.
function diffuseSky(grid, occupancy, labels, cell, live) {
  const {x:w,y:h,z:d} = grid, slice = w*h
  const energy = new Float32Array(labels.length)
  const unknown = []
  const divisor = new Float32Array(labels.length)
  // The low eight bits mark subvoxel coverage. Sentinel bits stop rays at
  // outdoor air and prevent them wrapping into the next grid row.
  const cells = Uint16Array.from(occupancy)
  const sourceWeight = .35
  const sourceLoss = live ? sourceWeight*.35 : sourceWeight
  for (let z=0; z<d; z++) for (let x=0; x<w; x++) {
    let open = true
    for (let y=h-1; y>=0; y--) {
      const i=x+y*w+z*slice
      if (!x || !y || !z || x===w-1 || y===h-1 || z===d-1) cells[i] |= gridBoundary
      if (occupancy[i]) { open=false; continue }
      if (labels[i]!==1) continue
      if (open || !x || !z || x===w-1 || z===d-1) {
        cells[i] |= skyBoundary
        energy[i]=1
        continue
      }
      if (cells[i] & gridBoundary) continue
      unknown.push(i)
      const faces=Number(labels[i-1]===1)+Number(labels[i+1]===1)+Number(y>0 && labels[i-w]===1)+
        Number(labels[i+w]===1)+Number(labels[i-slice]===1)+Number(labels[i+slice]===1)
      divisor[i]=1/(sourceLoss+faces+(6-faces)*Math.min(1,cell*.15))
    }
  }
  const counts = traceSky(grid, cells, unknown, divisor)
  for (const i of unknown) energy[i]=skyFractions[counts[i]]
  for (let iteration=0; iteration<100; iteration++) {
    let change=0
    for (const i of unknown) {
      const sum=energy[i-1]+energy[i+1]+energy[i-w]+energy[i+w]+energy[i-slice]+energy[i+slice]
      const delta=Math.min(1,(sum+sourceWeight*skyFractions[counts[i]])*divisor[i])-energy[i]
      energy[i]+=1.65*delta
      change=Math.max(change,Math.abs(delta))
    }
    if(change<.0006) break
  }
  return live ? energy : smoothInteriorSky(energy, unknown, divisor, w, slice, cell)
}

self.onmessage = ({data: {grid, cell, occupancy, live, firstOutdoorRow = 0}}) => {
  const { x:w, y:h, z:d } = grid, slice = w*h
  const labels = new Int32Array(occupancy.length)
  const queue = new Int32Array(labels.length)
  let zone = 1
  for (let seed = 0; seed < labels.length; seed++) {
    if (occupancy[seed] || labels[seed]) continue
    let read = 0, write = 1, outside = false
    queue[0] = seed
    labels[seed] = ++zone
    const visit = index => {
      if (labels[index] || occupancy[index]) return
      labels[index] = zone
      queue[write++] = index
    }
    while (read < write) {
      const i = queue[read++], x = i%w, y = Math.floor(i/w)%h, z = Math.floor(i/slice)
      if (x>0) visit(i-1); else outside = true
      if (x+1<w) visit(i+1); else outside = true
      if (y>0) visit(i-w); else outside = true
      if (y+1<h) visit(i+w); else outside = true
      if (z>0) visit(i-slice); else outside = true
      if (z+1<d) visit(i+slice); else outside = true
    }
    if (outside) for (let j=0;j<write;j++) labels[queue[j]] = 1
  }
  const sky = diffuseSky(grid, occupancy, labels, cell, live)
  // Extend the nearest air label into occupied texels. A surface sample at
  // a wall/ceiling junction can still land in masonry after its normal offset.
  let read = 0, write = 0
  for (let i=0;i<labels.length;i++) if (labels[i]) queue[write++] = i
  while (read < write) {
    const i = queue[read++], x = i%w, y = Math.floor(i/w)%h, z = Math.floor(i/slice)
    const fill = j => {
      if (labels[j]) return
      labels[j] = labels[i]
      sky[j] = sky[i]
      queue[write++] = j
    }
    if (x) fill(i-1)
    if (x+1<w) fill(i+1)
    if (y) fill(i-w)
    if (y+1<h) fill(i+w)
    if (z) fill(i-slice)
    if (z+1<d) fill(i+slice)
  }
  // Interpolate from air in preference to masonry. Where the entire stencil
  // is solid (e.g. the last row below a ceiling), use a low-weight extension
  // of the dimmest nearby daylight from the same region. An exterior sample
  // copied into the wall must not make the room side of a return glow.
  const channels = live ? 2 : 4
  const daylight = new Uint8Array(channels * sky.length)
  // The fast preview uses the field for most diffuse return. In VXGI
  // allow a modest average surface reflectance for the escaped sky rays.
  const reflectance = live ? .82 : .45
  // Sum diffuse returns and encode the square root for precision in dim air.
  const encode = (view, weight) => Math.round(weight * Math.sqrt(view / (1 - reflectance * (1-view))))
  for (let i = 0; i < sky.length; i++) {
    const y = Math.floor(i/w)%h
    const outdoorAir = !occupancy[i] && labels[i] === 1 && y >= firstOutdoorRow
    let outdoor = outdoorAir ? sky[i] : 0, support = outdoorAir ? 255 : 0
    let view = sky[i]
    if ((occupancy[i] && view > 0) || (!live && !outdoorAir)) {
      const x = i%w, z = Math.floor(i/slice)
      for (let dz = -Math.min(z,1); dz <= Math.min(d-1-z,1); dz++)
        for (let dy = -Math.min(y,1); dy <= Math.min(h-1-y,1); dy++)
          for (let dx = -Math.min(x,1); dx <= Math.min(w-1-x,1); dx++) {
            const j = i+dx+w*dy+slice*dz
            if (occupancy[i] && labels[j] === labels[i]) view = Math.min(view, sky[j])
            // A hollow wall core and soil below grade can share a filter
            // footprint with outdoor air. Only above-grade, connected air
            // supplies the exterior extension and its interpolation weight.
            if (!live && !outdoorAir && y+dy >= firstOutdoorRow && !occupancy[j] && labels[j] === 1) {
              outdoor = Math.max(outdoor, sky[j])
              support = 32
            }
          }
    }
    const weight = occupancy[i] ? 32 : 255
    daylight[channels*i] = encode(view, weight)
    daylight[channels*i+1] = weight
    if (!live) {
      daylight[channels*i+2] = encode(outdoor, support)
      daylight[channels*i+3] = support
    }
  }
  self.postMessage({labels, daylight}, [labels.buffer, daylight.buffer])
}
