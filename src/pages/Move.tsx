import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Button, Field, Input, Notice } from '../components/ui'
import { call, ensureSession } from '../lib/supabase'
import { PublicPage } from './public'

export function MovePage() {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const client = useQueryClient()
  const submit = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await ensureSession()
      const project = await call<string>('redeem_device_code', { p_code: code })
      await client.invalidateQueries()
      navigate(`/p/${project}`)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <PublicPage>
      <form className="mx-auto max-w-xl space-y-6 pt-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <div>
          <h1 className="text-4xl">Continue in this browser</h1>
          <p className="mt-2 text-muted">Enter the device code you created on the Members page of your project. Your membership moves here, and the old browser loses access.</p>
        </div>
        <Field label="Device code">{(id) => <Input id={id} required autoFocus autoComplete="off" placeholder="MOVE-0000-0000-0000-0000-0000-0000" className="uppercase" value={code} onChange={(e) => setCode(e.target.value)} />}</Field>
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" look="primary" busy={busy}>Move my membership here</Button>
      </form>
    </PublicPage>
  )
}
