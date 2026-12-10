type RayPreviewLamp = import('./components/IndirectLighting').IndirectLocalLight

declare module '@habreno/ray-preview' {
  import type { Camera, Material, Mesh, Scene } from 'three'
  export type RayInput = { azimuth: number; elevation: number; sunPower: number; sunColor: number; sky: number[]; lamps: RayPreviewLamp[] }
  export type RayDriver = {
    syncScene(source: Scene, camera: Camera, input: RayInput): Promise<void>
    draw(camera: Camera, w: number, h: number, exposure: number, input: RayInput, selection?: Scene, adaptExposure?: boolean): boolean
    dispose(): void
  }
  export function createRayPreview(canvas: HTMLCanvasElement, policy: {
    original(material: Material): Material
    cameraHidden(material: Material): boolean
    glazing(material: Material): boolean
    blocker(mesh: Mesh): boolean
    include(mesh: Mesh): boolean
    weights: string
  }, status: { stage: string; builds: number; transformUpdates: number; lightUpdates: number; samples: number },
  fail: (reason: string) => void): Promise<RayDriver>
}
