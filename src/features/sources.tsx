// Everything about a source record: its label, the links that point to it, and its detail view.

import { FileText, Image, Link2, MessageSquareText, Paperclip, StickyNote } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { MEMORY_CATEGORIES } from '../../shared/domain'
import { Badge, Button, Confirm, Dialog, Loading, Menu, Notice, Select, Textarea } from '../components/ui'
import { deleteRow, readImageWithAi, useAction } from '../data/actions'
import { useFiles, useFileText, useLinks, useMemory, useProject, useRoadmap, useSources, useTasks } from '../data/project'
import type { ProjectFile, Source, SourceKind } from '../data/types'
import { isImage, isPdf, isText, openPdf, renderPdfPage, toModelImage, type Method } from '../lib/extract'
import { moment, size } from '../lib/format'
import { AppError, db, run } from '../lib/supabase'
import { downloadFile, saveAs, saveExtraction } from '../lib/upload'
import { Person } from './people'

export const SOURCE_KINDS: Record<SourceKind, { label: string; icon: typeof FileText }> = {
  whatsapp: { label: 'Chat discussion', icon: MessageSquareText },
  text: { label: 'Note', icon: StickyNote },
  document: { label: 'Document', icon: FileText },
  image: { label: 'Image', icon: Image },
  link: { label: 'Link', icon: Link2 },
  file: { label: 'File', icon: Paperclip },
}
const STATUS = { stored: null, processing: <Badge tone="marker">AI is reading</Badge>, processed: <Badge tone="good">Processed</Badge>, failed: <Badge tone="late">AI failed</Badge> }
export const SourceStatus = ({ status }: { status: Source['status'] }) => STATUS[status]

/** "Why does this exist?" — links to the originals behind a record. */
export function SourceChips({ ids }: { ids: string[] }) {
  const { project } = useProject()
  const { data: sources = [] } = useSources()
  const found = sources.filter((s) => ids.includes(s.id))
  if (!found.length) return null
  return (
    <span className="inline-flex flex-wrap gap-x-3 gap-y-1">
      {found.map((s) => {
        const Icon = SOURCE_KINDS[s.kind].icon
        return (
          <Link key={s.id} to={`/p/${project.id}/sources/${s.id}`} className="inline-flex max-w-72 items-center gap-1.5 text-sm text-pen underline decoration-pen/30 underline-offset-3 hover:decoration-pen">
            <Icon className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{s.title}</span>
          </Link>
        )
      })}
    </span>
  )
}

export function SourceDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { project, isOwner } = useProject()
  const { data: sources, isPending } = useSources()
  const { data: files = [] } = useFiles()
  const [deleting, setDeleting] = useState(false)
  const source = sources?.find((s) => s.id === id)
  const own = files.filter((f) => f.source_id === id)

  const remove = useAction(async () => {
    if (own.length) {
      const { error } = await db.storage.from('project-files').remove(own.map((f) => f.storage_path))
      if (error) throw new AppError('The files could not be deleted, so nothing was removed.')
    }
    await deleteRow('sources', id)
    onClose()
  }, { done: 'Source deleted' })

  if (!source) return <Dialog open title="Source" onClose={onClose}>{isPending ? <Loading /> : <p>This source does not exist, or was deleted.</p>}</Dialog>
  return (
    <Dialog open wide title={source.title} onClose={onClose}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
          <span>{SOURCE_KINDS[source.kind].label}</span>
          <Person id={source.contributor_id} withName />
          <span>{moment(source.created_at)}</span>
          {source.section && <span>{MEMORY_CATEGORIES[source.section]}</span>}
          <SourceStatus status={source.status} />
          <span className="ml-auto flex items-center">
            <Link to={`/p/${project.id}/assistant?process=${source.id}`} className="font-semibold text-pen">{source.status === 'processed' ? 'Process again with AI' : 'Process with AI'}</Link>
            <Menu label="More" items={[{ label: 'Delete source', danger: true, hidden: !isOwner, onSelect: () => setDeleting(true) }]} />
          </span>
        </div>
        {source.description && <p className="prose-plain">{source.description}</p>}
        {source.url && <p className="[overflow-wrap:anywhere]"><a href={source.url} target="_blank" rel="noopener noreferrer" className="text-pen underline">{source.url}</a></p>}
        {source.body && <div className="prose-plain max-h-96 overflow-y-auto rounded-lg border bg-canvas/60 p-4">{source.body}</div>}
        {own.map((f) => <FileView key={f.id} file={f} />)}
        <LinkedRecords source={source.id} />
      </div>
      {deleting && (
        <Confirm title="Delete this source?" action="Delete source" busy={remove.busy} onClose={() => setDeleting(false)} onConfirm={() => remove.start()}>
          <p>The original text and {own.length} attached {own.length === 1 ? 'file' : 'files'} are removed for everyone. Entries that cite this source stay, but lose the link to it.</p>
          <p>This cannot be undone.</p>
        </Confirm>
      )}
    </Dialog>
  )
}

