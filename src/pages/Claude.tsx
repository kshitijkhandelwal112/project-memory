// The manual Claude workflow: choose material, copy a prompt, paste the answer, review.
// This page makes no network requests. You carry the text to Claude and back yourself.

import { useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { interpret, toChanges, type Answer, type Suggestion } from '../claude/answer'
import { buildPrompt, claudeCanRead, type PromptKind } from '../claude/prompt'
import { Button, CopyButton, Field, Input, Notice, PageHeader, Sheet, Tabs, Textarea } from '../components/ui'
import { commit } from '../data/actions'
import { useAction, useProject } from '../data/hooks'
import { CATEGORIES, type Entry } from '../data/types'
import { EntryDialog } from '../features/entries'
import { DownloadButton } from '../features/files'
import { SuggestionLine } from '../features/suggestions'
import { day, plural, size } from '../lib/format'
import { sampleAnswer } from '../sample/sample'

const KINDS: [PromptKind, string][] = [['material', 'New material'], ['start', 'First structure'], ['roadmap', 'Roadmap check']]
const ABOUT: Record<PromptKind, string> = {
  material: 'Claude reads discussions or documents and suggests what to record, change or do.',
  start: 'Claude turns the project context into phases, milestones, tasks and open questions.',
  roadmap: 'Claude compares the plan with what is recorded and with today’s date.',
}
/** A pasted answer survives a look at another page of the app. */
const drafts = new Map<string, string>()

export function ClaudePage() {
  const data = useProject()
  const { project } = data
  const [params] = useSearchParams()
  const [kind, setKind] = useState<PromptKind>(() => KINDS.find(([k]) => k === params.get('kind'))?.[0] ?? 'material')
  const [chosen, setChosen] = useState<string[]>(() => [params.get('entry')].filter((x) => x !== null))
  const [request, setRequest] = useState('')
  const [pasted, setPasted] = useState(drafts.get(project.id) ?? '')
  const [answer, setAnswer] = useState<Answer>()
  const [problem, setProblem] = useState<string>()
  const [saved, setSaved] = useState<number>()

  const entries = data.entries.filter((e) => chosen.includes(e.id))
  const prompt = buildPrompt(data, { kind, entries, request })
  const ready = kind !== 'material' || entries.length > 0
  const paste = (text: string) => { setPasted(text); drafts.set(project.id, text); setProblem(undefined) }
  const read = () => {
    try {
      setAnswer(interpret(pasted, data))
      setProblem(undefined)
      setSaved(undefined)
    } catch (e) {
      setProblem((e as Error).message)
    }
  }

  return (
    <>
      <PageHeader title="Ask Claude">
        This app has no AI of its own and does not contact Claude. You copy a prompt into Claude, and paste the answer back here.
      </PageHeader>
      <div className="max-w-4xl space-y-6">
        <Step number={1} title="Choose what Claude should look at">
          <Tabs label="Task for Claude" value={kind} onChange={setKind} options={KINDS} />
          <p className="text-muted">{ABOUT[kind]}</p>
          {kind === 'start' && !project.context && <Notice tone="warn">This project has no context yet. Describe it on the Overview page first, or choose material below.</Notice>}
          <Material chosen={chosen} onChange={setChosen} optional={kind !== 'material'} />
          <Field label="Anything to pay attention to?" hint="Optional. It becomes part of the prompt.">{(id) => <Input id={id} value={request} onChange={(e) => setRequest(e.target.value)} />}</Field>
        </Step>

        <Step number={2} title="Copy the prompt into Claude">
          {!ready ? <p className="text-muted">Choose at least one entry above.</p> : <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <CopyButton text={prompt.text} label="Copy prompt" look="primary" small={false} />
              <a href="https://claude.ai/new" target="_blank" rel="noopener noreferrer" className="font-semibold text-pen underline underline-offset-3">Open Claude in a new tab</a>
              <span className="text-sm text-muted">{prompt.text.length.toLocaleString('en')} characters</span>
            </div>
            {prompt.attach.length > 0 && (
              <div className="rounded-lg border px-4 py-3">
                <p className="font-semibold">Attach these files to your message in Claude</p>
                <p className="text-sm text-muted">Their content is not in the prompt text.</p>
                <ul className="mt-2 divide-y">
                  {prompt.attach.map((f) => (
                    <li key={f.id} className="flex items-center gap-3 py-1.5"><span className="min-w-0 grow truncate">{f.name}</span>{!claudeCanRead(f) && <span className="text-sm text-late">Claude may not be able to open this type</span>}<span className="text-sm text-muted">{size(f.size)}</span><DownloadButton file={f} /></li>
                  ))}
                </ul>
              </div>
            )}
            {prompt.shortened.length > 0 && <Notice tone="warn">Only the beginning of {prompt.shortened.join(', ')} fits into the prompt. Attach the original in Claude if the rest matters.</Notice>}
            <details><summary className="font-semibold">Read the prompt</summary><Textarea aria-label="Prompt" readOnly rows={14} className="mt-2 text-[0.9375rem]" value={prompt.text} onFocus={(e) => e.target.select()} /></details>
          </>}
        </Step>

        <Step number={3} title="Paste Claude's answer">
          <Textarea aria-label="Claude's answer" rows={6} placeholder="Paste the whole answer here, including the { } block" value={pasted} onChange={(e) => paste(e.target.value)} />
          {problem && <Notice tone="error">{problem}</Notice>}
          <div className="flex flex-wrap gap-2">
            <Button look={answer ? 'plain' : 'primary'} disabled={!pasted.trim()} onClick={read}>Read the answer</Button>
            {project.sample && <Button onClick={() => paste(sampleAnswer(data))}>Fill in an example answer</Button>}
          </div>
          {project.sample && <p className="text-sm text-muted">The example answer was written by hand for this sample. It shows the next step without a trip to Claude.</p>}
        </Step>

        {answer && <Review key={answer.suggestions.map((s) => s.id).join()} answer={answer} onSaved={(n) => { setAnswer(undefined); paste(''); setSaved(n); setChosen([]) }} />}
        {saved !== undefined && <Notice>{plural(saved, 'change')} saved. You find them under Memory, Roadmap and Tasks, linked to the material they came from.</Notice>}
      </div>
    </>
  )
}

const Step = ({ number, title, children }: { number: number; title: string; children: ReactNode }) => (
  <Sheet className="px-5 py-5 sm:px-6">
    <h2 className="mb-4 text-xl"><span className="text-muted">{number}.</span> {title}</h2>
    <div className="space-y-4">{children}</div>
  </Sheet>
)

function Material({ chosen, onChange, optional }: { chosen: string[]; onChange: (ids: string[]) => void; optional: boolean }) {
  const { entries, files } = useProject()
  const [text, setText] = useState('')
  const [adding, setAdding] = useState(false)
  const needle = text.trim().toLowerCase()
  const list = useMemo(() => [...entries]
    .sort((a, b) => Number(b.category === 'discussion') - Number(a.category === 'discussion') || b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
    .filter((e) => !needle || `${e.title} ${e.body}`.toLowerCase().includes(needle)), [entries, needle])
  const about = (e: Entry) => [CATEGORIES[e.category], day(e.date), e.file_ids.length > 0 && plural(files.filter((f) => e.file_ids.includes(f.id)).length, 'file')].filter(Boolean).join(', ')
  return (
    <fieldset className="space-y-3">
      <legend className="mb-1.5 font-semibold">Material{optional && ' (optional)'}{chosen.length > 0 && <span className="font-normal text-muted">, {chosen.length} chosen</span>}</legend>
      {entries.length > 8 && <Input type="search" aria-label="Find material" placeholder="Find an entry" value={text} onChange={(e) => setText(e.target.value)} />}
      {list.length > 0 && (
        <ul className="max-h-64 divide-y overflow-y-auto rounded-lg border">
          {list.map((e) => (
            <li key={e.id}><label className="flex items-start gap-3 px-3 py-2 hover:bg-canvas/60">
              <input type="checkbox" className="mt-1 size-4 accent-pen" checked={chosen.includes(e.id)} onChange={(x) => onChange(x.target.checked ? [...chosen, e.id] : chosen.filter((id) => id !== e.id))} />
              <span className="min-w-0"><span className="block font-semibold">{e.title}</span><span className="block text-sm text-muted">{about(e)}</span></span>
            </label></li>
          ))}
        </ul>
      )}
      <Button onClick={() => setAdding(true)}>Add new material</Button>
      {adding && <EntryDialog onClose={() => setAdding(false)} onSaved={(id) => onChange([...chosen, id])} />}
    </fieldset>
  )
}

function Review({ answer, onSaved }: { answer: Answer; onSaved: (count: number) => void }) {
  const data = useProject()
  const [list, setList] = useState(answer.suggestions)
  // Everything starts selected, except what already exists, has invented evidence or would cut a long text.
  const [on, setOn] = useState(() => new Set(answer.suggestions.filter((s) => !s.duplicate && !s.shortens && s.quoteCheck !== 'missing').map((s) => s.id)))
  const chosen = list.filter((s) => on.has(s.id))
  const save = useAction(async () => {
    const { changes, context } = toChanges(data, chosen)
    await commit(data.project.id, changes, context === undefined ? undefined : { context })
    onSaved(chosen.length)
  })
  const toggle = (s: Suggestion, selected: boolean) => setOn((old) => { const next = new Set(old); if (selected) next.add(s.id); else next.delete(s.id); return next })
  return (
    <Sheet>
      <header className="space-y-3 px-5 py-5 sm:px-6">
        <h2 className="text-xl"><span className="text-muted">4.</span> Review and save</h2>
        {answer.summary && <p className="max-w-[72ch]">{answer.summary}</p>}
        {answer.warnings.map((w) => <Notice key={w} tone="warn">{w}</Notice>)}
        {answer.uncertainties.length > 0 && <div><h3>Claude is not sure about</h3><ul className="list-disc pl-5">{answer.uncertainties.map((u, i) => <li key={i}>{u}</li>)}</ul></div>}
        {list.length ? <p className="text-muted">Nothing is saved yet. Uncheck what is wrong, edit what is nearly right.</p> : <p className="text-muted">Claude suggests no changes.</p>}
      </header>
      {list.length > 0 && <>
        <ul className="divide-y border-t">
          {list.map((s) => <SuggestionLine key={s.id} suggestion={s} all={list} selected={on.has(s.id)} onSelect={(x) => toggle(s, x)}
            onEdit={(values) => { setList(list.map((x) => (x.id === s.id ? { ...x, values } : x))); toggle(s, true) }} />)}
        </ul>
        <footer className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 rounded-b-xl border-t bg-paper px-5 py-3 sm:px-6">
          <Button look="primary" busy={save.busy} disabled={!chosen.length} onClick={() => save.start()}>{chosen.length === list.length ? `Save all ${list.length}` : `Save ${chosen.length} of ${list.length}`}</Button>
        </footer>
      </>}
    </Sheet>
  )
}
