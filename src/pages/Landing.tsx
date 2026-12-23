import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ButtonLink, cx } from '../components/ui'
import { PublicPage, useMyProjects } from './public'

export function LandingPage() {
  const { data: projects = [] } = useMyProjects()
  return (
    <PublicPage>
      {projects.length > 0 && (
        <section className="mt-2 mb-14 rounded-xl border bg-paper p-5 sm:p-6">
          <h2 className="mb-2 text-xl">Your projects</h2>
          <ul className="divide-y">
            {projects.map((p) => (
              <li key={p.id}>
                <Link to={`/p/${p.id}`} className="group flex flex-wrap items-baseline gap-x-4 py-3">
                  <span className="font-semibold group-hover:text-pen">{p.name}</span>
                  <span className="min-w-0 grow basis-60 truncate text-muted">{p.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="grid items-center gap-x-14 gap-y-10 pt-4 lg:grid-cols-[1fr_1.1fr] lg:pt-10">
        <div>
          <h1 className="text-[clamp(2.4rem,5.4vw,4rem)] leading-[1.02] tracking-[-0.03em]">Your group chat decides things. Keep them.</h1>
          <p className="mt-6 max-w-lg text-lg text-muted">
            Go on talking in WhatsApp or Discord. Drop the screenshots, notes and documents that matter here. AI picks out what was decided, you approve it, and the whole team has one record of the project.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink to="/new" look="primary">Create a project</ButtonLink>
            <ButtonLink to="/join">Join with a project key</ButtonLink>
          </div>
          <p className="mt-4 text-muted">No account, email or password. Free to use.</p>
        </div>
        <ChatToRecord />
      </section>

      <section className="mt-24 grid gap-x-14 gap-y-10 md:grid-cols-[1fr_1.6fr]">
        <h2 className="text-3xl">Nothing becomes official until the leader says so</h2>
        <dl className="divide-y border-y">
          <Row term="Talk where you already talk">This is not another chat app. It holds what is left when the chat has scrolled away.</Row>
          <Row term="AI suggests, people decide">Suggestions wait in a review inbox with the exact words that support them. Approve, edit or reject each one.</Row>
          <Row term="Every entry has a source">Open any decision and see the screenshot or document it came from.</Row>
          <Row term="The plan stays current">Phases, milestones and tasks sit on one timeline. When a discussion moves a date, the change is suggested there too.</Row>
          <Row term="Take it with you">Export the whole project as a ZIP, with the original files, whenever you like.</Row>
        </dl>
      </section>
    </PublicPage>
  )
}

const Row = ({ term, children }: { term: string; children: ReactNode }) => (
  <div className="grid gap-1 py-4 sm:grid-cols-[15rem_1fr] sm:gap-6"><dt className="font-semibold">{term}</dt><dd className="text-muted">{children}</dd></div>
)

// The product in one picture: a noisy chat, the marker finding what matters, the record.
const CHAT: { who: string; text: ReactNode; me?: boolean }[] = [
  { who: 'Meera', text: 'anyone seen my charger 😭' },
  { who: 'Arjun', text: <>ok so <Swipe at={0.5}>we go with the surface code</Swipe>, everyone fine?</> },
  { who: 'Meera', text: 'yes finally', me: true },
  { who: 'Dev', text: 'pizza at 8?' },
  { who: 'Dev', text: <>also <Swipe at={1.1}>i'll have the simulator running by 12 Jan</Swipe></> },
  { who: 'Arjun', text: <><Swipe at={1.7}>numpy or C++ tho?</Swipe> lets see</> },
]
const RECORD = [
  { kind: 'Decision', text: 'Use the surface code', at: 0.9 },
  { kind: 'Task', text: 'Get the simulator running. Dev, due 12 Jan', at: 1.5 },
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
          <p key={i} className={cx('w-fit max-w-[85%] rounded-xl px-3.5 py-2', m.me ? 'ml-auto bg-pen-soft' : 'bg-paper')}>
            {!m.me && <span className="mr-2 text-sm font-semibold text-muted">{m.who}</span>}{m.text}
          </p>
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
