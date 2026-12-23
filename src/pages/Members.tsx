import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Badge, Button, Confirm, CopyButton, Dialog, Field, Input, Loading, Menu, Notice, PageHeader, Sheet } from '../components/ui'
import { useAction } from '../data/actions'
import { useJoinRequests, useMembers, useProject, useProjectKey } from '../data/project'
import type { Member } from '../data/types'
import { Person } from '../features/people'
import { ago, day, plural } from '../lib/format'
import { call } from '../lib/supabase'

type Open = { type: 'remove' | 'transfer'; member: Member } | { type: 'rotate' | 'leave' | 'rename' } | { type: 'code'; code: string } | null

export function MembersPage() {
  const { project, me, isOwner } = useProject()
  const { data: members } = useMembers()
  const { data: requests = [] } = useJoinRequests()
  const { data: projectKey } = useProjectKey()
  const [open, setOpen] = useState<Open>(null)
  const navigate = useNavigate()
  const close = () => setOpen(null)

  const decide = useAction((id: string, approve: boolean) => call('decide_join_request', { p_request: id, p_approve: approve }))
  const remove = useAction((m: Member) => call('remove_member', { p_member: m.id }).then(close), { done: 'Member removed' })
  const transfer = useAction((m: Member) => call('transfer_ownership', { p_project: project.id, p_member: m.id }).then(close), { done: 'Ownership transferred' })
  const rotate = useAction(() => call('rotate_project_key', { p_project: project.id }).then(close), { done: 'New key created. The old one no longer works.' })
  const leave = useAction(() => call('leave_project', { p_project: project.id }).then(() => navigate('/')))
  const makeCode = useAction(async () => setOpen({ type: 'code', code: await call<string>('create_device_code', { p_project: project.id }) }))
  if (!members) return <Loading />
  const active = members.filter((m) => m.status === 'active').sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner'))
  const former = members.filter((m) => m.status === 'removed')
  return (
    <>
      <PageHeader title="Members" />
      <div className="max-w-3xl space-y-10">
        {isOwner && requests.length > 0 && (
          <section>
            <h2 className="mb-1 text-xl">{plural(requests.length, 'person wants', 'people want')} to join</h2>
            <p className="mb-3 text-muted">Names are not verified. If you are unsure, ask the person in your group chat before you admit them.</p>
            <Sheet><ul className="divide-y">{requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <span className="min-w-0 grow"><span className="font-semibold">{r.display_name}</span> <span className="text-sm text-muted">{ago(r.created_at)}</span>{r.message && <span className="block text-muted">{r.message}</span>}</span>
                <Button small disabled={decide.busy} onClick={() => decide.start(r.id, false)}>Reject</Button>
                <Button small look="primary" disabled={decide.busy} onClick={() => decide.start(r.id, true)}>Admit</Button>
              </li>))}</ul></Sheet>
          </section>
        )}
        {isOwner && (
          <section>
            <h2 className="mb-1 text-xl">Project key</h2>
            <p className="text-muted">Share it with your group. It only lets people ask; you admit each one.</p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <code className="bg-marker px-2 py-1 font-sans text-lg font-bold tracking-wide">{projectKey ?? '…'}</code>
              {projectKey && <><CopyButton text={projectKey} label="Copy key" /><CopyButton text={`${location.origin}/join#${projectKey}`} label="Copy invite link" /></>}
              <Button small look="quiet" onClick={() => setOpen({ type: 'rotate' })}>Replace key</Button>
            </div>
          </section>
        )}
        <section>
          <h2 className="mb-3 text-xl">{plural(active.length, 'member')}</h2>
          <Sheet><ul className="divide-y">{active.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-5 py-3">
              <Person id={m.id} withName className="font-semibold" />{m.id === me.id && <span className="text-muted">you</span>}{m.role === 'owner' && <Badge tone="pen">Owner</Badge>}
              <span className="ml-auto text-sm text-muted max-sm:hidden">since {day(m.joined_at)}</span>
              <span className="w-8">{m.id === me.id
                ? <Menu label="Options for you" items={[{ label: 'Change my name', onSelect: () => setOpen({ type: 'rename' }) }, { label: 'Leave project', danger: true, hidden: isOwner, onSelect: () => setOpen({ type: 'leave' }) }]} />
                : isOwner && <Menu label={`Options for ${m.display_name}`} items={[{ label: 'Make owner', onSelect: () => setOpen({ type: 'transfer', member: m }) }, { label: 'Remove', danger: true, onSelect: () => setOpen({ type: 'remove', member: m }) }]} />}</span>
            </li>))}</ul></Sheet>
          {former.length > 0 && <p className="mt-3 text-sm text-muted">No longer members: {former.map((m) => m.display_name).join(', ')}. Their contributions stay.</p>}
        </section>
        <section>
          <h2 className="mb-1 text-xl">Your access</h2>
          <p className="max-w-[68ch] text-muted">
            This browser is your membership. If its data is cleared, {isOwner ? 'you lose ownership and nobody can approve changes or admit people any more' : 'you have to ask to join again'}. A device code is a spare key: it moves your membership to another browser, once.
          </p>
          <Button className="mt-3" busy={makeCode.busy} onClick={() => makeCode.start()}>Create a device code</Button>
        </section>
      </div>

      {open?.type === 'remove' && <Confirm title={`Remove ${open.member.display_name}?`} action="Remove member" busy={remove.busy} onConfirm={() => remove.start(open.member)} onClose={close}><p>They lose access immediately. What they added stays, with their name. They still know the project key, so replace it if they should not ask again.</p></Confirm>}
      {open?.type === 'transfer' && <Confirm title={`Make ${open.member.display_name} the owner?`} action="Transfer ownership" busy={transfer.busy} onConfirm={() => transfer.start(open.member)} onClose={close}><p>You become an ordinary member. Only they can give it back.</p></Confirm>}
      {open?.type === 'rotate' && <Confirm title="Replace the project key?" action="Replace key" busy={rotate.busy} onConfirm={() => rotate.start()} onClose={close}><p>The current key and invite link stop working. Members keep their access.</p></Confirm>}
      {open?.type === 'leave' && <Confirm title="Leave this project?" action="Leave project" busy={leave.busy} onConfirm={() => leave.start()} onClose={close}><p>To come back you need the project key and a new approval.</p></Confirm>}
      {open?.type === 'rename' && <Rename onClose={close} />}
      {open?.type === 'code' && (
        <Dialog open title="Your device code" onClose={close}>
          <div className="space-y-4">
            <p><code className="bg-marker px-1.5 py-0.5 font-sans font-bold [overflow-wrap:anywhere]">{open.code}</code></p>
            <CopyButton text={open.code} label="Copy code" />
            <Notice tone="warn">Store it somewhere private, such as a password manager. Whoever has it can take over your membership. It is shown only now, works once, and a new code replaces it.</Notice>
            <p className="text-muted">To use it, open {location.host}/move in the other browser.</p>
          </div>
        </Dialog>
      )}
    </>
  )
}

function Rename({ onClose }: { onClose: () => void }) {
  const { project, me } = useProject()
  const [name, setName] = useState(me.display_name)
  const save = useAction(() => call('rename_me', { p_project: project.id, p_display_name: name }).then(onClose))
  return (
    <Dialog open title="Change your name" onClose={onClose}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.start() }}>
        <Field label="Name in this project">{(id) => <Input id={id} required autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button type="submit" look="primary" busy={save.busy}>Save name</Button></div>
      </form>
    </Dialog>
  )
}
