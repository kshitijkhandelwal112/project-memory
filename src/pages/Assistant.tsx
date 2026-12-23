import { useQuery } from '@tanstack/react-query'
import { LoaderCircle, Paperclip, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { MEMORY_CATEGORIES, POINT_TYPES, type AiRequest, type MemoryCategory, type PointType } from '../../shared/domain'
import { Badge, Button, ButtonLink, Empty, IconButton, Input, Loading, Notice, PageHeader, Select, Textarea } from '../components/ui'
import { useToast } from '../components/toast'
import { aiStatus, askAi, readImageWithAi, useAction } from '../data/actions'
import { useAiSessions, useAllowance, useFiles, useNames, useProject, useProposals, useSources } from '../data/project'
import type { AiSession, Proposal, SourceKind } from '../data/types'
import { SOURCE_KINDS, SourceChips } from '../features/sources'
import { categorise, extractText, isImage, toModelImage, type Extraction } from '../lib/extract'
import { ago, day, plural, size, today } from '../lib/format'
import { MAX_FILE, saveSource } from '../lib/upload'

interface Attachment { id: string; file: File; progress?: string; extraction?: Extraction }

export function AssistantPage() {
  const { project } = useProject()
  const [params, setParams] = useSearchParams()
  const { data: ai } = useQuery({ queryKey: ['ai-status'], queryFn: aiStatus, staleTime: 5 * 60_000 })
  const { data: allowance } = useAllowance()
  const { data: sources = [] } = useSources()
  const { data: files = [] } = useFiles()
  const { data: proposals = [] } = useProposals()
  const { data: sessions } = useAiSessions()
  const [problem, setProblem] = useState<{ message: string; retry: AiRequest }>()

  const ask = useAction(async (request: AiRequest) => {
    setProblem(undefined)
    try {
      await askAi(request)
    } catch (error) {
      setProblem({ message: (error as Error).message, retry: request })
    }
  })
  const process = (sourceIds: string[]) => ask.start({ kind: 'process', projectId: project.id, sourceIds: sourceIds.slice(0, 10) })

  const existing = sources.find((s) => s.id === params.get('process'))
  const answering = proposals.find((p) => p.id === params.get('answer'))
  const runs = (sessions ?? []).filter((s) => s.kind !== 'vision')

  return (
    <>
      <PageHeader title="Assistant">
        Add what your group discussed. AI separates decisions from opinions and suggests updates. The owner reviews them before anything changes.
      </PageHeader>
      <div className="max-w-3xl space-y-6">
        {ai && !ai.ready && <Notice tone="warn"><strong>AI is not available on this site.</strong> {ai.missing} You can still save material and write entries by hand.</Notice>}
        {existing && (
          <Notice>
            <p className="mb-3">Send “{existing.title}” with {plural(files.filter((f) => f.source_id === existing.id).length, 'file')} to AI?</p>
            <div className="flex gap-2">
              <Button small look="primary" disabled={!ai?.ready} onClick={() => { process([existing.id]); setParams({}) }}>Process with AI</Button>
              <Button small onClick={() => setParams({})}>Cancel</Button>
            </div>
          </Notice>
        )}
        <Composer key={answering?.id} answering={answering} aiReady={Boolean(ai?.ready)} onSaved={(id, useAi) => {
          if (useAi) process([id, ...(answering?.proposal_sources.map((s) => s.source_id) ?? [])])
          setParams({})
        }} />
        {problem && (
          <Notice tone="error"><p>{problem.message}</p><Button small className="mt-3" onClick={() => ask.start(problem.retry)}>Try again</Button></Notice>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm text-muted">
          {allowance && <span>AI today: {allowance.user_used} of {allowance.user_limit} requests by you, {allowance.project_used} of {allowance.project_limit} in this project. Shared free allowance {allowance.server_percent}% used.</span>}
          <RoadmapCheck disabled={!ai?.ready || ask.busy} onAsk={(instruction) => ask.start({ kind: 'roadmap', projectId: project.id, instruction })} />
        </div>

        <section className="space-y-4 pt-2">
          <h2 className="text-xl">Results</h2>
          {!sessions && <Loading />}
          {sessions && !runs.length && <Empty title="Nothing processed yet">Paste a discussion or attach screenshots above. Results appear here for everyone in the project.</Empty>}
          {runs.map((s) => <Run key={s.id} session={s} proposal={proposals.find((p) => p.ai_session_id === s.id)} onRetry={process} />)}
        </section>
      </div>
    </>
  )
}

function Composer({ answering, aiReady, onSaved }: { answering?: Proposal; aiReady: boolean; onSaved: (source: string, useAi: boolean) => void }) {
  const { project } = useProject()
  const toast = useToast()
  const [text, setText] = useState(answering ? answering.questions.map((q) => `${q}\n\n`).join('') : '')
  const [title, setTitle] = useState(answering ? `Answers: ${answering.title}`.slice(0, 200) : '')
  const [kind, setKind] = useState<SourceKind>()
  const [section, setSection] = useState<MemoryCategory | ''>('')
  const [items, setItems] = useState<Attachment[]>([])
  const [progress, setProgress] = useState<string>()
  const picker = useRef<HTMLInputElement>(null)

  const patch = (id: string, change: Partial<Attachment>) => setItems((all) => all.map((i) => (i.id === id ? { ...i, ...change } : i)))
  const attach = (list: FileList | File[]) => {
    for (const file of list) {
      if (file.size > MAX_FILE) { toast(`"${file.name}" is larger than 15 MB.`, 'error'); continue }
      const id = crypto.randomUUID()
      setItems((all) => [...all, { id, file, progress: 'Waiting' }])
      void extractText(file, (progress) => patch(id, { progress })).then((extraction) => patch(id, { extraction, progress: undefined }))
    }
  }
  const readWithAi = async (item: Attachment) => {
    patch(item.id, { progress: 'AI is reading the image' })
    try {
      const { text } = await readImageWithAi(project.id, await toModelImage(item.file))
      patch(item.id, { extraction: { text, method: 'vision', status: 'done' }, progress: undefined })
    } catch (error) {
      patch(item.id, { progress: undefined })
      toast((error as Error).message, 'error')
    }
  }

  const images = items.filter((i) => isImage(i.file)).length
  const guess: SourceKind = images ? 'whatsapp' : items.length ? 'document' : /^https?:\/\/\S+$/.test(text.trim()) ? 'link' : 'text'
  const type = kind ?? guess
  const reading = items.some((i) => i.progress)
  const empty = !text.trim() && !items.length
  const save = async (useAi: boolean) => {
    try {
      setProgress('Saving')
      const firstLine = text.trim().split('\n')[0].slice(0, 90)
      const id = await saveSource({
        projectId: project.id, kind: type, section: section || null,
        title: title.trim() || (items.length ? (type === 'whatsapp' ? `Discussion, ${day(today())}` : items[0].file.name) : firstLine),
        body: text, url: type === 'link' ? text.trim().split(/\s/)[0] : undefined,
        files: items.map((i) => ({ file: i.file, category: categorise(i.file, type === 'whatsapp'), extraction: i.extraction ?? { text: '', method: 'none', status: 'failed' } })),
      }, setProgress)
      setText(''); setTitle(''); setItems([]); setKind(undefined); setSection('')
      toast('Saved to the project')
      onSaved(id, useAi)
    } catch (error) {
      toast((error as Error).message, 'error')
    } finally {
      setProgress(undefined)
    }
  }

  return (
    <section className="rounded-xl border border-[#a9b3c8] bg-paper focus-within:border-pen"
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); attach(e.dataTransfer.files) }}
      onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); attach(e.clipboardData.files) } }}>
      {answering && <p className="border-b bg-marker-soft px-4 py-2 text-sm">Answer the questions about “{answering.title}”. The earlier material is sent along with your answer.</p>}
      <label className="sr-only" htmlFor="context">What was discussed</label>
      <textarea id="context" rows={6} maxLength={200000} value={text} onChange={(e) => setText(e.target.value)}
        placeholder="Paste messages, write what was agreed, or attach screenshots of the chat."
        className="block w-full resize-y rounded-t-xl px-4 py-3.5 outline-none" />
      {items.length > 0 && (
        <ul className="divide-y border-t">
          {items.map((i) => (
            <li key={i.id} className="px-4 py-2.5">
              <div className="flex items-center gap-3">
                <span className="min-w-0 grow truncate font-semibold">{i.file.name}</span>
                <span className="text-sm text-muted">{size(i.file.size)}</span>
                <IconButton label={`Remove ${i.file.name}`} onClick={() => setItems((all) => all.filter((x) => x.id !== i.id))}><X className="size-4" /></IconButton>
              </div>
              {i.progress
                ? <p className="flex items-center gap-2 text-sm text-muted"><LoaderCircle className="size-3.5 animate-spin" aria-hidden />{i.progress}</p>
                : <ReadText item={i} aiReady={aiReady} onChange={(t) => patch(i.id, { extraction: { text: t, method: i.extraction!.method === 'none' ? 'text' : i.extraction!.method, status: t.trim() ? 'done' : 'failed' } })} onReadWithAi={() => void readWithAi(i)} />}
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2 border-t p-3 sm:grid-cols-[1fr_11rem_11rem]">
        <Input aria-label="Title" placeholder="Title (optional)" className="max-sm:col-span-2" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
        <Select aria-label="Type of material" value={type} onChange={(e) => setKind(e.target.value as SourceKind)}>
          {Object.entries(SOURCE_KINDS).map(([v, { label }]) => <option key={v} value={v}>{label}</option>)}
        </Select>
        <Select aria-label="Related section" value={section} onChange={(e) => setSection(e.target.value as MemoryCategory)}>
          <option value="">Any section</option>
          {Object.entries(MEMORY_CATEGORIES).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </Select>
      </div>
      <div className="flex flex-wrap items-center gap-2 px-3 pb-3">
        <input ref={picker} type="file" multiple hidden onChange={(e) => { attach(e.target.files ?? []); e.target.value = '' }} />
        <Button look="quiet" onClick={() => picker.current?.click()}><Paperclip className="size-4" aria-hidden />Attach files</Button>
        <span className="grow" />
        <Button disabled={empty || reading || Boolean(progress)} onClick={() => void save(false)}>Only save</Button>
        <Button look="primary" busy={Boolean(progress)} disabled={empty || reading || !aiReady} onClick={() => void save(true)}>{progress ?? 'Save and ask AI'}</Button>
      </div>
    </section>
  )
}

/** Shows what the computer read, so mistakes are caught before they reach the AI. */
function ReadText({ item, aiReady, onChange, onReadWithAi }: { item: Attachment; aiReady: boolean; onChange: (text: string) => void; onReadWithAi: () => void }) {
  const e = item.extraction!
  const image = isImage(item.file)
  if (e.status === 'unsupported') return <p className="text-sm text-muted">This type is stored, but its content cannot be read for AI.</p>
  return (
    <div className="text-sm">
      {e.status === 'failed' && <p className="text-late">No text could be read. {image ? 'Try reading it with AI, or describe it in your message.' : 'Describe it in your message instead.'}</p>}
      <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
        {e.status === 'done' && (
          <details className="min-w-0 grow">
            <summary className="text-muted">Read {plural(e.text.split(/\s+/).length, 'word')}. Check the text{e.method === 'ocr' && ', recognition makes mistakes'}</summary>
            <Textarea aria-label={`Text read from ${item.file.name}`} rows={8} className="mt-2" value={e.text} onChange={(x) => onChange(x.target.value)} />
          </details>
        )}
        {image && aiReady && e.method !== 'vision' && <button type="button" className="font-semibold text-pen" onClick={onReadWithAi}>Read with AI instead</button>}
      </div>
    </div>
  )
}

function RoadmapCheck({ disabled, onAsk }: { disabled: boolean; onAsk: (instruction: string) => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  if (!open) return <Button small onClick={() => setOpen(true)} disabled={disabled}>Ask AI to check the roadmap</Button>
  return (
    <form className="flex w-full flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); onAsk(text); setOpen(false); setText('') }}>
      <Input autoFocus aria-label="What should AI look at?" placeholder="Optional: we lost two weeks to exams, adjust the dates" maxLength={2000} className="min-w-60 grow basis-60" value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="submit" look="primary" disabled={disabled}>Check roadmap</Button>
      <Button onClick={() => setOpen(false)}>Cancel</Button>
    </form>
  )
}

function Run({ session, proposal, onRetry }: { session: AiSession; proposal?: Proposal; onRetry: (sources: string[]) => void }) {
  const { project } = useProject()
  const nameOf = useNames()
  const ids = session.ai_session_sources.map((s) => s.source_id)
  const pending = proposal?.proposal_changes.filter((c) => c.status === 'pending').length ?? 0
  return (
    <article className="rounded-xl border bg-paper px-5 py-4">
      <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        <span>{nameOf(session.requested_by)}, {ago(session.created_at)}</span><SourceChips ids={ids} />
      </div>
      {session.status === 'running' && <p className="flex items-center gap-2 py-2"><LoaderCircle className="size-4 animate-spin" aria-hidden />AI is reading. This takes up to a minute.</p>}
      {session.status === 'failed' && (
        <div className="space-y-3 py-1"><p className="text-late">{session.error}</p>{ids.length > 0 && <Button small onClick={() => onRetry(ids)}>Try again</Button>}</div>
      )}
      {proposal && (
        <div className="space-y-4">
          <div><h3 className="text-lg">{proposal.title}</h3>{proposal.summary && <p>{proposal.summary}</p>}</div>
          <Points proposal={proposal} />
          <Doubts proposal={proposal} canAnswer />
          <div className="flex flex-wrap items-center gap-3">
            {pending > 0 && <ButtonLink look="primary" small to={`/p/${project.id}/review#${proposal.id}`}>Review {plural(pending, 'suggested change')}</ButtonLink>}
            {proposal.status === 'noted' && <span className="text-muted">No changes suggested.</span>}
            {['approved', 'partial', 'rejected'].includes(proposal.status) && <Badge tone={proposal.status === 'rejected' ? 'late' : 'good'}>{{ approved: 'Approved', partial: 'Partly approved', rejected: 'Rejected' }[proposal.status as 'approved']}</Badge>}
          </div>
        </div>
      )}
    </article>
  )
}

/** What the discussion contained, kept apart by how settled it is. */
export function Points({ proposal }: { proposal: Proposal }) {
  if (!proposal.points.length) return null
  const types = (Object.keys(POINT_TYPES) as PointType[]).filter((t) => proposal.points.some((p) => p.type === t))
  return (
    <dl className="divide-y border-y">
      {types.map((t) => (
        <div key={t} className="grid gap-x-4 py-2 sm:grid-cols-[10rem_1fr]">
          <dt className="text-muted">{POINT_TYPES[t]}</dt>
          <dd className="space-y-1.5">{proposal.points.filter((p) => p.type === t).map((p, i) => (
            <p key={i}>{p.text}{p.evidence && <span className="block text-sm"><mark>“{p.evidence}”</mark></span>}</p>
          ))}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Doubts({ proposal, canAnswer }: { proposal: Proposal; canAnswer?: boolean }) {
  const { project } = useProject()
  if (!proposal.uncertainties.length && !proposal.questions.length) return null
  return (
    <div className="space-y-3">
      {proposal.uncertainties.length > 0 && <div><p className="font-semibold">Not certain</p><ul className="list-disc pl-5 marker:text-muted">{proposal.uncertainties.map((u, i) => <li key={i}>{u}</li>)}</ul></div>}
      {proposal.questions.length > 0 && (
        <div><p className="font-semibold">AI needs to know</p><ul className="list-disc pl-5 marker:text-muted">{proposal.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
          {canAnswer && <Link className="mt-1.5 inline-block font-semibold text-pen" to={`/p/${project.id}/assistant?answer=${proposal.id}`}>Answer</Link>}</div>
      )}
    </div>
  )
}
