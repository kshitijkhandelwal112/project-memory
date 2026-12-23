import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { MEMORY_CATEGORIES, type MemoryCategory } from '../../shared/domain'
import { Badge, Button, ButtonLink, cx, Dialog, Empty, Input, Loading, Menu, PageHeader, Select, Sheet, Tabs } from '../components/ui'
import { insertRow, submitProposal, updateVersioned, useAction } from '../data/actions'
import { useFiles, useLinks, useMemory, useNames, useProject, useRevisions, useSources } from '../data/project'
import type { MemoryEntry, SourceKind } from '../data/types'
import { Person } from '../features/people'
import { FIELDS, MEMORY_STATUSES, RecordDialog } from '../features/records'
import { SOURCE_KINDS, SourceChips, SourceDialog, SourceStatus } from '../features/sources'
import { ago, day, moment, plural } from '../lib/format'

export function MemoryPage({ view }: { view: 'knowledge' | 'sources' }) {
  const { project, canEditMemory } = useProject()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  return (
    <>
      <PageHeader title="Memory" actions={<>
        <Tabs label="View" value={view} onChange={(v) => navigate(`/p/${project.id}/${v === 'sources' ? 'sources' : 'memory'}`)} options={[['knowledge', 'Knowledge'], ['sources', 'Source history']]} />
        <Button onClick={() => setAdding(true)}>{canEditMemory ? 'Add entry' : 'Suggest entry'}</Button>
      </>}>
        {view === 'knowledge' ? 'What the project knows and has agreed on, sorted by topic.' : 'Every note, chat, document and link anyone submitted, newest first. Originals are never edited.'}
      </PageHeader>
      {view === 'knowledge' ? <Knowledge /> : <SourceHistory />}
      {adding && <EntryDialog onClose={() => setAdding(false)} />}
    </>
  )
}

function Knowledge() {
  const { data: entries } = useMemory()
  const { data: links = [] } = useLinks()
  const [params, setParams] = useSearchParams()
  const section = params.get('section') as MemoryCategory | null
  const openId = params.get('open')
  const [text, setText] = useState('')
  const [showOld, setShowOld] = useState(false)
  const set = (name: string, value: string | null) => setParams((old) => { if (value) old.set(name, value); else old.delete(name); return old }, { replace: true })
  if (!entries) return <Loading />

  const needle = text.trim().toLowerCase()
  const visible = entries.filter((e) => (showOld || e.status === 'active') && (!needle || `${e.title} ${e.body}`.toLowerCase().includes(needle)))
  const count = (c: MemoryCategory) => visible.filter((e) => e.category === c).length
  const categories = (Object.keys(MEMORY_CATEGORIES) as MemoryCategory[]).filter((c) => (section ? c === section : count(c) > 0))
  const old = entries.filter((e) => e.status !== 'active').length
  const opened = entries.find((e) => e.id === openId)
  return (
    <div className="grid gap-x-8 gap-y-5 lg:grid-cols-[13rem_1fr]">
      <nav aria-label="Sections" className="max-lg:hidden">
        <SectionLink active={!section} label="Everything" count={visible.length} onClick={() => set('section', null)} />
        {(Object.entries(MEMORY_CATEGORIES) as [MemoryCategory, string][]).map(([c, label]) => <SectionLink key={c} active={section === c} label={label} count={count(c)} onClick={() => set('section', c)} />)}
      </nav>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <Select aria-label="Section" className="lg:hidden" value={section ?? ''} onChange={(e) => set('section', e.target.value)}>
            <option value="">All sections</option>{Object.entries(MEMORY_CATEGORIES).map(([c, label]) => <option key={c} value={c}>{label}</option>)}
          </Select>
          <Input type="search" aria-label="Filter entries" placeholder="Filter entries" className="min-w-48 grow basis-48" value={text} onChange={(e) => setText(e.target.value)} />
          {old > 0 && <label className="flex items-center gap-2 text-muted"><input type="checkbox" className="size-4 accent-pen" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} />Show {old} resolved or replaced</label>}
        </div>
        {!visible.length && <Sheet><Empty title={entries.length ? 'Nothing matches' : 'No knowledge yet'} action={!entries.length && <ButtonLink to="../assistant" relative="path">Add a discussion</ButtonLink>}>
          {entries.length ? 'Try other words, or another section.' : 'Approved suggestions and entries you write yourself are collected here.'}</Empty></Sheet>}
        {categories.map((c) => count(c) > 0 && (
          <Sheet key={c}>
            <h2 className="border-b px-5 py-3 text-lg">{MEMORY_CATEGORIES[c]}</h2>
            <ul className="divide-y">
              {visible.filter((e) => e.category === c).map((e) => {
                const ids = links.filter((l) => l.memory_entry_id === e.id).map((l) => l.source_id)
                return (
                  <li key={e.id} className="px-5 py-3">
                    <button type="button" onClick={() => set('open', e.id)} className="block w-full text-left hover:text-pen">
                      <span className={cx('font-semibold', e.status === 'superseded' && 'line-through decoration-ink/40')}>{e.title}</span>
                      {e.status !== 'active' && <span className="ml-2"><Badge>{MEMORY_STATUSES[e.status]}</Badge></span>}
                    </button>
                    {e.body && <p className="prose-plain mt-0.5 line-clamp-4 max-w-[72ch] text-[0.9375rem]">{e.body}</p>}
                    {ids.length > 0 && <div className="mt-1.5"><SourceChips ids={ids} /></div>}
                  </li>
                )
              })}
            </ul>
          </Sheet>
        ))}
      </div>
      {opened && <EntryView entry={opened} onClose={() => set('open', null)} />}
    </div>
  )
}

