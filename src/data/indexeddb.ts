// Stores everything in IndexedDB, the browser's built-in database.
//
// Two rules matter here:
//  * Related changes go into ONE transaction, so a full disk or a closed tab can
//    never leave half of them behind.
//  * A write counts as saved only when the transaction reports "complete".

import { AppError, type Change, type Store } from './store'
import { TABLES, type Project, type ProjectData } from './types'

const NAME = 'project-memory'
const VERSION = 1
const ALL = ['projects', ...TABLES, 'bytes'] as const

export async function openIndexedDbStore(): Promise<Store> {
  const db = await open()
  const listeners = new Set<() => void>()
  const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel(NAME) : null
  const notify = () => listeners.forEach((l) => l())
  if (channel) channel.onmessage = notify
  const changed = () => {
    notify()
    channel?.postMessage('changed')
  }

  /** Runs one read-write transaction and waits until it is really on disk. */
  function write(stores: readonly string[], work: (tx: IDBTransaction, fail: (error: Error) => void) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(stores, 'readwrite')
        let reason: Error | undefined
        const fail = (error: Error) => { reason = error; tx.abort() }
        tx.oncomplete = () => { changed(); resolve() }
        tx.onabort = () => reject(explain(reason ?? tx.error))
        try {
          work(tx, fail)
        } catch (error) {
          fail(explain(error))
        }
      } catch (error) {
        reject(explain(error)) // the transaction could not even start
      }
    })
  }
  /** Reads the project's record, changes it, and stops everything if it is gone. */
  function touch(tx: IDBTransaction, fail: (error: Error) => void, id: string, values: Partial<Project>, then?: () => void) {
    const projects = tx.objectStore('projects')
    const request = projects.get(id)
    request.onsuccess = () => {
      // For example deleted in another tab. Without this check its records would be orphans.
      if (!request.result) return fail(new AppError('This project no longer exists in this browser. Nothing was saved.'))
      projects.put({ ...request.result, ...values })
      then?.()
    }
  }
  const read = <T>(store: string, ask: (s: IDBObjectStore) => IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      try {
        const request = ask(db.transaction(store).objectStore(store))
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(explain(request.error))
      } catch (error) {
        reject(explain(error))
      }
    })

  return {
    listProjects: async () => (await read<Project[]>('projects', (s) => s.getAll())).sort((a, b) => b.updated_at.localeCompare(a.updated_at)),

    async loadProject(id) {
      const project = await read<Project | undefined>('projects', (s) => s.get(id))
      if (!project) return null
      const rows = await Promise.all(TABLES.map((t) => read(t, (s) => s.index('project').getAll(id))))
      return { project, ...Object.fromEntries(TABLES.map((t, i) => [t, rows[i]])) } as ProjectData
    },

    updateProject: (id, values) => write(['projects'], (tx, fail) => touch(tx, fail, id, values)),

    commit: (projectId, changes, projectValues) =>
      write(ALL, (tx, fail) =>
        touch(tx, fail, projectId, { ...projectValues, updated_at: new Date().toISOString() }, () => changes.forEach((c) => apply(tx, projectId, c)))),

    addProject: (data, bytes) =>
      write(ALL, (tx) => {
        tx.objectStore('projects').add(data.project)
        for (const t of TABLES) for (const row of data[t]) tx.objectStore(t).add(row)
        for (const [id, buffer] of bytes) tx.objectStore('bytes').add({ id, project_id: data.project.id, buffer })
      }),

    deleteProject: (id) =>
      write(ALL, (tx) => {
        tx.objectStore('projects').delete(id)
        for (const t of [...TABLES, 'bytes']) {
          const store = tx.objectStore(t)
          const keys = store.index('project').getAllKeys(id)
          keys.onsuccess = () => keys.result.forEach((k) => store.delete(k))
        }
      }),

    readBytes: async (id) => (await read<{ buffer: ArrayBuffer } | undefined>('bytes', (s) => s.get(id)))?.buffer ?? null,

    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

function apply(tx: IDBTransaction, projectId: string, c: Change) {
  if ('putBytes' in c) tx.objectStore('bytes').put({ id: c.putBytes, project_id: projectId, buffer: c.bytes })
  else if ('delete' in c) {
    tx.objectStore(c.delete).delete(c.id)
    if (c.delete === 'files') tx.objectStore('bytes').delete(c.id)
  } else tx.objectStore(c.put).put(c.row)
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) return reject(new AppError('This browser cannot store data locally, so Project Memory cannot run in it.'))
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(NAME, VERSION)
    } catch {
      return reject(new AppError('The browser blocked local storage. Check that you are not in a private window and that site data is allowed.'))
    }
    // Runs once for a new database, and again when VERSION is raised for a new layout.
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('projects', { keyPath: 'id' })
      for (const t of [...TABLES, 'bytes']) db.createObjectStore(t, { keyPath: 'id' }).createIndex('project', 'project_id')
    }
    request.onsuccess = () => {
      // A newer version of the app in another tab wants to upgrade: let it.
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(new AppError('The local database could not be opened. Your data has not been touched. Close other tabs of this app and reload; private windows may block storage.'))
  })
}

/** Turns the browser's technical errors into something one can act on. */
export function explain(error: unknown): Error {
  if (error instanceof AppError) return error
  const name = (error as { name?: string } | null)?.name
  if (name === 'QuotaExceededError') {
    return new AppError('The browser has no room left for this, so nothing was saved. Free some disk space, or back up and delete projects or files you no longer need here.')
  }
  if (name === 'InvalidStateError') return new AppError('The connection to the local database was closed. Reload the page and try again.')
  return new AppError(`The browser could not save or read this${name ? ` (${name})` : ''}. Nothing was changed. Reload the page and try again.`)
}
