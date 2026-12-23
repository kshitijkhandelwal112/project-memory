import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Badge, Button, ButtonLink, Loading, PageHeader, Sheet } from '../components/ui'
import { updateVersioned, useAction } from '../data/actions'
import { useActivity, useJoinRequests, useMemory, useProject, useProposals, useRoadmap, useTasks } from '../data/project'
import { ActivityFeed } from '../features/activity'
import { Person } from '../features/people'
import { FIELDS, RecordDialog } from '../features/records'
import { day, isLate, plural } from '../lib/format'

export function DashboardPage() {
  const { project, me, isOwner } = useProject()
  const base = `/p/${project.id}`
  const { data: proposals = [] } = useProposals()
  const { data: requests = [] } = useJoinRequests()
  const { data: memory = [] } = useMemory()
  const { data: tasks = [] } = useTasks()
  const { data: roadmap } = useRoadmap()
  const [amount, setAmount] = useState(40)
  const { data: activity } = useActivity(amount)
  const [editing, setEditing] = useState(false)
  const save = useAction((values: Record<string, unknown>, version: number) => updateVersioned('projects', project.id, version, values), { done: 'Overview saved', inForm: true })

  const milestones = roadmap?.milestones ?? []
  const waiting = proposals.filter((p) => p.status === 'pending')
  const late = [...milestones.filter((m) => isLate(m.target_date, m.status)), ...tasks.filter((t) => isLate(t.due_date, t.status))]
  const next = milestones.filter((m) => m.status !== 'completed').sort((a, b) => (a.target_date ?? '9999').localeCompare(b.target_date ?? '9999')).slice(0, 4)
  const mine = tasks.filter((t) => t.assignee_id === me.id && t.status !== 'completed').sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))
  const decisions = memory.filter((m) => m.category === 'decision' && m.status === 'active').reverse().slice(0, 4)
  const questions = memory.filter((m) => m.category === 'question' && m.status === 'active')
  const isNew = !memory.length && !milestones.length && !tasks.length && !waiting.length

  return (
    <>
      <PageHeader title={project.name} actions={<ButtonLink to={`${base}/assistant`} look="primary">Add a discussion</ButtonLink>}>{project.description}</PageHeader>

      {(waiting.length > 0 || (isOwner && requests.length > 0) || late.length > 0) && (
        <section className="mb-6 rounded-xl bg-marker-soft px-5 py-4">
          <h2 className="sr-only">Needs attention</h2>
          <ul className="space-y-1.5">
            {isOwner && requests.length > 0 && <li><Link to={`${base}/members`} className="font-semibold underline decoration-ink/30 underline-offset-3 hover:decoration-ink">{plural(requests.length, 'person wants', 'people want')} to join</Link></li>}
            {waiting.length > 0 && <li><Link to={`${base}/review`} className="font-semibold underline decoration-ink/30 underline-offset-3 hover:decoration-ink">{plural(waiting.length, 'suggestion')} waiting for {isOwner ? 'your' : "the owner's"} review</Link></li>}
            {late.length > 0 && <li>Behind schedule: {late.slice(0, 3).map((x) => x.title).join(', ')}{late.length > 3 && ` and ${late.length - 3} more`}</li>}
          </ul>
        </section>
      )}

      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[1.55fr_1fr]">
        <Sheet className="h-fit divide-y">
          <Block title="Overview" action={isOwner && <Button small look="quiet" onClick={() => setEditing(true)}>Edit</Button>}>
            {project.overview ? <p className="prose-plain max-w-[68ch]">{project.overview}</p> : <p className="text-muted">{isNew
              ? <>This project is empty. <Link className="font-semibold text-pen" to={`${base}/assistant`}>Describe it or add your first discussion</Link>, and AI suggests a structure.</>
              : 'No overview yet.'}</p>}
          </Block>
          <Block title="Next milestones" action={<ButtonLink small look="quiet" to={`${base}/roadmap`}>Roadmap</ButtonLink>}>
            {next.length ? (
              <ul className="space-y-3">
                {next.map((m) => (
                  <li key={m.id} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                    <Link to={`${base}/roadmap?open=${m.id}`} className="font-semibold hover:text-pen">{m.title}</Link>
                    <span className={isLate(m.target_date, m.status) ? 'font-semibold text-late' : 'text-muted'}>{day(m.target_date) || 'No date'}</span>
                    <progress value={m.progress} max={100} aria-label={`${m.title}: ${m.progress}%`} className="col-span-2 h-1.5 w-full appearance-none overflow-hidden rounded-full [&::-moz-progress-bar]:bg-pen [&::-webkit-progress-bar]:bg-ink/10 [&::-webkit-progress-value]:bg-pen" />
                  </li>
                ))}
              </ul>
            ) : <p className="text-muted">{milestones.length ? 'All milestones are complete.' : 'No milestones yet.'}</p>}
          </Block>
          <Block title="Latest decisions" action={<ButtonLink small look="quiet" to={`${base}/decisions`}>All decisions</ButtonLink>}>
            {decisions.length ? <ul className="space-y-2">{decisions.map((d) => (
              <li key={d.id} className="flex gap-4"><Link to={`${base}/decisions#${d.id}`} className="grow font-semibold hover:text-pen">{d.title}</Link><span className="shrink-0 text-muted">{day(d.decided_on)}</span></li>
            ))}</ul> : <p className="text-muted">No decisions recorded yet.</p>}
          </Block>
          {questions.length > 0 && (
            <Block title="Still open" action={<ButtonLink small look="quiet" to={`${base}/memory?section=question`}>All questions</ButtonLink>}>
              <ul className="list-disc space-y-1 pl-5 marker:text-muted">{questions.slice(0, 5).map((q) => <li key={q.id}><Link to={`${base}/memory?open=${q.id}`} className="hover:text-pen">{q.title}</Link></li>)}</ul>
            </Block>
          )}
          <Block title="Your tasks" action={<ButtonLink small look="quiet" to={`${base}/tasks`}>All tasks</ButtonLink>}>
            {mine.length ? <ul className="space-y-2">{mine.slice(0, 6).map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-3"><Link to={`${base}/tasks?open=${t.id}`} className="grow font-semibold hover:text-pen">{t.title}</Link>
                {t.status === 'blocked' && <Badge tone="late">Blocked</Badge>}<span className={isLate(t.due_date, t.status) ? 'font-semibold text-late' : 'text-muted'}>{day(t.due_date)}</span></li>
            ))}</ul> : <p className="text-muted">Nothing is assigned to you.</p>}
          </Block>
        </Sheet>

        <section>
          <h2 className="mb-4 text-lg">What happened</h2>
          {activity ? <ActivityFeed items={activity} /> : <Loading />}
          {activity?.length === amount && <Button small className="mt-4" onClick={() => setAmount(amount + 80)}>Show older</Button>}
          <p className="mt-6 flex items-center gap-2 text-sm text-muted">Signed in on this browser as <Person id={me.id} withName /></p>
        </section>
      </div>
      {editing && <RecordDialog heading="Project overview" fields={FIELDS.project} initial={{ ...project }} submitLabel="Save overview" onSubmit={(v, version) => save.run(v, version)} onClose={() => setEditing(false)} />}
    </>
  )
}

const Block = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <section className="px-5 py-4 sm:px-6">
    <div className="mb-2 flex min-h-8 items-center justify-between gap-4"><h2 className="text-lg">{title}</h2>{action}</div>
    {children}
  </section>
)