function LinkedRecords({ source }: { source: string }) {
  const { project, me, isOwner } = useProject()
  const { data: links = [] } = useLinks()
  const { data: memory = [] } = useMemory()
  const { data: tasks = [] } = useTasks()
  const { data: roadmap } = useRoadmap()
  const milestones = roadmap?.milestones ?? []
  const own = links.filter((l) => l.source_id === source)
  const add = useAction(async (choice: string) => {
    const [column, id] = choice.split(':')
    await run(db.from('source_links').insert({ project_id: project.id, source_id: source, [column]: id }).select('id'))
  }, { done: 'Linked' })
  const remove = useAction(async (id: string) => void (await run(db.from('source_links').delete().eq('id', id).select('id'))))

  const groups = [
    { column: 'memory_entry_id', label: 'Memory', page: 'memory', items: memory.filter((m) => m.status !== 'archived') },
    { column: 'milestone_id', label: 'Milestones', page: 'roadmap', items: milestones },
    { column: 'task_id', label: 'Tasks', page: 'tasks', items: tasks },
  ] as const
  const linked = own.flatMap((l) => groups.flatMap((g) => {
    const record = g.items.find((i) => i.id === l[g.column])
    return record ? [{ link: l, group: g, record }] : []
  }))
  return (
    <section>
      <h3 className="mb-2 text-lg">Used in</h3>
      {linked.length === 0 && <p className="mb-2 text-muted">Nothing cites this source yet.</p>}
      <ul className="mb-3 divide-y">
        {linked.map(({ link, group, record }) => (
          <li key={link.id} className="flex items-center gap-3 py-1.5">
            <span className="w-24 shrink-0 text-sm text-muted">{group.label}</span>
            <Link to={`/p/${project.id}/${group.page}?open=${record.id}`} className="min-w-0 grow font-semibold hover:text-pen">{record.title}</Link>
            {(isOwner || link.created_by === me.id) && <Button small look="quiet" onClick={() => remove.start(link.id)}>Unlink</Button>}
          </li>
        ))}
      </ul>
      <Select aria-label="Link this source to a record" className="sm:max-w-sm" value="" disabled={add.busy} onChange={(e) => e.target.value && add.start(e.target.value)}>
        <option value="">Link to a memory entry, milestone or task</option>
        {groups.map((g) => (
          <optgroup key={g.column} label={g.label}>
            {g.items.filter((i) => !own.some((l) => l[g.column] === i.id)).map((i) => <option key={i.id} value={`${g.column}:${i.id}`}>{i.title}</option>)}
          </optgroup>
        ))}
      </Select>
    </section>
  )
}

export function FileView({ file }: { file: ProjectFile }) {
  const download = useAction(async () => saveAs(await downloadFile(file.storage_path), file.name))
  return (
    <section className="rounded-xl border">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2.5">
        <span className="min-w-0 grow font-semibold [overflow-wrap:anywhere]">{file.name}</span>
        <span className="text-sm text-muted">{size(file.size_bytes)}</span>
        <Button small busy={download.busy} onClick={() => download.start()}>Download</Button>
      </div>
      <Preview file={file} />
      <ExtractedText file={file} />
    </section>
  )
}

