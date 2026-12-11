import { float, Fn, normalWorldGeometry, reference, renderGroup, texture, vec2, vec4 } from 'three-vxgi/tsl'

export const sunShadowFilter = Fn(({ depthTexture, depthLayer, shadowCoord, shadow }, builder) => {
  const camera = shadow.camera
  const near = reference('near', 'float', camera).setGroup(renderGroup)
  const far = reference('far', 'float', camera).setGroup(renderGroup)
  const span = vec2(reference('right', 'float', camera).sub(reference('left', 'float', camera)),
    reference('bottom', 'float', camera).sub(reference('top', 'float', camera)))
  const view = reference('matrixWorldInverse', 'mat4', camera).setGroup(renderGroup)
  const normal = view.mul(vec4(normalWorldGeometry, 0)).xyz.toConst()
  const normalZ = normal.z.greaterThanEqual(0).select(normal.z.max(.025), normal.z.min(-.025))
  const depthSign = builder.renderer.reversedDepthBuffer ? -1 : 1
  const scale = far.sub(near).reciprocal().mul(depthSign).toConst()
  // The camera is orthographic. The receiver's geometric plane gives the
  // exact depth change per shadow-map UV, including the flipped texture Y.
  const slope = normal.xy.mul(span).mul(scale).div(normalZ.mul(reference('zoom', 'float', camera))).toConst()
  const size = reference('mapSize', 'vec2', shadow).setGroup(renderGroup)
  const texel = size.reciprocal().toConst()
  // Apply the full plane correction. A shallow sun angle can move the
  // receiver depth by several centimetres between neighbouring texels.
  const depthAt = tap => shadowCoord.z.add(slope.dot(tap.sub(shadowCoord.xy)))
    .sub(scale.mul(.0015))
  const pixel = shadowCoord.xy.mul(size).sub(.5).toConst()
  const nearest = pixel.add(.5).floor().toConst()
  const lit = float(0).toVar()
  const total = float(0).toVar()
  // Let adjacent texels enter and leave the filter with zero weight. The
  // resulting contact shadow stays continuous across shadow-map texel edges.
  for (const y of [-1, 0, 1]) {
    for (const x of [-1, 0, 1]) {
      const sample = nearest.add(vec2(x, y)).toConst()
      const weight = sample.sub(pixel).abs().oneMinus().add(.5).max(0).toConst()
      const w = weight.x.mul(weight.y).toConst()
      const tap = sample.clamp(vec2(0), size.sub(1)).add(.5).mul(texel).toConst()
      const shadowDepth = texture(depthTexture, tap)
      lit.addAssign((depthTexture.isArrayTexture ? shadowDepth.depth(depthLayer) : shadowDepth).compare(depthAt(tap)).mul(w))
      total.addAssign(w)
    }
  }
  return lit.div(total)
})
