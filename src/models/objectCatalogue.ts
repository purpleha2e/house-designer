import type { ModelDefinition } from './modelLibrary'

export type ObjectCatalogueEntry = { folder?: string; removed?: boolean; published?: boolean; name?: string; tags?: string[];
  model?: ModelDefinition; placement?: ModelDefinition['placement'] }
export type ObjectCatalogue = Record<string, ObjectCatalogueEntry>

export const objectBuilderOptions = [
  { type: 'stairs', label: 'Build stairs', folder: 'Stairs' },
  { type: 'picture-frame', label: 'Build a picture frame', folder: 'Decoration/Picture frames' },
  { type: 'kitchen-unit', label: 'Build a kitchen unit', folder: 'Kitchen/Cabinets' },
  { type: 'windows', label: 'Build a window', folder: 'Windows' },
  { type: 'doors', label: 'Build a door', folder: 'Interior doors' },
  { type: 'garage-door', label: 'Build a garage door', folder: 'Exterior doors/Garage doors' },
] as const
export type ObjectBuilderType = typeof objectBuilderOptions[number]['type']
export const personalCatalogueKey = 'houseDesignerPersonalObjectCatalogue'
export const localModelIdPrefix = 'local-model-'
export const catalogueDesignPrefix = 'portal-model-built-'
export const catalogueFinishPrefix = 'object-finish-'

export const modelPlacementOptions = {
  floor: 'On floor', 'wall-mounted': 'Wall-mounted', 'ceiling-mounted': 'Ceiling-mounted', 'any-surface': 'Any surface',
} satisfies Record<NonNullable<ModelDefinition['placement']>, string>

export function readModelPlacement(value: unknown): ModelDefinition['placement'] {
  return typeof value === 'string' && Object.hasOwn(modelPlacementOptions, value)
    ? value as ModelDefinition['placement'] : undefined
}

export function applyCataloguePlacement(model: ModelDefinition, entry?: ObjectCatalogueEntry): ModelDefinition {
  return entry?.placement && entry.placement !== model.placement && !model.wallMount && !model.roofMount && !model.isLight
    ? { ...model, placement: entry.placement } : model
}

export function getModelBuilderType(model?: ModelDefinition): ObjectBuilderType | undefined {
  if (model?.windowDesign) return 'windows'
  if (model?.doorDesign) return model.doorDesign.garage ? 'garage-door' : 'doors'
  if (model?.stairDesign) return 'stairs'
  if (model?.pictureFrameDesign) return 'picture-frame'
  if (model?.kitchenUnitDesign) return 'kitchen-unit'
}

export function normalizeObjectFolder(value: string) {
  return value.split('/').map(part => part.trim()).filter(Boolean).join('/')
}

export function readObjectCatalogueFolder(value: unknown) {
  if (typeof value !== 'string' || value.length > 240) return
  const path = normalizeObjectFolder(value)
  if (!path || path.split('/').some(part => part === '.' || part === '..' || part.includes('\\') ||
    [...part].some(character => character.charCodeAt(0) < 32))) return
  return path
}

export function readObjectCatalogueFolders(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap(item => readObjectCatalogueFolder(item) ?? []) : []
}

export function readObjectCatalogueEntry(value: unknown): ObjectCatalogueEntry | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const { folder, removed, published, name, tags, model, placement } = value as ObjectCatalogueEntry
  if ((folder !== undefined && (typeof folder !== 'string' || folder.length > 240)) ||
    (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 160)) ||
    (tags !== undefined && (!Array.isArray(tags) || tags.length > 50 || tags.some(tag => typeof tag !== 'string' || !tag.trim() || tag.length > 100))) ||
    (model !== undefined && (!model || typeof model !== 'object' || typeof model.id !== 'string' || !model.id.startsWith(catalogueDesignPrefix))) ||
    (placement !== undefined && !readModelPlacement(placement)) ||
    (removed !== undefined && typeof removed !== 'boolean') ||
    (published !== undefined && typeof published !== 'boolean')) return undefined
  return { ...(folder !== undefined && { folder: normalizeObjectFolder(folder) }),
    ...(removed !== undefined && { removed }), ...(published !== undefined && { published }),
    ...(name !== undefined && { name: name.trim() }), ...(tags && { tags: tags.map(tag => tag.trim()) }),
    ...(model && { model }), ...(placement && { placement }) }
}

export function readObjectCatalogue(value: unknown): ObjectCatalogue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).flatMap(([id, entry]) => {
    const normalized = readObjectCatalogueEntry(entry)
    return isObjectCatalogueId(id) && normalized ? [[id, normalized]] : []
  }))
}

export function isObjectCatalogueId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-z\d][a-z\d_-]{0,159}$/i.test(id) &&
    !Object.hasOwn(Object.prototype, id)
}
