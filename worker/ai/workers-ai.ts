import { AiError, chatMessages, readChatCompletion, withTimeout, type AiProvider, type GenerateRequest } from './provider'

// Neurons per million tokens [input, output], for models that run on the Workers FREE plan.
// Checked 2026-12-23: https://developers.cloudflare.com/workers-ai/platform/pricing/
const NEURONS_PER_MILLION: Record<string, [number, number]> = {
  '@cf/google/gemma-4-26b-a4b-it': [9091, 27273],
  '@cf/qwen/qwen3-30b-a3b-fp8': [4625, 30475],
  '@cf/zai-org/glm-4.7-flash': [5500, 36400],
  '@cf/openai/gpt-oss-20b': [18182, 27273],
  '@cf/meta/llama-4-scout-17b-16e-instruct': [24545, 77273],
}
// For a model that is not in the list, assume it is expensive rather than free.
const UNKNOWN_MODEL: [number, number] = [60000, 200000]

export class WorkersAiProvider implements AiProvider {
  readonly name = 'Cloudflare Workers AI'
  constructor(private readonly ai: Ai, readonly model: string) {}

  async generate(request: GenerateRequest) {
    const input = {
      messages: chatMessages(request),
      max_completion_tokens: request.maxTokens,
      temperature: 0.2,
      // Hidden "thinking" tokens would use up the free allowance several times faster.
      chat_template_kwargs: { enable_thinking: false },
    }
    try {
      return readChatCompletion(await withTimeout(this.ai.run(this.model as never, input as never) as Promise<unknown>, 120))
    } catch (error) {
      throw translate(error)
    }
  }

  cost(inputTokens: number, outputTokens: number) {
    const [input, output] = NEURONS_PER_MILLION[this.model] ?? UNKNOWN_MODEL
    return (inputTokens * input + outputTokens * output) / 1_000_000
  }
}

// Codes: https://developers.cloudflare.com/workers-ai/platform/errors/
function translate(error: unknown): AiError {
  if (error instanceof AiError) return error
  const text = error instanceof Error ? `${error.message} ${(error as { code?: unknown }).code ?? ''}` : String(error)
  const code = /\b(3036|3040|3006|3007|3008|5035|5007|5028|3042)\b/.exec(text)?.[1]
  switch (code) {
    case '3036':
      return new AiError('quota', "Today's free AI allowance is used up. It resets at 00:00 UTC (05:30 IST). Your material is saved, so you can process it then.")
    case '3040': case '3007': case '3008':
      return new AiError('busy', 'The AI service is busy right now. Your material is saved; try again in a minute.')
    case '3006':
      return new AiError('too_large', 'That is too much material for one request. Send it in smaller parts.')
    case '5035':
      return new AiError('unavailable', 'The configured AI model now needs a paid plan, so it was not used. The site administrator has to choose another model.')
    case '5007': case '5028': case '3042':
      return new AiError('unavailable', 'The configured AI model is no longer available. The site administrator has to choose another model.')
    default:
      return new AiError('unavailable', 'The AI service returned an error. Your material is saved; try again later.')
  }
}
