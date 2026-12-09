import { useEffect, useState } from 'react'
import { AccountDialog } from '../components/AccountDialog'
import { readLocalMaterial } from '../materials/localMaterials'
import { mergeProjectModelDefinitions } from '../models/projectModelCatalog'
import { loadPortalCatalog } from '../portalCatalog'
import { workspaceClient } from '../workspace/workspaceClient'
import { HouseViewer } from './HouseViewer'
import { parsePublishedHouse, type PublishedHouse } from './viewerProject'

export default function WorkspaceHouseViewer({ id }: { id: string }) {
  const [house, setHouse] = useState<PublishedHouse>()
  const [accountOpen, setAccountOpen] = useState(false)
  const [signedOut, setSignedOut] = useState(false)
  const [error, setError] = useState('')
  const [revision, reload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const session = await workspaceClient.session(signal)
      if (signal.aborted) return
      if (!session.user) {
        setSignedOut(true)
        setAccountOpen(true)
        return
      }
      setSignedOut(false)
      const { assets } = await workspaceClient.list(signal)
      const asset = assets.find(item => item.id === id && item.kind === 'project')
      if (!asset) throw new Error('This design was not found in your workspace.')
      const [contents, catalogue] = await Promise.all([
        workspaceClient.readProject(id, signal),
        loadPortalCatalog().catch(() => null),
      ])
      if (signal.aborted) return
      const project = JSON.parse(contents)
      const next = parsePublishedHouse({
        title: asset.name.replace(/\.json$/i, ''),
        project,
        materials: [...(catalogue?.materials ?? []), ...(project?.materialDefinitions ?? []).map(readLocalMaterial)],
      })
      next.project.modelDefinitions = mergeProjectModelDefinitions(catalogue?.models ?? [], next.project.modelDefinitions ?? [])
      setHouse(next)
    }
    void load().catch(error => {
      if (!signal.aborted) setError(error instanceof Error ? error.message : 'Could not open this design.')
    })
    return () => controller.abort()
  }, [id, revision])
  if (house) return <HouseViewer house={house} />
  return <main className="workspace-viewer-status">
    <h1>Habreno</h1>
    {error ? <p role="alert">{error}</p> : signedOut
      ? <p>Sign in to view this design from your workspace.</p>
      : <p role="status">Opening design…</p>}
    {(signedOut || error) && <button type="button" onClick={() => setAccountOpen(true)}>My designs</button>}
    <a href="./">Open editor</a>
    {accountOpen && <AccountDialog onClose={() => setAccountOpen(false)}
      onSignedIn={() => { setError(''); setAccountOpen(false); reload(value => value + 1) }} />}
  </main>
}
