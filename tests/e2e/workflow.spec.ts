// The complete workflow, in one browser, on the finished build:
// create -> context -> files -> summary -> prompt -> answer -> memory -> roadmap -> tasks -> backup -> restore

import { expect, test, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { addEntry, APP, chatScreenshot, docx, go, pdf } from './helpers'

test.describe.configure({ mode: 'serial' })
let page: Page
let screenshot: Buffer, paper: Buffer
let prompt = ''
let backup = ''
const problems: string[] = []
const outside: string[] = []
const code = (title: string) => prompt.match(new RegExp(`([MPLT]-[0-9a-f]{6})[^\\n]*${title}`))![1]
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')

test.beforeAll(async ({ browser }) => {
  screenshot = await chatScreenshot(browser, [['Arjun', 'so we use Stim, agreed?'], ['Meera', 'yes, final'], ['Meera', 'I will set up the repo by 5 Jan']])
  paper = await pdf(browser, '<h1>Sparse blossom</h1><p>PyMatching decodes one million errors per second per core.</p>')
  page = await (await browser.newContext({ acceptDownloads: true })).newPage()
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  page.on('request', (r) => ![APP, 'data:', 'blob:'].some((own) => r.url().startsWith(own)) && outside.push(r.url()))
})
test.afterAll(() => {
  expect(problems).toEqual([])
  expect(outside).toEqual([]) // nothing ever left the browser
})

test('1. create a project with context', async () => {
  await page.goto('./')
  await page.getByRole('link', { name: 'Create a project' }).click()
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('alert')).toHaveText('Give the project a name.')
  await page.getByLabel('Name').fill('QEC Research')
  await page.getByLabel('Short description').fill('Decoders for the surface code')
  await page.getByLabel('Context').fill('We compare two decoders for the surface code. One semester.')
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByText('We compare two decoders')).toBeVisible()
})

test('2. upload a screenshot, a PDF and a document with a discussion summary', async () => {
  await addEntry(page, {
    title: 'Architecture call', source: 'WhatsApp group', text: 'Arjun and Meera agreed on Stim for the simulation. Distance 9 is still open.', date: '2026-12-15',
    files: [{ name: 'chat.png', mimeType: 'image/png', buffer: screenshot }, { name: 'paper.pdf', mimeType: 'application/pdf', buffer: paper }],
  })
  await go(page, 'Files')
  await page.getByLabel('Files to store').setInputFiles([
    { name: 'notes.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await docx('Our supervisor wants a small scope') },
    { name: 'data.bin', mimeType: 'application/octet-stream', buffer: Buffer.from([0, 1, 2, 255]) },
  ])
  await expect(page.getByText('4 originals in this browser')).toBeVisible()
})

test('3. preview files and connect them to entries', async () => {
  await page.getByRole('button', { name: 'paper.pdf', exact: true }).click()
  await expect(page.getByAltText('Page 1 of paper.pdf')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'chat.png', exact: true }).click()
  const image = page.getByAltText('Preview of chat.png')
  await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(840)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'data.bin', exact: true }).click()
  await expect(page.getByText('no preview')).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'notes.docx', exact: true }).click()
  await expect(page.getByText('Our supervisor wants a small scope')).toBeVisible()
  await page.getByLabel('Attach to an entry').selectOption('Architecture call')
  await page.getByRole('button', { name: 'Attach', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Architecture call' })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'More for chat.png' }).click()
  await page.getByRole('menuitem', { name: 'Download' }).click()
  expect(sha(await readFile(await (await download).path()))).toBe(sha(screenshot))
})

