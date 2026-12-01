import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { PortalRequestError } from '../assetPortalClient'
import type { ModelDefinition } from '../models/modelLibrary'
import { materialLabelChoices as catalogueLabelChoices } from '../materials/materialCatalogueMetadata'
import { ObjectInspector } from './ObjectInspector'
import { ObjectUploadForm } from './ObjectUploadForm'
import { ToolbarIcon } from './ToolbarIcon'
import {
  getModelCatalogueFolder, getModelLibraryRoot, getModelLibrarySection, matchesModelTags, normalizeModelTag,
  type ModelLibraryRoot,
} from '../models/modelLibrarySections'
import { getModelBuilderType, normalizeObjectFolder, objectBuilderOptions, type ObjectBuilderType, type ObjectCatalogue, type ObjectCatalogueEntry } from '../models/objectCatalogue'
import { readObjectBrowserView, saveObjectBrowserView, type ObjectBrowserView } from '../models/objectBrowserPreferences'

type ModelSelectorProps = {
  initialRoot?: ModelLibraryRoot
  initialFolder?: string
  focusOpenings?: boolean
  adminToken?: string
  modelAssetVersion: number
  models: ModelDefinition[]
  recentObjectIds: string[]
  publicCatalogue: ObjectCatalogue
  personalCatalogue: ObjectCatalogue
  onClose: () => void
  onRefreshModels: () => void
  onSelectModel: (modelId: string) => void
  onBuild: (type: ObjectBuilderType, folder: string) => void
  onEdit: (model: ModelDefinition) => void
  onUploadPublicModel: (data: FormData, token: string) => Promise<ModelDefinition>
  onImportPersonalModel: (data: FormData) => Promise<ModelDefinition>
  onSignIn: (expiredToken: string) => void
  onUpdatePublic: (id: string, entry: ObjectCatalogueEntry, token: string) => Promise<void>
  onUpdatePersonal: (id: string, entry: ObjectCatalogueEntry) => void
}

type Folder = { name: string; path: string; children: Map<string, Folder>; models: ModelDefinition[] }

const folderOrder = (left: Folder, right: Folder) => left.name.localeCompare(right.name)
const thumbnailKey = 'houseDesignerObjectThumbnails'
const objectDragType = 'application/x-house-designer-catalogue-object'
type PersonalThumbnail = { id: string; design: string; image: string }

function personalThumbnailDesign(model: ModelDefinition) {
  return 'studio-ibl:' + JSON.stringify(model.windowDesign ?? model.doorDesign ?? model.pictureFrameDesign ?? model.kitchenUnitDesign ?? model.stairDesign)
}

function readPersonalThumbnails(): PersonalThumbnail[] {
  try {
    const stored = JSON.parse(localStorage.getItem(thumbnailKey) ?? '[]')
    return Array.isArray(stored) ? stored.filter(item => item && typeof item.id === 'string' &&
      typeof item.design === 'string' && typeof item.image === 'string' && item.image.startsWith('data:image/webp;')) : []
  } catch { return [] }
}

function modelFolders(models: ModelDefinition[], catalogue: ObjectCatalogue) {
  const root: Folder = { name: '', path: '', children: new Map(), models: [] }
  for (const model of models) {
    let parent = root
    for (const name of normalizeObjectFolder(getModelCatalogueFolder(model, catalogue[model.id])).split('/')) {
      const key = name.toLowerCase()
      const existing = parent.children.get(key)
      const folder: Folder = existing ?? { name, path: parent.path ? parent.path + '/' + name : name, children: new Map(), models: [] }
      if (!existing) parent.children.set(key, folder)
      parent = folder
    }
    parent.models.push(model)
  }
  return [...root.children.values()].sort(folderOrder)
}

function folderPaths(folders: Folder[]): string[] {
  return folders.flatMap(folder => [folder.path, ...folderPaths([...folder.children.values()].sort(folderOrder))])
}

