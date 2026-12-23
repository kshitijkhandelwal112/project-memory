import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { admit, aiProposal, newBrowser, newProject, ok } from './helpers'

let owner: SupabaseClient, member: SupabaseClient
let project: string, memberId: string

beforeAll(async () => {
  owner = await newBrowser()
  member = await newBrowser()
  const made = await newProject(owner)
  project = made.project_id
  memberId = await admit(owner, member, made)
})

const changesOf = (proposal: string) =>
  ok(owner.from('proposal_changes').select('*').eq('proposal_id', proposal).order('position'))
const approveAll = async (proposal: string, extra: Record<string, object> = {}, force = false) => {
  const changes = await changesOf(proposal)
  return owner.rpc('decide_proposal', {
    p_proposal: proposal, p_force: force,
    p_decisions: changes.map((c) => ({ change_id: c.id, decision: 'approve', ...(extra[c.id] ? { payload: extra[c.id] } : {}) })),
  })
}

describe('Scenario D: a discussion becomes approved memory', () => {
  let source: string, proposal: string

  beforeAll(async () => {
    source = (await ok(member.from('sources').insert({ project_id: project, kind: 'whatsapp', title: 'Architecture chat', body: 'Bilal: modular it is' }).select('id').single())).id
    proposal = await aiProposal(member, project, [source], {
      title: 'Discussion processed: Architecture', summary: 'Modular agreed, database open.',
      points: [{ type: 'decision', text: 'Use a modular architecture' }], questions: ['Which database?'], uncertainties: ['Database not confirmed'],
      changes: [
        { kind: 'memory.create', payload: { category: 'decision', title: 'Use a modular architecture' }, source_id: source, evidence: 'modular it is' },
        { kind: 'memory.create', payload: { category: 'question', title: 'Which database?' } },
        { kind: 'phase.create', payload: { ref: 'p1', title: 'Build' } },
        { kind: 'milestone.create', payload: { ref: 'm1', phase_ref: 'p1', title: 'Skeleton runs', target_date: '2027-01-20' } },
        { kind: 'task.create', payload: { milestone_ref: 'm1', title: 'Compare databases', assignee_id: memberId } },
      ],
    })
  })

  it('changes nothing before approval', async () => {
    for (const table of ['memory_entries', 'tasks', 'phases', 'milestones']) expect(await ok(owner.from(table).select('*').eq('project_id', project))).toEqual([])
  })

  it('a member cannot approve, or write approved memory directly', async () => {
    const [change] = await changesOf(proposal)
    expect((await member.rpc('decide_proposal', { p_proposal: proposal, p_decisions: [{ change_id: change.id, decision: 'approve' }] })).error?.code).toBe('42501')
    expect((await member.from('proposal_changes').update({ status: 'approved' }).eq('id', change.id)).error).toBeTruthy()
    expect((await member.from('memory_entries').insert({ project_id: project, category: 'decision', title: 'x' })).error).toBeTruthy()
  })

  it('approval writes every part, connected to each other and to the source', async () => {
    const [first] = await changesOf(proposal)
    const { data, error } = await approveAll(proposal, { [first.id]: { category: 'decision', title: 'Use a modular architecture (v1)' } })
    expect(error).toBeNull()
    expect(data).toEqual({ status: 'approved' })

    const [decision] = await ok(member.from('memory_entries').select('*').eq('category', 'decision'))
    expect(decision.title).toBe('Use a modular architecture (v1)')
    const [phase] = await ok(member.from('phases').select('*'))
    const [milestone] = await ok(member.from('milestones').select('*'))
    const [task] = await ok(member.from('tasks').select('*'))
    expect(milestone.phase_id).toBe(phase.id)
    expect(task).toMatchObject({ milestone_id: milestone.id, assignee_id: memberId })

    const links = await ok(member.from('source_links').select('source_id').eq('memory_entry_id', decision.id))
    expect(links).toEqual([{ source_id: source }])
    // The approval record keeps what was originally suggested.
    const edited = (await changesOf(proposal))[0]
    expect(edited.original_payload.title).toBe('Use a modular architecture')
    const revisions = await ok(member.from('memory_revisions').select('version, proposal_id').eq('entry_id', decision.id))
    expect(revisions).toEqual([{ version: 1, proposal_id: proposal }])
    expect((await approveAll(proposal)).error?.code).toBe('PM409')
  })

  it('the original source text cannot be edited afterwards', async () => {
    expect((await owner.from('sources').update({ body: 'rewritten' }).eq('id', source)).error).toBeTruthy()
  })
})

