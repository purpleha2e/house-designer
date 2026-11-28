import { createParametricObjectLibrary } from '../parametricObjectLibrary'
import type { ModelDefinition } from './modelLibrary'
import { localModelIdPrefix } from './objectCatalogue'

const library = createParametricObjectLibrary<ModelDefinition>('house-designer-local-objects', 'models', value => {
  const model = value as Partial<ModelDefinition> | null
  return typeof model?.id === 'string' && model.id.startsWith(localModelIdPrefix) &&
    typeof model.sourceUrl === 'string' && /^data:model\/gltf(?:-binary|\+json);base64,/.test(model.sourceUrl)
    ? null : 'Invalid personal model.'
}, (_id, _name, model) => model)

export const loadLocalModelLibrary = library.load
export const saveLocalModel = (model: ModelDefinition) => library.save(model.id, model.name, model)
