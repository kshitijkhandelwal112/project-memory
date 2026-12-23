import type { MemoryCategory } from '../../shared/domain'
import { insertRow } from '../data/actions'
import type { FileCategory, SourceKind } from '../data/types'
import type { Extraction } from './extract'
import { AppError, call, db, run } from './supabase'

export const MAX_FILE = 15 * 1024 * 1024

export interface UploadItem { file: File; category: FileCategory; extraction: Extraction }
export interface NewSource {
  projectId: string; kind: SourceKind; title: string; body?: string; description?: string; url?: string; section?: MemoryCategory | null
  files?: UploadItem[]; folderId?: string | null
}

/**
 * Saves one submission: a source record, then each of its files.
 * Per file: 1. announce it (the database checks the quota and fixes the path)
 *           2. send the bytes to private storage
 *           3. confirm (the database checks they arrived)
 */
export async function saveSource(input: NewSource, onProgress: (message: string) => void = () => {}): Promise<string> {
  const { projectId, files = [] } = input
  const tooBig = files.find((f) => f.file.size > MAX_FILE)
  if (tooBig) throw new AppError(`"${tooBig.file.name}" is larger than 15 MB. Compress or split it, or save a link to it instead.`)

  const source = await insertRow('sources', {
    project_id: projectId, kind: input.kind, title: input.title.trim().slice(0, 200) || 'Untitled', body: (input.body ?? '').slice(0, 200_000),
    description: input.description ?? '', url: input.url || null, section: input.section ?? null,
  })
  for (const [i, { file, category, extraction }] of files.entries()) {
    onProgress(`Uploading ${files.length > 1 ? `${i + 1} of ${files.length}` : file.name}`)
    const id = crypto.randomUUID()
    const row = {
      id, project_id: projectId, source_id: source, folder_id: input.folderId ?? null, name: file.name.slice(0, 200),
      mime_type: file.type || 'application/octet-stream', size_bytes: file.size, category,
    }
    await run(db.from('files').insert(row).select('id'))
    const { error } = await db.storage.from('project-files').upload(`${projectId}/${id}`, file, { contentType: row.mime_type })
    if (error) {
      await db.from('files').delete().eq('id', id)
      throw new AppError(`"${file.name}" could not be uploaded: ${error.message}`)
    }
    await call('finish_upload', { p_file: id })
    await saveExtraction(id, extraction)
  }
  return source
}

export async function saveExtraction(fileId: string, { text, method, status }: Extraction) {
  await run(db.from('files').update({ extracted_text: text, extraction_method: method, extraction_status: status }).eq('id', fileId).select('id'))
}

export async function downloadFile(path: string): Promise<Blob> {
  const { data, error } = await db.storage.from('project-files').download(path)
  if (error) throw new AppError('This file could not be loaded.')
  return data
}

export function saveAs(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}
