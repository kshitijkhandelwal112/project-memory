// Collects what the model needs to know, using the CALLER's own database rights.
//
// Records get short labels (M1, T4, S2...) instead of 36-character ids. That saves
// tokens, and a model cannot mistype or invent an id: unknown labels are ignored.

import type { SupabaseClient } from '@supabase/supabase-js'

export type Row = Record<string, unknown> & { id: string }

export interface ProjectContext {
  /** The project as text, for the prompt. */
  text: string
  /** Label -> record, for translating the answer back. */
  records: Map<string, { type: 'memory' | 'phase' | 'milestone' | 'task'; row: Row }>
  members: { id: string; name: string }[]
  overview: string
}

export interface SourceText {
  label: string
  id: string
  text: string
}

const clip = (value: unknown, length: number) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > length ? `${text.slice(0, length)}…` : text
}
const show = (name: string, value: unknown) => (value ? ` ${name}=${value}` : '')

export async function loadContext(db: SupabaseClient, projectId: string): Promise<ProjectContext> {
  const read = async (query: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    const { data, error } = await query
    if (error) throw new Error(error.message)
    return data as Row[]
  }
  const own = (table: string, columns: string) => db.from(table).select(columns).eq('project_id', projectId)

  const [projects, members, memory, phases, milestones, tasks, waiting] = await Promise.all([
    read(db.from('projects').select('id, name, description, overview').eq('id', projectId)),
    read(own('project_members', 'id, display_name').eq('status', 'active')),
    read(own('memory_entries', 'id, category, title, body, status').eq('status', 'active').order('updated_at', { ascending: false }).limit(120)),
    read(own('phases', 'id, title, description, start_date, end_date, status').order('position')),
    read(own('milestones', 'id, phase_id, title, description, start_date, target_date, status, progress').order('position')),
    read(own('tasks', 'id, title, description, status, due_date, priority, assignee_id, milestone_id').neq('status', 'completed').order('created_at', { ascending: false }).limit(80)),
    read(own('proposal_changes', 'id, kind, payload').eq('status', 'pending').limit(60)),
  ])

  const records: ProjectContext['records'] = new Map()
  const label = (type: 'memory' | 'phase' | 'milestone' | 'task', prefix: string, rows: Row[]) =>
    new Map(rows.map((row, i) => (records.set(`${prefix}${i + 1}`, { type, row }), [row.id, `${prefix}${i + 1}`])))
  const memoryLabels = label('memory', 'M', memory)
  const phaseLabels = label('phase', 'P', phases)
  const milestoneLabels = label('milestone', 'L', milestones)
  const taskLabels = label('task', 'T', tasks)
  const people = new Map(members.map((m) => [m.id, String(m.display_name)]))

  const section = (title: string, lines: string[]) => (lines.length ? `\n${title}\n${lines.join('\n')}` : '')
  const project = projects[0]
  const text = [
    `Project: ${project?.name ?? ''}`,
    project?.description ? `Description: ${clip(project.description, 500)}` : '',
    project?.overview ? `Overview: ${clip(project.overview, 1500)}` : '',
    `Members: ${[...people.values()].join(', ')}`,
    section('APPROVED MEMORY', memory.map((m) => `${memoryLabels.get(m.id)} [${m.category}] ${m.title}${m.body ? ` | ${clip(m.body, 220)}` : ''}`)),
    section('ROADMAP PHASES', phases.map((p) => `${phaseLabels.get(p.id)} ${p.title}${show('start', p.start_date)}${show('end', p.end_date)}${show('status', p.status)}`)),
    section('MILESTONES', milestones.map((m) =>
      `${milestoneLabels.get(m.id)} ${m.title}${show('phase', phaseLabels.get(String(m.phase_id)))}${show('start', m.start_date)}${show('target', m.target_date)}${show('status', m.status)}`)),
    section('OPEN TASKS', tasks.map((t) =>
      `${taskLabels.get(t.id)} ${t.title}${show('status', t.status)}${show('due', t.due_date)}${show('assignee', people.get(String(t.assignee_id)))}${show('milestone', milestoneLabels.get(String(t.milestone_id)))}`)),
    section('ALREADY SUGGESTED AND WAITING FOR APPROVAL (do not repeat)', waiting
      .map((c) => clip((c.payload as { title?: string }).title, 120)).filter(Boolean).map((t) => `- ${t}`)),
  ].filter(Boolean).join('\n')

  return { text, records, members: [...people].map(([id, name]) => ({ id, name })), overview: String(project?.overview ?? '') }
}

/** The submitted material only: never "all files of the project". */
export async function loadSources(db: SupabaseClient, projectId: string, ids: string[], maxChars: number) {
  const [sources, files] = await Promise.all([
    db.from('sources').select('id, title, kind, description, body, url, created_at').eq('project_id', projectId).in('id', ids).order('created_at'),
    db.from('files').select('source_id, name, extracted_text, extraction_method').eq('project_id', projectId).in('source_id', ids).not('uploaded_at', 'is', null).order('created_at'),
  ])
  if (sources.error) throw new Error(sources.error.message)
  if (files.error) throw new Error(files.error.message)

  const unreadable: string[] = []
  const items: SourceText[] = sources.data.map((s, i) => {
    const parts = [s.description, s.body, s.url && `Link: ${s.url}`]
    for (const f of files.data.filter((f) => f.source_id === s.id)) {
      if (f.extracted_text.trim()) parts.push(`--- file: ${f.name}${f.extraction_method === 'ocr' ? ' (read by OCR, may contain mistakes)' : ''} ---\n${f.extracted_text}`)
      else unreadable.push(f.name)
    }
    return { label: `S${i + 1}`, id: s.id, text: parts.filter(Boolean).join('\n') }
  })

  // Too long? Shorten every source by the same share instead of dropping the last ones.
  const total = items.reduce((sum, s) => sum + s.text.length, 0)
  const shortened = total > maxChars
  if (shortened) for (const s of items) s.text = s.text.slice(0, Math.floor((s.text.length / total) * maxChars))
  return { items, unreadable, shortened, titles: sources.data.map((s) => s.title as string) }
}
