// Reads text out of files INSIDE THE BROWSER, before anything is sent to an AI.
// The heavy libraries are loaded only when a file of that type is added.

import type { FileCategory } from '../data/types'

export type Method = 'none' | 'text' | 'pdf' | 'docx' | 'ocr' | 'vision'
export interface Extraction {
  text: string
  method: Method
  status: 'done' | 'failed' | 'unsupported'
}

const MAX_TEXT = 400_000 // the database column's limit
const MAX_OCR_PAGES = 8
const CODE = /\.(js|jsx|ts|tsx|py|c|h|cpp|hpp|cc|java|kt|go|rs|rb|php|swift|cs|sh|sql|html|css|scss|ipynb|r|m|jl|toml|ya?ml|json|xml|ini|tex|bib)$/i
const TEXT = /\.(txt|md|markdown|csv|tsv|log|srt)$/i

export const isImage = (f: { name: string; type?: string; mime_type?: string }) =>
  /^image\/(png|jpeg|webp|gif|bmp)$/.test(f.type ?? f.mime_type ?? '') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name)
export const isPdf = (f: { name: string }) => /\.pdf$/i.test(f.name)
export const isText = (f: { name: string }) => TEXT.test(f.name) || CODE.test(f.name)

export function categorise(file: File, isChat: boolean): FileCategory {
  if (isImage(file)) return isChat ? 'screenshot' : 'image'
  if (/\.(csv|tsv|xlsx?|json|parquet)$/i.test(file.name)) return 'data'
  if (/\.(zip|tar|gz|7z|rar)$/i.test(file.name)) return 'archive'
  if (CODE.test(file.name)) return 'code'
  if (/\.(pdf|docx?|odt|txt|md|markdown|rtf|pptx?)$/i.test(file.name)) return 'document'
  return 'other'
}

export async function extractText(file: File, onProgress: (message: string) => void): Promise<Extraction> {
  try {
    if (isImage(file)) return finish(await ocr(file, onProgress), 'ocr')
    if (isPdf(file)) return await readPdf(file, onProgress)
    if (/\.docx$/i.test(file.name)) {
      onProgress('Reading the document')
      const mammoth = await import('mammoth')
      return finish((await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value, 'docx')
    }
    if (isText(file)) return finish(await file.slice(0, MAX_TEXT * 2).text(), 'text')
    return { text: '', method: 'none', status: 'unsupported' }
  } catch (error) {
    console.warn('Could not read', file.name, error)
    return { text: '', method: 'none', status: 'failed' }
  }
}

function finish(raw: string, method: Method): Extraction {
  // Postgres text cannot contain the NUL character, which some PDFs produce.
  const text = raw.replaceAll('\u0000', '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TEXT)
  return { text, method, status: text ? 'done' : 'failed' }
}

// ----------------------------------------------------------------------------- PDF ---
export async function openPdf(data: ArrayBuffer) {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  return pdfjs.getDocument({ data }).promise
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

async function readPdf(file: File, onProgress: (message: string) => void): Promise<Extraction> {
  const pdf = await openPdf(await file.arrayBuffer())
  let text = ''
  for (let n = 1; n <= pdf.numPages && text.length < MAX_TEXT; n++) {
    onProgress(`Reading page ${n} of ${pdf.numPages}`)
    const content = await (await pdf.getPage(n)).getTextContent()
    text += content.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('') + '\n\n'
  }
  // Hardly any text means scanned pages: those are pictures, so use OCR.
  if (text.trim().length >= 20 * Math.min(pdf.numPages, 5)) return finish(text, 'pdf')
  let scanned = ''
  const pages = Math.min(pdf.numPages, MAX_OCR_PAGES)
  for (let n = 1; n <= pages; n++) {
    const canvas = await renderPdfPage(pdf, n, 1600)
    scanned += (await ocr(canvas, (m) => onProgress(`Scanned page ${n} of ${pages}: ${m}`))) + '\n\n'
  }
  return finish(scanned, 'ocr')
}

// ----------------------------------------------------------------------------- OCR ---
let engine: Promise<import('tesseract.js').Worker> | null = null
let report: (message: string) => void = () => {}

function ocrEngine() {
  engine ??= import('tesseract.js')
    .then(({ createWorker }) =>
      createWorker('eng', 1, {
        workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', workerBlobURL: false,
        logger: (m) => report(m.status === 'recognizing text' ? `Reading text, ${Math.round(m.progress * 100)}%` : 'Starting the text reader'),
      }))
    .catch((error) => {
      engine = null // allow another try
      throw error
    })
  return engine
}

let queue: Promise<unknown> = Promise.resolve()
/** One image at a time: the engine is a single worker. */
function ocr(image: File | HTMLCanvasElement, onProgress: (message: string) => void): Promise<string> {
  const job = queue.then(async () => {
    report = onProgress
    onProgress('Starting the text reader')
    const canvas = await prepareForOcr(image)
    const { data } = await (await ocrEngine()).recognize(canvas)
    return data.text
  })
  queue = job.catch(() => {})
  return job
}

/** Greyscale, enlarge small screenshots, and turn dark mode into dark text on white. */
async function prepareForOcr(image: File | HTMLCanvasElement): Promise<HTMLCanvasElement> {
  const source = image instanceof File ? await createImageBitmap(image) : image
  const scale = Math.min(2.5, Math.max(1, 1800 / source.width), 4000 / Math.max(source.width, source.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(source.width * scale)
  canvas.height = Math.round(source.height * scale)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = pixels.data
  let sum = 0
  for (let i = 0; i < d.length; i += 4) {
    const grey = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    d[i] = d[i + 1] = d[i + 2] = grey
    sum += grey
  }
  if (sum / (d.length / 4) < 110) for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i]
  ctx.putImageData(pixels, 0, 0)
  return canvas
}

/** A smaller JPEG for the AI model: enough to read, cheap to send. */
export async function toModelImage(file: Blob): Promise<string> {
  const source = await createImageBitmap(file)
  for (const longest of [1600, 1200, 900]) {
    const scale = Math.min(1, longest / Math.max(source.width, source.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(source.width * scale)
    canvas.height = Math.round(source.height * scale)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
    const url = canvas.toDataURL('image/jpeg', 0.8)
    if (url.length < 900_000) return url
  }
  throw new Error('This image is too detailed to send.')
}
