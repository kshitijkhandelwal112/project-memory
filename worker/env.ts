export interface Env {
  SUPABASE_URL?: string
  /** The publishable (formerly "anon") key. Public by design. The Worker never needs the secret key. */
  SUPABASE_PUBLISHABLE_KEY?: string

  /** Cloudflare Workers AI binding, configured in wrangler.jsonc. */
  AI?: Ai
  /** "workers-ai" (default) or "openai-compatible". */
  AI_PROVIDER?: string
  AI_MODEL?: string
  /** Only for "openai-compatible": e.g. http://localhost:11434/v1 for Ollama. */
  AI_BASE_URL?: string
  /** Only for "openai-compatible". A real secret: set it with `wrangler secret put AI_API_KEY`. */
  AI_API_KEY?: string
}
