// A backup is one ZIP: project.json with every record, the original files, and
// Markdown copies for reading. "Pack" and "unpack" do not touch the database, which
// makes them easy to test.

import JSZip from 'jszip'
import { z } from 'zod'
import { AppError } from '../data/store'
import { CATEGORIES, PRIORITIES, STAGES, TASK_STATUSES, type ProjectData } from '../data/types'
import { moment } from '../lib/format'
import { memoryMarkdown, roadmapMarkdown } from './markdown'

const FORMAT = 'project-memory-backup'
const VERSION = 2 // version 1 belongs to the full-stack prototype

// What a valid backup looks like. Restoring checks every record against this first.
const keys = <T extends object>(o: T) => z.enum(Object.keys(o) as [keyof T & string, ...(keyof T & string)[]])
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const row = { id: z.string().min(1), created_at: z.string(), updated_at: z.string() }
const ids = z.array(z.string())
const backupSchema = z.object({
  project: z.object({ ...row, name: z.string(), description: z.string(), context: z.string(), sample: z.boolean().optional() }),
  entries: z.array(z.object({ ...row, category: keys(CATEGORIES), title: z.string(), body: z.string(), date, source: z.string(), file_ids: ids, source_ids: ids, resolved: z.boolean() })),
  files: z.array(z.object({
    ...row, name: z.string(), type: z.string(), size: z.number(), description: z.string(), text: z.string(),
    path: z.string().optional(), sha256: z.string().optional(),
  })),
  phases: z.array(z.object({ ...row, title: z.string(), description: z.string(), position: z.number(), start_date: date.nullable(), end_date: date.nullable(), status: keys(STAGES) })),
  milestones: z.array(z.object({
    ...row, phase_id: z.string().nullable(), title: z.string(), description: z.string(), position: z.number(), start_date: date.nullable(), target_date: date.nullable(),
    status: keys(STAGES), progress: z.number().min(0).max(100), source_ids: ids,
  })),
  tasks: z.array(z.object({
    ...row, milestone_id: z.string().nullable(), title: z.string(), description: z.string(), due_date: date.nullable(), status: keys(TASK_STATUSES), priority: keys(PRIORITIES),
    completed_at: z.string().nullable(), source_ids: ids,
  })),
})

export const safeName = (name: string) => name.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}._\- ]+/gu, '').trim().replace(/\s+/g, '-').slice(-80) || 'file'

