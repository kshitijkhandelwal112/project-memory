import { useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router'
import { ButtonLink, Empty } from './components/ui'
import { ClaudePage } from './pages/Claude'
import { CreatePage } from './pages/Create'
import { DashboardPage } from './pages/Dashboard'
import { FilesPage } from './pages/Files'
import { HomePage } from './pages/Home'
import { MemoryPage } from './pages/Memory'
import { ProjectLayout } from './pages/ProjectLayout'
import { RoadmapPage } from './pages/Roadmap'
import { SettingsPage } from './pages/Settings'
import { TasksPage } from './pages/Tasks'

export function App() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0) // braces matter: newer browsers return a promise here, and React would take it for a cleanup function
  }, [pathname])
  return (
    <Routes>
      <Route index element={<HomePage />} />
      <Route path="new" element={<CreatePage />} />
      <Route path="p/:projectId" element={<ProjectLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="memory" element={<MemoryPage />} />
        <Route path="roadmap" element={<RoadmapPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="files" element={<FilesPage />} />
        <Route path="claude" element={<ClaudePage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Empty title="This page does not exist" action={<ButtonLink to="/">Go to your projects</ButtonLink>} />} />
    </Routes>
  )
}
