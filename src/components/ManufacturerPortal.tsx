import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { materialVariationMetadataDefaults } from '../materials/proceduralVariation'
import { PortalRequestError, portalRequest, readPortalToken, setPortalToken, type PortalSession } from '../assetPortalClient'
import { addGeneratedModelPreview } from '../models/modelUpload'
import { materialLabelChoices as catalogueLabelChoices } from '../materials/materialCatalogueMetadata'
import { ModelUploadFields } from './ModelUploadFields'

type PortalManufacturer = {
  id: string
  name: string
  slug: string
}

type PortalAssetFile = {
  contentType: string
  fieldName: string
  originalName: string
  size: number
  url: string
}

type PortalAsset = {
  assetKind: 'material' | 'model'
  category: string
  collection: string
  conversion: {
    status: string
    target: string
  }
  createdAt: string
  files: PortalAssetFile[]
  id: string
  inferredDimensions?: {
    depth: number
    height: number
    maxX?: number
    maxZ?: number
    minX?: number
    minZ?: number
    width: number
  } | null
  manufacturer: PortalManufacturer
  metadata: Record<string, string>
  processedFiles?: PortalAssetFile[]
  published?: boolean
  updatedAt: string
}

type PortalAssetGroup = {
  assets: PortalAsset[]
  manufacturer: PortalManufacturer
}

const emptyAssetMetadata = {
  ...materialVariationMetadataDefaults,
  category: '',
  brand: '',
  collection: '',
  baseColor: '#ffffff',
  colourFamily: '',
  depth: '',
  doorLeafCount: '',
  finish: '',
  height: '',
  imageBasedLighting: 'false',
  materialType: '',
  metalness: '0',
  modelBehavior: '',
  objectType: '',
  openingWidth: '',
  placement: '',
  productName: '',
  productUrl: '',
  realWorldHeightMeters: '',
  realWorldWidthMeters: '',
  roughness: '0.7',
  sku: '',
  tags: '',
  width: '',
}

