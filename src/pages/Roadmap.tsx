import { ArrowDown, ArrowUp } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Button, ButtonLink, Confirm, Dialog, Empty, IconButton, Menu, PageHeader, Sheet } from '../components/ui'
import { deleteRecord, reorderMilestones, reorderPhases, saveRecord } from '../data/actions'
import { useAction, useProject } from '../data/hooks'
import { STAGES, type Milestone, type Phase } from '../data/types'
import { SourceChips } from '../features/entries'
import { FIELDS, RecordDialog, RecordForm } from '../features/records'
import { TaskDialog, TaskLine } from '../features/tasks'
import { condition, ConditionLabel, Timeline, TimelineLegend } from '../features/timeline'
import { day, plural } from '../lib/format'

type Open = { type: 'phase'; phase?: Phase } | { type: 'milestone'; phaseId?: string } | { type: 'delete-phase'; phase: Phase } | null

export function RoadmapPage() {
  const data = useProject()
  const { project } = data
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState<Open>(null)
  const savePhase = useAction((phase: Phase | undefined, values: Partial<Phase>) => saveRecord(data, 'phases', values, phase), { done: 'Phase saved', inForm: true })
  const removePhase = useAction(async (id: string) => { await deleteRecord(data, 'phases', id); setOpen(null) }, { done: 'Phase removed' })
  const movePhases = useAction((list: Phase[]) => reorderPhases(project.id, list))
  const moveMilestones = useAction((list: Milestone[]) => reorderMilestones(project.id, list))
  const moving = movePhases.busy || moveMilestones.busy
  const phases = [...data.phases].sort((a, b) => a.position - b.position)
  const milestones = [...data.milestones].sort((a, b) => a.position - b.position)
  const opened = milestones.find((m) => m.id === params.get('open'))
  const close = () => { setOpen(null); setParams({}) }

  const movePhase = (index: number, by: number) => {
    const list = [...phases]
    ;[list[index], list[index + by]] = [list[index + by], list[index]]
    movePhases.start(list)
  }
  // Moving past the edge of a phase moves the milestone into the neighbouring phase.
  const order = [...phases.map((p) => p.id), null].map((id) => ({ id, items: milestones.filter((m) => m.phase_id === id) }))
  const moveMilestone = (m: Milestone, by: number) => {
    const groups = order.map((g) => ({ id: g.id, items: [...g.items] }))
    const g = groups.findIndex((x) => x.id === m.phase_id)
    const i = groups[g].items.findIndex((x) => x.id === m.id)
    groups[g].items.splice(i, 1)
    if (i + by >= 0 && i + by <= groups[g].items.length) groups[g].items.splice(i + by, 0, m)
    else if (groups[g + by]) groups[g + by].items.splice(by > 0 ? 0 : groups[g + by].items.length, 0, m)
    else return
    moveMilestones.start(groups.flatMap((x) => x.items.map((item) => ({ ...item, phase_id: x.id }))))
  }
  const flat = order.flatMap((g) => g.items)

  return (
    <>
      <PageHeader title="Roadmap" actions={<>
        <Button onClick={() => setOpen({ type: 'phase' })}>Add phase</Button><Button look="primary" onClick={() => setOpen({ type: 'milestone' })}>Add milestone</Button></>}>
        Phases, and the milestones that mark progress in them.
      </PageHeader>
      {!phases.length && !milestones.length ? (
        <Sheet><Empty title="No roadmap yet" action={<><Button look="primary" onClick={() => setOpen({ type: 'phase' })}>Add the first phase</Button><ButtonLink to={`/p/${project.id}/claude?kind=start`}>Draft it with Claude</ButtonLink></>}>Add phases such as “Research” and “Build”, then the milestones inside them.</Empty></Sheet>
      ) : (
        <div className="space-y-8">
          <Sheet className="overflow-hidden">
            <Timeline phases={phases} milestones={milestones} onOpen={(m) => setParams({ open: m.id })} />
            <div className="border-t px-5 py-2.5"><TimelineLegend /></div>
          </Sheet>
          <div className="space-y-6">
            {order.map(({ id, items }) => {
              const index = phases.findIndex((p) => p.id === id)
              const phase = phases[index]
              if (!phase && !items.length) return null
              const percent = items.length ? Math.round(items.reduce((sum, m) => sum + m.progress, 0) / items.length) : 0
              return (
                <section key={id ?? 'none'}>
                  <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <h2 className="text-xl">{phase?.title ?? 'Without a phase'}</h2>
                    {phase && <span className="text-muted">{[STAGES[phase.status], [day(phase.start_date), day(phase.end_date)].filter(Boolean).join(' to '), items.length ? `${percent}% done` : ''].filter(Boolean).join(', ')}</span>}
                    {phase && (
                      <span className="ml-auto flex items-center">
                        <IconButton label={`Move ${phase.title} up`} disabled={index === 0 || moving} onClick={() => movePhase(index, -1)}><ArrowUp className="size-4" /></IconButton>
                        <IconButton label={`Move ${phase.title} down`} disabled={index === phases.length - 1 || moving} onClick={() => movePhase(index, 1)}><ArrowDown className="size-4" /></IconButton>
                        <Menu label={`More for ${phase.title}`} items={[
                          { label: 'Edit phase', onSelect: () => setOpen({ type: 'phase', phase }) },
                          { label: 'Add milestone here', onSelect: () => setOpen({ type: 'milestone', phaseId: phase.id }) },
                          { label: 'Remove phase', danger: true, onSelect: () => setOpen({ type: 'delete-phase', phase }) },
                        ]} />
                      </span>
                    )}
                  </div>
                  {phase?.description && <p className="prose-plain mb-3 max-w-[72ch] text-muted">{phase.description}</p>}
                  <Sheet>
                    {!items.length && <p className="px-5 py-4 text-muted">No milestones in this phase.</p>}
                    <ul className="divide-y">
                      {items.map((m) => <MilestoneLine key={m.id} milestone={m} onOpen={() => setParams({ open: m.id })}
                        onMove={(by) => moveMilestone(m, by)} moving={moving} isFirst={flat[0].id === m.id && !(id && index > 0)} isLast={flat.at(-1)!.id === m.id && id === null} />)}
                    </ul>
                  </Sheet>
                </section>
              )
            })}
          </div>
        </div>
      )}
      {open?.type === 'phase' && <RecordDialog heading={open.phase ? 'Edit phase' : 'Add phase'} fields={FIELDS.phases} submitLabel="Save phase" initial={open.phase ? { ...open.phase } : { title: '', description: '', status: 'upcoming' }} onSubmit={(v) => savePhase.run(open.phase, v)} onClose={() => setOpen(null)} />}
      {open?.type === 'delete-phase' && (
        <Confirm title={`Remove “${open.phase.title}”?`} action="Remove phase" busy={removePhase.busy} onConfirm={() => removePhase.start(open.phase.id)} onClose={() => setOpen(null)}>
          <p>Its milestones are kept and move to “Without a phase”.</p>
        </Confirm>
      )}
      {(open?.type === 'milestone' || opened) && <MilestoneDialog key={opened?.id ?? 'new'} milestone={opened} phaseId={open?.type === 'milestone' ? open.phaseId : undefined} onClose={close} />}
    </>
  )
}

