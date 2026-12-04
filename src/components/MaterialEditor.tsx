import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import type { SurfaceMaterialPbr, SurfaceMaterialProduct } from '../types'
import { chooseMaterialSaveFile, importLocalMaterialFolder, isLocalMaterial, localMaterialPrefix, materialMapSlots, saveMaterialToDevice, validateLocalMaterial, withLocalTextureHashes, type MaterialMapKey } from '../materials/localMaterials'
import { normalizeMaterialFolder } from '../materials/materialFolderPath'
import { createMaterialFolder, useMaterialFolders } from '../materials/useMaterialFolders'
import { MaterialLibraryTree } from './MaterialLibraryTree'
import { MaterialPreview, type MaterialPreviewLighting, type MaterialPreviewShape } from './MaterialPreview'
import { MaterialCatalogueFields } from './MaterialCatalogueFields'
import { PortalRequestError, portalRequest, type PortalSession } from '../assetPortalClient'
import { PortalAccountDialog } from './PortalAccountDialog'
import { MaterialCatalogueManagement } from './MaterialCatalogueManagement'
import { MaterialCatalogueContext } from '../materials/materialCatalogueContext'
import { getCatalogueFolderPaths, getMaterialCatalogueFolder, type MaterialCatalogueChange } from '../materials/materialCatalogueLayout'
import { materialCategoryLabel } from '../materials/materialCatalogueMetadata'
import { createPublicMaterialUpload, prepareLocalMaterialForSave, getPublicMaterialChoices, getPublicMaterialDetails, matchPublicMaterialDetails, type PublicMaterialDetails } from '../materials/materialTransfer'
import { prepareMaterialVideo, VIDEO_MATERIAL_MAX_MIB } from '../materials/videoMaterial'
import { defaultMaterialTextureSize } from '../materials/prepareMaterialImage'
import type { NormalMapDetection } from '../materials/normalMapConvention'
import './MaterialEditor.css'

const catalogueSessionExpired = 'Your catalogue session expired. Sign in again to publish this draft.'

function CatalogueSignIn({ onSignedIn }: { onSignedIn: (session: PortalSession) => void }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" onClick={() => setOpen(true)}>Sign in again</button>
    {open && createPortal(<div onSubmit={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
      <PortalAccountDialog session={null} checking={false} onClose={() => setOpen(false)} onSignedIn={session => {
        setOpen(false)
        onSignedIn(session)
      }} />
    </div>, document.body)}
  </>
}

function MaterialConfirmation({ title, description, cancelLabel, confirmLabel, onCancel, onConfirm }: {
  title: string; description: string; cancelLabel: string; confirmLabel: string; onCancel: () => void; onConfirm: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const keepEditing = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    keepEditing.current?.focus()
    return () => element?.close()
  }, [])
  return <dialog ref={dialog} role="alertdialog" className="material-discard-dialog"
    aria-labelledby="material-discard-title" aria-describedby="material-discard-description"
    onCancel={event => { event.preventDefault(); onCancel() }}
    onKeyDown={event => {
      event.stopPropagation()
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') event.preventDefault()
    }}>
    <h2 id="material-discard-title">{title}</h2>
    <p id="material-discard-description">{description}</p>
    <div className="material-discard-actions">
      <button type="button" onClick={onConfirm}>{confirmLabel}</button>
      <button type="button" className="material-save" ref={keepEditing} onClick={onCancel}>{cancelLabel}</button>
    </div>
  </dialog>
}

function newMaterial(folder = ''): SurfaceMaterialProduct {
  return { id: `${localMaterialPrefix}${crypto.randomUUID()}`, manufacturer: 'My materials',
    folder,
    productName: 'Untitled material', category: 'wall-covering', collection: 'Local library',
    pbr: { baseColor: '#ffffff', roughness: .7, metalness: 0, normalStrength: 1,
      realWorldWidthMeters: 1, realWorldHeightMeters: 1, imageBasedLighting: true } }
}

type MaterialEditorProps = {
  materials: SurfaceMaterialProduct[]
  libraryStatus?: 'loading' | 'ready' | 'error'
  onRetryLibrary?: () => void
  onClose: () => void
  onSave: (material: SurfaceMaterialProduct) => Promise<void>
  onRemove: (id: string) => Promise<void>
  onImported: (materials: SurfaceMaterialProduct[]) => void
  catalogue?: {
    token: string | null
    onPublished: () => Promise<void>
    onSaved: (material: SurfaceMaterialProduct) => void
    onUpdate: (change: MaterialCatalogueChange, token: string) => Promise<void>
  }
}

