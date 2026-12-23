import { describe, expect, it } from 'vitest'
import { AiError, createProvider } from '../../worker/ai/provider'

// A stand-in for the Workers AI binding: checks what we send and how we read replies and errors.
const binding = (run: (model: string, input: Record<string, unknown>) => unknown) => ({ run: async (m: string, i: never) => run(m, i) }) as unknown as Ai
const ask = (AI: Ai) => createProvider({ AI }).generate({ system: 's', user: 'u', maxTokens: 50 })

describe('Workers AI provider', () => {
  it('sends the documented request format and reads the reply', async () => {
    let sent: unknown
    const result = await ask(binding((model, input) => {
      sent = { model, ...input }
      return { choices: [{ message: { content: 'hello' } }], usage: { prompt_tokens: 7, completion_tokens: 2 } }
    }))
    expect(result).toEqual({ text: 'hello', inputTokens: 7, outputTokens: 2 })
    expect(sent).toMatchObject({
      model: '@cf/google/gemma-4-26b-a4b-it', max_completion_tokens: 50, chat_template_kwargs: { enable_thinking: false },
      messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }],
    })
  })

  it.each([
    ['3036: You have used up your daily free allocation of 10,000 neurons', 'quota', 'resets at 00:00 UTC'],
    ['3040: Capacity temporarily exceeded', 'busy', 'try again'],
    ['5035: Model requires Workers Paid plan', 'unavailable', 'paid plan'],
    ['5028: Model deprecated', 'unavailable', 'no longer available'],
    ['something else', 'unavailable', 'try again later'],
  ])('explains "%s"', async (message, code, text) => {
    const error = await ask(binding(() => { throw new Error(message) })).catch((e: unknown) => e as AiError)
    expect(error).toBeInstanceOf(AiError)
    expect(error).toMatchObject({ code })
    expect((error as AiError).message).toContain(text)
  })

  it('knows what a request costs', () => {
    const provider = createProvider({ AI: binding(() => null) })
    expect(provider.cost(6000, 2000)).toBeCloseTo(109.1, 1)
    // An unlisted model counts as expensive, so the daily limit still protects the account.
    expect(createProvider({ AI: binding(() => null), AI_MODEL: '@cf/new/model' }).cost(6000, 2000)).toBeGreaterThan(500)
  })
})

describe('configuration', () => {
  it('says what is missing instead of pretending', () => {
    expect(() => createProvider({})).toThrow('binding is missing')
    expect(() => createProvider({ AI_PROVIDER: 'openai-compatible' })).toThrow('AI_BASE_URL')
    expect(() => createProvider({ AI_PROVIDER: 'magic' })).toThrow('unknown provider')
  })
})
