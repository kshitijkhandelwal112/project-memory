import { useState } from 'react'
import { useNavigate } from 'react-router'
import { recordsJson, safeName } from '../backup/backup'
import { memoryMarkdown, roadmapMarkdown } from '../backup/markdown'
import { Button, Dialog, Field, Input, PageHeader } from '../components/ui'
import { deleteProject, saveAs, saveProject } from '../data/actions'
import { useAction, useProject, useStored } from '../data/hooks'
import { BackupButton, BackupStatus } from '../features/backup'
import { size } from '../lib/format'
import { RestoreButton } from './Home'

export function SettingsPage() {
  const data = useProject()
  const { project } = data
  const [form, setForm] = useState({ name: project.name, description: project.description })
  const [deleting, setDeleting] = useState(false)
  const save = useAction(() => saveProject(project.id, { name: form.name.trim(), description: form.description.trim() }), { done: 'Saved' })
  const bind = (name: keyof typeof form) => ({ value: form[name], onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }) })
  const base = safeName(project.name)
  const text = (content: string, name: string, type = 'text/markdown') => saveAs(new Blob([content], { type: `${type};charset=utf-8` }), name)
  return (
    <>
      <PageHeader title="Backup and settings" />
      <div className="max-w-2xl space-y-12">
        <section className="space-y-4">
          <h2 className="text-xl">Backup</h2>
          <p>This project exists only in this browser, at this address. Clearing site data, removing the browser profile or losing the device deletes it. A backup ZIP holds every record and every original file, and brings the project back in any browser.</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><BackupButton /><RestoreButton /><span className="text-sm text-muted"><BackupStatus project={project} /></span></div>
          <p className="text-sm text-muted">Restoring always adds a separate project. It never replaces this one.</p>
        </section>
        <section className="space-y-3">
          <h2 className="text-xl">Other exports</h2>
          <p className="text-muted">For reading or for other tools. These do not include files and cannot be restored.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => text(memoryMarkdown(data), `${base}-memory.md`)}>Memory as Markdown</Button>
            <Button onClick={() => text(roadmapMarkdown(data), `${base}-roadmap-and-tasks.md`)}>Roadmap and tasks as Markdown</Button>
            <Button onClick={() => text(JSON.stringify(recordsJson(data), null, 2), `${base}.json`, 'application/json')}>Records as JSON</Button>
          </div>
        </section>
        <Storage />
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (form.name.trim()) save.start() }}>
          <h2 className="text-xl">Project</h2>
          <Field label="Name">{(id) => <Input id={id} required maxLength={120} {...bind('name')} />}</Field>
          <Field label="Short description">{(id) => <Input id={id} maxLength={300} {...bind('description')} />}</Field>
          <Button type="submit" look="primary" busy={save.busy}>Save</Button>
        </form>
        <section>
          <h2 className="text-xl">Delete project</h2>
          <p className="mt-1 mb-3 text-muted">Removes the project and its files from this browser. Backups you downloaded are not affected.</p>
          <Button look="danger" onClick={() => setDeleting(true)}>Delete project</Button>
        </section>
      </div>
      {deleting && <DeleteProject onClose={() => setDeleting(false)} />}
    </>
  )
}

function Storage() {
  const { data } = useStored(async () => ({ estimate: await navigator.storage?.estimate?.(), kept: await navigator.storage?.persisted?.() }), 'storage')
  const [answer, setAnswer] = useState<boolean>()
  const kept = answer ?? data?.kept
  return (
    <section className="space-y-3">
      <h2 className="text-xl">Storage in this browser</h2>
      {data?.estimate?.quota ? <p>All projects together use about {size(data.estimate.usage ?? 0)}. The browser allows up to about {size(data.estimate.quota)}.</p> : null}
      {kept
        ? <p className="text-muted">The browser has agreed not to remove this data when the disk gets full.</p>
        : <>
          <p className="text-muted">The browser may remove this data by itself if the disk gets very full.{answer === false && ' It has not agreed to protect the data. Browsers often agree later, once you have used the site more or bookmarked it. Until then, backups matter more.'}</p>
          {navigator.storage?.persist && <Button onClick={async () => setAnswer(await navigator.storage.persist())}>Ask the browser to keep it</Button>}
        </>}
    </section>
  )
}

function DeleteProject({ onClose }: { onClose: () => void }) {
  const { project } = useProject()
  const [name, setName] = useState('')
  const navigate = useNavigate()
  const remove = useAction(async () => { await deleteProject(project.id); navigate('/') }, { done: 'Project deleted' })
  return (
    <Dialog title={`Delete “${project.name}”?`} onClose={onClose}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); remove.start() }}>
        <p>All notes, tasks and original files of this project are deleted. Only a backup can bring them back. <span className="font-semibold"><BackupStatus project={project} /></span></p>
        <Field label="Type the project name to confirm">{(id) => <Input id={id} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Keep it</Button><Button type="submit" look="danger" busy={remove.busy} disabled={name.trim() !== project.name.trim()}>Delete project</Button></div>
      </form>
    </Dialog>
  )
}
