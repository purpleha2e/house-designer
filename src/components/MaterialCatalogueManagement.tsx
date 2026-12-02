import { useId, useState, type FormEvent } from 'react'
import { normalizeMaterialFolder } from '../materials/materialFolderPath'
import type { MaterialCatalogueChange } from '../materials/materialCatalogueLayout'

type Props = {
  folder: string
  folders: string[]
  busy: boolean
  onBusyChange: (busy: boolean) => void
  onUpdate: (change: MaterialCatalogueChange) => Promise<void>
}

export function MaterialCatalogueManagement({ folder, folders, busy, onBusyChange, onUpdate }: Props) {
  const [operation, setOperation] = useState<'move-folder' | 'delete-folder' | null>(null)
  const [destination, setDestination] = useState('')
  const [error, setError] = useState('')
  const suggestions = useId()

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !operation) return
    onBusyChange(true)
    setError('')
    try {
      await onUpdate(operation === 'move-folder' ? { action: operation, from: folder, to: normalizeMaterialFolder(destination) }
        : { action: operation, path: folder })
      setOperation(null)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update the catalogue.') }
    finally { onBusyChange(false) }
  }

  return <form className="material-catalogue-controls" aria-label="Catalogue folder actions" onSubmit={event => void apply(event)}>
    {!operation ? <>
      <button type="button" disabled={busy} onClick={() => { setOperation('move-folder'); setDestination(folder); setError('') }}>Move or rename folder</button>
      <button type="button" disabled={busy} onClick={() => { setOperation('delete-folder'); setError('') }}>Delete folder</button>
    </> : <>
      {operation === 'move-folder' ? <label>Destination folder path
        <input list={suggestions} disabled={busy} required maxLength={512}
          value={destination} onChange={event => setDestination(event.currentTarget.value)} />
      </label> : <p>Delete this empty folder?</p>}
      <datalist id={suggestions}>{folders.map(path => <option key={path} value={path} />)}</datalist>
      <button type="submit" disabled={busy}>{operation === 'move-folder' ? 'Save catalogue change' : 'Confirm delete folder'}</button>
      <button type="button" disabled={busy} onClick={() => { setOperation(null); setError('') }}>Cancel change</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </form>
}
