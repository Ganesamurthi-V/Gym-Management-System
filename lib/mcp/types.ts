import type { SupabaseClient } from '@supabase/supabase-js'
import type { z } from 'zod'
import type { apiLogger } from '@/lib/logger'

/**
 * Shared contract for the AI connector (remote MCP server at /api/mcp).
 *
 * The caller is a gym owner who signed in through the Supabase OAuth server from Claude or
 * ChatGPT. `supabase` is a client that sends that owner's access token, so RLS scopes every
 * query exactly as it does in the owner console. Tools never use the service-role client and
 * never accept a gym or owner id from the model: the gym comes from the token, server-side.
 */
export type McpContext = {
  userId: string
  /** OAuth client that obtained the token (Claude, ChatGPT, ...), from the token's client_id claim. */
  clientId: string
  gym: { id: string; name: string }
  supabase: SupabaseClient
  log: ReturnType<typeof apiLogger>
}

/** What a tool returns: plain JSON-serialisable data. The route wraps it for MCP. */
export type McpToolResult =
  | { ok: true; data: unknown }
  | { ok: false; code: string; message: string }

export type McpToolDef<S extends z.ZodRawShape = z.ZodRawShape> = {
  name: string
  /** Human title shown by Claude/ChatGPT; required for directory listing. */
  title: string
  description: string
  inputSchema: S
  /** All three are required: the ChatGPT directory rejects tools that omit any. */
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean }
  handler: (args: z.infer<z.ZodObject<S>>, ctx: McpContext) => Promise<McpToolResult>
}

export type McpAuthResult =
  | { ok: true; ctx: McpContext }
  | { ok: false; status: 401 | 403 | 429; code: string; message: string }
