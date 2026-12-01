import type { MaterialVideoClip } from '../types.ts'

export const VIDEO_MATERIAL_MAX_MIB = 15
const maxBytes = VIDEO_MATERIAL_MAX_MIB * 1024 * 1024
const verified = new WeakMap<object, string>()

export function validateMaterialVideoClip(clip: MaterialVideoClip) {
  if (!clip || typeof clip.name !== 'string' || !clip.name.trim() || clip.name.length > 255 ||
    typeof clip.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(clip.sha256) || typeof clip.dataUrl !== 'string') {
    throw new Error('Invalid video material.')
  }
  if (verified.get(clip) === clip.dataUrl) return
  const comma = clip.dataUrl.indexOf(',')
  const header = clip.dataUrl.slice(0, comma)
  const encoded = clip.dataUrl.slice(comma + 1)
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0
  if ((header !== 'data:video/mp4;base64' && header !== 'data:video/webm;base64') ||
    encoded.length * .75 - padding > maxBytes || encoded.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new Error(`Video materials need an embedded MP4 or WebM clip up to ${VIDEO_MATERIAL_MAX_MIB} MB.`)
  }
  verified.set(clip, clip.dataUrl)
}

function checkBrowserPlayback(blob: Blob) {
  return new Promise<void>((resolve, reject) => {
    const video = document.createElement('video')
    const url = URL.createObjectURL(blob)
    function finish(error?: string) {
      window.clearTimeout(timeout)
      video.onloadeddata = video.onerror = null
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      if (error) reject(new Error(error))
      else resolve()
    }
    const timeout = window.setTimeout(() => finish('Could not read the video. Try a short H.264 MP4 or WebM clip.'), 12000)
    video.preload = 'auto'
    video.onloadeddata = () => finish(video.videoWidth && video.videoHeight && video.duration > 0
      ? undefined : 'Choose a clip with a video track.')
    video.onerror = () => finish('This browser could not play the clip. Try an H.264 MP4 or WebM file.')
    video.src = url
  })
}

export async function prepareMaterialVideo(file: File): Promise<MaterialVideoClip> {
  const type = /\.mp4$/i.test(file.name) ? 'video/mp4' : /\.webm$/i.test(file.name) ? 'video/webm' : undefined
  if (!type) throw new Error('Choose an MP4 or WebM clip.')
  if (file.size === 0 || file.size > maxBytes) throw new Error(`Choose a video up to ${VIDEO_MATERIAL_MAX_MIB} MB.`)
  const blob = file.slice(0, file.size, type)
  await checkBrowserPlayback(blob)
  const [dataUrl, sha256] = await Promise.all([
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('Could not read the video file.'))
      reader.readAsDataURL(blob)
    }),
    blob.arrayBuffer().then(bytes => crypto.subtle.digest('SHA-256', bytes))
      .then(digest => [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')),
  ])
  return { name: file.name, dataUrl, sha256 }
}