async function sha256(bytes: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const recordsJson = (data: ProjectData, exportedAt = new Date().toISOString()) => ({ format: FORMAT, version: VERSION, exported_at: exportedAt, ...data })

export async function pack(
  data: ProjectData, readBytes: (id: string) => Promise<ArrayBuffer | null>, onProgress: (message: string) => void = () => {}, exportedAt = new Date().toISOString(),
): Promise<{ zip: Blob; missing: string[] }> {
  const zip = new JSZip()
  const missing: string[] = []
  const files: (ProjectData['files'][number] & { path?: string; sha256?: string })[] = []
  for (const [i, file] of data.files.entries()) {
    onProgress(`Adding file ${i + 1} of ${data.files.length}`)
    const bytes = await readBytes(file.id)
    if (!bytes) {
      missing.push(file.name)
      files.push(file)
      continue
    }
    const path = `files/${String(i + 1).padStart(3, '0')}-${safeName(file.name)}` // the number keeps equal names apart
    zip.file(path, bytes, { compression: /\.(png|jpe?g|webp|gif|pdf|docx|pptx|xlsx|zip|mp4)$/i.test(file.name) ? 'STORE' : 'DEFLATE' })
    files.push({ ...file, path, sha256: await sha256(bytes) })
  }
  zip.file('project.json', JSON.stringify({ ...recordsJson(data, exportedAt), files }, null, 2), { compression: 'DEFLATE' })
  zip.file('memory.md', memoryMarkdown(data))
  zip.file('roadmap-and-tasks.md', roadmapMarkdown(data))
  zip.file('README.txt', `Backup of "${data.project.name}", made ${moment(exportedAt)} by Project Memory.

To restore it, open Project Memory and choose "Restore a backup". Keep this ZIP as it is.

project.json            every record, used when restoring
memory.md               the project memory, readable
roadmap-and-tasks.md    roadmap and tasks, readable
files/                  your original uploads
${missing.length ? `\nWARNING: the originals of these files were missing in the browser and are not in this backup: ${missing.join(', ')}\n` : ''}`)
  onProgress('Packing')
  return { zip: await zip.generateAsync({ type: 'blob' }), missing }
}

export interface Unpacked { data: ProjectData; bytes: Map<string, ArrayBuffer>; damaged: string[] }

/** Reads and checks a backup. All ids are replaced, so restoring can never overwrite a project that is still here. */
export async function unpack(file: Blob | ArrayBuffer): Promise<Unpacked> {
  const zip = await JSZip.loadAsync(file).catch(() => {
    throw new AppError('This is not a readable ZIP file. It may be damaged or only partly downloaded.')
  })
  const json = await zip.file('project.json')?.async('string')
  if (!json) throw new AppError('This ZIP is not a Project Memory backup: it has no project.json. If you unpacked and repacked it, choose the original ZIP.')
  let raw: { format?: unknown; version?: unknown; exported_at?: unknown }
  try {
    raw = JSON.parse(json)
  } catch {
    throw new AppError('The project.json in this backup is damaged and cannot be read.')
  }
  if (raw.format !== FORMAT) throw new AppError('This ZIP is not a Project Memory backup.')
  if (raw.version !== VERSION) {
    throw new AppError(raw.version === 1 ? 'This backup comes from the full-stack prototype, which used a different format. It cannot be restored here.' : 'This backup was made by a newer version of Project Memory. Update the app first.')
  }
  const parsed = backupSchema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new AppError(`This backup is damaged at ${issue.path.join('.')}. Nothing was restored.`)
  }
  const old = parsed.data

  const map = new Map<string, string>()
  const fresh = (id: string) => {
    if (!map.has(id)) map.set(id, crypto.randomUUID())
    return map.get(id)!
  }
  const project_id = fresh(old.project.id)
  const own = <T extends { id: string }>(r: T) => ({ ...r, id: fresh(r.id), project_id })
  // References are only kept if the record they point to is really in the backup.
  const link = (rows: { id: string }[]) => {
    const known = new Set(rows.map((r) => r.id))
    return { one: (id: string | null) => (id && known.has(id) ? fresh(id) : null), many: (list: string[]) => list.filter((id) => known.has(id)).map(fresh) }
  }
  const [entry, stored, phase, milestone] = [link(old.entries), link(old.files), link(old.phases), link(old.milestones)]

  const bytes = new Map<string, ArrayBuffer>()
  const damaged: string[] = []
  for (const f of old.files) {
    const content = f.path ? await zip.file(f.path)?.async('arraybuffer').catch(() => undefined) : undefined
    if (content && (!f.sha256 || (await sha256(content)) === f.sha256)) bytes.set(fresh(f.id), content)
    else damaged.push(f.name)
  }
  return {
    bytes, damaged,
    data: {
      project: { ...old.project, id: project_id, last_backup_at: !damaged.length && typeof raw.exported_at === 'string' ? raw.exported_at : null }, // you hold this ZIP, so it counts
      entries: old.entries.map((e) => ({ ...own(e), file_ids: stored.many(e.file_ids), source_ids: entry.many(e.source_ids) })),
      files: old.files.map(({ path: _path, sha256: _sum, ...f }) => own(f)),
      phases: old.phases.map(own),
      milestones: old.milestones.map((m) => ({ ...own(m), phase_id: phase.one(m.phase_id), source_ids: entry.many(m.source_ids) })),
      tasks: old.tasks.map((t) => ({ ...own(t), milestone_id: milestone.one(t.milestone_id), source_ids: entry.many(t.source_ids) })),
    },
  }
}
