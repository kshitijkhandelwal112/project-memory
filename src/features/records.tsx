// One form for phases, milestones, tasks and Claude's suggestions.

import { useState } from 'react'
import { Button, Dialog, Field, Input, Notice, Select, Textarea } from '../components/ui'
import { useProject } from '../data/hooks'
import { CATEGORIES, PRIORITIES, STAGES, TASK_STATUSES } from '../data/types'

type Values = Record<string, unknown>
type FieldType = 'text' | 'area' | 'date' | 'percent' | 'check' | 'phase' | 'milestone' | Record<string, string>
export interface FieldDef { name: string; label: string; type: FieldType; hint?: string; wide?: boolean }

const title: FieldDef = { name: 'title', label: 'Title', type: 'text', wide: true }
const description: FieldDef = { name: 'description', label: 'Description', type: 'area', wide: true }

export const FIELDS = {
  project: [{ name: 'context', label: 'Context', type: 'area', wide: true }],
  entries: [
    title,
    { name: 'category', label: 'Category', type: CATEGORIES },
    { name: 'date', label: 'Date', type: 'date' },
    { name: 'body', label: 'Details', type: 'area', wide: true },
    { name: 'resolved', label: 'Resolved', type: 'check' },
  ],
  phases: [title, description, { name: 'start_date', label: 'Starts', type: 'date' }, { name: 'end_date', label: 'Ends', type: 'date' }, { name: 'status', label: 'Status', type: STAGES }],
  milestones: [
    title, description,
    { name: 'phase_id', label: 'Phase', type: 'phase' },
    { name: 'status', label: 'Status', type: STAGES },
    { name: 'start_date', label: 'Starts', type: 'date' },
    { name: 'target_date', label: 'Target date', type: 'date' },
    { name: 'progress', label: 'Progress', type: 'percent', wide: true },
  ],
  tasks: [
    title, description,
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
  const shown = fields.filter((f) => f.name !== 'resolved' || values.category === 'question')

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
            <FieldInput def={f} value={values[f.name]} onChange={(v) => setValues((old) => ({ ...old, [f.name]: v }))} />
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

function FieldInput({ def, value, onChange }: { def: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  const { phases, milestones } = useProject()
  const choice = (id: string, options: [string, string][], empty?: string) => (
    <Select id={id} value={String(value ?? '')} onChange={(e) => onChange(e.target.value || null)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </Select>
  )
  if (def.type === 'check') {
    return <label className="flex min-h-10 items-center gap-2 font-semibold sm:mt-7"><input type="checkbox" className="size-4 accent-pen" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />{def.label}</label>
  }
  return (
    <Field label={def.type === 'percent' ? `${def.label}: ${Number(value ?? 0)}%` : def.label} hint={def.hint}>
      {(id) => {
        if (typeof def.type === 'object') return choice(id, Object.entries(def.type))
        switch (def.type) {
          case 'area': return <Textarea id={id} rows={5} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
          case 'date': return <Input id={id} type="date" value={String(value ?? '')} onChange={(e) => onChange(e.target.value || null)} />
          case 'percent': return <input id={id} type="range" min={0} max={100} step={5} className="w-full accent-pen" value={Number(value ?? 0)} onChange={(e) => onChange(Number(e.target.value))} />
          case 'phase': return choice(id, phases.map((p) => [p.id, p.title]), 'No phase')
          case 'milestone': return choice(id, milestones.map((m) => [m.id, m.title]), 'No milestone')
          default: return <Input id={id} value={String(value ?? '')} maxLength={200} autoFocus={def.name === 'title' && !value} onChange={(e) => onChange(e.target.value)} />
        }
      }}
    </Field>
  )
}

/** Create or edit a record in a dialog. If saving fails, the text stays in the form. */
export function RecordDialog({ heading, fields, initial, submitLabel, onSubmit, onClose }: {
  heading: string; fields: FieldDef[]; initial: Values; submitLabel: string; onSubmit: (values: Values) => Promise<unknown>; onClose: () => void
}) {
  return (
    <Dialog form title={heading} onClose={onClose}>
      <RecordForm fields={fields} initial={initial} submitLabel={submitLabel} onCancel={onClose} onSubmit={async (values) => { await onSubmit(values); onClose() }} />
    </Dialog>
  )
}
