// Shared by the pages outside a project: header, and the list of my projects.
import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { call, db, run } from '../lib/supabase'

export const Logo = () => (
  <Link to="/" className="inline-flex items-center gap-2.5 font-display text-lg font-bold">
    <img src="/icon.svg" alt="" className="size-7" />Project Memory
  </Link>
)

export function PublicPage({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5">
        <Logo />
        <nav className="flex gap-5 font-semibold"><Link to="/join" className="hover:text-pen">Join</Link><Link to="/new" className="hover:text-pen">New project</Link></nav>
      </header>
      <main className="mx-auto w-full max-w-6xl grow px-5 pb-16">{children}</main>
      <footer className="mx-auto w-full max-w-6xl px-5 py-8 text-sm text-muted">
        <Link to="/privacy" className="underline underline-offset-3">Where your data is kept, and what AI sees</Link>
      </footer>
    </div>
  )
}

export interface MyProject { id: string; name: string; description: string }
export function useMyProjects() {
  return useQuery({
    queryKey: ['my-projects'],
    queryFn: async () => {
      if (!(await db.auth.getSession()).data.session) return []
      return (await run(db.from('projects').select('id, name, description').order('updated_at', { ascending: false }))) as MyProject[]
    },
  })
}

export interface MyRequest { id: string; project_id: string | null; project_name: string; status: 'pending' | 'approved' | 'rejected' | 'cancelled'; created_at: string }
/** Polled, because someone who is waiting is not a member yet and gets no live updates. */
export function useMyRequests() {
  return useQuery({
    queryKey: ['my-requests'],
    queryFn: async () => ((await db.auth.getSession()).data.session ? call<MyRequest[]>('my_join_requests') : []),
    refetchInterval: (query) => (query.state.data?.some((r) => r.status === 'pending') ? 5000 : false),
  })
}
