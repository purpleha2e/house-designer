import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { PortalRequestError } from '../assetPortalClient'
import type { ModelDefinition } from '../models/modelLibrary'
import { materialLabelChoices as catalogueLabelChoices } from '../materials/materialCatalogueMetadata'
import { ObjectInspector } from './ObjectInspector'
import { ObjectUploadForm } from './ObjectUploadForm'
import { ToolbarIcon } from './ToolbarIcon'
import { BuilderDialog } from './ObjectBuilder'
import { EditorDialog } from './EditorDialog'
import {
  buildModelLibraryFolders as modelFolders, compareModelLibraryFolders as folderOrder, type ModelLibraryFolder as Folder,
  getModelCatalogueFolder, getModelLibraryRoot, getModelLibrarySection, isOpeningModel, matchesModelSearch, matchesModelTags, normalizeModelTag,
  type ModelLibraryRoot,
} from '../models/modelLibrarySections'
import { getModelBuilderType, modelPlacementOptions, normalizeObjectFolder, objectBuilderOptions, readModelPlacement, readObjectCatalogueEntry, readObjectCatalogueFolder,
  type ObjectBuilderType, type ObjectCatalogue, type ObjectCatalogueEntry } from '../models/objectCatalogue'
import { readObjectBrowserView, saveObjectBrowserView, type ObjectBrowserView } from '../models/objectBrowserPreferences'

type ModelSelectorProps = {
  inert?: boolean
  initialRoot?: ModelLibraryRoot
  initialFolder?: string
  adminToken?: string
  modelAssetVersion: number
  models: ModelDefinition[]
  recentObjectIds: string[]
  publicCatalogue: ObjectCatalogue
  publicObjectFolders: string[]
  personalCatalogue: ObjectCatalogue
  onClose: () => void
  onRefreshModels: () => void
  onSelectModel: (modelId: string) => void
  onBuild: (type: ObjectBuilderType, folder: string | undefined, root: ModelLibraryRoot) => void
  onEdit: (model: ModelDefinition) => void
  onUploadPublicModel: (data: FormData, token: string) => Promise<ModelDefinition>
  onImportPersonalModel: (data: FormData) => Promise<ModelDefinition>
  onSignIn: (expiredToken: string) => void
  onUpdatePublic: (id: string, entry: ObjectCatalogueEntry, token: string) => Promise<unknown>
  onCreatePublicFolder: (path: string, token: string) => Promise<void>
  onUpdatePersonal: (id: string, entry: ObjectCatalogueEntry) => void
}

const thumbnailKey = 'houseDesignerObjectThumbnails'
const personalFoldersKey = 'houseDesignerPersonalObjectFolders'
const objectDragType = 'application/x-house-designer-catalogue-object'
type PersonalThumbnail = { id: string; design: string; image: string }

function personalThumbnailDesign(model: ModelDefinition) {
  return 'studio-ibl-v2:' + JSON.stringify(model.windowDesign ?? model.doorDesign ?? model.pictureFrameDesign ?? model.kitchenUnitDesign ?? model.stairDesign)
}

function readPersonalThumbnails(): PersonalThumbnail[] {
  try {
    const stored = JSON.parse(localStorage.getItem(thumbnailKey) ?? '[]')
    return Array.isArray(stored) ? stored.filter(item => item && typeof item.id === 'string' &&
      typeof item.design === 'string' && typeof item.image === 'string' && item.image.startsWith('data:image/webp;')) : []
  } catch { return [] }
}

function readPersonalFolders(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(personalFoldersKey) ?? '[]')
    return Array.isArray(stored) ? stored.filter((path): path is string => typeof path === 'string' && !!path && path.length <= 240) : []
  } catch { return [] }
}

function folderPaths(folders: Folder[]): string[] {
  return folders.flatMap(folder => [folder.path, ...folderPaths([...folder.children.values()].sort(folderOrder))])
}

