import { useEffect, useRef, useState } from 'react'
import { skirtingProfiles, type ModelPreferences, type SkirtingProfileId } from '../modelPreferences'
import './EditorSettingsDialog.css'
import './ModelPreferencesDialog.css'

const profileIds: SkirtingProfileId[] = ['basic', 'modern', 'traditional', 'none']
const previewProfile = skirtingProfiles.traditional

export function ModelPreferencesDialog({ preferences, onClose, onApply }: {
  preferences: ModelPreferences
  onClose: () => void
  onApply: (preferences: ModelPreferences) => void
}) {
  const [profileId, setProfileId] = useState(preferences.skirtingProfile)
  const dialogRef = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = dialogRef.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return <dialog ref={dialogRef} className="editor-settings-dialog model-preferences-dialog"
    aria-labelledby="model-preferences-title" onCancel={event => { event.preventDefault(); onClose() }}
    onKeyDown={event => event.stopPropagation()}>
    <header><h2 id="model-preferences-title">Model preferences</h2>
      <button type="button" aria-label="Close model preferences" onClick={onClose}>×</button>
    </header>
    <form onSubmit={event => { event.preventDefault(); onApply({ skirtingProfile: profileId }) }}>
      <fieldset>
        <legend>Skirting across all floors</legend>
        {profileIds.map(id => {
          const profile = skirtingProfiles[id]
          const previewY = (height: number) => `${100 * (1 - height / previewProfile.height)}%`
          const outline = profile.face.map(([height, depth]) => `${depth / previewProfile.depth * 75}% ${previewY(height)}`)
          outline.push(`0 ${previewY(profile.height)}`)
          return <label key={id} className="skirting-profile-option">
            <input type="radio" name="skirting-profile" value={id} checked={profileId === id}
              onChange={() => setProfileId(id)} />
            <span className="skirting-profile-sample" aria-hidden="true">
              {id !== 'none' && <span style={{ clipPath: `polygon(0 100%, ${outline.join(', ')})` }} />}
            </span>
            <span><strong>{profile.label}</strong><small>{profile.height ? `${Math.round(profile.height * 1000)} mm · ` : ''}{profile.description}</small></span>
          </label>
        })}
      </fieldset>
      <footer><button type="button" onClick={onClose}>Cancel</button>
        <button type="submit">Apply</button>
      </footer>
    </form>
  </dialog>
}
