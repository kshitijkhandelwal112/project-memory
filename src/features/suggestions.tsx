// One suggestion from Claude: what would change, on what evidence, and the form to correct it.

import { useState } from 'react'
import type { Suggestion } from '../claude/answer'
import { Badge, Button, Notice } from '../components/ui'
import { useProject } from '../data/hooks'
import { CATEGORIES, CATEGORY_ENTRY, PRIORITIES, STAGES, TASK_STATUSES, type Category } from '../data/types'
import { day } from '../lib/format'
import { SourceChips } from './entries'
import { FIELDS, RecordDialog, type FieldDef } from './records'

type Values = Record<string, unknown>
const LABEL: Record<string, string> = {
  title: 'Title', body: 'Text', description: 'Description', context: 'Context', category: 'Category', date: 'Date', resolved: 'Resolved', status: 'Status', progress: 'Progress',
  priority: 'Priority', due_date: 'Due', target_date: 'Target', start_date: 'Starts', end_date: 'Ends', phase_id: 'Phase', milestone_id: 'Milestone',
}
const WORDS: Record<string, string> = { ...STAGES, ...TASK_STATUSES, ...PRIORITIES, ...CATEGORIES }
const LONG = ['body', 'description', 'context']
const DEFAULTS: Values = { status: 'upcoming', priority: 'medium' }

export function SuggestionLine({ suggestion: s, all, selected, onSelect, onEdit }: {
  suggestion: Suggestion; all: Suggestion[]; selected: boolean; onSelect: (on: boolean) => void; onEdit: (values: Values) => void
}) {
  const data = useProject()
  const [editing, setEditing] = useState(false)
  const before = (s.table === 'project' ? data.project : (data[s.table] as { id: string }[]).find((r) => r.id === s.target)) as Values | undefined
  const isUpdate = Boolean(s.target)
  const what = s.table === 'entries' ? CATEGORY_ENTRY[(s.values.category ?? before?.category) as Category] : { project: 'project context', phases: 'phase', milestones: 'milestone', tasks: 'task' }[s.table]
  const title = s.table === 'project' ? '' : String((isUpdate ? before?.title : s.values.title) ?? '')
  const parent = all.find((x) => s.parentRef && x.ref === s.parentRef)

  const show = (field: string, value: unknown): string => {
    if (value === null || value === undefined || value === '') return 'none'
    if (field === 'phase_id') return data.phases.find((p) => p.id === value)?.title ?? 'none'
    if (field === 'milestone_id') return data.milestones.find((m) => m.id === value)?.title ?? 'none'
    if (field === 'progress') return `${String(value)}%`
    if (typeof value === 'boolean') return value ? 'yes' : 'no'
    if (/date$/.test(field)) return day(String(value))
    return WORDS[String(value)] ?? String(value)
  }
  const long = String(s.values.body ?? s.values.description ?? '')
  const facts = Object.entries(s.values).filter(([k, v]) => isUpdate || !(k === 'title' || k === 'category' || LONG.includes(k) || v === null || v === false || v === '' || v === 'not_started' || DEFAULTS[k] === v))

  // Fields whose value comes from another suggestion cannot be shown in a dropdown yet.
  const fields = (FIELDS[s.table] as FieldDef[]).filter((f) => !(parent && ['phase_id', 'milestone_id'].includes(f.name)))
  return (
    <li className="grid grid-cols-[auto_1fr] gap-x-3.5 px-5 py-3.5 sm:px-6">
      <input type="checkbox" className="mt-1 size-4 accent-pen" checked={selected} aria-label={`Select: ${title || what}`} onChange={(e) => onSelect(e.target.checked)} />
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
          <p className="min-w-0 grow basis-60 [overflow-wrap:anywhere]"><span className="text-muted">{isUpdate ? 'Change' : 'Add'} {what}{title && ': '}</span><span className="font-semibold">{title}</span></p>
          {s.duplicate && <Badge tone="marker">Already exists</Badge>}
          <Button small look="quiet" aria-label={`Edit suggestion: ${title || what}`} onClick={() => setEditing(true)}>Edit</Button>
        </div>
        {!isUpdate && long && <p className="prose-plain max-w-[72ch] text-[0.9375rem]">{long}</p>}
        {(facts.length > 0 || parent) && (
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[0.9375rem]">
            {facts.map(([k, v]) => (
              <div key={k} className={LONG.includes(k) ? 'w-full space-y-1' : 'flex flex-wrap gap-x-1.5'}>
                <dt className="text-muted">{LABEL[k] ?? k}</dt>
                {isUpdate && <dd className="prose-plain text-muted line-through decoration-late/60">{show(k, before?.[k])}</dd>}
                <dd className="prose-plain font-semibold">{show(k, v)}</dd>
              </div>
            ))}
            {parent && <div className="flex gap-x-1.5"><dt className="text-muted">{s.table === 'milestones' ? 'Phase' : 'Milestone'}</dt><dd className="font-semibold">{String(parent.values.title)} (new)</dd></div>}
          </dl>
        )}
        {s.shortens && <Notice tone="warn">This replaces a long text with a much shorter one. Compare them before you select it.</Notice>}
        {s.quoteCheck === 'missing' && <Notice tone="warn">Claude quotes “{s.quote}”, but these words are not in the material. Check this one yourself.</Notice>}
        {(s.quoteCheck === 'found' || s.quoteCheck === 'unknown') && <p className="text-[0.9375rem]"><mark>“{s.quote}”</mark>{s.quoteCheck === 'unknown' && <span className="text-sm text-muted"> The app cannot check this quote, because the material has files without text.</span>}</p>}
        {s.reason && <p className="text-sm text-muted">{s.reason}</p>}
        {s.source && s.source !== s.target && <p className="flex flex-wrap gap-x-2 text-sm text-muted">From <SourceChips ids={[s.source]} /></p>}
      </div>
      {editing && (
        <RecordDialog heading="Edit before saving" fields={fields} initial={{ ...before, ...s.values }} submitLabel="Keep changes" onClose={() => setEditing(false)}
          onSubmit={async (values) => onEdit(before ? Object.fromEntries(Object.entries(values).filter(([k, v]) => (v ?? null) !== (before[k] ?? null))) : { ...s.values, ...values })} />
      )}
    </li>
  )
}
