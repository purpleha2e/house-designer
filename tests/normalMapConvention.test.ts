import assert from 'node:assert/strict'
import test from 'node:test'
import { detectNormalMap } from '../src/materials/normalMapConvention.ts'

function pixels(normal: (x: number, row: number) => number[]) {
  const width = 64, height = 48
  const data = new Uint8ClampedArray(width * height * 4)
  for (let row = 0; row < height; row++) for (let x = 0; x < width; x++) {
    const n = normal(x, row)
    const length = Math.hypot(...n)
    data.set([...n.map(v => (v / length + 1) * 127.5), 255], (row * width + x) * 4)
  }
  return { width, height, data }
}

test('explicit normal map filenames take precedence without reading pixels', () => {
  for (const [filename, convention] of [['brick_NormalDX.png', 'DirectX'], ['brick_nor_gl_4k.png', 'OpenGL'],
    ['brick (OpenGL).jpg', 'OpenGL'], ['DirectX.webp', 'DirectX']]) {
    assert.deepEqual(detectNormalMap(filename, () => assert.fail('unnecessary pixel read')), { convention, source: 'filename' })
  }
})

test('infers orientation from an unlabelled height-derived map, including inverted relief', () => {
  for (const convention of ['DirectX', 'OpenGL']) for (const relief of [1, -1]) {
    // h = relief * cos(x/5) * cos(row/5). Image rows point down.
    const image = pixels((x, row) => [
      relief * Math.sin(x / 5) * Math.cos(row / 5),
      (convention === 'OpenGL' ? -1 : 1) * relief * Math.cos(x / 5) * Math.sin(row / 5), 1,
    ])
    assert.deepEqual(detectNormalMap('brick.png', () => image), { convention, source: 'pixels' })
  }
})

test('flat, uniformly tilted, single-axis and uncorrelated maps give no orientation', () => {
  for (const image of [pixels(() => [0, 0, 1]), pixels(() => [.1, .4, 1]), pixels(x => [Math.cos(x / 5), 0, 1]),
    pixels((x, row) => [Math.sin(row / 3), Math.cos(x / 7), 1])]) {
    assert.equal(detectNormalMap('glacier.png', () => image), undefined)
  }
})
