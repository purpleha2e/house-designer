import { useMemo, useState } from 'react'
import type { ModelDefinition } from '../models/modelLibrary'
import {
  buildModelLibraryFolders, compareModelLibraryFolders, getModelCatalogueFolder, getModelLibraryRoot,
  matchesModelSearch, normalizeModelTag, type ModelLibraryFolder,
} from '../models/modelLibrarySections'
import type { ObjectCatalogue } from '../models/objectCatalogue'
import { ObjectPreview } from './ObjectPreview'

export type ObjectRolloutLibrary = {
  models: ModelDefinition[]
  modelAssetVersion: number
  publicCatalogue: ObjectCatalogue
  personalCatalogue: ObjectCatalogue
}

function RolloutPreview({ model, modelAssetVersion }: { model: ModelDefinition; modelAssetVersion: number }) {
  const [failedUrl, setFailedUrl] = useState<string>()
  const thumbnail = model.previewUrl
  if (thumbnail && thumbnail !== failedUrl) {
    return <img className="object-rollout-thumbnail" src={thumbnail} alt={model.name} onError={() => setFailedUrl(thumbnail)} />
  }
  return <ObjectPreview model={thumbnail ? { ...model, previewUrl: undefined } : model} modelAssetVersion={modelAssetVersion} />
}

export function ObjectRollout({
  open, models, modelAssetVersion, publicCatalogue, personalCatalogue, onOpenBrowser, onOpenKitchenDesigner, onAddObject,
}: ObjectRolloutLibrary & { open: boolean; onOpenBrowser: () => void; onOpenKitchenDesigner: () => void; onAddObject: (id: string) => void }) {
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string>()
  const entries = useMemo(() => {
    if (!open) return []
    return models.flatMap(model => {
      const root = getModelLibraryRoot(model)
      const entry = (root === 'public' ? publicCatalogue : personalCatalogue)[model.id]
      return entry?.removed ? [] : [{ model, root, folder: getModelCatalogueFolder(model, entry) }]
    }).sort((a, b) => a.model.name.localeCompare(b.model.name))
  }, [models, open, publicCatalogue, personalCatalogue])
  const terms = normalizeModelTag(search).split(' ').filter(Boolean)
  const searching = terms.length > 0
  const matching = searching ? entries.filter(({ model, folder }) => matchesModelSearch(model, terms, folder)) : entries
  const selected = matching.find(({ model }) => model.id === selectedId)

  if (!open) return null

  const renderObject = (model: ModelDefinition) =>
    <li key={model.id}>
      <button type="button" className="object-rollout-item" title={model.name}
        aria-pressed={model.id === selectedId} onClick={() => setSelectedId(model.id)}>{model.name}</button>
    </li>

  function renderFolder(folder: ModelLibraryFolder, selectedFolder: string | undefined) {
    const path = folder.path.toLowerCase()
    return <li key={folder.path}>
      <details open={selectedFolder === path || selectedFolder?.startsWith(path + '/')}>
        <summary title={folder.path}>{folder.name}</summary>
        <ul>
          {[...folder.children.values()].sort(compareModelLibraryFolders).map(child => renderFolder(child, selectedFolder))}
          {folder.models.map(renderObject)}
        </ul>
      </details>
    </li>
  }

  return <aside className="left-tool-flyout object-rollout" aria-label="Object tools">
    <header><h2>Objects</h2></header>
    <button type="button" className="object-rollout-browser" onClick={onOpenBrowser}>Object browser</button>
    <button type="button" onClick={onOpenKitchenDesigner}>Kitchen designer</button>
    <input type="search" aria-label="Search objects" placeholder="Search objects…" value={search}
      onChange={event => setSearch(event.target.value)} />
    <nav className="object-rollout-list" aria-label="Object folders">
      {searching ? matching.length > 0 ? <ul>{matching.map(({ model }) => renderObject(model))}</ul> :
        <p>No matching objects</p> : ([
          ['public', 'Catalogue', publicCatalogue], ['mine', 'My objects', personalCatalogue],
        ] as const).map(([root, label, catalogue]) => {
          const folders = buildModelLibraryFolders(entries.filter(entry => entry.root === root).map(({ model }) => model), catalogue)
          const selectedFolder = selected?.root === root ? selected.folder.toLowerCase() : undefined
          return <details key={root} open={root === 'public' || selectedFolder !== undefined}>
            <summary>{label}</summary>
            {folders.length > 0 ? <ul>{folders.map(folder => renderFolder(folder, selectedFolder))}</ul> : <p>No objects</p>}
          </details>
        })}
    </nav>
    {selected && <div className="object-rollout-selection">
      <RolloutPreview model={selected.model} modelAssetVersion={modelAssetVersion} />
      <p>{selected.model.name}</p>
    </div>}
    <button type="button" disabled={!selected} onClick={() => { if (selected) onAddObject(selected.model.id) }}>Add to scene</button>
  </aside>
}
