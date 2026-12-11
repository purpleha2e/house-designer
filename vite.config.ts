import { defineConfig, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { bundledModelMaterials } from './scripts/bundled-model-materials.mjs'

const useHttps = process.env.VITE_HTTPS === '1'
const localCertDir = resolve(import.meta.dirname, '.local-certs')
const localPfx = resolve(localCertDir, 'localhost.pfx')
const localCert = resolve(localCertDir, 'localhost-cert.pem')
const localKey = resolve(localCertDir, 'localhost-key.pem')
const assetPortalTarget = process.env.ASSET_PORTAL_TARGET ?? 'http://localhost:5174'
const workspaceTarget = process.env.WORKSPACE_TARGET ?? 'http://127.0.0.1:5175'

const serverProxy: Record<string, string | ProxyOptions> = {
  '/api/workspace': {
    target: workspaceTarget,
    configure(proxy) {
      proxy.on('proxyReq', (upstream, incoming) => {
        // Only the local development proxy may assert that a request came
        // from this computer. Ignore a header supplied by the client.
        upstream.removeHeader('X-Habreno-Loopback')
        if (['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(incoming.socket.remoteAddress ?? '')) {
          upstream.setHeader('X-Habreno-Loopback', '1')
        }
      })
    },
  },
  '/api/portal': assetPortalTarget,
  '/manufacturer-assets': assetPortalTarget,
}

const localHttps = useHttps
  ? existsSync(localPfx)
    ? { pfx: readFileSync(localPfx) }
    : { cert: readFileSync(localCert), key: readFileSync(localKey) }
  : undefined

// Refine bounce visibility and guard against invalid lamp values in Three r187.
const vxgiLightTransport = {
  name: 'habreno-vxgi-surface-sampling',
  transform(code: string, id: string) {
    if (/[/\\]three-vxgi[/\\]examples[/\\]jsm[/\\]lighting[/\\]vxgi[/\\]VXGINode\.js$/.test(id)) {
      const samples = 'const rotationNoise = interleavedGradientNoise( screenCoordinate.add( temporalShift ) ).toConst();'
      const elevation = 'const elevationNoise = interleavedGradientNoise( screenCoordinate.add( temporalShift ).add( vec2( 5.588238, 3.14159 ) ) ).toConst();'
      if (!code.includes(samples) || !code.includes(elevation)) throw new Error('Check the VXGI hemisphere sampling')
      return code.replace('import { Fn, NodeUpdateType,', 'import { Fn, fract, NodeUpdateType,')
        .replace(samples, `// Narrow samples expose the correlation between shifted copies of
          // the same screen pattern. Rotate one pattern and vary their phases independently.
          const refined = volume.refineBounceVisibility === true;
          const rotationNoise = ( refined ? fract( interleavedGradientNoise( screenCoordinate ).add( this._frame.mul( 0.61803399 ) ) )
            : interleavedGradientNoise( screenCoordinate.add( temporalShift ) ) ).toConst();`)
        .replace(elevation, `const elevationNoise = ( refined ? fract( interleavedGradientNoise( screenCoordinate.yx ).add( this._frame.mul( 0.75487767 ) ) )
          : interleavedGradientNoise( screenCoordinate.add( temporalShift ).add( vec2( 5.588238, 3.14159 ) ) ) ).toConst();`)
    }
    if (/[/\\]three-vxgi[/\\]examples[/\\]jsm[/\\]lighting[/\\]vxgi[/\\]VXGIConeTracer\.js$/.test(id)) {
      const sample = 'const opacity = opacityNode.sample( uvw ).level( lod ).toConst();'
      if (!code.includes(sample)) throw new Error('Check the VXGI cone sampling before refining bounce visibility')
      return code.replace('float, vec3, vec4, If, Loop, Break,', 'float, uint, vec3, ivec3, uvec3, vec4, If, Loop, Break, Continue,')
        .replace('const opacityNode = volume.opacityNode;', `const opacityNode = volume.opacityNode;
          const refine = volume.refineBounceVisibility === true && radianceNode !== null;`)
        .replace('max( tEnter, voxelSize ).toVar()', 'max( tEnter, refine ? voxelSize.mul( 0.25 ) : voxelSize ).toVar()')
        .replace(sample, `${sample}

          if ( refine ) {
            // Narrow the sampling footprint near geometry so a coarse sample
            // cannot pick up radiance from the other side of a thin wall.
            const nearby = opacity.x.max( opacity.y ).max( opacity.z ).greaterThan( 0.001 );
            If( nearby, () => {
              const finePosition = position.sub( boundsMin ).div( voxelSize ).mul( 2 ).max( 0 ).toConst();
              const sub = uvec3( finePosition ).toConst();
              const cell = ivec3( sub.div( uvec3( 2 ) ) ).toConst();
              const packed = uint( opacityNode.load( cell ).level( 0 ).a.mul( 255 ).round() );
              const bit = sub.x.bitAnd( uint( 1 ) ).add( sub.y.bitAnd( uint( 1 ) ).mul( 2 ) )
                .add( sub.z.bitAnd( uint( 1 ) ).mul( 4 ) );
              If( packed.bitAnd( uint( 1 ).shiftLeft( bit ) ).notEqual( uint( 0 ) ), () => {
                // The voxel stores one emitting face. It still blocks the
                // ray when that face belongs to the other side of the wall.
                const normal = volume.bounceNormalNode.load( cell ).level( 0 ).xyz.mul( 2 ).sub( 1 ).toConst();
                const facing = dot( normal, direction.negate() ).smoothstep( 0, 0.3 ).toConst();
                If( facing.greaterThan( 0 ), () => {
                  // Interpolate along the emitting surface. A single
                  // nearest-voxel lookup prints the grid onto flat receivers.
                  const axes = normal.abs().toConst();
                  const tangent = axes.x.greaterThanEqual( axes.y.max( axes.z ) ).select( vec3( 0, 1, 0 ), vec3( 1, 0, 0 ) );
                  const bitangent = axes.z.greaterThan( axes.x.max( axes.y ) ).select( vec3( 0, 1, 0 ), vec3( 0, 0, 1 ) );
                  const relative = finePosition.mul( 0.5 ).sub( vec3( cell ).add( 0.5 ) ).toConst();
                  const s = dot( relative, tangent ).toConst(), r = dot( relative, bitangent ).toConst();
                  const ds = ivec3( tangent.mul( s.sign() ) ).toConst(), dr = ivec3( bitangent.mul( r.sign() ) ).toConst();
                  const ws = s.abs(), wr = r.abs();
                  const radiance = radianceNode.load( cell ).level( 0 ).mul( ws.oneMinus().mul( wr.oneMinus() ) ).toVar();
                  for ( const [ offset, weight ] of [[ds, ws.mul( wr.oneMinus() )],
                    [dr, wr.mul( ws.oneMinus() )], [ds.add( dr ), ws.mul( wr )]] ) {
                    const neighbour = cell.add( offset ).toConst();
                    const other = volume.bounceNormalNode.load( neighbour ).level( 0 ).xyz.mul( 2 ).sub( 1 );
                    const aligned = dot( normal, other ).smoothstep( 0.85, 0.98 );
                    radiance.addAssign( radianceNode.load( neighbour ).level( 0 ).mul( weight ).mul( aligned ) );
                  }
                  color.addAssign( radiance.rgb.div( max( radiance.a, 0.0001 ) ).mul( facing ) );
                } );
                alpha.assign( 1 );
                Break();
              } );
              // Advance to the next half-voxel boundary. Fixed steps can
              // repeatedly skip the same part of a thin surface at an angle.
              const fraction = fract( finePosition ).toConst();
              const gap = select( direction.greaterThan( 0 ), fraction.oneMinus(), fraction );
              const speed = direction.abs().toConst();
              const steps = select( speed.greaterThan( 0.00001 ), gap.div( speed.max( 0.00001 ) ), vec3( 1e6 ) );
              t.addAssign( steps.x.min( steps.y ).min( steps.z ).mul( 0.5 ).add( 0.0001 ).mul( voxelSize ) );
              Continue();
            } );
            t.addAssign( voxelSize.mul( exp2( lod ) ).mul( stepScale ) );
            Continue();
          }
        `)
    }
    if (/[/\\]three-vxgi[/\\]examples[/\\]jsm[/\\]lighting[/\\]vxgi[/\\]VXGISceneCollector\.js$/.test(id)) {
      const anchor = 'if ( object.isInstancedMesh === true ) {'
      const start = code.indexOf(anchor, code.indexOf('export function collectSceneTriangles'))
      const end = code.indexOf('\n\t} );', start)
      if (start < 0 || end < 0) throw new Error('Check the VXGI triangle ranges before updating finishes')
      return code.slice(0, start) + 'const first = buffer.length;\n\t\t' +
        code.slice(start, end) + '\n\t\toptions.onMeshRange?.( object, first, buffer.length );' + code.slice(end)
    }
    if (!/[/\\]three-vxgi[/\\]examples[/\\]jsm[/\\]lighting[/\\]vxgi[/\\]VXGIVolume\.js$/.test(id)) return
    const accumulation = 'irradiance.addAssign( l2.xyz.mul( attenuation.mul( ndl ).mul( visibility ) ) );'
    const importAnchor = 'getDistanceAttenuation, viewZToPerspectiveDepth'
    if (!code.includes(accumulation) || !code.includes(importAnchor)) {
      throw new Error('The VXGI lamp injection shader changed. Check its handling of non-finite light before removing the guard.')
    }

    // Check the exponent bits so GPU fast math cannot drop the finite check.
    return code.replace('= collectSceneTriangles( scene, {', '= ( this.collectLiveTriangles ?? collectSceneTriangles )( scene, {')
      .replace('if ( count > 0 ) renderer.compute( kernels.voxelize );',
        'if ( this.buildLiveOccupancy ) this.buildLiveOccupancy( renderer, this, kernels ); else if ( count > 0 ) renderer.compute( kernels.voxelize );')
      .replace('_createVoxelizeKernel() {', '_createVoxelizeKernel( offset = 0, count = this._triangleCount ) {')
      .replace('const triangleIndex = instanceIndex;', 'const triangleIndex = offset ? instanceIndex.add( uint( offset ) ) : instanceIndex;')
      .replace('If( triangleIndex.lessThan( triangleCount ),', 'If( instanceIndex.lessThan( uint( count ) ).and( triangleIndex.lessThan( triangleCount ) ),')
      .replace("compute( this._triangleCount ).setName( 'VXGI.Voxelize' )", "compute( count ).setName( 'VXGI.Voxelize' )")
      .replace('this._normalTexture = null;', 'this._normalTexture = null; this.bounceNormalNode = texture3D( this.opacityTexture );')
      .replace("this._normalTexture = this._createTexture( 'VXGI.Normal', UnsignedByteType, false, x, y, z );",
        "this._normalTexture = this._createTexture( 'VXGI.Normal', UnsignedByteType, false, x, y, z ); this.bounceNormalNode.value = this._normalTexture;")
      .replace('vec4( opacityX, opacityY, opacityZ, occupied )',
        'vec4( opacityX, opacityY, opacityZ, this.refineBounceVisibility === true ? float( bits ).div( 255 ) : occupied )')
      .replace('occupied.add( children[ i ].w )',
        'occupied.add( level === 1 && this.refineBounceVisibility === true ? float( countOneBits( uint( children[ i ].w.mul( 255 ).round() ) ) ).div( 8 ) : children[ i ].w )')
      .replace(importAnchor, 'getDistanceAttenuation, floatBitsToUint, viewZToPerspectiveDepth')
      .replace(accumulation, `const lightWeight = attenuation.mul( ndl ).mul( visibility ).toConst();
                        const finiteWeight = type === 0 ? lightWeight : select(
                          floatBitsToUint( lightWeight ).bitAnd( uint( 0x7f800000 ) ).notEqual( uint( 0x7f800000 ) ),
                          lightWeight, 0
                        );
                        irradiance.addAssign( l2.xyz.mul( finiteWeight ) );`)
  },
}

// A non-finite path can poison an otherwise valid pixel for the rest of the
// accumulation. Reject it before interpolation and HDR conversion amplify it.
const finitePathSamples = {
  name: 'finite-path-samples',
  transform(code: string, id: string) {
    if (!id.replaceAll('\\', '/').endsWith('/three-gpu-pathtracer/src/webgpu/nodes/sampling.wgsl.js')) return
    const blend = 'fn weightedAlphaBlend( prevColor: vec4f, newColor: vec4f, weight: f32 ) -> vec4f {'
    if (!code.includes(blend)) throw Error('Review the path sample guard for this tracer version')
    return code.replace(blend, blend + '\n if (any((bitcast<vec4u>(newColor) & vec4u(0x7f800000u)) == vec4u(0x7f800000u))) { return prevColor; }')
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), bundledModelMaterials(resolve(import.meta.dirname, 'src/models/assets')), vxgiLightTransport, finitePathSamples],
  optimizeDeps: {
    include: ['three-vxgi/addons/lighting/vxgi/VXGINode.js', '@habreno/ray-preview > three/webgpu', '@habreno/ray-preview > three-gpu-pathtracer/webgpu',
      '@habreno/ray-preview > three-mesh-bvh/worker', '@habreno/ray-preview > three-mesh-bvh/src/core/MeshBVH.js',
      '@habreno/ray-preview > three/tsl', 'oidn-webgpu'],
    rolldownOptions: { plugins: [vxgiLightTransport, finitePathSamples] },
  },
  build: {
    rolldownOptions: {
      input: { main: resolve(import.meta.dirname, 'index.html'), lightingLab: resolve(import.meta.dirname, 'lighting-lab/index.html') },
    },
  },
  preview: { https: localHttps, proxy: serverProxy },
  server: {
    https: localHttps,
    proxy: serverProxy,
    watch: { ignored: ['**/.tmp-*'] },
  },
})
