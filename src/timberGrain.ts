import type { BufferGeometry } from 'three'
import type { MaterialTextureTransform } from './types.ts'

export function mapGrain(geometry: BufferGeometry, horizontal: boolean, phase: number, mapping?: MaterialTextureTransform) {
  const positions = geometry.getAttribute('position'), normals = geometry.getAttribute('normal'), uvs = geometry.getAttribute('uv')
  const rotation = ((mapping?.textureRotation ?? 0) % 360) * Math.PI / 180
  const cos = Math.cos(rotation), sin = Math.sin(rotation)
  const scale = mapping?.textureScale ?? 1
  for (let index = 0; index < positions.count; index++) {
    const x = positions.getX(index), y = positions.getY(index), z = positions.getZ(index)
    const across = horizontal ? y : x, along = horizontal ? x : y
    const normalAcross = horizontal ? normals.getY(index) : normals.getX(index)
    const normalAlong = horizontal ? normals.getX(index) : normals.getY(index)
    const endGrain = Math.abs(-normalAcross * sin + normalAlong * cos) > .8
    const narrow = across * cos + along * sin + (endGrain ? 0 : z)
    const length = endGrain ? z : -across * sin + along * cos
    uvs.setXY(index, narrow / (.43 * scale) + phase * .137, length / (1.8 * scale) + phase * .063)
  }
  return geometry
}
