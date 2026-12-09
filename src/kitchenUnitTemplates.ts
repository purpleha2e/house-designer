import {
  createKitchenUnitDesign, kitchenUnitDefinition, validateKitchenUnitDesign, type KitchenUnitDesign, type KitchenUnitType,
} from './kitchenUnitDesign.ts'
import type { ModelDefinition } from './models/modelLibrary'

export const kitchenTemplateGroups = { base: 'Base', wall: 'Wall', tall: 'Tall', corner: 'Corner' } as const
export type KitchenTemplateGroup = keyof typeof kitchenTemplateGroups

export type KitchenUnitTemplate = {
  id: string
  label: string
  group: KitchenTemplateGroup
  unitType: KitchenUnitType
  layout: KitchenUnitDesign['layout']
  widths: readonly number[]
  defaultWidth: number
  depth: number
  height: number
}

// UK-style planning presets in millimetres. Cabinet boxes and fitted fronts
// are generated in Habreno, including the worktop on base and corner units.
export const kitchenUnitTemplates: readonly KitchenUnitTemplate[] = [
  { id: 'base-single', label: 'Single-door base', group: 'base', unitType: 'base', layout: 'single-door',
    widths: [300, 400, 450, 500, 600], defaultWidth: 600, depth: 575, height: 900 },
  { id: 'base-double', label: 'Double-door base', group: 'base', unitType: 'base', layout: 'double-door',
    widths: [600, 800, 900, 1000], defaultWidth: 800, depth: 575, height: 900 },
  { id: 'base-drawers', label: 'Three-drawer base', group: 'base', unitType: 'base', layout: 'three-drawers',
    widths: [400, 450, 500, 600, 800, 900, 1000], defaultWidth: 600, depth: 575, height: 900 },
  { id: 'base-drawer-doors', label: 'Drawer and doors', group: 'base', unitType: 'base', layout: 'drawer-and-doors',
    widths: [600, 800, 1000], defaultWidth: 600, depth: 575, height: 900 },
  { id: 'wall-single', label: 'Single-door wall unit', group: 'wall', unitType: 'wall', layout: 'single-door',
    widths: [300, 400, 450, 500, 600], defaultWidth: 600, depth: 290, height: 720 },
  { id: 'wall-double', label: 'Double-door wall unit', group: 'wall', unitType: 'wall', layout: 'double-door',
    widths: [600, 800, 900, 1000], defaultWidth: 800, depth: 290, height: 720 },
  { id: 'wall-glazed', label: 'Glass-front wall unit', group: 'wall', unitType: 'wall', layout: 'glass-front',
    widths: [400, 500, 600], defaultWidth: 600, depth: 290, height: 720 },
  { id: 'tall-pantry', label: 'Tall pantry', group: 'tall', unitType: 'tall', layout: 'single-door',
    widths: [400, 500, 600], defaultWidth: 600, depth: 575, height: 2100 },
  { id: 'tall-double', label: 'Double-door tall unit', group: 'tall', unitType: 'tall', layout: 'double-door',
    widths: [600, 800, 1000], defaultWidth: 800, depth: 575, height: 2100 },
  { id: 'corner-left', label: 'Blind corner, left return', group: 'corner', unitType: 'base', layout: 'blind-left',
    widths: [800, 900, 1000], defaultWidth: 900, depth: 575, height: 900 },
  { id: 'corner-right', label: 'Blind corner, right return', group: 'corner', unitType: 'base', layout: 'blind-right',
    widths: [800, 900, 1000], defaultWidth: 900, depth: 575, height: 900 },
]

const appearanceFields = [
  'doorStyle', 'handleStyle', 'handleFinish', 'frontColor', 'cabinetColor', 'plinthColor', 'worktopColor',
  'frontMaterialId', 'plinthMaterialId', 'worktopMaterialId',
] as const
export type KitchenAppearance = Pick<KitchenUnitDesign, typeof appearanceFields[number]>
export type KitchenStyle = { id: string; name: string; appearance: KitchenAppearance }
export const kitchenStylesKey = 'houseDesignerKitchenStyles'

