import { describe, expect, it } from 'vitest'
import { interpret, parseJson, realDate, toChanges } from '../../src/claude/answer'
import { buildPrompt } from '../../src/claude/prompt'
import type { Entry, Milestone, Phase, Task } from '../../src/data/types'
import { sample } from './sample'

const data = sample()
const read = (changes: unknown[], more = {}) => interpret(JSON.stringify({ project: 'X-aaaaaa', changes, ...more }), data)
const one = (change: object) => read([change]).suggestions[0]

describe('the prompt', () => {
  const chat = data.entries[0]
  it('contains the context, the codes of existing records and the whole material', () => {
    const { text, attach } = buildPrompt(data, { kind: 'material', entries: [chat], request: 'Look for dates' })
    for (const part of ['Compare two decoders.', 'X-aaaaaa', 'M-ddd111', 'P-eee111', 'L-bbb111', 'T-abc111', 'code="M-ccc111"', chat.body, 'the demo moved to friday', 'Look for dates']) expect(text).toContain(part)
    expect(attach).toEqual([])
  })
  it('asks to attach images, whose content it cannot include', () => {
    const { text, attach } = buildPrompt(data, { kind: 'material', entries: [data.entries[1]], request: '' })
    expect(attach.map((f) => f.id)).toEqual(['f1f1f1-file'])
    expect(text).toContain('[Attached file: chat 1.png]')
  })
  it('says so when a long file is cut', () => {
    const long = sample()
    long.files[1].text = 'word '.repeat(20_000)
    expect(buildPrompt(long, { kind: 'material', entries: [long.entries[0]], request: '' }).shortened).toEqual(['chat 1.png'])
  })
})

describe('reading the answer', () => {
  it('finds the JSON inside code fences and chatter, and forgives trailing commas', () => {
    expect(parseJson('Here you go:\n```json\n{"changes": [],}\n```\nAnything else?')).toEqual({ changes: [] })
  })
  it('explains what is wrong with unusable text', () => {
    expect(() => parseJson('Sorry, I cannot')).toThrow('no JSON')
    expect(() => parseJson('{"changes": [{"action": "add_')).toThrow('no JSON')
    expect(() => parseJson('{"changes": [{"a": 1} {"b": 2}]}')).toThrow('mistake')
    expect(() => interpret('{"hello": 1}', data)).toThrow('changes')
  })
  it('accepts only dates that exist', () => {
    expect(realDate('2027-02-28')).toBe('2027-02-28')
    for (const bad of ['2027-02-30', '5 Jan', '', null]) expect(realDate(bad)).toBeUndefined()
  })
  it('warns when the answer belongs to another project', () => {
    expect(read([], { project: 'X-123456' }).warnings[0]).toContain('different project')
    expect(read([]).warnings).toEqual([])
  })
  it('leaves out broken items, counts them, and keeps the rest', () => {
    const answer = read([null, 'x', { action: 'delete_project' }, { action: 'add_task' }, { action: 'update_task', id: 'T-999999', title: 'x' }, { action: 'update_task', id: 'T-abc111', title: 'Read the paper' }, { action: 'add_task', title: 'Good' }])
    expect(answer.suggestions.map((s) => s.values.title)).toEqual(['Good'])
    expect(answer.warnings[0]).toContain('6 items')
  })
})

describe('evidence', () => {
  it('finds a quote in the entry or in the text of its files, whatever the punctuation', () => {
    expect(one({ action: 'add_memory', category: 'decision', title: 'Stim', quote: 'OK, final: we use Stim', source: 'M-ccc111' })).toMatchObject({ quoteCheck: 'found', source: 'ccc111-chat' })
    expect(one({ action: 'add_task', title: 'Demo', quote: 'demo moved to Friday', source: 'M-ddd111' })).toMatchObject({ quoteCheck: 'found', source: 'ccc111-chat' })
  })
  it('marks invented quotes, and admits when it cannot know', () => {
    expect(one({ action: 'add_memory', category: 'decision', title: 'Mongo', quote: 'everyone loves Mongo', source: 'M-ccc111' }).quoteCheck).toBe('missing')
    expect(one({ action: 'add_memory', category: 'decision', title: 'Mongo', quote: 'everyone loves Mongo', source: 'M-ccc222' }).quoteCheck).toBe('unknown')
  })
})

describe('suggestions', () => {
  it('keeps only real differences of an update', () => {
    expect(one({ action: 'update_milestone', id: 'L-bbb111', title: 'Baseline', target_date: '2027-01-24', status: '' }).values).toEqual({ target_date: '2027-01-24' })
  })
  it('ignores a date that would put the start after the end', () => {
    expect(read([{ action: 'update_phase', id: 'P-eee111', start_date: '2027-05-01' }]).suggestions).toEqual([])
  })
  it('notices records that exist already, also within the same answer', () => {
    expect(one({ action: 'add_task', title: 'read the PAPER' }).duplicate).toBe(true)
    expect(read([{ action: 'add_task', title: 'New' }, { action: 'add_task', title: 'New' }]).suggestions.map((s) => s.duplicate)).toEqual([false, true])
  })
  it('notices when a long text would be replaced by a short one', () => {
    expect(one({ action: 'update_memory', id: 'M-ddd111', body: 'Short' }).shortens).toBe(true)
  })
})

describe('saving', () => {
  it('links new milestones and tasks to new parents, whatever the order, and to their source', () => {
    const { suggestions } = read([
      { action: 'add_task', title: 'Set up the repo', milestone: 'new2', source: 'M-ccc111', due_date: '2027-01-05' },
      { action: 'add_milestone', ref: 'new2', phase: 'new1', title: 'Skeleton' }, { action: 'add_phase', ref: 'new1', title: 'Build' },
    ])
    const rows = Object.fromEntries(toChanges(data, suggestions).changes.map((c) => ('put' in c ? [c.put, c.row] : [])))
    const [phase, milestone, task] = [rows.phases as Phase, rows.milestones as Milestone, rows.tasks as Task]
    expect(phase.position).toBe(2)
    expect(milestone.phase_id).toBe(phase.id)
    expect(task).toMatchObject({ milestone_id: milestone.id, source_ids: ['ccc111-chat'], due_date: '2027-01-05', status: 'not_started', completed_at: null })
  })
  it('saves a milestone without its phase if the phase was not chosen', () => {
    const { suggestions } = read([{ action: 'add_phase', ref: 'new1', title: 'Build' }, { action: 'add_milestone', phase: 'new1', title: 'Skeleton' }])
    expect(toChanges(data, [suggestions[1]]).changes).toMatchObject([{ put: 'milestones', row: { phase_id: null } }])
  })
  it('changes only the named fields of an existing record', () => {
    const { suggestions } = read([{ action: 'update_memory', id: 'M-ddd111', title: 'Use Stim instead', source: 'M-ccc222' }, { action: 'update_context', context: 'New context' }])
    const { changes, context } = toChanges(data, suggestions)
    const row = (changes[0] as unknown as { row: Entry }).row
    expect(row).toMatchObject({ id: 'ddd111-decision', title: 'Use Stim instead', body: 'x'.repeat(400), date: '2026-12-02', source_ids: ['ccc111-chat', 'ccc222-picture'] })
    expect(context).toBe('New context')
  })
})
