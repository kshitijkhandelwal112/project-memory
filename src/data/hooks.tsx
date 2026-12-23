// Connects the store to React: loading a project, and running a write.

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useToast } from '../components/toast'
import { getStore, type Store } from './store'
import type { ProjectData } from './types'

export const ProjectContext = createContext<ProjectData | null>(null)
/** The open project with all its records. Small enough to keep in memory; file contents are not included. */
export function useProject(): ProjectData {
  const data = useContext(ProjectContext)
  if (!data) throw new Error('useProject is only available inside a project page')
  return data
}

type Loaded<T> = { data?: T; error?: Error }
/** Loads something from the store, and again whenever anything is saved. */
export function useStored<T>(load: (store: Store) => Promise<T>, key: string): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { key: string }>({ key })
  const loadRef = useRef(load)
  useEffect(() => { loadRef.current = load })
  useEffect(() => {
    let stopped = false
    let latest = 0
    let unsubscribe = () => {}
    const refresh = async (store: Store) => {
      const mine = ++latest
      try {
        const data = await loadRef.current(store)
        if (!stopped && mine === latest) setState({ key, data })
      } catch (error) {
        if (!stopped) setState({ key, error: error as Error })
      }
    }
    getStore().then(
      (store) => {
        if (stopped) return
        unsubscribe = store.subscribe(() => void refresh(store))
        void refresh(store)
      },
      (error) => !stopped && setState({ key, error }),
    )
    return () => { stopped = true; unsubscribe() }
  }, [key])
  return state.key === key ? state : {} // never show the previous project while the next one loads
}

/**
 * Runs a write. Errors appear as a toast, except with inForm: then the form that
 * called run() shows them next to the text that could not be saved.
 */
export function useAction<A extends unknown[], R>(action: (...args: A) => Promise<R>, options: { done?: string; inForm?: boolean } = {}) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const { done, inForm } = options
  const actionRef = useRef(action)
  useEffect(() => { actionRef.current = action })
  const run = useCallback(async (...args: A): Promise<R> => {
    setBusy(true)
    try {
      const result = await actionRef.current(...args)
      if (done) toast(done)
      return result
    } catch (error) {
      if (!inForm) toast((error as Error).message, 'error')
      throw error
    } finally {
      setBusy(false)
    }
  }, [toast, done, inForm])
  const start = useCallback((...args: A) => void run(...args).catch(() => {}), [run])
  return { run, start, busy }
}
