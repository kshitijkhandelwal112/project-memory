// Everything the app reads. One hook per topic, cached by React Query.
//
// The database announces changes per topic ("tasks changed in project X"), and
// useLiveUpdates() refetches exactly that topic, so all open browsers stay in sync.

import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { call, db, run, runAll } from '../lib/supabase'
import type {
  Activity, AiSession, Folder, JoinRequest, Member, MemoryEntry, Milestone, Phase, Project, ProjectFile, Proposal, Revision, Source, SourceLink, Task,
} from './types'

export interface ProjectAccess {
  project: Project
  me: Member
  isOwner: boolean
  canEditRoadmap: boolean
  canEditMemory: boolean
}
export const ProjectContext = createContext<ProjectAccess | null>(null)

/** The current project and what I may do in it. Only used inside the project pages. */
export function useProject(): ProjectAccess {
  const value = useContext(ProjectContext)
  if (!value) throw new Error('useProject() needs a project page around it')
  return value
}

export const key = (project: string, topic: string, ...more: unknown[]): QueryKey => ['project', project, topic, ...more]

function useTopic<T>(topic: string, load: (project: string) => Promise<T>, ...more: unknown[]) {
  const { project } = useProject()
  return useQuery({ queryKey: key(project.id, topic, ...more), queryFn: () => load(project.id) })
}
const rows = <T>(table: string, columns: string, project: string, order: string, ascending = true) =>
  runAll<T>((from, to) => db.from(table).select(columns).eq('project_id', project).order(order, { ascending }).order('id').range(from, to))

export const useMembers = () =>
  useTopic('members', (p) => rows<Member>('project_members', 'id, user_id, display_name, role, status, joined_at', p, 'joined_at'))
export const useJoinRequests = () =>
  useTopic('members', (p) => run(db.from('join_requests').select('id, display_name, message, status, created_at').eq('project_id', p).eq('status', 'pending').order('created_at')) as Promise<JoinRequest[]>, 'requests')
export const useProjectKey = () =>
  useTopic('members', async (p) => (await run(db.from('project_keys').select('key').eq('project_id', p)))[0]?.key as string | undefined, 'key')

export const useSources = () => useTopic('sources', (p) => rows<Source>('sources', 'id, contributor_id, kind, title, description, body, url, section, status, created_at', p, 'created_at', false))
const FILE_COLUMNS = 'id, project_id, source_id, folder_id, uploaded_by, name, mime_type, size_bytes, storage_path, category, description, extraction_method, extraction_status, created_at'
export const useFiles = () =>
  useTopic('files', (p) => runAll<ProjectFile>((from, to) => db.from('files').select(FILE_COLUMNS).eq('project_id', p).not('uploaded_at', 'is', null).order('created_at', { ascending: false }).order('id').range(from, to)))
export const useFileText = (id: string) =>
  useTopic('files', async () => (await run(db.from('files').select('extracted_text').eq('id', id).single())).extracted_text as string, 'text', id)
export const useFolders = () => useTopic('files', (p) => rows<Folder>('folders', 'id, name, created_by', p, 'name'), 'folders')
export const useStorageUsage = () => useTopic('files', (p) => call<{ used: number; limit: number }>('storage_usage', { p_project: p }), 'usage')

export const useMemory = () =>
  useTopic('memory', (p) => rows<MemoryEntry>('memory_entries', 'id, category, title, body, status, decided_on, supersedes_id, created_by, updated_by, version, created_at, updated_at', p, 'created_at'))
export const useRevisions = (entry: string) =>
  useTopic('memory', () => run(db.from('memory_revisions').select('id, version, category, title, body, status, changed_by, proposal_id, created_at').eq('entry_id', entry).order('version', { ascending: false })) as Promise<Revision[]>, 'revisions', entry)
export const useLinks = () => useTopic('links', (p) => rows<SourceLink>('source_links', 'id, source_id, memory_entry_id, task_id, milestone_id, created_by', p, 'created_at'))