export function getKitchenAppearance(design: KitchenAppearance): KitchenAppearance {
  const { doorStyle, handleStyle, handleFinish, frontColor, cabinetColor, plinthColor, worktopColor,
    frontMaterialId, plinthMaterialId, worktopMaterialId } = design
  return { doorStyle, handleStyle, handleFinish: handleFinish ?? 'bronze', frontColor, cabinetColor, plinthColor,
    worktopColor, frontMaterialId, plinthMaterialId, worktopMaterialId }
}

export function kitchenAppearancesMatch(first: KitchenAppearance, second: KitchenAppearance) {
  const left = getKitchenAppearance(first), right = getKitchenAppearance(second)
  return appearanceFields.every(key => left[key] === right[key])
}

export function applyKitchenStyle(design: KitchenUnitDesign, style: KitchenStyle): KitchenUnitDesign {
  return { ...design, ...getKitchenAppearance(style.appearance), styleId: style.id, styleName: style.name.trim() }
}

export function createKitchenUnitFromTemplate(template: KitchenUnitTemplate, width: number, style: KitchenStyle) {
  if (!template.widths.includes(width)) throw new Error(`Choose a supported width for ${template.label}.`)
  return applyKitchenStyle({
    ...createKitchenUnitDesign(template.unitType), layout: template.layout,
    width: width / 1000, depth: template.depth / 1000, height: template.height / 1000,
  }, style)
}

export function kitchenStylesFromUnits(models: Iterable<ModelDefinition>) {
  const styles = new Map<string, KitchenStyle>()
  for (const { kitchenUnitDesign: design } of models) {
    if (design?.styleId && design.styleName && !styles.has(design.styleId)) {
      styles.set(design.styleId, { id: design.styleId, name: design.styleName, appearance: getKitchenAppearance(design) })
    }
  }
  return [...styles.values()]
}

export function readKitchenStyles(storage: Storage = localStorage): KitchenStyle[] {
  try {
    const records: unknown = JSON.parse(storage.getItem(kitchenStylesKey) ?? '[]')
    if (!Array.isArray(records)) return []
    return records.flatMap(record => {
      if (typeof record?.id !== 'string' || !record.id || typeof record.name !== 'string' || !record.name.trim() ||
        !record.appearance || typeof record.appearance !== 'object') return []
      const appearance = getKitchenAppearance(record.appearance)
      if (validateKitchenUnitDesign({ ...createKitchenUnitDesign(), ...appearance })) return []
      return [{ id: record.id, name: record.name, appearance }]
    })
  } catch { return [] }
}

export function saveKitchenStyle(style: KitchenStyle, storage: Storage = localStorage) {
  const name = style.name.trim()
  if (!name || name.length > 60) throw new Error('Enter a kitchen style name of up to 60 characters.')
  const saved = { id: style.id, name, appearance: getKitchenAppearance(style.appearance) }
  const styles = [saved, ...readKitchenStyles(storage).filter(item => item.id !== style.id)]
  storage.setItem(kitchenStylesKey, JSON.stringify(styles))
  return saved
}

export function updateUnitsUsingKitchenStyle(models: Iterable<ModelDefinition>, style: KitchenStyle) {
  const updated: ModelDefinition[] = []
  for (const model of models) {
    const design = model.kitchenUnitDesign
    if (design?.styleId === style.id && (!kitchenAppearancesMatch(design, style.appearance) || design.styleName !== style.name)) {
      const updatedDesign = applyKitchenStyle(design, style)
      const stylePrefix = `${design.styleName} · `
      const name = model.name.startsWith(stylePrefix) ? `${style.name} · ${model.name.slice(stylePrefix.length)}` : model.name
      updated.push({ ...model, ...kitchenUnitDefinition(model.id, name, updatedDesign) })
    }
  }
  return updated
}
