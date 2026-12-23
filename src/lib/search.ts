import type { Category, ProjectData } from '../data/types'

export interface Hit { id: string; kind: Category | 'file' | 'task' | 'milestone'; title: string; snippet: string; date: string }

/** Finds records that contain all the words. A match in the title counts more. */
export function searchProject(data: ProjectData, query: { text: string; kind: string; from: string; to: string }): Hit[] {
  const terms = query.text.toLowerCase().split(/\s+/).filter(Boolean)
  const local = (moment: string) => new Date(moment).toLocaleDateString('en-CA') // the day in your time zone
  const records: (Omit<Hit, 'snippet'> & { text: string })[] = [
    ...data.entries.map((e) => ({ id: e.id, kind: e.category, title: e.title, text: `${e.body}\n${e.source}`, date: e.date })),
    ...data.files.map((f) => ({ id: f.id, kind: 'file' as const, title: f.name, text: `${f.description}\n${f.text}`, date: local(f.created_at) })),
    ...data.tasks.map((t) => ({ id: t.id, kind: 'task' as const, title: t.title, text: t.description, date: t.due_date ?? local(t.created_at) })),
    ...data.milestones.map((m) => ({ id: m.id, kind: 'milestone' as const, title: m.title, text: m.description, date: m.target_date ?? local(m.created_at) })),
  ]
  return records
    .filter((r) => (!query.kind || r.kind === query.kind) && (!query.from || r.date >= query.from) && (!query.to || r.date <= query.to))
    .map((r) => ({ r, title: r.title.toLowerCase(), text: r.text.toLowerCase() }))
    .filter(({ title, text }) => terms.every((t) => title.includes(t) || text.includes(t)))
    .map(({ r, title, text }) => ({ score: terms.filter((t) => title.includes(t)).length, hit: { id: r.id, kind: r.kind, title: r.title, date: r.date, snippet: around(r.text, text, terms) } }))
    .sort((a, b) => b.score - a.score || b.hit.date.localeCompare(a.hit.date))
    .map((x) => x.hit)
}

function around(text: string, lower: string, terms: string[]): string {
  const at = Math.max(0, Math.min(...terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0), Infinity))
  const start = at === Infinity ? 0 : Math.max(0, at - 60)
  return `${start ? '...' : ''}${text.slice(start, start + 220).replace(/\s+/g, ' ').trim()}`
}
