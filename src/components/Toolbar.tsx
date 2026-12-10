type ToolbarProps = {
  onClose: () => void
  isEngineConsoleOpen: boolean
  onLoadProject: () => void
  onOpenWorkspaceProjects?: () => void
  recentProjects: { id: string; fileName: string; handle?: unknown }[]
  onLoadRecentProject: (id: string) => void
  onEngineConsoleOpenChange: (isOpen: boolean) => void
  onNewProject: () => void
  onOpenSettings: () => void
  onOpenModelPreferences?: () => void
  onOpenMaterialEditor: () => void
  onOpenObjectBrowser?: () => void
  onOpenKitchenDesigner?: () => void
  onOpenPortalAccount?: () => void
  isPortalSignedIn?: boolean
  onOpenAccount?: () => void
  onOpenDesignAssistant?: () => void
  onSaveProject: () => void
  onSaveToDevice: () => void
  onDownloadCopy?: () => void
  onSaveToCloud?: () => void
  canSave: boolean
  saveToDevice?: boolean
  isSaving: boolean
}

export function Toolbar({
  onClose,
  isEngineConsoleOpen,
  onEngineConsoleOpenChange,
  onLoadProject,
  onOpenWorkspaceProjects,
  recentProjects,
  onLoadRecentProject,
  onNewProject,
  onOpenSettings,
  onOpenModelPreferences,
  onOpenMaterialEditor,
  onOpenObjectBrowser,
  onOpenKitchenDesigner,
  onOpenPortalAccount,
  isPortalSignedIn,
  onOpenAccount,
  onOpenDesignAssistant,
  onSaveProject,
  onSaveToDevice,
  onDownloadCopy,
  onSaveToCloud,
  canSave,
  saveToDevice,
  isSaving,
}: ToolbarProps) {
  return (
    <div className="project-menu-dropdown">
      <div>
        <h1>Habreno</h1>
      </div>
      <button type="button" aria-haspopup="dialog" onClick={() => { onClose(); onOpenSettings() }}>Settings</button>
      {onOpenModelPreferences && <button type="button" aria-haspopup="dialog"
        onClick={() => { onClose(); onOpenModelPreferences() }}>Model preferences</button>}
      {onOpenPortalAccount && <button type="button" onClick={() => { onOpenPortalAccount(); onClose() }}>
        {isPortalSignedIn ? 'Catalogue account' : 'Catalogue admin sign-in'}
      </button>}
      {onOpenAccount && <button type="button" onClick={() => { onOpenAccount(); onClose() }}>Account &amp; workspace</button>}
      {onOpenDesignAssistant && <button type="button" onClick={() => { onOpenDesignAssistant(); onClose() }}>AI Design Assistant</button>}
      <button
        type="button"
        onClick={() => {
          onNewProject()
          onClose()
        }}
      >
        New
      </button>
      {onOpenWorkspaceProjects && <button type="button" aria-haspopup="dialog" onClick={() => {
        onOpenWorkspaceProjects()
        onClose()
      }}>Open...</button>}
      <button
        type="button"
        onClick={() => {
          onLoadProject()
          onClose()
        }}
      >
        {onOpenWorkspaceProjects ? 'Open from device...' : 'Open...'}
      </button>
      <section className="project-menu-recent" aria-label="Recent models">
        <h2 className="viewport-menu-heading">Recent</h2>
        {recentProjects.length ? recentProjects.map(project => (
          <button key={project.id} type="button" title={project.handle ? project.fileName : `${project.fileName} (stored copy)`}
            onClick={() => { onLoadRecentProject(project.id); onClose() }}>
            {project.fileName}
          </button>
        )) : <p className="viewport-menu-description">No recent models</p>}
      </section>
      <button
        type="button"
        disabled={!canSave}
        title={saveToDevice ? 'Save to this device' : 'Save to your workspace when signed in'}
        onClick={() => {
          onSaveProject()
          onClose()
        }}
      >
        Save
      </button>
      {onSaveToCloud && <button type="button" disabled={isSaving} onClick={() => { onSaveToCloud(); onClose() }}>Save to cloud</button>}
      <button type="button" disabled={isSaving} onClick={() => { onSaveToDevice(); onClose() }}>Save to device</button>
      {onDownloadCopy && <button type="button" disabled={isSaving} onClick={() => { onDownloadCopy(); onClose() }}>Download copy</button>}
      {onOpenObjectBrowser && <button type="button" onClick={() => { onOpenObjectBrowser(); onClose() }}>Object browser</button>}
      {onOpenKitchenDesigner && <button type="button" onClick={() => { onOpenKitchenDesigner(); onClose() }}>Kitchen designer</button>}
      <button
        type="button"
        onClick={() => {
          onOpenMaterialEditor()
          onClose()
        }}
      >
        Material browser
      </button>
      <label className="project-menu-checkbox">
        <input
          type="checkbox"
          checked={isEngineConsoleOpen}
          onChange={(event) =>
            onEngineConsoleOpenChange(event.target.checked)
          }
        />
        Console
      </label>
    </div>
  )
}
