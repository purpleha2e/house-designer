import type { ModelDefinition, ModelObjectType } from './modelLibrary'
import { localModelIdPrefix, normalizeObjectFolder, type ObjectCatalogue, type ObjectCatalogueEntry } from './objectCatalogue.ts'

export type ModelLibrarySection = 'objects' | 'openings'
export type ModelLibraryRoot = 'public' | 'mine'

const modelTypeLabels: Partial<Record<ModelObjectType, string>> = {
  appliance: 'Appliances', bathroom: 'Bathroom', decor: 'Decoration', 'dormer-window': 'Dormers',
  'exterior-door': 'Exterior doors', furniture: 'Furniture', 'interior-door': 'Interior doors',
  kitchen: 'Kitchen', lighting: 'Lighting', 'patio-door': 'Patio doors', stairs: 'Stairs',
  structural: 'Structural', window: 'Windows',
}

export function isOpeningModel(model: ModelDefinition) {
  return Boolean(model.wallMount || model.roofMount) ||
    model.objectType === 'dormer-window' ||
    model.objectType === 'window' ||
    model.objectType === 'exterior-door' ||
    model.objectType === 'interior-door' ||
    model.objectType === 'patio-door'
}

export function getModelLibrarySection(
  model: ModelDefinition,
): ModelLibrarySection {
  return isOpeningModel(model) ? 'openings' : 'objects'
}

export function getModelLibraryRoot(model: ModelDefinition): ModelLibraryRoot {
  if (model.id.startsWith('portal-model-')) return 'public'
  return model.id.startsWith(localModelIdPrefix) || model.windowDesign || model.doorDesign || model.stairDesign ||
    model.pictureFrameDesign || model.kitchenUnitDesign ? 'mine' : 'public'
}

export function getModelTypeLabel(model: ModelDefinition) {
  const type = model.roofMount ? 'dormer-window' : model.wallMount ?? model.objectType
  return (type && modelTypeLabels[type]) ?? (model.category?.trim() || 'Other objects')
}

export function getModelCatalogueFolder(model: ModelDefinition, entry?: ObjectCatalogueEntry) {
  const folder = entry?.folder || model.catalogueFolder
  return (typeof folder === 'string' && folder.length <= 240 ? normalizeObjectFolder(folder) : '') || getModelTypeLabel(model)
}

export type ModelLibraryFolder = {
  name: string
  path: string
  children: Map<string, ModelLibraryFolder>
  models: ModelDefinition[]
}

export const compareModelLibraryFolders = (left: ModelLibraryFolder, right: ModelLibraryFolder) =>
  left.name.localeCompare(right.name)

export function buildModelLibraryFolders(models: ModelDefinition[], catalogue: ObjectCatalogue, savedFolders: string[] = []) {
  const root: ModelLibraryFolder = { name: '', path: '', children: new Map(), models: [] }
  function ensureFolder(path: string) {
    let parent = root
    for (const name of normalizeObjectFolder(path).split('/')) {
      const key = name.toLowerCase()
      const existing = parent.children.get(key)
      const folder: ModelLibraryFolder = existing ?? {
        name, path: parent.path ? parent.path + '/' + name : name, children: new Map(), models: [],
      }
      if (!existing) parent.children.set(key, folder)
      parent = folder
    }
    return parent
  }
  for (const path of savedFolders) ensureFolder(path)
  for (const model of models) {
    ensureFolder(getModelCatalogueFolder(model, catalogue[model.id])).models.push(model)
  }
  return [...root.children.values()].sort(compareModelLibraryFolders)
}

export function normalizeModelTag(tag: string) {
  return tag.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function modelSearchFields(model: ModelDefinition, folder: string) {
  const tags = Array.isArray(model.tags) ? model.tags.filter(tag => typeof tag === 'string') : []
  return [model.name, model.category ?? '', model.catalogueDetails?.brand ?? '', getModelTypeLabel(model), model.objectType ?? '', folder, ...tags]
    .map(normalizeModelTag)
}

export function matchesModelSearch(model: ModelDefinition, terms: string[], folder = getModelCatalogueFolder(model)) {
  const fields = modelSearchFields(model, folder)
  return terms.every(term => fields.some(field => field.includes(term)))
}

export function matchesModelTags(model: ModelDefinition, tags: string[], folder = getModelCatalogueFolder(model)) {
  const fields = modelSearchFields(model, folder).map(field => ` ${field} `)
  return tags.every(tag => fields.some(field => field.includes(` ${tag} `)))
}
