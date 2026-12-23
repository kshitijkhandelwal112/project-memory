import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// The well-known key of every LOCAL Supabase stack. It is not a secret and opens nothing online.
const LOCAL_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
export const url = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321'
export const key = process.env.SUPABASE_ANON_KEY ?? LOCAL_ANON_KEY

export function visitor(): SupabaseClient {
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

/** A new browser: its own anonymous session, exactly what the web app creates. */
export async function newBrowser(): Promise<SupabaseClient> {
  const client = visitor()
  const { error } = await client.auth.signInAnonymously()
  if (error) throw error
  return client
}

/** Unwraps a Supabase result, failing the test on an unexpected error. */
export async function ok<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data as NonNullable<T>
}

export async function newProject(owner: SupabaseClient, name = 'QEC Research', context = '') {
  const made = await ok(owner.rpc('create_project', { p_name: name, p_display_name: 'Asha', p_context: context }))
  return made as { project_id: string; key: string; source_id: string | null }
}

export async function admit(owner: SupabaseClient, joiner: SupabaseClient, project: { project_id: string; key: string }, name = 'Bilal') {
  await ok(joiner.rpc('request_to_join', { p_key: project.key, p_display_name: name }))
  const requests = await ok(
    owner.from('join_requests').select('id').eq('project_id', project.project_id).eq('display_name', name).eq('status', 'pending'),
  )
  const { error } = await owner.rpc('decide_join_request', { p_request: requests[0].id, p_approve: true })
  if (error) throw error
  const members = await ok(joiner.from('project_members').select('id').eq('project_id', project.project_id).eq('display_name', name))
  return members[0].id as string
}

/** What the Worker does, minus the model: open a session and store an answer. */
export async function aiProposal(client: SupabaseClient, project: string, sources: string[], result: object) {
  const session = await ok(
    client.rpc('begin_ai_session', {
      p_project: project, p_kind: 'process', p_instruction: 'test', p_sources: sources, p_model: 'test', p_estimated_neurons: 100,
    }),
  )
  return (await ok(
    client.rpc('complete_ai_session', { p_session: session, p_result: result, p_usage: { input_tokens: 10, output_tokens: 5, neurons: 3 } }),
  )) as string
}
