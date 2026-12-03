'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getAuthUser, getGymCore } from '@/lib/dal'
import { logger } from '@/lib/logger'
import { getTokenEncKey, isRazorpayConfigured, isRazorpayEnabledForGym } from '@/lib/razorpay/config'
import { decryptToken } from '@/lib/razorpay/crypto'
import { revokeToken } from '@/lib/razorpay/oauth'
import type { RazorpayConnectionStatus, RazorpayStatus } from '@/types/razorpay'

export type { RazorpayStatus } from '@/types/razorpay'

const HIDDEN: RazorpayStatus = { available: false, status: 'not_connected', accountId: null, mode: null }

/** The signed-in owner's Razorpay connection, without tokens. `available` false hides the card. */
export async function getRazorpayStatus(): Promise<RazorpayStatus> {
  const { user } = await getAuthUser()
  if (!user) return HIDDEN
  const { gym } = await getGymCore(user.id)
  if (!gym || !isRazorpayEnabledForGym(gym.id)) return HIDDEN

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_owner_razorpay_status')
  if (error || !data) {
    logger.error('razorpay_status_failed', { error: error?.message })
    // Fail visible, not hidden: the card shows "not connected" rather than vanishing on a blip.
    return { available: true, status: 'not_connected', accountId: null, mode: null }
  }
  const row = data as { status: RazorpayConnectionStatus; accountId: string | null; mode: 'test' | 'live' | null }
  return { available: true, status: row.status, accountId: row.accountId, mode: row.mode }
}

/**
 * Disconnect: best-effort revoke at Razorpay, then delete the gym's connection row (and with it the
 * encrypted tokens). Allowed for a lapsed gym too, so an owner can always cut our access. Payments
 * already made still apply: the attempts keep their own account snapshot.
 */
export async function disconnectRazorpay(): Promise<{ ok: boolean; error?: string }> {
  const { user } = await getAuthUser()
  if (!user) return { ok: false, error: 'Unauthorized' }
  const { gym } = await getGymCore(user.id)
  if (!gym) return { ok: false, error: 'Gym not found' }

  // Service role: gym_razorpay_accounts has no client access. Scoped by the session's own gym.
  const admin = createAdminClient()
  const { data: row, error: readError } = await admin
    .from('gym_razorpay_accounts')
    .select('access_token_enc, refresh_token_enc')
    .eq('gym_id', gym.id)
    .maybeSingle()
  if (readError) {
    logger.error('razorpay_disconnect_read_failed', { gymId: gym.id, error: readError.message })
    return { ok: false, error: 'Could not disconnect. Please try again.' }
  }
  if (!row) return { ok: true }

  const key = getTokenEncKey()
  if (key && isRazorpayConfigured()) {
    const revokes: Promise<void>[] = []
    for (const [enc, hint] of [[row.refresh_token_enc, 'refresh_token'], [row.access_token_enc, 'access_token']] as const) {
      if (!enc) continue
      try {
        revokes.push(revokeToken(decryptToken(enc, gym.id, key), hint))
      } catch {
        // Undecryptable token: nothing to revoke, the row is deleted below anyway.
      }
    }
    const results = await Promise.allSettled(revokes)
    if (results.some(r => r.status === 'rejected')) logger.warn('razorpay_disconnect_revoke_failed', { gymId: gym.id })
  }

  const { error: deleteError } = await admin.from('gym_razorpay_accounts').delete().eq('gym_id', gym.id)
  if (deleteError) {
    logger.error('razorpay_disconnect_delete_failed', { gymId: gym.id, error: deleteError.message })
    return { ok: false, error: 'Could not disconnect. Please try again.' }
  }
  logger.info('razorpay_disconnected', { gymId: gym.id })
  return { ok: true }
}
