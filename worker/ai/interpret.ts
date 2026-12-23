// Turns the model's free-form answer into changes the database accepts.
//
// A language model is an unreliable narrator, so nothing is trusted:
//  * broken items are dropped one by one, not the whole answer
//  * labels (M1, L2...) must exist, dates must be real dates, names must be members
//  * quotes must really appear in the submitted material

import { z } from 'zod'
import { MEMORY_CATEGORIES, POINT_TYPES, type ChangeInput, type MemoryCategory, type Point, type PointType } from '../../shared/domain'
import type { ProjectContext, SourceText } from './context'
import { AiError } from './provider'

export interface Interpretation {
  title: string
  summary: string
  points: Point[]
  changes: ChangeInput[]
  uncertainties: string[]
  questions: string[]
}

/** Finds the JSON object in an answer that may be wrapped in ``` or chatter. */
export function parseJson(text: string): unknown {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/g, '')
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) throw new AiError('bad_answer', 'The AI answer was not readable.')
  const json = cleaned.slice(start, end + 1)
  try {
    return JSON.parse(json)
  } catch {
    try {
      return JSON.parse(json.replace(/,\s*([}\]])/g, '$1')) // trailing commas, the usual mistake
    } catch {
      throw new AiError('bad_answer', 'The AI answer was not readable.')
    }
  }
}

const list = z.array(z.unknown()).catch([])
const answerSchema = z.object({
  title: z.string().catch(''),
  summary: z.string().catch(''),
  points: list,
  changes: list,
  uncertainties: list,
  questions: list,
})

const words = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const sentences = (items: unknown[], max: number) => items.map((i) => words(i, 400)).filter(Boolean).slice(0, max)

export function realDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : undefined
}

