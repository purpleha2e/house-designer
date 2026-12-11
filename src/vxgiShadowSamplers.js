// Three binds a sampler for each shadow map and for filterable textures
// accessed only by textureLoad. Fit the device limit by dropping unused
// samplers and reusing equivalent comparison samplers within each group.
export function shareVxgiShadowSamplers(renderer) {
  const backend = renderer.backend
  const maxSamplers = backend.device.limits.maxSamplersPerShaderStage
  const createNodeBuilder = backend.createNodeBuilder.bind(backend)

  backend.createNodeBuilder = (object, renderer) => {
    const builder = createNodeBuilder(object, renderer)
    const buildCode = builder.buildCode.bind(builder)
    builder.buildCode = () => {
      buildCode()
      if (!builder.fragmentShader) return
      const groups = builder.getBindings()
      const fragment = GPUShaderStage.FRAGMENT
      // Three's sampled texture bindings also inherit from Sampler.
      const isFragmentSampler = binding => binding.isSampler && !binding.isSampledTexture && (binding.visibility & fragment)
      const samplerCount = groups.reduce((total, group) => total + group.bindings.filter(isFragmentSampler).length, 0)
      if (samplerCount <= maxSamplers) return

      const samplerDeclaration = /\bvar\s+(\w+)\s*:\s*sampler(?:_comparison)?\s*;/g
      const usedSamplers = new Set(builder.fragmentShader.replace(samplerDeclaration, '').match(/\b\w+_sampler\b/g))
      const aliases = new Map()
      const redundant = new Set()
      const indices = []
      const compactGroups = groups.map((group, groupIndex) => {
        const comparisonSamplers = new Map()
        const kept = []
        const remap = group.bindings.map(binding => {
          const texture = binding.texture
          if (isFragmentSampler(binding) && binding.visibility === fragment) {
            if (!usedSamplers.has(binding.name)) {
              redundant.add(binding.name)
              return null
            }
            if (!texture?.isDepthTexture || texture.compareFunction == null || !binding.textureNode?.isSampleCompare()) {
              return kept.push(binding) - 1
            }
            const key = [texture.compareFunction, texture.minFilter, texture.magFilter,
              texture.wrapS, texture.wrapT, texture.wrapR, texture.anisotropy].join(':')
            const first = comparisonSamplers.get(key)
            if (first) {
              aliases.set(binding.name, first)
              redundant.add(binding.name)
              return null
            }
            comparisonSamplers.set(key, binding.name)
          }
          return kept.push(binding) - 1
        })
        if (kept.length === group.bindings.length) return group
        indices[groupIndex] = remap
        return new group.constructor(group.name, kept)
      })
      if (!redundant.size) return

      let removed = 0
      const reindex = shader => shader.replace(/@binding\(\s*(\d+)\s*\)\s*@group\(\s*(\d+)\s*\)([^\r\n]*)/g,
        (declaration, binding, group, rest) => {
          const index = indices[group]?.[binding]
          if (index === undefined) return declaration
          if (index !== null) return `@binding( ${index} ) @group( ${group} )${rest}`
          const name = /^\s*var\s+(\w+)\s*:\s*sampler(?:_comparison)?\s*;/.exec(rest)?.[1]
          if (redundant.has(name)) removed++
          return ''
        })
      const fragmentShader = reindex(builder.fragmentShader)
      const vertexShader = reindex(builder.vertexShader)
      if (removed !== redundant.size) return
      const aliasNames = aliases.size ? new RegExp(`\\b(?:${[...aliases.keys()].join('|')})\\b`, 'g') : null
      builder.fragmentShader = aliasNames ? fragmentShader.replace(aliasNames, name => aliases.get(name)) : fragmentShader
      builder.vertexShader = vertexShader
      builder.bindGroups = compactGroups
    }
    return builder
  }
}
