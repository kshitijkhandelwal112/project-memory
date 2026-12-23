// The Cloudflare Worker. It serves the web app's files and three small API routes:
//
//   GET  /api/status      is AI configured, and which model?
//   POST /api/ai          run the AI on submitted material -> stores a proposal
//   POST /api/ai/vision   read the text in one image
//
// The Worker holds no database secret. It forwards the caller's own session token,
// so the database applies exactly the same rules as for the browser.

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { AiStatus } from '../shared/domain'
import { loadContext, loadSources } from './ai/context'
import { interpret, parseJson, type Interpretation } from './ai/interpret'
import { INIT_PROMPT, PROCESS_PROMPT, ROADMAP_PROMPT, VISION_PROMPT } from './ai/prompts'
import { AiError, createProvider, type AiProvider, type GenerateRequest } from './ai/provider'
import type { Env } from './env'

const MAX_SOURCE_CHARS = 60_000
const MAX_ANSWER_TOKENS = 6_000
const MAX_IMAGE_CHARS = 1_500_000 // a data: URL of about 1 MB
const CHARS_PER_TOKEN = 3.5

const requestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('init'), projectId: z.uuid(), sourceIds: z.array(z.uuid()).min(1).max(5) }),
  z.object({ kind: z.literal('process'), projectId: z.uuid(), sourceIds: z.array(z.uuid()).min(1).max(10) }),
  z.object({ kind: z.literal('roadmap'), projectId: z.uuid(), instruction: z.string().max(2000) }),
])
const visionSchema = z.object({
  projectId: z.uuid(),
  image: z.string().max(MAX_IMAGE_CHARS).regex(/^data:image\/(png|jpeg|webp);base64,/),
})

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message)
  }
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const { pathname } = new URL(request.url)
    try {
      if (pathname === '/api/status' && request.method === 'GET') return Response.json(status(env))
      if (request.method !== 'POST') throw new HttpError(404, 'not_found', 'Not found.')
      const work =
        pathname === '/api/ai' ? runAi(request, env) : pathname === '/api/ai/vision' ? readImage(request, env) : null
      if (!work) throw new HttpError(404, 'not_found', 'Not found.')
      // If the person closes the tab, let the work finish: the result is stored either way.
      ctx.waitUntil(work.catch(() => {}))
      return Response.json(await work)
    } catch (error) {
      return errorResponse(error)
    }
  },
} satisfies ExportedHandler<Env>

function status(env: Env): AiStatus {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) {
    return { ready: false, provider: '', model: '', missing: 'SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are not set on the Worker.' }
  }
  try {
    const provider = createProvider(env)
    return { ready: true, provider: provider.name, model: provider.model }
  } catch (error) {
    return { ready: false, provider: '', model: '', missing: (error as Error).message }
  }
}

function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) return Response.json({ code: error.code, message: error.message }, { status: error.status })
  if (error instanceof AiError) {
    const http = { quota: 429, busy: 503, unavailable: 502, too_large: 413, bad_answer: 502, not_configured: 503 }[error.code]
    return Response.json({ code: error.code, message: error.message }, { status: http })
  }
  // Never log request content: it is private project material.
  console.error('Unexpected error:', error instanceof Error ? error.name : 'unknown')
  return Response.json({ code: 'error', message: 'Something went wrong on the server. Your material is saved.' }, { status: 500 })
}

/** A database client that acts as the person who made the request. */
function databaseFor(request: Request, env: Env): SupabaseClient {
  const authorization = request.headers.get('authorization')
  if (!authorization?.startsWith('Bearer ')) throw new HttpError(401, 'no_session', 'Your browser session is missing. Reload the page.')
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) throw new HttpError(503, 'not_configured', 'The server is not connected to its database yet.')
  return createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    global: { headers: { authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) throw new HttpError(400, 'bad_request', 'The request was not understood.')
  return parsed.data
}

/** Calls a database function. Our own messages (codes PM...) are passed on as they are. */
async function rpc<T>(db: SupabaseClient, name: string, args: object): Promise<T> {
  const { data, error } = await db.rpc(name, args)
  if (!error) return data as T
  if (error.code === 'PM429') throw new HttpError(429, 'limit', error.message)
  if (error.code?.startsWith('PM')) throw new HttpError(400, 'refused', error.message)
  if (error.code === '42501' || error.code?.startsWith('PGRST3')) throw new HttpError(403, 'forbidden', 'You do not have access to this project.')
  if (error.code === '23503') throw new HttpError(400, 'refused', 'That material does not belong to this project.')
  throw new Error(`Database function ${name} failed`)
}

