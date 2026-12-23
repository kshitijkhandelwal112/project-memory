import { useQuery } from '@tanstack/react-query'
import { ChevronsUpDown, Files, Gavel, House, Inbox, ListChecks, Menu as MenuIcon, NotebookText, Search, Settings, Sparkles, Users, Waypoints, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router'
import { ButtonLink, cx, Empty, IconButton, Loading } from '../components/ui'
import { key, ProjectContext, useJoinRequests, useLiveUpdates, useProject, useProposals, type LiveState, type ProjectAccess } from '../data/project'
import type { Member, Project } from '../data/types'
import { SearchDialog } from '../features/search'
import { db, run } from '../lib/supabase'
import { Logo, useMyProjects } from './public'

/** Loads the project, works out what I may do, and draws the frame around every project page. */
export function ProjectLayout() {
  const id = useParams().projectId!
  const { data, isPending, error } = useQuery({
    queryKey: key(id, 'project'),
    queryFn: async () => {
      const user = (await db.auth.getSession()).data.session?.user.id
      if (!user) return null
      const [projects, members] = await Promise.all([
        run(db.from('projects').select('id, name, description, category, overview, members_can_edit_roadmap, members_can_edit_memory, version, created_at').eq('id', id)),
        run(db.from('project_members').select('id, user_id, display_name, role, status, joined_at').eq('project_id', id).eq('user_id', user).eq('status', 'active')),
      ])
      // Row level security returns nothing for projects I am not in.
      return projects[0] && members[0] ? { project: projects[0] as Project, me: members[0] as Member } : null
    },
    refetchInterval: 60_000, // also notices being removed
  })
  const access = useMemo<ProjectAccess | null>(() => {
    if (!data) return null
    const isOwner = data.me.role === 'owner'
    return { ...data, isOwner, canEditRoadmap: isOwner || data.project.members_can_edit_roadmap, canEditMemory: isOwner || data.project.members_can_edit_memory }
  }, [data])

  useEffect(() => {
    document.title = data ? `${data.project.name}, Project Memory` : 'Project Memory'
    return () => void (document.title = 'Project Memory')
  }, [data])

  if (isPending) return <Loading label="Opening the project" />
  if (error) return <Empty title="The project could not be loaded" action={<ButtonLink to="/">Go to the start page</ButtonLink>}>{error.message}</Empty>
  if (!access) {
    return (
      <div className="px-5 py-5"><Logo />
        <Empty title="This browser has no access to that project" action={<><ButtonLink to="/join" look="primary">Ask to join</ButtonLink><ButtonLink to="/move">Use a device code</ButtonLink></>}>
          Either you were never admitted, your membership ended, or this browser's data was cleared. The link alone does not open a project.
        </Empty>
      </div>
    )
  }
  return <ProjectContext value={access}><Frame /></ProjectContext>
}

function Frame() {
  const { project, me } = useProject()
  const live = useLiveUpdates(project.id)
  const [open, setOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => setOpen(false), [pathname])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearching(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="lg:grid lg:grid-cols-[16rem_1fr]">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-paper focus:p-2">Skip to content</a>
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b bg-canvas px-3 py-2 lg:hidden">
        <IconButton label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <X className="size-5" /> : <MenuIcon className="size-5" />}</IconButton>
        <span className="grow truncate font-display font-semibold">{project.name}</span>
        <IconButton label="Search" onClick={() => setSearching(true)}><Search className="size-5" /></IconButton>
      </header>
      <aside className={cx('z-20 flex-col bg-canvas lg:sticky lg:top-0 lg:flex lg:h-dvh lg:border-r', open ? 'fixed inset-0 top-[49px] flex overflow-y-auto' : 'hidden')}>
        <ProjectPicker />
        <button type="button" onClick={() => setSearching(true)} className="mx-3 mb-2 hidden items-center gap-2 rounded-lg border bg-paper px-3 py-1.5 text-left text-muted hover:border-ink/40 lg:flex">
          <Search className="size-4" aria-hidden /><span className="grow">Search</span><kbd className="font-sans text-xs">{/mac/i.test(navigator.userAgent) ? '⌘' : 'Ctrl '}K</kbd>
        </button>
        <Navigation />
        <div className="mt-auto space-y-1 border-t px-5 py-4 text-sm">
          <p className="truncate font-semibold">{me.display_name}</p>
          <p className="text-muted">{me.role === 'owner' ? 'Project owner' : 'Member'}</p>
          <Live state={live} />
        </div>
      </aside>
      <main id="content" className="mx-auto w-full max-w-6xl min-w-0 px-4 py-6 sm:px-8 sm:py-9"><Outlet /></main>
      {searching && <SearchDialog onClose={() => setSearching(false)} />}
    </div>
  )
}

