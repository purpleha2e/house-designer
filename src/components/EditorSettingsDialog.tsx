import { useEffect, useRef, useState } from 'react'
import { defaultEditorSettings, useEditorSettings, type EditorSettings } from '../editorSettings'
import type { SurfaceMaterialProduct } from '../types'
import { MaterialChoice } from './MaterialChoice'
import { importSkybox, listSkyboxes, sunriseSkyId, sunriseSkyName } from '../skyboxLibrary'
import './EditorSettingsDialog.css'

const finishes = [
  ['groundMaterialId', 'Outdoor ground', 'Dirt'],
  ['groundFloorMaterialId', 'Ground floor', 'Concrete flooring'],
  ['upperFloorMaterialId', 'First floor and above', 'Floorboards'],
] as const

export function EditorSettingsDialog({ materials, onSave, onClose }: {
  materials: SurfaceMaterialProduct[]; onSave: (settings: EditorSettings) => void; onClose: () => void
}) {
  const settings = useEditorSettings()
  const [draft, setDraft] = useState(settings)
  const [library, setLibrary] = useState<{ id: string; name: string }[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { listSkyboxes().then(setLibrary).catch(() => setError('The local skybox library is unavailable.')) }, [])
  async function addSky(files: File[]) {
    if (!files.length) return
    setLoading(true)
    setError('')
    try {
      const sky = await importSkybox(files)
      setLibrary(current => [...current, sky])
      setDraft(current => ({ ...current, skyboxId: sky.id, backgroundColor: null }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not read the skybox images.')
    } finally { setLoading(false) }
  }
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} className="editor-settings-dialog" aria-labelledby="editor-settings-title"
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}>
    <header><h2 id="editor-settings-title">Settings</h2><button type="button" aria-label="Close settings" onClick={onClose}>×</button></header>
    <section><h3>Measurements</h3>
      <label>Plan units<select value={draft.units} onChange={e => setDraft({ ...draft, units: e.target.value === 'imperial' ? 'imperial' : 'metric' })}>
        <option value="metric">Metric (metres)</option><option value="imperial">Imperial (feet)</option>
      </select></label>
    </section>
    <section><h3>Default materials</h3>
      {finishes.map(([key, label, name]) => <div className="editor-settings-row" key={key}><span>{label}</span>
        <MaterialChoice label={label} materials={materials} value={draft[key]} original={{ materialId: defaultEditorSettings[key], label: name }}
          onChange={id => setDraft({ ...draft, [key]: id || defaultEditorSettings[key] })} />
      </div>)}
    </section>
    <section><h3>3D background</h3>
      <label>Background<select disabled={loading} value={draft.skyboxId ? 'texture' : draft.backgroundColor ? 'colour' : 'sky'} onChange={e =>
        setDraft({ ...draft, skyboxId: e.target.value === 'texture' ? sunriseSkyId : undefined,
          backgroundColor: e.target.value === 'colour' ? '#dae2ec' : null })}>
        <option value="sky">Scene default</option><option value="colour">Solid colour</option><option value="texture">HDR panorama or cubemap</option>
      </select></label>
      {draft.skyboxId && <>
        <label>Skybox<select disabled={loading} value={draft.skyboxId} onChange={e => setDraft({ ...draft, skyboxId: e.target.value })}>
          <option value={sunriseSkyId}>{sunriseSkyName}</option>
          {library.map(sky => <option key={sky.id} value={sky.id}>{sky.name}</option>)}
        </select></label>
        <label>Import skybox<input type="file" multiple disabled={loading} accept=".hdr,.exr,.png,.jpg,.jpeg,.webp" onChange={e => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          void addSky(files)
        }} /></label>
        <small>Choose a 2:1 HDR or EXR panorama, or six square images named px, nx, py, ny, pz and nz.</small>
        {loading && <p role="status">Reading skybox…</p>}
        {error && <p role="alert">{error}</p>}
      </>}
      {draft.backgroundColor && <label>Sky colour<input type="color" value={draft.backgroundColor}
        onChange={e => setDraft({ ...draft, backgroundColor: e.target.value })} /></label>}
    </section>
    <footer><button type="button" disabled={loading} onClick={() => setDraft(defaultEditorSettings)}>Restore defaults</button>
      <button type="button" onClick={onClose}>Cancel</button>
      <button type="button" disabled={loading} onClick={() => onSave(draft)}>Save settings</button></footer>
  </dialog>
}