/** Opens a session (which checks membership and quota), runs the work, always closes the session. */
async function withSession<T>(
  db: SupabaseClient, provider: AiProvider,
  session: { projectId: string; kind: string; instruction: string; sourceIds: string[] },
  prompt: GenerateRequest, imageTokens: number,
  work: (id: string, generate: (r: GenerateRequest) => Promise<string>, usage: () => object) => Promise<T>,
): Promise<T> {
  const inputTokens = (prompt.system.length + prompt.user.length) / CHARS_PER_TOKEN + imageTokens
  const id = await rpc<string>(db, 'begin_ai_session', {
    p_project: session.projectId, p_kind: session.kind, p_instruction: session.instruction, p_sources: session.sourceIds,
    p_model: provider.model, p_estimated_neurons: Math.ceil(provider.cost(inputTokens, prompt.maxTokens)),
  })
  let input = 0, output = 0
  const generate = async (request: GenerateRequest) => {
    const result = await provider.generate(request)
    input += result.inputTokens || Math.ceil(inputTokens)
    output += result.outputTokens || Math.ceil(result.text.length / CHARS_PER_TOKEN)
    return result.text
  }
  const usage = () => ({ input_tokens: input, output_tokens: output, neurons: provider.cost(input, output).toFixed(2) })
  try {
    return await work(id, generate, usage)
  } catch (error) {
    const message = error instanceof AiError || error instanceof HttpError ? error.message : 'Unexpected error'
    await db.rpc('fail_ai_session', { p_session: id, p_error: message, p_usage: usage() })
    throw error
  }
}

async function runAi(request: Request, env: Env) {
  const db = databaseFor(request, env)
  const body = await readBody(request, requestSchema)
  const provider = createProvider(env)
  const sourceIds = body.kind === 'roadmap' ? [] : [...new Set(body.sourceIds)]
  const instruction = body.kind === 'roadmap' ? body.instruction : ''

  const [context, material] = await Promise.all([
    loadContext(db, body.projectId),
    sourceIds.length ? loadSources(db, body.projectId, sourceIds, MAX_SOURCE_CHARS) : { items: [], unreadable: [], shortened: false, titles: [] },
  ])
  if (sourceIds.length && !material.items.some((s) => s.text.trim())) {
    throw new HttpError(400, 'nothing_to_read', 'There is no readable text in this material yet. Add a short note about it, or let AI read the image.')
  }

  const today = new Date().toISOString().slice(0, 10)
  const user = [
    `Today is ${today}.`,
    `<project>\n${context.text}\n</project>`,
    ...material.items.map((s, i) => `<material id="${s.label}" title="${material.titles[i].replace(/["<>]/g, '')}">\n${s.text}\n</material>`),
    instruction && `Request from a member: ${instruction}`,
  ].filter(Boolean).join('\n\n')
  const prompt = { system: { init: INIT_PROMPT, process: PROCESS_PROMPT, roadmap: ROADMAP_PROMPT }[body.kind], user, maxTokens: MAX_ANSWER_TOKENS }

  return withSession(db, provider, { projectId: body.projectId, kind: body.kind, instruction, sourceIds }, prompt, 0, async (id, generate, usage) => {
    const answer = await generate(prompt)
    let result: Interpretation
    try {
      result = interpret(parseJson(answer), context, material.items)
    } catch {
      // One chance to repair a malformed answer; then give up honestly.
      const repaired = await generate({
        system: 'Repair this into one valid JSON object. Keep the content. If it was cut off, close it after the last complete item. Output only JSON.',
        user: answer.slice(0, 24_000), maxTokens: MAX_ANSWER_TOKENS,
      })
      result = interpret(parseJson(repaired), context, material.items)
    }
    if (material.shortened) result.uncertainties.push('The material was longer than one request allows, so the end of it was not read. Send the rest separately.')
    if (material.unreadable.length) result.uncertainties.push(`No text could be read from: ${material.unreadable.join(', ')}.`)
    const proposalId = await rpc<string>(db, 'complete_ai_session', { p_session: id, p_result: result, p_usage: usage() })
    return { proposalId }
  })
}

async function readImage(request: Request, env: Env) {
  const db = databaseFor(request, env)
  const body = await readBody(request, visionSchema)
  const provider = createProvider(env)
  const prompt = { system: 'You transcribe images.', user: VISION_PROMPT, image: body.image, maxTokens: 2500 }
  return withSession(db, provider, { projectId: body.projectId, kind: 'vision', instruction: '', sourceIds: [] }, prompt, 1200, async (id, generate, usage) => {
    const text = await generate(prompt)
    await rpc(db, 'complete_vision_session', { p_session: id, p_usage: usage() })
    return { text: text.trim() }
  })
}