export function ModelSelector({
  initialRoot, initialFolder, focusOpenings, adminToken, modelAssetVersion, models, recentObjectIds, publicCatalogue, personalCatalogue,
  onClose, onRefreshModels, onSelectModel, onBuild, onEdit, onUploadPublicModel, onImportPersonalModel, onSignIn, onUpdatePublic, onUpdatePersonal,
}: ModelSelectorProps) {
  const [remembered] = useState(() => initialRoot ? null : readObjectBrowserView())
  const [root, setRoot] = useState(initialRoot ?? remembered?.root ?? 'public')
  const [folder, setFolder] = useState(initialFolder ?? remembered?.folder ?? '')
  const [view, setView] = useState<'filter' | 'hierarchy'>(remembered?.view ?? 'hierarchy')
  const [search, setSearch] = useState(remembered?.search ?? '')
  const [text, setText] = useState('')
  const [tags, setTags] = useState<string[]>(remembered?.tags ?? [])
  const [building, setBuilding] = useState(false)
  const [uploadTarget, setUploadTarget] = useState<ModelLibraryRoot | null>(null)
  const [destination, setDestination] = useState('')
  const [moveFolder, setMoveFolder] = useState('')
  const [newFolderPath, setNewFolderPath] = useState('')
  const [managedId, setManagedId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(remembered?.selectedId ?? null)
  const [confirmRemoval, setConfirmRemoval] = useState(false)
  const [showRemoved, setShowRemoved] = useState(remembered?.showRemoved ?? false)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<{ message: string; expiredToken?: string } | null>(null)
  const [moveStatus, setMoveStatus] = useState('')
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dropFolder, setDropFolder] = useState<string | null>(null)
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>(() => {
    if (remembered) return remembered.expandedFolders
    if (!focusOpenings) return {}
    const openings = models.filter(model => getModelLibraryRoot(model) === 'public' && getModelLibrarySection(model) === 'openings')
    return Object.fromEntries(folderPaths(modelFolders(openings, publicCatalogue)).map(path => [path, true]))
  })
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
  const catalogue = root === 'mine' ? personalCatalogue : publicCatalogue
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
    () => canManage ? folderPaths(modelFolders(libraryModels, catalogue)) : [],
    [canManage, libraryModels, catalogue],
  )
  const uploadBrands = useMemo(() => catalogueLabelChoices(
    (uploadTarget === 'public' ? libraryModels : models).map(model => model.catalogueDetails?.brand),
  ), [uploadTarget, libraryModels, models])
  const visibleModels = libraryModels.filter(model => {
    const path = getModelCatalogueFolder(model, catalogue[model.id]).toLowerCase()
    const current = folder.toLowerCase()
    return (!catalogue[model.id]?.removed || (canManage && showRemoved)) &&
      (!current || path === current || path.startsWith(current + '/')) &&
      (!searchTerms.length || matchesModelTags(model, searchTerms, path)) &&
      (view !== 'filter' || !tags.length || matchesModelTags(model, tags, path))
  })
  const suggestedFolders = [...new Set([
    ...objectBuilderOptions.map(option => option.folder),
    ...models.map(model =>
      getModelCatalogueFolder(model, getModelLibraryRoot(model) === 'mine' ? personalCatalogue[model.id] : publicCatalogue[model.id])),
  ])].sort((a, b) => a.localeCompare(b))
  const managed = canManage && libraryModels.find(model => model.id === managedId)
  const currentFolder = managed ? getModelCatalogueFolder(managed, catalogue[managed.id]) : ''
  const movePath = moveFolder || normalizeObjectFolder(newFolderPath)
  const canMove = !!movePath && movePath.toLowerCase() !== currentFolder.toLowerCase() && !confirmRemoval && !busy
  const selected = visibleModels.find(model => model.id === selectedId && !catalogue[model.id]?.removed)
  const dragged = publicAdminToken && libraryModels.find(model => model.id === draggedId && !catalogue[model.id]?.removed)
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
    if (focusOpenings && !remembered && results.current) {
      const opening = results.current.querySelector('[data-opening="window"]') ?? results.current.querySelector('[data-opening]')
      const folderHeading = opening?.closest('details')?.querySelector('summary')
      if (folderHeading) results.current.scrollTop += folderHeading.getBoundingClientRect().top - results.current.getBoundingClientRect().top
    }
    return () => { if (previous?.isConnected) previous.focus() }
  }, [focusOpenings, remembered])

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
    setConfirmRemoval(false)
    setBuilding(false)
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
    setBuilding(true)
    setUploadTarget(null)
    setManagedId(null)
    setSelectedId(null)
    setConfirmRemoval(false)
    setSaveError(null)
    setMoveStatus('')
  }

  function beginUpload(target: ModelLibraryRoot) {
    if (target !== root) changeLibrary(target)
    setBuilding(false)
    setManagedId(null)
    setConfirmRemoval(false)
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

  function openCatalogueForm(model: ModelDefinition, remove = false) {
    if (results.current) results.current.scrollTop = 0
    const path = getModelCatalogueFolder(model, catalogue[model.id])
    setManagedId(model.id)
    setMoveFolder(moveFolders.find(candidate => candidate.toLowerCase() === path.toLowerCase()) ?? path)
    setNewFolderPath('')
    setBuilding(false)
    setConfirmRemoval(remove)
    setSaveError(null)
    setMoveStatus('')
    if (publicAdminToken) requestAnimationFrame(() => editForm.current?.querySelector<HTMLElement>('select, .object-browser-cancel')?.focus())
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
        if (publicAdminToken) revealCatalogueFolder(entry.folder)
      } else if (publicAdminToken) {
        setMoveStatus(entry.removed ? `Removed ${model.name} from the catalogue.` : `Restored ${model.name} to the catalogue.`)
      }
      setManagedId(null)
      setConfirmRemoval(false)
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
    if (!publicAdminToken) return {}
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
      const canDrag = !!publicAdminToken && !busy && !uploading && !removed
      return <div className="model-option-wrap" key={model.id}>
        <button type="button" className="model-option" disabled={busy || removed || uploading} aria-pressed={selected?.id === model.id} draggable={canDrag}
          onDragStart={event => {
            if (!canDrag) { event.preventDefault(); return }
            event.dataTransfer.setData(objectDragType, model.id)
            event.dataTransfer.effectAllowed = 'move'
            setDraggedId(model.id)
          }}
          onDragEnd={endObjectDrag}
          data-opening={getModelLibrarySection(model) === 'openings' ? model.wallMount ?? model.objectType ?? 'opening' : undefined}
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
        {root === 'mine' && editable && !removed && <button type="button" className="model-option-edit" disabled={busy || uploading}
          onClick={() => onEdit(model)} aria-label={`Edit ${model.doorDesign ? 'door' : model.pictureFrameDesign ? 'frame' :
            model.kitchenUnitDesign ? 'unit' : model.stairDesign ? 'stair variety' : 'variety'} ${model.name}`}>Edit</button>}
        {root === 'mine' && <button type="button" className="model-option-edit" disabled={busy || uploading}
          aria-label={`Manage ${model.name}`} aria-pressed={model.id === managedId}
          onClick={() => openCatalogueForm(model)}>Manage</button>}
        {publicAdminToken && (removed
          ? <button type="button" className="model-option-edit" disabled={busy || uploading}
              aria-label={`Restore ${model.name} to catalogue`} onClick={() => void updateEntry(model, { removed: false })}>Restore</button>
          : <button type="button" className="model-option-edit model-option-remove" disabled={busy || uploading}
              aria-label={`Remove ${model.name} from catalogue`} title="Remove from catalogue"
              onClick={() => openCatalogueForm(model, true)}><ToolbarIcon name="trash" /></button>)}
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
        {root === 'mine' && <button type="button" className="model-option-edit" disabled={busy || uploading}
          aria-label={`Build in ${node.path}`} onClick={() => beginBuild(node.path)}>+ Build here</button>}
        {node.models.length > 0 && renderModels(node.models)}
        {[...node.children.values()].sort(folderOrder).map(renderFolder)}
      </div>
    </details>
  }

  return <section ref={dialog} className="model-selector" role="dialog" aria-modal="true" aria-labelledby="model-selector-title"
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
          <div className="object-browser-actions">
            {publicAdminToken && <button type="button" className="model-library-builder" disabled={busy || uploading}
              onClick={() => beginUpload('public')}>Upload public model</button>}
            <button type="button" className="model-library-builder" disabled={busy || uploading}
              onClick={() => beginBuild(root === 'mine' ? folder : '')}>+ New object</button>
            <button type="button" className="model-library-builder" disabled={busy || uploading} onClick={() => beginUpload('mine')}>Import model</button>
          </div>
        </div>
        <input className="model-selector-search" type="search" aria-label="Search objects" placeholder="Search objects…"
          value={search} onChange={event => { setSearch(event.target.value); setExpandedFolders({}) }} />
        <nav className="model-selector-tabs" aria-label="Browse mode">
          <button type="button" aria-pressed={view === 'filter'} onClick={() => setView('filter')}>Filter</button>
          <button type="button" aria-pressed={view === 'hierarchy'} onClick={() => setView('hierarchy')}>Browse folders</button>
        </nav>
        {publicAdminToken && <p>Drag an object onto a folder to move it.</p>}
      </div>
        <datalist id={folderSuggestionsId}>{suggestedFolders.map(path => <option key={path} value={path} />)}</datalist>
        <div role="status" className="object-browser-move-status">{moveStatus}</div>
        {building && <section className="object-browser-form" aria-label="Create an object">
          <label>Folder in My objects<input list={folderSuggestionsId} value={destination} maxLength={240}
            placeholder="Use the builder’s default folder" onChange={event => setDestination(event.currentTarget.value)} /></label>
          <div className="object-browser-actions">
            {objectBuilderOptions.map(option => <button type="button" key={option.type}
              onClick={() => onBuild(option.type, normalizeObjectFolder(destination) || option.folder)}>{option.label}</button>)}
            <button type="button" onClick={() => setBuilding(false)}>Cancel</button>
          </div>
        </section>}
        {managed && <form ref={editForm} className="object-browser-form" onSubmit={event => {
          event.preventDefault()
          if (canMove) void updateEntry(managed, { folder: movePath })
        }}>
          <strong>{managed.name}</strong>
          {!confirmRemoval && <>
            <label>{root === 'mine' ? 'Folder in My objects' : 'Catalogue folder'}
              <select value={moveFolder} disabled={busy} onChange={event => setMoveFolder(event.currentTarget.value)}>
                {moveFolders.map(path => <option key={path} value={path}>{path.replaceAll('/', ' / ')}</option>)}
                <option value="">New folder…</option>
              </select>
            </label>
            {!moveFolder && <label>New folder path<input value={newFolderPath} maxLength={240}
              placeholder="Kitchen/Cabinets" disabled={busy} onChange={event => setNewFolderPath(event.currentTarget.value)} /></label>}
          </>}
          {confirmRemoval && <p>Remove this object from the catalogue? Houses using it keep the model.</p>}
          <div className="object-browser-actions">
            {confirmRemoval ? <button type="button" disabled={busy} onClick={() => void updateEntry(managed, { removed: true })}>Confirm removal</button>
              : <>
                <button type="submit" disabled={!canMove}>{busy ? 'Saving…' : 'Move to folder'}</button>
                {root === 'mine' && (catalogue[managed.id]?.removed
                  ? <button type="button" disabled={busy} onClick={() => void updateEntry(managed, { removed: false })}>Restore to catalogue</button>
                  : <button type="button" disabled={busy} onClick={() => setConfirmRemoval(true)}>Remove from catalogue</button>)}
              </>}
            <button type="button" className="object-browser-cancel" disabled={busy}
              onClick={() => { setManagedId(null); setConfirmRemoval(false); setSaveError(null) }}>Cancel</button>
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
        {!visibleModels.length ? <p className="model-selector-empty" role="status">
          {searchTerms.length || (tags.length && view === 'filter') ? 'No matching objects.' : root === 'mine' ? 'No objects in this folder.' : 'No objects in this part of the catalogue.'}
        </p> : view === 'filter' ? renderModels(visibleModels) : modelFolders(visibleModels, catalogue).map(renderFolder)}
      </div>
      <aside className="object-browser-preview" aria-label="Selected object preview">
      {uploading ? <ObjectUploadForm personal={uploadTarget === 'mine'} folders={moveFolders} brands={uploadBrands}
        initialFolder={moveFolders.includes(folder) ? folder : ''} busy={busy}
        onSubmit={saveUpload} onCancel={() => { setUploadTarget(null); setSaveError(null) }} /> :
      dragged && (view === 'filter' || searchTerms.length > 0) ? <div className="object-browser-drop-list">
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
          {publicAdminToken && <button type="button" className="model-option-edit" disabled={busy}
            onClick={() => openCatalogueForm(selected)}>Move to folder…</button>}
        </div>
      </ObjectInspector> : <div className="object-browser-preview-viewport object-browser-preview-empty">Select an object to preview it.</div>}
      </aside>
      </div>
    </section>
}
