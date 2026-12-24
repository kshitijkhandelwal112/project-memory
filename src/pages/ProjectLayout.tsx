import { ArchiveRestore, ChevronsUpDown, Files, House, ListChecks, Menu as MenuIcon, NotebookText, Search, Sparkles, Waypoints, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router'
import { Button, ButtonLink, cx, Empty, IconButton, Loading } from '../components/ui'
import { ProjectContext, useProject, useStored } from '../data/hooks'
import { BackupStatus } from '../features/backup'
import { SearchDialog } from '../features/search'
import { ICON } from './Home'

/** Loads the project once for all its pages, and draws the frame around them. */
export function ProjectLayout() {
  const id = useParams().projectId!
  const { data, error } = useStored((s) => s.loadProject(id), id)
  const name = data?.project.name
  useEffect(() => {
    document.title = name ? `${name}, Project Memory` : 'Project Memory'
    return () => void (document.title = 'Project Memory')
  }, [name])

  if (error) return <Empty title="The project cannot be opened" action={<Button look="primary" onClick={() => location.reload()}>Reload</Button>}>{error.message}</Empty>
  if (data === undefined) return <Loading label="Opening the project" />
  if (data === null) {
    return (
      <Empty title="This project is not in this browser" action={<ButtonLink to="/" look="primary">Go to your projects</ButtonLink>}>
        It was deleted, or it was created in another browser or at another address. A backup ZIP can bring it here.
      </Empty>
    )
  }
  return <ProjectContext value={data}><Frame key={id} /></ProjectContext>
}

function Frame() {
  const { project } = useProject()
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
        <Link to={`/p/${project.id}/settings`} className="mt-auto block border-t px-5 py-4 text-sm text-muted hover:text-ink">
          {project.sample ? <><span className="block font-semibold text-ink">Sample data</span>Invented, safe to change or delete</> : <>Stored only in this browser<BackupStatus project={project} /></>}
        </Link>
      </aside>
      <main className="mx-auto w-full max-w-6xl min-w-0 px-4 py-6 sm:px-8 sm:py-9"><Outlet /></main>
      {searching && <SearchDialog onClose={() => setSearching(false)} />}
    </div>
  )
}

function ProjectPicker() {
  const { project } = useProject()
  const { data: projects = [project] } = useStored((s) => s.listProjects(), 'projects')
  const navigate = useNavigate()
  return (
    <div className="px-3 pt-4 pb-3">
      <Link to="/" className="mb-3 flex items-center gap-2 px-2 text-sm font-semibold text-muted hover:text-ink"><img src={ICON} alt="" className="size-5" />All projects</Link>
      <label className="relative block">
        <span className="sr-only">Switch project</span>
        <select value={`/p/${project.id}`} onChange={(e) => navigate(e.target.value)} className="w-full appearance-none truncate rounded-lg px-2 py-1 pr-8 font-display text-lg font-semibold hover:bg-ink/6">
          {projects.map((p) => <option key={p.id} value={`/p/${p.id}`}>{p.name}</option>)}
          <option value="/new">Create a new project</option>
        </select>
        <ChevronsUpDown className="pointer-events-none absolute top-2.5 right-2 size-4 text-muted" aria-hidden />
      </label>
    </div>
  )
}

function Navigation() {
  const { project } = useProject()
  const items = [
    { to: '', label: 'Overview', icon: House },
    { to: 'memory', label: 'Memory', icon: NotebookText },
    { to: 'roadmap', label: 'Roadmap', icon: Waypoints },
    { to: 'tasks', label: 'Tasks', icon: ListChecks },
    { to: 'files', label: 'Files', icon: Files },
    { to: 'claude', label: 'Ask Claude', icon: Sparkles },
    { to: 'settings', label: 'Backup and settings', icon: ArchiveRestore },
  ]
  return (
    <nav aria-label="Project" className="px-3 pb-6">
      {items.map(({ to, label, icon: Icon }) => (
        <NavLink key={label} to={`/p/${project.id}${to && `/${to}`}`} end={!to} className="flex min-h-9 items-center gap-3 rounded-lg px-2.5 text-ink hover:bg-ink/6">
          {({ isActive }) => (
            <>
              <Icon className={cx('size-[1.125rem]', isActive ? 'text-ink' : 'text-muted')} aria-hidden />
              {isActive ? <mark className="font-semibold">{label}</mark> : label}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
