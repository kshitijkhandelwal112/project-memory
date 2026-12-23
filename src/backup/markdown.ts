// Readable exports, for people and for pasting into other tools.

import { CATEGORIES, STAGES, type Category, type ProjectData, type Task } from '../data/types'
import { day } from '../lib/format'

const join = (lines: string[]) => `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`

export function memoryMarkdown(data: ProjectData): string {
  const { project, entries, files } = data
  const titles = new Map(entries.map((e) => [e.id, e.title]))
  const names = new Map(files.map((f) => [f.id, f.name]))
  const known = (ids: string[], from: Map<string, string>) => ids.map((id) => from.get(id)).filter(Boolean).join('; ')
  const out = [`# ${project.name}`, '', project.description, '', project.context, '']
  for (const [category, label] of Object.entries(CATEGORIES) as [Category, string][]) {
    const own = entries.filter((e) => e.category === category).sort((a, b) => a.date.localeCompare(b.date))
    if (!own.length) continue
    out.push(`## ${label}`, '')
    for (const e of own) {
      out.push(`### ${e.title}${e.resolved ? ' (resolved)' : ''}`, '', `*${day(e.date)}*`, '', e.body, '')
      if (e.source) out.push(`Source: ${e.source}  `)
      if (known(e.source_ids, titles)) out.push(`Based on: ${known(e.source_ids, titles)}  `)
      if (known(e.file_ids, names)) out.push(`Files: ${known(e.file_ids, names)}  `)
      out.push('')
    }
  }
  return join(out)
}

export function roadmapMarkdown({ project, phases, milestones, tasks }: ProjectData): string {
  const range = (from: string | null, to: string | null) => (from || to ? ` (${[day(from), day(to)].filter(Boolean).join(' to ')})` : '')
  const line = (t: Task) => `- [${t.status === 'completed' ? 'x' : ' '}] ${t.title}${t.due_date ? `, due ${day(t.due_date)}` : ''}${t.priority === 'medium' ? '' : `, ${t.priority} priority`}${t.status === 'blocked' ? ', blocked' : ''}`
  const inOrder = <T extends { position: number }>(rows: T[]) => [...rows].sort((a, b) => a.position - b.position)
  const out = [`# ${project.name}: roadmap and tasks`, '']
  for (const phase of [...inOrder(phases), null]) {
    const own = inOrder(milestones).filter((m) => m.phase_id === (phase?.id ?? null))
    if (!phase && !own.length) continue
    out.push(phase ? `## ${phase.title}${range(phase.start_date, phase.end_date)}, ${STAGES[phase.status].toLowerCase()}` : '## Without a phase', '', phase?.description ?? '', '')
    for (const m of own) {
      out.push(`### ${m.title}${range(m.start_date, m.target_date)}, ${STAGES[m.status].toLowerCase()}, ${m.progress}%`, '', m.description, '')
      out.push(...tasks.filter((t) => t.milestone_id === m.id).map(line), '')
    }
  }
  const loose = tasks.filter((t) => !t.milestone_id)
  if (loose.length) out.push('## Tasks without a milestone', '', ...loose.map(line))
  return join(out)
}
