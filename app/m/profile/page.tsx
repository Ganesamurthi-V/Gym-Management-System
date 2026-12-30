import Link from 'next/link'
import { Calendar } from 'lucide-react'
import { getMembershipPageData } from '@/lib/member/member-data'
import { getMemberNotifications } from '@/lib/member/notifications'
import { formatDate, shortPlanName } from '@/lib/member/member-utils'
import { startPageTimer } from '@/lib/perf'
import { LogoutButton } from '@/components/member/LogoutButton'
import { initialsOf, MemberTopBar } from '@/components/member/MemberTopBar'
import { NotificationBell } from '@/components/member/NotificationBell'
import { HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { DetailRows, LinkRow } from '@/components/member/Rows'
import { LeaderboardVisibilitySwitch } from './LeaderboardVisibilitySwitch'
import { MembershipWalletCard } from './MembershipWalletCard'
import { EditDetails } from './EditDetails'
import { ThemeSwitch } from './ThemeSwitch'
import { PushToggle } from '@/components/member/PushToggle'
import { formatCurrency } from '@/lib/utils'
import { isPushConfigured, vapidPublicKey } from '@/lib/push/config'

// Dynamic via the auth cookie; see the note in home/page.tsx on why a
// route-level `revalidate` cannot be used for per-user pages.

type Row = { label: string; value: string | null | undefined }

function filled(rows: Row[]) {
  return rows.filter((r): r is { label: string; value: string } => Boolean(r.value))
}

/** 9876543210 -> 98765 43210; anything else is shown as stored. */
const spacedPhone = (phone: string | null) => phone?.replace(/^(\d{5})(\d{5})$/, '$1 $2') ?? null

export default async function ProfilePage() {
  const done = startPageTimer('profile')

  // Same cache()d fetcher the Membership page uses (member + gym + memberships), so the wallet
  // card costs no new query and uses the shared status rules.
  const [data, notifications] = await Promise.all([getMembershipPageData(), getMemberNotifications()])
  if (!data) {
    done()
    // Null also means a plan-blocked member: render nothing; the layout shows the notice.
    return null
  }
  const { member, state } = data
  const { status, daysLeft, latest } = state

  done()

  const pushKey = isPushConfigured() ? vapidPublicKey() : null
  const memberCode = member.member_code ?? `GF${String(member.member_number).padStart(5, '0')}`
  const personal = filled([
    { label: 'Phone', value: spacedPhone(member.phone) },
    { label: 'Email', value: member.email },
    { label: 'Gender', value: member.gender ? member.gender.charAt(0).toUpperCase() + member.gender.slice(1) : null },
    { label: 'Date of birth', value: member.date_of_birth ? formatDate(member.date_of_birth) : null },
    { label: 'Area', value: member.area },
    { label: 'Blood group', value: member.blood_group },
    { label: 'Medical notes', value: member.medical_notes },
  ])
  const emergency = filled([
    { label: 'Name', value: member.emergency_name },
    { label: 'Phone', value: spacedPhone(member.emergency_phone) },
  ])

  return (
    <>
      <MemberTopBar variant="root" title="Account" actions={<NotificationBell latestAt={notifications.items[0]?.at ?? null} />} />

      <MemberHero>
        <div className="flex items-center gap-4 pb-1 max-[359px]:gap-3">
          <span
            aria-hidden="true"
            className="flex h-[84px] w-[84px] shrink-0 items-center justify-center rounded-full border border-hero-line bg-hero-raised text-[28px] font-bold max-[359px]:h-[64px] max-[359px]:w-[64px] max-[359px]:text-[22px]"
          >
            {initialsOf(member.name)}
          </span>
          <div className="min-w-0 flex-1">
            <HeroTitle className="break-words text-[28px] leading-[34px] max-[359px]:text-[22px] max-[359px]:leading-7">{member.name}</HeroTitle>
            <p className="break-words text-[17px] font-semibold leading-[22px]">{memberCode}</p>
            <p className="text-[15px] leading-[22px] text-hero-muted">Member since {formatDate(member.created_at)}</p>
          </div>
        </div>
      </MemberHero>

      <MemberBody>
        <section aria-label="Membership" className="tint">
          {latest ? (
            <MembershipWalletCard
              plan={shortPlanName(latest.plan)}
              status={status}
              endDate={formatDate(latest.end_date)}
              daysLeft={daysLeft}
            />
          ) : (
            <div>
              <p className="text-[22px] font-bold leading-7 text-slate-900">No active membership</p>
              <p className="text-base leading-[22px] text-slate-500">Contact your gym to get started.</p>
            </div>
          )}
          <div className="mt-3.5 grid grid-cols-2 gap-2.5">
            <Link href="/m/membership" className="pill-btn-outline min-h-[48px] px-2">Details</Link>
            <Link href="/m/membership/renew" className="pill-btn min-h-[48px] px-2 text-base">Renew</Link>
          </div>
        </section>

        {member.pending_amount > 0 && (
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0">
              <span className="block text-[17px] font-bold leading-[23px] text-red-600">{formatCurrency(member.pending_amount)} pending</span>
              <span className="block text-[15px] leading-5 text-slate-500">Pay here or at the desk</span>
            </p>
            <Link href="/m/membership/pay-due" className="pill-btn-outline min-h-[46px] w-auto shrink-0">
              Pay dues
            </Link>
          </div>
        )}

        <div className="border-t border-surface-border pt-1.5">
          <LinkRow href="/m/attendance" icon={Calendar} title="Attendance" detail="See the days you came" />
        </div>

        <div className="-mt-3 divide-y divide-surface-border border-t border-surface-border">
          <ThemeSwitch />
          {/* Leaderboard opt-out. Seeded from the member row this page already
              loads, so the switch costs no extra query. `!== false`: before the
              20261012 migration the column is absent, and the default is shown. */}
          <LeaderboardVisibilitySwitch initialVisible={member.show_on_leaderboard !== false} />
          {pushKey && <PushToggle publicKey={pushKey} />}
        </div>

        <section className="-mt-[18px] border-t border-surface-border pt-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[19px] font-bold leading-[26px] tracking-[-0.01em] text-slate-900">Personal details</h2>
            <EditDetails
              details={{
                phone: member.phone ?? '',
                email: member.email ?? '',
                area: member.area ?? '',
                emergencyName: member.emergency_name ?? '',
                emergencyPhone: member.emergency_phone ?? '',
              }}
            />
          </div>
          <DetailRows rows={personal} className="mt-1" />
        </section>

        {emergency.length > 0 && (
          <section className="border-t border-surface-border pt-4">
            <h2 className="text-[19px] font-bold leading-[26px] tracking-[-0.01em] text-slate-900">Emergency contact</h2>
            <DetailRows rows={emergency} className="mt-1" />
          </section>
        )}

        <LogoutButton />
      </MemberBody>
    </>
  )
}
