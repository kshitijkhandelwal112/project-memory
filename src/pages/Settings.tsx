import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button, Dialog, Field, Input, Notice, PageHeader } from '../components/ui'
import { updateVersioned, useAction } from '../data/actions'
import { useProject } from '../data/project'
import { buildZip, loadBackup, memoryMarkdown, roadmapMarkdown, safeName, tasksCsv } from '../lib/export'
import { today } from '../lib/format'
import { AppError, call, db } from '../lib/supabase'
import { saveAs } from '../lib/upload'

export function SettingsPage() {
  const { project, isOwner } = useProject()
  const [form, setForm] = useState({ name: project.name, description: project.description, category: project.category })
  const [deleting, setDeleting] = useState(false)
  const save = useAction((patch: object) => updateVersioned('projects', project.id, project.version, patch), { done: 'Settings saved' })
  const bind = (name: keyof typeof form) => ({ value: form[name], disabled: !isOwner, onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }) })
  return (
    <>
      <PageHeader title="Settings">{!isOwner && 'Only the owner can change these.'}</PageHeader>
      <div className="max-w-2xl space-y-12">
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.start(form) }}>
          <h2 className="text-xl">Project</h2>
          <Field label="Name">{(id) => <Input id={id} required maxLength={120} {...bind('name')} />}</Field>
          <Field label="Short description">{(id) => <Input id={id} maxLength={500} {...bind('description')} />}</Field>
          <Field label="Category">{(id) => <Input id={id} maxLength={60} {...bind('category')} />}</Field>
          {isOwner && <Button type="submit" look="primary" busy={save.busy}>Save</Button>}
        </form>
        <section className="space-y-3">
          <h2 className="text-xl">What members may change directly</h2>
          <p className="text-muted">Members can always add material, work on tasks and send suggestions.</p>
          <Permission label="Roadmap" hint="Add, move and complete phases and milestones" checked={project.members_can_edit_roadmap} disabled={!isOwner || save.busy} onChange={(on) => save.start({ members_can_edit_roadmap: on })} />
          <Permission label="Approved memory" hint="Edit entries without your review" checked={project.members_can_edit_memory} disabled={!isOwner || save.busy} onChange={(on) => save.start({ members_can_edit_memory: on })} />
        </section>
        <Export />
        {isOwner && (
          <section>
            <h2 className="text-xl">Delete project</h2>
            <p className="mt-1 mb-3 text-muted">Removes the project, its files and its history for everyone.</p>
            <Button look="danger" onClick={() => setDeleting(true)}>Delete project</Button>
          </section>
        )}
      </div>
      {deleting && <DeleteProject onClose={() => setDeleting(false)} />}
    </>
  )
}

const Permission = ({ label, hint, checked, disabled, onChange }: { label: string; hint: string; checked: boolean; disabled: boolean; onChange: (on: boolean) => void }) => (
  <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 size-4 accent-pen" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span><span className="font-semibold">{label}</span><span className="block text-muted">{hint}</span></span></label>
)

function Export() {
  const { project, isOwner } = useProject()
  const [progress, setProgress] = useState<string>()
  const base = safeName(project.name)
  const full = useAction(async () => {
    setProgress(undefined)
    saveAs(await buildZip(project, setProgress), `${base}-backup-${today()}.zip`)
    setProgress((p) => (p === 'Packing' ? 'Backup downloaded.' : p))
  })
  const part = useAction(async (kind: 'memory.md' | 'roadmap.md' | 'tasks.csv' | 'json') => {
    const backup = await loadBackup(project)
    const text = { 'memory.md': () => memoryMarkdown(backup), 'roadmap.md': () => roadmapMarkdown(backup), 'tasks.csv': () => tasksCsv(backup), json: () => JSON.stringify(backup, null, 2) }[kind]()
    saveAs(new Blob([text], { type: 'text/plain;charset=utf-8' }), kind === 'json' ? `${base}.json` : `${base}-${kind}`)
  })
  return (
    <section className="space-y-3">
      <h2 className="text-xl">Export</h2>
      <p className="text-muted">
        The working copy lives on this site's shared hosting. A backup on your own disk is the copy only you control. <Link to="/privacy" className="text-pen underline underline-offset-3">Where data is kept</Link>
      </p>
      <div className="flex flex-wrap gap-2">
        {isOwner && <Button look="primary" busy={full.busy} onClick={() => full.start()}>Download full backup (ZIP)</Button>}
        <Button disabled={part.busy} onClick={() => part.start('memory.md')}>Memory as Markdown</Button>
        <Button disabled={part.busy} onClick={() => part.start('roadmap.md')}>Roadmap and tasks as Markdown</Button>
        <Button disabled={part.busy} onClick={() => part.start('tasks.csv')}>Tasks as CSV</Button>
        <Button disabled={part.busy} onClick={() => part.start('json')}>All records as JSON</Button>
      </div>
      {progress && <Notice>{progress}</Notice>}
      {!isOwner && <p className="text-sm text-muted">The full backup with original files is available to the owner.</p>}
    </section>
  )
}

function DeleteProject({ onClose }: { onClose: () => void }) {
  const { project } = useProject()
  const [name, setName] = useState('')
  const navigate = useNavigate()
  const client = useQueryClient()
  const remove = useAction(async () => {
    // Files first: the database refuses to delete a project whose files are still stored.
    for (;;) {
      const { data, error } = await db.storage.from('project-files').list(project.id, { limit: 100 })
      if (error) throw new AppError('The files could not be listed, so nothing was deleted.')
      if (!data.length) break
      const { data: gone, error: failed } = await db.storage.from('project-files').remove(data.map((f) => `${project.id}/${f.name}`))
      if (failed || !gone.length) throw new AppError('Some files could not be deleted. The project was kept; try again.')
    }
    await call('delete_project', { p_project: project.id, p_confirm_name: name })
    navigate('/')
    await client.invalidateQueries({ queryKey: ['my-projects'] })
  }, { done: 'Project deleted' })
  return (
    <Dialog open title={`Delete “${project.name}”?`} onClose={onClose}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); remove.start() }}>
        <p className="text-muted">Everything is deleted for all members, including original files. There is no undo and no copy on the server. Download a backup first if you may need it.</p>
        <Field label="Type the project name to confirm">{(id) => <Input id={id} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Keep it</Button><Button type="submit" look="danger" busy={remove.busy} disabled={name.trim() !== project.name.trim()}>Delete project</Button></div>
      </form>
    </Dialog>
  )
}
