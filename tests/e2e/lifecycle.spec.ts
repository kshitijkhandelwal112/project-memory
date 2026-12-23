// The complete project lifecycle, with separate browsers for separate people:
// create -> invite -> submit -> process -> approve -> remember -> plan -> track -> export

import { expect, test, type Browser, type Page } from '@playwright/test'
import JSZip from 'jszip'
import { readFile } from 'node:fs/promises'

test.describe.configure({ mode: 'serial' })

let asha: Page, bilal: Page, chitra: Page // owner, member, owner of another project
let projectUrl = ''
const errors: string[] = []

async function person(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage()
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && /Content Security Policy|Uncaught/.test(m.text()) && errors.push(`${name}: ${m.text()}`))
  return page
}
const go = (page: Page, name: string) => page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name }).click()
const modelRequests = async () => (await (await fetch('http://127.0.0.1:4010/requests')).json()) as string[]
const ai = (mode: string) => fetch('http://127.0.0.1:4010/mode', { method: 'POST', body: mode })

/** Draws a chat like the ones people screenshot, as a real PNG. */
async function chatScreenshot(browser: Browser, lines: [string, string][], dark = false): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width: 420, height: 90 + lines.length * 74 }, deviceScaleFactor: 2 })
  const [bg, bubble, ink] = dark ? ['#0b141a', '#202c33', '#e9edef'] : ['#efeae2', '#ffffff', '#111b21']
  await page.setContent(`<body style="margin:0;padding:16px;background:${bg};color:${ink};font:16px/1.4 Arial">${lines
    .map(([who, text]) => `<div style="background:${bubble};border-radius:8px;padding:7px 11px;margin:8px 0;width:fit-content;max-width:330px"><b style="font-size:14px">${who}</b><br>${text}</div>`).join('')}</body>`)
  const image = await page.screenshot()
  await page.close()
  return image
}

test.beforeAll(async ({ browser }) => {
  await ai('normal')
  ;[asha, bilal, chitra] = [await person(browser, 'Asha'), await person(browser, 'Bilal'), await person(browser, 'Chitra')]
})
test.afterAll(() => expect(errors).toEqual([]))

test('A: create a project, let AI structure it, approve the result', async () => {
  await asha.goto('/')
  await asha.getByRole('link', { name: 'Create a project' }).click()
  await asha.getByLabel('Project name').fill('QEC Research')
  await asha.getByLabel('Your name').fill('Asha')
  await asha.getByLabel('Short description').fill('Decoders for the surface code')
  await asha.getByLabel('Tell the whole story').fill('We want to compare two decoders for the surface code. Three members. Not decided: the simulator.')
  await asha.getByRole('button', { name: 'Create project' }).click()

  await expect(asha.getByText(/^PM(-[0-9A-Z]{4}){4}$/)).toBeVisible()
  await asha.getByRole('button', { name: 'Review the suggestions' }).click()
  await expect(asha.getByText('Nothing here is part of the project yet')).toBeVisible()
  projectUrl = asha.url().replace(/\/review.*/, '')

  // Nothing is in the project before approval.
  await go(asha, 'Roadmap')
  await expect(asha.getByText('No roadmap yet')).toBeVisible()
  await go(asha, 'Review')
  await asha.getByRole('button', { name: 'Approve all 8' }).click()
  await expect(asha.getByText('Nothing to review')).toBeVisible()

  await go(asha, 'Roadmap')
  await expect(asha.getByRole('heading', { name: 'Research' })).toBeVisible()
  await expect(asha.getByText('Target 20 Jan 2027')).toBeVisible()
  await go(asha, 'Memory')
  await expect(asha.getByText('Compare two decoders')).toBeVisible()
  await asha.reload() // stored, not just on screen
  await expect(asha.getByText('Compare two decoders')).toBeVisible()
})

test('B: a friend asks to join and gets in only after approval', async () => {
  await go(asha, 'Members')
  const key = (await asha.getByText(/^PM(-[0-9A-Z]{4}){4}$/).textContent())!
  await bilal.goto(`/join#${key}`)
  await expect(bilal.getByLabel('Project key')).toHaveValue(key)
  await bilal.getByLabel('Your name').fill('Bilal')
  await bilal.getByRole('button', { name: 'Ask to join' }).click()
  await expect(bilal.getByText('Waiting for the leader')).toBeVisible()

  await bilal.goto(projectUrl)
  await expect(bilal.getByText('This browser has no access to that project')).toBeVisible()
  await bilal.goto('/join')

  // Arrives at the owner without a reload, and the answer arrives at the requester too.
  await expect(asha.getByText('1 person wants to join')).toBeVisible()
  await asha.getByRole('button', { name: 'Admit' }).click()
  await bilal.getByRole('link', { name: 'Open project' }).click()
  await expect(bilal.getByRole('heading', { name: 'QEC Research', level: 1 })).toBeVisible()
  await expect(bilal.getByText('compares two decoders for the surface code')).toBeVisible()
})

