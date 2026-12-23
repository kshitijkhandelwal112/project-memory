import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { MEMORY_CATEGORIES } from '../../shared/domain'
import { cx, Dialog, Input } from '../components/ui'
import { useProject } from '../data/project'
import { day } from '../lib/format'
import { call } from '../lib/supabase'

interface Hit { kind: 'memory' | 'source' | 'file' | 'task' | 'milestone'; id: string; title: string; snippet: string; category: string; created_at: string }
const KIND = { memory: 'Memory', source: 'Source', file: 'File', task: 'Task', milestone: 'Milestone' }

/** Full-text search over approved memory, sources, the text inside files, tasks and milestones. */
export function SearchDialog({ onClose }: { onClose: () => void }) {
  const { project } = useProject()
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const navigate = useNavigate()
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(text.trim()); setSelected(0) }, 200)
    return () => clearTimeout(timer)
  }, [text])
  const { data: hits = [], isFetching } = useQuery({
    queryKey: ['project', project.id, 'search', query],
    queryFn: () => call<Hit[]>('search_project', { p_project: project.id, p_query: query }),
    enabled: query.length >= 2, placeholderData: (old) => old,
  })
  const results = query.length >= 2 ? hits : []
  const open = (h: Hit) => {
    const page = { memory: `memory?open=${h.id}`, source: `sources/${h.id}`, file: `sources/${h.id}`, task: `tasks?open=${h.id}`, milestone: `roadmap?open=${h.id}` }[h.kind]
    navigate(`/p/${project.id}/${page}`)
    onClose()
  }
  return (
    <Dialog open wide title={`Search ${project.name}`} onClose={onClose}>
      <Input autoFocus type="search" aria-label="Search" placeholder="Decisions, notes, text inside files" value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSelected((i) => Math.min(i + 1, results.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSelected((i) => Math.max(i - 1, 0)) }
          if (e.key === 'Enter' && results[selected]) open(results[selected])
        }} />
      <ul className="mt-3 min-h-40 divide-y">
        {results.map((h, i) => (
          <li key={`${h.kind}${h.id}${h.title}`}>
            <button type="button" onClick={() => open(h)} className={cx('grid w-full gap-x-4 px-2 py-2.5 text-left hover:bg-canvas sm:grid-cols-[6rem_1fr_auto]', i === selected && 'bg-canvas')}>
              <span className="text-sm text-muted">{KIND[h.kind]}</span>
              <span className="min-w-0"><span className="block font-semibold">{h.title}</span><span className="line-clamp-2 text-sm text-muted">{h.snippet}</span></span>
              <span className="text-sm text-muted max-sm:hidden">{h.kind === 'memory' ? MEMORY_CATEGORIES[h.category as keyof typeof MEMORY_CATEGORIES] : day(h.created_at)}</span>
            </button>
          </li>
        ))}
        {query.length >= 2 && !isFetching && !results.length && <li className="py-8 text-center text-muted">Nothing found for “{query}”.</li>}
      </ul>
    </Dialog>
  )
}
