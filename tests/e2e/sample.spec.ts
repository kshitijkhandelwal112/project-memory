import { expect, test } from '@playwright/test'
import { addEntry, createProject, go } from './helpers'

test('first visit: the sample project shows every part of the app', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Try the sample project' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Campus Lost and Found (sample)' })).toBeVisible()
  await expect(page.getByText('This is sample data.')).toBeVisible()
  await expect(page.getByText('no backup yet')).toBeHidden() // no nagging about invented data

  await go(page, 'Memory')
  const categories = page.getByRole('navigation', { name: 'Categories' })
  for (const name of ['Discussions and summaries', 'Decisions', 'Ideas', 'Technical notes', 'Resources', 'Open questions']) await expect(categories.getByRole('button', { name })).toContainText(/[1-9]$/)
  await go(page, 'Roadmap')
  await expect(page.getByRole('region', { name: /Timeline/ }).getByText('Pilot at the main gate').first()).toBeVisible()
  await go(page, 'Tasks')
  await expect(page.getByText('Test the form with one security guard')).toBeVisible()

  await go(page, 'Files')
  await page.getByRole('button', { name: 'exam-week-chat.png', exact: true }).click()
  await expect.poll(() => page.getByAltText('Preview of exam-week-chat.png').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(400)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'security-office-notes.pdf', exact: true }).click()
  await expect(page.getByAltText('Page 1 of security-office-notes.pdf')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  await page.getByRole('searchbox', { name: 'Search' }).fill('hostel office')
  await expect(page.getByRole('list', { name: 'Results' }).getByText('security-office-notes.pdf')).toBeVisible()
})

test('the example answer can be reviewed and saved', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Try the sample project' }).click()
  await go(page, 'Ask Claude')
  await page.getByRole('checkbox', { name: /Exam week changes/ }).check()
  await expect(page.getByRole('button', { name: 'Copy prompt' })).toBeVisible()
  await page.getByRole('button', { name: 'Fill in an example answer' }).click()
  await page.getByRole('button', { name: 'Read the answer' }).click()
  await expect(page.getByText('left out')).toBeHidden()
  await expect(page.getByText('not in the material')).toBeHidden()
  await page.getByRole('button', { name: 'Save all 4' }).click()
  await expect(page.getByText('4 changes saved.', { exact: false })).toBeVisible()
  await go(page, 'Tasks')
  await expect(page.getByText('Ask the security office about ID card photos')).toBeVisible()
})

test('loading the sample leaves your own projects alone', async ({ page }) => {
  await createProject(page, 'My own project')
  await addEntry(page, { title: 'My own note' })
  await page.goto('./#/')
  await page.getByRole('button', { name: 'Try the sample project' }).click()
  await expect(page.getByText('This is sample data.')).toBeVisible()
  await page.goto('./#/')
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await expect(page.getByRole('listitem').filter({ hasText: 'Sample data' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Try the sample project' })).toBeHidden() // it is already there
  await page.getByRole('link', { name: 'My own project' }).click()
  await expect(page.getByText('This is sample data.')).toBeHidden()
  await expect(page.getByRole('link', { name: 'My own note' }).first()).toBeVisible()

  // Deleting the sample does not touch it either.
  await page.getByLabel('Switch project').selectOption('Campus Lost and Found (sample)')
  await go(page, 'Backup and settings')
  await page.getByRole('button', { name: 'Delete project' }).click()
  await page.getByLabel('Type the project name to confirm').fill('Campus Lost and Found (sample)')
  await page.getByRole('dialog').getByRole('button', { name: 'Delete project' }).click()
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'My own project' })).toBeVisible()
})

test('a private or unknown address explains itself', async ({ page }) => {
  await page.goto('./#/p/does-not-exist')
  await expect(page.getByText('This project is not in this browser')).toBeVisible()
  await page.goto('./#/nowhere')
  await expect(page.getByText('This page does not exist')).toBeVisible()
})
