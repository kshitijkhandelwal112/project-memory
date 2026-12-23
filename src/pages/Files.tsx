import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { Button, ButtonLink, Confirm, cx, Dialog, Empty, Field, Input, Loading, Menu, Notice, PageHeader, Select, Sheet } from '../components/ui'
import { deleteRow, insertRow, useAction } from '../data/actions'
import { useFiles, useFolders, useProject, useSources, useStorageUsage } from '../data/project'
import type { FileCategory, Folder, ProjectFile } from '../data/types'
import { Person } from '../features/people'
import { FileView } from '../features/sources'
import { categorise, extractText } from '../lib/extract'
import { day, size } from '../lib/format'
import { AppError, db, run } from '../lib/supabase'
import { downloadFile, saveAs, saveSource } from '../lib/upload'

const CATEGORIES: Record<FileCategory, string> = { screenshot: 'Chat screenshots', document: 'Documents', image: 'Images', data: 'Data', code: 'Code', archive: 'Archives', other: 'Other' }
type Open = { type: 'file' | 'delete'; file: ProjectFile } | { type: 'folder'; folder?: Folder } | { type: 'delete-folder'; folder: Folder } | null

export function FilesPage() {
  const { project, me, isOwner } = useProject()
  const { data: files } = useFiles()
  const { data: folders = [] } = useFolders()
  const { data: usage } = useStorageUsage()
  const [folder, setFolder] = useState<string | null>(null)
  const [category, setCategory] = useState('')
  const [text, setText] = useState('')
  const [open, setOpen] = useState<Open>(null)
  const [progress, setProgress] = useState<string>()
  const picker = useRef<HTMLInputElement>(null)

  const upload = useAction(async (list: File[]) => {
    try {
      // Each file becomes its own source record, so it can be cited on its own.
      for (const file of list) {
        const extraction = await extractText(file, (m) => setProgress(`${file.name}: ${m}`))
        const category = categorise(file, false)
        await saveSource({ projectId: project.id, kind: category === 'image' ? 'image' : category === 'document' ? 'document' : 'file', title: file.name, files: [{ file, category, extraction }], folderId: folder }, setProgress)
      }
    } finally {
      setProgress(undefined)
    }
  }, { done: 'Uploaded' })
  const move = useAction(async (file: ProjectFile, to: string | null) => void (await run(db.from('files').update({ folder_id: to }).eq('id', file.id).select('id'))))
  const remove = useAction(async (file: ProjectFile) => {
    const { error } = await db.storage.from('project-files').remove([file.storage_path])
    if (error) throw new AppError('The file could not be deleted.')
    await deleteRow('files', file.id)
    setOpen(null)
  }, { done: 'File deleted' })
  const removeFolder = useAction(async (f: Folder) => { await deleteRow('folders', f.id); setFolder(null); setOpen(null) }, { done: 'Folder deleted' })
  if (!files) return <Loading />

  const needle = text.trim().toLowerCase()
  const visible = files.filter((f) => (!folder || f.folder_id === folder) && (!category || f.category === category) && (!needle || `${f.name} ${f.description}`.toLowerCase().includes(needle)))
  const current = folders.find((f) => f.id === folder)
  const canEdit = (f: ProjectFile) => isOwner || f.uploaded_by === me.id
  return (
    <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) upload.start([...e.dataTransfer.files]) }}>
      <PageHeader title="Files" actions={<>
        <Button onClick={() => setOpen({ type: 'folder' })}>New folder</Button>
        <input ref={picker} type="file" multiple hidden onChange={(e) => { if (e.target.files?.length) upload.start([...e.target.files]); e.target.value = '' }} />
        <Button look="primary" busy={upload.busy} onClick={() => picker.current?.click()}>Upload files</Button>
      </>}>
        Private to this project. Up to 15 MB per file.{usage && ` ${size(usage.used)} of ${size(usage.limit)} used.`}
      </PageHeader>
      {progress && <div className="mb-4"><Notice>{progress}</Notice></div>}
      <div className="grid gap-x-8 gap-y-5 lg:grid-cols-[13rem_1fr]">
        <nav aria-label="Folders" className="flex gap-1 overflow-x-auto lg:block">
          {[{ id: null, name: 'All files' }, ...folders].map((f) => (
            <button key={f.id ?? 'all'} type="button" aria-pressed={folder === f.id} onClick={() => setFolder(f.id)} className="flex items-center gap-2 rounded-lg px-2 py-1 text-left whitespace-nowrap hover:bg-ink/6 lg:w-full">
              <span className="grow truncate">{folder === f.id ? <mark className="font-semibold">{f.name}</mark> : f.name}</span>
              <span className="text-sm text-muted">{f.id ? files.filter((x) => x.folder_id === f.id).length || '' : files.length || ''}</span>
            </button>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap gap-3">
            <Input type="search" aria-label="Find a file" placeholder="Find by name or description" className="min-w-48 grow basis-48" value={text} onChange={(e) => setText(e.target.value)} />
            <Select aria-label="Category" className="w-auto" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{Object.entries(CATEGORIES).map(([c, l]) => <option key={c} value={c}>{l}</option>)}</Select>
            {current && (isOwner || current.created_by === me.id) && <Menu label="Folder options" items={[{ label: 'Rename folder', onSelect: () => setOpen({ type: 'folder', folder: current }) }, { label: 'Delete folder', danger: true, onSelect: () => setOpen({ type: 'delete-folder', folder: current }) }]} />}
          </div>
          <Sheet>
            {!visible.length && <Empty title={files.length ? 'No files here' : 'No files yet'}>{files.length ? 'Choose another folder or category.' : 'Upload papers, slides, data or code. Drop files anywhere on this page. Text inside documents becomes searchable.'}</Empty>}
            <ul className="divide-y">
              {visible.map((f) => (
                <li key={f.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                  <button type="button" onClick={() => setOpen({ type: 'file', file: f })} className="min-w-0 grow text-left">
                    <span className="block truncate font-semibold hover:text-pen">{f.name}</span>
                    <span className="block truncate text-sm text-muted">{[CATEGORIES[f.category], size(f.size_bytes), day(f.created_at), f.description].filter(Boolean).join(', ')}</span>
                  </button>
                  <Person id={f.uploaded_by} />
                  <Menu label={`More for ${f.name}`} items={[
                    { label: 'Download', onSelect: () => void downloadFile(f.storage_path).then((b) => saveAs(b, f.name)) },
                    ...folders.filter((x) => x.id !== f.folder_id).map((x) => ({ label: `Move to ${x.name}`, hidden: !canEdit(f), onSelect: () => move.start(f, x.id) })),
                    { label: 'Take out of the folder', hidden: !f.folder_id || !canEdit(f), onSelect: () => move.start(f, null) },
                    { label: 'Delete file', danger: true, hidden: !isOwner, onSelect: () => setOpen({ type: 'delete', file: f }) },
                  ]} />
                </li>
              ))}
            </ul>
          </Sheet>
        </div>
      </div>
      {open?.type === 'file' && <FileDialog file={files.find((f) => f.id === open.file.id) ?? open.file} canEdit={canEdit(open.file)} onClose={() => setOpen(null)} />}
      {open?.type === 'folder' && <FolderDialog folder={open.folder} onClose={() => setOpen(null)} />}
      {open?.type === 'delete' && <Confirm title={`Delete “${open.file.name}”?`} action="Delete file" busy={remove.busy} onConfirm={() => remove.start(open.file)} onClose={() => setOpen(null)}><p>The original is removed for everyone, and entries based on it can no longer be checked against it. This cannot be undone.</p></Confirm>}
      {open?.type === 'delete-folder' && <Confirm title={`Delete the folder “${open.folder.name}”?`} action="Delete folder" busy={removeFolder.busy} onConfirm={() => removeFolder.start(open.folder)} onClose={() => setOpen(null)}><p>The files inside are kept and appear under “All files”.</p></Confirm>}
    </div>
  )
}

function FileDialog({ file, canEdit, onClose }: { file: ProjectFile; canEdit: boolean; onClose: () => void }) {
  const { project } = useProject()
  const { data: sources = [] } = useSources()
  const [form, setForm] = useState({ description: file.description, category: file.category })
  const save = useAction(async () => void (await run(db.from('files').update(form).eq('id', file.id).select('id'))), { done: 'Saved' })
  const source = sources.find((s) => s.id === file.source_id)
  const changed = form.description !== file.description || form.category !== file.category
  return (
    <Dialog open wide title={file.name} onClose={onClose}>
      <div className="space-y-5">
        {source && <p className="text-muted">Submitted as <Link to={`/p/${project.id}/sources/${source.id}`} className="font-semibold text-pen">{source.title}</Link>. Link it to tasks, milestones and memory there.</p>}
        {canEdit && (
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_12rem_auto]">
            <Field label="Description">{(id) => <Input id={id} maxLength={1000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />}</Field>
            <Field label="Category">{(id) => <Select id={id} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as FileCategory })}>{Object.entries(CATEGORIES).map(([c, l]) => <option key={c} value={c}>{l}</option>)}</Select>}</Field>
            <Button look="primary" disabled={!changed} busy={save.busy} onClick={() => save.start()}>Save</Button>
          </div>
        )}
        <FileView file={file} />
        {file.extraction_status === 'done' && <ButtonLink to={`/p/${project.id}/assistant?process=${file.source_id}`}>Process with AI</ButtonLink>}
      </div>
    </Dialog>
  )
}

function FolderDialog({ folder, onClose }: { folder?: Folder; onClose: () => void }) {
  const { project } = useProject()
  const [name, setName] = useState(folder?.name ?? '')
  const save = useAction(async () => {
    if (folder) await run(db.from('folders').update({ name: name.trim() }).eq('id', folder.id).select('id'))
    else await insertRow('folders', { project_id: project.id, name: name.trim() })
    onClose()
  })
  return (
    <Dialog open title={folder ? 'Rename folder' : 'New folder'} onClose={onClose}>
      <form className={cx('space-y-5')} onSubmit={(e) => { e.preventDefault(); save.start() }}>
        <Field label="Name">{(id) => <Input id={id} required autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" look="primary" busy={save.busy}>{folder ? 'Rename' : 'Create folder'}</Button></div>
      </form>
    </Dialog>
  )
}
