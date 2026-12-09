import { cubeTexture, float, Fn, interleavedGradientNoise, Loop, reference, screenCoordinate,
  texture, uniform, vec3, vogelDiskSample } from 'three-vxgi/tsl'

// Estimate blocker distance in the light's shadow map, then size the filter
// from the source aperture and the gap between blocker and receiver (PCSS).
export function setLiveShadowFilter(light) {
  const radius = uniform(.03)
  light.shadow.filterNode = Fn(({ depthTexture, shadowCoord, bd3D, distance, shadow }) => {
    const camera = shadow.camera
    const near = reference('near', 'float', camera), far = reference('far', 'float', camera)
    const texel = float(1).div(shadow.mapSize.x)
    const angle = interleavedGradientNoise(screenCoordinate.xy).mul(2 * Math.PI)
    const linearize = z => near.mul(far).div(far.sub(z.mul(far.sub(near))).max(.0001))
    let receiver, sourceExtent, readDepth, compare
    if (light.isPointLight) {
      receiver = distance
      sourceExtent = radius
      const axis = bd3D.y.abs().lessThan(.95).select(vec3(0,1,0), vec3(1,0,0))
      const tangent = bd3D.cross(axis).normalize(), bitangent = bd3D.cross(tangent)
      readDepth = offset => {
        const direction = bd3D.add(tangent.mul(offset.x)).add(bitangent.mul(offset.y)).normalize().toConst()
        const dominant = direction.abs()
        return linearize(cubeTexture(depthTexture, direction).r)
          .div(dominant.x.max(dominant.y).max(dominant.z))
      }
      compare = offset => readDepth(offset).greaterThanEqual(receiver.sub(.003)).select(1, 0)
    } else {
      const sun = light.isDirectionalLight
      receiver = sun ? near.add(shadowCoord.z.mul(far.sub(near))) : linearize(shadowCoord.z)
      sourceExtent = sun ? float(.00465 / (camera.right - camera.left)) :
        radius.div(reference('angle', 'float', light).tan().mul(2))
      readDepth = offset => {
        const z = texture(depthTexture, shadowCoord.xy.add(offset)).r
        return sun ? near.add(z.mul(far.sub(near))) : linearize(z)
      }
      compare = offset => readDepth(offset).greaterThanEqual(receiver.sub(.0005)).select(1, 0)
    }
    const searchRadius = (light.isDirectionalLight ? sourceExtent.mul(4) :
      sourceExtent.div(receiver.max(.1))).clamp(texel, .045)
    const blockers = float(0).toVar(), depthSum = float(0).toVar()
    Loop(4, ({ i }) => {
      const z = readDepth(vogelDiskSample(i, 4, angle).mul(searchRadius)).toConst()
      const hit = z.lessThan(receiver.sub(.005)).select(1, 0)
      blockers.addAssign(hit)
      depthSum.addAssign(z.mul(hit))
    })
    const blocker = blockers.greaterThan(0).select(depthSum.div(blockers.max(1)), receiver).max(.05)
    let width = sourceExtent.mul(receiver.sub(blocker).max(0))
    if (!light.isDirectionalLight) width = width.div(blocker.mul(receiver).max(.001))
    const filter = width.clamp(texel.mul(.6), .055)
    const lit = float(0).toVar()
    Loop(6, ({ i }) => { lit.addAssign(compare(vogelDiskSample(i, 6, angle).mul(filter))) })
    return lit.div(6)
  })
  return radius
}
