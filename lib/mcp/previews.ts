import 'server-only'
import type { McpContext } from '@/lib/mcp/types'

/**
 * Preview -> confirm store for AI-initiated writes.
 *
 * A write tool never acts on the first call: it stores what it WOULD do here and returns a
 * preview_id. The confirm tool takes only that id and executes the STORED args, so the model
 * cannot change the target or amount between the owner's "yes" and the write. Rows are scoped
 * by RLS (owner, own user_id) and again by explicit gym_id / user_id filters.
 */

const PREVIEW_TTL_MS = 10 * 60_000

export const PREVIEW_INVALID_MESSAGE = 'This preview has expired or was already used. Create a new preview.'

export type PreviewCreated =
  | { ok: true; preview_id: string; expires_at: string; summary: Record<string, unknown> }
  | { ok: false; code: string; message: string }

export async function createPreview(
  ctx: McpContext,
  action: string,
  args: Record<string, unknown>,
  summary: Record<string, unknown>,
): Promise<PreviewCreated> {
  const expiresAt = new Date(Date.now() + PREVIEW_TTL_MS).toISOString()
  const { data, error } = await ctx.supabase
    .from('ai_action_previews')
    .insert({ gym_id: ctx.gym.id, user_id: ctx.userId, action, args, summary, expires_at: expiresAt })
    .select('id')
    .single()
  if (error || !data) {
    ctx.log.error('mcp preview insert failed', error)
    return { ok: false, code: 'PREVIEW_FAILED', message: 'Could not prepare the preview of this change. Nothing was changed. Please try again in a minute.' }
  }
  return { ok: true, preview_id: data.id as string, expires_at: expiresAt, summary }
}

export type PreviewConsumed =
  | { ok: true; args: Record<string, unknown> }
  | { ok: false; code: string; message: string }

/**
 * Atomically marks the preview used and returns its args. One conditional UPDATE (not
 * select-then-update) so two concurrent confirms cannot both win.
 */
export async function consumePreview(ctx: McpContext, previewId: string, action: string): Promise<PreviewConsumed> {
  const { data, error } = await ctx.supabase
    .from('ai_action_previews')
    .update({ used_at: new Date().toISOString() })
    .eq('id', previewId)
    .eq('gym_id', ctx.gym.id)
    .eq('user_id', ctx.userId)
    .eq('action', action)
    .is('used_at', null)
    .gt('expires_at', new Date().toISOString())
    .select('args')
    .maybeSingle()
  if (error) {
    ctx.log.error('mcp preview consume failed', error)
    return { ok: false, code: 'PREVIEW_FAILED', message: 'Could not confirm the previewed change. Nothing was changed. Please try again in a minute.' }
  }
  if (!data) return { ok: false, code: 'PREVIEW_INVALID', message: PREVIEW_INVALID_MESSAGE }
  return { ok: true, args: (data.args ?? {}) as Record<string, unknown> }
}
