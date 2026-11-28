import { useState, type FormEvent } from 'react'
import { normalizeObjectFolder } from '../models/objectCatalogue'
import type { getModelUploadChoices } from '../models/modelUpload'
import { ModelUploadFields } from './ModelUploadFields'

export function ObjectUploadForm({ personal, folders, choices, initialFolder, busy, onSubmit, onCancel }: {
  personal: boolean
  folders: string[]
  choices: ReturnType<typeof getModelUploadChoices>
  initialFolder: string
  busy: boolean
  onSubmit: (data: FormData) => Promise<void>
  onCancel: () => void
}) {
  const [metadata, setMetadata] = useState<Record<string, string>>({ productName: '', placement: 'floor' })
  const [folder, setFolder] = useState(initialFolder)
  const [newFolder, setNewFolder] = useState('')
  const [error, setError] = useState('')
  const title = personal ? 'Import model' : 'Upload public model'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    for (const [key, value] of Object.entries(metadata)) data.set(key, value.trim())
    const name = String(data.get('productName') ?? '')
    const path = normalizeObjectFolder(folder === '/' ? newFolder : folder)
    if (!name || (folder === '/' && !path)) {
      setError(!name ? 'Enter a name for the model.' : 'Enter a folder path.')
      return
    }
    data.set('assetKind', 'model')
    if (path) data.set('catalogueFolder', path)
    setError('')
    try { await onSubmit(data) }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not save the model.') }
  }

  return <form className="object-upload-form" aria-label={title} onSubmit={event => void submit(event)}>
    <h3>{title}</h3>
    {personal && <p>Choose a GLB or self-contained glTF file. Models are stored in this browser and included when you save a house that uses them.</p>}
    <fieldset disabled={busy}>
      <div className="portal-form-grid">
        <label>{personal ? 'Folder in My objects' : 'Catalogue folder'}
          <select value={folder} onChange={event => setFolder(event.target.value)}>
            <option value="">Use the object type or category</option>
            {folders.map(path => <option key={path} value={path}>{path.replaceAll('/', ' / ')}</option>)}
            <option value="/">New folder…</option>
          </select>
        </label>
        {folder === '/' && <label>New folder path<input value={newFolder} required maxLength={240}
          placeholder="Kitchen/Cabinets" onChange={event => setNewFolder(event.target.value)} /></label>}
      </div>
      <ModelUploadFields metadata={metadata} setMetadata={setMetadata} choices={choices} personal={personal} />
    </fieldset>
    {error && <p className="object-upload-error" role="alert">{error}</p>}
    <div className="object-browser-actions">
      <button type="submit" className="object-browser-add" disabled={busy}>
        {busy ? (personal ? 'Importing…' : 'Uploading…') : personal ? 'Import to My objects' : 'Publish to catalogue'}
      </button>
      <button type="button" className="model-option-edit" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </form>
}
