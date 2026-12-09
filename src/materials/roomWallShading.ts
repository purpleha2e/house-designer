import type { Material } from 'three'

type Finish = Partial<Pick<Material, 'onBeforeCompile' | 'customProgramCacheKey'>>
export type RoomWallShading = { value: number }

export const ROOM_SURFACE_SHADE_STRENGTH = .40
export const DESIGN_CONTACT_AO_RADIUS = .28
export const DESIGN_CONTACT_AO_STRENGTH = .42

// Give faces turned away from the sun a little more sky fill. Cast shadows
// affect direct light only, so an occluder cannot brighten the same facade.
export const facadeOrientationShadeGLSL = /* glsl */ `
  float facadeOrientationShade = 1.0 - smoothstep(0.0, 0.35, dot(nonPerturbedNormal, directionalLights[0].direction));`

export function withRoomWallShading(finish: Finish, strength?: RoomWallShading | null): Finish {
  if (!strength) return finish
  return {
    customProgramCacheKey() { return (finish.customProgramCacheKey?.call(this) ?? 'standard') + ':room-wall-mask-v4' },
    onBeforeCompile(shader, renderer) {
      finish.onBeforeCompile?.call(this, shader, renderer)
      shader.uniforms.hdRoomMaskStrength = strength
      shader.vertexShader = 'attribute vec3 hdRoomMaskUv; varying vec3 vRoomMaskUv;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoomMaskUv = hdRoomMaskUv;')
      shader.fragmentShader = 'uniform float hdRoomMaskStrength; varying vec3 vRoomMaskUv;\n' +
        shader.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
          // Quartic contours form a rounded rectangle. The blend is continuous
          // across openings and its zero coordinate leaves non-room faces alone.
          vec2 squared = vRoomMaskUv.xy * vRoomMaskUv.xy;
          float wallShade = hdRoomMaskStrength * (1.0 - exp(-dot(squared, squared)));
          reflectedLight.indirectDiffuse *= 1.0 - wallShade;
          reflectedLight.directDiffuse *= 1.0 - 0.5 * wallShade;
          #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
            // Lift the sky-lit side of the building. Geometric normals keep
            // the gain consistent across the brick and its normal-mapped mortar.
            ${facadeOrientationShadeGLSL}
            reflectedLight.indirectDiffuse *= 1.0 + 0.65 * vRoomMaskUv.z * facadeOrientationShade;
          #endif
        `)
    },
  }
}
