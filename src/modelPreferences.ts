export const skirtingProfiles = {
  basic: {
    label: 'Basic', description: 'Square top', height: .09, depth: .018,
    face: [[0, .018], [.09, .018]],
  },
  modern: {
    label: 'Modern', description: 'Tapered top with a rounded edge', height: .115, depth: .018,
    face: [[0, .018], [.088, .018], [.109, .006], [.112, .0043], [.114, .0028], [.115, .0012]],
  },
  traditional: {
    label: 'Traditional', description: 'Curved moulding', height: .18, depth: .024,
    face: [[0, .022], [.085, .022], [.092, .021], [.097, .018], [.101, .015],
      [.103, .015], [.106, .019], [.110, .0225], [.114, .024], [.118, .0238],
      [.122, .0222], [.127, .019], [.132, .016], [.137, .014], [.142, .0135],
      [.147, .014], [.149, .0175], [.153, .0175], [.155, .0195], [.158, .021],
      [.161, .0212], [.164, .020], [.1665, .0165], [.169, .0165], [.171, .014],
      [.173, .011], [.176, .009], [.18, .009]],
  },
  none: { label: 'No skirting', description: 'Wall meets floor', height: 0, depth: 0, face: [] },
} as const

export type SkirtingProfileId = keyof typeof skirtingProfiles
export type SkirtingProfile = typeof skirtingProfiles[Exclude<SkirtingProfileId, 'none'>]
export type ModelPreferences = { skirtingProfile: SkirtingProfileId }

export function normalizeModelPreferences(value?: Partial<ModelPreferences> | null): ModelPreferences {
  const profile = value?.skirtingProfile
  return { skirtingProfile: profile === 'modern' || profile === 'traditional' || profile === 'none' ? profile : 'basic' }
}
