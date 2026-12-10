import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('../src/liveDaylight.worker.js', import.meta.url), 'utf8')
const grid = {x:30,y:18,z:25}
const index = (x:number, y:number, z:number) => x+grid.x*(y+grid.y*z)

function roomPair(doorClosed:boolean, ventilatorOpen:boolean) {
  const occupancy = new Uint32Array(grid.x*grid.y*grid.z)
  for (let z=2; z<23; z++) for (let x=2; x<28; x++) {
    occupancy[index(x,2,z)] = occupancy[index(x,15,z)] = 255
    for (let y=3; y<15; y++) {
      if (x===2 || x===27 || z===2 || z===22 || z===12) occupancy[index(x,y,z)] = 255
    }
  }
  for (let y=6; y<12; y++) for (let x=13; x<=16; x++) occupancy[index(x,y,2)] = 0
  for (let y=3; y<12; y++) for (let x=13; x<=16; x++) {
    occupancy[index(x,y,12)] = doorClosed ? (y===3 ? 0xf0 : 255) : 0
  }
  if (ventilatorOpen) for (let x=21; x<=22; x++) occupancy[index(x,10,12)] = 0
  return occupancy
}

function daylightWorker() {
  let result: { daylight: Uint8Array; labels: Int32Array } | undefined
  const self = { postMessage: (value: typeof result) => { result = value }, onmessage: (_event: unknown) => {} }
  const context = vm.createContext({ self })
  vm.runInContext(source, context)
  return {
    render(occupancy: Uint32Array) {
      self.onmessage({data:{grid, occupancy, cell:.12, live:false}})
      assert.ok(result)
      return result
    },
    rayCounts() { return vm.runInContext('rayCache.counts', context) },
  }
}

test('opening and closing a door invalidates only affected rays and reproduces a fresh daylight solve', () => {
  const worker = daylightWorker()
  worker.render(roomPair(false, true))
  const counts = worker.rayCounts()
  for (const [closed, ventilator] of [[true,true], [false,true], [true,false], [false,false]]) {
    const occupancy = roomPair(closed, ventilator)
    const cached = worker.render(occupancy)
    const fresh = daylightWorker().render(occupancy)
    assert.deepEqual(Buffer.from(cached.daylight), Buffer.from(fresh.daylight))
    assert.deepEqual(Buffer.from(cached.labels.buffer), Buffer.from(fresh.labels.buffer))
    if (ventilator) assert.equal(worker.rayCounts(), counts)
  }
})
