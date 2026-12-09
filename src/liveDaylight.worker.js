// Cache diffuse daylight in air connected to the sky. Unobstructed columns
// supply daylight. Each relaxation step exchanges it through open faces only.
// Absorption at solid faces makes illumination decay into deep rooms.
function diffuseSky(grid, occupancy, labels, cell) {
  const {x:w,y:h,z:d} = grid, slice = w*h
  const energy = new Float32Array(labels.length)
  const unknown = []
  const divisor = new Float32Array(labels.length)
  // The low eight bits are the architectural subvoxels. Sentinel bits stop
  // each ray before it can wrap into the next row of the flattened grid.
  const skyBoundary = 256, gridBoundary = 512
  const cells = Uint16Array.from(occupancy)
  const sourceWeight = .35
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
      // Retain diffuse return from neighbouring surfaces as well as the
      // directly visible part of the sky. Open faces transport that light.
      divisor[i]=1/(sourceWeight*.35+faces+(6-faces)*Math.min(1,cell*.15))
    }
  }
  // Trace the same stratified directions at each air cell. A ray that reaches
  // outdoor air through a window admits sky and light from the outdoor ground.
  // Use the eight occupancy bits so a fine sash does not fill its entire voxel.
  const skyView = new Float32Array(labels.length)
  const samples = 96
  for (let k=0;k<samples;k++) {
    const dy=2*(k+.5)/samples-1, phi=k*Math.PI*(3-Math.sqrt(5)), ring=Math.sqrt(1-dy*dy)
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
      offsets.push(x+y*w+z*slice)
      masks.push(1<<((offset[0]&1)+2*(offset[1]&1)+4*(offset[2]&1)))
    }
    for (const i of unknown) {
      for (let j=0; j<offsets.length; j++) {
        const mask=cells[i+offsets[j]]
        if (mask & masks[j]) break
        if (mask & skyBoundary) { skyView[i]+=1/samples; break }
        if (mask & gridBoundary) break
      }
    }
  }
  for (const i of unknown) energy[i]=skyView[i]
  for (let iteration=0; iteration<100; iteration++) {
    let change=0
    for (const i of unknown) {
      const sum=energy[i-1]+energy[i+1]+energy[i-w]+energy[i+w]+energy[i-slice]+energy[i+slice]
      const delta=Math.min(1,(sum+sourceWeight*skyView[i])*divisor[i])-energy[i]
      energy[i]+=1.65*delta
      change=Math.max(change,Math.abs(delta))
    }
    if(change<.0006) break
  }
  return energy
}

self.onmessage = ({data: {grid, cell, occupancy}}) => {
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
  const sky = diffuseSky(grid, occupancy, labels, cell)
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
  const daylight = Uint8Array.from(sky, value=>{
    const view = Math.max(0, Math.min(1,value))
    // Sum successive diffuse returns in the room. Only the fraction that
    // sees an opening receives energy. A closed room stays exactly dark.
    // Encode the square root so dim interiors retain precision in R8.
    return Math.round(255 * Math.sqrt(view / (1 - .82 * (1-view))))
  })
  self.postMessage({labels, daylight}, [labels.buffer, daylight.buffer])
}
