// Makes the pictures for the README: SCREENSHOTS=1 npx playwright test screenshots
// Everything shown is an invented demo project, stored in the local test backend.

import { test, type Page } from '@playwright/test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { admit, aiProposal, newBrowser, newProject, ok } from '../db/helpers'

test.skip(!process.env.SCREENSHOTS, 'only on request')

const date = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

async function demo(owner: SupabaseClient) {
  const project = await newProject(owner, 'Surface Code Decoders', 'We are building a small research project on quantum error correction. Three members, one semester.')
  const id = project.project_id
  const [arjun, meera] = [await newBrowser(), await newBrowser()]
  const arjunId = await admit(owner, arjun, project, 'Arjun Nair')
  const meeraId = await admit(owner, meera, project, 'Meera Iyer')
  await owner.rpc('rename_me', { p_project: id, p_display_name: 'Asha Rao' })
  await ok(owner.from('projects').update({
    description: 'Comparing two decoders for the rotated surface code', category: 'Research',
    overview: 'We simulate the rotated surface code under circuit-level noise and compare minimum-weight perfect matching with a correlated decoder. The result is a short report with reproducible code, due at the end of the semester.',
  }).eq('id', id).select('id'))

  const source = async (who: SupabaseClient, kind: string, title: string, body: string) =>
    (await ok(who.from('sources').insert({ project_id: id, kind, title, body }).select('id').single())).id as string
  const chat = await source(arjun, 'whatsapp', 'Architecture call, Tuesday', 'Arjun: so we use Stim for the simulation, agreed?\nMeera: yes, it is much faster than writing our own\nAsha: ok final\nMeera: I will set up the repo by the weekend\nArjun: do we also need distance 9? takes forever\nAsha: lets see after the first runs')
  const paper = await source(meera, 'document', 'Notes: Higgott and Gidney on sparse blossom', 'PyMatching 2 decodes about a million errors per second per core. Good enough for distance 7 on a laptop.')
  await source(owner, 'text', 'Feedback from our supervisor', 'Keep the scope small. Two decoders are enough. Explain the noise model clearly.')

  const first = await aiProposal(arjun, id, [chat], {
    title: 'Discussion processed: Architecture', summary: 'Stim agreed for simulation.',
    changes: [
      { kind: 'memory.create', source_id: chat, evidence: 'we use Stim for the simulation, agreed?', payload: { category: 'decision', title: 'Use Stim for circuit simulation', body: 'Much faster than writing our own simulator.', decided_on: date(-6) } },
      { kind: 'memory.create', source_id: paper, payload: { category: 'technical', title: 'PyMatching 2 is fast enough for distance 7', body: 'About a million errors per second per core.' } },
      { kind: 'memory.create', payload: { category: 'objective', title: 'Compare logical error rates of two decoders', body: 'Rotated surface code, distances 3 to 7, circuit-level noise.' } },
      { kind: 'memory.create', payload: { category: 'scope', title: 'Two decoders only', body: 'No neural decoders this semester.' } },
      { kind: 'memory.create', payload: { category: 'question', title: 'Do we need results for distance 9?' } },
      { kind: 'phase.create', payload: { ref: 'a', title: 'Research', start_date: date(-30), end_date: date(5), status: 'active' } },
      { kind: 'phase.create', payload: { ref: 'b', title: 'Simulation', start_date: date(0), end_date: date(55) } },
      { kind: 'phase.create', payload: { ref: 'c', title: 'Report', start_date: date(50), end_date: date(100) } },
      { kind: 'milestone.create', payload: { ref: 'm1', phase_ref: 'a', title: 'Literature review', start_date: date(-30), target_date: date(-8), status: 'completed' } },
      { kind: 'milestone.create', payload: { ref: 'm2', phase_ref: 'a', title: 'Noise model chosen', start_date: date(-14), target_date: date(-2), status: 'active' } },
      { kind: 'milestone.create', payload: { ref: 'm3', phase_ref: 'b', title: 'Baseline with matching', start_date: date(-4), target_date: date(20), status: 'active' } },
      { kind: 'milestone.create', payload: { ref: 'm4', phase_ref: 'b', title: 'Correlated decoder runs', start_date: date(18), target_date: date(50) } },
      { kind: 'milestone.create', payload: { ref: 'm5', phase_ref: 'c', title: 'Draft report', start_date: date(52), target_date: date(80) } },
      { kind: 'milestone.create', payload: { ref: 'm6', phase_ref: 'c', title: 'Final report and code', target_date: date(98) } },
      { kind: 'task.create', source_id: chat, payload: { milestone_ref: 'm3', title: 'Set up the repository', assignee_id: meeraId, due_date: date(3), status: 'in_progress' } },
      { kind: 'task.create', payload: { milestone_ref: 'm3', title: 'Run distances 3, 5 and 7', assignee_id: arjunId, due_date: date(12), priority: 'high' } },
      { kind: 'task.create', payload: { milestone_ref: 'm2', title: 'Write one page on the noise model', due_date: date(-1), status: 'blocked' } },
      { kind: 'task.create', payload: { milestone_ref: 'm1', title: 'Collect ten papers', assignee_id: meeraId, status: 'completed' } },
    ],
  })
  const changes = await ok(owner.from('proposal_changes').select('id').eq('proposal_id', first))
  await ok(owner.rpc('decide_proposal', { p_proposal: first, p_decisions: changes.map((c) => ({ change_id: c.id, decision: 'approve' })) }))
  const milestones = await ok(owner.from('milestones').select('id, title').eq('project_id', id))
  const milestone = (title: string) => milestones.find((m) => m.title === title)!.id
  await ok(owner.from('milestones').update({ progress: 45 }).eq('id', milestone('Baseline with matching')).select('id'))
  await ok(owner.from('milestones').update({ progress: 60 }).eq('id', milestone('Noise model chosen')).select('id'))
  await ok(owner.from('milestone_assignees').insert([{ project_id: id, milestone_id: milestone('Baseline with matching'), member_id: arjunId }, { project_id: id, milestone_id: milestone('Baseline with matching'), member_id: meeraId }]).select('member_id'))
  const [task] = await ok(owner.from('tasks').select('id').eq('title', 'Write one page on the noise model'))
  const [me] = await ok(owner.from('project_members').select('id').eq('role', 'owner').eq('project_id', id))
  await ok(owner.from('tasks').update({ assignee_id: me.id }).eq('id', task.id).select('id'))

  const second = await source(arjun, 'whatsapp', 'Exam week, Thursday night', 'Meera: endsem from monday, no way we finish the baseline by then\nArjun: true. push it two weeks?\nAsha: ok two weeks, but then we skip distance 9\nMeera: fine\nArjun: should we rent a cloud machine tho\nMeera: my laptop is enough i think\nArjun: not sure')
  await aiProposal(arjun, id, [second], {
    title: 'Discussion processed: Exam week', summary: 'The baseline moves by two weeks and distance 9 is dropped. Whether to rent a cloud machine is not settled.',
    points: [
      { type: 'decision', text: 'Skip distance 9.', evidence: 'ok two weeks, but then we skip distance 9', source_id: second },
      { type: 'plan_change', text: 'The baseline milestone moves by two weeks.', evidence: 'push it two weeks?', source_id: second },
      { type: 'disagreement', text: 'Arjun wants to rent a cloud machine, Meera thinks a laptop is enough.', evidence: 'should we rent a cloud machine tho', source_id: second },
    ],
    uncertainties: ['Arjun and Meera do not agree on a cloud machine.'], questions: ['Who decides whether to pay for a cloud machine, and what is the budget?'],
    changes: [
      { kind: 'milestone.update', target_id: milestone('Baseline with matching'), payload: { target_date: date(34) }, reason: 'End-semester exams start on Monday.', evidence: 'push it two weeks?', source_id: second },
      { kind: 'memory.create', payload: { category: 'decision', title: 'Skip distance 9', body: 'Traded for two extra weeks on the baseline.' }, evidence: 'ok two weeks, but then we skip distance 9', source_id: second },
      { kind: 'memory.create', payload: { category: 'question', title: 'Rent a cloud machine for the runs?', body: 'Arjun is in favour, Meera thinks a laptop is enough.' }, evidence: 'should we rent a cloud machine tho', source_id: second },
    ],
  })
  const dev = await newBrowser()
  await dev.rpc('request_to_join', { p_key: project.key, p_display_name: 'Dev Shah', p_message: 'Arjun told me you need help with plots' })
  return id
}