test('C: projects are isolated', async () => {
  await chitra.goto('/new')
  await chitra.getByLabel('Project name').fill('Secret AI Project')
  await chitra.getByLabel('Your name').fill('Chitra')
  await chitra.getByLabel('Short description').fill('Not for others')
  await chitra.getByRole('button', { name: 'Create project' }).click()
  await chitra.getByRole('link', { name: 'Open the project' }).click()
  await expect(chitra.getByText('This project is empty')).toBeVisible()
  const secret = chitra.url()

  for (const path of ['', '/memory', '/files', '/settings']) {
    await bilal.goto(secret + path)
    await expect(bilal.getByText('This browser has no access to that project')).toBeVisible()
  }
  await bilal.goto('/')
  await expect(bilal.getByRole('link', { name: 'QEC Research' })).toBeVisible()
  await expect(bilal.getByText('Secret AI Project')).toHaveCount(0)
})

test('D: chat screenshots become approved memory that cites them', async ({ browser }) => {
  await bilal.goto(`${projectUrl}/assistant`)
  await bilal.locator('input[type=file]').setInputFiles([
    { name: 'chat-1.png', mimeType: 'image/png', buffer: await chatScreenshot(browser, [['Asha', 'ok final: modular architecture, everyone fine?'], ['Bilal', 'yes agreed'], ['Dev', 'pizza at 8?']]) },
    { name: 'chat-2-dark.png', mimeType: 'image/png', buffer: await chatScreenshot(browser, [['Bilal', 'I will compare databases by Friday'], ['Asha', 'good, the database is not final yet']], true) },
  ])
  // The text was read in the browser and can be checked before it is sent.
  await expect(bilal.getByText(/Read \d+ words/)).toHaveCount(2, { timeout: 60_000 })
  await bilal.getByLabel('What was discussed').fill('Our latest discussion about the architecture. Please find the final decisions.')
  await bilal.getByRole('button', { name: 'Save and ask AI' }).click()
  await expect(bilal.getByRole('heading', { name: 'Discussion processed: Project architecture' })).toBeVisible({ timeout: 30_000 })
  await expect(bilal.getByText('Who makes the final choice of database?')).toBeVisible()

  // The member sees the suggestion but has no way to approve it.
  await bilal.getByRole('link', { name: 'Review 4 suggested changes' }).click()
  await expect(bilal.getByText('Use a modular architecture', { exact: true })).toBeVisible()
  await expect(bilal.getByRole('button', { name: /Approve/ })).toHaveCount(0)

  // The owner sees it without reloading. The unsupported "decision" is flagged and not preselected.
  await go(asha, 'Review')
  await expect(asha.getByText('No matching quote found in the source')).toBeVisible()
  await expect(asha.getByLabel('Select: Use MongoDB')).not.toBeChecked()

  // Edit one, reject one, approve the rest.
  const item = asha.getByRole('listitem').filter({ hasText: 'Compare databases' })
  await item.getByRole('button', { name: 'Edit' }).click()
  await asha.getByRole('dialog').getByLabel('Due').fill('2027-01-08')
  await asha.getByRole('button', { name: 'Keep changes' }).click()
  await asha.getByRole('listitem').filter({ hasText: 'Use MongoDB' }).getByRole('button', { name: 'Reject' }).click()
  await asha.getByRole('button', { name: 'Approve all 3' }).click()
  await expect(asha.getByText('Nothing to review')).toBeVisible()

  await go(bilal, 'Decisions')
  await expect(bilal.getByRole('button', { name: 'Use a modular architecture' })).toBeVisible()
  await expect(bilal.getByText('Use MongoDB')).toHaveCount(0)
  // Follow the evidence back to the original screenshot.
  await bilal.getByRole('link', { name: /^Discussion, / }).click()
  await expect(bilal.getByRole('img', { name: 'Preview of chat-1.png' })).toBeVisible()
  await expect(bilal.getByRole('dialog').getByRole('link', { name: 'Compare databases' })).toBeVisible()

  await bilal.goto(`${projectUrl}/tasks`)
  await expect(bilal.getByText('Due 8 Jan 2027')).toBeVisible()
})

