// Showing files: preview, download, and the text found inside.

import { Paperclip } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Button, Loading, Textarea } from '../components/ui'
import { readFile, saveAs, saveRecord } from '../data/actions'
import { useAction, useProject } from '../data/hooks'
import type { FileInfo } from '../data/types'
import { isDocx, isImage, isPdf, isText, openPdf, renderPdfPage } from '../lib/extract'
import { size } from '../lib/format'

const MAX_PAGES = 20

export function DownloadButton({ file }: { file: FileInfo }) {
  const download = useAction(async () => saveAs(await readFile(file), file.name))
  return <Button small busy={download.busy} aria-label={`Download ${file.name}`} onClick={() => download.start()}>Download</Button>
}

export function FileChips({ ids }: { ids: string[] }) {
  const { project, files } = useProject()
  return files.filter((f) => ids.includes(f.id)).map((f) => (
    <Link key={f.id} to={`/p/${project.id}/files?open=${f.id}`} className="inline-flex max-w-72 items-center gap-1.5 text-sm text-pen underline decoration-pen/30 underline-offset-3 hover:decoration-pen">
      <Paperclip className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{f.name}</span>
    </Link>
  ))
}

export function FileView({ file }: { file: FileInfo }) {
  return (
    <section className="rounded-xl border">
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2.5">
        <span className="min-w-0 grow font-semibold [overflow-wrap:anywhere]">{file.name}</span>
        <span className="text-sm text-muted">{size(file.size)}</span>
        <DownloadButton file={file} />
      </div>
      <Preview file={file} />
      <FileText file={file} />
    </section>
  )
}

function Preview({ file }: { file: FileInfo }) {
  const [view, setView] = useState<{ image?: string; pages?: string[]; total?: number; error?: string }>()
  const kind = isImage(file) ? 'image' : isPdf(file) ? 'pdf' : null
  useEffect(() => {
    if (!kind) return
    let url: string | undefined
    let stopped = false
    void (async () => {
      try {
        const blob = await readFile(file)
        if (stopped) return
        if (kind === 'image') {
          url = URL.createObjectURL(blob)
          return setView({ image: url })
        }
        const pdf = await openPdf(await blob.arrayBuffer())
        const pages: string[] = []
        for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES) && !stopped; n++) {
          pages.push((await renderPdfPage(pdf, n, 1100)).toDataURL('image/jpeg', 0.85))
          setView({ pages: [...pages], total: pdf.numPages })
        }
      } catch (error) {
        const reason = (error as Error).message
        if (!stopped) setView({ error: /password/i.test(reason) ? 'This PDF is protected with a password. Download it to open it.' : `No preview: ${reason}` })
      }
    })()
    return () => {
      stopped = true
      if (url) URL.revokeObjectURL(url)
    }
    // The bytes of a stored file never change, only its description does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id, kind])

  if (!kind) return isText(file) || isDocx(file) ? null : <p className="px-4 py-3 text-muted">This file type has no preview. The original is stored; download it to open it.</p>
  if (view?.error) return <p className="p-4 text-late">{view.error}</p>
  if (!view) return <Loading label="Loading the preview" />
  return (
    <div className="max-h-[32rem] space-y-3 overflow-y-auto bg-ink/8 p-3">
      {view.image && <img src={view.image} alt={`Preview of ${file.name}`} className="mx-auto max-w-full rounded" onError={() => setView({ error: 'This image cannot be shown. Download it to open it.' })} />}
      {view.pages?.map((p, i) => <img key={i} src={p} alt={`Page ${i + 1} of ${file.name}`} className="mx-auto w-full max-w-3xl rounded bg-paper" />)}
      {(view.total ?? 0) > MAX_PAGES && <p className="text-center text-sm text-muted">The preview shows the first {MAX_PAGES} of {view.total} pages.</p>}
    </div>
  )
}

/** Text is what search and prompts can use. For images you can type or paste it yourself. */
function FileText({ file }: { file: FileInfo }) {
  const data = useProject()
  const [draft, setDraft] = useState<string>()
  const save = useAction(async (text: string) => {
    await saveRecord(data, 'files', { text: text.trim() }, file)
    setDraft(undefined)
  }, { done: 'Text saved' })
  return (
    <details className="px-4 py-3" open={isText(file) || isDocx(file) || undefined}>
      <summary className="font-semibold">Text for search <span className="text-sm font-normal text-muted">{file.text ? '' : 'none yet'}</span></summary>
      <div className="mt-3 space-y-3">
        {draft === undefined
          ? file.text ? <pre className="prose-plain max-h-80 overflow-y-auto rounded-lg bg-canvas p-3 font-sans text-[0.9375rem]">{file.text}</pre>
            : <p className="text-muted">No text could be read from this file automatically. Type or paste what it says to make it searchable.</p>
          : <Textarea aria-label="Text for search" rows={10} value={draft} onChange={(e) => setDraft(e.target.value)} />}
        <div className="flex gap-2">
          {draft === undefined
            ? <Button small onClick={() => setDraft(file.text)}>{file.text ? 'Correct the text' : 'Add text'}</Button>
            : <><Button small look="primary" busy={save.busy} onClick={() => save.start(draft)}>Save text</Button><Button small onClick={() => setDraft(undefined)}>Cancel</Button></>}
        </div>
      </div>
    </details>
  )
}
