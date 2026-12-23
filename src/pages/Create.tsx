import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Button, ButtonLink, CopyButton, Field, Input, Loading, Notice, Textarea } from '../components/ui'
import { aiStatus, askAi } from '../data/actions'
import { call, ensureSession } from '../lib/supabase'
import { PublicPage } from './public'

interface Created { project_id: string; key: string; source_id: string | null }

const EXAMPLE = `For example: We are three second-year students building a research project on quantum error correction. We want to simulate the surface code, compare two decoders and write a report by April. Asha has finished the literature review. We can only use free cloud credits. Not decided yet: which simulator to use.`

export function CreatePage() {
  const [form, setForm] = useState({ name: '', person: '', description: '', category: '', context: '' })
  const [created, setCreated] = useState<Created>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  const bind = (name: keyof typeof form) => ({ value: form[name], onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }) })

  const submit = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await ensureSession()
      setCreated(await call<Created>('create_project', { p_name: form.name, p_display_name: form.person, p_description: form.description, p_category: form.category, p_context: form.context }))
      void client.invalidateQueries({ queryKey: ['my-projects'] })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (created) return <PublicPage><Ready created={created} name={form.name} /></PublicPage>

  return (
    <PublicPage>
      <form className="mx-auto max-w-2xl space-y-6 pt-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <h1 className="text-4xl">Create a project</h1>
        <Field label="Project name">{(id) => <Input id={id} required maxLength={120} autoFocus {...bind('name')} />}</Field>
        <div className="grid gap-6 sm:grid-cols-2">
          <Field label="Your name" hint="Your team sees this next to what you add.">{(id) => <Input id={id} required maxLength={60} autoComplete="name" {...bind('person')} />}</Field>
          <Field label="Category (optional)" hint="Research, coursework, club, startup">{(id) => <Input id={id} maxLength={60} {...bind('category')} />}</Field>
        </div>
        <Field label="Short description">{(id) => <Input id={id} required maxLength={500} {...bind('description')} />}</Field>
        <Field label="Tell the whole story" hint="Goals, background, people, scope, what is done, what comes next, limits, open questions. AI turns this into a first structure for you to check.">
          {(id) => <Textarea id={id} rows={11} maxLength={50000} placeholder={EXAMPLE} {...bind('context')} />}
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" look="primary" busy={busy}>Create project</Button>
      </form>
    </PublicPage>
  )
}

/** After creation: hand over the key, and let AI prepare the first structure. */
function Ready({ created, name }: { created: Created; name: string }) {
  const [state, setState] = useState<{ step: 'working' | 'done' | 'skipped' | 'failed'; message?: string }>({ step: created.source_id ? 'working' : 'skipped' })
  const started = useRef(false)
  const navigate = useNavigate()
  const start = async () => {
    setState({ step: 'working' })
    const status = await aiStatus()
    if (!status.ready) return setState({ step: 'failed', message: status.missing })
    try {
      await askAi({ kind: 'init', projectId: created.project_id, sourceIds: [created.source_id!] })
      setState({ step: 'done' })
    } catch (e) {
      setState({ step: 'failed', message: (e as Error).message })
    }
  }
  useEffect(() => {
    if (created.source_id && !started.current) {
      started.current = true // React runs effects twice in development; ask the AI once.
      void start()
    }
  })
  return (
    <div className="mx-auto max-w-2xl space-y-10 pt-4">
      <header>
        <h1 className="text-4xl">{name} is ready</h1>
        <p className="mt-2 text-lg text-muted">You are its owner.</p>
      </header>
      <section>
        <h2 className="text-xl">Project key</h2>
        <p className="mt-1 text-muted">Send it to your group. Whoever enters it asks to join, and you approve each person.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <code className="bg-marker px-2 py-1 font-sans text-xl font-bold tracking-wide">{created.key}</code>
          <CopyButton text={created.key} label="Copy key" />
          <CopyButton text={`${location.origin}/join#${created.key}`} label="Copy invite link" />
        </div>
      </section>
      <section>
        <h2 className="text-xl">First structure</h2>
        {state.step === 'working' && <Loading label="AI is reading your description. This takes up to a minute." />}
        {state.step === 'skipped' && <p className="mt-1 text-muted">You did not describe the project, so there is nothing for AI to read yet. You can add a description from the Assistant page at any time.</p>}
        {state.step === 'done' && (
          <div className="mt-1 space-y-4"><p className="text-muted">Objectives, a roadmap and first tasks are suggested. Nothing is saved to the project until you approve it.</p>
            <Button look="primary" onClick={() => navigate(`/p/${created.project_id}/review`)}>Review the suggestions</Button></div>
        )}
        {state.step === 'failed' && (
          <div className="mt-3 space-y-4"><Notice tone="warn">{state.message} Your description is saved in the project.</Notice><Button onClick={() => void start()}>Try again</Button></div>
        )}
      </section>
      <Notice>
        <strong>This browser is your access to the project.</strong> There is no account behind it. If you clear its data, or use private browsing, you lose ownership. On the Members page you can create a device code as a spare key.
      </Notice>
      <ButtonLink to={`/p/${created.project_id}`} look={state.step === 'done' || state.step === 'working' ? 'plain' : 'primary'}>Open the project</ButtonLink>
    </div>
  )
}
