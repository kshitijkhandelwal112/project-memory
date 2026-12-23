import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { MEMORY_CATEGORIES } from '../../shared/domain'
import { Badge, Button, ButtonLink, Dialog, Empty, Loading, Notice, PageHeader, Tabs } from '../components/ui'
import { useToast } from '../components/toast'
import { decideProposal, useAction, type Decision } from '../data/actions'
import { useNames, useProject, useProposals, useRoadmap } from '../data/project'
import type { Proposal, ProposalChange } from '../data/types'
import { FIELDS, MEMORY_STATUSES, PRIORITIES, RecordForm, STAGES, TASK_STATUSES, type FieldDef } from '../features/records'
import { SourceChips } from '../features/sources'
import { ago, day, moment, plural } from '../lib/format'
import { Doubts, Points } from './Assistant'

type Payload = Record<string, unknown>
const entity = (c: ProposalChange) => c.kind.split('.')[0] as keyof typeof FIELDS
const isUpdate = (c: ProposalChange) => c.kind.endsWith('.update')
const VALUES: Record<string, string> = { ...STAGES, ...TASK_STATUSES, ...PRIORITIES, ...MEMORY_STATUSES, ...MEMORY_CATEGORIES }

export function ReviewPage() {
  const { isOwner } = useProject()
  const { data: proposals } = useProposals()
  const { hash } = useLocation()
  const target = hash.slice(1)
  const [view, setView] = useState<'pending' | 'done'>('pending')
  const loaded = Boolean(proposals)
  useEffect(() => {
    // A link to one proposal opens the right tab and scrolls to it.
    const found = proposals?.find((p) => p.id === target)
    if (!found) return
    setView(found.status === 'pending' ? 'pending' : 'done')
    requestAnimationFrame(() => document.getElementById(target)?.scrollIntoView({ block: 'start' }))
    // Only when the link changes or data first arrives, not on every live update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, loaded])
  if (!proposals) return <Loading />
  const pending = proposals.filter((p) => p.status === 'pending')
  const done = proposals.filter((p) => ['approved', 'partial', 'rejected'].includes(p.status))
  const shown = view === 'pending' ? pending : done
  return (
    <>
      <PageHeader title="Review" actions={<Tabs label="Which suggestions" value={view} onChange={setView} options={[['pending', `Waiting (${pending.length})`], ['done', `Decided (${done.length})`]]} />}>
        {isOwner ? 'Nothing here is part of the project yet. Approve what is right, correct what is nearly right, reject the rest.' : 'Suggestions wait here until the project owner decides.'}
      </PageHeader>
      <div className="max-w-4xl space-y-6">
        {shown.map((p) => <ProposalView key={p.id} proposal={p} />)}
        {!shown.length && (view === 'pending'
          ? <Empty title="Nothing to review" action={<ButtonLink to="../assistant" relative="path">Add a discussion</ButtonLink>}>New suggestions from AI and from members appear here.</Empty>
          : <Empty title="No decisions yet">Approved and rejected suggestions are kept here as a record.</Empty>)}
      </div>
    </>
  )
}

function ProposalView({ proposal }: { proposal: Proposal }) {
  const { isOwner } = useProject()
  const nameOf = useNames()
  const toast = useToast()
  const pending = proposal.proposal_changes.filter((c) => c.status === 'pending')
  // Everything starts selected, except decisions whose supporting words were not found.
  const [off, setOff] = useState(() => new Set(proposal.proposal_changes.filter((c) => c.reason.startsWith('No matching quote')).map((c) => c.id)))
  const [edits, setEdits] = useState<Record<string, Payload>>({})
  const [editing, setEditing] = useState<ProposalChange>()
  const [conflicts, setConflicts] = useState<Decision[]>()
  const chosen = pending.filter((c) => !off.has(c.id))
  const canDecide = isOwner && proposal.status === 'pending'

  const decide = useAction(async (decisions: Decision[], force?: boolean) => {
    const result = await decideProposal(proposal.id, decisions, force)
    if (result.conflicts) return setConflicts(decisions)
    setConflicts(undefined)
    const approved = decisions.filter((d) => d.decision === 'approve').length
    toast(approved ? `${plural(approved, 'change')} approved` : 'Rejected')
  })
  const approve = (list: ProposalChange[]) => decide.start(list.map((c) => ({ change_id: c.id, decision: 'approve', ...(edits[c.id] && { payload: edits[c.id] }) })))
  const reject = (list: ProposalChange[]) => decide.start(list.map((c) => ({ change_id: c.id, decision: 'reject' })))

  return (
    <article id={proposal.id} className="scroll-mt-16 rounded-xl border bg-paper">
      <header className="space-y-3 px-5 pt-4 pb-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <span>{proposal.origin === 'ai' ? `AI, asked by ${nameOf(proposal.created_by)}` : nameOf(proposal.created_by)}, {ago(proposal.created_at)}</span>
          <SourceChips ids={proposal.proposal_sources.map((s) => s.source_id)} />
        </div>
        <div><h2 className="text-xl">{proposal.title}</h2>{proposal.summary && <p className="mt-1">{proposal.summary}</p>}</div>
        <Doubts proposal={proposal} canAnswer={proposal.status === 'pending'} />
        {proposal.points.length > 0 && <details><summary className="font-semibold text-pen">What was said</summary><div className="mt-2"><Points proposal={proposal} /></div></details>}
      </header>
      <ul className="divide-y border-t">
        {proposal.proposal_changes.map((c) => (
          <Change key={c.id} change={c} edited={edits[c.id]} all={proposal.proposal_changes} selected={!off.has(c.id)}
            onSelect={canDecide && c.status === 'pending' ? (on) => setOff((old) => { const next = new Set(old); if (on) next.delete(c.id); else next.add(c.id); return next }) : undefined}
            onEdit={() => setEditing(c)} onReject={() => reject([c])} />
        ))}
      </ul>
      {canDecide && (
        <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t bg-paper px-5 py-3 sm:px-6">
          <span className="text-sm text-muted">{chosen.length < pending.length && 'Changes that are not selected stay here.'}</span>
          <div className="flex gap-2">
            <Button look="danger" disabled={decide.busy} onClick={() => reject(pending)}>Reject all</Button>
            <Button look="primary" busy={decide.busy} disabled={!chosen.length} onClick={() => approve(chosen)}>
              {chosen.length === pending.length ? `Approve all ${pending.length}` : `Approve ${chosen.length} selected`}
            </Button>
          </div>
        </footer>
      )}
      {proposal.decided_at && <p className="border-t px-5 py-3 text-sm text-muted sm:px-6">Decided by {nameOf(proposal.decided_by)}, {moment(proposal.decided_at)}</p>}

      {editing && (
        <Dialog open title="Edit before approving" onClose={() => setEditing(undefined)}>
          <RecordForm fields={editableFields(editing)} submitLabel="Keep changes" onCancel={() => setEditing(undefined)}
            initial={{ ...(editing.before ?? {}), ...editing.payload, ...edits[editing.id] }}
            onSubmit={async (values) => {
              // For an update, send only what differs from the record. Refs to other suggestions stay as they are.
              const before = editing.before
              const payload = before
                ? Object.fromEntries(Object.entries(values).filter(([k, v]) => k in editing.payload || (v ?? null) !== (before[k] ?? null)))
                : { ...editing.payload, ...values }
              setEdits({ ...edits, [editing.id]: payload })
              setOff((old) => { const next = new Set(old); next.delete(editing.id); return next })
              setEditing(undefined)
            }} />
        </Dialog>
      )}
      {conflicts && (
        <Dialog open title="Something changed in the meantime" onClose={() => setConflicts(undefined)}>
          <div className="space-y-5">
            <p className="text-muted">A record in this proposal was edited after the suggestion was made. Approving applies the suggested values on top of the newer version. Fields the suggestion does not mention stay as they are now.</p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConflicts(undefined)}>Look again</Button>
              <Button look="primary" busy={decide.busy} onClick={() => decide.start(conflicts, true)}>Approve anyway</Button>
            </div>
          </div>
        </Dialog>
      )}
    </article>
  )
}

const editableFields = (c: ProposalChange): FieldDef[] => {
  const hidden = c.kind === 'memory.create' ? ['status'] : c.kind.startsWith('milestone') ? ['assignee_ids', 'depends_on_ids', ...(isUpdate(c) ? ['phase_id'] : ['progress'])]
    : c.kind === 'task.update' ? ['milestone_id'] : c.kind === 'memory.update' ? ['decided_on'] : []
  // The parent is another suggestion in this proposal, which no dropdown can show yet.
  if (c.payload.phase_ref) hidden.push('phase_id')
  if (c.payload.milestone_ref) hidden.push('milestone_id')
  return FIELDS[entity(c)].filter((f) => !hidden.includes(f.name))
}

function Change({ change, edited, all, selected, onSelect, onEdit, onReject }: {
  change: ProposalChange; edited?: Payload; all: ProposalChange[]; selected: boolean; onSelect?: (on: boolean) => void; onEdit: () => void; onReject: () => void
}) {
  const nameOf = useNames()
  const { data: roadmap } = useRoadmap()
  const payload = edited ?? change.payload
  const before = change.before
  const what = { project: 'Project overview', memory: MEMORY_CATEGORIES[(payload.category ?? before?.category) as keyof typeof MEMORY_CATEGORIES], phase: 'Phase', milestone: 'Milestone', task: 'Task' }[entity(change)]
  const title = String(payload.title ?? before?.title ?? (entity(change) === 'project' ? 'Update the overview' : ''))

  const show = (field: string, value: unknown): string => {
    if (value === null || value === undefined || value === '') return 'none'
    if (field === 'assignee_id') return nameOf(String(value))
    if (field === 'phase_id') return roadmap?.phases.find((p) => p.id === value)?.title ?? 'a phase'
    if (field === 'milestone_id') return roadmap?.milestones.find((m) => m.id === value)?.title ?? 'a milestone'
    if (field === 'phase_ref' || field === 'milestone_ref') return String(all.find((c) => c.payload.ref === value)?.payload.title ?? 'none')
    if (/_(date|on)$/.test(field)) return day(String(value))
    return VALUES[String(value)] ?? String(value)
  }
  const LABEL: Record<string, string> = { assignee_id: 'Assigned to', due_date: 'Due', target_date: 'Target', start_date: 'Starts', end_date: 'Ends', phase_id: 'Phase', phase_ref: 'Phase', milestone_id: 'Milestone', milestone_ref: 'Milestone', status: 'Status', priority: 'Priority', category: 'Section', title: 'Title', body: 'Details', description: 'Description', overview: 'Overview', progress: 'Progress', name: 'Name', decided_on: 'Decided on' }
  const long = String(payload.body || payload.description || payload.overview || '')
  const facts = isUpdate(change)
    ? Object.entries(payload).filter(([k, v]) => before && (v ?? '') !== (before[k] ?? ''))
    : Object.entries(payload).filter(([k, v]) => v && !['title', 'body', 'description', 'overview', 'category', 'ref', 'supersedes_id'].includes(k) && !(k === 'status' && ['upcoming', 'not_started'].includes(String(v))) && !(k === 'priority' && v === 'medium'))

  return (
    <li className="grid grid-cols-[auto_1fr] gap-x-3.5 px-5 py-3.5 sm:px-6">
      <span className="pt-1">
        {onSelect ? <input type="checkbox" className="size-4 accent-pen" checked={selected} aria-label={`Select: ${title}`} onChange={(e) => onSelect(e.target.checked)} />
          : <span aria-hidden className={`mt-1 block size-2.5 rounded-full ${{ approved: 'bg-good', rejected: 'bg-late', pending: 'bg-ink/20' }[change.status]}`} />}
      </span>
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
          <p className="min-w-0 grow basis-60 [overflow-wrap:anywhere]"><span className="text-muted">{isUpdate(change) ? 'Change' : 'Add'} {what}: </span><span className="font-semibold">{title}</span></p>
          {(edited || change.original_payload) && <Badge tone="pen">Edited</Badge>}
          {change.status !== 'pending' && <Badge tone={change.status === 'approved' ? 'good' : 'late'}>{change.status === 'approved' ? 'Approved' : 'Rejected'}</Badge>}
          {onSelect && <span className="flex gap-1"><Button small look="quiet" onClick={onEdit}>Edit</Button><Button small look="quiet" onClick={onReject}>Reject</Button></span>}
        </div>
        {!isUpdate(change) && long && <p className="prose-plain text-[0.9375rem]">{long}</p>}
        {Boolean(payload.supersedes_id) && <p className="text-[0.9375rem]">Replaces an earlier decision, which stays in the history.</p>}
        {facts.length > 0 && (
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[0.9375rem]">
            {facts.map(([k, v]) => (
              <div key={k} className={['body', 'description', 'overview'].includes(k) ? 'w-full' : 'flex flex-wrap gap-x-1.5'}>
                <dt className="text-muted">{LABEL[k] ?? k}</dt>
                <dd className="prose-plain">{isUpdate(change) && <><del className="text-muted decoration-late/60">{show(k, before?.[k])}</del>{['body', 'description', 'overview'].includes(k) ? '\n' : ' '}</>}<ins className="font-semibold no-underline">{show(k, v)}</ins></dd>
              </div>
            ))}
          </dl>
        )}
        {change.evidence && <p className="text-[0.9375rem]"><mark>“{change.evidence}”</mark></p>}
        {change.reason && (change.reason.startsWith('No matching quote') ? <Notice tone="warn">{change.reason}</Notice> : <p className="text-sm text-muted">{change.reason}</p>)}
      </div>
    </li>
  )
}
