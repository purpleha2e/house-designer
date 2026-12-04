import { memo, useContext, useMemo, useState } from 'react'
import type { SurfaceMaterialProduct } from '../types'
import { buildMaterialFolderTree, filterMaterialFolderTree, type MaterialFolderNode } from '../materials/materialFolders'
import { isLocalMaterial } from '../materials/localMaterials'
import { MaterialCatalogueContext } from '../materials/materialCatalogueContext'
import { ToolbarIcon } from './ToolbarIcon'
import './MaterialLibraryTree.css'

const localDragType = 'application/x-house-designer-material'
const catalogueDragType = 'application/x-house-designer-catalogue-material'
const count = (node: MaterialFolderNode): number => node.materials.length + node.folders.reduce((total, child) => total + count(child), 0)
const contains = (node: MaterialFolderNode, id: string): boolean => node.materials.some(material => material.id === id) || node.folders.some(child => contains(child, id))

// Local materials can have large embedded maps. Keep their swatches stable while editing.
export const MaterialSwatch = memo(function MaterialSwatch({ colour, url }: { colour?: string; url?: string }) {
  return <span className="material-tree-swatch" style={{ backgroundColor: colour ?? '#d1d5db' }}>
    {url && !/\.ktx2(?:[?#]|$)/i.test(url) && <img src={url} alt="" loading="lazy" decoding="async" draggable={false} />}
  </span>
})

export function MaterialLibraryTree({ materials, folders, selectedId, selectedFolder, onSelect, onSelectFolder, onMove, onEditLocalMaterial, onRemoveLocalMaterial, onNewMaterial, onNewCatalogueMaterial,
  loadCatalogueTextures = true, selectedCatalogueFolder, onSelectCatalogueFolder, onMoveCatalogueMaterial,
  onEditCatalogueMaterial, onSetCatalogueRemoved, busy = false, showRemoved = false, includeEmptyCatalogue = false }: {
  materials: SurfaceMaterialProduct[]
  folders: string[]
  selectedId: string
  selectedFolder?: string
  onSelect: (material: SurfaceMaterialProduct) => void
  onSelectFolder?: (path: string) => void
  onNewMaterial?: (path: string) => void
  onNewCatalogueMaterial?: (path: string) => void
  onMove?: (id: string, path: string) => void
  onEditLocalMaterial?: (material: SurfaceMaterialProduct) => void
  onRemoveLocalMaterial?: (material: SurfaceMaterialProduct) => void
  loadCatalogueTextures?: boolean
  selectedCatalogueFolder?: string
  onSelectCatalogueFolder?: (path: string) => void
  onMoveCatalogueMaterial?: (id: string, path: string) => void
  onEditCatalogueMaterial?: (material: SurfaceMaterialProduct) => void
  onSetCatalogueRemoved?: (material: SurfaceMaterialProduct, removed: boolean) => void
  busy?: boolean
  showRemoved?: boolean
  includeEmptyCatalogue?: boolean
}) {
  const [search, setSearch] = useState('')
  const [dragging, setDragging] = useState(false)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Record<string, { open: boolean; selection?: string }>>({})
  const layout = useContext(MaterialCatalogueContext)
  const nodes = useMemo(() => {
    const tree = buildMaterialFolderTree(materials, folders, layout, showRemoved, includeEmptyCatalogue)
    return filterMaterialFolderTree(tree, dragging ? '' : search)
  }, [materials, folders, layout, search, showRemoved, includeEmptyCatalogue, dragging])
  const render = (node: MaterialFolderNode, depth: number) => {
    const path = node.path ?? node.cataloguePath
    const selected = node.path !== undefined ? selectedFolder : selectedCatalogueFolder
    const select = node.path !== undefined ? onSelectFolder : onSelectCatalogueFolder
    const create = node.path !== undefined ? onNewMaterial : onNewCatalogueMaterial
    const folderLabel = `${node.path !== undefined ? 'My materials' : 'Catalogue'}${path ? `/${path}` : ''}`
    const move = node.path !== undefined ? onMove : onMoveCatalogueMaterial
    const dragType = node.path !== undefined ? localDragType : catalogueDragType
    const folderSelected = path !== undefined && selected?.toLowerCase() === path.toLowerCase()
    const parentOfFolder = path !== undefined && !!selected && (!path || selected.toLowerCase().startsWith(`${path.toLowerCase()}/`))
    const expansion = expanded[node.key]
    const revealCatalogueSelection = node.cataloguePath !== undefined && (parentOfFolder || folderSelected) && expansion?.selection !== selected
    const open = !!search.trim() || revealCatalogueSelection || (expansion?.open ?? (depth === 0 || contains(node, selectedId) || parentOfFolder || folderSelected))
    const setOpen = (open: boolean) => setExpanded(value => ({ ...value, [node.key]: { open, selection: selected } }))
    return <li key={node.key}>
      <div className={`material-folder-row${folderSelected ? ' is-selected' : ''}${dropTarget === node.key ? ' is-drop-target' : ''}`}
        data-folder-path={node.path} data-catalogue-folder={node.cataloguePath}
        onDragOver={event => {
          if (busy || !move || !event.dataTransfer.types.includes(dragType)) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setDropTarget(node.key)
          if (!open) setOpen(true)
        }}
        onDragLeave={event => {
          if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
          setDropTarget(current => current === node.key ? null : current)
        }}
        onDrop={event => {
          const id = event.dataTransfer.getData(dragType)
          if (busy || !move || path === undefined || !id) return
          event.preventDefault()
          setDragging(false); setDropTarget(null)
          if (!node.materials.some(material => material.id === id)) move(id, path)
        }}>
        <button type="button" className="material-folder-toggle" aria-label={`${open ? 'Collapse' : 'Expand'} ${node.name}`} aria-expanded={open}
          onClick={() => setOpen(!open)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d={open ? 'M4 7l6 6 6-6' : 'M7 4l6 6-6 6'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <button type="button" className="material-folder-label" aria-label={`Folder: ${folderLabel}`}
          aria-pressed={select ? folderSelected : undefined}
          onClick={() => {
            if (path !== undefined && select) { select(path); setOpen(true) }
            else setOpen(!open)
          }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 5h6l2 2h8v9H2z" fill="none" stroke="currentColor" strokeWidth="1.4" /></svg>
          <span title={node.path ?? node.name}>{node.name}</span><small>{count(node)}</small>
        </button>
      </div>
      {open && <ul>
        {create && path !== undefined && <li><button type="button" className="material-folder-new" disabled={busy}
          aria-label={`New material in ${folderLabel}`} onClick={() => create(path)}>New…</button></li>}
        {node.folders.map(child => render(child, depth + 1))}
        {node.materials.map(material => {
          const isPublic = node.cataloguePath !== undefined
          const removed = isPublic && !!layout.entries[material.id]?.removed
          const edit = isPublic ? onEditCatalogueMaterial : onEditLocalMaterial
          return <li key={material.id} className="material-tree-material">
          <button type="button" className="material-tree-item" data-material-id={material.id} aria-pressed={material.id === selectedId}
            draggable={!!move && !busy && !removed} onDragStart={event => {
              if (!move || busy || removed) { event.preventDefault(); return }
              event.dataTransfer.setData(dragType, material.id); event.dataTransfer.effectAllowed = 'move'
              setDragging(true)
            }}
            onDragEnd={() => { setDragging(false); setDropTarget(null) }}
            onClick={() => onSelect(material)} title={material.productName}>
            <MaterialSwatch colour={material.pbr.baseColor}
              url={material.previewUrl ?? (loadCatalogueTextures || isLocalMaterial(material) ? material.pbr.baseColorTextureUrl : undefined)} />
            <span>{material.productName}{removed ? ' (removed)' : ''}</span>
          </button>
          {edit && !removed && <button type="button" className="material-row-action"
            aria-label={`Edit ${material.productName}`} title={`Edit ${material.productName}`} disabled={busy}
            onClick={() => edit(material)}><ToolbarIcon name="pen" /></button>}
          {!isPublic && onRemoveLocalMaterial && <button type="button" className="material-row-action"
            aria-label={`Remove ${material.productName}`} title="Remove from My materials" disabled={busy}
            onClick={() => onRemoveLocalMaterial(material)}><ToolbarIcon name="trash" /></button>}
          {isPublic && onSetCatalogueRemoved && <button type="button" className="material-row-action"
            aria-label={`${removed ? 'Restore' : 'Remove'} ${material.productName}`}
            title={removed ? 'Restore to catalogue' : 'Remove from catalogue'} disabled={busy}
            onClick={() => onSetCatalogueRemoved(material, !removed)}>{removed ? 'Restore' : <ToolbarIcon name="trash" />}</button>}
        </li>})}
        {!create && !node.folders.length && !node.materials.length && <li className="material-tree-empty">Empty folder</li>}
      </ul>}
    </li>
  }
  return <div className="material-tree">
    <input type="search" aria-label="Search materials" placeholder="Search materials..." value={search} onChange={event => setSearch(event.target.value)} />
    <nav aria-label="Material folders" className="material-library-list"><ul>{nodes.map(node => render(node, 0))}</ul>
      {!nodes.length && <p className="material-tree-empty">No matching materials</p>}
    </nav>
  </div>
}