describe('Scenario E and F: roadmap changes', () => {
  it('AI suggests a new date, the owner decides, stale suggestions are caught', async () => {
    const [milestone] = await ok(owner.from('milestones').select('*').eq('project_id', project))
    const suggest = () => aiProposal(member, project, [], {
      title: 'Move the date', changes: [{ kind: 'milestone.update', target_id: milestone.id, payload: { target_date: '2027-02-15' } }],
    })
    const date = async () => (await ok(member.from('milestones').select('target_date').eq('id', milestone.id).single())).target_date

    const rejected = await suggest()
    const [change] = await changesOf(rejected)
    expect(change.before.target_date).toBe('2027-01-20')
    await owner.rpc('decide_proposal', { p_proposal: rejected, p_decisions: [{ change_id: change.id, decision: 'reject' }] })
    expect(await date()).toBe('2027-01-20')

    const stale = await suggest()
    await ok(owner.from('milestones').update({ target_date: '2027-01-25' }).eq('id', milestone.id).select('id'))
    const { data } = await approveAll(stale)
    expect((data as { conflicts: string[] }).conflicts).toHaveLength(1)
    expect(await date()).toBe('2027-01-25')
    expect((await approveAll(stale, {}, true)).data).toEqual({ status: 'approved' })
    expect(await date()).toBe('2027-02-15')
  })

  it('one invalid change undoes the whole approval', async () => {
    const before = (await ok(owner.from('tasks').select('id'))).length
    const proposal = await aiProposal(owner, project, [], {
      title: 'Half broken', changes: [{ kind: 'task.create', payload: { title: 'Fine' } }, { kind: 'task.create', payload: { title: 'Bad', status: 'nonsense' } }],
    })
    expect((await approveAll(proposal)).error).toBeTruthy()
    expect((await ok(owner.from('tasks').select('id'))).length).toBe(before)
  })

  it('members edit the roadmap only while the owner allows it', async () => {
    const add = () => member.from('phases').insert({ project_id: project, title: 'By member' }).select('id')
    expect((await add()).error).toBeNull()
    await ok(owner.from('projects').update({ members_can_edit_roadmap: false }).eq('id', project).select('id'))
    expect((await add()).error).toBeTruthy()
    expect((await member.from('projects').update({ members_can_edit_roadmap: true }).eq('id', project).select('id')).data).toEqual([])
    await ok(owner.from('projects').update({ members_can_edit_roadmap: true }).eq('id', project).select('id'))
  })

  it('milestones cannot wait for each other in a circle', async () => {
    const made = await ok(owner.from('milestones').insert([{ project_id: project, title: 'A' }, { project_id: project, title: 'B' }, { project_id: project, title: 'C' }]).select('id'))
    const wait = (a: number, b: number) => owner.from('milestone_dependencies').insert({ project_id: project, milestone_id: made[a].id, depends_on_id: made[b].id })
    expect((await wait(0, 1)).error).toBeNull()
    expect((await wait(1, 2)).error).toBeNull()
    expect((await wait(2, 0)).error?.code).toBe('PM400')
  })
})