test('E: a roadmap change by the owner reaches the member live', async () => {
  await bilal.goto(`${projectUrl}/roadmap`)
  await go(asha, 'Roadmap')
  await asha.getByRole('listitem').getByRole('button', { name: 'Literature review', exact: true }).click()
  await asha.getByLabel('Target date').fill('2027-01-25')
  await asha.getByRole('dialog').getByLabel('Status').selectOption('active')
  await asha.getByRole('dialog').getByLabel('Bilal').check()
  await asha.getByRole('button', { name: 'Save milestone' }).click()
  await expect(bilal.getByText('Target 25 Jan 2027')).toBeVisible()
  await expect(bilal.getByRole('listitem').filter({ hasText: 'Literature review' }).getByText('Active')).toBeVisible()

  await bilal.getByRole('button', { name: 'Move Simulator demo up' }).click() // crosses into the phase above
  await expect(asha.getByRole('button', { name: 'Move Literature review down' })).toBeEnabled()
  await asha.reload()
  await expect(asha.locator('section').filter({ has: asha.getByRole('heading', { name: 'Research' }) }).getByText('Simulator demo')).toBeVisible()
})

test('F: AI suggests a new date; only the owner can make it real', async () => {
  await bilal.goto(`${projectUrl}/assistant`)
  await bilal.getByLabel('What was discussed').fill('Exam week is brutal. Lets move the demo by two weeks.')
  await bilal.getByRole('button', { name: 'Save and ask AI' }).click()
  await bilal.getByRole('link', { name: 'Review 1 suggested change' }).click()
  await expect(bilal.getByText('6 Mar 2027')).toBeVisible()
  await bilal.goto(`${projectUrl}/roadmap`)
  await expect(bilal.getByText('Target 20 Feb 2027')).toBeVisible()

  // The owner changes the milestone first, so the suggestion is out of date and must say so.
  await go(asha, 'Roadmap')
  await asha.getByRole('listitem').getByRole('button', { name: 'Simulator demo', exact: true }).click()
  await asha.getByLabel('Target date').fill('2027-02-22')
  await asha.getByRole('button', { name: 'Save milestone' }).click()
  await expect(bilal.getByText('Target 22 Feb 2027')).toBeVisible()
  await go(asha, 'Review')
  await asha.getByRole('button', { name: 'Approve all 1' }).click()
  await expect(asha.getByText('Something changed in the meantime')).toBeVisible()
  await asha.getByRole('button', { name: 'Approve anyway' }).click()
  await expect(bilal.getByText('Target 6 Mar 2027')).toBeVisible()
})

test('G: two people work at the same time', async () => {
  await asha.goto(`${projectUrl}/tasks`)
  await bilal.goto(`${projectUrl}/tasks`)
  await expect(asha.getByText('Live updates on')).toBeVisible()
  await Promise.all([
    asha.getByLabel('Completed: List candidate papers').click(),
    (async () => {
      await bilal.getByRole('button', { name: 'Add task' }).click()
      await bilal.getByLabel('Title').fill('Write the abstract')
      await bilal.getByRole('dialog').getByRole('button', { name: 'Add task' }).click()
    })(),
  ])
  await expect(asha.getByRole('button', { name: 'Write the abstract' })).toBeVisible()
  await expect(bilal.getByText('Completed 1')).toBeVisible()

  // Both open the same task; the second save is warned instead of overwriting blindly.
  await asha.getByRole('button', { name: 'Write the abstract' }).click()
  await bilal.getByRole('button', { name: 'Write the abstract' }).click()
  await asha.getByRole('dialog').getByLabel('Title').fill('Write the abstract (Asha)')
  await asha.getByRole('button', { name: 'Save task' }).click()
  await expect(asha.getByRole('dialog')).toHaveCount(0)
  await bilal.getByRole('dialog').getByLabel('Description').fill('200 words')
  await bilal.getByRole('button', { name: 'Save task' }).click()
  await expect(bilal.getByText('Someone else changed this')).toBeVisible()
  await bilal.getByRole('button', { name: 'Cancel' }).click()
  await expect(bilal.getByRole('button', { name: 'Write the abstract (Asha)' })).toBeVisible()
})

test('files: upload, read, search, preview', async () => {
  await go(bilal, 'Files')
  const pdf = await bilal.context().newPage()
  await pdf.setContent('<h1>Decoder survey</h1><p>Minimum weight perfect matching is fast enough for distance seven.</p>')
  await bilal.locator('input[type=file]').setInputFiles([
    { name: 'survey.pdf', mimeType: 'application/pdf', buffer: await pdf.pdf() },
    { name: 'results.csv', mimeType: 'text/csv', buffer: Buffer.from('distance,error\n3,0.01\n') },
    { name: 'data.zip', mimeType: 'application/zip', buffer: await new JSZip().file('a.txt', 'a').generateAsync({ type: 'nodebuffer' }) },
  ])
  await pdf.close()
  await expect(bilal.getByRole('listitem').filter({ hasText: 'data.zip' })).toBeVisible()

  // Words inside the PDF are found by the other person's search.
  await expect(asha.getByRole('button', { name: /^Search/ }).first()).toBeVisible()
  await asha.keyboard.press('Control+k')
  await asha.getByRole('searchbox', { name: 'Search' }).fill('perfect matching')
  await asha.getByRole('button', { name: /survey.pdf/ }).click()
  await expect(asha.getByRole('img', { name: 'Page 1 of survey.pdf' })).toBeVisible()
  await asha.getByText('Text found in this file').click()
  await expect(asha.getByText('Minimum weight perfect matching')).toBeVisible()
  await asha.getByRole('button', { name: 'Close' }).click()
})

