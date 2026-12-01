import type { ModelLibraryRoot } from './modelLibrarySections'

export type ObjectBrowserView = {
  root: ModelLibraryRoot
  folder: string
  view: 'filter' | 'hierarchy'
  search: string
  tags: string[]
  expandedFolders: Record<string, boolean>
  selectedId: string | null
  showRemoved: boolean
  scrollTop: number
}

const viewKey = 'houseDesignerObjectBrowserView'
const recentKey = 'houseDesignerRecentObjectIds'
const recentLimit = 5
let sessionView: ObjectBrowserView | null = null

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && !!item) : []
}

export function readObjectBrowserView(): ObjectBrowserView | null {
  if (sessionView) return sessionView
  try {
    const saved = JSON.parse(localStorage.getItem(viewKey) ?? 'null') as Partial<ObjectBrowserView> | null
    if (!saved || (saved.root !== 'mine' && saved.root !== 'public')) return null

    return {
      root: saved.root,
      folder: typeof saved.folder === 'string' ? saved.folder : '',
      view: saved.view === 'filter' ? 'filter' : 'hierarchy',
      search: typeof saved.search === 'string' ? saved.search : '',
      tags: strings(saved.tags),
      expandedFolders: Object.fromEntries(Object.entries(saved.expandedFolders ?? {}).filter(([, open]) => typeof open === 'boolean')),
      selectedId: typeof saved.selectedId === 'string' ? saved.selectedId : null,
      showRemoved: saved.showRemoved === true,
      scrollTop: typeof saved.scrollTop === 'number' && Number.isFinite(saved.scrollTop) ? Math.max(saved.scrollTop, 0) : 0,
    }
  } catch { return null }
}

export function saveObjectBrowserView(view: ObjectBrowserView) {
  sessionView = view
  try { localStorage.setItem(viewKey, JSON.stringify(view)) } catch { /* Storage can be unavailable. */ }
}

export function readRecentObjectIds() {
  try { return [...new Set(strings(JSON.parse(localStorage.getItem(recentKey) ?? '[]')))].slice(0, recentLimit) }
  catch { return [] }
}

export function addRecentObjectId(ids: string[], id: string) {
  return [id, ...ids.filter(previous => previous !== id)].slice(0, recentLimit)
}

export function saveRecentObjectIds(ids: string[]) {
  try { localStorage.setItem(recentKey, JSON.stringify(ids)) } catch { /* Storage can be unavailable. */ }
}
