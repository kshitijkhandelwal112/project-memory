import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Badge, Button, cx, Empty, Input, PageHeader, Select, Sheet, Tabs } from '../components/ui'
import { useProject } from '../data/hooks'
import { CATEGORIES, type Category, type Entry } from '../data/types'
import { EntryDialog, EntryView, SourceChips } from '../features/entries'
import { FileChips } from '../features/files'
import { day } from '../lib/format'

export function MemoryPage() {
  const { entries } = useProject()
  const [params, setParams] = useSearchParams()
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const set = (name: string, value: string | null) => setParams((old) => { if (value) old.set(name, value); else old.delete(name); return old }, { replace: true })
  const category = params.get('category') as Category | null
  const view = params.get('view') === 'topic' ? 'topic' : 'time'

  const needle = text.trim().toLowerCase()
  const matching = entries.filter((e) => (!from || e.date >= from) && (!to || e.date <= to) && (!needle || `${e.title} ${e.body} ${e.source}`.toLowerCase().includes(needle)))
  const visible = matching.filter((e) => !category || e.category === category).sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
  const count = (c: Category) => matching.filter((e) => e.category === c).length
  const groups: [string, Entry[]][] = view === 'time'
    ? [...Map.groupBy(visible, (e) => day(e.date))]
    : (Object.keys(CATEGORIES) as Category[]).map((c): [string, Entry[]] => [CATEGORIES[c], visible.filter((e) => e.category === c)]).filter(([, list]) => list.length)
  const opened = entries.find((e) => e.id === params.get('open'))
  const filtered = Boolean(needle || from || to || category)
  return (
    <>
      <PageHeader title="Memory" actions={<>
        <Tabs label="Order" value={view} onChange={(v) => set('view', v === 'topic' ? v : null)} options={[['time', 'By date'], ['topic', 'By topic']]} />
        <Button look="primary" onClick={() => setAdding(true)}>Add entry</Button>
      </>}>
        What was discussed, decided and found out.
      </PageHeader>
      <div className="grid gap-x-8 gap-y-5 lg:grid-cols-[13rem_1fr]">
        <nav aria-label="Categories" className="max-lg:hidden">
          <CategoryLink active={!category} label="Everything" count={matching.length} onClick={() => set('category', null)} />
          {(Object.entries(CATEGORIES) as [Category, string][]).map(([c, label]) => <CategoryLink key={c} active={category === c} label={label} count={count(c)} onClick={() => set('category', c)} />)}
        </nav>
        <div className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <Select aria-label="Category" className="lg:hidden" value={category ?? ''} onChange={(e) => set('category', e.target.value)}>
              <option value="">All categories</option>{Object.entries(CATEGORIES).map(([c, label]) => <option key={c} value={c}>{label}</option>)}
            </Select>
            <Input type="search" aria-label="Filter entries" placeholder="Filter entries" className="min-w-40 flex-1" value={text} onChange={(e) => setText(e.target.value)} />
            <span className="flex items-center gap-2 max-sm:w-full">
              <Input type="date" aria-label="From" className="sm:w-40" value={from} onChange={(e) => setFrom(e.target.value)} /><span className="text-muted">to</span>
              <Input type="date" aria-label="To" className="sm:w-40" value={to} onChange={(e) => setTo(e.target.value)} />
            </span>
          </div>
          {!visible.length && (
            <Sheet>
              {filtered && entries.length
                ? <Empty title="Nothing matches" action={<Button onClick={() => { setText(''); setFrom(''); setTo(''); set('category', null) }}>Clear the filters</Button>}>Try other words, dates or another category.</Empty>
                : <Empty title="Nothing recorded yet" action={<Button look="primary" onClick={() => setAdding(true)}>Add the first entry</Button>}>Start with a summary of the last discussion, and attach the screenshots or documents that belong to it.</Empty>}
            </Sheet>
          )}
          {groups.map(([label, list]) => (
            <section key={label} className={view === 'time' ? 'grid gap-x-6 gap-y-1 sm:grid-cols-[6.5rem_1fr]' : ''}>
              <h2 className={view === 'time' ? 'pt-3 font-sans text-[0.9375rem] font-semibold tracking-normal text-muted' : 'mb-2 text-lg'}>{label}</h2>
              <Sheet><ul className="divide-y">{list.map((e) => <EntryLine key={e.id} entry={e} view={view} onOpen={() => set('open', e.id)} />)}</ul></Sheet>
            </section>
          ))}
        </div>
      </div>
      {adding && <EntryDialog category={category ?? 'discussion'} onClose={() => setAdding(false)} />}
      {opened && <EntryView key={opened.id} entry={opened} onClose={() => set('open', null)} />}
    </>
  )
}

function EntryLine({ entry: e, view, onOpen }: { entry: Entry; view: 'time' | 'topic'; onOpen: () => void }) {
  return (
    <li className="px-5 py-3">
      <button type="button" onClick={onOpen} className="block w-full text-left [overflow-wrap:anywhere] hover:text-pen">
        <span className={cx('font-semibold', e.resolved && 'text-muted')}>{e.title}</span>{e.resolved && <span className="ml-2"><Badge tone="good">Resolved</Badge></span>}
      </button>
      {e.body && <p className="prose-plain mt-0.5 line-clamp-3 max-w-[72ch] text-[0.9375rem]">{e.body}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
        <span>{view === 'time' ? CATEGORIES[e.category] : day(e.date)}</span>{e.source && <span className="max-w-72 truncate">{e.source}</span>}
        <SourceChips ids={e.source_ids} /><FileChips ids={e.file_ids} />
      </div>
    </li>
  )
}

const CategoryLink = ({ active, label, count, onClick }: { active: boolean; label: string; count: number; onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-pressed={active} className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left hover:bg-ink/6">
    <span className={cx('grow', !count && !active && 'text-muted')}>{active ? <mark className="font-semibold">{label}</mark> : label}</span><span className="text-sm text-muted">{count || ''}</span>
  </button>
)
