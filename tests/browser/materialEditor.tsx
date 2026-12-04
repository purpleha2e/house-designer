import { useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { _roots } from '@react-three/fiber'
import { MaterialEditor } from '../../src/components/MaterialEditor'
import { collectLocalMaterialDefinitions, loadLocalMaterials, removeLocalMaterial, saveLocalMaterial } from '../../src/materials/localMaterials'
import { MaterialCatalogueContext } from '../../src/materials/materialCatalogueContext'
import { readPortalToken, setPortalToken, subscribePortalToken } from '../../src/assetPortalClient'
import type { SurfaceMaterialProduct } from '../../src/types'
import '../../src/index.css'

const initial = await loadLocalMaterials()
declare global {
  interface Window {
    materialEditorSaved?: SurfaceMaterialProduct
    materialEditorHouse?: { materialDefinitions: SurfaceMaterialProduct[] }
    materialPreviewState: () => unknown
    materialCatalogueRefreshed?: boolean
  }
}
window.materialPreviewState = () => [..._roots.values()][0]?.store.getState()
function Harness() {
  const [materials, setMaterials] = useState(initial)
  const token = useSyncExternalStore(subscribePortalToken, readPortalToken)
  return <MaterialEditor materials={materials} onClose={() => {}} onRemove={async id => {
    await removeLocalMaterial(id)
    setMaterials(current => current.filter(material => material.id !== id))
  }} catalogue={isCatalogue ? {
    token, onPublished: async () => { window.materialCatalogueRefreshed = true }, onSaved: () => {}, onUpdate: async () => {},
  } : undefined} onImported={added => setMaterials(current => [...current, ...added])} onSave={async material => {
    await saveLocalMaterial(material)
    setMaterials(values => [...values.filter(value => value.id !== material.id), material])
    window.materialEditorSaved = material
    window.materialEditorHouse = { materialDefinitions: collectLocalMaterialDefinitions(
      { surfaceAssignments: [{ materialId: material.id }] }, [material]) }
  }} />
}
const isCatalogue = new URLSearchParams(location.search).has('catalogue')
if (isCatalogue) setPortalToken('test-expired-admin')
createRoot(document.getElementById('root')!).render(isCatalogue
  ? <MaterialCatalogueContext.Provider value={{ folders: ['Samples/Stone'], entries: {} }}><Harness /></MaterialCatalogueContext.Provider>
  : <Harness />)
