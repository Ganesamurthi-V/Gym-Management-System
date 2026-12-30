import type { SupabaseClient } from '@supabase/supabase-js'
import { deleteCache } from '@/lib/cache'
import { cacheKeys } from '@/lib/cache-keys'
import { todayIST } from '@/lib/utils'
import { sendRenewalMessage, cancelReminderCycles } from '@/lib/whatsapp/automation'
import { publishPushJob } from '@/lib/push/publish'
import { syncMemberToDevices } from '@/lib/devices/commands'
import { PUSH_COPY } from '@/lib/push/payload'

/**
 * What follows a member payment being accepted, shared by the owner's manual approval and the
 * automatic Razorpay path so the two cannot drift: cache bust, the WhatsApp renewal message and
 * reminder cancel (renewals only), putting the member back on the biometric devices (renewals
 * only), and the member push.
 *
 * Everything here is best effort: the money is already recorded, so nothing may throw. The effects
 * are awaited (Promise.allSettled) rather than fired and forgotten, because on Lambda work left
 * running after the response is frozen and may never finish. sendRenewalMessage keeps the WhatsApp
 * per-gym gate and the 24 h recipient limit.
 */

type Log = { error(message: string, err?: unknown): void }

interface Common {
  /** Used only for the member lookup: the owner's session (RLS) or the service role scoped by gymId. */
  db: SupabaseClient
  gymId: string
  gymName: string
  memberId: string
  /** Push dedupe reference: one push per approval. */
  pushRef: string
  log: Log
}

export type AfterApprovalInput =
  | (Common & { kind: 'due' })
  | (Common & {
      kind: 'renewal'
      /** memberships.plan of the new membership, shown in the WhatsApp message. */
      plan: string
      endDate: string
      /** The latest end date before this renewal; its reminder cycle is cancelled. */
      previousEndDate: string | null
    })

export async function runAfterApproval(input: AfterApprovalInput): Promise<void> {
  const { gymId, memberId, log } = input
  const label = input.kind === 'due' ? 'Due payment' : 'Renewal'

  const bust = (async () => {
    try {
      await Promise.all([
        deleteCache(cacheKeys.paymentsAll(gymId)),
        deleteCache(cacheKeys.dashboard(gymId, todayIST())),
      ])
    } catch (err) {
      log.error(`${label} cache bust failed`, err)
    }
  })()

  const whatsapp = input.kind === 'renewal' ? (async () => {
    try {
      const { data: member } = await input.db
        .from('members')
        .select('id, name, phone')
        .eq('id', memberId)
        .eq('gym_id', gymId)
        .maybeSingle()
      if (member?.phone) {
        await sendRenewalMessage({
          gymId,
          gymName: input.gymName,
          memberId: member.id,
          memberName: member.name,
          phone: member.phone,
          plan: input.plan,
          validUntil: input.endDate,
        })
        if (input.previousEndDate) {
          await cancelReminderCycles({
            gymId,
            memberId: member.id,
            phone: member.phone,
            templates: ['membership_expiry_reminder', 'membership_expired'],
            triggerDate: input.previousEndDate,
          })
        }
      }
    } catch (err) {
      log.error('Renewal WhatsApp step failed', err)
    }
  })() : Promise.resolve()

  // An expired member was removed from the readers; never throws, no-op without a device.
  const devices = input.kind === 'renewal' ? syncMemberToDevices(gymId, memberId, 'add') : Promise.resolve()

  const push = publishPushJob({
    gymId,
    kind: 'payment_decision',
    ref: input.pushRef,
    memberIds: [memberId],
    body: input.kind === 'due' ? PUSH_COPY.dueApproved : PUSH_COPY.renewalApproved,
    url: '/m/notifications',
  }).catch(err => log.error(`${input.kind === 'due' ? 'Due' : 'Renewal'} approval push publish failed`, err))

  await Promise.allSettled([bust, whatsapp, devices, push])
}
