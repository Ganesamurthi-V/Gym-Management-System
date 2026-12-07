import 'server-only'
import { PostHog } from 'posthog-node'

interface AiGenerationInput {
  traceId: string
  sessionId: string | null
  spanName: string
  model: string
  messages: { role: string; content: string }[]
  baseUrl: string
  latencySeconds: number
  httpStatus?: number
  inputTokens?: number
  outputTokens?: number
  output?: string
  error?: string
}

let posthogClient: PostHog | null = null
let hasWarnedMissingToken = false
let hasWarnedMissingHost = false

function getPostHogClient(): PostHog | null {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim()

  if (!token) {
    if (!hasWarnedMissingToken && process.env.NODE_ENV !== 'production') {
      hasWarnedMissingToken = true
      console.warn('NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured')
    }
    return null
  }

  if (!host) {
    if (!hasWarnedMissingHost && process.env.NODE_ENV !== 'production') {
      hasWarnedMissingHost = true
      console.warn('NEXT_PUBLIC_POSTHOG_HOST variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_HOST is configured')
    }
    return null
  }

  if (!posthogClient) {
    posthogClient = new PostHog(token, {
      host,
      flushAt: 1,
      flushInterval: 0,
      requestTimeout: 2_000,
      captureAiRequestTimeoutMs: 2_000,
      fetchRetryCount: 0,
      // Prompts and drafts contain support-email content from gym owners: never store them.
      privacyMode: true,
    })
  }

  return posthogClient
}

function providerForBaseUrl(baseUrl: string): string {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase()
    if (host.endsWith('api.groq.com')) return 'groq'
    if (host.endsWith('api.openai.com')) return 'openai'
    if (host.endsWith('openrouter.ai')) return 'openrouter'
    if (host.endsWith('api.together.xyz')) return 'together-ai'
    if (host.endsWith('api.perplexity.ai')) return 'perplexity'
    if (host.endsWith('api.x.ai')) return 'xai'
    if (host === 'localhost' || host === '127.0.0.1') return 'ollama'
  } catch {
    // The model request will return its own error for an invalid configured base URL.
  }
  return 'openai-compatible'
}

/** Sends one direct HTTP model call to the dedicated AI ingestion endpoint. */
export async function captureAiGeneration(input: AiGenerationInput): Promise<void> {
  const posthog = getPostHogClient()
  if (!posthog) return

  try {
    posthog.captureAi({
      event: '$ai_generation',
      properties: {
        $ai_trace_id: input.traceId,
        $ai_session_id: input.sessionId,
        $ai_span_name: input.spanName,
        $ai_model: input.model,
        $ai_provider: providerForBaseUrl(input.baseUrl),
        $ai_input: input.messages,
        ...(input.inputTokens !== undefined ? { $ai_input_tokens: input.inputTokens } : {}),
        ...(input.output !== undefined
          ? { $ai_output_choices: [{ role: 'assistant', content: input.output }] }
          : {}),
        ...(input.outputTokens !== undefined ? { $ai_output_tokens: input.outputTokens } : {}),
        $ai_latency: input.latencySeconds,
        $ai_temperature: 0.3,
        $ai_max_tokens: 800,
        ...(input.httpStatus !== undefined ? { $ai_http_status: input.httpStatus } : {}),
        ...(input.error ? { $ai_is_error: true, $ai_error: input.error } : {}),
      },
    })
    await posthog.flush().catch(() => {})
  } catch {
    // Observability must not affect a completed or failed model request.
  }
}
