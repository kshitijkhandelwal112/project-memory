import { AiError, chatMessages, readChatCompletion, withTimeout, type AiProvider, type GenerateRequest } from './provider'

/** Any server that speaks the OpenAI chat format: Ollama, Gemini's compatibility endpoint, LM Studio, ... */
export class OpenAiCompatibleProvider implements AiProvider {
  readonly name = 'OpenAI-compatible server'
  constructor(private readonly baseUrl: string, readonly model: string, private readonly apiKey?: string) {}

  async generate(request: GenerateRequest) {
    const call = fetch(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}) },
      body: JSON.stringify({ model: this.model, messages: chatMessages(request), max_tokens: request.maxTokens, temperature: 0.2 }),
    })
    const response = await withTimeout(call, 120).catch((error) => {
      throw error instanceof AiError ? error : new AiError('unavailable', 'The AI server could not be reached.')
    })
    if (response.status === 429) throw new AiError('quota', "The AI provider's limit is reached. Your material is saved; try again later.")
    if (response.status === 413) throw new AiError('too_large', 'That is too much material for one request. Send it in smaller parts.')
    if (!response.ok) throw new AiError('unavailable', `The AI server returned an error (${response.status}). Your material is saved; try again later.`)
    return readChatCompletion(await response.json())
  }

  cost() {
    return 0
  }
}
