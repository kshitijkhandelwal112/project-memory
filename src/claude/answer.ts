// Turns the answer you paste back into suggestions you can review.
//
// Nothing in an answer is trusted: broken items are left out one by one and counted,
// codes must belong to existing records, dates must be real dates, and quotes are
// looked up in the material. Nothing is saved until you press the button.

import { build, newId, nextPosition } from '../data/actions'
import { AppError, type Change } from '../data/store'
import { CATEGORIES, PRIORITIES, STAGES, TASK_STATUSES, type Entry, type Milestone, type Phase, type ProjectData, type Table, type Task } from '../data/types'
import { today } from '../lib/format'
import { CODE, codeOf } from './prompt'

type Values = Record<string, unknown>
export type SuggestionTable = Exclude<Table, 'files'> | 'project'
export interface Suggestion {
  id: string
  table: SuggestionTable
  /** The record to change. Without one, a new record is added. */
  target?: string
  values: Values
  /** Names used inside one answer: this record's own, and its parent if that is new too. */
  ref?: string
  parentRef?: string
  source?: string
  quote: string
  /** Were the quoted words found in the material? "unknown" when they may be in an image. */
  quoteCheck: 'found' | 'missing' | 'unknown' | 'none'
  reason: string
  /** A record with this title already exists. */
  duplicate: boolean
  /** Would replace a long text with a much shorter one. */
  shortens: boolean
}
export interface Answer {
  summary: string
  uncertainties: string[]
  suggestions: Suggestion[]
  /** Things the reader should know before saving. */
  warnings: string[]
}

export function parseJson(text: string): Record<string, unknown> {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new AppError('There is no JSON in this text. Copy the whole code block from Claude’s answer, from the first { to the last }.')
  const json = text.slice(start, end + 1)
  for (const attempt of [json, json.replace(/,\s*([}\]])/g, '$1')]) { // trailing commas are the usual mistake
    try {
      return JSON.parse(attempt) as Record<string, unknown>
    } catch { /* try the next one */ }
  }
  throw new AppError('This JSON is incomplete or has a mistake in it. Check that you copied all of it, or tell Claude: “Your JSON is not valid. Send the complete corrected block again.”')
}

export function realDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : undefined
}

const comparable = (text: string) => text.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
const words = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