describe('Scenario G: two people working at once', () => {
  it('a change by one reaches the other live', async () => {
    const topics: string[] = []
    const channel = member.channel('test')
    channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'project_pulses', filter: `project_id=eq.${project}` }, (m) => {
      topics.push((m.new as { topic: string }).topic)
    })
    await new Promise<void>((resolve, reject) => channel.subscribe((s, e) => (s === 'SUBSCRIBED' ? resolve() : e && reject(e))))
    // The real Realtime server confirms the subscription slightly before it starts streaming.
    for (let i = 0; i < 20 && !topics.includes('tasks'); i++) {
      if (i % 5 === 0) await ok(owner.from('tasks').insert({ project_id: project, title: `Live ${i}` }).select('id'))
      await new Promise((r) => setTimeout(r, 500))
    }
    await member.removeChannel(channel)
    expect(topics).toContain('tasks')
  })

  it('the second of two edits to the same version is refused, not silently applied', async () => {
    const task = await ok(owner.from('tasks').insert({ project_id: project, title: 'Shared' }).select('id, version').single())
    const edit = (client: SupabaseClient, title: string) =>
      client.from('tasks').update({ title }).eq('id', task.id).eq('version', task.version).select('id')
    const [a, b] = await Promise.all([edit(owner, 'Owner'), edit(member, 'Member')])
    expect([a.data!.length, b.data!.length].sort()).toEqual([0, 1])
  })

  it('edits to different items both succeed', async () => {
    const two = await ok(owner.from('tasks').insert([{ project_id: project, title: 'One' }, { project_id: project, title: 'Two' }]).select('id'))
    await Promise.all([
      ok(owner.from('tasks').update({ status: 'completed' }).eq('id', two[0].id).select('id')),
      ok(member.from('tasks').update({ status: 'in_progress' }).eq('id', two[1].id).select('id')),
    ])
    const rows = await ok(owner.from('tasks').select('status').in('id', two.map((t) => t.id)))
    expect(rows.map((r) => r.status).sort()).toEqual(['completed', 'in_progress'])
  })
})

describe('Limits', () => {
  it('stops at the daily AI limit with a readable message', async () => {
    const heavy = await newBrowser()
    const { project_id } = await newProject(heavy, 'Heavy')
    const begin = () => heavy.rpc('begin_ai_session', { p_project: project_id, p_kind: 'process', p_instruction: '', p_sources: [], p_model: 'm', p_estimated_neurons: 1 })
    for (let i = 0; i < 20; i++) expect((await begin()).error).toBeNull()
    const { error } = await begin()
    expect(error?.code).toBe('PM429')
    expect(error?.message).toContain('reset at 00:00 UTC')
  })

  it('refuses a request that would exceed the shared allowance', async () => {
    const { error } = await owner.rpc('begin_ai_session', { p_project: project, p_kind: 'process', p_instruction: '', p_sources: [], p_model: 'm', p_estimated_neurons: 9001 })
    expect(error?.message).toContain('free AI allowance')
  })

  it('refuses a file that would exceed the project storage', async () => {
    const [source] = await ok(owner.from('sources').select('id').eq('project_id', project).limit(1))
    const { error } = await owner.from('files').insert({ project_id: project, source_id: source.id, name: 'huge.zip', size_bytes: 101 * 1024 * 1024 })
    expect(error?.code).toBe('PM507')
  })
})

describe('Deleting', () => {
  it('needs the exact name and no stored files, then removes everything', async () => {
    const solo = await newBrowser()
    const { project_id } = await newProject(solo, 'Temporary', 'context')
    const [source] = await ok(solo.from('sources').select('id'))
    const id = crypto.randomUUID()
    await solo.from('files').insert({ id, project_id, source_id: source.id, name: 'a.txt', size_bytes: 1 })
    await solo.storage.from('project-files').upload(`${project_id}/${id}`, new Blob(['a']))
    await solo.rpc('finish_upload', { p_file: id })
    await ok(solo.from('memory_entries').insert({ project_id, category: 'idea', title: 'x' }).select('id'))
    await ok(solo.from('tasks').insert({ project_id, title: 'x' }).select('id'))

    const remove = (name: string) => solo.rpc('delete_project', { p_project: project_id, p_confirm_name: name })
    expect((await remove('temporary')).error?.code).toBe('PM400')
    expect((await remove('Temporary')).error?.code).toBe('PM409')
    await solo.storage.from('project-files').remove([`${project_id}/${id}`])
    expect((await remove('Temporary')).error).toBeNull()
    expect(await ok(solo.from('projects').select('*'))).toEqual([])
  })
})
