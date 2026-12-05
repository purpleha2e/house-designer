import type { Material } from 'three'

type Finish = Partial<Pick<Material, 'onBeforeCompile' | 'customProgramCacheKey'>>
export type RoomWallShading = { value: number }

// Shared by Design and the daylight preview. A surface can lose direct sun
// through its orientation, a cast shadow, or both at a soft shadow edge.
export const facadeShadeGLSL = /* glsl */ `
  float facadeSun = smoothstep(0.0, 0.35, dot(nonPerturbedNormal, directionalLights[0].direction));
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow caster = directionalLightShadows[0];
    if (receiveShadow) facadeSun *= getShadow(directionalShadowMap[0], caster.shadowMapSize,
      caster.shadowIntensity, caster.shadowBias, caster.shadowRadius, vDirectionalShadowCoord[0]);
  #endif
  float facadeShade = 1.0 - facadeSun;`

export function withRoomWallShading(finish: Finish, strength?: RoomWallShading | null): Finish {
  if (!strength) return finish
  return {
    customProgramCacheKey() { return (finish.customProgramCacheKey?.call(this) ?? 'standard') + ':room-wall-mask-v3' },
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
            ${facadeShadeGLSL}
            reflectedLight.indirectDiffuse *= 1.0 + 0.65 * vRoomMaskUv.z * facadeShade;
          #endif
        `)
    },
  }
}