test('AI limits and failures are explained and nothing is lost', async () => {
  await ai('quota')
  await bilal.goto(`${projectUrl}/assistant`)
  await bilal.getByLabel('What was discussed').fill('Notes from the evening call about the report structure.')
  await bilal.getByRole('button', { name: 'Save and ask AI' }).click()
  await expect(bilal.getByRole('alert').getByText('Your material is saved')).toBeVisible()
  await ai('normal')
  await bilal.getByRole('alert').getByRole('button', { name: 'Try again' }).click()
  await expect(bilal.getByText('No changes suggested.').first()).toBeVisible()

  // The optional route: a picture that OCR cannot handle is read by the model.
  await bilal.locator('input[type=file]').setInputFiles({ name: 'blurry.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') })
  await bilal.getByRole('button', { name: 'Read with AI instead' }).click({ timeout: 60_000 })
  await bilal.getByText(/Read \d+ words/).click()
  await expect(bilal.getByLabel('Text read from blurry.png')).toHaveValue(/AI READ THIS IMAGE/)
})

test('the Worker refuses strangers', async ({ request }) => {
  const id = projectUrl.split('/').pop()!
  const body = { kind: 'roadmap', projectId: id, instruction: '' }
  expect((await request.post('/api/ai', { data: body })).status()).toBe(401)
  expect((await request.post('/api/ai', { data: body, headers: { authorization: 'Bearer nonsense' } })).ok()).toBe(false)
  const token = await chitra.evaluate(() => JSON.parse(localStorage.getItem('project-memory-session')!).access_token)
  const before = (await modelRequests()).length
  expect((await request.post('/api/ai', { data: body, headers: { authorization: `Bearer ${token}` } })).status()).toBe(403)
  expect((await modelRequests()).length).toBe(before) // the model was never asked
})

test('H: the backup contains the records and the original files', async () => {
  await go(asha, 'Settings')
  const download = asha.waitForEvent('download')
  await asha.getByRole('button', { name: 'Download full backup (ZIP)' }).click()
  const zip = await JSZip.loadAsync(await readFile(await (await download).path()))
  const names = Object.keys(zip.files)
  const backup = JSON.parse(await zip.file('project.json')!.async('string'))
  expect(backup.project.name).toBe('QEC Research')
  expect(backup.memory_entries.some((m: { title: string }) => m.title === 'Use a modular architecture')).toBe(true)
  expect(JSON.stringify(backup)).not.toContain('Secret AI Project')
  expect(backup.files).toHaveLength(5)
  for (const f of backup.files) expect(names).toContain(f.backup_path)
  const png = await zip.file(backup.files.find((f: { name: string }) => f.name === 'chat-1.png').backup_path)!.async('nodebuffer')
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect(await zip.file('memory.md')!.async('string')).toMatch(/Use a modular architecture[\s\S]*Sources: "Discussion/)
  expect(await zip.file('roadmap-and-tasks.md')!.async('string')).toContain('Simulator demo')
})

test('removing a member closes the door while they are inside', async () => {
  await go(asha, 'Members')
  await asha.getByRole('button', { name: 'Options for Bilal' }).click()
  await asha.getByRole('menuitem', { name: 'Remove' }).click()
  await asha.getByRole('button', { name: 'Remove member' }).click()
  await expect(asha.getByText('No longer members: Bilal')).toBeVisible()
  await bilal.reload()
  await expect(bilal.getByText('This browser has no access to that project')).toBeVisible()
})

test('deleting a project removes it with its files', async () => {
  await go(asha, 'Settings')
  await asha.getByRole('button', { name: 'Delete project' }).click()
  await asha.getByLabel('Type the project name to confirm').fill('QEC Research')
  await asha.getByRole('dialog').getByRole('button', { name: 'Delete project' }).click()
  await expect(asha).toHaveURL('/')
  await asha.goto(projectUrl)
  await expect(asha.getByText('This browser has no access to that project')).toBeVisible()
})
