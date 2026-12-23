import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, ButtonLink, Field, Input, Notice } from '../components/ui'
import { ago } from '../lib/format'
import { call, ensureSession } from '../lib/supabase'
import { PublicPage, useMyRequests } from './public'

export function JoinPage() {
  // Invite links look like /join#PM-...; the part after # is never sent to a server.
  const [form, setForm] = useState({ key: decodeURIComponent(location.hash.slice(1)), name: '', message: '' })
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const { data: requests = [] } = useMyRequests()
  const client = useQueryClient()
  const navigate = useNavigate()
  const refresh = () => client.invalidateQueries({ queryKey: ['my-requests'] })

  const submit = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await ensureSession()
      const answer = await call<{ status: string; project_id?: string }>('request_to_join', { p_key: form.key, p_display_name: form.name, p_message: form.message })
      if (answer.status === 'member') navigate(`/p/${answer.project_id}`)
      else setForm({ key: '', name: form.name, message: '' })
      await refresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const shown = requests.filter((r) => r.status !== 'cancelled')
  return (
    <PublicPage>
      <div className="mx-auto max-w-xl space-y-10 pt-4">
        {shown.length > 0 && (
          <section>
            <h2 className="mb-2 text-xl">Your requests</h2>
            <ul className="divide-y rounded-xl border bg-paper">
              {shown.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="grow font-semibold">{r.project_name}</span>
                  {r.status === 'pending' && <><Badge tone="marker">Waiting for the leader</Badge><span className="text-sm text-muted">sent {ago(r.created_at)}</span>
                    <Button small look="quiet" onClick={() => void call('cancel_join_request', { p_request: r.id }).then(refresh)}>Withdraw</Button></>}
                  {r.status === 'approved' && <><Badge tone="good">Approved</Badge><ButtonLink small look="primary" to={`/p/${r.project_id}`}>Open project</ButtonLink></>}
                  {r.status === 'rejected' && <Badge tone="late">Not accepted</Badge>}
                </li>
              ))}
            </ul>
            {shown.some((r) => r.status === 'pending') && <p className="mt-2 text-sm text-muted">This page updates by itself. You can close it and come back in this same browser.</p>}
          </section>
        )}
        <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); void submit() }}>
          <div>
            <h1 className="text-4xl">Join a project</h1>
            <p className="mt-2 text-muted">Your request goes to the project leader. You see the project after they approve it.</p>
          </div>
          <Field label="Project key">{(id) => <Input id={id} required autoFocus={!form.key} placeholder="PM-0000-0000-0000-0000" className="tracking-wide uppercase" autoCapitalize="characters" autoComplete="off" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} />}</Field>
          <Field label="Your name" hint="The leader decides by this name, so use one they will recognise.">{(id) => <Input id={id} required maxLength={60} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
          <Field label="Message to the leader (optional)">{(id) => <Input id={id} maxLength={300} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />}</Field>
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" look="primary" busy={busy}>Ask to join</Button>
        </form>
        <p className="text-muted">Moving from another device? <ButtonLink to="/move" small look="quiet" className="text-pen">Use a device code</ButtonLink></p>
      </div>
    </PublicPage>
  )
}
