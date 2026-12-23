import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { cx, Dialog, Input, Select } from '../components/ui'
import { useProject } from '../data/hooks'
import { CATEGORIES } from '../data/types'
import { searchProject, type Hit } from '../lib/search'
import { day } from '../lib/format'

const KINDS = { ...CATEGORIES, file: 'Files', task: 'Tasks', milestone: 'Milestones' }

/** Search over memory, the text inside files, tasks and milestones. */
export function SearchDialog({ onClose }: { onClose: () => void }) {
  const data = useProject()
  const [text, setText] = useState('')
  const [kind, setKind] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [selected, setSelected] = useState(0)
  const navigate = useNavigate()
  const active = Boolean(text.trim() || kind || from || to)
  const hits = useMemo(() => (active ? searchProject(data, { text, kind, from, to }) : []), [data, text, kind, from, to, active])
  const results = hits.slice(0, 50)
  const open = (h: Hit) => {
    const page = { file: 'files', task: 'tasks', milestone: 'roadmap' }[h.kind as 'file'] ?? 'memory'
    navigate(`/p/${data.project.id}/${page}?open=${h.id}`)
    onClose()
  }
  const change = (set: (v: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setSelected(0) }
  return (
    <Dialog wide title={`Search ${data.project.name}`} onClose={onClose}>
      <Input autoFocus type="search" aria-label="Search" placeholder="Decisions, notes, text inside files" value={text} onChange={change(setText)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSelected((i) => Math.min(i + 1, results.length - 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSelected((i) => Math.max(i - 1, 0)) }
          if (e.key === 'Enter' && results[selected]) open(results[selected])
        }} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Select narrow aria-label="Kind" value={kind} onChange={change(setKind)}><option value="">Everything</option>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <span className="flex items-center gap-2 max-sm:w-full"><Input type="date" aria-label="From date" className="sm:w-40" value={from} onChange={change(setFrom)} /><span className="text-muted">to</span><Input type="date" aria-label="To date" className="sm:w-40" value={to} onChange={change(setTo)} /></span>
      </div>
      <ul className="mt-3 min-h-40 divide-y" aria-label="Results">
        {results.map((h, i) => (
          <li key={h.id}>
            <button type="button" onClick={() => open(h)} className={cx('grid w-full gap-x-4 px-2 py-2.5 text-left hover:bg-canvas sm:grid-cols-[9rem_1fr_auto]', i === selected && 'bg-canvas')}>
              <span className="text-sm text-muted">{KINDS[h.kind]}</span>
              <span className="min-w-0 [overflow-wrap:anywhere]"><span className="block font-semibold">{h.title}</span><span className="line-clamp-2 text-sm text-muted">{h.snippet}</span></span>
              <span className="text-sm text-muted max-sm:hidden">{day(h.date)}</span>
            </button>
          </li>
        ))}
        {active && !results.length && <li className="py-8 text-center text-muted">Nothing found. Try fewer words or another filter.</li>}
        {hits.length > results.length && <li className="py-3 text-center text-sm text-muted">{hits.length - results.length} more. Add a word or a filter to narrow it down.</li>}
      </ul>
    </Dialog>
  )
}
