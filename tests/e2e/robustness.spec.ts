import { expect, test } from '@playwright/test'
import { addEntry, createProject, go, pdf } from './helpers'

test('projects are independent of each other', async ({ page }) => {
  await createProject(page, 'Alpha')
  await addEntry(page, { title: 'Only in Alpha' })
  const alpha = page.url().match(/p\/([^/?]+)/)![1]
  await createProject(page, 'Beta')
  await go(page, 'Memory')
  await expect(page.getByText('Nothing recorded yet')).toBeVisible()
  await page.getByLabel('Switch project').selectOption('Alpha')
  await go(page, 'Memory')
  await expect(page.getByText('Only in Alpha')).toBeVisible()
  expect(page.url()).toContain(alpha)
  await go(page, 'Backup and settings')
  await page.getByLabel('Name').fill('Alpha renamed')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByLabel('Switch project')).toContainText('Alpha renamed')
})

test('works without internet after the first visit, including PDF preview and backup', async ({ page, context, browser }) => {
  const file = await pdf(browser, '<p>Offline text</p>')
  await page.goto('/')
  // Wait until the offline copy is complete and in charge.
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await context.setOffline(true)
  await page.reload()
  await createProject(page, 'On the train')
  await addEntry(page, { title: 'With a PDF', files: [{ name: 'a.pdf', mimeType: 'application/pdf', buffer: file }] })
  await page.getByRole('button', { name: 'With a PDF' }).click()
  await expect(page.getByAltText('Page 1 of a.pdf')).toBeVisible()
  await page.getByText('Text for search').click()
  await expect(page.getByText('Offline text')).toBeVisible()
  await page.keyboard.press('Escape')
  await go(page, 'Backup and settings')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download backup' }).click()
  await download
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Backup and settings' })).toBeVisible()
})

test('a full disk: nothing is half saved, the text stays in the form', async ({ page, context }) => {
  // Set before the first write, because Chrome remembers the free space for a while.
  const cdp = await context.newCDPSession(page)
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: 'http://localhost:5173', quotaSize: 8_000_000 })
  await createProject(page, 'Full disk')
  await go(page, 'Memory')
  await page.getByRole('button', { name: 'Add entry' }).click()
  await page.getByLabel('Title').fill('Too big')
  await page.getByLabel('Files for this entry').setInputFiles({ name: 'big.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(12_000_000, 7) })
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('alert')).toContainText('no room left')
  await expect(page.getByLabel('Title')).toHaveValue('Too big')
  await expect(page.getByText('big.bin')).toBeVisible()
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: 'http://localhost:5173' })
  await page.getByRole('button', { name: 'Save' }).click() // the same form, once there is room
  await expect(page.getByRole('dialog')).toBeHidden()
  await go(page, 'Files')
  await expect(page.getByText('1 original in this browser')).toBeVisible()
})

test('two tabs show the same state, and a deleted project cannot be written to', async ({ page, context }) => {
  await createProject(page, 'Two tabs')
  const second = await context.newPage()
  await second.goto(page.url())
  await addEntry(page, { title: 'From the first tab' })
  await expect(second.getByRole('link', { name: 'From the first tab' }).first()).toBeVisible()
  await second.getByRole('button', { name: 'Add entry' }).click()
  await go(page, 'Backup and settings')
  await page.getByRole('button', { name: 'Delete project' }).click()
  await page.getByLabel('Type the project name to confirm').fill('Two tabs')
  await page.getByRole('dialog').getByRole('button', { name: 'Delete project' }).click()
  await expect(second.getByText('This project is not in this browser')).toBeVisible()
})

test('says so when the browser has no storage', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(IDBFactory.prototype, 'open', { value: () => { throw new DOMException('no', 'SecurityError') } }))
  await page.goto('/')
  await expect(page.getByText('The browser blocked local storage.')).toBeVisible()
})

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await createProject(page, 'Pocket')
  for (const name of ['Memory', 'Roadmap', 'Tasks', 'Files', 'Ask Claude', 'Backup and settings', 'Overview']) {
    await page.getByRole('button', { name: 'Open menu' }).click()
    await go(page, name)
    await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(390)
  }
})
