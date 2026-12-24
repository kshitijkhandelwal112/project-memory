import type { Browser, Page } from '@playwright/test'
import JSZip from 'jszip'

/** Where the app under test is served: locally, or the published site. */
export const APP = process.env.BASE_URL || 'http://localhost:5173/'
export const ORIGIN = new URL(APP).origin

export const go = (page: Page, name: string) => page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name }).click()

/** A chat like the ones people screenshot, as a real PNG. */
export async function chatScreenshot(browser: Browser, lines: [string, string][]): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width: 420, height: 60 + lines.length * 70 }, deviceScaleFactor: 2 })
  await page.setContent(`<body style="margin:0;padding:16px;background:#efeae2;font:16px/1.4 Arial">${lines
    .map(([who, text]) => `<div style="background:#fff;border-radius:8px;padding:7px 11px;margin:8px 0;width:fit-content;max-width:330px"><b style="font-size:14px">${who}</b><br>${text}</div>`).join('')}</body>`)
  const image = await page.screenshot()
  await page.close()
  return image
}
export async function pdf(browser: Browser, html: string): Promise<Buffer> {
  const page = await browser.newPage()
  await page.setContent(html)
  const file = await page.pdf({ format: 'A5' })
  await page.close()
  return file
}
export async function docx(text: string): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`)
  return zip.generateAsync({ type: 'nodebuffer' })
}
export async function createProject(page: Page, name: string, context = '') {
  await page.goto('./#/new')
  await page.getByLabel('Name').fill(name)
  await page.getByLabel('Context').fill(context)
  await page.getByRole('button', { name: 'Create project' }).click()
  await page.getByRole('heading', { level: 1, name }).waitFor()
}
export async function addEntry(page: Page, entry: { title: string; category?: string; text?: string; date?: string; source?: string; files?: { name: string; mimeType: string; buffer: Buffer }[] }) {
  await go(page, 'Memory')
  await page.getByRole('button', { name: 'Add entry' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add to memory' })
  await dialog.getByLabel('Title').fill(entry.title)
  if (entry.category) await dialog.getByLabel('Category').selectOption(entry.category)
  if (entry.date) await dialog.getByLabel('Date').fill(entry.date)
  if (entry.text) await dialog.getByLabel('Text').fill(entry.text)
  if (entry.source) await dialog.getByLabel('Source').fill(entry.source)
  if (entry.files) await dialog.getByLabel('Files for this entry').setInputFiles(entry.files)
  await dialog.getByRole('button', { name: 'Save' }).click()
  await dialog.waitFor({ state: 'hidden' })
}