test('README pictures', async ({ browser }) => {
  const owner = await newBrowser()
  const id = await demo(owner)
  const session = JSON.stringify((await owner.auth.getSession()).data.session)
  const open = async (width: number, height: number) => {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1.5, reducedMotion: 'reduce' })
    await context.addInitScript((s) => localStorage.setItem('project-memory-session', s), session)
    return context.newPage()
  }
  const shoot = async (page: Page, path: string, name: string, fullPage = false) => {
    await page.goto(path)
    await page.waitForLoadState('networkidle').catch(() => {})
    await page.waitForTimeout(700)
    await page.screenshot({ path: `docs/images/${name}.png`, fullPage })
  }
  const page = await open(1360, 860)
  await page.goto(`/p/${id}/files`)
  await page.locator('input[type=file]').setInputFiles([
    { name: 'noise-model.md', mimeType: 'text/markdown', buffer: Buffer.from('# Noise model\nDepolarising noise after every gate, p = 0.1 to 1 percent.') },
    { name: 'baseline-d5.csv', mimeType: 'text/csv', buffer: Buffer.from('p,logical_error\n0.001,0.00004\n0.005,0.0049\n') },
    { name: 'run_matching.py', mimeType: 'text/x-python', buffer: Buffer.from('import stim, pymatching\n') },
  ])
  await page.getByText('run_matching.py', { exact: true }).waitFor()
  const visitor = await (await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1.5, reducedMotion: 'reduce' })).newPage()
  await shoot(visitor, '/', 'landing')
  for (const name of ['', 'assistant', 'review', 'memory', 'sources', 'decisions', 'roadmap', 'tasks', 'files', 'members', 'settings']) await shoot(page, `/p/${id}${name && `/${name}`}`, name || 'overview')
  const phone = await open(390, 800)
  for (const name of ['', 'review', 'roadmap', 'assistant', 'files']) await shoot(phone, `/p/${id}${name && `/${name}`}`, `phone-${name || 'overview'}`)
  await shoot(phone, '/', 'phone-landing', true)
})
