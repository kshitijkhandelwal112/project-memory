import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

/** False when the site was built without its database address; App.tsx then says so. */
export const isConfigured = Boolean(url && key)

// Both values are public by design. What protects the data is row level security.
export const db: SupabaseClient = createClient(url || 'http://not-configured.invalid', key || 'none', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'project-memory-session' },
})

/** An error whose message is meant to be read by the person using the app. */
export class AppError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message)
  }
}

type Result<T> = { data: T; error: { message: string; code?: string } | null }

/** Awaits a Supabase call and turns its error into something readable. */
export async function run<T>(query: PromiseLike<Result<T>>): Promise<NonNullable<T>> {
  const { data, error } = await query
  if (error) throw readable(error)
  return data as NonNullable<T>
}

const PAGE = 1000
/**
 * Supabase returns at most 1000 rows per request and does not say when it cut
 * something off. This asks for page after page until one is not full.
 * The query needs a fixed order, otherwise pages could overlap.
 */
export async function runAll<T>(page: (from: number, to: number) => PromiseLike<Result<unknown>>): Promise<T[]> {
  const all: T[] = []
  for (let from = 0; ; from += PAGE) {
    const rows = (await run(page(from, from + PAGE - 1))) as T[]
    all.push(...rows)
    if (rows.length < PAGE) return all
  }
}

export function call<T = void>(name: string, args: object = {}): Promise<T> {
  return run(db.rpc(name, args)) as Promise<T>
}

function readable({ message, code }: { message: string; code?: string }): AppError {
  if (code?.startsWith('PM')) return new AppError(message, code) // our own wording
  if (code === '42501') return new AppError('You do not have permission to do that in this project.', code)
  if (code === '23514') return new AppError('One of the values is too long or not allowed. Check dates and text length.', code)
  if (code === '23505') return new AppError('That already exists.', code)
  if (/fetch|network/i.test(message)) return new AppError('The server cannot be reached. Check your connection and try again.', 'offline')
  return new AppError(message, code)
}

/**
 * Creates this browser's anonymous identity when it is first needed (creating or
 * joining a project), so that people who only look at the landing page get none.
 */
export async function ensureSession(): Promise<string> {
  const { data } = await db.auth.getSession()
  if (data.session) return data.session.user.id
  const { data: created, error } = await db.auth.signInAnonymously()
  if (error?.status === 429) {
    throw new AppError('Too many new browsers signed up from this network in the last hour. Try again later, or use another connection.')
  }
  if (error || !created.user) throw new AppError(error?.message ?? 'This browser could not get an identity.')
  // Ask the browser not to throw the identity away when disk space gets low.
  void navigator.storage?.persist?.()
  return created.user.id
}
