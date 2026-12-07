'use server'

import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getAuthUser } from '@/lib/dal'
import { gymIsWritable } from '@/lib/subscription-utils'
import { SUBSCRIPTION_ENDED_MESSAGE } from '@/lib/subscriptionGuard'
import { apiLogger } from '@/lib/logger'

const inputSchema = z.object({ enabled: z.boolean() })

/**
 * Switch the AI connector on or off for the signed-in owner's gym. The gym comes from the session
 * (never the client), and the flag is deliberately not cached: the MCP endpoint reads it fresh on
 * every request, so a cached copy here could show "off" while it is still on.
 */
export async function setAiConnectorEnabled(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Invalid request' }

  const { user } = await getAuthUser()
  if (!user) return { ok: false, error: 'Unauthorized' }

  const supabase = await createClient()
  const { data: gym, error: gymError } = await supabase
    .from('gyms')
    .select('id, is_active, subscription_status, plan_type, trial_ends_at, subscription_ends_at')
    .eq('owner_id', user.id)
    .single()
  if (gymError || !gym) return { ok: false, error: 'Gym not found' }
  // A lapsed gym is read-only on the server; the UI paywall is not the only gate.
  if (!gymIsWritable(gym)) return { ok: false, error: SUBSCRIPTION_ENDED_MESSAGE }

  const { error } = await supabase
    .from('gyms')
    .update({ ai_connector_enabled: parsed.data.enabled })
    .eq('id', gym.id)
    .eq('owner_id', user.id)
  if (error) {
    apiLogger('account/ai-connector').error('toggle failed', error)
    return { ok: false, error: 'Could not save. Please try again.' }
  }
  return { ok: true }
}
