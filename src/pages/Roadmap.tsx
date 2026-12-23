import { ArrowDown, ArrowUp } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Button, ButtonLink, Confirm, Dialog, Empty, IconButton, Loading, Menu, PageHeader, Sheet } from '../components/ui'
import { ConflictError, deleteRow, insertRow, setMilestonePeople, updateVersioned, useAction } from '../data/actions'
import { useLinks, useProject, useRoadmap, useTasks } from '../data/project'
import type { Milestone, Phase } from '../data/types'
import { Person } from '../features/people'
import { FIELDS, RecordDialog, RecordForm, STAGES, TASK_STATUSES } from '../features/records'
import { SourceChips } from '../features/sources'
import { condition, ConditionLabel, Timeline, TimelineLegend } from '../features/timeline'
import { day, plural } from '../lib/format'
import { call } from '../lib/supabase'

type Open = { type: 'phase'; phase?: Phase } | { type: 'milestone'; phaseId?: string } | { type: 'delete-phase'; phase: Phase } | null

export function RoadmapPage() {
  const { project, canEditRoadmap } = useProject()
  const { data } = useRoadmap()
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState<Open>(null)
  const savePhase = useAction(async (phase: Phase | undefined, values: Record<string, unknown>, version: number) => {
    if (phase) await updateVersioned('phases', phase.id, version, values)
    else await insertRow('phases', { project_id: project.id, position: (data?.phases.length ?? 0) + 1, ...values })
  }, { done: 'Phase saved', inForm: true })
  const removePhase = useAction(async (id: string) => { await deleteRow('phases', id); setOpen(null) }, { done: 'Phase removed' })
  const reorder = useAction((phases: string[], milestones: { id: string; phase_id: string | null }[]) => call('reorder_roadmap', { p_project: project.id, p_phases: phases, p_milestones: milestones }))
  if (!data) return <Loading />
  const { phases, milestones } = data
  const opened = milestones.find((m) => m.id === params.get('open'))
  const close = () => { setOpen(null); setParams({}) }

  const movePhase = (index: number, by: number) => {
    const ids = phases.map((p) => p.id)
    ;[ids[index], ids[index + by]] = [ids[index + by], ids[index]]
    reorder.start(ids, [])
  }
  // Moving past the edge of a phase moves the milestone into the neighbouring phase.
  const order = [...phases.map((p) => p.id), null].map((id) => ({ id, items: milestones.filter((m) => m.phase_id === id) }))
  const moveMilestone = (m: Milestone, by: number) => {
    const groups = order.map((g) => ({ id: g.id, items: g.items.map((i) => i.id) }))
    const g = groups.findIndex((x) => x.id === m.phase_id)
    const i = groups[g].items.indexOf(m.id)
    groups[g].items.splice(i, 1)
    if (i + by >= 0 && i + by <= groups[g].items.length) groups[g].items.splice(i + by, 0, m.id)
    else groups[g + by].items.splice(by > 0 ? 0 : groups[g + by].items.length, 0, m.id)
    reorder.start([], groups.flatMap((x) => x.items.map((id) => ({ id, phase_id: x.id }))))
  }
  const flat = order.flatMap((g) => g.items)

  return (
    <>
      <PageHeader title="Roadmap" actions={canEditRoadmap && <>
        <Button onClick={() => setOpen({ type: 'phase' })}>Add phase</Button><Button look="primary" onClick={() => setOpen({ type: 'milestone' })}>Add milestone</Button></>}>
        {canEditRoadmap ? 'Edit anything here directly. AI can only suggest changes.' : 'The owner has limited roadmap editing. You can suggest changes through the assistant.'}
      </PageHeader>
      {!phases.length && !milestones.length ? (
        <Sheet><Empty title="No roadmap yet" action={<ButtonLink to="../assistant" relative="path">Describe the plan to AI</ButtonLink>}>Add phases such as “Research” and “Build”, then the milestones inside them.</Empty></Sheet>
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
                    {phase && canEditRoadmap && (
                      <span className="ml-auto flex items-center">
                        <IconButton label={`Move ${phase.title} up`} disabled={index === 0 || reorder.busy} onClick={() => movePhase(index, -1)}><ArrowUp className="size-4" /></IconButton>
                        <IconButton label={`Move ${phase.title} down`} disabled={index === phases.length - 1 || reorder.busy} onClick={() => movePhase(index, 1)}><ArrowDown className="size-4" /></IconButton>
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
                      {items.map((m) => <MilestoneLine key={m.id} milestone={m} all={milestones} onOpen={() => setParams({ open: m.id })}
                        onMove={canEditRoadmap && !reorder.busy ? (by) => moveMilestone(m, by) : undefined} isFirst={flat[0].id === m.id && !(id && index > 0)} isLast={flat.at(-1)!.id === m.id && id === null} />)}
                    </ul>
                  </Sheet>
                </section>
              )
            })}
          </div>
        </div>
      )}
      {open?.type === 'phase' && <RecordDialog heading={open.phase ? 'Edit phase' : 'Add phase'} fields={FIELDS.phase} submitLabel="Save phase" initial={open.phase ? { ...open.phase } : { title: '', description: '', status: 'upcoming' }} onSubmit={(v, version) => savePhase.run(open.phase, v, version)} onClose={() => setOpen(null)} />}
      {open?.type === 'delete-phase' && (
        <Confirm title={`Remove “${open.phase.title}”?`} action="Remove phase" busy={removePhase.busy} onConfirm={() => removePhase.start(open.phase.id)} onClose={() => setOpen(null)}>
          <p>Its milestones are kept and move to “Without a phase”.</p>
        </Confirm>
      )}
      {(open?.type === 'milestone' || opened) && <MilestoneDialog key={opened?.id ?? 'new'} milestone={opened} phaseId={open?.type === 'milestone' ? open.phaseId : undefined} onClose={close} />}
    </>
  )
}

