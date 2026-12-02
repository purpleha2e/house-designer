import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLoader, useThree } from '@react-three/fiber'
import { CubeUVReflectionMapping, DataTexture, FileLoader, HalfFloatType, LinearFilter, LinearSRGBColorSpace, Loader, RGBAFormat } from 'three'
import skySize from '../assets/environments/skyEnvironment.json'
import studioSize from '../assets/environments/roomEnvironment.json'
import { prepareTextureUpload } from '../textureUpload'

import { PbrEnvironmentContext } from '../pbrEnvironmentContext'
import type {Texture} from 'three'
import {DaylightEnvironment} from './DaylightEnvironment'
import type {DaylightSkyMode} from '../daylightSky'

const studioUrl = new URL('../assets/environments/roomEnvironment.bin.gz', import.meta.url).href
const skyUrl = new URL('../assets/environments/skyEnvironment.bin.gz', import.meta.url).href

class EnvironmentLoader extends Loader<ArrayBuffer> {
  load(url: string, onLoad: (data: ArrayBuffer) => void, onProgress?: (event: ProgressEvent) => void, onError?: (error: unknown) => void) {
    new FileLoader(this.manager).setResponseType('arraybuffer').load(url,data=>{
      const buffer=data as ArrayBuffer,header=new Uint8Array(buffer,0,Math.min(2,buffer.byteLength))
      // Static hosts may apply Content-Encoding for .gz files themselves.
      const decoded=header[0]===0x1f&&header[1]===0x8b
        ?new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
        :Promise.resolve(buffer)
      void decoded.then(bytes=>{
        const { width, height } = url === studioUrl ? studioSize : skySize
        if(bytes.byteLength!==width*height*4*2)throw new Error('Invalid reflection environment asset')
        onLoad(bytes)
      }).catch(onError)
    },onProgress,onError)
  }
}

export function PbrEnvironmentProvider({ children, intensity, disabled = false, studio = false, onReady,daylightSky }: {
  children: ReactNode; intensity: number; disabled?: boolean; studio?: boolean; onReady?: () => void;daylightSky?:{enabled:boolean;mode:DaylightSkyMode;strength?:number;background:boolean}
}) {
  const [fallback, setFallback] = useState<Texture | null>(null),[dayMap,setDayMap]=useState<Texture|null>(null)
  const map=daylightSky?.enabled?dayMap??fallback:fallback
  const loaded = useCallback((texture: Texture | null) => { setFallback(texture); if (texture) onReady?.() }, [onReady])
  const loadedDay=useCallback((texture:Texture|null)=>setDayMap(texture),[])
  const value = useMemo(() => ({ intensity: disabled ? 0 : intensity, map: disabled ? null : map }), [disabled, intensity, map])
  // Keep this provider and its children mounted while the loader suspends.
  // Switching wrapper components here would rebuild every mesh and reset controls.
  return <PbrEnvironmentContext.Provider value={value}>
    {children}
    <Suspense fallback={null}>{!disabled && <LoadedPbrEnvironment studio={studio} onLoaded={loaded} />}</Suspense>
    <Suspense fallback={null}>{!disabled&&daylightSky&&<LoadedDaylightEnvironments onLoaded={loadedDay} enabled={daylightSky.enabled} mode={daylightSky.mode} strength={daylightSky.strength} background={daylightSky.background}/>}</Suspense>
  </PbrEnvironmentContext.Provider>
}
function LoadedDaylightEnvironments(props:{onLoaded:(texture:Texture|null)=>void;enabled:boolean;mode:DaylightSkyMode;strength?:number;background:boolean}){
  const bytes=useLoader(EnvironmentLoader,[
    new URL('../assets/environments/daylight-clear.bin.gz',import.meta.url).href,
    new URL('../assets/environments/daylight-overcast.bin.gz',import.meta.url).href,
    new URL('../assets/environments/daylight-ground.bin.gz',import.meta.url).href,
  ])
  const sources=useMemo(()=>({clear:new Uint16Array(bytes[0]),overcast:new Uint16Array(bytes[1]),ground:new Uint16Array(bytes[2])}),[bytes])
  return <DaylightEnvironment {...props} sources={sources}/>
}
function LoadedPbrEnvironment({ studio, onLoaded }: { studio: boolean; onLoaded: (texture: DataTexture | null) => void }) {
  const { gl, invalidate, scene } = useThree()
  const bytes = useLoader(EnvironmentLoader, studio ? studioUrl : skyUrl)
  const resources = useMemo(() => {
    // Both maps are baked offline. In lighting previews the sky fallback gives
    // way to daylight and captured room reflections as they become available.
    const { width, height } = studio ? studioSize : skySize
    const texture = new DataTexture(new Uint16Array(bytes), width, height, RGBAFormat, HalfFloatType)
    texture.mapping = CubeUVReflectionMapping; texture.colorSpace = LinearSRGBColorSpace
    texture.minFilter = texture.magFilter = LinearFilter; texture.generateMipmaps = false
    texture.flipY = false; texture.needsUpdate = true
    return texture
  }, [bytes, studio])
  useEffect(() => {
    let cancelled = false
    // eslint-disable-next-line react-hooks/immutability -- Three.js scene state is renderer-owned.
    scene.environment = null
    void prepareTextureUpload(gl, resources, () => cancelled).then(ready => {
      if (!cancelled && ready) { onLoaded(resources); invalidate() }
    })
    return () => { cancelled = true; onLoaded(null) }
  }, [gl, resources, invalidate, onLoaded, scene])
  useEffect(() => () => resources.dispose(), [resources])
  return null
}
