import { useId, useState } from 'react'
import { normalizeMaterialFolder } from '../materials/materialFolderPath'
import type { MaterialCatalogueChange } from '../materials/materialCatalogueLayout'
import { EditorDialog } from './EditorDialog'

type Props = {
  folder: string
  folders: string[]
  busy: boolean
  onBusyChange: (busy: boolean) => void
  onUpdate: (change: MaterialCatalogueChange) => Promise<void>
}

export function MaterialCatalogueManagement({ folder, folders, busy, onBusyChange, onUpdate }: Props) {
  const [moving, setMoving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [destination, setDestination] = useState('')
  const [error, setError] = useState('')
  const suggestions = useId()

  async function apply(change: MaterialCatalogueChange) {
    if (busy) return
    onBusyChange(true)
    setError('')
    try {
      await onUpdate(change)
      setMoving(false)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update the catalogue.') }
    finally { onBusyChange(false) }
  }

  return <>
    <form className="material-catalogue-controls" aria-label="Catalogue folder actions" onSubmit={event => {
      event.preventDefault()
      if (moving) void apply({ action: 'move-folder', from: folder, to: normalizeMaterialFolder(destination) })
    }}>
      {moving ? <>
        <label>Destination folder path
          <input list={suggestions} disabled={busy} required maxLength={512}
            value={destination} onChange={event => setDestination(event.currentTarget.value)} />
        </label>
        <datalist id={suggestions}>{folders.map(path => <option key={path} value={path} />)}</datalist>
        <button type="submit" disabled={busy}>Save catalogue change</button>
        <button type="button" disabled={busy} onClick={() => { setMoving(false); setError('') }}>Cancel change</button>
      </> : <>
        <button type="button" disabled={busy} onClick={() => { setMoving(true); setDestination(folder); setError('') }}>Move or rename folder</button>
        <button type="button" disabled={busy} onClick={() => { setConfirmDelete(true); setError('') }}>Delete folder</button>
      </>}
      {error && <p role="alert">{error}</p>}
    </form>
    {confirmDelete && <EditorDialog title={`Delete ${folder.replaceAll('/', ' / ')}?`}
      message="Only empty catalogue folders can be deleted."
      cancelLabel="Cancel" acceptLabel="Delete folder" destructive
      onDecision={decision => {
        setConfirmDelete(false)
        if (decision.action === 'accept') void apply({ action: 'delete-folder', path: folder })
      }} />}
  </>
}