function MilestoneLine({ milestone: m, onOpen, onMove, moving, isFirst, isLast }: { milestone: Milestone; onOpen: () => void; onMove: (by: number) => void; moving: boolean; isFirst: boolean; isLast: boolean }) {
  const data = useProject()
  const complete = useAction((done: boolean) => saveRecord(data, 'milestones', done ? { status: 'completed' } : { status: 'active', progress: 90 }, m))
  const own = data.tasks.filter((t) => t.milestone_id === m.id)
  return (
    <li className="grid grid-cols-[auto_1fr_auto] items-start gap-x-3.5 px-5 py-3">
      <input type="checkbox" className="mt-1 size-[1.125rem] accent-good" checked={m.status === 'completed'} disabled={complete.busy} aria-label={`Completed: ${m.title}`} onChange={(e) => complete.start(e.target.checked)} />
      <div className="min-w-0">
        <button type="button" onClick={onOpen} className="text-left font-semibold hover:text-pen">{m.title}</button>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-sm text-muted">
          <ConditionLabel value={condition(m)} />
          <span>{m.target_date ? `Target ${day(m.target_date)}` : 'No target date'}</span>
          {m.status !== 'completed' && m.progress > 0 && <span>{m.progress}%</span>}
          {own.length > 0 && <span>{own.filter((t) => t.status === 'completed').length} of {plural(own.length, 'task')} done</span>}
        </div>
      </div>
      <span className="flex items-center gap-1">
        <IconButton label={`Move ${m.title} up`} disabled={isFirst || moving} onClick={() => onMove(-1)}><ArrowUp className="size-4" /></IconButton>
        <IconButton label={`Move ${m.title} down`} disabled={isLast || moving} onClick={() => onMove(1)}><ArrowDown className="size-4" /></IconButton>
      </span>
    </li>
  )
}

function MilestoneDialog({ milestone, phaseId, onClose }: { milestone?: Milestone; phaseId?: string; onClose: () => void }) {
  const data = useProject()
  const navigate = useNavigate()
  const [mode, setMode] = useState<'delete' | 'task'>()
  const own = data.tasks.filter((t) => t.milestone_id === milestone?.id)
  const save = useAction(async (values: Partial<Milestone>) => { await saveRecord(data, 'milestones', values, milestone); onClose() }, { done: 'Milestone saved', inForm: true })
  const remove = useAction(async () => { await deleteRecord(data, 'milestones', milestone!.id); onClose() }, { done: 'Milestone removed' })

  if (mode === 'delete') return <Confirm title={`Remove “${milestone!.title}”?`} action="Remove milestone" busy={remove.busy} onConfirm={() => remove.start()} onClose={() => setMode(undefined)}><p>{own.length > 0 && `Its ${plural(own.length, 'task')} stay in the task list without a milestone. `}This cannot be undone.</p></Confirm>
  if (mode === 'task') return <TaskDialog initial={{ milestone_id: milestone!.id }} onClose={() => setMode(undefined)} />
  return (
    <Dialog form title={milestone ? milestone.title : 'Add milestone'} onClose={onClose}>
      {milestone && (
        <div className="mb-5 space-y-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1"><ConditionLabel value={condition(milestone)} /><SourceChips ids={milestone.source_ids} /><span className="grow" />
            <Button small onClick={() => setMode('task')}>Add task</Button>
            <Menu label="More" items={[{ label: 'Remove milestone', danger: true, onSelect: () => setMode('delete') }]} /></div>
          {own.length > 0 && <div className="rounded-lg border"><h3 className="px-5 pt-3">Tasks</h3><ul>{own.map((t) => <TaskLine key={t.id} task={t} showMilestone={false} onOpen={() => navigate(`/p/${data.project.id}/tasks?open=${t.id}`)} />)}</ul></div>}
        </div>
      )}
      <RecordForm fields={FIELDS.milestones} initial={milestone ? { ...milestone } : { title: '', description: '', status: 'upcoming', progress: 0, phase_id: phaseId ?? null }} submitLabel="Save milestone" onSubmit={(v) => save.run(v)} onCancel={onClose} />
    </Dialog>
  )
}
