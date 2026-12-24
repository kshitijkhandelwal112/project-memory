// Takes the README pictures from the running app: SCREENSHOTS=1 npx playwright test screenshots
// They show the sample project, loaded the same way a visitor loads it.

import { expect, test } from '@playwright/test'
import { go } from './helpers'

test.skip(!process.env.SCREENSHOTS, 'only on request')
test.use({ deviceScaleFactor: 1.5, viewport: { width: 1360, height: 860 }, contextOptions: { reducedMotion: 'reduce' } })

test('README pictures', async ({ page }) => {
  const shoot = async (name: string) => { await page.waitForTimeout(500); await page.screenshot({ path: `docs/screenshots/${name}.png` }) }
  await page.goto('./')
  await shoot('00-start-page')
  await page.getByRole('button', { name: 'Try the sample project' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Campus Lost and Found')
  await shoot('01-dashboard')
  for (const [name, file] of [['Memory', '02-memory'], ['Roadmap', '03-roadmap'], ['Tasks', '04-tasks']]) { await go(page, name); await shoot(file) }
  await go(page, 'Ask Claude')
  await page.getByRole('checkbox', { name: /Exam week changes/ }).check()
  await page.getByRole('heading', { name: /Copy the prompt/ }).evaluate((h) => h.scrollIntoView({ block: 'center' }))
  await shoot('05-claude-prompt')
  await page.getByRole('button', { name: 'Fill in an example answer' }).click()
  await page.getByRole('button', { name: 'Read the answer' }).click()
  await page.getByRole('heading', { name: /Review and save/ }).evaluate((h) => h.scrollIntoView({ block: 'start' }))
  await page.evaluate(() => window.scrollBy(0, -40))
  await shoot('06-claude-review')
  await page.setViewportSize({ width: 390, height: 800 })
  await page.getByRole('button', { name: 'Open menu' }).click()
  await go(page, 'Roadmap')
  await shoot('07-phone')
})
