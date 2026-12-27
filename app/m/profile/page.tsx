import Link from 'next/link'
import { Calendar, CreditCard } from 'lucide-react'
import { getMembershipPageData } from '@/lib/member/member-data'
import { formatDate, shortPlanName } from '@/lib/member/member-utils'
import { startPageTimer } from '@/lib/perf'
import { LogoutButton } from '@/components/member/LogoutButton'
import { initialsOf, MemberTopBar } from '@/components/member/MemberTopBar'
import { HeroText, HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { DetailRows, LinkRow } from '@/components/member/Rows'
import { ThemeToggle } from '@/components/theme/ThemeToggle'
import { LeaderboardVisibilitySwitch } from './LeaderboardVisibilitySwitch'
import { MembershipWalletCard } from './MembershipWalletCard'
import { PushToggle } from '@/components/member/PushToggle'
import { Stagger, StaggerItem, Pressable } from '@/components/ui/motion'
import { formatCurrency } from '@/lib/utils'
import { isPushConfigured, vapidPublicKey } from '@/lib/push/config'

// Dynamic via the auth cookie; see the note in home/page.tsx on why a
// route-level `revalidate` cannot be used for per-user pages.

type Row = { label: string; value: string | null | undefined }

function filled(rows: Row[]) {
  return rows.filter((r): r is { label: string; value: string } => Boolean(r.value))
}

function GroupCard({ title, children }: Readonly<{ title: string; children: React.ReactNode }>) {
  return (
    <section className="tile px-[18px] pb-1.5 pt-4">
      <h2 className="text-[19px] font-bold leading-[25px] text-slate-900">{title}</h2>
      {children}
    </section>
  )
}

const cardLink =
  'tap-target flex min-h-[54px] items-center justify-center px-3 text-base font-bold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emphasis'

export default async function ProfilePage() {
  const done = startPageTimer('profile')

  // Same cache()d fetcher the Membership page uses (member + gym + memberships), so the wallet
  // card costs no new query and uses the shared status rules.
  const data = await getMembershipPageData()
  if (!data) {
    done()
    // Null also means a plan-blocked member: render nothing; the layout shows the notice.
    return null
  }
  const { member, gym, state } = data
  const { status, daysLeft, latest } = state

  done()

  const pushKey = isPushConfigured() ? vapidPublicKey() : null
  const memberCode = member.member_code ?? `GF${String(member.member_number).padStart(5, '0')}`
  const personal = filled([
    { label: 'Phone', value: member.phone },
    { label: 'Email', value: member.email },
    { label: 'Gender', value: member.gender ? member.gender.charAt(0).toUpperCase() + member.gender.slice(1) : null },
    { label: 'Date of birth', value: member.date_of_birth ? formatDate(member.date_of_birth) : null },
    { label: 'Area', value: member.area },
    { label: 'Blood group', value: member.blood_group },
    { label: 'Medical notes', value: member.medical_notes },
  ])
  const emergency = filled([
    { label: 'Name', value: member.emergency_name },
    { label: 'Phone', value: member.emergency_phone },
  ])

  return (
    <div className="page-wide">
      <MemberTopBar
        variant="sub"
        title="Me"
        backHref="/m/home"
        actions={
          // The shared toggle is drawn for a light surface; restyled here for the dark bar.
          <div className="[&>div]:rounded-full [&>div]:border-hero-line [&>div]:bg-hero-raised [&_button:focus-visible]:ring-white [&_button]:h-11 [&_button]:w-11 [&_button]:rounded-full [&_button[aria-checked=false]]:text-hero-muted [&_button[aria-checked=true]]:bg-hero-silver [&_button[aria-checked=true]]:text-ink-950">
            <ThemeToggle />
          </div>
        }
      />

      <MemberHero overlap>
        <div className="flex items-center gap-[18px] pb-1 pt-1.5 max-[359px]:gap-3.5">
          <span
            aria-hidden="true"
            className="ml-1.5 flex h-[84px] w-[84px] shrink-0 items-center justify-center rounded-full border border-hero-line bg-hero-raised text-[30px] font-semibold outline outline-1 outline-offset-[5px] outline-hero-line max-[359px]:h-[60px] max-[359px]:w-[60px] max-[359px]:text-[22px]"
          >
            {initialsOf(member.name)}
          </span>
          <div className="min-w-0 flex-1">
            <HeroTitle className="break-words max-[359px]:text-xl">{member.name}</HeroTitle>
            <HeroText className="mt-0.5 break-words">
              {memberCode}, {gym.name}
            </HeroText>
            <p className="text-[15px] leading-[21px] text-hero-muted">Member since {formatDate(member.created_at)}</p>
          </div>
        </div>
      </MemberHero>

      <MemberBody overlap>
        {/* From md: personal and emergency cards form the right column, the rest the left one. */}
        <Stagger className="flex flex-col gap-3.5 md:grid md:grid-cols-2 md:grid-rows-[repeat(5,auto)_1fr] md:items-start md:[&>*]:col-start-1">
          {/* Membership wallet card + its actions */}
          <StaggerItem>
            <section aria-label="Membership" className="tile-float overflow-hidden">
              {latest ? (
                <MembershipWalletCard
                  plan={shortPlanName(latest.plan)}
                  status={status}
                  endDate={formatDate(latest.end_date)}
                  daysLeft={daysLeft}
                  memberCode={memberCode}
                />
              ) : (
                <div className="flex items-center gap-3.5 p-5">
                  <CreditCard aria-hidden="true" className="h-6 w-6 shrink-0 text-slate-600" />
                  <div className="min-w-0">
                    <p className="text-[19px] font-bold leading-[25px] text-slate-900">No active membership</p>
                    <p className="text-[15px] leading-[21px] text-slate-500">Contact your gym to get started.</p>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-2 divide-x divide-surface-border border-t border-surface-border">
                <Link href="/m/membership" className={cardLink}>Details</Link>
                <Link href="/m/membership/renew" className={cardLink}>Renew</Link>
              </div>
            </section>
          </StaggerItem>

          {member.pending_amount > 0 && (
            <StaggerItem>
              <div className="tile flex items-center justify-between gap-3 p-[18px]">
                <p className="min-w-0">
                  <span className="block text-[17px] font-bold leading-[23px] text-red-600">{formatCurrency(member.pending_amount)} pending</span>
                  <span className="block text-[15px] leading-5 text-slate-500">Pay here or at the desk</span>
                </p>
                <Pressable className="shrink-0">
                  <Link
                    href="/m/membership/pay-due"
                    className="flex min-h-[46px] items-center rounded-full border border-emphasis px-[22px] text-base font-bold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emphasis"
                  >
                    Pay dues
                  </Link>
                </Pressable>
              </div>
            </StaggerItem>
          )}

          {/* Attendance calendar */}
          <StaggerItem>
            <Pressable>
              <div className="tile">
                <LinkRow href="/m/attendance" icon={Calendar} title="Attendance" detail="See the days you checked in" />
              </div>
            </Pressable>
          </StaggerItem>

          {(personal.length > 0 || emergency.length > 0) && (
            <div className="flex flex-col gap-3.5 md:!col-start-2 md:row-span-6 md:row-start-1">
            {personal.length > 0 && (
              <StaggerItem>
                <GroupCard title="Personal details">
                  <DetailRows rows={personal} />
                </GroupCard>
              </StaggerItem>
            )}

            {emergency.length > 0 && (
              <StaggerItem>
                <GroupCard title="Emergency contact">
                  <DetailRows rows={emergency} />
                </GroupCard>
              </StaggerItem>
            )}
            </div>
          )}

          {/* Leaderboard opt-out. Seeded from the member row this page already
              loads, so the switch costs no extra query. `!== false`: before the
              20261012 migration the column is absent, and the default is shown. */}
          <StaggerItem>
            <GroupCard title="Preferences">
              <div className="divide-y divide-surface-border">
                <LeaderboardVisibilitySwitch initialVisible={member.show_on_leaderboard !== false} />
                {pushKey && <PushToggle publicKey={pushKey} />}
              </div>
            </GroupCard>
          </StaggerItem>

          {/* Sign out */}
          <StaggerItem>
            <LogoutButton />
          </StaggerItem>
        </Stagger>
      </MemberBody>
    </div>
  )
}
