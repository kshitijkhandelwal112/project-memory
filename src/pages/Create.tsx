import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Button, ButtonLink, Field, Input, Notice, Textarea } from '../components/ui'
import { createProject } from '../data/actions'
import { useAction } from '../data/hooks'
import { PlainPage } from './Home'

export function CreatePage() {
  const [form, setForm] = useState({ name: '', description: '', context: '' })
  const [error, setError] = useState<string>()
  const navigate = useNavigate()
  const create = useAction(async () => navigate(`/p/${await createProject({ name: form.name.trim(), description: form.description.trim(), context: form.context.trim() })}`), { inForm: true })
  const bind = (name: keyof typeof form) => ({ value: form[name], onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }) })
  return (
    <PlainPage>
      <form className="mx-auto mt-4 max-w-2xl space-y-6" onSubmit={(e) => {
        e.preventDefault()
        if (!form.name.trim()) return setError('Give the project a name.')
        create.run().catch((x: Error) => setError(x.message))
      }}>
        <h1 className="text-3xl">New project</h1>
        <Field label="Name">{(id) => <Input id={id} autoFocus maxLength={120} {...bind('name')} />}</Field>
        <Field label="Short description" hint="One line that tells this project apart from the others.">{(id) => <Input id={id} maxLength={300} {...bind('description')} />}</Field>
        <Field label="Context" hint="Goals, who is involved, constraints, what exists already. It is included in every prompt for Claude, and you can change it any time.">
          {(id) => <Textarea id={id} rows={9} {...bind('context')} />}
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex gap-2"><Button type="submit" look="primary" busy={create.busy}>Create project</Button><ButtonLink to="/">Cancel</ButtonLink></div>
      </form>
    </PlainPage>
  )
}
