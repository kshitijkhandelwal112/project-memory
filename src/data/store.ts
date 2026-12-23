// The only thing the rest of the app knows about storage.
// Today there is one implementation, IndexedDB in this browser. A future version
// with a server would implement the same interface and leave the pages alone.

import { openIndexedDbStore } from './indexeddb'
import type { Project, ProjectData, Table, Tables } from './types'

export type Change =
  | { [T in Table]: { put: T; row: Tables[T] } }[Table]
  | { delete: Table; id: string }
  | { putBytes: string; bytes: ArrayBuffer }

export interface Store {
  listProjects(): Promise<Project[]>
  loadProject(id: string): Promise<ProjectData | null>
  /** Changes some fields of the project's own record. */
  updateProject(id: string, values: Partial<Project>): Promise<void>
  /** All changes are saved together, or none of them. Also moves the project's updated_at. */
  commit(projectId: string, changes: Change[], projectValues?: Partial<Project>): Promise<void>
  /** A complete new project at once: an empty one, or one restored from a backup. */
  addProject(data: ProjectData, bytes: Map<string, ArrayBuffer>): Promise<void>
  deleteProject(id: string): Promise<void>
  readBytes(fileId: string): Promise<ArrayBuffer | null>
  /** Calls back when anything changed, in this tab or another one. */
  subscribe(listener: () => void): () => void
}

/** An error whose message is meant to be read by the person using the app. */
export class AppError extends Error {}

let opening: Promise<Store> | undefined
export function getStore(): Promise<Store> {
  opening ??= openIndexedDbStore().catch((error) => {
    opening = undefined // allow another try
    throw error
  })
  return opening
}
