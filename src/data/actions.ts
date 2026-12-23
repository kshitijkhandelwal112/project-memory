// Everything the app writes. The database decides whether it is allowed.

import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { AiRequest, AiStatus, ChangeInput } from '../../shared/domain'
import { AppError, call, db, run } from '../lib/supabase'
import { useToast } from '../components/toast'
import type { Milestone } from './types'

/**
 * Runs a write and refreshes this project's data afterwards. Errors appear as a
 * toast, except with inForm: then the form that called run() shows them.
 */
export function useAction<A extends unknown[], R>(action: (...args: A) => Promise<R>, options: { done?: string; inForm?: boolean } = {}) {
  const client = useQueryClient()
  const toast = useToast()
  const mutation = useMutation({
    mutationFn: (args: A) => action(...args),
    onSuccess: () => options.done && toast(options.done),
    onError: (error) => !options.inForm && toast(error.message, 'error'),
    onSettled: () => client.invalidateQueries({ queryKey: ['project'] }),
  })
  return {
    run: (...args: A) => mutation.mutateAsync(args),
    start: (...args: A) => mutation.mutate(args),
    busy: mutation.isPending,
    /** What is being saved right now, so the screen can show it before the server answers. */
    saving: mutation.isPending ? mutation.variables : undefined,
  }
}

type Table = 'projects' | 'memory_entries' | 'phases' | 'milestones' | 'tasks' | 'sources' | 'files' | 'folders'

export class ConflictError extends AppError {
  constructor(readonly currentVersion: number) {
    super('Someone else changed this while you had it open. Save again to replace their version, or close this and look at it first.')
  }
}

/**
 * Saves only if nobody else saved first. Every record has a version number that the
 * database increases with each change; we update "where version = the one I opened".
 */
export async function updateVersioned(table: Table, id: string, version: number, patch: object): Promise<void> {
  const changed = await run(db.from(table).update(patch).eq('id', id).eq('version', version).select('id'))
  if (changed.length) return
  const current = await run(db.from(table).select('version').eq('id', id))
  if (!current.length) throw new AppError('This was deleted by someone else.')
  if (current[0].version !== version) {
    throw new ConflictError(current[0].version)
  }
  throw new AppError('You do not have permission to change this.')
}

export async function insertRow(table: Table, row: object): Promise<string> {
  const id = crypto.randomUUID()
  await run(db.from(table).insert({ id, ...row }).select('id'))
  return id
}

export async function deleteRow(table: Table, id: string): Promise<void> {
  const gone = await run(db.from(table).delete().eq('id', id).select('id'))
  if (!gone.length) throw new AppError('Only the person who created this, or the project owner, can delete it.')
}

/** Assignees and dependencies live in their own tables; write only the differences. */
export async function setMilestonePeople(project: string, milestone: string, before: Pick<Milestone, 'assignee_ids' | 'depends_on_ids'>, after: Pick<Milestone, 'assignee_ids' | 'depends_on_ids'>) {
  const sync = async (table: string, column: string, old: string[], now: string[]) => {
    const [added, removed] = [now.filter((x) => !old.includes(x)), old.filter((x) => !now.includes(x))]
    if (removed.length) await run(db.from(table).delete().eq('milestone_id', milestone).in(column, removed).select(column))
    if (added.length) await run(db.from(table).insert(added.map((x) => ({ project_id: project, milestone_id: milestone, [column]: x }))).select(column))
  }
  await sync('milestone_assignees', 'member_id', before.assignee_ids, after.assignee_ids)
  await sync('milestone_dependencies', 'depends_on_id', before.depends_on_ids, after.depends_on_ids)
}

export const submitProposal = (project: string, title: string, summary: string, changes: ChangeInput[], sources: string[] = []) =>
  call<string>('submit_proposal', { p_project: project, p_title: title, p_summary: summary, p_changes: changes, p_sources: sources })

export interface Decision { change_id: string; decision: 'approve' | 'reject'; payload?: Record<string, unknown> }
export const decideProposal = (proposal: string, decisions: Decision[], force = false) =>
  call<{ status?: string; conflicts?: string[] }>('decide_proposal', { p_proposal: proposal, p_decisions: decisions, p_force: force })

// ------------------------------------------------------------------- the AI Worker ---

export async function askAi(request: AiRequest): Promise<{ proposalId: string }> {
  return postToWorker('/api/ai', request)
}
export async function readImageWithAi(projectId: string, image: string): Promise<{ text: string }> {
  return postToWorker('/api/ai/vision', { projectId, image })
}
export async function aiStatus(): Promise<AiStatus> {
  const response = await fetch('/api/status').catch(() => null)
  if (!response?.ok || !response.headers.get('content-type')?.includes('json')) {
    return { ready: false, provider: '', model: '', missing: 'The AI Worker is not running on this site.' }
  }
  return response.json()
}

async function postToWorker<T>(path: string, body: object): Promise<T> {
  const { data } = await db.auth.getSession()
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token ?? ''}` },
    body: JSON.stringify(body),
  }).catch(() => {
    throw new AppError('The AI service cannot be reached. Your material is saved; try again later.')
  })
  const answer = await response.json().catch(() => null)
  if (!response.ok) throw new AppError(answer?.message ?? 'The AI service is not available on this site.', answer?.code)
  return answer as T
}