const SectionLink = ({ active, label, count, onClick }: { active: boolean; label: string; count: number; onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-pressed={active} className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left hover:bg-ink/6">
    <span className={cx('grow', !count && !active && 'text-muted')}>{active ? <mark className="font-semibold">{label}</mark> : label}</span><span className="text-sm text-muted">{count || ''}</span>
  </button>
)

/** One entry with the reasons for it: sources, and every earlier version. */
export function EntryView({ entry, onClose }: { entry: MemoryEntry; onClose: () => void }) {
  const { canEditMemory } = useProject()
  const nameOf = useNames()
  const { data: links = [] } = useLinks()
  const { data: entries = [] } = useMemory()
  const { data: revisions } = useRevisions(entry.id)
  const [editing, setEditing] = useState(false)
  const setStatus = useAction((status: string) => updateVersioned('memory_entries', entry.id, entry.version, { status }), { done: 'Saved' })
  const ids = links.filter((l) => l.memory_entry_id === entry.id).map((l) => l.source_id)
  const replaced = entries.find((e) => e.id === entry.supersedes_id)
  const replacedBy = entries.find((e) => e.supersedes_id === entry.id)
  if (editing) return <EntryDialog entry={entry} onClose={() => setEditing(false)} />
  return (
    <Dialog open wide title={entry.title} onClose={onClose}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
          <span>{MEMORY_CATEGORIES[entry.category]}</span>{entry.status !== 'active' && <Badge>{MEMORY_STATUSES[entry.status]}</Badge>}
          {entry.decided_on && <span>Decided on {day(entry.decided_on)}</span>}<span>Last changed by {nameOf(entry.updated_by)}, {ago(entry.updated_at)}</span>
        </div>
        {entry.body && <p className="prose-plain max-w-[72ch]">{entry.body}</p>}
        {replaced && <p className="text-muted">Replaces: {replaced.title}</p>}
        {replacedBy && <p className="text-muted">Replaced by: {replacedBy.title}</p>}
        <section><h3 className="mb-1.5 text-lg">Where this comes from</h3>{ids.length ? <SourceChips ids={ids} /> : <p className="text-muted">No source is linked. You can link one from the source's own page.</p>}</section>
        <section>
          <h3 className="mb-1.5 text-lg">History</h3>
          <ol className="divide-y border-y">
            {revisions?.map((r, i) => {
              const older = revisions[i + 1]
              const changed = older && [r.title !== older.title && 'title', r.body !== older.body && 'details', r.category !== older.category && 'section', r.status !== older.status && 'status'].filter(Boolean).join(', ')
              return (
                <li key={r.id} className="py-2">
                  <details>
                    <summary><span className="font-semibold">{older ? `Changed ${changed || 'date'}` : 'Created'}</span> <span className="text-sm text-muted">by {nameOf(r.changed_by)}, {moment(r.created_at)}{r.proposal_id && ', from an approved suggestion'}</span></summary>
                    <div className="mt-2 rounded-lg bg-canvas px-4 py-3 text-[0.9375rem]"><p className="font-semibold">{r.title}</p><p className="prose-plain">{r.body}</p><p className="mt-1 text-sm text-muted">{MEMORY_CATEGORIES[r.category]}, {MEMORY_STATUSES[r.status as 'active']}</p></div>
                  </details>
                </li>
              )
            })}
          </ol>
        </section>
        <div className="flex items-center gap-2">
          <Button look="primary" onClick={() => setEditing(true)}>{canEditMemory ? 'Edit' : 'Suggest a change'}</Button>
          {canEditMemory && <Menu label="More" items={[
            { label: 'Mark as resolved', hidden: entry.status !== 'active', onSelect: () => setStatus.start('resolved') },
            { label: 'Archive', hidden: entry.status === 'archived', onSelect: () => setStatus.start('archived') },
            { label: 'Make current again', hidden: entry.status === 'active', onSelect: () => setStatus.start('active') },
          ]} />}
        </div>
      </div>
    </Dialog>
  )
}

/** Add or edit. Without edit rights, the same form sends a suggestion to the owner. */
export function EntryDialog({ entry, category = 'decision', supersedes, onClose }: { entry?: MemoryEntry; category?: MemoryCategory; supersedes?: MemoryEntry; onClose: () => void }) {
  const { project, canEditMemory } = useProject()
  const save = useAction(async (values: Record<string, unknown>, version: number) => {
    const row = { ...values, decided_on: values.category === 'decision' ? values.decided_on || new Date().toISOString().slice(0, 10) : null }
    if (canEditMemory) return entry ? updateVersioned('memory_entries', entry.id, version, row) : insertRow('memory_entries', { project_id: project.id, ...row, supersedes_id: supersedes?.id ?? null })
    const payload = entry ? Object.fromEntries(Object.entries(values).filter(([k, v]) => k !== 'decided_on' && v !== entry[k as keyof MemoryEntry])) : { ...row, supersedes_id: supersedes?.id }
    if (entry && !Object.keys(payload).length) throw new Error('Nothing was changed.')
    return submitProposal(project.id, `${entry ? 'Change' : 'Add'}: ${values.title}`, '', [entry ? { kind: 'memory.update', target_id: entry.id, payload } : { kind: 'memory.create', payload }])
  }, { done: canEditMemory ? 'Saved' : 'Sent to the owner for review', inForm: true })
  return (
    <RecordDialog heading={supersedes ? `Replace “${supersedes.title}”` : entry ? 'Edit entry' : canEditMemory ? 'Add to memory' : 'Suggest an entry'}
      fields={FIELDS.memory.filter((f) => entry || f.name !== 'status')} submitLabel={canEditMemory ? 'Save' : 'Send suggestion'}
      initial={entry ? { ...entry } : { title: '', body: '', category }} onSubmit={(v, version) => save.run(v, version)} onClose={onClose} />
  )
}

function SourceHistory() {
  const { project } = useProject()
  const { sourceId } = useParams()
  const navigate = useNavigate()
  const { data: sources } = useSources()
  const { data: files = [] } = useFiles()
  const [kind, setKind] = useState<SourceKind | ''>('')
  const [person, setPerson] = useState('')
  const nameOf = useNames()
  const contributors = useMemo(() => [...new Set(sources?.map((s) => s.contributor_id))], [sources])
  if (!sources) return <Loading />
  const visible = sources.filter((s) => (!kind || s.kind === kind) && (!person || s.contributor_id === person))
  const days = Map.groupBy(visible, (s) => day(new Date(s.created_at).toLocaleDateString('en-CA')))
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-3">
        <Select aria-label="Type" className="w-auto" value={kind} onChange={(e) => setKind(e.target.value as SourceKind)}><option value="">All types</option>{Object.entries(SOURCE_KINDS).map(([k, { label }]) => <option key={k} value={k}>{label}</option>)}</Select>
        <Select aria-label="Contributor" className="w-auto" value={person} onChange={(e) => setPerson(e.target.value)}><option value="">Everyone</option>{contributors.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}</Select>
      </div>
      {!visible.length && <Sheet><Empty title={sources.length ? 'Nothing matches' : 'No sources yet'}>Everything submitted on the Assistant or Files page is listed here.</Empty></Sheet>}
      {[...days].map(([date, list]) => (
        <section key={date} className="grid gap-x-6 gap-y-2 sm:grid-cols-[7.5rem_1fr]">
          <h2 className="pt-3 font-sans text-[0.9375rem] font-semibold tracking-normal text-muted">{date}</h2>
          <Sheet>
            <ul className="divide-y">
              {list.map((s) => {
                const Icon = SOURCE_KINDS[s.kind].icon
                const own = files.filter((f) => f.source_id === s.id)
                return (
                  <li key={s.id}>
                    <button type="button" onClick={() => navigate(`/p/${project.id}/sources/${s.id}`)} className="grid w-full grid-cols-[auto_1fr_auto] items-start gap-3 px-4 py-3 text-left hover:bg-canvas/60">
                      <Icon className="mt-0.5 size-5 text-muted" aria-hidden />
                      <span className="min-w-0"><span className="block font-semibold">{s.title}</span>{s.body && <span className="line-clamp-2 text-[0.9375rem] text-muted">{s.body}</span>}
                        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted"><Person id={s.contributor_id} withName />{own.length > 0 && <span>{plural(own.length, 'file')}</span>}{s.section && <span>{MEMORY_CATEGORIES[s.section]}</span>}</span></span>
                      <SourceStatus status={s.status} />
                    </button>
                  </li>
                )
              })}
            </ul>
          </Sheet>
        </section>
      ))}
      {sourceId && <SourceDialog id={sourceId} onClose={() => navigate(`/p/${project.id}/sources`)} />}
    </div>
  )
}