function MilestoneLine({ milestone: m, all, onOpen, onMove, isFirst, isLast }: { milestone: Milestone; all: Milestone[]; onOpen: () => void; onMove?: (by: number) => void; isFirst: boolean; isLast: boolean }) {
  const { canEditRoadmap } = useProject()
  const { data: tasks = [] } = useTasks()
  const complete = useAction((done: boolean) => updateVersioned('milestones', m.id, m.version, done ? { status: 'completed' } : { status: 'active', progress: 90 }))
  const own = tasks.filter((t) => t.milestone_id === m.id)
  const waitsFor = all.filter((x) => m.depends_on_ids.includes(x.id) && x.status !== 'completed')
  return (
    <li className="grid grid-cols-[auto_1fr_auto] items-start gap-x-3.5 px-5 py-3">
      <input type="checkbox" className="mt-1 size-[1.125rem] accent-good" checked={complete.saving?.[0] ?? m.status === 'completed'} disabled={!canEditRoadmap || complete.busy} aria-label={`Completed: ${m.title}`} onChange={(e) => complete.start(e.target.checked)} />
      <div className="min-w-0">
        <button type="button" onClick={onOpen} className="text-left font-semibold hover:text-pen">{m.title}</button>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-sm text-muted">
          <ConditionLabel value={condition(m)} />
          <span>{m.target_date ? `Target ${day(m.target_date)}` : 'No target date'}</span>
          {m.status !== 'completed' && m.progress > 0 && <span>{m.progress}%</span>}
          {own.length > 0 && <span>{own.filter((t) => t.status === 'completed').length} of {plural(own.length, 'task')} done</span>}
          {waitsFor.length > 0 && <span>Waits for {waitsFor.map((x) => x.title).join(', ')}</span>}
        </div>
      </div>
      <span className="flex items-center gap-1">
        <span className="flex -space-x-1.5 max-sm:hidden">{m.assignee_ids.map((id) => <Person key={id} id={id} />)}</span>
        {onMove && <><IconButton label={`Move ${m.title} up`} disabled={isFirst} onClick={() => onMove(-1)}><ArrowUp className="size-4" /></IconButton><IconButton label={`Move ${m.title} down`} disabled={isLast} onClick={() => onMove(1)}><ArrowDown className="size-4" /></IconButton></>}
      </span>
    </li>
  )
}

function MilestoneDialog({ milestone, phaseId, onClose }: { milestone?: Milestone; phaseId?: string; onClose: () => void }) {
  const { project, canEditRoadmap } = useProject()
  const { data } = useRoadmap()
  const { data: links = [] } = useLinks()
  const { data: tasks = [] } = useTasks()
  const [version, setVersion] = useState(milestone?.version ?? 0)
  const [deleting, setDeleting] = useState(false)
  const own = tasks.filter((t) => t.milestone_id === milestone?.id)
  const ids = links.filter((l) => l.milestone_id === milestone?.id).map((l) => l.source_id)
  const save = useAction(async ({ assignee_ids, depends_on_ids, ...values }: Record<string, unknown>) => {
    const after = { assignee_ids: (assignee_ids as string[]) ?? [], depends_on_ids: (depends_on_ids as string[]) ?? [] }
    try {
      if (milestone) {
        await updateVersioned('milestones', milestone.id, version, values)
        setVersion(version + 1) // in case the next step fails and is tried again
        await setMilestonePeople(project.id, milestone.id, milestone, after)
      } else {
        const id = await insertRow('milestones', { project_id: project.id, position: (data?.milestones.length ?? 0) + 1, ...values })
        await setMilestonePeople(project.id, id, { assignee_ids: [], depends_on_ids: [] }, after)
      }
    } catch (e) {
      if (e instanceof ConflictError) setVersion(e.currentVersion)
      throw e
    }
    onClose()
  }, { done: 'Milestone saved', inForm: true })
  const remove = useAction(async () => { await deleteRow('milestones', milestone!.id); onClose() }, { done: 'Milestone removed' })

  if (deleting) return <Confirm title={`Remove “${milestone!.title}”?`} action="Remove milestone" busy={remove.busy} onConfirm={() => remove.start()} onClose={() => setDeleting(false)}><p>Its {plural(own.length, 'task')} stay in the task list without a milestone. This cannot be undone.</p></Confirm>
  return (
    <Dialog open title={milestone ? milestone.title : 'Add milestone'} onClose={onClose}>
      {milestone && (
        <div className="mb-5 space-y-3">
          <div className="flex items-center gap-4"><ConditionLabel value={condition(milestone)} />{ids.length > 0 && <span className="text-sm text-muted">From <SourceChips ids={ids} /></span>}<span className="grow" />
            <Menu label="More" items={[{ label: 'Remove milestone', danger: true, hidden: !canEditRoadmap, onSelect: () => setDeleting(true) }]} /></div>
          {own.length > 0 && <div><h3 className="mb-1">Tasks</h3><ul>{own.map((t) => <li key={t.id} className="flex justify-between gap-4 text-[0.9375rem]"><span>{t.title}</span><span className="text-muted">{TASK_STATUSES[t.status]}</span></li>)}</ul></div>}
        </div>
      )}
      {canEditRoadmap
        ? <RecordForm fields={FIELDS.milestone} initial={milestone ? { ...milestone } : { title: '', description: '', status: 'upcoming', progress: 0, phase_id: phaseId ?? null }} submitLabel="Save milestone" onSubmit={(v) => save.run(v)} onCancel={onClose} />
        : <p className="prose-plain">{milestone?.description || 'No description.'}</p>}
    </Dialog>
  )
}
