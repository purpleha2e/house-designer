import { useState, type FormEvent } from 'react'
import { portalRequest } from '../assetPortalClient'
import { CatalogueSelect } from './CatalogueSelect'
import { createPublicMaterialUpload, getPublicMaterialChoices, getPublicMaterialDetails, matchPublicMaterialDetails,
  type PublicMaterialDetails } from '../materials/materialTransfer'
import { materialCategoryLabel } from '../materials/materialCatalogueMetadata'
import type { SurfaceMaterialProduct } from '../types'

export function MaterialCatalogueFields({ details, choices, onChange, disabled }: {
  details: PublicMaterialDetails; choices: ReturnType<typeof getPublicMaterialChoices>;
  onChange: (changes: Partial<PublicMaterialDetails>) => void; disabled: boolean
}) {
  return <>
    <CatalogueSelect label="Brand" options={choices.brand} value={details.brand} onChange={brand => onChange({ brand })} disabled={disabled} maxLength={100} />
    <CatalogueSelect label="Collection" options={choices.collection} value={details.collection} emptyLabel="No collection"
      onChange={collection => onChange({ collection })} disabled={disabled} maxLength={100} />
    <CatalogueSelect label="Category" options={choices.category} value={details.category} onChange={category => onChange({ category })} disabled={disabled} maxLength={100} />
  </>
}

export function MaterialPublication({ token, material, materials, busy, onBusyChange, onPublished, onCancel, folder }: {
  token: string
  material: SurfaceMaterialProduct; busy: boolean; onBusyChange: (busy: boolean) => void
  materials: SurfaceMaterialProduct[]
  onPublished: () => Promise<void>; onCancel: () => void
  folder: string
}) {
  const initial = { ...getPublicMaterialDetails(material), category: materialCategoryLabel(material) }
  const [details, setDetails] = useState(() => matchPublicMaterialDetails(initial, getPublicMaterialChoices(materials, initial, initial.brand)))
  const choices = getPublicMaterialChoices(materials, initial, details.brand)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    onBusyChange(true)
    setError('')
    try {
      const body = await createPublicMaterialUpload(material, matchPublicMaterialDetails(details, choices))
      body.set('catalogueFolder', folder)
      await portalRequest('/api/portal/materials/publish', { method: 'POST', token, body })
      await onPublished()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not publish the material.') }
    finally { onBusyChange(false) }
  }

  return <form className="material-publication" aria-label="Publish material" onSubmit={event => void submit(event)}>
    <h2>Publish a new material</h2>
    <div className="material-folder-location"><strong>Publish to</strong><span>Catalogue{folder ? ` / ${folder.replaceAll('/', ' / ')}` : ''}</span></div>
    <label>Name<input value={details.name} disabled={busy} maxLength={100} required onChange={event => {
      const name = event.currentTarget.value
      setDetails(value => ({ ...value, name }))
    }} /></label>
    <MaterialCatalogueFields details={details} choices={choices} disabled={busy}
      onChange={changes => setDetails(value => ({ ...value, ...changes }))} />
    <button type="submit" disabled={busy}>{busy ? 'Publishing…' : 'Publish new material'}</button>
    {error && <p role="alert">{error}</p>}
    <button type="button" disabled={busy} onClick={onCancel}>Cancel publishing</button>
  </form>
}
