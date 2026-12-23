import { useState } from 'react'
import { Badge, Button, cx, Empty, Loading, PageHeader, Sheet } from '../components/ui'
import { useLinks, useMemory, useNames, useProject } from '../data/project'
import type { MemoryEntry } from '../data/types'
import { MEMORY_STATUSES } from '../features/records'
import { SourceChips } from '../features/sources'
import { day } from '../lib/format'
import { EntryDialog, EntryView } from './Memory'

export function DecisionsPage() {
  const { canEditMemory } = useProject()
  const { data: memory } = useMemory()
  const { data: links = [] } = useLinks()
  const nameOf = useNames()
  const [dialog, setDialog] = useState<{ replace?: MemoryEntry } | null>(null)
  const [opened, setOpened] = useState<string>()
  if (!memory) return <Loading />
  const decisions = memory.filter((m) => m.category === 'decision').sort((a, b) => (b.decided_on ?? '').localeCompare(a.decided_on ?? '') || b.created_at.localeCompare(a.created_at))
  const entry = memory.find((m) => m.id === opened)
  return (
    <>
      <PageHeader title="Decisions" actions={<Button onClick={() => setDialog({})}>{canEditMemory ? 'Record a decision' : 'Suggest a decision'}</Button>}>
        What was decided, when, and what it replaced. Replaced decisions stay visible.
      </PageHeader>
      <Sheet className="max-w-4xl">
        {!decisions.length && <Empty title="No decisions recorded">Approved decisions from your discussions appear here in order.</Empty>}
        <ol className="divide-y">
          {decisions.map((d) => {
            const by = memory.find((m) => m.supersedes_id === d.id)
            const ids = links.filter((l) => l.memory_entry_id === d.id).map((l) => l.source_id)
            return (
              <li key={d.id} id={d.id} className="grid scroll-mt-20 gap-x-6 gap-y-1 px-5 py-4 target:bg-marker-soft sm:grid-cols-[7rem_1fr_auto]">
                <time className="text-muted">{day(d.decided_on)}</time>
                <div className="min-w-0 space-y-1">
                  <button type="button" className="text-left hover:text-pen" onClick={() => setOpened(d.id)}><span className={cx('text-[1.0625rem] font-semibold', d.status === 'superseded' && 'line-through decoration-ink/40')}>{d.title}</span></button>
                  {d.body && <p className="prose-plain max-w-[70ch]">{d.body}</p>}
                  {by && <p className="text-muted">Replaced on {day(by.decided_on)} by <a href={`#${by.id}`} className="font-semibold text-pen">{by.title}</a></p>}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">{d.status !== 'active' && <Badge>{MEMORY_STATUSES[d.status]}</Badge>}<span>Recorded by {nameOf(d.created_by)}</span><SourceChips ids={ids} /></div>
                </div>
                {d.status === 'active' && <Button small look="quiet" className="max-sm:justify-self-start" onClick={() => setDialog({ replace: d })}>Replace</Button>}
              </li>
            )
          })}
        </ol>
      </Sheet>
      {dialog && <EntryDialog supersedes={dialog.replace} onClose={() => setDialog(null)} />}
      {entry && <EntryView entry={entry} onClose={() => setOpened(undefined)} />}
    </>
  )
}
