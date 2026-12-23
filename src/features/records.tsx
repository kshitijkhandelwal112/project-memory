// One form for every kind of record (memory entries, phases, milestones, tasks).
// The same field lists are used to edit an AI suggestion before approving it.

import { useState } from 'react'
import { MEMORY_CATEGORIES } from '../../shared/domain'
import { Button, Dialog, Field, Input, Notice, Select, Textarea } from '../components/ui'
import { ConflictError } from '../data/actions'
import { useMembers, useRoadmap } from '../data/project'

type Values = Record<string, unknown>
type FieldType = 'text' | 'area' | 'date' | 'percent' | 'member' | 'members' | 'phase' | 'milestone' | 'milestones' | Record<string, string>
export interface FieldDef { name: string; label: string; type: FieldType; hint?: string; wide?: boolean }

export const STAGES = { upcoming: 'Upcoming', active: 'Active', completed: 'Completed' }
export const TASK_STATUSES = { not_started: 'Not started', in_progress: 'In progress', blocked: 'Blocked', completed: 'Completed' }
export const PRIORITIES = { low: 'Low', medium: 'Medium', high: 'High' }
export const MEMORY_STATUSES = { active: 'Current', resolved: 'Resolved', superseded: 'Replaced', archived: 'Archived' }

const title: FieldDef = { name: 'title', label: 'Title', type: 'text', wide: true }
const description: FieldDef = { name: 'description', label: 'Description', type: 'area', wide: true }

export const FIELDS = {
  project: [{ name: 'overview', label: 'Overview', type: 'area', wide: true }],
  memory: [
    title,
    { name: 'category', label: 'Section', type: MEMORY_CATEGORIES },
    { name: 'status', label: 'Status', type: MEMORY_STATUSES },
    { name: 'body', label: 'Details', type: 'area', wide: true },
    { name: 'decided_on', label: 'Decided on', type: 'date' },
  ],
  phase: [title, description, { name: 'start_date', label: 'Starts', type: 'date' }, { name: 'end_date', label: 'Ends', type: 'date' }, { name: 'status', label: 'Status', type: STAGES }],
  milestone: [
    title, description,
    { name: 'phase_id', label: 'Phase', type: 'phase' },
    { name: 'status', label: 'Status', type: STAGES },
    { name: 'start_date', label: 'Starts', type: 'date' },
    { name: 'target_date', label: 'Target date', type: 'date' },
    { name: 'progress', label: 'Progress', type: 'percent', wide: true },
    { name: 'assignee_ids', label: 'People working on it', type: 'members', wide: true },
    { name: 'depends_on_ids', label: 'Can only finish after', type: 'milestones', wide: true },
  ],
  task: [
    title, description,
    { name: 'assignee_id', label: 'Assigned to', type: 'member' },
    { name: 'due_date', label: 'Due', type: 'date' },
    { name: 'status', label: 'Status', type: TASK_STATUSES },
    { name: 'priority', label: 'Priority', type: PRIORITIES },
    { name: 'milestone_id', label: 'Milestone', type: 'milestone', wide: true },
  ],
} satisfies Record<string, FieldDef[]>

