import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Button, Confirm, Dialog, Empty, Field, Input, Menu, Notice, PageHeader, Select, Sheet } from '../components/ui'
import { deleteRecord, readFile, saveAs, saveRecord, uploadFiles } from '../data/actions'
import { useAction, useProject } from '../data/hooks'
import type { FileInfo } from '../data/types'
import { SourceChips } from '../features/entries'
import { FileView } from '../features/files'
import { isImage, isPdf } from '../lib/extract'
import { day, plural, size } from '../lib/format'

const TYPES = { image: 'Images', pdf: 'PDFs', other: 'Documents and other files' }
const typeOf = (f: FileInfo): keyof typeof TYPES => (isImage(f) ? 'image' : isPdf(f) ? 'pdf' : 'other')

export function FilesPage() {
  const data = useProject()
  const { project, files, entries } = data
  const [params, setParams] = useSearchParams()
  const [type, setType] = useState('')
  const [text, setText] = useState('')
  const [deleting, setDeleting] = useState<FileInfo>()
  const [progress, setProgress] = useState<string>()
  const picker = useRef<HTMLInputElement>(null)
  const upload = useAction((list: File[]) => uploadFiles(project.id, list, setProgress).finally(() => setProgress(undefined)), { done: 'Files stored' })
  const download = useAction(async (f: FileInfo) => saveAs(await readFile(f), f.name))
  const remove = useAction(async (f: FileInfo) => { await deleteRecord(data, 'files', f.id); setDeleting(undefined); setParams({}) }, { done: 'File deleted' })

  const needle = text.trim().toLowerCase()
  const visible = files.filter((f) => (!type || typeOf(f) === type) && (!needle || `${f.name} ${f.description}`.toLowerCase().includes(needle))).sort((a, b) => b.created_at.localeCompare(a.created_at))
  const usedBy = (f: FileInfo) => entries.filter((e) => e.file_ids.includes(f.id))
  const opened = files.find((f) => f.id === params.get('open'))
  return (
    <div className="min-h-[70vh]" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) upload.start([...e.dataTransfer.files]) }}>
      <PageHeader title="Files" actions={<>
        <input ref={picker} type="file" multiple hidden aria-label="Files to store" onChange={(e) => { if (e.target.files?.length) upload.start([...e.target.files]); e.target.value = '' }} />
        <Button look="primary" busy={upload.busy} onClick={() => picker.current?.click()}>Add files</Button>
      </>}>
        {files.length ? `${plural(files.length, 'original')} in this browser, ${size(files.reduce((sum, f) => sum + f.size, 0))}.` : 'Originals are kept unchanged in this browser.'}
      </PageHeader>
      {progress && <div className="mb-4"><Notice>{progress}</Notice></div>}
      {files.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-3">
          <Input type="search" aria-label="Find a file" placeholder="Find by name or description" className="min-w-48 flex-1" value={text} onChange={(e) => setText(e.target.value)} />
          <Select aria-label="Type" narrow value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{Object.entries(TYPES).map(([c, l]) => <option key={c} value={c}>{l}</option>)}</Select>
        </div>
      )}
      <Sheet>
        {!visible.length && <Empty title={files.length ? 'No files match' : 'No files yet'}>{files.length ? 'Try another name or type.' : 'Add screenshots, PDFs or documents, or drop them anywhere on this page. Text inside PDFs and documents becomes searchable.'}</Empty>}
        <ul className="divide-y">
          {visible.map((f) => (
            <li key={f.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
              <div className="min-w-0 grow">
                <button type="button" onClick={() => setParams({ open: f.id })} className="block max-w-full truncate text-left font-semibold hover:text-pen">{f.name}</button>
                <div className="flex flex-wrap gap-x-4 text-sm text-muted"><span>{size(f.size)}</span><span>{day(f.created_at)}</span>{f.description && <span>{f.description}</span>}<SourceChips ids={usedBy(f).map((e) => e.id)} /></div>
              </div>
              <Menu label={`More for ${f.name}`} items={[{ label: 'Download', onSelect: () => download.start(f) }, { label: 'Delete file', danger: true, onSelect: () => setDeleting(f) }]} />
            </li>
          ))}
        </ul>
      </Sheet>
      {opened && !deleting && <FileDialog key={opened.id} file={opened} onClose={() => setParams({})} onDelete={() => setDeleting(opened)} />}
      {deleting && (
        <Confirm title={`Delete “${deleting.name}”?`} action="Delete file" busy={remove.busy} onConfirm={() => remove.start(deleting)} onClose={() => setDeleting(undefined)}>
          <p>The original is removed from this browser for good.{usedBy(deleting).length > 0 && ` It is attached to: ${usedBy(deleting).map((e) => e.title).join(', ')}.`}</p>
        </Confirm>
      )}
    </div>
  )
}

function FileDialog({ file, onClose, onDelete }: { file: FileInfo; onClose: () => void; onDelete: () => void }) {
  const data = useProject()
  const [description, setDescription] = useState(file.description)
  const [target, setTarget] = useState('')
  const save = useAction(() => saveRecord(data, 'files', { description: description.trim() }, file), { done: 'Saved' })
  const attach = useAction(async () => {
    const entry = data.entries.find((e) => e.id === target)
    if (entry) await saveRecord(data, 'entries', { file_ids: [...entry.file_ids, file.id] }, entry)
    setTarget('')
  }, { done: 'Attached' })
  const attachedTo = data.entries.filter((e) => e.file_ids.includes(file.id))
  const free = data.entries.filter((e) => !e.file_ids.includes(file.id))
  return (
    <Dialog wide title={file.name} onClose={onClose}>
      <div className="space-y-5">
        <form className="grid items-end gap-3 sm:grid-cols-[1fr_auto]" onSubmit={(e) => { e.preventDefault(); save.start() }}>
          <Field label="Description">{(id) => <Input id={id} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
          <Button type="submit" busy={save.busy} disabled={description.trim() === file.description}>Save</Button>
        </form>
        <div className="space-y-2">
          <p className="font-semibold">Belongs to</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">{attachedTo.length ? <SourceChips ids={attachedTo.map((e) => e.id)} /> : <span className="text-muted">No memory entry yet.</span>}</div>
          {free.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <Select narrow aria-label="Attach to an entry" className="max-w-80" value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Choose an entry</option>{free.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</Select>
              <Button disabled={!target} busy={attach.busy} onClick={() => attach.start()}>Attach</Button>
            </div>
          )}
        </div>
        <FileView file={file} />
        <Button look="danger" onClick={onDelete}>Delete file</Button>
      </div>
    </Dialog>
  )
}
