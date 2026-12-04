import { createContext, useContext } from 'react'
import { defaultFloorMaterials, outdoorDirtId } from './materials/defaultFloorFinishes.ts'

export type EditorSettings = typeof defaultFloorMaterials & {
  units: 'metric' | 'imperial'
  groundMaterialId: string
  backgroundColor: string | null
  skyboxId?: string
}
export const defaultEditorSettings: EditorSettings = {
  ...defaultFloorMaterials, units: 'metric', groundMaterialId: outdoorDirtId, backgroundColor: null,
}
export const settingsStorageKey = 'house-designer.editor-settings.v1'
export const EditorSettingsContext = createContext(defaultEditorSettings)
export const useEditorSettings = () => useContext(EditorSettingsContext)

export function readEditorSettings(): EditorSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(settingsStorageKey) ?? '{}')
    const material = (key: 'groundMaterialId' | 'groundFloorMaterialId' | 'upperFloorMaterialId') =>
      typeof saved[key] === 'string' && saved[key].trim() ? saved[key] : defaultEditorSettings[key]
    return {
      units: saved.units === 'imperial' ? 'imperial' : 'metric',
      groundMaterialId: material('groundMaterialId'), groundFloorMaterialId: material('groundFloorMaterialId'),
      upperFloorMaterialId: material('upperFloorMaterialId'),
      backgroundColor: typeof saved.backgroundColor === 'string' && /^#[0-9a-f]{6}$/i.test(saved.backgroundColor) ? saved.backgroundColor : null,
      skyboxId: typeof saved.skyboxId === 'string' && saved.skyboxId ? saved.skyboxId : undefined,
    }
  } catch { return defaultEditorSettings }
}

function measurementUnits(metresPerUnit: number, symbol: 'm' | 'ft') {
  return {
    symbol,
    length: (metres: number) => metres / metresPerUnit,
    metres: (value: number) => value * metresPerUnit,
    inputValue: (metres: number) => Number.isFinite(metres) ? String(Number((metres / metresPerUnit).toFixed(3))) : '',
    formatLength: (metres: number, decimals = 2) => `${(metres / metresPerUnit).toFixed(decimals)} ${symbol}`,
    formatArea: (area: number, decimals = 1) => `${(area / metresPerUnit ** 2).toFixed(decimals)} ${symbol}²`,
    inputInMetres: (text: string) => {
      const number = text.trim().replace(',', '.')
      return /^\d*\.?\d+$|^\d+\.$/.test(number) ? String(Number(number) * metresPerUnit) : text
    },
  }
}
const measurements = { metric: measurementUnits(1, 'm'), imperial: measurementUnits(0.3048, 'ft') }
export const useMeasurementUnits = () => measurements[useEditorSettings().units]