export function RecordForm({ fields, initial, submitLabel, onSubmit, onCancel }: {
  fields: FieldDef[]; initial: Values; submitLabel: string; onSubmit: (values: Values) => Promise<unknown>; onCancel: () => void
}) {
  const [values, setValues] = useState(initial)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const shown = fields.filter((f) => f.name !== 'decided_on' || values.category === 'decision')

  const submit = async () => {
    const [from, to] = [values.start_date, values.end_date ?? values.target_date]
    if ('title' in values && !String(values.title ?? '').trim()) return setError('Give it a title.')
    if (from && to && String(from) > String(to)) return setError('The start date is after the end date.')
    setBusy(true)
    setError(undefined)
    try {
      await onSubmit(Object.fromEntries(shown.map((f) => [f.name, values[f.name]])))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <div className="grid gap-4 sm:grid-cols-2">
        {shown.map((f) => (
          <div key={f.name} className={f.wide ? 'sm:col-span-2' : ''}>
            <FieldInput def={f} value={values[f.name]} self={initial.id as string} onChange={(v) => setValues((old) => ({ ...old, [f.name]: v }))} />
          </div>
        ))}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>Cancel</Button>
        <Button type="submit" look="primary" busy={busy}>{submitLabel}</Button>
      </div>
    </form>
  )
}

function FieldInput({ def, value, onChange, self }: { def: FieldDef; value: unknown; onChange: (v: unknown) => void; self?: string }) {
  const { data: members = [] } = useMembers()
  const { data: roadmap } = useRoadmap()
  const active = members.filter((m) => m.status === 'active' || m.id === value)
  const choice = (id: string, options: [string, string][], empty?: string) => (
    <Select id={id} value={String(value ?? '')} onChange={(e) => onChange(e.target.value || null)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </Select>
  )
  const many = (options: [string, string][], none: string) => {
    const chosen = (value as string[] | undefined) ?? []
    return (
      <fieldset>
        <legend className="mb-1.5 font-semibold">{def.label}</legend>
        {options.length === 0 && <p className="text-sm text-muted">{none}</p>}
        <div className="flex max-h-36 flex-wrap gap-x-5 gap-y-1 overflow-y-auto">
          {options.map(([v, text]) => (
            <label key={v} className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-pen" checked={chosen.includes(v)}
                onChange={(e) => onChange(e.target.checked ? [...chosen, v] : chosen.filter((x) => x !== v))} />
              {text}
            </label>
          ))}
        </div>
      </fieldset>
    )
  }
  if (def.type === 'members') return many(active.map((m) => [m.id, m.display_name]), 'No members yet.')
  if (def.type === 'milestones') return many((roadmap?.milestones ?? []).filter((m) => m.id !== self).map((m) => [m.id, m.title]), 'There are no other milestones.')

  return (
    <Field label={def.type === 'percent' ? `${def.label}: ${Number(value ?? 0)}%` : def.label} hint={def.hint}>
      {(id) => {
        if (typeof def.type === 'object') return choice(id, Object.entries(def.type))
        switch (def.type) {
          case 'area': return <Textarea id={id} rows={5} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
          case 'date': return <Input id={id} type="date" value={String(value ?? '')} onChange={(e) => onChange(e.target.value || null)} />
          case 'percent': return <input id={id} type="range" min={0} max={100} step={5} className="w-full accent-pen" value={Number(value ?? 0)} onChange={(e) => onChange(Number(e.target.value))} />
          case 'member': return choice(id, active.map((m) => [m.id, m.display_name]), 'Nobody yet')
          case 'phase': return choice(id, (roadmap?.phases ?? []).map((p) => [p.id, p.title]), 'No phase')
          case 'milestone': return choice(id, (roadmap?.milestones ?? []).map((m) => [m.id, m.title]), 'No milestone')
          default: return <Input id={id} value={String(value ?? '')} maxLength={200} onChange={(e) => onChange(e.target.value)} />
        }
      }}
    </Field>
  )
}

/**
 * Create or edit a record in a dialog. If someone else saved in the meantime,
 * onSubmit throws a ConflictError: the text stays in the form, and saving once
 * more replaces their version knowingly.
 */
export function RecordDialog({ heading, fields, initial, submitLabel, onSubmit, onClose }: {
  heading: string; fields: FieldDef[]; initial: Values; submitLabel: string
  onSubmit: (values: Values, version: number) => Promise<unknown>; onClose: () => void
}) {
  // The version at the moment the dialog opened, not the live one.
  const [version, setVersion] = useState(Number(initial.version ?? 0))
  return (
    <Dialog open title={heading} onClose={onClose}>
      <RecordForm fields={fields} initial={initial} submitLabel={submitLabel} onCancel={onClose}
        onSubmit={async (values) => {
          try {
            await onSubmit(values, version)
            onClose()
          } catch (error) {
            if (error instanceof ConflictError) setVersion(error.currentVersion)
            throw error
          }
        }} />
    </Dialog>
  )
}