export function ModelSelector({
  inert, initialRoot, initialFolder, adminToken, modelAssetVersion, models, recentObjectIds, publicCatalogue, publicObjectFolders, personalCatalogue,
  onClose, onRefreshModels, onSelectModel, onBuild, onEdit, onUploadPublicModel, onImportPersonalModel, onSignIn, onUpdatePublic, onCreatePublicFolder, onUpdatePersonal,
}: ModelSelectorProps) {
  const [remembered] = useState(() => initialRoot ? null : readObjectBrowserView())
  const [root, setRoot] = useState(initialRoot ?? remembered?.root ?? 'public')
  const [folder, setFolder] = useState(initialFolder ?? remembered?.folder ?? '')
  const [view, setView] = useState<'filter' | 'hierarchy'>(remembered?.view ?? 'hierarchy')
  const [search, setSearch] = useState(remembered?.search ?? '')
  const [text, setText] = useState('')
  const [tags, setTags] = useState<string[]>(remembered?.tags ?? [])
  const [building, setBuilding] = useState(false)
  const [personalFolders, setPersonalFolders] = useState(readPersonalFolders)
  const [folderDraft, setFolderDraft] = useState<string | null>(null)
  const [folderError, setFolderError] = useState('')
  const [uploadTarget, setUploadTarget] = useState<ModelLibraryRoot | null>(null)
  const [destination, setDestination] = useState('')
  const [moveFolder, setMoveFolder] = useState('')
  const [newFolderPath, setNewFolderPath] = useState('')
  const [managedId, setManagedId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(remembered?.selectedId ?? null)
  const [details, setDetails] = useState<{ id: string; name: string; tags: string; placement?: ModelDefinition['placement'] } | null>(null)
  const [detailsError, setDetailsError] = useState('')
  const [removalTarget, setRemovalTarget] = useState<ModelDefinition | null>(null)
  const [showRemoved, setShowRemoved] = useState(remembered?.showRemoved ?? false)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<{ message: string; expiredToken?: string } | null>(null)
  const [moveStatus, setMoveStatus] = useState('')
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropFolder, setDropFolder] = useState<string | null>(null)
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>(() => remembered?.expandedFolders ?? {})
  const [personalThumbnails, setPersonalThumbnails] = useState(readPersonalThumbnails)
  const tagInput = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const scrollTop = useRef(remembered?.scrollTop ?? 0)
  const savedView = useRef<Omit<ObjectBrowserView, 'scrollTop'> | null>(null)
  const dialog = useRef<HTMLElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const editForm = useRef<HTMLFormElement>(null)
  const tagInputId = useId()
  const folderSuggestionsId = useId()
  const nextTag = normalizeModelTag(text)
  const searchTerms = normalizeModelTag(search).split(' ').filter(Boolean)
  const publicAdminToken = root === 'public' ? adminToken : undefined
  const uploading = uploadTarget !== null && (uploadTarget === 'mine' || !!publicAdminToken)
  const canManage = root === 'mine' || !!publicAdminToken
  const libraryLabel = root === 'mine' ? 'My objects' : 'the catalogue'
  const catalogue = root === 'mine' ? personalCatalogue : publicCatalogue
  const savedFolders = root === 'mine' ? personalFolders : publicObjectFolders
  const recentModels = recentObjectIds.flatMap(id => {
    const model = models.find(candidate => candidate.id === id)
    const modelCatalogue = model && getModelLibraryRoot(model) === 'mine' ? personalCatalogue : publicCatalogue
    return model && !modelCatalogue[id]?.removed ? [model] : []
  })
  const libraryModels = useMemo(
    () => models.filter(model => getModelLibraryRoot(model) === root)
      .sort((a, b) => a.name.localeCompare(b.name)),
    [models, root],
  )
  const moveFolders = useMemo(
    () => canManage ? folderPaths(modelFolders(libraryModels, catalogue, savedFolders)) : [],
    [canManage, libraryModels, catalogue, savedFolders],
  )
  const uploadBrands = useMemo(() => catalogueLabelChoices(
    (uploadTarget === 'public' ? libraryModels : models).map(model => model.catalogueDetails?.brand),
  ), [uploadTarget, libraryModels, models])
  const visibleModels = libraryModels.filter(model => {
    const path = getModelCatalogueFolder(model, catalogue[model.id]).toLowerCase()
    const current = folder.toLowerCase()
    return (!catalogue[model.id]?.removed || (canManage && showRemoved)) &&
      (!current || path === current || path.startsWith(current + '/')) &&
      (!searchTerms.length || matchesModelSearch(model, searchTerms, path)) &&
      (view !== 'filter' || !tags.length || matchesModelTags(model, tags, path))
  })
  const visibleFolders = view === 'hierarchy' ? modelFolders(visibleModels, catalogue,
    savedFolders.filter(path => {
      const lower = path.toLowerCase()
      return (!folder || lower === folder.toLowerCase() || lower.startsWith(folder.toLowerCase() + '/')) &&
        searchTerms.every(term => normalizeModelTag(path).includes(term))
    })) : []
  const suggestedFolders = [...new Set([
    ...objectBuilderOptions.map(option => option.folder),
    ...personalFolders,
    ...publicObjectFolders,
    ...models.map(model =>
      getModelCatalogueFolder(model, getModelLibraryRoot(model) === 'mine' ? personalCatalogue[model.id] : publicCatalogue[model.id])),
  ])].sort((a, b) => a.localeCompare(b))
  const managed = canManage && libraryModels.find(model => model.id === managedId)
  const currentFolder = managed ? getModelCatalogueFolder(managed, catalogue[managed.id]) : ''
  const movePath = moveFolder || normalizeObjectFolder(newFolderPath)
  const canMove = !!movePath && movePath.toLowerCase() !== currentFolder.toLowerCase() && !busy
  const selected = visibleModels.find(model => model.id === selectedId && !catalogue[model.id]?.removed)
  const dragged = canManage && libraryModels.find(model => model.id === draggedId && !catalogue[model.id]?.removed)
  const draggedFrom = dragged ? getModelCatalogueFolder(dragged, catalogue[dragged.id]).toLowerCase() : ''
  const previewsById = useMemo(() => new Map(personalThumbnails.map(thumbnail => [thumbnail.id, thumbnail])), [personalThumbnails])

  function previewUrl(model: ModelDefinition) {
    const cached = previewsById.get(model.id)
    return model.previewUrl ?? (cached && cached.design === personalThumbnailDesign(model) ? cached.image : undefined)
  }

  function savePersonalThumbnail(model: ModelDefinition, image: string) {
    if (!image.startsWith('data:image/webp;')) return
    const thumbnails = [{ id: model.id, design: personalThumbnailDesign(model), image },
      ...personalThumbnails.filter(thumbnail => thumbnail.id !== model.id)].slice(0, 40)
    setPersonalThumbnails(thumbnails)
    try { localStorage.setItem(thumbnailKey, JSON.stringify(thumbnails)) } catch { /* The browser can still show it for this session. */ }
  }

  useLayoutEffect(() => {
    savedView.current = { root, folder, view, search, tags, expandedFolders, selectedId, showRemoved }
  }, [root, folder, view, search, tags, expandedFolders, selectedId, showRemoved])

  useLayoutEffect(() => {
    if (results.current) results.current.scrollTop = remembered?.scrollTop ?? 0
  }, [remembered])

  useEffect(() => {
    const save = () => {
      if (savedView.current) saveObjectBrowserView({ ...savedView.current, scrollTop: scrollTop.current })
    }
    window.addEventListener('pagehide', save)
    return () => { save(); window.removeEventListener('pagehide', save) }
  }, [])

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    dialog.current?.querySelector<HTMLElement>('[aria-label="Close model selector"]')?.focus()
    return () => { if (previous?.isConnected) previous.focus() }
  }, [])

  useEffect(() => {
    if (!dropFolder || view !== 'hierarchy') return
    const timer = window.setTimeout(() => setExpandedFolders(current =>
      current[dropFolder] ? current : { ...current, [dropFolder]: true }), 450)
    return () => window.clearTimeout(timer)
  }, [dropFolder, view])

  function changeLibrary(nextRoot: ModelLibraryRoot) {
    if (results.current) results.current.scrollTop = 0
    setRoot(nextRoot)
    setFolder('')
    setManagedId(null)
    setSelectedId(null)
    setBuilding(false)
    setFolderDraft(null)
    setUploadTarget(null)
    setShowRemoved(false)
    setSearch('')
    setExpandedFolders({})
    setSaveError(null)
    setMoveStatus('')
  }

  function beginBuild(path: string) {
    if (results.current) results.current.scrollTop = 0
    setDestination(path)
    setFolderDraft(null)
    setBuilding(true)
    setUploadTarget(null)
    setManagedId(null)
    setSelectedId(null)
    setSaveError(null)
    setMoveStatus('')
  }

  function beginUpload(target: ModelLibraryRoot) {
    if (target !== root) changeLibrary(target)
    setBuilding(false)
    setFolderDraft(null)
    setManagedId(null)
    setSaveError(null)
    setMoveStatus('')
    setUploadTarget(target)
    requestAnimationFrame(() => {
      const form = dialog.current?.querySelector('.object-upload-form')
      if (form && !form.contains(document.activeElement)) form.querySelector<HTMLInputElement>('input[name="productName"]')?.focus()
    })
  }

  function revealCatalogueFolder(path: string) {
    const segments = path.split('/')
    const opened = Object.fromEntries(segments.map((_, index) => [segments.slice(0, index + 1).join('/'), true]))
    setExpandedFolders(current => ({ ...current, ...opened }))
  }

  async function createFolder() {
    if (!canManage || busy) return
    const path = root === 'mine' ? normalizeObjectFolder(folderDraft ?? '') : readObjectCatalogueFolder(folderDraft)
    if (!path) {
      setFolderError('Enter a valid folder path.')
      return
    }
    const stored = root === 'mine' ? readPersonalFolders() : publicObjectFolders
    const existing = folderPaths(modelFolders(libraryModels, catalogue, stored))
    const lower = path.toLowerCase()
    if (existing.some(item => item.toLowerCase() === lower)) {
      setFolderError('This folder already exists.')
      return
    }
    const parent = existing.filter(item => lower.startsWith(item.toLowerCase() + '/')).sort((a, b) => b.length - a.length)[0]
    const canonical = parent ? parent + path.slice(parent.length) : path
    try {
      if (root === 'mine') {
        const next = [...stored, canonical]
        localStorage.setItem(personalFoldersKey, JSON.stringify(next))
        setPersonalFolders(next)
      } else if (publicAdminToken) {
        setBusy(true)
        await onCreatePublicFolder(canonical, publicAdminToken)
      }
    } catch (error) {
      if (publicAdminToken && error instanceof PortalRequestError && error.status === 401)
        setSaveError({ expiredToken: publicAdminToken, message: error.message })
      else setFolderError(root === 'mine' ? 'This browser could not save the folder.' :
        error instanceof Error ? error.message : 'Could not create the catalogue folder.')
      return
    } finally {
      if (root === 'public') setBusy(false)
    }
    setFolderDraft(null)
    setSearch('')
    setFolder('')
    setView('hierarchy')
    revealCatalogueFolder(canonical)
    setMoveStatus(`Created ${canonical.replaceAll('/', ' / ')}.`)
  }

  async function saveUpload(data: FormData) {
    const token = uploadTarget === 'public' ? publicAdminToken : undefined
    if (busy || !uploadTarget || (uploadTarget === 'public' && !token)) return
    setBusy(true)
    setSaveError(null)
    try {
      const model = token ? await onUploadPublicModel(data, token) : await onImportPersonalModel(data)
      setUploadTarget(null)
      setSearch('')
      setTags([])
      setFolder('')
      setView('hierarchy')
      setSelectedId(model.id)
      revealCatalogueFolder(getModelCatalogueFolder(model))
      setMoveStatus(token ? `Published ${model.name} to the catalogue.` : `Imported ${model.name} to My objects.`)
    } catch (error) {
      if (token && error instanceof PortalRequestError && error.status === 401) {
        setSaveError({ expiredToken: token, message: error.message })
        return
      }
      throw error
    } finally { setBusy(false) }
  }

  function openCatalogueForm(model: ModelDefinition) {
    if (results.current) results.current.scrollTop = 0
    const path = getModelCatalogueFolder(model, catalogue[model.id])
    setManagedId(model.id)
    setMoveFolder(moveFolders.find(candidate => candidate.toLowerCase() === path.toLowerCase()) ?? path)
    setNewFolderPath('')
    setBuilding(false)
    setFolderDraft(null)
    setSaveError(null)
    setMoveStatus('')
    requestAnimationFrame(() => editForm.current?.querySelector<HTMLElement>('select, .object-browser-cancel')?.focus())
  }

  async function updateEntry(model: ModelDefinition, entry: ObjectCatalogueEntry) {
    if (!canManage || busy) return
    setBusy(true)
    setSaveError(null)
    setMoveStatus('')
    try {
      if (root === 'mine') onUpdatePersonal(model.id, entry)
      else if (publicAdminToken) await onUpdatePublic(model.id, entry, publicAdminToken)
      if (entry.folder) {
        setMoveStatus(`Moved ${model.name} to ${entry.folder.replaceAll('/', ' / ')}.`)
        revealCatalogueFolder(entry.folder)
      } else {
        setMoveStatus(entry.removed ? `Removed ${model.name} from ${libraryLabel}.` : `Restored ${model.name} to ${libraryLabel}.`)
      }
      setManagedId(null)
    } catch (error) {
      setSaveError({
        message: error instanceof Error ? error.message : String(error),
        expiredToken: error instanceof PortalRequestError && error.status === 401 ? publicAdminToken : undefined,
      })
    } finally { setBusy(false) }
  }

  function endObjectDrag() {
    setDraggedId(null)
    setDropFolder(null)
  }

  function folderDropHandlers(path: string) {
    if (!canManage) return {}
    const accepts = (event: DragEvent<HTMLElement>) =>
      dragged && !busy && draggedFrom !== path.toLowerCase() && event.dataTransfer.types.includes(objectDragType)
    return {
      'data-drop-folder': path,
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!accepts(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setDropFolder(path)
      },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
        setDropFolder(current => current === path ? null : current)
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!dragged || !accepts(event) || event.dataTransfer.getData(objectDragType) !== dragged.id) return
        event.preventDefault()
        endObjectDrag()
        void updateEntry(dragged, { folder: path })
      },
    }
  }

  function renderModels(items: ModelDefinition[]) {
    return <div className="model-grid">{items.map(model => {
      const removed = catalogue[model.id]?.removed
      const thumbnail = previewUrl(model)
      const editable = Boolean(getModelBuilderType(model))
      const canDrag = canManage && !busy && !uploading && !removed
      return <div className="model-option-wrap" key={model.id}>
        <button type="button" className="model-option" disabled={busy || removed || uploading} aria-pressed={selected?.id === model.id} draggable={canDrag}
          onDragStart={event => {
            if (!canDrag) { event.preventDefault(); return }
            event.dataTransfer.setData(objectDragType, model.id)
            event.dataTransfer.effectAllowed = 'move'
            setDraggedId(model.id)
          }}
          onDragEnd={endObjectDrag}
          onClick={event => {
            setSelectedId(model.id); setBuilding(false)
            if (event.detail === 0) requestAnimationFrame(() => addButton.current?.focus())
          }}>
          {thumbnail ? (
            <span className="model-option-preview-image"><img src={thumbnail} alt="" loading="lazy" decoding="async" draggable={false} /></span>
          ) : (
            <span className={`model-option-preview${model.shape === 'round' || model.shape === 'light' ? ' round' : ''}`}
              style={{ '--model-color': model.color } as CSSProperties} />
          )}
          <span className="model-option-name" title={model.name}>{model.name}{removed ? ' (removed)' : ''}</span>
        </button>
        {canManage && !removed && <button type="button" className="model-option-edit model-option-icon" disabled={busy || uploading}
          title={`Edit ${model.name}`}
          onClick={() => {
            if (editable) onEdit(model)
            else {
              setDetails({ id: model.id, name: model.name, tags: model.tags?.join(', ') ?? '',
                placement: !isOpeningModel(model) && !model.isLight && model.objectType !== 'stairs' ? model.placement ?? 'floor' : undefined })
              setDetailsError('')
            }
          }} aria-label={editable ? `Edit ${model.doorDesign ? 'door' : model.pictureFrameDesign ? 'frame' :
            model.kitchenUnitDesign ? 'unit' : model.stairDesign ? 'stair variety' : 'variety'} ${model.name}` : `Edit ${model.name}`}><ToolbarIcon name="pen" /></button>}
        {canManage && (removed
          ? <button type="button" className="model-option-edit" disabled={busy || uploading}
              aria-label={`Restore ${model.name} to ${libraryLabel}`} onClick={() => void updateEntry(model, { removed: false })}>Restore</button>
          : <button type="button" className="model-option-edit model-option-icon model-option-remove" disabled={busy || uploading}
              aria-label={`Remove ${model.name} from ${libraryLabel}`} title={`Remove from ${libraryLabel}`}
              onClick={() => setRemovalTarget(model)}><ToolbarIcon name="trash" /></button>)}
      </div>
    })}</div>
  }

  function renderFolder(node: Folder) {
    const revealFolder = folder === node.path || folder.startsWith(node.path + '/')
    const open = Object.hasOwn(expandedFolders, node.path) ? expandedFolders[node.path] : revealFolder || !!searchTerms.length
    return <details key={node.path} className="model-selector-type" open={open}>
      <summary className={dragged && dropFolder === node.path ? 'object-browser-drop-active' : undefined}
        {...folderDropHandlers(node.path)}
        onClick={event => {
          event.preventDefault()
          setExpandedFolders(current => ({ ...current, [node.path]: !open }))
        }}>{node.name}</summary>
      <div className="object-browser-folder">
        {canManage && <select className="model-option-edit" aria-label={`Build in ${node.path}`}
          disabled={busy || uploading} value="" onChange={event => {
            const builder = objectBuilderOptions.find(option => option.type === event.currentTarget.value)
            if (builder) onBuild(builder.type, node.path, root)
          }}>
          <option value="" disabled hidden>New…</option>
          {objectBuilderOptions.map(option => <option key={option.type} value={option.type}>{option.label}</option>)}
        </select>}
        {node.models.length > 0 && renderModels(node.models)}
        {[...node.children.values()].sort(folderOrder).map(renderFolder)}
      </div>
    </details>
  }

  return <><section ref={dialog} inert={inert || (!!details && canManage)} className="model-selector" role="dialog" aria-modal="true" aria-labelledby="model-selector-title"
      onClick={event => event.stopPropagation()} onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Escape' && !busy) { event.preventDefault(); onClose() }
        if (event.key === 'Tab') {
          const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),input:not(:disabled),summary,a[href]')]
            .filter(control => control.getClientRects().length > 0)
          const first = controls[0], last = controls.at(-1)
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
        }
      }}>
      <header>
        <h2 id="model-selector-title">Object browser</h2>
        <div className="model-selector-actions">
          <button type="button" disabled={busy} onClick={onRefreshModels}>Refresh</button>
          <button type="button" disabled={busy} aria-label="Close model selector" onClick={onClose}>Close</button>
        </div>
      </header>
      {recentModels.length > 0 && !uploading && <section className="object-browser-recents" aria-label="Recently added">
        <h3>Recently added</h3>
        <ul>{recentModels.map(model => <li key={model.id}>
          <span title={model.name}>{model.name}</span>
          <button type="button" aria-label={`Add ${model.name} to scene`} title={`Add ${model.name} to scene`}
            disabled={busy} onClick={() => onSelectModel(model.id)}>+</button>
        </li>)}</ul>
      </section>}
      {saveError && <div className="object-browser-error">
        <div role="alert">
          <strong>{saveError.expiredToken ? 'Sign in again to save catalogue changes' : 'Couldn’t save the catalogue change'}</strong>
          <p>{saveError.expiredToken ? 'Your catalogue session has ended. Sign in, then reopen the Object Browser to retry the change.' : saveError.message}</p>
        </div>
        {saveError.expiredToken && <button type="button" className="object-browser-add" onClick={() => {
          if (saveError.expiredToken) onSignIn(saveError.expiredToken)
        }}>Sign in</button>}
      </div>}
      <div className={`model-selector-body${uploading ? ' is-uploading' : ''}`}>
      <div className="model-selector-results" ref={results} onScroll={event => { scrollTop.current = event.currentTarget.scrollTop }}>
      <div className="model-selector-controls">
        <div className="model-selector-library-row">
          <label>Library<select value={root} disabled={busy || uploading} onChange={event => changeLibrary(event.currentTarget.value as ModelLibraryRoot)}>
            <option value="public">Catalogue</option><option value="mine">My objects</option>
          </select></label>
          {canManage && <div className="object-browser-actions">
            {publicAdminToken && <button type="button" className="model-library-builder" disabled={busy || uploading}
              onClick={() => beginUpload('public')}>Upload public model</button>}
            <button type="button" className="model-library-builder" disabled={busy || uploading}
              onClick={() => {
                setFolderDraft(folder ? folder + '/' : '')
                setFolderError('')
                setBuilding(false)
                setManagedId(null)
                setSaveError(null)
                setMoveStatus('')
              }}>+ New folder</button>
            <button type="button" className="model-library-builder" disabled={busy || uploading}
              onClick={() => beginBuild(folder)}>+ New object</button>
            <button type="button" className="model-library-builder" disabled={busy || uploading} onClick={() => beginUpload('mine')}>Import model</button>
          </div>}
        </div>
        <input className="model-selector-search" type="search" aria-label="Search objects" placeholder="Search objects…"
          value={search} onChange={event => { setSearch(event.target.value); setExpandedFolders({}) }} />
        <nav className="model-selector-tabs" aria-label="Browse mode">
          <button type="button" aria-pressed={view === 'filter'} onClick={() => setView('filter')}>Filter</button>
          <button type="button" aria-pressed={view === 'hierarchy'} onClick={() => setView('hierarchy')}>Browse folders</button>
        </nav>
        {canManage && <p>Drag an object onto a folder to move it.</p>}
      </div>
        <datalist id={folderSuggestionsId}>{suggestedFolders.map(path => <option key={path} value={path} />)}</datalist>
        <div role="status" className="object-browser-move-status">{moveStatus}</div>
        {canManage && folderDraft !== null && <form className="object-browser-form" onSubmit={event => {
          event.preventDefault()
          void createFolder()
        }}>
          <label>{root === 'mine' ? 'Folder path in My objects' : 'Catalogue folder path'}<input autoFocus disabled={busy}
            maxLength={240} value={folderDraft} placeholder="Kitchen/Cabinets"
            onChange={event => { setFolderDraft(event.target.value); setFolderError('') }} /></label>
          {folderError && <p role="alert">{folderError}</p>}
          <div className="object-browser-actions">
            <button type="submit" disabled={busy || !normalizeObjectFolder(folderDraft)}>Create folder</button>
            <button type="button" disabled={busy} onClick={() => setFolderDraft(null)}>Cancel</button>
          </div>
        </form>}
        {building && <section className="object-browser-form" aria-label="Create an object">
          <label>{root === 'mine' ? 'Folder in My objects' : 'Catalogue folder'}<input list={folderSuggestionsId} value={destination} maxLength={240}
            placeholder="Use the builder’s default folder" onChange={event => setDestination(event.currentTarget.value)} /></label>
          <div className="object-browser-actions">
            {objectBuilderOptions.map(option => <button type="button" key={option.type}
              onClick={() => onBuild(option.type, normalizeObjectFolder(destination) || (option.type === 'doors' ? undefined : option.folder), root)}>{option.label}</button>)}
            <button type="button" onClick={() => setBuilding(false)}>Cancel</button>
          </div>
        </section>}
        {managed && <form ref={editForm} className="object-browser-form" onSubmit={event => {
          event.preventDefault()
          if (canMove) void updateEntry(managed, { folder: movePath })
        }}>
          <strong>{managed.name}</strong>
          <label>{root === 'mine' ? 'Folder in My objects' : 'Catalogue folder'}
            <select value={moveFolder} disabled={busy} onChange={event => setMoveFolder(event.currentTarget.value)}>
              {moveFolders.map(path => <option key={path} value={path}>{path.replaceAll('/', ' / ')}</option>)}
              <option value="">New folder…</option>
            </select>
          </label>
          {!moveFolder && <label>New folder path<input value={newFolderPath} maxLength={240}
            placeholder="Kitchen/Cabinets" disabled={busy} onChange={event => setNewFolderPath(event.currentTarget.value)} /></label>}
          <div className="object-browser-actions">
            <button type="submit" disabled={!canMove}>{busy ? 'Saving…' : 'Move to folder'}</button>
            <button type="button" className="object-browser-cancel" disabled={busy}
              onClick={() => { setManagedId(null); setSaveError(null) }}>Cancel</button>
          </div>
        </form>}
        {(folder || canManage) && <div className="object-browser-actions object-browser-scope">
          {folder && <button type="button" className="model-option-edit" onClick={() => setFolder('')}>All folders</button>}
          {folder && <span>{folder.replaceAll('/', ' / ')}</span>}
          {canManage && <label><input type="checkbox" checked={showRemoved} onChange={event => setShowRemoved(event.currentTarget.checked)} /> Show removed</label>}
        </div>}
        {view === 'filter' && <div className="model-selector-filter">
          <form onSubmit={event => {
            event.preventDefault()
            if (!nextTag || tags.includes(nextTag)) return
            setTags([...tags, nextTag])
            setText('')
            tagInput.current?.focus()
          }}>
            <label htmlFor={tagInputId}>Tags</label>
            <input ref={tagInput} id={tagInputId} type="text" value={text}
              onChange={event => setText(event.currentTarget.value)} placeholder="e.g. sofa or oak" />
            <button type="submit" aria-label="Add tag" title="Add tag" disabled={!nextTag || tags.includes(nextTag)}>+</button>
          </form>
          {tags.length > 0 && <ul aria-label="Active tags" className="model-selector-tags">{tags.map(tag => <li key={tag}>
            <button type="button" aria-label={`Remove tag ${tag}`} onClick={() => {
              setTags(tags.filter(item => item !== tag))
              tagInput.current?.focus()
            }}>{tag}<span aria-hidden="true">×</span></button>
          </li>)}</ul>}
        </div>}
        {!visibleModels.length && !visibleFolders.length ? <p className="model-selector-empty" role="status">
          {searchTerms.length || (tags.length && view === 'filter') ? 'No matching objects.' : root === 'mine' ? 'No objects in this folder.' : 'No objects in this part of the catalogue.'}
        </p> : view === 'filter' ? renderModels(visibleModels) : visibleFolders.map(renderFolder)}
      </div>
      <aside className="object-browser-preview" aria-label="Selected object preview">
      {uploading ? <ObjectUploadForm personal={uploadTarget === 'mine'} folders={moveFolders} brands={uploadBrands}
        initialFolder={moveFolders.includes(folder) ? folder : ''} busy={busy}
        onSubmit={saveUpload} onCancel={() => { setUploadTarget(null); setSaveError(null) }} /> :
      dragged && (view === 'filter' || searchTerms.length > 0 || folder) ? <div className="object-browser-drop-list">
        <h3>Move {dragged.name} to a folder</h3>
        <ul>{moveFolders.filter(path => path.toLowerCase() !== draggedFrom).map(path =>
          <li key={path} className={dropFolder === path ? 'object-browser-drop-active' : undefined} {...folderDropHandlers(path)}>
            {path.replaceAll('/', ' / ')}
          </li>)}</ul>
      </div> : selected ? <ObjectInspector model={selected}
        folder={getModelCatalogueFolder(selected, catalogue[selected.id])} modelAssetVersion={modelAssetVersion}
        onThumbnail={root === 'mine' && !previewUrl(selected) ? image => savePersonalThumbnail(selected, image) : undefined}>
        {getModelLibrarySection(selected) === 'openings' && <p>After adding, click a compatible wall or roof.</p>}
        <div className="object-browser-actions">
          <button ref={addButton} type="button" className="object-browser-add" disabled={busy} onClick={() => onSelectModel(selected.id)}>Add to scene</button>
          {canManage && <button type="button" className="model-option-edit" disabled={busy}
            onClick={() => openCatalogueForm(selected)}>Move to folder…</button>}
        </div>
      </ObjectInspector> : <div className="object-browser-preview-viewport object-browser-preview-empty">Select an object to preview it.</div>}
      </aside>
      </div>
    </section>
    {removalTarget && <EditorDialog title={`Remove ${removalTarget.name}?`}
      message={`This removes the object from ${libraryLabel}. Houses using it keep the model.`}
      cancelLabel="Cancel" acceptLabel={`Remove from ${libraryLabel}`} destructive
      onDecision={decision => {
        setRemovalTarget(null)
        if (decision.action === 'accept') void updateEntry(removalTarget, { removed: true })
      }} />}
    {details && canManage && <BuilderDialog title="Edit object" busy={busy} onClose={() => setDetails(null)}>
      <form onSubmit={async event => {
        event.preventDefault()
        if (busy || !details.name.trim()) return
        const current = libraryModels.find(model => model.id === details.id)?.placement ?? 'floor'
        const entry = { name: details.name.trim(), tags: [...new Set(details.tags.split(',').map(tag => tag.trim()).filter(Boolean))],
          ...(details.placement && details.placement !== current && { placement: details.placement }) }
        if (!readObjectCatalogueEntry(entry)) { setDetailsError('Use up to 50 tags, each at most 100 characters long.'); return }
        setBusy(true)
        try {
          if (root === 'mine') onUpdatePersonal(details.id, entry)
          else if (publicAdminToken) await onUpdatePublic(details.id, entry, publicAdminToken)
          setDetails(null)
        } catch (error) { setDetailsError(error instanceof Error ? error.message : String(error)) }
        finally { setBusy(false) }
      }}>
        <fieldset className="object-builder-settings" disabled={busy}>
          <label>Object name<input required maxLength={160} value={details.name} onChange={e => setDetails({ ...details, name: e.target.value })} /></label>
          <label>Tags (comma separated)<input value={details.tags} onChange={e => setDetails({ ...details, tags: e.target.value })} /></label>
          {details.placement && <label>Placement<select value={details.placement}
            onChange={event => setDetails({ ...details, placement: readModelPlacement(event.currentTarget.value) })}>
            {Object.entries(modelPlacementOptions).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
          </select></label>}
        </fieldset>
        <footer className="object-builder-footer">{detailsError && <span role="alert">{detailsError}</span>}
          <button type="submit" className="primary" data-default-save disabled={busy || !details.name.trim()}>Save</button></footer>
      </form>
    </BuilderDialog>}</>
}
