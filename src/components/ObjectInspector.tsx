import { useCallback, useState, type ReactNode } from 'react'
import { canMountObjectOnWall } from '../modelPlacement'
import type { ModelDefinition } from '../models/modelLibrary'
import { getModelTypeLabel, isOpeningModel } from '../models/modelLibrarySections'
import { ObjectPreview, type ObjectPreviewGeometry } from './ObjectPreview'

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })

function dimension(metres: number | undefined) {
  return metres !== undefined && Number.isFinite(metres) && metres > 0 ? `${number.format(metres * 1000)} mm` : '—'
}

function placement(model: ModelDefinition) {
  if (model.roofMount) return 'Roof'
  if (isOpeningModel(model)) return 'Wall opening'
  if (model.placement === 'wall-mounted') return 'Wall'
  if (model.placement === 'ceiling-mounted') return 'Ceiling'
  if (canMountObjectOnWall(model)) return 'Floor or wall'
  return 'Floor'
}

export function ObjectInspector({ model, folder, modelAssetVersion, onThumbnail, children }: {
  model: ModelDefinition
  folder: string
  modelAssetVersion: number
  onThumbnail?: (image: string) => void
  children: ReactNode
}) {
  const previewKey = `${model.id}:${modelAssetVersion}`
  const [report, setReport] = useState<{ key: string; geometry: ObjectPreviewGeometry | null }>()
  const onGeometry = useCallback((geometry: ObjectPreviewGeometry | null) => setReport({ key: previewKey, geometry }), [previewKey])
  const geometry = report?.key === previewKey ? report.geometry : undefined
  const sizes = !model.sourceUrl || model.normalizeToDimensions ? model : geometry
  const pending = geometry === undefined ? 'Loading…' : '—'
  const details = model.catalogueDetails
  const productUrl = details?.productUrl?.trim()
  const hasProductLink = typeof productUrl === 'string' && /^https?:\/\//i.test(productUrl) && URL.canParse(productUrl)
  const tags = Array.isArray(model.tags) ? model.tags.filter(tag => typeof tag === 'string' && tag.trim()) : []
  const slots = model.materialRegions
  const type = getModelTypeLabel(model)

  return <div className="object-browser-detail-layout">
    <div className="object-browser-viewer">
      <div><h3>{model.name}</h3><p>{type}</p></div>
      <ObjectPreview model={model} modelAssetVersion={modelAssetVersion} onThumbnail={onThumbnail} onGeometry={onGeometry} />
      <p>Drag to orbit and scroll to zoom.</p>
      {children}
    </div>
    <section className="object-browser-details" aria-label="Object details">
      <h3>Object details</h3>
      <dl>
        <dt>Folder</dt><dd>{folder.replaceAll('/', ' / ')}</dd>
        <dt>Placement</dt><dd>{placement(model)}</dd>
        <dt>Width</dt><dd>{sizes ? dimension(sizes.width) : pending}</dd>
        <dt>Height</dt><dd>{sizes ? dimension(sizes.height) : pending}</dd>
        <dt>Depth</dt><dd>{sizes ? dimension(sizes.depth) : pending}</dd>
        {model.openingWidth !== undefined && <><dt>Opening width</dt><dd>{dimension(model.openingWidth)}</dd></>}
        {model.doorLeafCount !== undefined && <><dt>Door leaves</dt><dd>{model.doorLeafCount}</dd></>}
        <dt>Materials</dt><dd>{geometry ? number.format(geometry.materials) : pending}</dd>
        <dt>Faces (triangles)</dt><dd>{geometry ? number.format(geometry.triangles) : pending}</dd>
        {model.category && model.category !== type && <><dt>Category</dt><dd>{model.category}</dd></>}
        {details?.manufacturer && <><dt>Manufacturer</dt><dd>{details.manufacturer}</dd></>}
        {details?.brand && <><dt>Brand</dt><dd>{details.brand}</dd></>}
        {details?.sku && <><dt>SKU</dt><dd>{details.sku}</dd></>}
        {hasProductLink && <><dt>Product</dt><dd><a href={productUrl} target="_blank" rel="noreferrer">Product page</a></dd></>}
        {tags.length > 0 && <><dt>Tags</dt><dd>{tags.join(', ')}</dd></>}
      </dl>
      {geometry && geometry.materialNames.length > 0 && <details>
        <summary>Material names</summary>
        <ul>{geometry.materialNames.map(name => <li key={name}>{name}</li>)}</ul>
      </details>}
      {slots && slots.length > 0 && <details>
        <summary>Editable material slots ({slots.length})</summary>
        <ul>{slots.map(slot => <li key={slot.id}>{slot.label}</li>)}</ul>
      </details>}
    </section>
  </div>
}
