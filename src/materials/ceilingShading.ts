import { DataTexture, LinearFilter, RedFormat, type Material } from 'three'
import type { Point } from '../types.ts'
import type { RoomWallShading } from './roomWallShading.ts'

const smooth = (x: number) => x * x * (3 - 2 * x)

/** A small, linearly filtered lightmap in plan coordinates. Only room walls
 * contribute, so triangulation edges, roof cuts and stair openings cast no band. */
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
  const radius = Math.max(.15, Math.min(1.2, Math.abs(twiceArea) / (2 * perimeter)))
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
  const tipFade = projecting.some(Boolean) ? new Uint8Array(pixels.length).fill(255) : null
  const stepX = spanX / width, stepY = spanY / height
  for (const [i, {p, next, tx, ty, length}] of edges.entries()) {
    // Limit the fade to the adjacent wall lengths so a short return can
    // still meet its back wall in a properly shaded recessed corner.
    const tipRadius = Math.min(radius * .8, length, edges[(i + edges.length - 1) % edges.length].length)
    const x0 = Math.max(0, Math.floor((Math.min(p.x, next.x) - radius - minX) / stepX))
    const x1 = Math.min(width, Math.ceil((Math.max(p.x, next.x) + radius - minX) / stepX))
    const y0 = Math.max(0, Math.floor((Math.min(p.y, next.y) - radius - minY) / stepY))
    const y1 = Math.min(height, Math.ceil((Math.max(p.y, next.y) + radius - minY) / stepY))
    for (let row = y0; row < y1; row++) for (let col = x0; col < x1; col++) {
      const dx = minX + (col + .5) * stepX - p.x, dy = minY + (row + .5) * stepY - p.y
      const index = row * width + col
      if (tipFade && projecting[i] && dx * dx + dy * dy < tipRadius * tipRadius) {
        const fade = smooth(Math.hypot(dx, dy) / tipRadius)
        tipFade[index] = Math.min(tipFade[index], Math.round(255 * fade))
      }
      const behind = Math.max(0, -(tx * dy - ty * dx) * winding)
      const along = Math.max(0, Math.min(length, dx * tx + dy * ty))
      const distance = Math.hypot(dx - along * tx, dy - along * ty)
      if (distance >= radius) continue
      let shade = .62 * smooth(1 - distance / radius) * smooth(Math.max(0, 1 - behind / (.3 * radius)))
      if (projecting[i]) shade *= smooth(Math.min(1, along / radius))
      if (projecting[(i + 1) % edges.length]) shade *= smooth(Math.min(1, (length - along) / radius))
      pixels[index] += Math.round((255 - pixels[index]) * shade)
    }
  }
  // Fade the combined lightmap at a projecting tip. An adjacent back wall
  // can reach past a shallow return even when its two incident faces fade.
  if (tipFade) {
    for (let i = 0; i < pixels.length; i++) pixels[i] = Math.round(pixels[i] * tipFade[i] / 255)
  }
  const texture = new DataTexture(pixels, width, height, RedFormat)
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
