import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { workspaceEnabled } from './workspace/workspaceClient'

const App = lazy(() => import('./App.tsx'))
const WorkspaceHouseViewer = lazy(() => import('./viewer/WorkspaceHouseViewer.tsx'))
const projectId = workspaceEnabled ? new URLSearchParams(location.search).get('view') : null

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>
      {projectId ? <WorkspaceHouseViewer id={projectId} /> : <App />}
    </Suspense>
  </StrictMode>,
)