function getAssetFormMetadata(asset: PortalAsset) {
  const legacyModelBehavior = asset.metadata.modelBehavior ?? ''
  const baseColor = asset.metadata.baseColor || asset.metadata.albedoColor || ''

  return {
    ...emptyAssetMetadata,
    ...asset.metadata,
    ...Object.fromEntries(Object.entries(materialVariationMetadataDefaults).map(
      ([key, value]) => [key, asset.metadata[key] || value],
    )),
    baseColor: baseColor || emptyAssetMetadata.baseColor,
    category: asset.category ?? asset.metadata.category ?? '',
    collection: asset.collection ?? asset.metadata.collection ?? '',
    objectType: asset.metadata.objectType || legacyModelBehavior,
  }
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function metadataValue(asset: PortalAsset, key: string) {
  return asset.metadata[key]?.trim() || 'Not set'
}

function parsePositiveNumber(value: string | undefined) {
  const parsedValue = Number.parseFloat(value ?? '')

  return Number.isFinite(parsedValue) && parsedValue > 0 ? parsedValue : undefined
}

function formatDimensionMeters(value: number | undefined) {
  return typeof value === 'number' && Number.isFinite(value)
    ? `${value.toFixed(2)} m`
    : 'Not available'
}

function formatModelDimensions(
  dimensions:
    | {
        depth: number | undefined
        height: number | undefined
        width: number | undefined
      }
    | null
    | undefined,
) {
  if (!dimensions) {
    return 'Not available'
  }

  return `W ${formatDimensionMeters(dimensions.width)} / D ${formatDimensionMeters(
    dimensions.depth,
  )} / H ${formatDimensionMeters(dimensions.height)}`
}

function getModelOriginalDimensions(asset: PortalAsset) {
  return asset.inferredDimensions ?? null
}

function getModelScaledDimensions(asset: PortalAsset) {
  const original = getModelOriginalDimensions(asset)

  return {
    depth: parsePositiveNumber(asset.metadata.depth) ?? original?.depth,
    height: parsePositiveNumber(asset.metadata.height) ?? original?.height,
    width: parsePositiveNumber(asset.metadata.width) ?? original?.width,
  }
}

function isProcessingStatus(status: string) {
  return status === 'queued' || status === 'running'
}

function formatConversionStatus(asset: PortalAsset) {
  if (asset.assetKind === 'model') {
    if (asset.conversion.status === 'pending-tool' || asset.conversion.status === 'original') {
      return 'Original uploaded'
    }
  }

  switch (asset.conversion.status) {
    case 'queued':
      return 'Queued'
    case 'running':
      return 'Processing'
    case 'complete':
      return 'Complete'
    case 'partial':
      return 'Partial'
    case 'failed':
      return 'Failed'
    default:
      return asset.conversion.status
  }
}

function ConversionStatus({ asset }: { asset: PortalAsset }) {
  const { status } = asset.conversion
  const isProcessing = isProcessingStatus(status)

  return (
    <span className="portal-conversion-status">
      {isProcessing ? (
        <span aria-hidden="true" className="portal-spinner" />
      ) : null}
      <span>{formatConversionStatus(asset)}</span>
    </span>
  )
}

export function ManufacturerPortal({
  initialAssetKind = 'material',
  session,
  onCatalogChanged,
  onClose,
}: {
  initialAssetKind?: 'material' | 'model'
  session: PortalSession
  onCatalogChanged: () => void
  onClose: () => void
}) {
  const [assetGroups, setAssetGroups] = useState<PortalAssetGroup[]>([])
  const [assetKind, setAssetKind] = useState(initialAssetKind)
  const [assetListKind, setAssetListKind] = useState<'material' | 'model'>(
    initialAssetKind,
  )
  const [editingAsset, setEditingAsset] = useState<PortalAsset | null>(null)
  const [modelFormVersion, setModelFormVersion] = useState(0)
  const [message, setMessage] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [metadata, setMetadata] = useState<Record<string, string>>({
    ...emptyAssetMetadata,
  })
  const uploadFormRef = useRef<HTMLFormElement>(null)
  const { token } = session
  const allAssets = useMemo(
    () => assetGroups.flatMap((group) => group.assets),
    [assetGroups],
  )
  const visibleAssets = useMemo(
    () => allAssets.filter((asset) => asset.assetKind === assetListKind),
    [allAssets, assetListKind],
  )
  const modelBrands = useMemo(() => catalogueLabelChoices(allAssets.filter(asset => asset.assetKind === 'model')
    .map(asset => asset.metadata.brand)), [allAssets])

  const requestAssets = useCallback(() =>
    portalRequest<{ manufacturers: PortalAssetGroup[] }>('/api/portal/assets', { token }), [token])

  const loadAssets = useCallback(async () => {
    const data = await requestAssets()
    setAssetGroups(data.manufacturers)
  }, [requestAssets])

  const reportAssetError = useCallback((error: unknown) => {
    if (error instanceof PortalRequestError && error.status === 401 && readPortalToken() === token) setPortalToken(null)
    else setMessage(error instanceof Error ? error.message : String(error))
  }, [token])

  const refreshAssets = useCallback(async () => {
    await loadAssets().catch(reportAssetError)
  }, [loadAssets, reportAssetError])

  useEffect(() => {
    let active = true
    void requestAssets().then(data => {
      if (active) setAssetGroups(data.manufacturers)
    }).catch(error => {
      if (active) reportAssetError(error)
    })
    return () => { active = false }
  }, [requestAssets, reportAssetError])

  useEffect(() => {
    if (!allAssets.some((asset) => isProcessingStatus(asset.conversion.status))) {
      return
    }

    const intervalId = window.setInterval(refreshAssets, 2000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [allAssets, refreshAssets])

  const handleUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const form = event.currentTarget
    const formData = new FormData(form)
    const hasFile = Array.from(formData.values()).some(
      (value) => value instanceof File && value.size > 0,
    )
    const hasSimpleMaterialDefinition =
      assetKind === 'material' && /^#[\da-f]{6}$/i.test(metadata.baseColor.trim())

    if (!editingAsset && !hasFile && !hasSimpleMaterialDefinition) {
      setMessage('Choose at least one file or set a material albedo colour')
      return
    }

    formData.set('assetKind', assetKind)
    Object.entries(metadata).forEach(([key, value]) => {
      if (key === 'baseColor' || key === 'roughness' || key === 'metalness') {
        return
      }

      formData.set(key, value)
    })
    formData.set('albedoColor', metadata.baseColor)
    formData.set('pbrRoughness', metadata.roughness)
    formData.set('pbrMetalness', metadata.metalness)
    setIsBusy(true)
    setMessage(editingAsset ? 'Saving asset changes...' : 'Uploading asset...')

    try {
      if (assetKind === 'model') await addGeneratedModelPreview(formData, editingAsset?.files.some(file => file.fieldName === 'preview'))
      const saved = await portalRequest<{ asset: PortalAsset }>(
        editingAsset
          ? `/api/portal/assets/${editingAsset.manufacturer.slug}/${
              editingAsset.assetKind === 'model' ? 'models' : 'materials'
            }/${editingAsset.id}`
          : '/api/portal/assets',
        {
        body: formData,
        method: editingAsset ? 'PATCH' : 'POST',
        token,
        },
      )
      if (assetKind === 'model' && metadata.placement && saved.asset.metadata.placement !== metadata.placement) {
        setMessage('The portal server did not save the placement setting. Restart the local portal and try again.')
        return
      }
      form.reset()
      setMetadata({ ...emptyAssetMetadata })
      if (assetKind === 'model') setModelFormVersion(version => version + 1)
      const changedAssetKind = assetKind
      const wasEditing = Boolean(editingAsset)
      setEditingAsset(null)
      await loadAssets()
      onCatalogChanged()
      setMessage(
        wasEditing
          ? 'Asset changes confirmed'
          : saved.asset.published === false ? 'Uploaded as a draft for administrator approval'
            : changedAssetKind === 'material'
            ? 'Material uploaded and queued for processing'
            : 'Model uploaded',
      )
    } catch (error) {
      reportAssetError(error)
    } finally {
      setIsBusy(false)
    }
  }

  const handleDeleteAsset = async (asset: PortalAsset) => {
    const assetLabel = asset.assetKind === 'model' ? 'model' : 'material'
    const productName = metadataValue(asset, 'productName')

    if (
      !window.confirm(
        `Are you sure you want to remove this ${assetLabel}: ${productName}?`,
      )
    ) {
      return
    }

    setIsBusy(true)
    setMessage('')

    try {
      await portalRequest(
        `/api/portal/assets/${asset.manufacturer.slug}/${
          asset.assetKind === 'model' ? 'models' : 'materials'
        }/${asset.id}`,
        {
          method: 'DELETE',
          token,
        },
      )
      await loadAssets()
      onCatalogChanged()
      setMessage(`${assetLabel[0].toUpperCase()}${assetLabel.slice(1)} removed`)
    } catch (error) {
      reportAssetError(error)
    } finally {
      setIsBusy(false)
    }
  }

  const publishAsset = async (asset: PortalAsset) => {
    if (session.user.role !== 'admin') return
    setIsBusy(true)
    setMessage('')
    try {
      await portalRequest('/api/portal/catalogue-layout', { method: 'PATCH', token,
        body: JSON.stringify({ id: `portal-${asset.assetKind}-${asset.id}`, entry: { published: true } }) })
      await loadAssets()
      onCatalogChanged()
      setMessage('Asset published to the public catalogue')
    } catch (error) {
      reportAssetError(error)
    } finally { setIsBusy(false) }
  }

  const handleProcessAsset = async (asset: PortalAsset) => {
    setIsBusy(true)
    setMessage('Processing asset...')

    try {
      await portalRequest(
        `/api/portal/process/${asset.manufacturer.slug}/${
          asset.assetKind === 'model' ? 'models' : 'materials'
        }/${asset.id}`,
        {
          method: 'POST',
          token,
        },
      )
      await loadAssets()
      onCatalogChanged()
      setMessage('Asset processed')
    } catch (error) {
      reportAssetError(error)
    } finally {
      setIsBusy(false)
    }
  }

  const setMetadataField = (key: string, value: string) => {
    setMetadata((current) => ({
      ...current,
      [key]: value,
    }))
  }

  const hasUnsavedAssetChanges = () => {
    if (!editingAsset) {
      return false
    }

    const originalMetadata = getAssetFormMetadata(editingAsset)
    const metadataChanged = (
      Object.keys(emptyAssetMetadata) as Array<keyof typeof emptyAssetMetadata>
    ).some((key) => (metadata[key] ?? '') !== originalMetadata[key])
    const replacementFileSelected = Array.from(
      uploadFormRef.current?.querySelectorAll<HTMLInputElement>(
        'input[type="file"]',
      ) ?? [],
    ).some((input) => Boolean(input.files?.length))

    return metadataChanged || replacementFileSelected
  }

  const editAsset = (asset: PortalAsset) => {
    if (editingAsset?.id === asset.id) {
      return
    }

    if (
      hasUnsavedAssetChanges() &&
      !window.confirm(
        'You have unconfirmed asset changes. Discard them and modify the selected asset?',
      )
    ) {
      return
    }

    uploadFormRef.current?.reset()
    setEditingAsset(asset)
    setAssetKind(asset.assetKind)
    setMetadata(getAssetFormMetadata(asset))
    setMessage('')
    window.requestAnimationFrame(() => {
      uploadFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  const cancelAssetChanges = () => {
    uploadFormRef.current?.reset()
    setEditingAsset(null)
    setMetadata({ ...emptyAssetMetadata })
    setMessage('')
  }

  return (
    <section className="manufacturer-portal" aria-label="Manufacturer portal">
      <header className="manufacturer-portal-header">
        <div>
          <h1>Manufacturer Portal</h1>
          <p>Upload product assets, source files, and metadata for HouseDesigner.</p>
        </div>
        <button type="button" onClick={onClose}>
          Back to Designer
        </button>
      </header>

      {message ? <div className="portal-status">{message}</div> : null}

        <div className="portal-workspace">
          <aside className="portal-panel portal-account">
            <h2>{session.user.name}</h2>
            <p>{session.user.role}</p>
            <p>{session.manufacturer?.name ?? 'House Designer'}</p>
            <button
              type="button"
              onClick={() => {
                setPortalToken(null)
                onClose()
              }}
            >
              Sign out
            </button>
          </aside>

          <form
            className="portal-panel portal-upload"
            onInvalidCapture={() => {
              setMessage('Complete the highlighted required field before uploading')
            }}
            onSubmit={handleUpload}
            ref={uploadFormRef}
          >
            <header>
              <h2>{editingAsset ? 'Modify Asset' : 'New Asset'}</h2>
              <div className="portal-segmented-control">
                <button
                  className={assetKind === 'material' ? 'active' : ''}
                  disabled={Boolean(editingAsset)}
                  type="button"
                  onClick={() => setAssetKind('material')}
                >
                  Material
                </button>
                <button
                  className={assetKind === 'model' ? 'active' : ''}
                  disabled={Boolean(editingAsset)}
                  type="button"
                  onClick={() => setAssetKind('model')}
                >
                  Model
                </button>
              </div>
            </header>

            {assetKind === 'model' ? <ModelUploadFields key={editingAsset?.id ?? modelFormVersion} metadata={metadata}
              setMetadata={setMetadata} brands={modelBrands} editing={!!editingAsset} /> : <>
            <div className="portal-form-grid">
              <label>
                Product name
                <input
                  required
                  value={metadata.productName}
                  onChange={(event) =>
                    setMetadataField('productName', event.target.value)
                  }
                />
              </label>
              <label>
                SKU
                <input
                  value={metadata.sku}
                  onChange={(event) => setMetadataField('sku', event.target.value)}
                />
              </label>
              <label>
                Category
                <input
                  value={metadata.category}
                  onChange={(event) =>
                    setMetadataField('category', event.target.value)
                  }
                />
              </label>
              <label>
                Collection
                <input
                  value={metadata.collection}
                  onChange={(event) =>
                    setMetadataField('collection', event.target.value)
                  }
                />
              </label>
              <label>
                Finish
                <input
                  value={metadata.finish}
                  onChange={(event) =>
                    setMetadataField('finish', event.target.value)
                  }
                />
              </label>
              <label>
                Colour family
                <input
                  value={metadata.colourFamily}
                  onChange={(event) =>
                    setMetadataField('colourFamily', event.target.value)
                  }
                />
              </label>
              <label>
                Albedo colour
                <input
                  type="color"
                  value={metadata.baseColor}
                  onChange={(event) =>
                    setMetadataField('baseColor', event.target.value)
                  }
                />
              </label>
              <label>
                Roughness
                <input
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  value={metadata.roughness}
                  onChange={(event) =>
                    setMetadataField('roughness', event.target.value)
                  }
                />
              </label>
              <label>
                Metalness
                <input
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  value={metadata.metalness}
                  onChange={(event) =>
                    setMetadataField('metalness', event.target.value)
                  }
                />
              </label>
              <label>
                Image-based lighting
                <select
                  value={metadata.imageBasedLighting}
                  onChange={(event) =>
                    setMetadataField('imageBasedLighting', event.target.value)
                  }
                >
                  <option value="false">Off</option>
                  <option value="true">On (reflections only)</option>
                </select>
              </label>
              <label>
                Real width metres
                <input
                  inputMode="decimal"
                  value={metadata.realWorldWidthMeters}
                  onChange={(event) =>
                    setMetadataField(
                      'realWorldWidthMeters',
                      event.target.value,
                    )
                  }
                />
              </label>
              <label>
                Real height metres
                <input
                  inputMode="decimal"
                  value={metadata.realWorldHeightMeters}
                  onChange={(event) =>
                    setMetadataField(
                      'realWorldHeightMeters',
                      event.target.value,
                    )
                  }
                />
              </label>
              <label>
                Procedural variation
                <select
                  value={metadata.variation_enabled}
                  onChange={(event) => setMetadataField('variation_enabled', event.target.value)}
                >
                  <option value="false">Off</option>
                  <option value="true">On (desktop only)</option>
                </select>
              </label>
              {metadata.variation_enabled === 'true' ? (
                <>
                  <label>
                    Variation pattern
                    <select
                      value={metadata.variation_mode}
                      onChange={(event) => setMetadataField('variation_mode', event.target.value)}
                    >
                      <option value="surface">General surface (any material)</option>
                      <option value="brick">Brick courses</option>
                    </select>
                  </label>
                  <p className="portal-variation-help">
                    Automatically disabled in VR. Broad colour variation works with any material
                    and continues across adjoining surfaces.
                    {metadata.variation_mode === 'brick'
                      ? ' For brick tinting, match the grid to one full texture tile (including mortar). Set brick strength to zero for broad variation only.'
                      : ' Use a low strength for subtle natural differences.'}
                  </p>
                  {([
                    ['brickStrength', 'Brick variation strength', 0, 1, 0.01],
                    ['broadStrength', 'Broad variation strength', 0, 1, 0.01],
                    ['broadScaleMeters', 'Broad variation scale (metres)', 0.1, 100, 0.1],
                    ['seed', 'Variation seed', 0, 65535, 1],
                    ['bricksAcross', 'Bricks across texture tile', 1, 128, 1],
                    ['brickRows', 'Brick rows per texture tile', 1, 128, 1],
                    ['rowOffset', 'Alternate row stagger (fraction of brick)', 0, 1, 0.05],
                    ['offsetU', 'Brick grid horizontal offset (fraction of tile)', 0, 1, 0.01],
                    ['offsetV', 'Brick grid vertical offset (fraction of tile)', 0, 1, 0.01],
                  ] as const).filter(([key]) =>
                    metadata.variation_mode === 'brick' ||
                    ['broadStrength', 'broadScaleMeters', 'seed'].includes(key),
                  ).map(([key, label, min, max, step]) => (
                    <label key={key}>
                      {label}
                      <input
                        required
                        type="number"
                        min={min}
                        max={max}
                        step={step}
                        value={metadata[`variation_${key}`]}
                        onChange={(event) => setMetadataField(`variation_${key}`, event.target.value)}
                      />
                    </label>
                  ))}
                </>
              ) : null}
              <label>
                Tags
                <input
                  value={metadata.tags}
                  onChange={(event) => setMetadataField('tags', event.target.value)}
                />
              </label>
              <label>
                Product URL
                <input
                  value={metadata.productUrl}
                  onChange={(event) =>
                    setMetadataField('productUrl', event.target.value)
                  }
                />
              </label>
            </div>

              <div className="portal-file-grid">
                <label>
                  Base color
                  <input name="baseColor" type="file" accept="image/*,.bmp" />
                </label>
                <label>
                  Normal
                  <input name="normal" type="file" accept="image/*,.bmp,.exr" />
                </label>
                <label>
                  Roughness
                  <input name="roughness" type="file" accept="image/*,.bmp,.exr" />
                </label>
                <label>
                  Metalness
                  <input name="metalness" type="file" accept="image/*,.bmp,.exr" />
                </label>
                <label>
                  Ambient occlusion
                  <input name="ambientOcclusion" type="file" accept="image/*,.bmp" />
                </label>
                <label>
                  Displacement
                  <input name="displacement" type="file" accept="image/*,.bmp,.exr" />
                </label>
                <label>
                  Preview
                  <input name="preview" type="file" accept="image/*" />
                </label>
              </div>
            </>}

            <div className="portal-form-actions">
              <button disabled={isBusy} type="submit">
                {editingAsset ? 'Confirm changes' : 'Upload'}
              </button>
              {editingAsset ? (
                <button
                  disabled={isBusy}
                  type="button"
                  onClick={cancelAssetChanges}
                >
                  Cancel changes
                </button>
              ) : null}
            </div>
            <div aria-live="polite" className="portal-form-status">
              {message}
            </div>
          </form>

          <section className="portal-panel portal-assets">
            <header>
              <h2>Uploaded Assets</h2>
              <div className="portal-header-actions">
                <div className="portal-segmented-control">
                  <button
                    className={assetListKind === 'material' ? 'active' : ''}
                    type="button"
                    onClick={() => setAssetListKind('material')}
                  >
                    Materials
                  </button>
                  <button
                    className={assetListKind === 'model' ? 'active' : ''}
                    type="button"
                    onClick={() => setAssetListKind('model')}
                  >
                    Models
                  </button>
                </div>
                <button disabled={isBusy} type="button" onClick={refreshAssets}>
                  Refresh
                </button>
              </div>
            </header>
            {allAssets.length === 0 ? (
              <p>No uploaded assets yet.</p>
            ) : visibleAssets.length === 0 ? (
              <p>No uploaded {assetListKind}s yet.</p>
            ) : (
              <div className="portal-asset-list">
                {visibleAssets.map((asset) => (
                  <article
                    className={`portal-asset-card${
                      editingAsset?.id === asset.id ? ' editing' : ''
                    }`}
                    key={asset.id}
                  >
                    <header>
                      <div>
                        <h3>
                          <button
                            className="portal-asset-edit-chip"
                            disabled={isBusy || (session.user.role !== 'admin' && asset.published !== false)}
                            type="button"
                            onClick={() => editAsset(asset)}
                          >
                            {metadataValue(asset, 'productName')}
                          </button>
                        </h3>
                        <p>
                          {asset.assetKind} - {asset.manufacturer.name} -{' '}
                          <ConversionStatus asset={asset} />{asset.published === false ? ' · Draft' : ''}
                        </p>
                      </div>
                      {session.user.role === 'admin' && asset.published === false && <button type="button"
                        disabled={isBusy || isProcessingStatus(asset.conversion.status)} onClick={() => void publishAsset(asset)}>Publish</button>}
                      {(session.user.role === 'admin' || asset.published === false) && <button
                        disabled={isBusy || isProcessingStatus(asset.conversion.status)}
                        type="button"
                        onClick={() => handleProcessAsset(asset)}
                      >
                        Process
                      </button>}
                      {(session.user.role === 'admin' || asset.published === false) && <button
                        disabled={isBusy}
                        type="button"
                        onClick={() => handleDeleteAsset(asset)}
                      >
                        Remove
                      </button>}
                    </header>
                    <dl>
                      <div>
                        <dt>SKU</dt>
                        <dd>{metadataValue(asset, 'sku')}</dd>
                      </div>
                      {asset.assetKind === 'material' && <div>
                        <dt>Category</dt>
                        <dd>{asset.category || metadataValue(asset, 'category')}</dd>
                      </div>}
                      {asset.assetKind === 'model' ? (
                        <>
                          {asset.metadata.brand?.trim() && <div><dt>Brand</dt><dd>{asset.metadata.brand}</dd></div>}
                          <div>
                            <dt>Object type</dt>
                            <dd>
                              {asset.metadata.objectType?.trim() ||
                                asset.metadata.modelBehavior?.trim() ||
                                'Not set'}
                            </dd>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <dt>Albedo</dt>
                            <dd>{metadataValue(asset, 'baseColor')}</dd>
                          </div>
                          <div>
                            <dt>Metalness</dt>
                            <dd>{metadataValue(asset, 'metalness')}</dd>
                          </div>
                          <div>
                            <dt>Roughness</dt>
                            <dd>{metadataValue(asset, 'roughness')}</dd>
                          </div>
                          <div>
                            <dt>Image-based lighting</dt>
                            <dd>
                              {asset.metadata.imageBasedLighting === 'true'
                                ? 'On'
                                : 'Off'}
                            </dd>
                          </div>
                        </>
                      )}
                      <div>
                        <dt>Target</dt>
                        <dd>{asset.conversion.target}</dd>
                      </div>
                    </dl>
                    {asset.assetKind === 'model' ? (
                      <dl className="portal-model-dimensions">
                        <div>
                          <dt>Original size</dt>
                          <dd>
                            {formatModelDimensions(
                              getModelOriginalDimensions(asset),
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>Scaled size</dt>
                          <dd>
                            {formatModelDimensions(
                              getModelScaledDimensions(asset),
                            )}
                          </dd>
                        </div>
                      </dl>
                    ) : null}
                    <ul>
                      {asset.files.map((file) => (
                        <li key={`${asset.id}-${file.fieldName}-${file.url}`}>
                          <a href={file.url} target="_blank" rel="noreferrer">
                            {file.fieldName}
                          </a>
                          <span>{file.originalName}</span>
                          <span>{formatFileSize(file.size)}</span>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
    </section>
  )
}
