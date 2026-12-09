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

// Work around invalid local-light values in Three r187's experimental VXGI.
// One invalid voxel otherwise spreads through the radiance mip chain.
const finiteVxgiLampContributions = {
  name: 'habreno-vxgi-light-transport',
  transform(code: string, id: string) {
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
  plugins: [react(), bundledModelMaterials(resolve(import.meta.dirname, 'src/models/assets')), finiteVxgiLampContributions, finitePathSamples],
  optimizeDeps: {
    include: ['three-vxgi/addons/lighting/vxgi/VXGINode.js', '@habreno/ray-preview > three/webgpu', '@habreno/ray-preview > three-gpu-pathtracer/webgpu',
      '@habreno/ray-preview > three-mesh-bvh/worker', '@habreno/ray-preview > three-mesh-bvh/src/core/MeshBVH.js',
      '@habreno/ray-preview > three/tsl', 'oidn-webgpu'],
    rolldownOptions: { plugins: [finiteVxgiLampContributions, finitePathSamples] },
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
