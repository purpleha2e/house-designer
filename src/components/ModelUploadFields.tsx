import type { Dispatch, InputHTMLAttributes, SetStateAction } from 'react'
import { openingObjectTypes, type getModelUploadChoices } from '../models/modelUpload'
import { CatalogueSelect } from './CatalogueSelect'

const objectTypes = [
  ['exterior-door', 'Exterior door'], ['interior-door', 'Interior door'], ['patio-door', 'Patio door'],
  ['window', 'Window'], ['stairs', 'Stairs'], ['furniture', 'Furniture'], ['lighting', 'Lighting'],
  ['kitchen', 'Kitchen'], ['appliance', 'Appliance'], ['bathroom', 'Bathroom'], ['decor', 'Decoration'],
  ['structural', 'Structural'], ['other', 'Other'],
] as const

export function ModelUploadFields({ metadata, setMetadata, choices, editing, personal }: {
  metadata: Record<string, string>
  setMetadata: Dispatch<SetStateAction<Record<string, string>>>
  choices: ReturnType<typeof getModelUploadChoices>
  editing?: boolean
  personal?: boolean
}) {
  const setField = (key: string, value: string) => setMetadata(current => ({ ...current, [key]: value }))
  const textField = (key: string, label: string, props: InputHTMLAttributes<HTMLInputElement> = {}) => <label>{label}
    <input name={key} value={metadata[key] ?? ''} onChange={event => setField(key, event.target.value)} {...props} />
  </label>
  const opening = openingObjectTypes.includes(metadata.objectType)

  return <>
    <div className="portal-form-grid">
      {textField('productName', 'Product name', { required: true })}
      {textField('sku', 'SKU')}
      <CatalogueSelect label="Category" name="category" emptyLabel="No category" options={choices.category}
        value={metadata.category ?? ''} onChange={value => setField('category', value)} />
      <CatalogueSelect label="Brand" name="brand" emptyLabel="No brand" options={choices.brand}
        value={metadata.brand ?? ''} onChange={value => setField('brand', value)} />
      <label>Object type
        <select name="objectType" value={metadata.objectType ?? ''} onChange={event => {
          const objectType = event.target.value
          const opening = openingObjectTypes.includes(objectType)
          setMetadata(current => ({
            ...current, objectType, modelBehavior: opening ? objectType : '', placement: opening ? '' : current.placement,
          }))
        }}>
          <option value="">Select object type</option>
          {objectTypes.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      {!metadata.modelBehavior && <label>Placement
        <select name="placement" value={metadata.placement || 'floor'} onChange={event => setField('placement', event.target.value)}>
          <option value="floor">On floor</option>
          <option value="wall-mounted">Wall-mounted</option>
          <option value="ceiling-mounted">Ceiling-mounted</option>
        </select>
      </label>}
      {opening && textField('openingWidth', 'Opening width metres', { inputMode: 'decimal', placeholder: 'Uses model width' })}
      {opening && metadata.objectType !== 'window' && <label>Door leaves in floor plan
        <select name="doorLeafCount" value={metadata.doorLeafCount ?? ''} onChange={event => setField('doorLeafCount', event.target.value)}>
          <option value="">Automatic (from model name/type)</option>
          <option value="1">Single leaf</option>
          <option value="2">Double leaf</option>
        </select>
      </label>}
      {textField('width', 'Width metres', { inputMode: 'decimal', placeholder: 'From model' })}
      {textField('depth', 'Depth metres', { inputMode: 'decimal', placeholder: 'From model' })}
      {textField('height', 'Height metres', { inputMode: 'decimal', placeholder: 'From model' })}
      {textField('tags', 'Tags')}
      {textField('productUrl', 'Product URL')}
    </div>
    <div className="portal-file-grid">
      <label>Model file<input name="model" required={!editing} type="file" accept={personal ? '.glb,.gltf' : '.glb,.gltf,.fbx,.obj'} /></label>
      {!personal && <label>Texture archive<input name="textures" type="file" accept=".zip,image/*,.ktx2" /></label>}
      <label>Preview<input name="preview" type="file" accept="image/*" /></label>
    </div>
  </>
}
