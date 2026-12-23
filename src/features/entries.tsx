// One memory entry: the links that point to it, its detail view, and the form.

import { NotebookText } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { Badge, Button, ButtonLink, Confirm, Dialog, Field, Input, Menu, Notice, Select, Textarea } from '../components/ui'
import { deleteRecord, saveEntry, saveRecord } from '../data/actions'
import { useAction, useProject } from '../data/hooks'
import { CATEGORIES, type Category, type Entry } from '../data/types'
import { day, plural, size } from '../lib/format'
import { FileView } from './files'
import { TaskDialog } from './tasks'

/** "Where does this come from?" Links to the entries behind a record. */
export function SourceChips({ ids }: { ids: string[] }) {
  const { project, entries } = useProject()
  return entries.filter((e) => ids.includes(e.id)).map((e) => (
    <Link key={e.id} to={`/p/${project.id}/memory?open=${e.id}`} className="inline-flex max-w-72 items-center gap-1.5 text-sm text-pen underline decoration-pen/30 underline-offset-3 hover:decoration-pen">
      <NotebookText className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{e.title}</span>
    </Link>
  ))
}

const isUrl = (text: string) => /^https?:\/\/\S+$/.test(text)
export const SourceText = ({ text }: { text: string }) =>
  isUrl(text) ? <a href={text} target="_blank" rel="noopener noreferrer" className="text-pen underline [overflow-wrap:anywhere]">{text}</a> : <span className="[overflow-wrap:anywhere]">{text}</span>

