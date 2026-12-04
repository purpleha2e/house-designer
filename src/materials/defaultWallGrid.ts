import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from 'three'

let grid: DataTexture | undefined

export function getDefaultWallGridTexture() {
  if (grid) return grid

  // Each tile covers one metre of wall UV space. Its borders meet to form an 8 mm line.
  const size = 256
  const pixels = new Uint8Array(size * size * 4).fill(255)
  for (let i = 0; i < size; i++) {
    for (const pixel of [i, size * (size - 1) + i, size * i, size * i + size - 1]) {
      pixels.fill(200, pixel * 4, pixel * 4 + 3)
    }
  }

  grid = new DataTexture(pixels, size, size)
  grid.name = 'Default wall grid (1 m)'
  grid.colorSpace = SRGBColorSpace
  grid.wrapS = grid.wrapT = RepeatWrapping
  grid.magFilter = LinearFilter
  grid.minFilter = LinearMipmapLinearFilter
  grid.generateMipmaps = true
  grid.needsUpdate = true
  return grid
}
