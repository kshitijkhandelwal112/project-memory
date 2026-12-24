import { useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { unpack } from '../backup/backup'
import { Badge, Button, ButtonLink, Dialog, Empty, Loading, Notice, Sheet } from '../components/ui'
import { askToKeepData } from '../data/actions'
import { useAction, useStored } from '../data/hooks'
import { getStore } from '../data/store'
import { BackupStatus } from '../features/backup'
import { ago, day, today } from '../lib/format'
import { openSample } from '../sample/sample'

export const ICON = `${import.meta.env.BASE_URL}icon.svg`

export function PlainPage({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto min-h-dvh w-full max-w-6xl px-5 pb-16">
      <header className="py-5"><Link to="/" className="inline-flex items-center gap-2.5 font-display text-lg font-bold"><img src={ICON} alt="" className="size-7" />Project Memory</Link></header>
      <main>{children}</main>
    </div>
  )
}

export function HomePage() {
  const { data: projects, error } = useStored((s) => s.listProjects(), 'projects')
  if (error) return <PlainPage><Empty title="Your projects cannot be opened" action={<Button look="primary" onClick={() => location.reload()}>Reload</Button>}>{error.message}</Empty></PlainPage>
  if (!projects) return <Loading label="Opening your projects" />
  if (!projects.length) return <Welcome />
  return (
    <PlainPage>
      <div className="mt-4 mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl">Your projects</h1>
        <div className="flex flex-wrap gap-2">{!projects.some((p) => p.sample) && <SampleButton />}<RestoreButton /><ButtonLink to="/new" look="primary">New project</ButtonLink></div>
      </div>
      <Sheet>
        <ul className="divide-y">
          {projects.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-4 sm:px-6">
              <Link to={`/p/${p.id}`} className="group min-w-0 grow basis-72">
                <span className="block font-display text-lg font-semibold group-hover:text-pen">{p.name}{p.sample && <span className="ml-2 align-middle font-sans"><Badge tone="marker">Sample data</Badge></span>}</span>
                {p.description && <span className="block truncate text-muted">{p.description}</span>}
              </Link>
              <span className="text-sm text-muted">Changed {ago(p.updated_at)}<BackupStatus project={p} /></span>
            </li>
          ))}
        </ul>
      </Sheet>
      <p className="mt-6 max-w-2xl text-sm text-muted">These projects exist only in this browser on this device. Download a backup of each one now and then, from its Backup page.</p>
    </PlainPage>
  )
}

function Welcome() {
  return (
    <PlainPage>
      <section className="grid items-center gap-x-14 gap-y-10 pt-4 lg:grid-cols-[1fr_1.1fr] lg:pt-10">
        <div>
          <h1 className="text-[clamp(2.4rem,5.4vw,4rem)] leading-[1.02] tracking-[-0.03em]">Your chats decide things. Keep them.</h1>
          <p className="mt-6 max-w-lg text-lg text-muted">
            One place per project for what was discussed and decided, the files behind it, the roadmap and the tasks. Stored in this browser, on this device.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink to="/new" look="primary">Create a project</ButtonLink>
            <SampleButton />
            <RestoreButton />
          </div>
          <p className="mt-4 max-w-lg text-muted">No account and no server. Nothing you add is sent anywhere. The sample project is invented, and you can delete it any time.</p>
        </div>
        <ChatToRecord />
      </section>
      <section className="mt-24 grid gap-x-14 gap-y-10 md:grid-cols-[1fr_1.6fr]">
        <h2 className="text-3xl">What it keeps, and how Claude helps</h2>
        <dl className="divide-y border-y">
          <Row term="Memory">Summaries, decisions, ideas, technical notes, resources and open questions, by topic or by date.</Row>
          <Row term="Files">Screenshots, PDFs and documents stay attached to the notes they belong to, in their original form.</Row>
          <Row term="Roadmap and tasks">Phases and milestones on a timeline, with tasks that belong to them.</Row>
          <Row term="Claude, by copy and paste">The app writes a prompt with your project's context. You paste it into Claude, paste the answer back, and choose what to keep.</Row>
          <Row term="Backups">Download a project as a ZIP and restore it in any browser.</Row>
        </dl>
      </section>
    </PlainPage>
  )
}
const Row = ({ term, children }: { term: string; children: ReactNode }) => (
  <div className="grid gap-1 py-4 sm:grid-cols-[15rem_1fr] sm:gap-6"><dt className="font-semibold">{term}</dt><dd className="text-muted">{children}</dd></div>
)

