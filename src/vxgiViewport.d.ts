import type { Camera, Scene } from 'three'

export function openVxgiViewport(
  source: Scene,
  canvas: HTMLCanvasElement,
  cancelled: () => boolean,
  onError: (message: string) => void,
  roomLightShadowsEnabled?: () => boolean,
  live?: boolean,
): Promise<{
  dispose(): void
  render(view: Camera, width: number, height: number, exposure: number, force: boolean, aoStrength?: number, selection?: Scene, adaptExposure?: boolean, transforming?: boolean): Promise<{
    rebuilt: boolean
    relit: boolean
    objectMoved?: boolean
  } | undefined>
} | undefined>
