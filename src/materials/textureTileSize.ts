import type { SurfaceMaterialPbr } from '../types.ts'

/** Metres spanned by one UV unit, converted to texture repeats on each axis. */
export function getTextureTileRepeat(pbr: SurfaceMaterialPbr, width = 1, height = 1) {
  return {
    repeatX: width * (pbr.repeatX ?? 1) / Math.max(.001, pbr.realWorldWidthMeters ?? 1),
    repeatY: height * (pbr.repeatY ?? 1) / Math.max(.001, pbr.realWorldHeightMeters ?? 1),
  }
}