export function EntryView({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const data = useProject()
  const { project, files, entries, tasks, milestones } = data
  const [mode, setMode] = useState<'edit' | 'delete' | 'task'>()
  const resolve = useAction((resolved: boolean) => saveRecord(data, 'entries', { resolved }, entry))
  const remove = useAction(async () => { await deleteRecord(data, 'entries', entry.id); onClose() }, { done: 'Entry deleted' })
  const own = files.filter((f) => entry.file_ids.includes(f.id))
  const cites = (r: { source_ids: string[] }) => r.source_ids.includes(entry.id)
  const usedIn = [
    ...entries.filter(cites).map((r) => ({ label: 'Memory', to: `memory?open=${r.id}`, ...r })),
    ...milestones.filter(cites).map((r) => ({ label: 'Milestone', to: `roadmap?open=${r.id}`, ...r })),
    ...tasks.filter(cites).map((r) => ({ label: 'Task', to: `tasks?open=${r.id}`, ...r })),
  ]
  if (mode === 'edit') return <EntryDialog entry={entry} onClose={() => setMode(undefined)} />
  if (mode === 'task') return <TaskDialog initial={{ title: entry.title, source_ids: [entry.id] }} onClose={() => setMode(undefined)} />
  if (mode === 'delete') {
    return (
      <Confirm title={`Delete “${entry.title}”?`} action="Delete entry" busy={remove.busy} onConfirm={() => remove.start()} onClose={() => setMode(undefined)}>
        <p>The text is gone for good.{own.length > 0 && ` Its ${plural(own.length, 'file')} stay under Files.`}{usedIn.length > 0 && ` ${plural(usedIn.length, 'other record')} based on it will lose the link to it.`}</p>
      </Confirm>
    )
  }
  return (
    <Dialog wide title={entry.title} onClose={onClose}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
          <span>{CATEGORIES[entry.category]}</span><span>{day(entry.date)}</span>{entry.resolved && <Badge tone="good">Resolved</Badge>}
        </div>
        {entry.body && <p className="prose-plain max-w-[72ch]">{entry.body}</p>}
        {(entry.source || entry.source_ids.length > 0) && (
          <section><h3 className="mb-1 text-lg">Source</h3><div className="flex flex-wrap gap-x-4 gap-y-1">{entry.source && <SourceText text={entry.source} />}<SourceChips ids={entry.source_ids} /></div></section>
        )}
        {own.map((f) => <FileView key={f.id} file={f} />)}
        {usedIn.length > 0 && (
          <section>
            <h3 className="mb-1 text-lg">Used in</h3>
            <ul>{usedIn.map((r) => <li key={r.id} className="flex gap-3 py-0.5"><span className="w-20 shrink-0 text-muted">{r.label}</span><Link to={`/p/${project.id}/${r.to}`} className="font-semibold hover:text-pen">{r.title}</Link></li>)}</ul>
          </section>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button look="primary" onClick={() => setMode('edit')}>Edit</Button>
          {entry.category === 'question' && <Button busy={resolve.busy} onClick={() => resolve.start(!entry.resolved)}>{entry.resolved ? 'Open again' : 'Mark as resolved'}</Button>}
          <Button onClick={() => setMode('task')}>Make a task</Button>
          <ButtonLink to={`/p/${project.id}/claude?entry=${entry.id}`}>Ask Claude about this</ButtonLink>
          <Menu label="More" items={[{ label: 'Delete entry', danger: true, onSelect: () => setMode('delete') }]} />
        </div>
      </div>
    </Dialog>
  )
}

export function EntryDialog({ entry, category = 'discussion', onClose, onSaved }: { entry?: Entry; category?: Category; onClose: () => void; onSaved?: (id: string) => void }) {
  const data = useProject()
  const [form, setForm] = useState(() => entry
    ? { title: entry.title, category: entry.category, date: entry.date, body: entry.body, source: entry.source, file_ids: entry.file_ids }
    : { title: '', category, date: new Date().toLocaleDateString('en-CA'), body: '', source: '', file_ids: [] as string[] })
  const [added, setAdded] = useState<File[]>([])
  const [touched, setTouched] = useState(false)
  const [error, setError] = useState<string>()
  const [progress, setProgress] = useState<string>()
  const [leaving, setLeaving] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const set = (values: Partial<typeof form>) => { setForm((old) => ({ ...old, ...values })); setTouched(true) }
  const add = (files: Iterable<File>) => { setAdded((old) => [...old, ...files]); setTouched(true) }
  const save = useAction(async () => {
    try {
      const id = await saveEntry(data, { ...form, title: form.title.trim(), body: form.body.trim(), source: form.source.trim() }, added, setProgress, entry)
      onSaved?.(id)
      onClose()
    } finally {
      setProgress(undefined)
    }
  }, { done: 'Saved', inForm: true })
  const submit = () => {
    if (!form.title.trim()) return setError('Give it a title.')
    if (!form.date) return setError('Choose a date.')
    setError(undefined)
    save.run().catch((e: Error) => setError(e.message))
  }
  const attached = data.files.filter((f) => form.file_ids.includes(f.id))
  const others = data.files.filter((f) => !form.file_ids.includes(f.id))
  const bind = (name: 'title' | 'date' | 'body' | 'source') => ({ value: form[name], onChange: (e: { target: { value: string } }) => set({ [name]: e.target.value }) })
  return (
    <Dialog form wide title={entry ? 'Edit entry' : 'Add to memory'} onClose={() => (save.busy ? undefined : touched ? setLeaving(true) : onClose())}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); submit() }}
        onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); add(e.clipboardData.files) } }}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); add(e.dataTransfer.files) } }}>
        <Field label="Title">{(id) => <Input id={id} autoFocus={!entry} maxLength={200} {...bind('title')} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category">{(id) => <Select id={id} value={form.category} onChange={(e) => set({ category: e.target.value as Category })}>{Object.entries(CATEGORIES).map(([c, l]) => <option key={c} value={c}>{l}</option>)}</Select>}</Field>
          <Field label="Date">{(id) => <Input id={id} type="date" {...bind('date')} />}</Field>
        </div>
        <Field label="Text">{(id) => <Textarea id={id} rows={9} placeholder="Your summary, or the discussion itself" {...bind('body')} />}</Field>
        <Field label="Source" hint="Where it comes from: a link, a chat, a person, a book.">{(id) => <Input id={id} maxLength={1000} {...bind('source')} />}</Field>
        <div className="space-y-2">
          <p className="font-semibold">Files</p>
          {(attached.length > 0 || added.length > 0) && (
            <ul className="divide-y rounded-lg border">
              {attached.map((f) => <FileLine key={f.id} name={f.name} bytes={f.size} action="Detach" onRemove={() => set({ file_ids: form.file_ids.filter((x) => x !== f.id) })} />)}
              {added.map((f, i) => <FileLine key={`${f.name}${i}`} name={f.name} bytes={f.size} action="Remove" onRemove={() => setAdded(added.filter((_, x) => x !== i))} />)}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <input ref={picker} type="file" multiple hidden aria-label="Files for this entry" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = '' }} />
            <Button onClick={() => picker.current?.click()}>Add files</Button>
            {others.length > 0 && (
              <Select narrow aria-label="Attach a file that is already in the project" className="max-w-72" value="" onChange={(e) => set({ file_ids: [...form.file_ids, e.target.value] })}>
                <option value="">Attach a stored file</option>{others.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </Select>
            )}
          </div>
          <p className="text-sm text-muted">You can also drop files here or paste a screenshot.</p>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {progress && <Notice>{progress}</Notice>}
        <div className="flex justify-end gap-2"><Button disabled={save.busy} onClick={() => (touched ? setLeaving(true) : onClose())}>Cancel</Button><Button type="submit" look="primary" busy={save.busy}>Save</Button></div>
      </form>
      {leaving && <Confirm title="Leave without saving?" action="Discard" keep="Go on writing" onConfirm={onClose} onClose={() => setLeaving(false)}><p>What you wrote and the files you added here are not saved yet.</p></Confirm>}
    </Dialog>
  )
}

const FileLine = ({ name, bytes, action, onRemove }: { name: string; bytes: number; action: string; onRemove: () => void }) => (
  <li className="flex items-center gap-3 px-3 py-1.5"><span className="min-w-0 grow truncate">{name}</span><span className="text-sm text-muted">{size(bytes)}</span><Button small look="quiet" aria-label={`${action} ${name}`} onClick={onRemove}>{action}</Button></li>
)