function Preview({ file }: { file: ProjectFile }) {
  const [view, setView] = useState<{ image?: string; pages?: string[]; error?: string }>()
  const kind = isImage(file) ? 'image' : isPdf(file) ? 'pdf' : null
  useEffect(() => {
    if (!kind) return
    let url: string | undefined
    let stopped = false
    void (async () => {
      try {
        const blob = await downloadFile(file.storage_path)
        if (kind === 'image') {
          url = URL.createObjectURL(blob)
          if (!stopped) setView({ image: url })
          return
        }
        const pdf = await openPdf(await blob.arrayBuffer())
        const pages: string[] = []
        for (let n = 1; n <= Math.min(pdf.numPages, 15) && !stopped; n++) {
          pages.push((await renderPdfPage(pdf, n, 1100)).toDataURL('image/jpeg', 0.85))
          setView({ pages: [...pages] })
        }
      } catch (error) {
        if (!stopped) setView({ error: (error as Error).message })
      }
    })()
    return () => {
      stopped = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [file.storage_path, kind])

  if (!kind) return isText(file) ? null : <p className="px-4 pt-3 text-sm text-muted">No preview for this file type. Download it to open it.</p>
  if (view?.error) return <p className="p-4 text-sm text-late">{view.error}</p>
  if (!view) return <Loading label="Loading the preview" />
  return (
    <div className="max-h-[32rem] space-y-3 overflow-y-auto bg-ink/8 p-3">
      {view.image && <img src={view.image} alt={`Preview of ${file.name}`} className="mx-auto max-w-full rounded" />}
      {view.pages?.map((p, i) => <img key={i} src={p} alt={`Page ${i + 1} of ${file.name}`} className="mx-auto w-full max-w-3xl rounded bg-paper" />)}
    </div>
  )
}

const METHOD = { none: '', text: 'plain text', pdf: 'PDF text', docx: 'Word document', ocr: 'text recognition in the browser', vision: 'AI image reading' } satisfies Record<Method, string>

function ExtractedText({ file }: { file: ProjectFile }) {
  const { project, me, isOwner } = useProject()
  const { data: text } = useFileText(file.id)
  const [draft, setDraft] = useState<{ text: string; method: Method }>()
  const editable = isOwner || file.uploaded_by === me.id
  const save = useAction(async ({ text, method }: { text: string; method: Method }) => {
    await saveExtraction(file.id, { text, method, status: text.trim() ? 'done' : 'failed' })
    setDraft(undefined)
  }, { done: 'Text saved' })
  const read = useAction(async () => {
    const answer = await readImageWithAi(project.id, await toModelImage(await downloadFile(file.storage_path)))
    setDraft({ text: answer.text, method: 'vision' })
  })
  if (file.extraction_status === 'unsupported') return null
  return (
    <details className="px-4 py-3" open={isText(file) || undefined}>
      <summary className="font-semibold">
        Text found in this file <span className="text-sm font-normal text-muted">{text ? METHOD[file.extraction_method] : 'none'}</span>
      </summary>
      <div className="mt-3 space-y-3">
        {draft === undefined
          ? text && <pre className="prose-plain max-h-80 overflow-y-auto rounded-lg bg-canvas p-3 font-sans text-[0.9375rem]">{text}</pre>
          : <Textarea aria-label="Text found in this file" rows={10} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />}
        {read.busy && <Notice>The AI is reading this image.</Notice>}
        {editable && (
          <div className="flex flex-wrap gap-2">
            {draft === undefined
              ? <Button small onClick={() => setDraft({ text: text ?? '', method: file.extraction_method === 'none' ? 'text' : file.extraction_method })}>Correct the text</Button>
              : <><Button small look="primary" busy={save.busy} onClick={() => save.start(draft)}>Save text</Button><Button small onClick={() => setDraft(undefined)}>Cancel</Button></>}
            {isImage(file) && draft === undefined && <Button small busy={read.busy} onClick={() => read.start()}>Read with AI instead</Button>}
          </div>
        )}
      </div>
    </details>
  )
}
