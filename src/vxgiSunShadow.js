import { float, Fn, interleavedGradientNoise, ivec2, Loop, normalWorldGeometry, reference, renderGroup,
  screenCoordinate, texture, textureLoad, vec2, vec4, vogelDiskSample } from 'three-vxgi/tsl'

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
  const radius = reference('radius', 'float', shadow).setGroup(renderGroup).mul(texel).mul(1.35).toConst()
  const limit = scale.abs().mul(.005)
  const depthAt = tap => shadowCoord.z.add(slope.dot(tap.sub(shadowCoord.xy)).clamp(limit.negate(), limit))
    .sub(scale.mul(.0015))
  const angle = interleavedGradientNoise(screenCoordinate.xy).mul(2 * Math.PI).toConst()
  const centrePixel = shadowCoord.xy.mul(size).floor().clamp(vec2(0), size.sub(1)).toConst()
  const centreUv = centrePixel.add(.5).mul(texel)
  const centreSample = textureLoad(depthTexture, ivec2(centrePixel))
  const centreDepth = (depthTexture.isArrayTexture ? centreSample.depth(depthLayer) : centreSample).r
  const blockerDistance = depthAt(centreUv).sub(centreDepth).div(scale).toConst()
  // The shadow should stay sharp where a blocker nearly touches the receiver.
  // A wide filter otherwise brightens those contacts with neighbouring texels.
  const texelSpan = span.abs().mul(texel)
  const worldTexel = texelSpan.x.max(texelSpan.y)
  const contact = blockerDistance.greaterThan(0).select(
    blockerDistance.smoothstep(worldTexel.mul(2), worldTexel.mul(9)), 1)
  const lit = float(0).toVar()
  Loop(5, ({ i }) => {
    const uv = shadowCoord.xy.add(vogelDiskSample(i, 5, angle).mul(radius))
    // Compare at the texel centre so hardware filtering does not reuse the
    // receiver depth for another sample on the slope.
    const tap = uv.mul(size).floor().clamp(vec2(0), size.sub(1)).add(.5).mul(texel).toConst()
    const shadowDepth = texture(depthTexture, tap)
    lit.addAssign((depthTexture.isArrayTexture ? shadowDepth.depth(depthLayer) : shadowDepth).compare(depthAt(tap)))
  })
  return lit.div(5).mul(contact)
})