const Live = ({ state }: { state: LiveState }) => (
  <p className="flex items-center gap-2 text-muted">
    <span aria-hidden className={cx('size-2 rounded-full', { live: 'bg-good', connecting: 'bg-muted/50', offline: 'bg-late' }[state])} />
    {{ live: 'Live updates on', connecting: 'Connecting', offline: 'Live updates off, checking every minute' }[state]}
  </p>
)

function ProjectPicker() {
  const { project } = useProject()
  const { data: projects = [] } = useMyProjects()
  const navigate = useNavigate()
  return (
    <div className="px-3 pt-4 pb-3">
      <Link to="/" className="mb-3 flex items-center gap-2 px-2 text-sm font-semibold text-muted hover:text-ink"><img src="/icon.svg" alt="" className="size-5" />Project Memory</Link>
      <label className="relative block">
        <span className="sr-only">Switch project</span>
        <select value={`/p/${project.id}`} onChange={(e) => navigate(e.target.value)} className="w-full appearance-none truncate rounded-lg px-2 py-1 pr-8 font-display text-lg font-semibold hover:bg-ink/6">
          {!projects.some((p) => p.id === project.id) && <option value={`/p/${project.id}`}>{project.name}</option>}
          {projects.map((p) => <option key={p.id} value={`/p/${p.id}`}>{p.name}</option>)}
          <option value="/new">Create a new project</option>
          <option value="/join">Join another project</option>
        </select>
        <ChevronsUpDown className="pointer-events-none absolute top-2.5 right-2 size-4 text-muted" aria-hidden />
      </label>
    </div>
  )
}

function Navigation() {
  const { project, isOwner } = useProject()
  const { data: proposals = [] } = useProposals()
  const { data: requests = [] } = useJoinRequests()
  const waiting = proposals.filter((p) => p.status === 'pending').length
  const items = [
    { to: '', label: 'Overview', icon: House },
    { to: 'assistant', label: 'Assistant', icon: Sparkles },
    { to: 'review', label: 'Review', icon: Inbox, count: waiting },
    { to: 'memory', label: 'Memory', icon: NotebookText },
    { to: 'decisions', label: 'Decisions', icon: Gavel },
    { to: 'roadmap', label: 'Roadmap', icon: Waypoints },
    { to: 'tasks', label: 'Tasks', icon: ListChecks },
    { to: 'files', label: 'Files', icon: Files },
    { to: 'members', label: 'Members', icon: Users, count: isOwner ? requests.length : 0 },
    { to: 'settings', label: 'Settings', icon: Settings },
  ]
  return (
    <nav aria-label="Project" className="px-3 pb-6">
      {items.map(({ to, label, icon: Icon, count }) => (
        <NavLink key={label} to={`/p/${project.id}${to && `/${to}`}`} end={!to} className="group flex min-h-9 items-center gap-3 rounded-lg px-2.5 text-ink hover:bg-ink/6">
          {({ isActive }) => (
            <>
              <Icon className={cx('size-[1.125rem]', isActive ? 'text-ink' : 'text-muted')} aria-hidden />
              <span className="grow">{isActive ? <mark className="font-semibold">{label}</mark> : label}</span>
              {count ? <span className="rounded bg-pen px-1.5 text-sm font-semibold text-white" aria-label={`${count} waiting`}>{count}</span> : null}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

