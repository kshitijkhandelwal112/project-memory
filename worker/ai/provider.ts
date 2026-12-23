// The one place the rest of the app talks to an AI model.
// To add a provider: write a class with generate(), then add it to createProvider().

import type { Env } from '../env'
import { OpenAiCompatibleProvider } from './openai-compatible'
import { WorkersAiProvider } from './workers-ai'

export interface GenerateRequest {
  system: string
  user: string
  /** An image as a data: URL, for models that can see. */
  image?: string
  maxTokens: number
}

export interface GenerateResult {
  text: string
  inputTokens: number
  outputTokens: number
}

export interface AiProvider {
  readonly name: string
  readonly model: string
  generate(request: GenerateRequest): Promise<GenerateResult>
  /** Cost in Workers AI "neurons"; 0 when the provider does not bill in them. */
  cost(inputTokens: number, outputTokens: number): number
}

/** An AI failure with a message that can be shown to the person who pressed the button. */
export class AiError extends Error {
  constructor(
    readonly code: 'quota' | 'busy' | 'unavailable' | 'too_large' | 'bad_answer' | 'not_configured',
    message: string,
  ) {
    super(message)
  }
}

export const DEFAULT_MODEL = '@cf/google/gemma-4-26b-a4b-it'

export function createProvider(env: Env): AiProvider {
  const provider = env.AI_PROVIDER || 'workers-ai'
  if (provider === 'workers-ai') {
    if (!env.AI) throw new AiError('not_configured', 'AI is not set up on this server: the Workers AI binding is missing.')
    return new WorkersAiProvider(env.AI, env.AI_MODEL || DEFAULT_MODEL)
  }
  if (provider === 'openai-compatible') {
    if (!env.AI_BASE_URL || !env.AI_MODEL) {
      throw new AiError('not_configured', 'AI is not set up on this server: AI_BASE_URL and AI_MODEL are needed.')
    }
    return new OpenAiCompatibleProvider(env.AI_BASE_URL, env.AI_MODEL, env.AI_API_KEY)
  }
  throw new AiError('not_configured', `AI is not set up on this server: unknown provider "${provider}".`)
}

/** The answer format used by both providers (OpenAI "chat completions"). */
export function readChatCompletion(answer: unknown): GenerateResult {
  const a = (answer ?? {}) as {
    choices?: { message?: { content?: unknown }; finish_reason?: string }[]
    response?: unknown // older Workers AI models
    usage?: { prompt_tokens?: number; completion_tokens?: number }
  }
  const content = a.choices?.[0]?.message?.content ?? a.response
  const text = typeof content === 'string' ? content : content && typeof content === 'object' ? JSON.stringify(content) : ''
  if (!text.trim()) throw new AiError('bad_answer', 'The AI returned an empty answer. Try again.')
  return { text, inputTokens: a.usage?.prompt_tokens ?? 0, outputTokens: a.usage?.completion_tokens ?? 0 }
}

export function chatMessages({ system, user, image }: GenerateRequest) {
  return [
    { role: 'system', content: system },
    {
      role: 'user',
      content: image ? [{ type: 'text', text: user }, { type: 'image_url', image_url: { url: image } }] : user,
    },
  ]
}

export function withTimeout<T>(work: Promise<T>, seconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AiError('busy', 'The AI took too long to answer. Try again, or send less text at once.')), seconds * 1000)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}
