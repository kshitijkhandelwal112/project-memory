// Builds a complete backup as one ZIP, in the browser of the person who asks for it.

import { MEMORY_CATEGORIES, type MemoryCategory } from '../../shared/domain'
import type { Member, MemoryEntry, Milestone, Phase, Project, Source, SourceLink, Task } from '../data/types'
import { day, moment } from './format'
import { db, runAll } from './supabase'
import { downloadFile } from './upload'

const TABLES = [
  'project_members', 'sources', 'folders', 'files', 'memory_entries', 'memory_revisions', 'phases', 'milestones', 'milestone_assignees',
  'milestone_dependencies', 'tasks', 'source_links', 'ai_sessions', 'ai_session_sources', 'proposals', 'proposal_sources', 'proposal_changes', 'activity',
] as const

type Row = Record<string, unknown>
export type Backup = { format: 'project-memory-backup'; version: 1; exported_at: string; project: Project } & Record<(typeof TABLES)[number], Row[]>

const ORDER: Partial<Record<(typeof TABLES)[number], [string, string]>> = {
  ai_session_sources: ['session_id', 'source_id'], proposal_sources: ['proposal_id', 'source_id'],
  milestone_assignees: ['milestone_id', 'member_id'], milestone_dependencies: ['milestone_id', 'depends_on_id'],
}
async function readAll(table: (typeof TABLES)[number], project: string): Promise<Row[]> {
  // Join tables have no id. Their two key columns together give a fixed order.
  const [first, second] = ORDER[table] ?? ['id', 'id']
  const rows = await runAll<Row>((from, to) => db.from(table).select('*').eq('project_id', project).order(first).order(second).range(from, to))
  return rows.map(({ search: _search, ...row }) => row) // "search" is an internal index column
}

export async function loadBackup(project: Project): Promise<Backup> {
  const tables = await Promise.all(TABLES.map(async (t) => [t, await readAll(t, project.id)] as const))
  return { format: 'project-memory-backup', version: 1, exported_at: new Date().toISOString(), project, ...(Object.fromEntries(tables) as Record<(typeof TABLES)[number], Row[]>) }
}

