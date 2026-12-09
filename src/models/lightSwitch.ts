import type { ModelDefinition } from './modelLibrary'

// Published, wall-mounted catalogue plate with its rocker facing outwards.
export const defaultLightSwitchId = 'portal-model-7c1ef3460bb3100c5c19514393a90126'
export function isLightSwitch(model?: ModelDefinition) {
  return model?.id === defaultLightSwitchId || (model?.placement === 'wall-mounted' &&
    model.name.trim().toLowerCase() === 'simple 2 gang switch')
}
