// Everything the app writes, in terms the pages understand.

import { extractText } from '../lib/extract'
import { size, today } from '../lib/format'
import { AppError, getStore, type Change } from './store'
import type { Entry, FileInfo, Milestone, Phase, Project, ProjectData, Table, Tables, Task } from './types'

const now = () => new Date().toISOString()
export const newId = () => crypto.randomUUID()

// ------------------------------------------------------------------------ projects ---
export async function createProject(values: Pick<Project, 'name' | 'description' | 'context'>): Promise<string> {
  const project: Project = { id: newId(), ...values, created_at: now(), updated_at: now(), last_backup_at: null }
  await (await getStore()).addProject({ project, entries: [], files: [], phases: [], milestones: [], tasks: [] }, new Map())
  askToKeepData()
  return project.id
}
export const saveProject = async (id: string, values: Partial<Project>) => (await getStore()).updateProject(id, { ...values, updated_at: now() })
/** Only notes that a backup exists; this is not a change to the project. */
export const markBackedUp = async (id: string, at: string) => (await getStore()).updateProject(id, { last_backup_at: at })
export const deleteProject = async (id: string) => (await getStore()).deleteProject(id)

/** Browsers may clear site data when the disk is nearly full. This asks them not to. */
export function askToKeepData() {
  void navigator.storage?.persist?.().catch(() => {})
}

// ------------------------------------------------------------------------- records ---
/** Fills in what every record needs, and keeps status and progress consistent. */
export function build<T extends Table>(table: T, projectId: string, values: Partial<Tables[T]>, old?: Tables[T]): Tables[T] {
  const defaults: { [K in Table]: Omit<Tables[K], 'id' | 'project_id' | 'created_at' | 'updated_at'> } = {
    entries: { category: 'discussion', title: '', body: '', date: today(), source: '', file_ids: [], source_ids: [], resolved: false },
    files: { name: '', type: '', size: 0, description: '', text: '' },
    phases: { title: '', description: '', position: 0, start_date: null, end_date: null, status: 'upcoming' },
    milestones: { phase_id: null, title: '', description: '', position: 0, start_date: null, target_date: null, status: 'upcoming', progress: 0, source_ids: [] },
    tasks: { milestone_id: null, title: '', description: '', due_date: null, status: 'not_started', priority: 'medium', completed_at: null, source_ids: [] },
  }
  const given = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)) // an untouched form field must not replace a default
  const row = { id: newId(), created_at: now(), ...defaults[table], ...old, ...given, project_id: projectId, updated_at: now() } as Tables[T]
  if (table === 'entries') (row as Entry).date ||= today()
  if (table === 'milestones') {
    const m = row as Milestone
    if (m.status === 'completed') m.progress = 100
  }
  if (table === 'tasks') {
    const t = row as Task
    t.completed_at = t.status === 'completed' ? ((old as Task | undefined)?.completed_at ?? now()) : null
  }
  return row
}
const put = <T extends Table>(table: T, row: Tables[T]) => ({ put: table, row }) as Change

export async function commit(projectId: string, changes: Change[], projectValues?: Partial<Project>) {
  await (await getStore()).commit(projectId, changes, projectValues)
}

/** Creates a record, or saves changes to an existing one. */
export async function saveRecord<T extends Table>(data: ProjectData, table: T, values: Partial<Tables[T]>, old?: Tables[T]): Promise<string> {
  const row = build(table, data.project.id, values, old)
  if (!old && 'position' in row) row.position = nextPosition(data[table] as (Phase | Milestone)[])
  await commit(data.project.id, [put(table, row)])
  return row.id
}
export const nextPosition = (rows: { position: number }[]) => Math.max(0, ...rows.map((r) => r.position)) + 1

/** Deletes a record and removes every reference to it, so nothing points at a gap. */
export async function deleteRecord(data: ProjectData, table: Table, id: string) {
  const changes: Change[] = [{ delete: table, id }]
  const without = (ids: string[]) => ids.filter((x) => x !== id)
  if (table === 'entries') {
    for (const t of ['entries', 'milestones', 'tasks'] as const) {
      for (const row of data[t]) if (row.id !== id && row.source_ids.includes(id)) changes.push(put(t, { ...row, source_ids: without(row.source_ids) }))
    }
  }
  if (table === 'files') for (const e of data.entries) if (e.file_ids.includes(id)) changes.push(put('entries', { ...e, file_ids: without(e.file_ids) }))
  if (table === 'phases') for (const m of data.milestones) if (m.phase_id === id) changes.push(put('milestones', { ...m, phase_id: null }))
  if (table === 'milestones') for (const t of data.tasks) if (t.milestone_id === id) changes.push(put('tasks', { ...t, milestone_id: null }))
  await commit(data.project.id, changes)
}

export const reorderPhases = (projectId: string, phases: Phase[]) => commit(projectId, phases.map((p, i) => put('phases', { ...p, position: i + 1 })))
export const reorderMilestones = (projectId: string, milestones: Milestone[]) => commit(projectId, milestones.map((m, i) => put('milestones', { ...m, position: i + 1 })))

// --------------------------------------------------------------------------- files ---
export const MAX_FILE = 100 * 1024 * 1024

export interface NewFile { info: FileInfo; changes: Change[] }
/** Reads a file completely, original bytes first. Nothing is saved yet. */
export async function prepareFile(projectId: string, file: File, onProgress: (message: string) => void): Promise<NewFile> {
  if (file.size > MAX_FILE) throw new AppError(`“${file.name}” is ${size(file.size)}. Files can be up to ${size(MAX_FILE)}, because a backup has to fit into the browser's memory.`)
  onProgress(`Reading ${file.name}`)
  const bytes = await file.arrayBuffer().catch(() => {
    throw new AppError(`“${file.name}” could not be read. If it is a folder, add the files inside it instead.`)
  })
  // If no text can be found, the file is still kept: the original always comes first.
  const text = await extractText(file, (m) => onProgress(`${file.name}: ${m}`))
  const info = build('files', projectId, { name: file.name, type: file.type, size: bytes.byteLength, text })
  return { info, changes: [put('files', info), { putBytes: info.id, bytes }] }
}

/** Saves an entry together with its new files in one step: all of it, or none of it. */
export async function saveEntry(data: ProjectData, values: Partial<Entry>, newFiles: File[], onProgress: (message: string) => void, old?: Entry): Promise<string> {
  const prepared: NewFile[] = []
  for (const f of newFiles) prepared.push(await prepareFile(data.project.id, f, onProgress))
  onProgress('Saving')
  const entry = build('entries', data.project.id, { ...values, file_ids: [...(values.file_ids ?? old?.file_ids ?? []), ...prepared.map((p) => p.info.id)] }, old)
  await commit(data.project.id, [...prepared.flatMap((p) => p.changes), put('entries', entry)])
  if (newFiles.length) askToKeepData()
  return entry.id
}

export async function uploadFiles(projectId: string, files: File[], onProgress: (message: string) => void) {
  for (const f of files) await commit(projectId, (await prepareFile(projectId, f, onProgress)).changes)
  askToKeepData()
}

export async function readFile(file: FileInfo): Promise<Blob> {
  const bytes = await (await getStore()).readBytes(file.id)
  if (!bytes) throw new AppError(`The original of “${file.name}” is missing from this browser. Restore it from a backup.`)
  return new Blob([bytes], { type: file.type })
}

export function saveAs(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
