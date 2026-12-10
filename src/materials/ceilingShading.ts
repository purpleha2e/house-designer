import { DataTexture, LinearFilter, RGBAFormat, type Material } from 'three'
import type { Point } from '../types.ts'
import type { RoomWallShading } from './roomWallShading.ts'

const smooth = (x: number) => x * x * (3 - 2 * x)
export const CEILING_SKYLIGHT_INSET = .18

/** A plan-space lightmap with contact shading and a room-side skylight offset.
 * Only room walls contribute, so a triangulation edge casts no band. */
export function createCeilingShadeMap(polygon: Point[]) {
  const points = polygon.filter((p, i) => {
    const previous = polygon[(i + polygon.length - 1) % polygon.length]
    return Math.hypot(p.x - previous.x, p.y - previous.y) > 1e-5
  })
  const boundary = points.filter((p, i) => {
    const a = points[(i + points.length - 1) % points.length], b = points[(i + 1) % points.length]
    return Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) > 1e-7
  })
  if (boundary.length < 3) return null
  const edges = boundary.map((p, i) => {
    const next = boundary[(i + 1) % boundary.length]
    const dx = next.x - p.x, dy = next.y - p.y
    const length = Math.hypot(dx, dy)
    return { p, next, length, tx: dx / length, ty: dy / length }
  })
  const twiceArea = edges.reduce((area, { p, next }) => area + p.x * next.y - p.y * next.x, 0)
  const winding = Math.sign(twiceArea)
  const perimeter = edges.reduce((total, edge) => total + edge.length, 0)
  // Keep contact shading local even when a large open room shares one ceiling.
  const radius = Math.max(.15, Math.min(.38, Math.abs(twiceArea) / (4 * perimeter)))
  const projecting = edges.map((e, i) => {
    const prev = edges[(i + edges.length - 1) % edges.length]
    return (prev.tx * e.ty - prev.ty * e.tx) * winding < -1e-4
  })
  const minX = Math.min(...boundary.map(p => p.x)), minY = Math.min(...boundary.map(p => p.y))
  const spanX = Math.max(...boundary.map(p => p.x)) - minX, spanY = Math.max(...boundary.map(p => p.y)) - minY
  if (spanX < .001 || spanY < .001) return null
  const width = Math.max(8, Math.min(192, Math.ceil(spanX * 18)))
  const height = Math.max(8, Math.min(192, Math.ceil(spanY * 18)))
  const pixels = new Uint8Array(width * height)
  const contact = new Uint8Array(pixels.length)
  const offsets = new Float32Array(pixels.length * 2)
  const stepX = spanX / width, stepY = spanY / height
  // This falloff is wider than the largest shift. The sample moves steadily
  // into the room as the receiver moves away from the wall.
  const insetFalloff = .4
  for (const [i, {p, next, tx, ty, length}] of edges.entries()) {
    const x0 = Math.max(0, Math.floor((Math.min(p.x, next.x) - insetFalloff - minX) / stepX))
    const x1 = Math.min(width, Math.ceil((Math.max(p.x, next.x) + insetFalloff - minX) / stepX))
    const y0 = Math.max(0, Math.floor((Math.min(p.y, next.y) - insetFalloff - minY) / stepY))
    const y1 = Math.min(height, Math.ceil((Math.max(p.y, next.y) + insetFalloff - minY) / stepY))
    for (let row = y0; row < y1; row++) for (let col = x0; col < x1; col++) {
      const dx = minX + (col + .5) * stepX - p.x, dy = minY + (row + .5) * stepY - p.y
      const index = row * width + col
      const signed = (tx * dy - ty * dx) * winding
      const behind = Math.max(0, -signed)
      const projection = dx * tx + dy * ty
      const along = Math.max(0, Math.min(length, projection))
      const hx = dx - along * tx, hy = dy - along * ty
      const distance = Math.hypot(hx, hy)
      if (distance < insetFalloff) {
        const tip = projection < 0 && projecting[i] || projection > length && projecting[(i + 1) % edges.length]
        const useTip = tip && signed >= 0 && distance > 1e-5
        const weight = (1 - distance / insetFalloff) ** 2
        offsets[2 * index] += (useTip ? hx / distance : -ty * winding) * weight
        offsets[2 * index + 1] += (useTip ? hy / distance : tx * winding) * weight
      }
      if (distance >= radius) continue
      let shade = .34 * smooth(1 - distance / radius) * smooth(Math.max(0, 1 - behind / (.3 * radius)))
      // More of the room is visible around a projecting tip. Retain partial
      // contact there while the two wall contributions taper at their ends.
      contact[index] = Math.max(contact[index], Math.round(255 * shade * .6))
      if (projecting[i]) shade *= smooth(Math.min(1, along / radius))
      if (projecting[(i + 1) % edges.length]) shade *= smooth(Math.min(1, (length - along) / radius))
      pixels[index] += Math.round((255 - pixels[index]) * shade)
    }
  }
  const data = new Uint8Array(4 * pixels.length)
  for (let i = 0; i < pixels.length; i++) {
    const x = offsets[2 * i], y = offsets[2 * i + 1]
    const scale = 127 / Math.max(1, Math.hypot(x, y))
    data[4 * i] = Math.max(pixels[i], contact[i])
    data[4 * i + 1] = Math.round(128 + x * scale)
    data[4 * i + 2] = Math.round(128 + y * scale)
    data[4 * i + 3] = 255
  }
  const texture = new DataTexture(data, width, height, RGBAFormat)
  texture.name = 'Room ceiling shading'
  texture.minFilter = texture.magFilter = LinearFilter
  texture.repeat.set(1 / spanX, 1 / spanY)
  texture.offset.set(-minX / spanX, -minY / spanY)
  texture.needsUpdate = true
  return texture
}

type Finish = Partial<Pick<Material, 'onBeforeCompile' | 'customProgramCacheKey'>>

export function withCeilingShading(finish: Finish, strength: RoomWallShading): Finish {
  return {
    customProgramCacheKey() { return (finish.customProgramCacheKey?.call(this) ?? 'standard') + ':room-ceiling-mask' },
    onBeforeCompile(shader, renderer) {
      finish.onBeforeCompile?.call(this, shader, renderer)
      shader.uniforms.hdRoomMaskStrength = strength
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_LIGHTMAP
          vLightMapUv = (lightMapTransform * vec3((modelMatrix * vec4(transformed, 1.0)).xz, 1.0)).xy;
        #endif`)
      // The standard material fetches our lightmap once. Its additive intensity
      // is zero because this map attenuates diffuse light.
      shader.fragmentShader = 'uniform float hdRoomMaskStrength;\n' + shader.fragmentShader.replace(
        '#include <aomap_fragment>', `#include <aomap_fragment>
          #if defined(USE_LIGHTMAP) && defined(RE_IndirectDiffuse)
            float ceilingShade = hdRoomMaskStrength * lightMapTexel.r;
            reflectedLight.indirectDiffuse *= 1.0 - ceilingShade;
            reflectedLight.directDiffuse *= 1.0 - 0.5 * ceilingShade;
          #endif`)
    },
  }
}