const comparable = (text: string) => text.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export function interpret(raw: unknown, context: ProjectContext, sources: SourceText[]): Interpretation {
  const parsed = answerSchema.safeParse(raw)
  if (!parsed.success) throw new AiError('bad_answer', 'The AI answer was not readable.')
  const answer = parsed.data

  const searchable = sources.map((s) => ({ ...s, comparable: comparable(s.text) }))
  /** Which source contains this quote? Undefined when the words are not there. */
  const locate = (quote: unknown, label: unknown) => {
    const text = words(quote, 400)
    const needle = comparable(text)
    const claimed = searchable.find((s) => s.label === label)
    const found = needle.length >= 3
      ? [claimed, ...searchable].find((s) => s && ` ${s.comparable} `.includes(` ${needle} `))
      : undefined
    return { source_id: (found ?? claimed)?.id, evidence: found ? text : '' }
  }

  const points: Point[] = []
  for (const item of answer.points.slice(0, 30)) {
    const p = (item ?? {}) as Record<string, unknown>
    const text = words(p.text, 400)
    if (text && typeof p.type === 'string' && p.type in POINT_TYPES) {
      points.push({ type: p.type as PointType, text, ...locate(p.quote, p.source) })
    }
  }

  // Refs of new phases/milestones, so that children can only point at things that exist.
  const refs = new Map<string, string>()
  for (const item of answer.changes) {
    const c = (item ?? {}) as Record<string, unknown>
    if (typeof c.ref === 'string' && typeof c.action === 'string') refs.set(c.ref, c.action)
  }

  const changes: ChangeInput[] = []
  let dropped = 0
  const unknownPeople = new Set<string>()
  for (const item of answer.changes.slice(0, 60)) {
    const change = translate((item ?? {}) as Record<string, unknown>)
    if (change) changes.push(change)
    else dropped++
  }

  const uncertainties = sentences(answer.uncertainties, 10)
  for (const name of unknownPeople) uncertainties.push(`"${name}" was mentioned as responsible but is not a member name here, so the task is unassigned.`)
  if (dropped) uncertainties.push(`${dropped} incomplete ${dropped === 1 ? 'suggestion was' : 'suggestions were'} left out.`)

  return {
    title: words(answer.title, 200) || 'AI suggestions',
    summary: words(answer.summary, 600),
    points,
    changes,
    uncertainties,
    questions: sentences(answer.questions, 6),
  }

  function translate(c: Record<string, unknown>): ChangeInput | null {
    const { source_id, evidence } = locate(c.quote, c.source)
    const reason = words(c.reason, 400)
    const cite = { source_id, evidence, reason }
    const title = words(c.title, 160)
    const body = words(c.body, 4000)
    const description = words(c.description, 2000)
    const pick = (value: unknown, allowed: readonly string[]) => (typeof value === 'string' && allowed.includes(value) ? value : undefined)
    const stage = pick(c.status, ['upcoming', 'active', 'completed'])
    const target = (type: string) => {
      const record = context.records.get(String(c.id))
      return record?.type === type ? record.row : undefined
    }
    const orderedDates = (startName: string, endName: string) => {
      const [start, end] = [realDate(c[startName]), realDate(c[endName])]
      return start && end && start > end ? {} : { ...(start && { [startName]: start }), ...(end && { [endName]: end }) }
    }
    const assignee = () => {
      const name = words(c.assignee, 60)
      if (!name) return {}
      const exact = context.members.filter((m) => comparable(m.name) === comparable(name))
      const first = context.members.filter((m) => comparable(m.name).split(' ')[0] === comparable(name).split(' ')[0])
      const match = exact.length === 1 ? exact[0] : first.length === 1 ? first[0] : undefined
      if (match) return { assignee_id: match.id }
      unknownPeople.add(name)
      return {}
    }
    /** Keeps only fields that really differ from the current record. */
    const update = (kind: ChangeInput['kind'], row: Row | undefined, fields: Record<string, unknown>): ChangeInput | null => {
      if (!row) return null
      const payload = Object.fromEntries(Object.entries(fields).filter(([k, v]) => v !== undefined && v !== '' && v !== row[k]))
      return Object.keys(payload).length ? { kind, target_id: row.id, payload, ...cite } : null
    }
    type Row = { id: string } & Record<string, unknown>
    const link = (value: unknown, type: 'phase' | 'milestone') => {
      const name = String(value ?? '')
      const record = context.records.get(name)
      if (record?.type === type) return { [`${type}_id`]: record.row.id }
      return refs.get(name) === `add_${type}` ? { [`${type}_ref`]: name } : {}
    }
    const ref = typeof c.ref === 'string' ? { ref: c.ref.slice(0, 40) } : {}

    switch (c.action) {
      case 'add_memory': {
        if (!title || typeof c.category !== 'string' || !(c.category in MEMORY_CATEGORIES)) return null
        const category = c.category as MemoryCategory
        const old = context.records.get(String(c.replaces))
        const supersedes = category === 'decision' && old?.type === 'memory' && old.row.category === 'decision' ? { supersedes_id: old.row.id } : {}
        const unsupported = category === 'decision' && !evidence
        return {
          kind: 'memory.create', payload: { category, title, body, ...supersedes }, ...cite,
          reason: unsupported ? `No matching quote found in the source. Check before approving. ${reason}`.trim() : reason,
        }
      }
      case 'update_memory':
        return update('memory.update', target('memory'), { title, body, status: pick(c.status, ['active', 'resolved', 'archived']) })
      case 'add_phase':
        return title ? { kind: 'phase.create', payload: { ...ref, title, description, ...orderedDates('start_date', 'end_date'), status: stage ?? 'upcoming' }, ...cite } : null
      case 'update_phase':
        return update('phase.update', target('phase'), { title, description, ...orderedDates('start_date', 'end_date'), status: stage })
      case 'add_milestone':
        return title
          ? { kind: 'milestone.create', payload: { ...ref, title, description, ...link(c.phase, 'phase'), ...orderedDates('start_date', 'target_date'), status: stage ?? 'upcoming' }, ...cite }
          : null
      case 'update_milestone':
        return update('milestone.update', target('milestone'), { title, description, ...orderedDates('start_date', 'target_date'), status: stage })
      case 'add_task': {
        const due = realDate(c.due_date)
        return title
          ? {
              kind: 'task.create', ...cite,
              payload: { title, description, ...assignee(), ...(due && { due_date: due }), priority: pick(c.priority, ['low', 'medium', 'high']) ?? 'medium', ...link(c.milestone, 'milestone') },
            }
          : null
      }
      case 'update_task':
        return update('task.update', target('task'), {
          title, description, ...assignee(), due_date: realDate(c.due_date),
          status: pick(c.status, ['not_started', 'in_progress', 'completed', 'blocked']), priority: pick(c.priority, ['low', 'medium', 'high']),
        })
      case 'update_overview': {
        const overview = words(c.overview, 4000)
        return overview && overview !== context.overview ? { kind: 'project.update', payload: { overview }, ...cite } : null
      }
      default:
        return null
    }
  }
}
