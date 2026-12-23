import { useEffect } from 'react'
import { Route, Routes, useLocation } from 'react-router'
import { ButtonLink, Empty } from './components/ui'
import { isConfigured } from './lib/supabase'
import { AssistantPage } from './pages/Assistant'
import { CreatePage } from './pages/Create'
import { DashboardPage } from './pages/Dashboard'
import { DecisionsPage } from './pages/Decisions'
import { FilesPage } from './pages/Files'
import { JoinPage } from './pages/Join'
import { LandingPage } from './pages/Landing'
import { MembersPage } from './pages/Members'
import { MemoryPage } from './pages/Memory'
import { MovePage } from './pages/Move'
import { PrivacyPage } from './pages/Privacy'
import { ProjectLayout } from './pages/ProjectLayout'
import { ReviewPage } from './pages/Review'
import { RoadmapPage } from './pages/Roadmap'
import { SettingsPage } from './pages/Settings'
import { TasksPage } from './pages/Tasks'

export function App() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0) // braces matter: newer browsers return a promise here, and React would take it for a cleanup function
  }, [pathname])

  if (!isConfigured) {
    return (
      <Empty title="This site is not connected to a database yet">
        Whoever set it up needs to provide VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY and build it again. The steps are in docs/DEPLOYMENT.md.
      </Empty>
    )
  }
  return (
    <Routes>
      <Route index element={<LandingPage />} />
      <Route path="new" element={<CreatePage />} />
      <Route path="join" element={<JoinPage />} />
      <Route path="move" element={<MovePage />} />
      <Route path="privacy" element={<PrivacyPage />} />
      <Route path="p/:projectId" element={<ProjectLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="assistant" element={<AssistantPage />} />
        <Route path="review" element={<ReviewPage />} />
        <Route path="memory" element={<MemoryPage view="knowledge" />} />
        <Route path="sources/:sourceId?" element={<MemoryPage view="sources" />} />
        <Route path="decisions" element={<DecisionsPage />} />
        <Route path="roadmap" element={<RoadmapPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="files" element={<FilesPage />} />
        <Route path="members" element={<MembersPage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Empty title="This page does not exist" action={<ButtonLink to="/">Go to the start page</ButtonLink>} />} />
    </Routes>
  )
}