export const useRoadmap = () =>
  useTopic('roadmap', async (p) => {
    const [phases, milestones] = await Promise.all([
      rows<Phase>('phases', 'id, title, description, position, start_date, end_date, status, version', p, 'position'),
      rows<Omit<Milestone, 'assignee_ids' | 'depends_on_ids'> & { a: { member_id: string }[]; d: { depends_on_id: string }[] }>(
        'milestones',
        'id, phase_id, title, description, position, start_date, target_date, status, progress, completed_at, version, a:milestone_assignees(member_id), d:milestone_dependencies!milestone_dependencies_milestone_id_project_id_fkey(depends_on_id)',
        p, 'position'),
    ])
    return {
      phases,
      milestones: milestones.map(({ a, d, ...m }): Milestone => ({ ...m, assignee_ids: a.map((x) => x.member_id), depends_on_ids: d.map((x) => x.depends_on_id) })),
    }
  })
export const useTasks = () =>
  useTopic('tasks', (p) => rows<Task>('tasks', 'id, milestone_id, title, description, assignee_id, due_date, status, priority, created_by, completed_at, version, created_at', p, 'created_at'))

export const useProposals = () =>
  useTopic('proposals', async (p) => {
    const list = await rows<Proposal>(
      'proposals',
      'id, ai_session_id, origin, created_by, title, summary, points, uncertainties, questions, status, created_at, decided_at, decided_by, proposal_changes!proposal_changes_proposal_id_project_id_fkey(id, proposal_id, position, kind, target_id, before, payload, original_payload, reason, evidence, source_id, status, applied_entity_id, decided_at), proposal_sources(source_id)',
      p, 'created_at', false)
    for (const x of list) x.proposal_changes.sort((a, b) => a.position - b.position)
    return list
  })
export const useAiSessions = () =>
  useTopic('ai', (p) => run(db.from('ai_sessions').select('id, requested_by, kind, status, error, model, created_at, ai_session_sources(source_id)').eq('project_id', p).order('created_at', { ascending: false }).limit(50)) as Promise<AiSession[]>)
export const useAllowance = () =>
  useTopic('ai', (p) => call<{ user_used: number; user_limit: number; project_used: number; project_limit: number; server_percent: number }>('ai_allowance', { p_project: p }), 'allowance')
export const useActivity = (limit: number) =>
  useTopic('activity', (p) => run(db.from('activity').select('id, actor_id, kind, summary, entity_type, entity_id, proposal_id, details, created_at').eq('project_id', p).order('id', { ascending: false }).limit(limit)) as Promise<Activity[]>, limit)

/** member id -> name, including people who have left. */
export function useNames(): (id: string | null | undefined) => string {
  const { data } = useMembers()
  return useMemo(() => {
    const names = new Map(data?.map((m) => [m.id, m.display_name]))
    return (id) => (id && names.get(id)) || 'Someone'
  }, [data])
}

export type LiveState = 'connecting' | 'live' | 'offline'

/** Listens for "topic X changed" and refetches it. Falls back to refetching every minute. */
export function useLiveUpdates(project: string): LiveState {
  const client = useQueryClient()
  const [state, setState] = useState<LiveState>('connecting')
  useEffect(() => {
    const refresh = (topic?: string) => client.invalidateQueries({ queryKey: topic ? key(project, topic) : ['project', project] })
    const channel = db
      .channel(`project:${project}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'project_pulses', filter: `project_id=eq.${project}` }, (message) => {
        void refresh((message.new as { topic?: string }).topic)
      })
      .subscribe((status) => {
        setState(status === 'SUBSCRIBED' ? 'live' : status === 'CLOSED' ? 'connecting' : 'offline')
        if (status === 'SUBSCRIBED') void refresh() // catch up on anything missed while disconnected
      })
    const timer = setInterval(() => void refresh(), 60_000)
    return () => {
      clearInterval(timer)
      void db.removeChannel(channel)
    }
  }, [client, project])
  return state
}
