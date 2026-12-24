import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button, ButtonLink, Notice, PageHeader, Sheet } from '../components/ui'
import { saveProject } from '../data/actions'
import { useAction, useProject } from '../data/hooks'
import { CATEGORY_ENTRY } from '../data/types'
import { BackupButton, backupIsDue, backupState } from '../features/backup'
import { EntryDialog } from '../features/entries'
import { FIELDS, RecordDialog } from '../features/records'
import { TaskLine } from '../features/tasks'
import { ago, day, isLate } from '../lib/format'

export function DashboardPage() {
  const { project, entries, milestones, tasks, files } = useProject()
  const base = `/p/${project.id}`
  const navigate = useNavigate()
  const [open, setOpen] = useState<'context' | 'entry'>()
  const save = useAction((context: string) => saveProject(project.id, { context }), { done: 'Context saved', inForm: true })

  const late = [...milestones.filter((m) => isLate(m.target_date, m.status)), ...tasks.filter((t) => isLate(t.due_date, t.status))]
  const next = milestones.filter((m) => m.status !== 'completed').sort((a, b) => (a.target_date ?? '9999').localeCompare(b.target_date ?? '9999')).slice(0, 4)
  const todo = tasks.filter((t) => t.status !== 'completed').sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999')).slice(0, 5)
  const byDate = [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
  const decisions = byDate.filter((e) => e.category === 'decision').slice(0, 4)
  const questions = byDate.filter((e) => e.category === 'question' && !e.resolved)
  const recent = [
    ...entries.map((e) => ({ id: e.id, at: e.created_at, what: CATEGORY_ENTRY[e.category], title: e.title, to: `memory?open=${e.id}` })),
    ...files.map((f) => ({ id: f.id, at: f.created_at, what: 'file', title: f.name, to: `files?open=${f.id}` })),
    ...tasks.filter((t) => t.completed_at).map((t) => ({ id: t.id, at: t.completed_at!, what: 'task completed', title: t.title, to: `tasks?open=${t.id}` })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)
  const hasContent = entries.length + milestones.length + tasks.length + files.length > 0

  return (
    <>
      <PageHeader title={project.name} actions={<><ButtonLink to={`${base}/claude`}>Ask Claude</ButtonLink><Button look="primary" onClick={() => setOpen('entry')}>Add entry</Button></>}>{project.description}</PageHeader>

      {project.sample && (
        <div className="mb-4"><Notice>
          <strong>This is sample data.</strong> The team, the files and the plan are invented. Change anything you like, and try <Link className="font-semibold text-pen underline underline-offset-3" to={`${base}/claude`}>Ask Claude</Link>. You can delete the project under <Link className="font-semibold text-pen underline underline-offset-3" to={`${base}/settings`}>Backup and settings</Link>.
        </Notice></div>
      )}
      {hasContent && backupIsDue(project) && (
        <section aria-label="Backup reminder" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-marker-soft px-5 py-3.5">
          <p className="min-w-0 basis-72 grow"><strong>{backupState(project) === 'never' ? 'This project has no backup yet.' : `The last backup is from ${ago(project.last_backup_at!)}, and the project has changed.`}</strong> It exists only in this browser. Clearing the browser's data would delete it.</p>
          <BackupButton small />
        </section>
      )}
      {late.length > 0 && <p className="mb-6 rounded-xl bg-late-soft px-5 py-3.5"><strong>Behind schedule:</strong> {late.slice(0, 3).map((x) => x.title).join(', ')}{late.length > 3 && ` and ${late.length - 3} more`}</p>}

      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[1.55fr_1fr]">
        <Sheet className="h-fit divide-y">
          <Block title="Context" action={<Button small look="quiet" onClick={() => setOpen('context')}>Edit</Button>}>
            {project.context ? <p className="prose-plain line-clamp-6 max-w-[68ch]">{project.context}</p> : <p className="text-muted">Describe the goals and constraints. Claude gets this text with every prompt.</p>}
          </Block>
          {!hasContent && (
            <Block title="Where to start">
              <ul className="space-y-1.5">
                <li><button type="button" className="font-semibold text-pen" onClick={() => setOpen('entry')}>Add a discussion</button> with its screenshots or documents.</li>
                <li>Let Claude draft a structure: <Link className="font-semibold text-pen" to={`${base}/claude?kind=start`}>get a prompt</Link> built from the context above.</li>
                <li>Or plan it yourself on the <Link className="font-semibold text-pen" to={`${base}/roadmap`}>roadmap</Link>.</li>
              </ul>
            </Block>
          )}
          {hasContent && <>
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
            <Block title="Next tasks" action={<ButtonLink small look="quiet" to={`${base}/tasks`}>All tasks</ButtonLink>}>
              {todo.length ? <ul className="-mx-5 sm:-mx-6">{todo.map((t) => <TaskLine key={t.id} task={t} onOpen={() => navigate(`${base}/tasks?open=${t.id}`)} />)}</ul> : <p className="text-muted">{tasks.length ? 'Everything is done.' : 'No tasks yet.'}</p>}
            </Block>
            <Block title="Latest decisions" action={<ButtonLink small look="quiet" to={`${base}/memory?category=decision`}>All decisions</ButtonLink>}>
              {decisions.length ? <ul className="space-y-2">{decisions.map((d) => (
                <li key={d.id} className="flex gap-4"><Link to={`${base}/memory?open=${d.id}`} className="grow font-semibold hover:text-pen">{d.title}</Link><span className="shrink-0 text-muted">{day(d.date)}</span></li>
              ))}</ul> : <p className="text-muted">No decisions recorded yet.</p>}
            </Block>
            {questions.length > 0 && (
              <Block title="Still open" action={<ButtonLink small look="quiet" to={`${base}/memory?category=question`}>All questions</ButtonLink>}>
                <ul className="list-disc space-y-1 pl-5 marker:text-muted">{questions.slice(0, 5).map((q) => <li key={q.id}><Link to={`${base}/memory?open=${q.id}`} className="hover:text-pen">{q.title}</Link></li>)}</ul>
              </Block>
            )}
          </>}
        </Sheet>
        {recent.length > 0 && (
          <section>
            <h2 className="mb-4 text-lg">Recently</h2>
            <ol className="space-y-3.5">
              {recent.map((r) => (
                <li key={`${r.what}${r.id}`} className="[overflow-wrap:anywhere]"><Link to={`${base}/${r.to}`} className="font-semibold hover:text-pen">{r.title}</Link><p className="text-sm text-muted first-letter:uppercase">{r.what}, {ago(r.at)}</p></li>
              ))}
            </ol>
          </section>
        )}
      </div>
      {open === 'entry' && <EntryDialog onClose={() => setOpen(undefined)} />}
      {open === 'context' && <RecordDialog heading="Project context" fields={FIELDS.project} initial={{ context: project.context }} submitLabel="Save context" onSubmit={(v) => save.run(String(v.context ?? '').trim())} onClose={() => setOpen(undefined)} />}
    </>
  )
}

const Block = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <section className="px-5 py-4 sm:px-6">
    <div className="mb-2 flex min-h-8 items-center justify-between gap-4"><h2 className="text-lg">{title}</h2>{action}</div>
    {children}
  </section>
)
