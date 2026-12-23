import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { admit, aiProposal, newBrowser, newProject, ok, visitor } from './helpers'

const TABLES = [
  'projects', 'project_members', 'project_keys', 'join_requests', 'sources', 'folders', 'files', 'memory_entries',
  'memory_revisions', 'phases', 'milestones', 'milestone_assignees', 'milestone_dependencies', 'tasks', 'ai_sessions',
  'ai_session_sources', 'proposals', 'proposal_sources', 'proposal_changes', 'source_links', 'activity', 'project_pulses',
]

describe('Scenario C: project isolation', () => {
  let bilal: SupabaseClient, chitra: SupabaseClient
  let projectA: string, projectC: string
  // One row of everything inside Chitra's project.
  const c = {} as Record<'source' | 'memory' | 'phase' | 'milestone' | 'other' | 'task' | 'member' | 'folder' | 'file' | 'proposal' | 'change', string>

  beforeAll(async () => {
    const asha = await newBrowser()
    bilal = await newBrowser()
    chitra = await newBrowser()
    const a = await newProject(asha, 'Project A')
    const secret = await newProject(chitra, 'Project C', 'TOP SECRET context')
    projectA = a.project_id
    projectC = secret.project_id
    await admit(asha, bilal, a)

    const add = async (table: string, row: object) =>
      (await ok(chitra.from(table).insert({ project_id: projectC, ...row }).select('id').single())).id as string
    c.source = secret.source_id!
    c.memory = await add('memory_entries', { category: 'decision', title: 'Secret decision' })
    c.phase = await add('phases', { title: 'Phase' })
    c.milestone = await add('milestones', { title: 'Milestone', phase_id: c.phase })
    c.other = await add('milestones', { title: 'Other' })
    c.task = await add('tasks', { title: 'Task', milestone_id: c.milestone })
    c.folder = await add('folders', { name: 'Folder' })
    c.member = (await ok(chitra.from('project_members').select('id').eq('project_id', projectC).single())).id
    await chitra.from('milestone_assignees').insert({ project_id: projectC, milestone_id: c.milestone, member_id: c.member })
    await chitra.from('milestone_dependencies').insert({ project_id: projectC, milestone_id: c.milestone, depends_on_id: c.other })
    await chitra.from('source_links').insert({ project_id: projectC, source_id: c.source, task_id: c.task })
    c.file = crypto.randomUUID()
    const reserved = await chitra.from('files').insert({ id: c.file, project_id: projectC, source_id: c.source, name: 'secret.txt', size_bytes: 6 })
    if (reserved.error) throw reserved.error
    const stored = await chitra.storage.from('project-files').upload(`${projectC}/${c.file}`, new Blob(['secret']))
    if (stored.error) throw stored.error
    await chitra.rpc('finish_upload', { p_file: c.file })
    c.proposal = await aiProposal(chitra, projectC, [c.source], { title: 'P', changes: [{ kind: 'task.create', payload: { title: 'T' } }] })
    c.change = (await ok(chitra.from('proposal_changes').select('id').single())).id
  })

  it('the setup really filled every table, so the next test means something', async () => {
    for (const table of TABLES.filter((t) => t !== 'join_requests')) {
      expect((await ok(chitra.from(table).select('*'))).length, table).toBeGreaterThan(0)
    }
  })

  it.each(TABLES)('a member of A reads nothing of C from %s', async (table) => {
    const rows = await ok(bilal.from(table).select('*'))
    for (const row of rows) expect((row as { project_id?: string; id: string }).project_id ?? row.id).toBe(projectA)
  })

  it.each(TABLES)('a visitor without a session cannot read %s at all', async (table) => {
    expect((await visitor().from(table).select('*')).error).toBeTruthy()
  })

  it('a member of A cannot add anything to C', async () => {
    const attempts: [string, object][] = [
      ['sources', { kind: 'text', title: 'x' }], ['folders', { name: 'x' }], ['tasks', { title: 'x' }], ['phases', { title: 'x' }],
      ['milestones', { title: 'x' }], ['memory_entries', { category: 'idea', title: 'x' }],
      ['files', { source_id: c.source, name: 'x', size_bytes: 1 }], ['source_links', { source_id: c.source, task_id: c.task }],
      ['milestone_assignees', { milestone_id: c.other, member_id: c.member }],
    ]
    for (const [table, row] of attempts) {
      expect((await bilal.from(table).insert({ project_id: projectC, ...row })).error, table).toBeTruthy()
    }
  })

  it('a member of A cannot change or delete anything in C', async () => {
    for (const [table, id] of [['tasks', c.task], ['phases', c.phase], ['milestones', c.milestone], ['memory_entries', c.memory], ['sources', c.source]]) {
      await bilal.from(table).update({ title: 'hacked' }).eq('id', id)
      await bilal.from(table).delete().eq('id', id)
      expect((await ok(chitra.from(table).select('title').eq('id', id).single())).title, table).not.toBe('hacked')
    }
    await bilal.from('projects').update({ name: 'hacked' }).eq('id', projectC)
    expect((await ok(chitra.from('projects').select('name').single())).name).toBe('Project C')
  })

  it('records in A cannot point at records in C', async () => {
    const mine = { project_id: projectA, title: 'x' }
    expect((await bilal.from('tasks').insert({ ...mine, milestone_id: c.milestone })).error).toBeTruthy()
    expect((await bilal.from('tasks').insert({ ...mine, assignee_id: c.member })).error).toBeTruthy()
    expect((await bilal.from('milestones').insert({ ...mine, phase_id: c.phase })).error).toBeTruthy()
    const task = await ok(bilal.from('tasks').insert(mine).select('id').single())
    expect((await bilal.from('source_links').insert({ project_id: projectA, source_id: c.source, task_id: task.id })).error).toBeTruthy()
    // ...and nothing can be moved between projects.
    expect((await bilal.from('tasks').update({ project_id: projectC }).eq('id', task.id)).error).toBeTruthy()
  })

  it('functions refuse foreign projects', async () => {
    const calls: [string, object][] = [
      ['rotate_project_key', { p_project: projectC }], ['create_device_code', { p_project: projectC }], ['remove_member', { p_member: c.member }],
      ['transfer_ownership', { p_project: projectC, p_member: c.member }], ['delete_project', { p_project: projectC, p_confirm_name: 'Project C' }],
      ['ai_allowance', { p_project: projectC }], ['storage_usage', { p_project: projectC }],
      ['submit_proposal', { p_project: projectC, p_title: 'x', p_summary: '', p_changes: [{ kind: 'task.create', payload: { title: 'x' } }] }],
      ['decide_proposal', { p_proposal: c.proposal, p_decisions: [{ change_id: c.change, decision: 'approve' }] }],
      ['begin_ai_session', { p_project: projectC, p_kind: 'process', p_instruction: '', p_sources: [c.source], p_model: 'm', p_estimated_neurons: 1 }],
      // Own project, foreign source: the AI must not be a way to read C.
      ['begin_ai_session', { p_project: projectA, p_kind: 'process', p_instruction: '', p_sources: [c.source], p_model: 'm', p_estimated_neurons: 1 }],
      ['submit_proposal', { p_project: projectA, p_title: 'x', p_summary: '', p_changes: [{ kind: 'task.update', target_id: c.task, payload: { title: 'x' } }] }],
    ]
    for (const [name, args] of calls) expect((await bilal.rpc(name, args)).error, name).toBeTruthy()
    expect(await ok(bilal.rpc('search_project', { p_project: projectC, p_query: 'secret' }))).toEqual([])
    expect(await ok(chitra.rpc('search_project', { p_project: projectC, p_query: 'secret' }))).not.toEqual([])
  })

  it('files in private storage stay private', async () => {
    const path = `${projectC}/${c.file}`
    const bucket = (client: SupabaseClient) => client.storage.from('project-files')
    expect(await (await bucket(chitra).download(path)).data!.text()).toBe('secret')
    for (const client of [bilal, visitor()]) {
      expect((await bucket(client).download(path)).error).toBeTruthy()
      expect((await bucket(client).createSignedUrl(path, 60)).error).toBeTruthy()
      expect((await bucket(client).list(projectC)).data ?? []).toEqual([])
      expect((await bucket(client).upload(`${projectC}/evil`, new Blob(['x']))).error).toBeTruthy()
      await bucket(client).remove([path])
    }
    const open = await fetch(bucket(bilal).getPublicUrl(path).data.publicUrl)
    expect(open.ok).toBe(false)
    expect((await bucket(chitra).download(path)).error).toBeNull()
  })

  it('internal tables and helpers are not reachable through the API', async () => {
    expect((await bilal.schema('private').from('limits').select('*')).error).toBeTruthy()
    for (const name of ['apply_change', 'add_changes', 'log_activity']) expect((await bilal.rpc(name, {})).error, name).toBeTruthy()
  })
})