/** Adds the invented example next to your own projects, or opens it if it is already there. */
function SampleButton() {
  const navigate = useNavigate()
  const open = useAction(async () => navigate(`/p/${await openSample()}`))
  return <Button busy={open.busy} onClick={() => open.start()}>Try the sample project</Button>
}

export function RestoreButton() {
  const picker = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const [damaged, setDamaged] = useState<{ id: string; names: string[] }>()
  const [failed, setFailed] = useState<string>()
  const restore = useAction(async (file: File) => {
    const { data, bytes, damaged } = await unpack(file)
    const store = await getStore()
    const names = (await store.listProjects()).map((p) => p.name)
    if (names.includes(data.project.name)) data.project.name = `${data.project.name} (restored ${day(today())})`
    await store.addProject(data, bytes)
    askToKeepData()
    if (damaged.length) setDamaged({ id: data.project.id, names: damaged })
    else navigate(`/p/${data.project.id}`)
  }, { done: 'Project restored', inForm: true })
  return (
    <>
      <input ref={picker} type="file" accept=".zip,application/zip" hidden aria-label="Backup file" onChange={(e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) restore.run(file).catch((error: Error) => setFailed(error.message))
      }} />
      <Button busy={restore.busy} onClick={() => picker.current?.click()}>Restore a backup</Button>
      {failed && <Dialog title="The backup was not restored" onClose={() => setFailed(undefined)}><Notice tone="error">{failed}</Notice></Dialog>}
      {damaged && (
        <Dialog title="Restored, with files missing" onClose={() => navigate(`/p/${damaged.id}`)}>
          <div className="space-y-4">
            <p>All notes, tasks and the roadmap are back. These originals were missing or damaged in the ZIP:</p>
            <ul className="list-disc pl-5">{damaged.names.map((n, i) => <li key={i}>{n}</li>)}</ul>
            <Button look="primary" onClick={() => navigate(`/p/${damaged.id}`)}>Open the project</Button>
          </div>
        </Dialog>
      )}
    </>
  )
}

// The idea in one picture: a noisy chat, the marker finding what matters, the record.
const CHAT: { who: string; text: ReactNode }[] = [
  { who: 'Meera', text: 'anyone seen my charger 😭' },
  { who: 'Arjun', text: <>ok so <Swipe at={0.5}>we go with the surface code</Swipe>, everyone fine?</> },
  { who: 'Dev', text: 'pizza at 8?' },
  { who: 'Dev', text: <>also <Swipe at={1.1}>simulator has to run by 12 Jan</Swipe></> },
  { who: 'Arjun', text: <><Swipe at={1.7}>numpy or C++ tho?</Swipe> lets see</> },
]
const RECORD = [
  { kind: 'Decision', text: 'Use the surface code', at: 0.9 },
  { kind: 'Task', text: 'Get the simulator running, due 12 Jan', at: 1.5 },
  { kind: 'Open question', text: 'NumPy or C++ for the simulator?', at: 2.1 },
]
function Swipe({ at, children }: { at: number; children: ReactNode }) {
  return <span className="swipe box-decoration-clone px-0.5" style={{ animationDelay: `${at}s` }}>{children}</span>
}
function ChatToRecord() {
  return (
    <figure aria-label="Example: a group chat, and the three things worth keeping from it" className="relative">
      <div className="space-y-2 rounded-2xl bg-ink/8 p-4 pb-28 sm:p-6 sm:pb-28">
        {CHAT.map((m, i) => (
          <p key={i} className="w-fit max-w-[85%] rounded-xl bg-paper px-3.5 py-2"><span className="mr-2 text-sm font-semibold text-muted">{m.who}</span>{m.text}</p>
        ))}
      </div>
      <figcaption className="relative -mt-22 ml-4 rounded-xl border-2 border-ink bg-paper sm:ml-16">
        <ul className="divide-y">
          {RECORD.map((r) => (
            <li key={r.kind} className="appear grid grid-cols-[7.5rem_1fr] gap-3 px-4 py-2.5" style={{ animationDelay: `${r.at}s` }}>
              <span className="text-muted">{r.kind}</span><span className="font-semibold">{r.text}</span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  )
}
