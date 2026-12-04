export type NormalMapConvention = 'DirectX' | 'OpenGL'
export type NormalMapDetection = { convention: NormalMapConvention; source: 'filename' | 'pixels' }

export function detectNormalMap(name: string, readPixels: () => Pick<ImageData, 'width' | 'height' | 'data'>): NormalMapDetection | undefined {
  const tokens = name.toLowerCase().replace(/\.[^.]+$/, '').split(/[^a-z0-9]+/)
  const dx = tokens.some(token => /^(?:normalmap|normal|norm|nor|nrm)?(?:directx|dx)$/.test(token))
  const gl = tokens.some(token => /^(?:normalmap|normal|norm|nor|nrm)?(?:opengl|gl)$/.test(token))
  if (dx !== gl) return { convention: dx ? 'DirectX' : 'OpenGL', source: 'filename' }

  const { data, width, height } = readPixels()
  const row = width * 4
  const step = Math.max(1, Math.ceil(Math.sqrt(width * height / 32768)))
  let agreement = 0, energy = 0, informative = 0
  // For normals derived from a height field, its two mixed derivatives agree.
  // Image rows increase downwards, so d(R/B)/d(row) and d(G/B)/d(column)
  // have opposite signs in OpenGL and matching signs in DirectX.
  function slope(index: number, channel: number) {
    const z = data[index + 2] - 127.5
    return z > 32 && data[index + 3] >= 240 ? (data[index + channel] - 127.5) / z : NaN
  }
  for (let y = 1; y < height - 1; y += step) {
    for (let x = 1; x < width - 1; x += step) {
      const i = (y * width + x) * 4
      const dr = slope(i + row, 0) - slope(i - row, 0)
      const dg = slope(i + 4, 1) - slope(i - 4, 1)
      const power = dr * dr + dg * dg
      if (!Number.isFinite(power) || power < .0004) continue
      // Limit the influence of hard edges and UV seams.
      const weight = Math.min(1, .04 / power)
      agreement += 2 * dr * dg * weight
      energy += power * weight
      if (Math.min(Math.abs(dr), Math.abs(dg)) > .015) informative++
    }
  }
  if (informative < 24 || Math.abs(agreement) < .65 * energy) return undefined
  return { convention: agreement > 0 ? 'DirectX' : 'OpenGL', source: 'pixels' }
}