test('4. build a roadmap by hand', async () => {
  await go(page, 'Roadmap')
  await page.getByRole('button', { name: 'Add the first phase' }).click()
  await page.getByLabel('Title').fill('Research')
  await page.getByLabel('Starts').fill('2026-12-01')
  await page.getByLabel('Ends').fill('2027-01-20')
  await page.getByRole('button', { name: 'Save phase' }).click()
  for (const [title, date] of [['Literature review', '2027-01-05'], ['Baseline', '2027-01-20']]) {
    await page.getByRole('button', { name: 'Add milestone', exact: true }).click()
    await page.getByLabel('Title').fill(title)
    await page.getByLabel('Phase').selectOption('Research')
    await page.getByLabel('Target date').fill(date)
    await page.getByRole('button', { name: 'Save milestone' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
  }
  await expect(page.getByRole('region', { name: /Timeline/ }).getByText('Baseline').first()).toBeVisible()
})

test('5. generate a prompt and copy it', async () => {
  await go(page, 'Ask Claude')
  await expect(page.getByText('Choose at least one entry above.')).toBeVisible()
  await page.getByRole('checkbox', { name: /Architecture call/ }).check()
  await expect(page.getByText('Attach these files to your message in Claude')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download chat.png' })).toBeVisible()
  await page.getByRole('button', { name: 'Copy prompt' }).click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  prompt = await page.evaluate(() => navigator.clipboard.readText())
  for (const part of ['We compare two decoders', 'Distance 9 is still open', 'one million errors per second', 'small scope', '[Attached file: chat.png]', 'Baseline']) expect(prompt).toContain(part)
})

test('6. paste an answer, review it, correct it, save it', async () => {
  const source = prompt.match(/material code="(M-[0-9a-f]{6})"/)![1]
  const answer = {
    project: prompt.match(/X-[0-9a-f]{6}/)![0], summary: 'Stim is agreed. Distance 9 is open.', uncertainties: ['Who sets up the repository?'],
    changes: [
      { action: 'add_memory', category: 'decision', title: 'Use Stim for the simulation', body: 'Agreed by both.', source, quote: 'agreed on Stim' },
      { action: 'add_memory', category: 'question', title: 'Do we need distance 9?', source, quote: 'Distance 9 is still open' },
      { action: 'add_memory', category: 'decision', title: 'Rent a cloud machine', source, quote: 'let us rent a server' },
      { action: 'add_phase', ref: 'new1', title: 'Simulation', start_date: '2027-01-15', end_date: '2027-03-01' },
      { action: 'add_milestone', ref: 'new2', phase: 'new1', title: 'First runs', target_date: '2027-02-01', source },
      { action: 'add_task', title: 'Set up the repo', due_date: '2027-01-05', priority: 'high', milestone: 'new2', source },
      { action: 'update_milestone', id: code('Baseline'), target_date: '2027-02-03', reason: 'The simulation starts later.' },
      { action: 'update_task', id: 'T-000000', title: 'Does not exist' },
    ],
  }
  const box = page.getByLabel("Claude's answer")
  await box.fill('I cannot do that')
  await page.getByRole('button', { name: 'Read the answer' }).click()
  await expect(page.getByRole('alert')).toContainText('no JSON')
  await box.fill(`Here is the analysis.\n\`\`\`json\n${JSON.stringify(answer, null, 1)}\n\`\`\``)
  await page.getByRole('button', { name: 'Read the answer' }).click()
  await expect(page.getByText('1 item was left out')).toBeVisible()
  await expect(page.getByRole('listitem').getByText('Who sets up the repository?')).toBeVisible()
  // The quote is invented, but it might be in the screenshot, which the app cannot read. It says so.
  await expect(page.getByRole('listitem').filter({ hasText: 'let us rent a server' }).getByText('cannot check this quote')).toBeVisible()
  await page.getByRole('checkbox', { name: 'Select: Rent a cloud machine' }).uncheck()

  await page.getByRole('button', { name: 'Edit suggestion: Set up the repo' }).click()
  await page.getByRole('dialog').getByLabel('Title').fill('Set up the Git repository')
  await page.getByRole('button', { name: 'Keep changes' }).click()
  await page.getByRole('button', { name: 'Save 6 of 7' }).click()
  await expect(page.getByText('6 changes saved.', { exact: false })).toBeVisible()

  // Reading the same answer again must not quietly create everything twice.
  await box.fill(JSON.stringify(answer))
  await page.getByRole('button', { name: 'Read the answer' }).click()
  await expect(page.getByText('Already exists')).toHaveCount(4)
  await box.fill('')
})

test('7. the results are in memory, roadmap and tasks, linked to their source', async () => {
  await go(page, 'Memory')
  await page.getByRole('navigation', { name: 'Categories' }).getByRole('button', { name: 'Decisions' }).click()
  await expect(page.getByText('Rent a cloud machine')).toBeHidden()
  await page.getByRole('button', { name: 'Use Stim for the simulation' }).click()
  await page.getByRole('dialog').getByRole('link', { name: 'Architecture call' }).click()
  const used = page.getByRole('dialog', { name: 'Architecture call' })
  await expect(used.getByRole('link', { name: 'First runs' })).toBeVisible()
  await expect(used.getByRole('link', { name: 'Set up the Git repository' })).toBeVisible()
  await page.keyboard.press('Escape')
  await go(page, 'Roadmap')
  await expect(page.getByRole('heading', { name: 'Simulation' })).toBeVisible()
  await expect(page.getByText('Target 3 Feb 2027')).toBeVisible()
})

test('8. edit, delete and resolve entries', async () => {
  await addEntry(page, { title: 'Wrong note', category: 'idea', text: 'typo' })
  await page.getByRole('button', { name: 'Wrong note' }).click()
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Text').fill('Use a GPU')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('dialog').getByText('Use a GPU')).toBeVisible()
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Delete entry' }).click()
  await page.getByRole('button', { name: 'Delete entry' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByText('Wrong note')).toHaveCount(0)
  await page.getByRole('button', { name: 'Do we need distance 9?' }).click()
  await page.getByRole('button', { name: 'Mark as resolved' }).click()
  await expect(page.getByRole('dialog').getByText('Resolved')).toBeVisible()
  await page.keyboard.press('Escape')
})

test('9. typed text is not lost by accident', async () => {
  await go(page, 'Memory')
  await page.getByRole('button', { name: 'Add entry' }).click()
  await page.getByLabel('Title').fill('Half written')
  await page.mouse.click(5, 5)
  await page.keyboard.press('Escape')
  await expect(page.getByText('Leave without saving?')).toBeVisible()
  await page.getByRole('button', { name: 'Go on writing' }).click()
  await expect(page.getByLabel('Title')).toHaveValue('Half written')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
})

test('10. reorder, progress and completion on the roadmap', async () => {
  await go(page, 'Roadmap')
  const order = () => page.getByRole('button', { name: /^Move .* up$/ }).evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')!.slice(5, -3)))
  await page.getByRole('button', { name: 'Move Baseline up' }).click()
  await expect.poll(order).toEqual(['Research', 'Baseline', 'Literature review', 'Simulation', 'First runs'])
  await page.getByRole('button', { name: 'Move Literature review down' }).click() // over the edge, into the next phase
  await expect.poll(order).toEqual(['Research', 'Baseline', 'Simulation', 'Literature review', 'First runs'])
  await page.getByRole('button', { name: 'Move Simulation up' }).click()
  await expect.poll(order).toEqual(['Simulation', 'Literature review', 'First runs', 'Research', 'Baseline'])
  await page.locator('li').getByRole('button', { name: 'Baseline', exact: true }).click()
  await page.getByLabel(/^Progress/).fill('40')
  await page.getByRole('dialog').getByLabel('Status').selectOption('active')
  await page.getByRole('button', { name: 'Save milestone' }).click()
  await expect(page.locator('li').filter({ hasText: 'Baseline' }).getByText('40%')).toBeVisible()
  await page.getByRole('checkbox', { name: 'Completed: Literature review' }).click()
  await expect(page.getByRole('checkbox', { name: 'Completed: Literature review' })).toBeChecked()
})

test('11. tasks with deadline, priority and milestone', async () => {
  await go(page, 'Tasks')
  await page.getByRole('button', { name: 'Add task' }).click()
  await page.getByLabel('Title').fill('Read the paper')
  await page.getByLabel('Due').fill('2020-01-01')
  await page.getByLabel('Priority').selectOption('high')
  await page.getByRole('dialog').getByLabel('Milestone').selectOption('Baseline')
  await page.getByRole('dialog').getByRole('button', { name: 'Add task' }).click()
  await expect(page.getByText('Was due 1 Jan 2020')).toBeVisible()
  await page.getByRole('checkbox', { name: 'Completed: Read the paper' }).click()
  await expect(page.getByText('Completed 1')).toBeVisible()
  await page.getByLabel('Milestone', { exact: true }).selectOption('First runs')
  await expect(page.getByRole('button', { name: 'Set up the Git repository' })).toBeVisible()
})

test('12. search, with filters for category and date', async () => {
  await page.keyboard.press('Control+k')
  const results = page.getByRole('list', { name: 'Results' })
  await page.getByRole('searchbox', { name: 'Search' }).fill('million errors') // only inside the PDF
  await expect(results.getByText('paper.pdf')).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search' }).fill('stim')
  await page.getByLabel('Kind').selectOption('decision')
  await expect(results.getByRole('button')).toHaveCount(1)
  await page.getByLabel('To date').fill('2026-12-01')
  await expect(page.getByText('Nothing found.')).toBeVisible()
  await page.getByLabel('To date').fill('2026-12-31')
  await page.getByRole('searchbox', { name: 'Search' }).press('Enter')
  await expect(page.getByRole('dialog', { name: 'Use Stim for the simulation' })).toBeVisible()
  await page.keyboard.press('Escape')
})

test('13. everything survives closing the tab', async () => {
  const url = page.url().replace(/\/memory.*/, '')
  await page.goto('about:blank')
  await page.goto(url)
  await expect(page.getByRole('link', { name: 'Use Stim for the simulation' }).first()).toBeVisible()
})

test('14. back up', async () => {
  await expect(page.getByText('This project has no backup yet.')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^QEC-Research-backup-\d{4}-\d\d-\d\d\.zip$/)
  backup = await file.path()
  await expect(page.getByText('This project has no backup yet.')).toBeHidden()
  await expect(page.getByText('Last backup just now').first()).toBeVisible()
  const zip = await JSZip.loadAsync(await readFile(backup))
  expect(sha(await zip.file('files/001-chat.png')?.async('nodebuffer') ?? await zip.file(/chat\.png$/)[0].async('nodebuffer'))).toBe(sha(screenshot))
  expect(await zip.file('memory.md')!.async('string')).toContain('Use Stim for the simulation')
})

test('15. delete the project, then restore it completely', async () => {
  await go(page, 'Backup and settings')
  await page.getByRole('button', { name: 'Delete project' }).click()
  await page.getByLabel('Type the project name to confirm').fill('QEC Research')
  await page.getByRole('dialog').getByRole('button', { name: 'Delete project' }).click()
  await expect(page.getByRole('link', { name: 'Create a project' })).toBeVisible()
  const left = await page.evaluate(() => new Promise<number>((done) => {
    const open = indexedDB.open('project-memory')
    open.onsuccess = () => {
      const stores = [...open.result.objectStoreNames]
      const tx = open.result.transaction(stores)
      let total = 0
      stores.forEach((s) => { const c = tx.objectStore(s).count(); c.onsuccess = () => { total += c.result } })
      tx.oncomplete = () => { open.result.close(); done(total) }
    }
  }))
  expect(left).toBe(0)

  await page.getByLabel('Backup file').setInputFiles(backup)
  await expect(page.getByRole('heading', { level: 1, name: 'QEC Research' })).toBeVisible()
  await go(page, 'Roadmap')
  await expect(page.locator('li').filter({ hasText: 'Baseline' }).getByText('40%')).toBeVisible()
  await go(page, 'Memory')
  await page.getByRole('button', { name: 'Architecture call', exact: true }).click()
  await expect(page.getByAltText('Page 1 of paper.pdf')).toBeVisible()
  await expect(page.getByAltText('Preview of chat.png')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download chat.png' }).click()
  expect(sha(await readFile(await (await download).path()))).toBe(sha(screenshot))
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Set up the Git repository' })).toBeVisible()
})

test('16. restoring next to an existing project keeps both; a wrong file changes nothing', async () => {
  await page.goto('./#/')
  await page.getByLabel('Backup file').setInputFiles(backup)
  await expect(page.getByRole('heading', { level: 1, name: /^QEC Research \(restored / })).toBeVisible()
  await page.goto('./#/')
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await page.getByLabel('Backup file').setInputFiles({ name: 'x.zip', mimeType: 'application/zip', buffer: Buffer.from('nope') })
  await expect(page.getByRole('alert')).toContainText('not a readable ZIP')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listitem')).toHaveCount(2)
})
