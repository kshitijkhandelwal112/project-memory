// Reads text out of files, inside the browser, for search and for Claude prompts.
// The heavy libraries are loaded only when a file of that type is opened.

const MAX_TEXT = 400_000
const CODE = /\.(js|jsx|ts|tsx|py|c|h|cpp|hpp|cc|java|kt|go|rs|rb|php|swift|cs|sh|sql|html|css|scss|ipynb|r|m|jl|toml|ya?ml|json|xml|ini|tex|bib)$/i
const TEXT = /\.(txt|md|markdown|csv|tsv|log|srt)$/i

export const isImage = (f: { name: string; type: string }) => /^image\/(png|jpeg|webp|gif|bmp|avif|svg\+xml)$/.test(f.type) || /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(f.name)
export const isPdf = (f: { name: string }) => /\.pdf$/i.test(f.name)
export const isDocx = (f: { name: string }) => /\.docx$/i.test(f.name)
export const isText = (f: { name: string }) => TEXT.test(f.name) || CODE.test(f.name)

/** Never throws: a file without readable text is normal, and the original is kept anyway. */
export async function extractText(file: File, onProgress: (message: string) => void): Promise<string> {
  try {
    if (isPdf(file)) return tidy(await readPdf(file, onProgress))
    if (isDocx(file)) {
      onProgress('reading the document')
      const mammoth = await import('mammoth')
      return tidy((await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value)
    }
    if (isText(file)) return tidy(await file.slice(0, MAX_TEXT * 2).text())
  } catch (error) {
    console.warn('Could not find text in', file.name, error)
  }
  return ''
}

const tidy = (raw: string) => raw.replaceAll('\u0000', '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TEXT)

export async function openPdf(data: ArrayBuffer) {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  // Decoders for scanned pages and the standard fonts, served from our own files.
  const own = (path: string) => new URL(`pdf/${path}/`, document.baseURI).href
  return pdfjs.getDocument({ data, wasmUrl: own('wasm'), standardFontDataUrl: own('standard_fonts') }).promise
}
type Pdf = Awaited<ReturnType<typeof openPdf>>

export async function renderPdfPage(pdf: Pdf, number: number, width: number): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(number)
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await page.render({ canvas, viewport }).promise
  return canvas
}

async function readPdf(file: File, onProgress: (message: string) => void): Promise<string> {
  const pdf = await openPdf(await file.arrayBuffer())
  let text = ''
  for (let n = 1; n <= pdf.numPages && text.length < MAX_TEXT; n++) {
    onProgress(`reading page ${n} of ${pdf.numPages}`)
    const content = await (await pdf.getPage(n)).getTextContent()
    text += content.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('') + '\n\n'
  }
  return text
}