export function MaterialEditor({ materials, libraryStatus, onRetryLibrary, onSave, onRemove, onImported, catalogue, onClose }: MaterialEditorProps) {
  const [editingCatalogue, setEditingCatalogue] = useState(false)
  const publicCatalogue = editingCatalogue ? catalogue : undefined
  const layout = useContext(MaterialCatalogueContext)
  const [draft, setDraft] = useState(() => newMaterial())
  const [textureSize, setTextureSize] = useState(defaultMaterialTextureSize)
  const [catalogueSource, setCatalogueSource] = useState<SurfaceMaterialProduct | null>(null)
  const [publicDetailChanges, setPublicDetailChanges] = useState<Partial<PublicMaterialDetails>>({})
  const [revertRevision, setRevertRevision] = useState(0)
  const [adminFolder, setAdminFolder] = useState('')
  const [catalogueDestination, setCatalogueDestination] = useState(false)
  const [catalogueMaterialSelected, setCatalogueMaterialSelected] = useState(false)
  const [showRemoved, setShowRemoved] = useState(false)
  const readOnly = !!catalogueSource && !editingCatalogue
  const publicDetails = editingCatalogue ? { ...getPublicMaterialDetails(draft), ...publicDetailChanges } : undefined
  const publicChoices = publicDetails ? getPublicMaterialChoices(materials, getPublicMaterialDetails(catalogueSource ?? draft), publicDetails.brand) : undefined
  const catalogueFolders = useMemo(() => catalogue?.token ? getCatalogueFolderPaths(layout, materials) : [], [layout, materials, catalogue?.token])
  const sourceFolder = catalogueSource ? getMaterialCatalogueFolder(catalogueSource, layout) : undefined
  const inspectorFolder = editingCatalogue ? sourceFolder ?? adminFolder : draft.folder
  const catalogueLocation = adminFolder ? `Catalogue / ${adminFolder.replaceAll('/', ' / ')}` : 'Catalogue'
  const [editState, setEditState] = useState<'clean' | 'dirty' | 'saved'>('clean')
  const dirty = editState === 'dirty'
  const [discardAction, setDiscardAction] = useState<(() => void) | null>(null)
  const [removalTarget, setRemovalTarget] = useState<SurfaceMaterialProduct | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const canManageCatalogue = !!catalogue?.token
  const [shape, setShape] = useState<MaterialPreviewShape>('sphere')
  const [lighting, setLighting] = useState<MaterialPreviewLighting>('studio')
  const [processing, setProcessing] = useState<Partial<Record<MaterialMapKey, number>>>({})
  const folders = useMaterialFolders()
  const [selectedFolder, setSelectedFolder] = useState('')
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [folderName, setFolderName] = useState('')
  const [folderError, setFolderError] = useState('')
  const worker = useRef<Worker | null>(null)
  const sequence = useRef(0)
  const jobs = useRef(new Map<number, MaterialMapKey>())
  const latest = useRef<Partial<Record<MaterialMapKey, number>>>({})
  const importInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLElement>(null)
  const local = materials.filter(isLocalMaterial)
  const savedMaterial = publicCatalogue ? catalogueSource : local.find(material => material.id === draft.id)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    dialog.current?.querySelector<HTMLInputElement>('input[maxlength]')?.focus()
    return () => { if (previous?.isConnected) previous.focus() }
  }, [])
  useEffect(() => {
    const current = new Worker(new URL('../materials/materialImage.worker.ts', import.meta.url), { type: 'module' })
    worker.current = current
    current.onmessage = ({ data }: MessageEvent<{ id: number; url?: string; hash?: string; error?: string; normalMapDetection?: NormalMapDetection }>) => {
      const key = jobs.current.get(data.id); jobs.current.delete(data.id)
      if (!key || latest.current[key] !== data.id) return
      delete latest.current[key]
      setProcessing({ ...latest.current })
      if (data.error) { setMessage(data.error); return }
      const detection = data.normalMapDetection
      setDraft(value => ({ ...value, pbr: { ...value.pbr, [key]: data.url,
        ...(detection ? { normalFlipY: detection.convention === 'DirectX' } : {}),
        textureSourceHashes: { ...value.pbr.textureSourceHashes, [key]: data.hash },
        // A map is multiplied by its factor; a zero metalness factor hides the entire map.
        ...(key === 'metalnessTextureUrl' ? { metalness: 1 } : {}),
        ...(key === 'roughnessTextureUrl' ? { roughness: 1 } : {}),
      } }))
      setEditState('dirty')
      if (detection) {
        setMessage(detection.source === 'filename' ? `The filename specifies ${detection.convention}. Green channel set accordingly.` :
          `The pixel pattern suggests ${detection.convention}. You can adjust the green channel in Surface.`)
      } else if (key === 'normalTextureUrl') {
        setMessage('Normal map ready. The pattern is ambiguous, so your current green-channel setting was kept.')
      } else setMessage('Map ready. Save the material to keep your changes.')
    }
    current.onerror = () => { jobs.current.clear(); latest.current = {}; setProcessing({}); setMessage('Image processing failed. Please try a PNG, JPEG or WebP image.') }
    return () => { current.terminate(); worker.current = null }
  }, [])
  const pending = Object.keys(processing).length > 0
  const leaveDraft = (action: () => void) => {
    if (busy || discardAction) return
    if (dirty || pending) setDiscardAction(() => action)
    else action()
  }
  const update = (changes: Partial<SurfaceMaterialProduct>) => { if (busy || readOnly) return; setDraft(value => ({ ...value, ...changes })); setEditState('dirty'); setMessage('') }
  const updatePbr = (changes: Partial<SurfaceMaterialPbr>) => { if (busy || readOnly) return; setDraft(value => ({ ...value, pbr: { ...value.pbr, ...changes } })); setEditState('dirty'); setMessage('') }
  const loadDraft = (next: SurfaceMaterialProduct, editPublic = false, message = '') => {
    latest.current = {}; jobs.current.clear(); setProcessing({})
    setEditingCatalogue(editPublic)
    setCatalogueDestination(editPublic || (!isLocalMaterial(next) && canManageCatalogue))
    const copy = structuredClone(next)
    if (isLocalMaterial(next)) {
      setCatalogueSource(null)
      setCatalogueMaterialSelected(false)
      if (!editPublic) setSelectedFolder(normalizeMaterialFolder(next.folder ?? ''))
    } else {
      setCatalogueSource(next)
      setCatalogueMaterialSelected(true)
      setAdminFolder(getMaterialCatalogueFolder(next, layout))
      if (!editPublic) {
        copy.id = `${localMaterialPrefix}${crypto.randomUUID()}`
        copy.manufacturer = 'My materials'
        copy.collection = 'Local library'
        copy.folder = selectedFolder
        delete copy.originalTextureUrls
        delete copy.catalogueFolder
        delete copy.previewUrl
      }
    }
    const savedSize = next.maxTextureSize ?? defaultMaterialTextureSize
    setTextureSize(!editPublic && isLocalMaterial(next) && [512, 1024, 2048].includes(savedSize)
      ? savedSize : defaultMaterialTextureSize)
    setPublicDetailChanges({}); setDraft(copy); setEditState('clean'); setMessage(message)
  }
  const switchDraft = (next: SurfaceMaterialProduct, editPublic = false, message = '') => leaveDraft(() => loadDraft(next, editPublic, message))
  const createInFolder = (folder: string, editPublic: boolean) => leaveDraft(() => {
    if (editPublic) setAdminFolder(folder)
    loadDraft(newMaterial(editPublic ? '' : folder), editPublic)
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLInputElement>('.material-editor-inspector input[maxlength]')?.select())
  })
  const editMaterial = (material: SurfaceMaterialProduct) => {
    const focusName = () => dialog.current?.querySelector<HTMLInputElement>('.material-editor-inspector input[maxlength]')?.focus()
    if (isLocalMaterial(material) && !editingCatalogue && draft.id === material.id) {
      setCatalogueDestination(false)
      focusName()
    } else if (editingCatalogue && catalogueSource?.id === material.id) {
      setAdminFolder(getMaterialCatalogueFolder(material, layout))
      setCatalogueDestination(true)
      setCatalogueMaterialSelected(true)
      focusName()
    } else leaveDraft(() => { loadDraft(material, !isLocalMaterial(material)); requestAnimationFrame(focusName) })
  }
  const removePersonalMaterial = async (material: SurfaceMaterialProduct) => {
    setRemovalTarget(null)
    setBusy(true)
    try {
      await onRemove(material.id)
      const status = `Removed ${material.productName} from My materials.`
      if (draft.id === material.id) loadDraft(newMaterial(selectedFolder), false, status)
      else setMessage(status)
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not remove the material.') }
    finally { setBusy(false) }
  }
  const openImport = () => {
    if (busy) return
    importInput.current?.click()
  }
  const importFolder = async (files: File[]) => {
    if (!files.length || busy) return
    setBusy(true)
    setMessage('Reading material files…')
    try {
      const { imported, existing, skippedFiles, storageError } = await importLocalMaterialFolder(files, local)
      if (imported.length) onImported(imported)
      const summary = [`Imported ${imported.length} new material${imported.length === 1 ? '' : 's'}.`]
      if (existing) summary.push(`Skipped ${existing} existing material${existing === 1 ? '' : 's'}.`)
      if (storageError) summary.push(`Import stopped while saving to browser storage. ${storageError}`)
      if (skippedFiles.length) summary.push(`Skipped ${skippedFiles.length} unreadable or non-material JSON file${skippedFiles.length === 1 ? '' : 's'} (${skippedFiles.slice(0, 3).join(', ')}${skippedFiles.length > 3 ? ', …' : ''}).`)
      setMessage(summary.join(' '))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not import the material folder.')
    } finally { setBusy(false) }
  }
  const chooseImage = (key: MaterialMapKey, file?: File) => {
    if (busy || readOnly || !file || !worker.current) return
    if (!/\.(png|jpe?g|webp)$/i.test(file.name)) { setMessage('Choose a PNG, JPEG or WebP image.'); return }
    const id = ++sequence.current
    jobs.current.set(id, key); latest.current[key] = id; setProcessing({ ...latest.current })
    setEditState('dirty'); setMessage('Preparing image...'); worker.current.postMessage({ id, file, maxEdge: textureSize, isNormalMap: key === 'normalTextureUrl' })
  }
  const chooseVideo = async (file?: File) => {
    if (busy || pending || readOnly || editingCatalogue || !file) return
    setBusy(true)
    setMessage('Preparing video…')
    try {
      const videoClip = await prepareMaterialVideo(file)
      setDraft(value => ({ ...value, videoClip }))
      setEditState('dirty')
      setMessage('Video ready. Save the material and assign it to an Image slot.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not open the video.')
    } finally { setBusy(false) }
  }
  const save = async (event: FormEvent) => {
    event.preventDefault(); if (pending || busy || editState === 'saved') return
    if (publicCatalogue) {
      const token = publicCatalogue.token
      if (!token || !canManageCatalogue) return
      if (!publicDetails || !publicChoices || (catalogueSource && !dirty)) return
      setBusy(true)
      setMessage(catalogueSource ? 'Saving public material…' : 'Publishing material…')
      try {
        // The portal can restart while a draft is open. Check the session before sending its texture bytes.
        await portalRequest('/api/portal/session', { token })
        const details = matchPublicMaterialDetails(publicDetails, publicChoices)
        const body = await createPublicMaterialUpload(draft, details, catalogueSource ?? undefined)
        if (catalogueSource) {
          const { material } = await portalRequest<{ material: SurfaceMaterialProduct }>(`/api/portal/materials/${encodeURIComponent(catalogueSource.id)}`, {
            method: 'PATCH', token, body,
          })
          setCatalogueSource(material); setDraft(structuredClone(material))
          publicCatalogue.onSaved(material)
          setMessage('')
          setEditState('saved')
        } else {
          body.set('catalogueFolder', adminFolder)
          const { asset } = await portalRequest<{ asset?: { id: string } }>('/api/portal/materials/publish', { method: 'POST', token, body })
          if (!asset?.id) throw new Error('The asset portal did not confirm publication.')
          setDraft(newMaterial())
          setEditState('clean')
          setTextureSize(defaultMaterialTextureSize)
          const published = `Published ${details.name} to ${catalogueLocation}.`
          setMessage(published)
          await publicCatalogue.onPublished().catch(() => setMessage(`${published} The catalogue could not refresh.`))
        }
        setPublicDetailChanges({})
      } catch (error) {
        if (error instanceof PortalRequestError && error.status === 401) {
          setMessage(catalogueSessionExpired)
        } else {
          const failure = catalogueSource ? 'Could not save the public material.' : 'Could not publish the material.'
          setMessage(error instanceof Error ? `${failure} ${error.message}` : failure)
        }
      }
      finally { setBusy(false) }
      return
    }
    setBusy(true)
    setMessage('')
    let fileResult: 'saved' | 'downloaded' | undefined
    try {
      const named = { ...draft, productName: draft.productName.trim(), folder: normalizeMaterialFolder(draft.folder ?? '') }
      if (!catalogueSource) validateLocalMaterial(named)
      const handle = await chooseMaterialSaveFile(named.productName)
      setMessage('Preparing texture maps for the saved material…')
      const material = await prepareLocalMaterialForSave(named, catalogueSource, textureSize)
      fileResult = await saveMaterialToDevice(material, handle)
      await onSave(material); setDraft(material); setCatalogueSource(null); setEditState('saved')
      setCatalogueDestination(false)
      setSelectedFolder(material.folder ?? '')
      setMessage('')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      const fileStatus = fileResult === 'saved' ? 'Your file was saved. ' : fileResult === 'downloaded' ? 'Your file download has started. ' : ''
      setMessage(`${fileStatus}${fileResult ? 'Could not save to My materials. ' : ''}${error instanceof Error ? error.message : 'Could not save the material.'}`)
    }
    finally { setBusy(false) }
  }
  const selectFolder = (path: string) => {
    if (busy) return
    setCatalogueDestination(false)
    setSelectedFolder(path)
    // Browsing folders with a pristine new material must not create discard
    // prompts when the next action is opening an existing library item.
    if (!editingCatalogue && !local.some(material => material.id === draft.id) && path !== (draft.folder ?? '')) setDraft(value => ({ ...value, folder: path }))
  }
  const selectCatalogueFolder = (path: string) => {
    if (busy) return
    setAdminFolder(path)
    setCatalogueDestination(true)
    setCatalogueMaterialSelected(false)
    setFolderError('')
  }
  const moveMaterial = async (id: string, path: string) => {
    if (busy || pending) return
    if (id === draft.id) { update({ folder: path }); setSelectedFolder(path); return }
    const material = local.find(value => value.id === id)
    if (!material) return
    try { await onSave({ ...material, folder: path }); setMessage(`Moved ${material.productName} in your working library. Save its device file to keep the new folder there too.`) }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Could not move the material.') }
  }
  const updateCatalogue = async (change: MaterialCatalogueChange) => {
    if (!catalogue?.token) throw new Error('Sign in to manage catalogue folders and materials.')
    await catalogue.onUpdate(change, catalogue.token)
    if (change.action === 'move-folder') setAdminFolder(change.to)
    if (change.action === 'create-folder') setAdminFolder(change.path)
    if (change.action === 'delete-folder') setAdminFolder(change.path.split('/').slice(0, -1).join('/'))
    setMessage('Catalogue updated.')
  }
  const addFolder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || !folderName.trim()) return
    setBusy(true)
    setFolderError('')
    try {
      if (catalogueDestination && /[/\\]/.test(folderName)) throw new Error('Enter a folder name without slashes.')
      const name = normalizeMaterialFolder(folderName)
      if (!name) throw new Error('Enter a folder name.')
      const path = normalizeMaterialFolder([catalogueDestination ? adminFolder : selectedFolder, name].filter(Boolean).join('/'))
      if (catalogueDestination) {
        await updateCatalogue({ action: 'create-folder', path })
        setCatalogueMaterialSelected(false)
      } else {
        await createMaterialFolder(path)
        selectFolder(path)
      }
      setFolderName(''); setCreatingFolder(false)
    } catch (error) {
      if (!(error instanceof PortalRequestError && error.status === 401)) {
        setFolderError(error instanceof Error ? error.message : 'Could not create the folder.')
      }
    }
    finally { setBusy(false) }
  }
  const changeCatalogueMaterial = async (change: Extract<MaterialCatalogueChange, { id: string }>) => {
    if (busy || pending) return
    setBusy(true)
    try {
      await updateCatalogue(change)
      if (change.action === 'set-removed' && change.removed && catalogueSource?.id === change.id) {
        loadDraft(newMaterial(catalogueDestination ? '' : selectedFolder), catalogueDestination, 'Material removed from the catalogue.')
      }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not update the catalogue.') }
    finally { setBusy(false) }
  }
  const close = () => leaveDraft(onClose)
  const textureSizeField = <label>{readOnly ? 'Maximum texture size for copy' : editingCatalogue ? 'Maximum size for new maps' : 'Maximum saved texture size'}
    <select value={textureSize} disabled={busy} onChange={event => {
      setTextureSize(Number(event.target.value))
      if (!editingCatalogue) setEditState('dirty')
    }}>
      {[512, defaultMaterialTextureSize, 2048].map(size => <option key={size} value={size}>{size} px{size === defaultMaterialTextureSize ? ' (default)' : ''}</option>)}
    </select></label>
  return <section ref={dialog} className="material-editor" data-busy={busy || pending || undefined} role="dialog" aria-modal="true" aria-label="Material browser" onKeyDown={event => {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); close() }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault(); dialog.current?.querySelector<HTMLFormElement>('.material-editor-form')?.requestSubmit()
    }
    if (event.key === 'Tab') {
      const controls = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not([hidden]):not(:disabled),select:not(:disabled),summary') ?? [])]
        .filter(control => control.getClientRects().length)
      const first = controls[0], last = controls.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
  }}>
    <header className="material-editor-header">
      <h1>Material browser</h1>
      <button type="button" disabled={busy} onClick={close}>Back to designer</button>
    </header>
    <div className="material-editor-layout">
      <aside className="material-library">
        <h2>Libraries</h2>
        {libraryStatus === 'loading' && <small role="status">Reading My materials…</small>}
        {libraryStatus === 'error' && <div role="alert">Could not read My materials from browser storage. <button type="button" onClick={onRetryLibrary}>Try again</button></div>}
        {catalogueDestination && <div className="material-folder-location"><strong>Selected folder</strong><span>{catalogueLocation}</span></div>}
        <button type="button" disabled={busy || (catalogueDestination && !canManageCatalogue)} onClick={openImport}>Import material file</button>
        {!catalogueDestination && <>
          <button type="button" disabled={busy || pending} onClick={() => folderInput.current?.click()}>Import material folder</button>
          <input ref={folderInput} hidden type="file" multiple {...{ webkitdirectory: '' }} aria-label="Choose material folder"
            onChange={event => {
              const files = Array.from(event.currentTarget.files ?? [])
              event.currentTarget.value = ''
              void importFolder(files)
            }} />
        </>}
        <input ref={importInput} hidden type="file" accept=".json" aria-label="Import material file" onChange={async event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file || busy) return
          try {
            const value: unknown = JSON.parse(await file.text())
            switchDraft(await withLocalTextureHashes(value), catalogueDestination, catalogueDestination ? 'Material imported. Review its details and publish it to the catalogue.' : '')
          }
          catch (error) { setMessage(error instanceof Error ? error.message : 'Could not import this material.') }
        }} />
        <button type="button" disabled={busy || (catalogueDestination && !canManageCatalogue)} onClick={() => { setCreatingFolder(value => !value); setFolderError('') }}>+ New folder</button>
        {creatingFolder && <form className="material-folder-create" onSubmit={event => void addFolder(event)}>
          <label>Folder name<input autoFocus maxLength={80} value={folderName} disabled={busy}
            placeholder={catalogueDestination ? 'e.g. Natural stone' : 'e.g. Bricks or Metals/Chrome'}
            onChange={event => { setFolderName(event.target.value); setFolderError('') }} /></label>
          <small>Inside {catalogueDestination ? catalogueLocation : `My materials${selectedFolder ? ` / ${selectedFolder}` : ''}`}</small>
          {folderError && <p role="alert">{folderError}</p>}
          <button type="submit" disabled={busy || !folderName.trim() || (catalogueDestination && !canManageCatalogue)}>Create folder</button>
        </form>}
        {catalogueDestination && !canManageCatalogue && (creatingFolder || !publicCatalogue) && <div>
          <p role="status">Sign in to continue managing this catalogue folder.</p>
          <CatalogueSignIn onSignedIn={() => { setFolderError(''); setMessage('Signed in to the catalogue.') }} />
        </div>}
        {canManageCatalogue && <label className="material-checkbox"><input type="checkbox" checked={showRemoved} disabled={busy}
          onChange={event => setShowRemoved(event.currentTarget.checked)} />Show removed materials</label>}
        {canManageCatalogue && catalogueDestination && !catalogueMaterialSelected && adminFolder && <MaterialCatalogueManagement key={adminFolder}
          folder={adminFolder} busy={busy || !canManageCatalogue} onBusyChange={setBusy} folders={catalogueFolders} onUpdate={updateCatalogue} />}
        <MaterialLibraryTree materials={materials.map(material => dirty && !editingCatalogue && material.id === draft.id ? { ...material, folder: draft.folder } : material)}
          folders={folders} selectedId={catalogueDestination && !catalogueMaterialSelected ? '' : catalogueSource?.id ?? draft.id}
          selectedFolder={catalogueDestination ? undefined : selectedFolder} includeEmptyCatalogue
          onNewMaterial={path => createInFolder(path, false)}
          onNewCatalogueMaterial={canManageCatalogue ? path => createInFolder(path, true) : undefined}
          selectedCatalogueFolder={catalogueDestination ? adminFolder : undefined} showRemoved={canManageCatalogue && showRemoved} busy={busy || pending}
          onSelectCatalogueFolder={canManageCatalogue ? selectCatalogueFolder : undefined}
          onMoveCatalogueMaterial={canManageCatalogue ? (id, folder) => { void changeCatalogueMaterial({ action: 'move-material', id, folder }) } : undefined}
          onEditLocalMaterial={editMaterial} onRemoveLocalMaterial={setRemovalTarget}
          onEditCatalogueMaterial={canManageCatalogue ? editMaterial : undefined}
          onSetCatalogueRemoved={canManageCatalogue ? (material, removed) => {
            if (removed) setRemovalTarget(material)
            else void changeCatalogueMaterial({ action: 'set-removed', id: material.id, removed: false })
          } : undefined}
          loadCatalogueTextures={false} onSelect={switchDraft} onSelectFolder={selectFolder}
          onMove={(id, path) => { void moveMaterial(id, path) }} />
        {!editingCatalogue && !catalogueDestination && !catalogueSource && selectedFolder !== (draft.folder ?? '') && <button type="button" onClick={() => update({ folder: selectedFolder })}>
          Move current material here
        </button>}
      </aside>
      <form className="material-editor-form" onSubmit={save}>
        <div className="material-editor-preview-column">
          {!draft.videoClip && <div className="material-preview-tools" role="group" aria-label="Preview shape">
            {(['sphere', 'tile', 'corner'] as const).map(value => <button key={value} type="button" aria-pressed={shape === value} onClick={() => setShape(value)}>{value === 'sphere' ? 'Sphere' : value === 'tile' ? 'Tile' : 'Room corner'}</button>)}
          </div>}
          <div className="material-preview" aria-label="Live material preview">
            {draft.videoClip ? <video className="material-video-preview" aria-label="Video material preview" src={draft.videoClip.dataUrl}
              controls autoPlay muted loop playsInline onError={() => setMessage('This browser could not play the video clip.')} />
              : <MaterialPreview material={draft} shape={shape} lighting={lighting} />}
          </div>
          {!draft.videoClip && <div className="material-preview-caption"><span>Drag to orbit · Scroll to zoom</span>
            <label>Preview lighting<select value={lighting} onChange={event => setLighting(event.target.value as MaterialPreviewLighting)}>
              <option value="studio">Studio</option><option value="daylight">Daylight</option><option value="grazing">Grazing light</option>
            </select></label></div>}
          {!readOnly && <div className="material-editor-actions">
            {editState !== 'saved' && <>
              {savedMaterial && <button type="button" disabled={busy || !dirty} onClick={() => {
                loadDraft(savedMaterial, editingCatalogue, 'Restored the last saved version.')
                setRevertRevision(value => value + 1)
              }}>Revert</button>}
              {publicCatalogue ? <button className="material-save" type="submit"
                aria-describedby={!catalogueSource ? 'material-publish-destination' : undefined}
                disabled={busy || pending || !canManageCatalogue || !draft.productName.trim() || (!!catalogueSource && !dirty)}>{catalogueSource ? 'Save changes' : 'Publish to catalogue'}</button>
                : <button className="material-save" type="submit" disabled={busy || pending}>{busy ? 'Saving...' : 'Save'}</button>}
            </>}
            {publicCatalogue && !canManageCatalogue && !(catalogueDestination && creatingFolder) && <CatalogueSignIn onSignedIn={session => setMessage(
              session.user.role === 'admin' ? 'Signed in. Your draft is ready to publish.' : 'Sign in with a catalogue administrator account.',
            )} />}
            <span role="status" className={editState === 'saved' ? 'material-saved' : undefined}>
              {editState === 'saved' ? <><span aria-hidden="true">✓</span> Saved</> :
                dirty ? 'Unsaved changes' : catalogueSource ? 'Public material' : publicCatalogue ? 'New public material' : 'Local material'}
            </span>
          </div>}
          {publicCatalogue && !catalogueSource && <small id="material-publish-destination">Publish to {catalogueLocation}</small>}
          {!publicCatalogue && !readOnly && <small>Save writes a file to your device and keeps the material in My materials for new models.
            Each saved model includes the local materials it uses. On a new computer or after clearing Habreno site data,
            open a saved model to restore its materials, or use Import material folder to restore your library from backup files.</small>}
          <p className="material-editor-status" role="status">{message}</p>
        </div>
        <div className="material-editor-inspector">
        {readOnly && <details className="material-copy-settings">
          <summary>Copy to My materials</summary>
          <div><p>Destination: My materials{draft.folder && ` / ${draft.folder.replaceAll('/', ' / ')}`}</p>
            {!draft.videoClip && materialMapSlots.some(({ key }) => draft.pbr[key]) && textureSizeField}
            <button className="material-save" type="submit" disabled={busy || pending}>{busy ? 'Saving...' : 'Save as my copy'}</button>
          </div>
        </details>}
        <fieldset disabled={readOnly || busy} aria-label="Material settings">
          <h2>Surface</h2>
          <label>Name<input required maxLength={100} value={draft.productName} onChange={event => update({ productName: event.target.value })} /></label>
          {publicDetails && publicChoices && <MaterialCatalogueFields
            key={JSON.stringify([draft.id, catalogueSource?.manufacturer, catalogueSource?.collection, catalogueSource?.catalogueCategory, revertRevision])}
            details={publicDetails} choices={publicChoices} disabled={busy} onChange={changes => {
              setPublicDetailChanges(value => ({ ...value, ...changes })); setEditState('dirty'); setMessage('')
            }} />}
          {readOnly && catalogueSource && <dl className="material-editor-details">
            <dt>Brand</dt><dd>{catalogueSource.manufacturer}</dd>
            {catalogueSource.collection && <><dt>Collection</dt><dd>{catalogueSource.collection}</dd></>}
            <dt>Category</dt><dd>{materialCategoryLabel(catalogueSource)}</dd>
          </dl>}
          <div className="material-folder-location"><strong>Folder</strong><span>{publicCatalogue || catalogueSource ? 'Catalogue' : 'My materials'}
            {(readOnly ? sourceFolder : inspectorFolder)?.split('/').filter(Boolean).map(part => ` / ${part}`).join('')}</span></div>
          {!editingCatalogue && !readOnly && <>
            <label>Video clip<input type="file" accept=".mp4,.webm,video/mp4,video/webm" disabled={pending}
              onChange={event => { void chooseVideo(event.target.files?.[0]); event.target.value = '' }} /></label>
            <p>MP4 or WebM up to {VIDEO_MATERIAL_MAX_MIB} MB. Loops muted in an object’s Image slot.</p>
            {draft.videoClip && <><p>{draft.videoClip.name}</p>
              <button type="button" onClick={() => update({ videoClip: undefined })}>Remove video</button></>}
          </>}
          {!draft.videoClip && <>
          <label>Base colour<input type="color" value={draft.pbr.baseColor ?? '#ffffff'} onChange={event => updatePbr({ baseColor: event.target.value })} /></label>
          {([
            ['roughness', 'Roughness', 0, 1, .01, .7],
            ['metalness', 'Metalness', 0, 1, .01, 0],
            ['normalStrength', 'Normal strength', 0, 3, .05, 1],
          ] as const).map(([key, label, min, max, step, fallback]) => <label key={key}>{label}
            <div className="material-range"><input aria-label={label} type="range" min={min} max={max} step={step} value={draft.pbr[key] ?? fallback} onChange={event => updatePbr({ [key]: Number(event.target.value) })} />
              <output>{(draft.pbr[key] ?? fallback).toFixed(2)}</output></div>
          </label>)}
          <label className="material-checkbox"><input type="checkbox" disabled={!!processing.normalTextureUrl} checked={draft.pbr.normalFlipY ?? false} onChange={event => updatePbr({ normalFlipY: event.target.checked })} />Flip normal green channel (DirectX map)</label>
          <label className="material-checkbox"><input type="checkbox" checked={draft.pbr.imageBasedLighting ?? false} onChange={event => updatePbr({ imageBasedLighting: event.target.checked })} />Environment reflections</label>
          <h2>Texture scale</h2><p>Real-world size of one texture tile.</p>
          <div className="material-settings-grid">
            {(['realWorldWidthMeters', 'realWorldHeightMeters'] as const).map((key, index) => <label key={key}>{index === 0 ? 'Width (m)' : 'Height (m)'}<input required type="number" min="0.001" max="1000" step="any" value={draft.pbr[key] ?? 1} onChange={event => updatePbr({ [key]: event.target.value === '' ? undefined : Number(event.target.value) })} /></label>)}
          </div>
          <label>Rotation<select value={draft.pbr.rotation ?? 0} onChange={event => updatePbr({ rotation: Number(event.target.value) })}><option value="0">0°</option><option value="90">90°</option><option value="180">180°</option><option value="270">270°</option></select></label>
          <h2>Texture maps</h2>{!readOnly && <>{textureSizeField}<p>{editingCatalogue ? 'The limit applies when you add or replace a map.' :
            'Save resizes every map whose longest edge exceeds this limit.'} PNG, JPEG or WebP.</p></>}
          <div className="material-map-list">
            {materialMapSlots.map(({ key, label, help }) => <div className="material-map" key={key} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); chooseImage(key, event.dataTransfer.files[0]) }}>
              <div className="material-map-thumbnail">{draft.pbr[key] ? /\.ktx2(?:[?#]|$)/i.test(draft.pbr[key]!)
                ? <small>KTX2</small> : <img src={draft.pbr[key]} alt={`${label} map`} /> : <span>+</span>}</div>
              <div><label>{label}<input aria-label={`${label} map`} type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { chooseImage(key, event.target.files?.[0]); event.target.value = '' }} /></label>
                <small>{readOnly ? (draft.pbr[key] ? 'Included' : 'None') : processing[key] ? 'Preparing image...' : help}</small>
                {key === 'roughnessTextureUrl' && draft.pbr[key] && <label className="material-checkbox">
                  <input type="checkbox" checked={draft.pbr.roughnessInvert ?? false}
                    onChange={event => updatePbr({ roughnessInvert: event.target.checked })} />Invert roughness map
                </label>}
                {!readOnly && (draft.pbr[key] || processing[key]) && <button type="button" className="material-map-remove" onClick={() => {
                  delete latest.current[key]; setProcessing({ ...latest.current })
                  const hashes = { ...draft.pbr.textureSourceHashes }; delete hashes[key]
                  updatePbr({ [key]: undefined, textureSourceHashes: hashes })
                }}>Remove {label.toLowerCase()} map</button>}
              </div>
            </div>)}
          </div>
          </>}
        </fieldset></div>
      </form>
    </div>
    {discardAction && <MaterialConfirmation title="Discard your changes?"
      description={`Your latest edits to ${draft.productName.trim() || 'this material'} haven’t been saved.`}
      cancelLabel="Keep editing" confirmLabel="Discard changes" onCancel={() => setDiscardAction(null)}
      onConfirm={() => { setDiscardAction(null); discardAction() }} />}
    {removalTarget && isLocalMaterial(removalTarget) && <MaterialConfirmation title={`Remove ${removalTarget.productName}?`}
      description={`This removes the material from your browser library. Saved houses and material files keep their copies.${draft.id === removalTarget.id && dirty ? ' Your unsaved edits will be discarded.' : ''}`}
      cancelLabel="Cancel" confirmLabel="Remove from My materials" onCancel={() => setRemovalTarget(null)}
      onConfirm={() => { void removePersonalMaterial(removalTarget) }} />}
    {removalTarget && !isLocalMaterial(removalTarget) && canManageCatalogue && <MaterialConfirmation title={`Remove ${removalTarget.productName}?`}
      description={catalogueSource?.id === removalTarget.id && dirty
        ? 'Removing this material discards its unsaved edits. Houses using it keep their finish.'
        : 'Houses using this material keep their finish. You can restore it under Show removed materials.'}
      cancelLabel="Cancel" confirmLabel="Remove from catalogue" onCancel={() => setRemovalTarget(null)}
      onConfirm={() => { setRemovalTarget(null); void changeCatalogueMaterial({ action: 'set-removed', id: removalTarget.id, removed: true }) }} />}
  </section>
}
