import { describe, expect, it } from 'vitest'
import type { ProjectContext, SourceText } from '../../worker/ai/context'
import { interpret, parseJson, realDate } from '../../worker/ai/interpret'

const sources: SourceText[] = [
  { label: 'S1', id: 'src-1', text: 'Asha: ok so final — modular architecture, everyone fine?\nBilal: yes 👍\nChitra: I still prefer Postgres over Mongo\nBilal: I will compare databases by 5 Jan' },
  { label: 'S2', id: 'src-2', text: 'Meeting notes: demo moved' },
]
const context: ProjectContext = {
  text: '', overview: 'Old overview',
  members: [{ id: 'mem-a', name: 'Asha Rao' }, { id: 'mem-b', name: 'Bilal' }],
  records: new Map([
    ['M1', { type: 'memory', row: { id: 'mem-1', category: 'decision', title: 'Monolith', body: '', status: 'active' } }],
    ['L1', { type: 'milestone', row: { id: 'mil-1', title: 'Demo', target_date: '2027-01-10', start_date: null, status: 'active' } }],
    ['T1', { type: 'task', row: { id: 'task-1', title: 'Read', status: 'not_started' } }],
  ]),
}
const run = (answer: object) => interpret(answer, context, sources)
const one = (change: object) => run({ changes: [change] }).changes[0]

describe('reading the answer', () => {
  it('finds JSON inside code fences, thinking and chatter', () => {
    expect(parseJson('<think>{hmm}</think>Sure!\n```json\n{"title": "x", "changes": [],}\n```')).toEqual({ title: 'x', changes: [] })
  })
  it('refuses an answer without JSON', () => {
    expect(() => parseJson('I cannot help with that')).toThrow('not readable')
  })
  it('survives fields of the wrong type', () => {
    expect(run({ title: 5, changes: 'none', points: null })).toMatchObject({ title: 'AI suggestions', changes: [], points: [] })
  })
  it('accepts only dates that exist', () => {
    expect(realDate('2027-02-28')).toBe('2027-02-28')
    for (const bad of ['2027-02-30', '5 Jan', '', null]) expect(realDate(bad)).toBeUndefined()
  })
})

describe('evidence', () => {
  it('keeps a quote that is in the source, ignoring punctuation and case', () => {
    expect(one({ action: 'add_memory', category: 'decision', title: 'Modular', quote: 'Final: modular architecture', source: 'S1' }))
      .toMatchObject({ source_id: 'src-1', evidence: 'Final: modular architecture', reason: '' })
  })
  it('drops an invented quote and warns about a decision without support', () => {
    const change = one({ action: 'add_memory', category: 'decision', title: 'Use Mongo', quote: 'we all agree on Mongo', source: 'S1' })
    expect(change.evidence).toBe('')
    expect(change.reason).toContain('No matching quote')
  })
  it('corrects a quote credited to the wrong source', () => {
    expect(one({ action: 'add_task', title: 'Demo', quote: 'demo moved', source: 'S1' }).source_id).toBe('src-2')
  })
})

describe('translating changes', () => {
  it('assigns tasks to members by first name and never guesses', () => {
    expect(one({ action: 'add_task', title: 'Compare databases', assignee: 'bilal', due_date: '2027-01-05' }).payload).toMatchObject({ assignee_id: 'mem-b', due_date: '2027-01-05' })
    expect(one({ action: 'add_task', title: 'Plan', assignee: 'Asha' }).payload).toMatchObject({ assignee_id: 'mem-a' })
    const unknown = run({ changes: [{ action: 'add_task', title: 'Logo', assignee: 'Dev' }] })
    expect(unknown.changes[0].payload).not.toHaveProperty('assignee_id')
    expect(unknown.uncertainties[0]).toContain('"Dev"')
  })
  it('updates only existing records of the right type, and only real differences', () => {
    expect(one({ action: 'update_milestone', id: 'L1', title: 'Demo', target_date: '2027-01-24' })).toMatchObject({ target_id: 'mil-1', payload: { target_date: '2027-01-24' } })
    const nothing = run({ changes: [{ action: 'update_milestone', id: 'L9', title: 'x' }, { action: 'update_milestone', id: 'T1', title: 'x' }, { action: 'update_task', id: 'T1', title: 'Read' }] })
    expect(nothing.changes).toEqual([])
    expect(nothing.uncertainties).toEqual(['3 incomplete suggestions were left out.'])
  })
  it('lets a decision replace an older decision', () => {
    expect(one({ action: 'add_memory', category: 'decision', title: 'Modular', replaces: 'M1' }).payload).toMatchObject({ supersedes_id: 'mem-1' })
    expect(one({ action: 'add_memory', category: 'idea', title: 'Modular', replaces: 'M1' }).payload).not.toHaveProperty('supersedes_id')
  })
  it('links new milestones to new phases, but not to anything imaginary', () => {
    const { changes } = run({ changes: [{ action: 'add_phase', ref: 'new1', title: 'Build' }, { action: 'add_milestone', title: 'Skeleton', phase: 'new1' }, { action: 'add_milestone', title: 'Lost', phase: 'new7' }] })
    expect(changes[1].payload).toMatchObject({ phase_ref: 'new1' })
    expect(changes[2].payload).not.toHaveProperty('phase_ref')
  })
  it('drops impossible date ranges and unknown actions', () => {
    expect(one({ action: 'add_phase', title: 'P', start_date: '2027-03-01', end_date: '2027-02-01' }).payload).not.toHaveProperty('start_date')
    expect(run({ changes: [{ action: 'delete_project' }, null, 'x'] }).changes).toEqual([])
  })
})