export function interpret(text: string, data: ProjectData): Answer {
  const raw = parseJson(text)
  if (!Array.isArray(raw.changes)) throw new AppError('This JSON has no list called “changes”, so it is not an answer to a Project Memory prompt.')
  const warnings: string[] = []
  const own = codeOf('project', data.project.id)
  const otherProject = typeof raw.project === 'string' && raw.project !== own && raw.project !== ''
  if (otherProject) warnings.push('This answer belongs to a prompt from a different project. Check that you are in the right project before saving anything.')

  const find = <T extends { id: string }>(type: keyof typeof CODE, rows: T[], code: unknown) => {
    const matches = rows.filter((r) => codeOf(type, r.id) === String(code ?? '').trim())
    return matches.length === 1 ? matches[0] : undefined // two records with the same code: do not guess
  }
  const textOf = (e: Entry) => comparable([e.title, e.body, ...data.files.filter((f) => e.file_ids.includes(f.id)).map((f) => f.text)].join('\n'))
  const cite = (c: Values): Pick<Suggestion, 'source' | 'quote' | 'quoteCheck' | 'reason'> => {
    const claimed = find('entries', data.entries, c.source)
    const quote = words(c.quote, 400)
    const reason = words(c.reason, 500)
    const needle = comparable(quote)
    if (needle.length < 3) return { source: claimed?.id, quote: '', quoteCheck: 'none', reason }
    const found = [claimed, ...data.entries].find((e) => e && ` ${textOf(e)} `.includes(` ${needle} `))
    const unreadable = !claimed || data.files.some((f) => claimed.file_ids.includes(f.id) && !f.text)
    return { source: (found ?? claimed)?.id, quote, quoteCheck: found ? 'found' : unreadable ? 'unknown' : 'missing', reason }
  }

  const refs = new Map<string, string>()
  for (const c of raw.changes as Values[]) if (typeof c?.ref === 'string' && typeof c.action === 'string') refs.set(c.ref, c.action)

  const suggestions: Suggestion[] = []
  let dropped = 0
  for (const item of raw.changes.slice(0, 100)) {
    const s = item && typeof item === 'object' ? translate(item as Values) : null
    if (s) suggestions.push(s)
    else dropped++
  }
  dropped += Math.max(0, raw.changes.length - 100)
  if (dropped) warnings.push(`${dropped} ${dropped === 1 ? 'item was' : 'items were'} left out, because ${dropped === 1 ? 'it was' : 'they were'} incomplete, changed nothing, or named a record that does not exist here.`)

  return {
    summary: words(raw.summary, 1000),
    uncertainties: (Array.isArray(raw.uncertainties) ? raw.uncertainties : []).map((u) => words(u, 500)).filter(Boolean).slice(0, 15),
    suggestions, warnings,
  }

  function translate(c: Values): Suggestion | null {
    const cited = cite(c)
    const pick = (value: unknown, allowed: object) => (typeof value === 'string' && value in allowed ? value : undefined)
    const title = words(c.title, 200)
    const body = words(c.body, 20_000)
    const description = words(c.description, 5000)
    const progress = typeof c.progress === 'number' && c.progress >= 0 && c.progress <= 100 ? Math.round(c.progress) : undefined

    const add = (table: SuggestionTable, values: Values, extra: Partial<Suggestion> = {}): Suggestion | null => {
      if (!title) return null
      const existing = data[table as 'tasks'] as { title: string }[]
      const twin = existing.some((r) => comparable(r.title) === comparable(title)) || suggestions.some((s) => s.table === table && !s.target && comparable(String(s.values.title)) === comparable(title))
      return { id: newId(), table, values: clean({ title, ...values }), ...cited, duplicate: twin, shortens: false, ...extra }
    }
    /** Keeps only what really differs from the record as it is now. */
    const update = <T extends { id: string }>(table: SuggestionTable, row: T | undefined, values: Values): Suggestion | null => {
      if (!row) return null
      const differs = Object.fromEntries(Object.entries(clean(values)).filter(([k, v]) => v !== row[k as keyof T]))
      const shortens = ['body', 'description', 'context'].some((k) => typeof differs[k] === 'string' && String(row[k as keyof T] ?? '').length > 300 && String(row[k as keyof T]).length > String(differs[k]).length * 1.5)
      return Object.keys(differs).length ? { id: newId(), table, target: row.id, values: differs, ...cited, duplicate: false, shortens } : null
    }
    const dates = (from: string, to: string, row?: Values) => {
      const [a, b] = [realDate(c[from]), realDate(c[to])]
      const [start, end] = [a ?? row?.[from], b ?? row?.[to]] as (string | undefined)[]
      return start && end && start > end ? {} : { [from]: a, [to]: b }
    }
    const parent = (table: 'phases' | 'milestones', field: string, value: unknown): { values: Values; extra: Partial<Suggestion> } => {
      const row = find<{ id: string }>(table, data[table], value)
      if (row) return { values: { [field]: row.id }, extra: {} }
      const isNew = typeof value === 'string' && refs.get(value) === (table === 'phases' ? 'add_phase' : 'add_milestone')
      return { values: {}, extra: isNew ? { parentRef: value } : {} }
    }
    const ref = typeof c.ref === 'string' ? { ref: c.ref } : {}

    switch (c.action) {
      case 'add_memory': {
        const category = pick(c.category, CATEGORIES)
        const source = data.entries.find((e) => e.id === cited.source)
        return category ? add('entries', { category, body, date: realDate(c.date) ?? source?.date ?? today() }) : null
      }
      case 'update_memory':
        return update('entries', find('entries', data.entries, c.id), { title, body, resolved: typeof c.resolved === 'boolean' ? c.resolved : undefined })
      case 'add_phase':
        return add('phases', { description, ...dates('start_date', 'end_date'), status: pick(c.status, STAGES) ?? 'upcoming' }, ref)
      case 'update_phase': {
        const row = find('phases', data.phases, c.id)
        return update('phases', row, { title, description, ...dates('start_date', 'end_date', row as unknown as Values), status: pick(c.status, STAGES) })
      }
      case 'add_milestone': {
        const { values, extra } = parent('phases', 'phase_id', c.phase)
        return add('milestones', { description, ...values, ...dates('start_date', 'target_date'), status: pick(c.status, STAGES) ?? 'upcoming', progress }, { ...ref, ...extra })
      }
      case 'update_milestone': {
        const row = find('milestones', data.milestones, c.id)
        return update('milestones', row, { title, description, ...dates('start_date', 'target_date', row as unknown as Values), status: pick(c.status, STAGES), progress })
      }
      case 'add_task': {
        const { values, extra } = parent('milestones', 'milestone_id', c.milestone)
        return add('tasks', { description, ...values, due_date: realDate(c.due_date), priority: pick(c.priority, PRIORITIES) ?? 'medium', status: pick(c.status, TASK_STATUSES) ?? 'not_started' }, extra)
      }
      case 'update_task':
        return update('tasks', find('tasks', data.tasks, c.id), { title, description, due_date: realDate(c.due_date), status: pick(c.status, TASK_STATUSES), priority: pick(c.priority, PRIORITIES) })
      case 'update_context':
        return update('project', data.project, { context: words(c.context, 20_000) })
      default:
        return null
    }
  }
}
/** An empty or missing value means "no change", never "delete what is there". */
const clean = (values: Values): Values => Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined && v !== '' && v !== null))

/** Turns the chosen suggestions into one set of changes that is saved together. */
export function toChanges(data: ProjectData, chosen: Suggestion[]): { changes: Change[]; context?: string } {
  const project = data.project.id
  const created = new Map<string, string>() // name inside the answer -> id of the new record
  const next = { phases: nextPosition(data.phases), milestones: nextPosition(data.milestones) }
  const changes: Change[] = []
  let context: string | undefined
  // Parents first, so that children can point at them.
  for (const table of ['project', 'phases', 'milestones', 'tasks', 'entries'] as const) {
    for (const s of chosen.filter((x) => x.table === table)) {
      if (table === 'project') {
        context = String(s.values.context)
        continue
      }
      const old = s.target ? (data[table] as { id: string }[]).find((r) => r.id === s.target) : undefined
      if (s.target && !old) throw new AppError(`“${String(s.values.title ?? 'A record')}” was deleted in the meantime. Unselect that change and save again.`)
      const values = { ...s.values }
      const parentId = s.parentRef ? created.get(s.parentRef) : undefined
      if (parentId) values[table === 'milestones' ? 'phase_id' : 'milestone_id'] = parentId
      if (!old && (table === 'phases' || table === 'milestones')) values.position = next[table]++
      if (table !== 'phases') {
        const before = (old as Entry | Milestone | Task | undefined)?.source_ids ?? []
        values.source_ids = s.source && s.source !== s.target ? [...new Set([...before, s.source])] : before
      }
      const row = build(table, project, values as never, old as never) as Entry | Phase | Milestone | Task
      if (s.ref && !old) created.set(s.ref, row.id)
      changes.push({ put: table, row } as Change)
    }
  }
  return { changes, context }
}
