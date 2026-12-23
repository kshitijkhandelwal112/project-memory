// Makes the pictures for the README: SCREENSHOTS=1 npx playwright test screenshots
// Everything shown is an invented demo project. It is brought in through "Restore a backup".

import { expect, test } from '@playwright/test'
import { pack } from '../../src/backup/backup'
import { build } from '../../src/data/actions'
import type { ProjectData } from '../../src/data/types'
import { chatScreenshot, go, pdf } from './helpers'

test.skip(!process.env.SCREENSHOTS, 'only on request')
test.use({ deviceScaleFactor: 1.5, viewport: { width: 1360, height: 860 }, contextOptions: { reducedMotion: 'reduce' } })
const date = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)

test('README pictures', async ({ page, browser }) => {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const png = await chatScreenshot(browser, [['Meera', 'endsem from monday, no way we finish the baseline by then'], ['Arjun', 'true. push it two weeks?'], ['Asha', 'ok two weeks, but then we skip distance 9'], ['Meera', 'fine']])
  const paper = await pdf(browser, '<h1>Sparse blossom</h1><p>Notes on fast matching decoders. PyMatching 2 decodes about a million errors per second per core.</p>')
  const chatFile = build('files', id, { name: 'exam-week-chat.png', type: 'image/png', size: png.length })
  const paperFile = build('files', id, { name: 'sparse-blossom-notes.pdf', type: 'application/pdf', size: paper.length, description: 'Speed of matching decoders', text: 'PyMatching 2 decodes about a million errors per second per core.' })
  const e = (values: object) => build('entries', id, values)
  const call = e({ title: 'Architecture call', date: date(-9), source: 'WhatsApp group', body: 'We compared Stim with writing our own simulator. Stim is much faster, everyone agreed. Meera sets up the repository.\nDistance 9 takes very long; we look at it after the first runs.' })
  const exam = e({ title: 'Exam week changes the plan', date: date(-1), source: 'WhatsApp group', body: 'The baseline moves by two weeks because of the end-semester exams. In exchange we skip distance 9.', file_ids: [chatFile.id] })
  const paperNote = e({ category: 'technical', title: 'PyMatching 2 is fast enough for distance 7', date: date(-6), body: 'About a million errors per second per core, so a laptop is enough.', file_ids: [paperFile.id] })
  const [research, simulation, report] = [
    build('phases', id, { title: 'Research', position: 1, start_date: date(-30), end_date: date(5), status: 'active' }),
    build('phases', id, { title: 'Simulation', position: 2, start_date: date(0), end_date: date(55) }),
    build('phases', id, { title: 'Report', position: 3, start_date: date(50), end_date: date(100) }),
  ]
  const m = (phase_id: string, position: number, title: string, values: object) => build('milestones', id, { phase_id, position, title, ...values })
  const baseline = m(simulation.id, 3, 'Baseline with matching', { start_date: date(-4), target_date: date(20), status: 'active', progress: 45, source_ids: [call.id] })
  const noise = m(research.id, 2, 'Noise model chosen', { start_date: date(-14), target_date: date(-2), status: 'active', progress: 60 })
  const data: ProjectData = {
    project: { id, name: 'Surface Code Decoders', description: 'Comparing two decoders for the rotated surface code', context: 'We simulate the rotated surface code under circuit-level noise and compare minimum-weight perfect matching with a correlated decoder. The result is a short report with reproducible code, due at the end of the semester. Three people, one laptop each.', created_at: now, updated_at: now, last_backup_at: null },
    entries: [call, exam, paperNote,
      e({ category: 'decision', title: 'Use Stim for circuit simulation', date: date(-9), body: 'Much faster than writing our own simulator.', source_ids: [call.id] }),
      e({ category: 'question', title: 'Do we need a cloud machine for the runs?', date: date(-3) }),
      e({ category: 'idea', title: 'Plot error rates against runtime', date: date(-4), body: 'One picture could show both the accuracy and the cost of each decoder.' }),
      e({ category: 'resource', title: 'Stim documentation', date: date(-8), source: 'https://github.com/quantumlib/Stim' })],
    files: [chatFile, paperFile], phases: [research, simulation, report],
    milestones: [m(research.id, 1, 'Literature review', { start_date: date(-30), target_date: date(-8), status: 'completed' }), noise, baseline,
      m(simulation.id, 4, 'Correlated decoder runs', { start_date: date(18), target_date: date(50) }), m(report.id, 5, 'Draft report', { start_date: date(52), target_date: date(80) }), m(report.id, 6, 'Final report and code', { target_date: date(98) })],
    tasks: [
      build('tasks', id, { title: 'Set up the repository', status: 'in_progress', due_date: date(3), milestone_id: baseline.id, source_ids: [call.id] }),
      build('tasks', id, { title: 'Run distances 3, 5 and 7', priority: 'high', due_date: date(12), milestone_id: baseline.id }),
      build('tasks', id, { title: 'Write one page on the noise model', status: 'blocked', due_date: date(-1), milestone_id: noise.id }),
      build('tasks', id, { title: 'Collect ten papers', status: 'completed' }),
    ],
  }
  const { zip } = await pack(data, async (f) => { const b = f === chatFile.id ? png : paper; return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer })
  const shoot = async (name: string, fullPage = false) => { await page.waitForTimeout(400); await page.screenshot({ path: `docs/images/${name}.png`, fullPage }) }

  await page.goto('/')
  await shoot('welcome')
  await page.getByLabel('Backup file').setInputFiles({ name: 'demo.zip', mimeType: 'application/zip', buffer: Buffer.from(await zip.arrayBuffer()) })
  await expect(page.getByRole('heading', { level: 1, name: 'Surface Code Decoders' })).toBeVisible()
  await page.waitForTimeout(4000) // until the "restored" message is gone
  await shoot('overview')
  for (const name of ['Memory', 'Roadmap', 'Tasks', 'Files']) { await go(page, name); await shoot(name.toLowerCase()) }
  await page.getByRole('button', { name: 'exam-week-chat.png', exact: true }).click()
  await shoot('file')
  await page.keyboard.press('Escape')
  await go(page, 'Backup and settings')
  await shoot('backup')

  await go(page, 'Ask Claude')
  await page.getByRole('checkbox', { name: /Exam week changes/ }).check()
  await shoot('claude-prompt')
  await page.goto('/#/'); // the restored project has new ids, so read them from the prompt
  await page.goBack()
  await page.getByRole('checkbox', { name: /Exam week changes/ }).check()
  const prompt = await page.getByLabel('Prompt', { exact: true }).inputValue()
  const find = (r: RegExp) => prompt.match(r)![1]
  const source = find(/material code="(M-\w{6})"/)
  await page.getByLabel("Claude's answer").fill(JSON.stringify({
    project: find(/(X-\w{6})/), summary: 'The baseline moves by two weeks and distance 9 is dropped. Whether to rent a cloud machine is still open.',
    uncertainties: ['It is not clear whether the final report date moves as well.'],
    changes: [
      { action: 'update_milestone', id: find(/(L-\w{6}) Baseline/), target_date: date(34), source, quote: 'The baseline moves by two weeks', reason: 'End-semester exams.' },
      { action: 'add_memory', category: 'decision', title: 'Skip distance 9', body: 'Traded for two extra weeks on the baseline.', source, quote: 'we skip distance 9' },
      { action: 'add_task', title: 'Remove distance 9 from the run script', milestone: find(/(L-\w{6}) Baseline/), priority: 'low', source },
    ],
  }))
  await page.getByRole('button', { name: 'Read the answer' }).click()
  await page.getByRole('heading', { name: /Review and save/ }).scrollIntoViewIfNeeded()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await shoot('claude-review')
  await page.setViewportSize({ width: 390, height: 800 })
  for (const name of ['Overview', 'Roadmap', 'Ask Claude']) {
    await page.getByRole('button', { name: 'Open menu' }).click()
    await go(page, name)
    await shoot(`phone-${name.toLowerCase().replace(' ', '-')}`)
  }
  await page.getByRole('button', { name: 'Open menu' }).click()
  await shoot('phone-menu')
})
