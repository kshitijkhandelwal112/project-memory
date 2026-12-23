import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import { admit, newBrowser, newProject, ok } from './helpers'

describe('Scenario A and B: creating a project and admitting a member', () => {
  let owner: SupabaseClient, joiner: SupabaseClient
  let project: Awaited<ReturnType<typeof newProject>>

  beforeAll(async () => {
    owner = await newBrowser()
    joiner = await newBrowser()
    project = await newProject(owner, 'QEC Research', 'We study decoders for surface codes.')
  })

  it('stores the project, its key and the initial description', async () => {
    expect(project.key).toMatch(/^PM(-[0-9A-HJKMNP-TV-Z]{4}){4}$/)
    const rows = await ok(owner.from('projects').select('name').eq('id', project.project_id))
    expect(rows).toEqual([{ name: 'QEC Research' }])
    const sources = await ok(owner.from('sources').select('body').eq('project_id', project.project_id))
    expect(sources[0].body).toContain('surface codes')
  })

  it('gives every project a different key', async () => {
    const other = await newProject(owner, 'Second')
    expect(other.key).not.toBe(project.key)
  })

  it('knowing the key opens nothing until the owner approves', async () => {
    // Pasted sloppily, on purpose.
    const answer = await ok(joiner.rpc('request_to_join', { p_key: ` ${project.key.toLowerCase().replaceAll('-', ' ')} `, p_display_name: 'Bilal' }))
    expect(answer).toMatchObject({ status: 'pending', project_name: 'QEC Research' })
    for (const table of ['projects', 'sources', 'project_members', 'project_keys', 'activity']) {
      expect(await ok(joiner.from(table).select('*'))).toEqual([])
    }
  })

  it('a requester cannot approve themselves', async () => {
    const [request] = await ok(joiner.from('join_requests').select('id'))
    expect((await joiner.rpc('decide_join_request', { p_request: request.id, p_approve: true })).error?.code).toBe('42501')
    expect((await joiner.from('join_requests').update({ status: 'approved' }).eq('id', request.id)).error).toBeTruthy()
    const forged = { project_id: project.project_id, display_name: 'Sneaky', role: 'owner', user_id: (await joiner.auth.getUser()).data.user!.id }
    expect((await joiner.from('project_members').insert(forged)).error).toBeTruthy()
  })

  it('after approval the member sees the project, but not the key', async () => {
    const [request] = await ok(owner.from('join_requests').select('id').eq('status', 'pending'))
    expect((await owner.rpc('decide_join_request', { p_request: request.id, p_approve: true })).error).toBeNull()
    expect(await ok(joiner.from('projects').select('name'))).toEqual([{ name: 'QEC Research' }])
    expect(await ok(joiner.from('project_keys').select('*'))).toEqual([])
    const mine = (await ok(joiner.rpc('my_join_requests'))) as { status: string; project_id: string }[]
    expect(mine[0]).toMatchObject({ status: 'approved', project_id: project.project_id })
  })

  it('rejection leaves the person outside', async () => {
    const stranger = await newBrowser()
    await ok(stranger.rpc('request_to_join', { p_key: project.key, p_display_name: 'Stranger' }))
    const [request] = await ok(owner.from('join_requests').select('id').eq('status', 'pending'))
    await owner.rpc('decide_join_request', { p_request: request.id, p_approve: false })
    expect(await ok(stranger.from('projects').select('*'))).toEqual([])
  })

  it('a replaced key stops working and the new one works', async () => {
    const fresh = (await ok(owner.rpc('rotate_project_key', { p_project: project.project_id }))) as string
    const late = await newBrowser()
    expect((await late.rpc('request_to_join', { p_key: project.key, p_display_name: 'Late' })).error?.code).toBe('PM404')
    expect(await ok(late.rpc('request_to_join', { p_key: fresh, p_display_name: 'Late' }))).toMatchObject({ status: 'pending' })
    expect((await joiner.rpc('rotate_project_key', { p_project: project.project_id })).error?.code).toBe('42501')
  })
})

describe('Membership changes', () => {
  it('removal cuts access at once and keeps the name in the history', async () => {
    const [owner, member] = [await newBrowser(), await newBrowser()]
    const project = await newProject(owner)
    const memberId = await admit(owner, member, project)
    await ok(member.from('tasks').insert({ project_id: project.project_id, title: 'Read the paper' }).select('id'))

    expect((await member.rpc('remove_member', { p_member: memberId })).error?.code).toBe('42501')
    expect((await owner.rpc('remove_member', { p_member: memberId })).error).toBeNull()

    expect(await ok(member.from('projects').select('*'))).toEqual([])
    expect(await ok(member.from('tasks').select('*'))).toEqual([])
    expect((await member.from('tasks').insert({ project_id: project.project_id, title: 'Still here?' })).error).toBeTruthy()
    const people = await ok(owner.from('project_members').select('display_name, status').eq('id', memberId))
    expect(people).toEqual([{ display_name: 'Bilal', status: 'removed' }])
  })

  it('ownership moves completely', async () => {
    const [owner, member] = [await newBrowser(), await newBrowser()]
    const project = await newProject(owner)
    const memberId = await admit(owner, member, project)
    expect((await owner.rpc('leave_project', { p_project: project.project_id })).error?.code).toBe('PM400')
    expect((await owner.rpc('transfer_ownership', { p_project: project.project_id, p_member: memberId })).error).toBeNull()
    expect(await ok(owner.from('project_keys').select('*'))).toEqual([])
    expect(await ok(member.from('project_keys').select('key'))).toHaveLength(1)
    expect((await owner.rpc('leave_project', { p_project: project.project_id })).error).toBeNull()
  })

  it('a device code moves the owner to a new browser, once', async () => {
    const [laptop, phone, thief] = [await newBrowser(), await newBrowser(), await newBrowser()]
    const project = await newProject(laptop)
    const code = (await ok(laptop.rpc('create_device_code', { p_project: project.project_id }))) as string
    expect(await ok(phone.rpc('redeem_device_code', { p_code: code }))).toBe(project.project_id)
    expect(await ok(phone.from('project_keys').select('key'))).toHaveLength(1)
    expect(await ok(laptop.from('projects').select('*'))).toEqual([])
    expect((await thief.rpc('redeem_device_code', { p_code: code })).error?.code).toBe('PM404')
  })
})
