'use client'

import { useMemo, useState } from 'react'
import { Loader2, Send } from 'lucide-react'
import type { MemberPortalRow } from '@/types/member-app'
import { useAsyncAction } from '../hooks/useMemberAppActions'
import { inviteAllMembers } from '../services/inviteAllService'
import { summarise } from '../utils/appStatus'
import { Card } from './ui'
import Modal, { PrimaryButton, SecondaryButton } from './Modal'

export default function AppSummary({
  rows,
  onMutationComplete,
}: {
  rows: MemberPortalRow[]
  onMutationComplete?: () => void
}) {
  const { run, isPending, isBusy } = useAsyncAction()
  const [inviteAllOpen, setInviteAllOpen] = useState(false)
  const summary = summarise(rows)

  // Eligible = has a phone and has not already activated the portal.
  const eligibleCount = useMemo(
    () => rows.filter(r => r.phone?.trim() && r.invitationStatus !== 'activated').length,
    [rows],
  )

  const percent = summary.total > 0 ? Math.round((summary.using / summary.total) * 100) : 0
  const parts = [
    summary.invited > 0 && `${summary.invited} invited, not joined`,
    summary.notInvited > 0 && `${summary.notInvited} not invited`,
    summary.usedThisWeek > 0 && `${summary.usedThisWeek} opened it this week`,
  ].filter(Boolean)
  const detail = parts.length > 0 ? parts.join(' · ') : `${summary.usedThisWeek} opened it this week`

  async function handleInviteAll() {
    const result = await run('invite_all', inviteAllMembers)
    if (!result) return
    setInviteAllOpen(false)
    if (result.success) onMutationComplete?.()
  }

  return (
    <Card className="!p-4 sm:!p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-base sm:text-lg font-bold text-slate-900">
            {summary.using} of {summary.total} members are using the app
          </p>
          <div
            className="mt-3 h-1.5 w-full rounded-full bg-surface-border overflow-hidden"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label="Members using the app"
          >
            <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${percent}%` }} />
          </div>
          <p className="text-sm text-slate-500 mt-2">{detail}</p>
        </div>
        <button
          type="button"
          onClick={() => setInviteAllOpen(true)}
          disabled={eligibleCount === 0 || isBusy}
          title={eligibleCount === 0 ? 'No members to invite: everyone has already joined or has no phone number' : undefined}
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-brand-500 text-white text-sm font-semibold hover:bg-brand-600 disabled:opacity-60 transition-colors whitespace-nowrap"
        >
          <Send className="w-4 h-4" />
          Invite the rest
        </button>
      </div>

      {inviteAllOpen && (
        <Modal
          title="Invite all members"
          onClose={() => setInviteAllOpen(false)}
          busy={isPending('invite_all')}
          footer={
            <>
              <SecondaryButton onClick={() => setInviteAllOpen(false)} disabled={isPending('invite_all')}>
                Cancel
              </SecondaryButton>
              <PrimaryButton onClick={handleInviteAll} disabled={isBusy}>
                {isPending('invite_all') && <Loader2 className="w-4 h-4 animate-spin mr-1.5" />}
                Send invitations
              </PrimaryButton>
            </>
          }
        >
          <p className="text-sm font-semibold text-slate-900">
            {eligibleCount} {eligibleCount === 1 ? 'member' : 'members'} will be invited.
          </p>
          <p className="text-sm text-slate-500 mt-2">
            Invitations go out through WhatsApp, in batches (100 every 5 minutes). This keeps WhatsApp from
            treating your number as spam, so a long list can take a while to finish. You can leave this page; they
            will keep sending.
            WhatsApp also allows only 250 new customers per day on our number, so a very long list is finished over
            several days.
          </p>
        </Modal>
      )}
    </Card>
  )
}
