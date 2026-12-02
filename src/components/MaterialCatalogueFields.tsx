import { CatalogueSelect } from './CatalogueSelect'
import type { getPublicMaterialChoices, PublicMaterialDetails } from '../materials/materialTransfer'

export function MaterialCatalogueFields({ details, choices, onChange, disabled }: {
  details: PublicMaterialDetails; choices: ReturnType<typeof getPublicMaterialChoices>;
  onChange: (changes: Partial<PublicMaterialDetails>) => void; disabled: boolean
}) {
  return <>
    <CatalogueSelect label="Brand" options={choices.brand} value={details.brand} onChange={brand => onChange({ brand })} disabled={disabled} maxLength={100} />
    <CatalogueSelect label="Collection" options={choices.collection} value={details.collection} emptyLabel="No collection"
      onChange={collection => onChange({ collection })} disabled={disabled} maxLength={100} />
    <CatalogueSelect label="Category" options={choices.category} value={details.category} onChange={category => onChange({ category })} disabled={disabled} maxLength={100} />
  </>
}