export const safeName = (name: string) => name.normalize('NFKD').replace(/[^\w.\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'file'

export async function buildZip(project: Project, onProgress: (message: string) => void): Promise<Blob> {
  const { default: JSZip } = await import('jszip')
  onProgress('Collecting records')
  const backup = await loadBackup(project)
  const zip = new JSZip()
  const uploaded = backup.files.filter((f) => f.uploaded_at)
  const failed: string[] = []

  for (const [i, file] of uploaded.entries()) {
    onProgress(`Downloading file ${i + 1} of ${uploaded.length}`)
    // The start of the id keeps two files with the same name apart.
    const path = `files/${String(file.id).slice(0, 8)}-${safeName(String(file.name))}`
    try {
      zip.file(path, await downloadFile(String(file.storage_path)))
      file.backup_path = path
    } catch {
      failed.push(String(file.name))
    }
  }
  zip.file('project.json', JSON.stringify(backup, null, 2))
  zip.file('memory.md', memoryMarkdown(backup))
  zip.file('roadmap-and-tasks.md', roadmapMarkdown(backup))
  zip.file('tasks.csv', tasksCsv(backup))
  zip.file('README.txt', `Backup of "${project.name}", made ${moment(backup.exported_at)}.

project.json            every record: sources, memory with its full history, roadmap, tasks, proposals, activity
memory.md               approved memory, readable
roadmap-and-tasks.md    roadmap and tasks, readable
tasks.csv               tasks for a spreadsheet
files/                  the original uploads; project.json lists each one with its "backup_path"
${failed.length ? `\nWARNING: these files could not be downloaded and are missing: ${failed.join(', ')}\n` : ''}`)
  onProgress('Packing')
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
  if (failed.length) onProgress(`Finished, but ${failed.length} files could not be downloaded. README.txt in the ZIP lists them.`)
  return blob
}

const nameOf = (b: Backup) => {
  const names = new Map((b.project_members as unknown as Member[]).map((m) => [m.id, m.display_name]))
  return (id: unknown) => names.get(String(id)) ?? ''
}

export function memoryMarkdown(b: Backup): string {
  const entries = b.memory_entries as unknown as MemoryEntry[]
  const links = b.source_links as unknown as SourceLink[]
  const sources = new Map((b.sources as unknown as Source[]).map((s) => [s.id, s]))
  const name = nameOf(b)
  const out = [`# ${b.project.name}`, '', b.project.description, '', b.project.overview, '']
  for (const [category, title] of Object.entries(MEMORY_CATEGORIES) as [MemoryCategory, string][]) {
    const inCategory = entries.filter((e) => e.category === category)
    if (!inCategory.length) continue
    out.push(`## ${title}`, '')
    for (const e of inCategory) {
      const from = links.filter((l) => l.memory_entry_id === e.id).map((l) => sources.get(l.source_id)).filter((s) => s !== undefined)
      out.push(`### ${e.title}${e.status === 'active' ? '' : ` (${e.status})`}`, '')
      if (e.body) out.push(e.body, '')
      if (e.decided_on) out.push(`Decided on ${day(e.decided_on)}.`)
      if (from.length) out.push(`Sources: ${from.map((s) => `"${s.title}" (${name(s.contributor_id)}, ${day(s.created_at)})`).join('; ')}.`)
      out.push('')
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

export function roadmapMarkdown(b: Backup): string {
  const phases = [...(b.phases as unknown as Phase[])].sort((x, y) => x.position - y.position)
  const milestones = [...(b.milestones as unknown as Milestone[])].sort((x, y) => x.position - y.position)
  const tasks = b.tasks as unknown as Task[]
  const name = nameOf(b)
  const range = (from: string | null, to: string | null) => (from || to ? ` (${[day(from), day(to)].filter(Boolean).join(' to ')})` : '')
  const task = (t: Task) => `- [${t.status === 'completed' ? 'x' : ' '}] ${t.title}${t.assignee_id ? `, ${name(t.assignee_id)}` : ''}${t.due_date ? `, due ${day(t.due_date)}` : ''}${t.status === 'blocked' ? ', BLOCKED' : ''}`
  const out = [`# ${b.project.name}: roadmap and tasks`, '']
  for (const phase of [...phases, null]) {
    const inPhase = milestones.filter((m) => m.phase_id === (phase?.id ?? null))
    if (!phase && !inPhase.length) continue
    out.push(phase ? `## ${phase.title}${range(phase.start_date, phase.end_date)}, ${phase.status}` : '## Without a phase', '')
    if (phase?.description) out.push(phase.description, '')
    for (const m of inPhase) {
      out.push(`### ${m.title}${range(m.start_date, m.target_date)}, ${m.status}, ${m.progress}%`, '')
      if (m.description) out.push(m.description, '')
      out.push(...tasks.filter((t) => t.milestone_id === m.id).map(task), '')
    }
  }
  const loose = tasks.filter((t) => !t.milestone_id)
  if (loose.length) out.push('## Tasks without a milestone', '', ...loose.map(task))
  return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

export function tasksCsv(b: Backup): string {
  const name = nameOf(b)
  const milestones = new Map((b.milestones as unknown as Milestone[]).map((m) => [m.id, m.title]))
  const cell = (value: unknown) => {
    let text = String(value ?? '')
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}` // stop spreadsheets from running text as a formula
    return `"${text.replaceAll('"', '""')}"`
  }
  const lines = (b.tasks as unknown as Task[]).map((t) =>
    [t.title, t.status, t.priority, name(t.assignee_id), t.due_date, milestones.get(t.milestone_id ?? ''), t.description].map(cell).join(','))
  return ['title,status,priority,assignee,due_date,milestone,description', ...lines].join('\r\n')
}
