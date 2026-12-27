import Link from 'next/link'
import { QrCode } from 'lucide-react'
import { getMembershipPageData } from '@/lib/member/member-data'
import { formatDate, formatPlan, formatCurrency, shortPlanName } from '@/lib/member/member-utils'
import { startPageTimer } from '@/lib/perf'
import { cn } from '@/lib/utils'
import { Stagger, StaggerItem, Pressable } from '@/components/ui/motion'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { HeroText, HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { DialCaption, DialNumber, DialRing } from '@/components/member/DialRing'
import { DetailRows, LinkRow } from '@/components/member/Rows'

// Dynamic via the auth cookie; see the note in home/page.tsx on why a
// route-level `revalidate` cannot be used for per-user pages.

export default async function MembershipPage() {
  const done = startPageTimer('membership')

  // member + gym + memberships fetched in parallel (one round trip, not three)
  const data = await getMembershipPageData()
  if (!data) {
    done()
    // Null also means a plan-blocked member: render nothing; the layout shows the notice.
    return null
  }
  const { member, memberships, state } = data
  const { status, daysLeft, latest } = state

  done()

  // Share of the plan's days still to run, both ends counted. An expired plan leaves the ring empty.
  const planDays = latest
    ? Math.round((Date.parse(latest.end_date) - Date.parse(latest.start_date)) / 86_400_000) + 1
    : 0
  const left = daysLeft ?? 0
  const share = status === 'expired' || planDays <= 0 ? 0 : left / planDays
  const dues = member.pending_amount > 0 ? member.pending_amount : 0
  const validity = { active: 'Active until', expiring: 'Expiring soon, until', expired: 'Expired on', none: '' }[status]
  const duesRow = { label: 'Pending dues', value: dues > 0 ? <span className="text-red-600">{formatCurrency(dues)}</span> : 'None' }

  const rows = latest
    ? [
        { label: 'Started', value: formatDate(latest.start_date) },
        { label: 'Ends', value: formatDate(latest.end_date) },
        { label: 'Amount paid', value: formatCurrency(latest.amount) },
        {
          label: 'Paid by',
          value: latest.payment_mode === 'upi' ? 'UPI' : <span className="capitalize">{latest.payment_mode}</span>,
        },
        ...(status === 'expired' ? [{ label: 'Status', value: <span className="text-red-600">Expired</span> }] : []),
        duesRow,
      ]
    : dues > 0
      ? [duesRow]
      : []

  // Two columns only when there are details to sit beside the actions.
  const twoColumns = rows.length > 0
  const hasHistory = memberships.length > 1

  return (
    <div className={twoColumns ? 'page-wide' : undefined}>
      <MemberTopBar variant="sub" title="Membership" backHref="/m/profile" />

      {/* Without the details card the dark Renew button comes first; it must not sit on the dark panel. */}
      <MemberHero overlap={rows.length > 0}>
        {latest ? (
          <div className="flex items-center gap-5 pt-1.5">
            <DialRing size={148} className="[@media(max-height:500px)]:!w-[112px]" value={share} label={`${left} of ${planDays} plan days left`}>
              <DialNumber className="text-[48px] leading-[42px] [@media(max-height:500px)]:text-[34px] [@media(max-height:500px)]:leading-8">{left}</DialNumber>
              <DialCaption className="text-sm leading-[18px] [@media(max-height:500px)]:text-xs">{left === 1 ? 'day left' : 'days left'}</DialCaption>
            </DialRing>
            <div className="min-w-0 flex-1">
              <HeroTitle className="break-words text-2xl xs:text-[30px] xs:leading-9">{shortPlanName(latest.plan)}</HeroTitle>
              <HeroText className="mt-0.5">
                {validity}
                <span className="block">{formatDate(latest.end_date)}</span>
              </HeroText>
            </div>
          </div>
        ) : (
          <div className="pt-1">
            <HeroTitle>No active membership</HeroTitle>
            <HeroText className="mt-0.5">Contact your gym to get started.</HeroText>
          </div>
        )}
      </MemberHero>

      <MemberBody overlap={rows.length > 0}>
        <Stagger
          className={cn(
            'flex flex-col gap-3.5',
            twoColumns && 'md:grid md:grid-cols-2 md:grid-rows-[auto_auto_1fr] md:items-start',
          )}
        >
          {rows.length > 0 && (
            <StaggerItem className={hasHistory ? undefined : 'md:row-span-3'}>
              <section aria-label="Membership details" className="tile-float px-[18px] py-1">
                <DetailRows rows={rows} />
                {dues > 0 && (
                  <div className="border-t border-surface-border py-3">
                    <p className="mb-2.5 text-[15px] leading-5 text-slate-500">Pay online or settle at your gym.</p>
                    <Link href="/m/membership/pay-due" className="pill-btn-outline border-emphasis">
                      Pay dues
                    </Link>
                  </div>
                )}
              </section>
            </StaggerItem>
          )}

          {/* At the top of the right column it starts below the dark panel, not on it. */}
          <StaggerItem className={twoColumns && !hasHistory ? 'md:mt-14' : undefined}>
            <Pressable>
              <Link href="/m/membership/renew" className="pill-btn">
                Renew membership
              </Link>
            </Pressable>
          </StaggerItem>

          <StaggerItem>
            <div className="tile">
              <LinkRow href="/m/membership/card" icon={QrCode} title="My check-in QR" detail="Show this at the gym entrance" />
            </div>
          </StaggerItem>

          {/* Membership history */}
          {memberships.length > 1 && (
            <StaggerItem className={twoColumns ? 'md:col-start-2 md:row-span-3 md:row-start-1' : undefined}>
              <section className="tile px-[18px] pb-1.5 pt-4">
                <h2 className="text-[19px] font-bold leading-[25px] text-slate-900">History</h2>
                <ul className="divide-y divide-surface-border">
                  {memberships.slice(1).map((m) => (
                    <li key={m.id} className="flex min-h-[64px] items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="break-words text-base font-semibold leading-[22px] text-slate-900">{formatPlan(m.plan)}</p>
                        <p className="text-sm leading-[19px] text-slate-500">
                          {formatDate(m.start_date)} to {formatDate(m.end_date)}
                        </p>
                      </div>
                      <p className="shrink-0 text-base font-semibold text-slate-900">{formatCurrency(m.amount)}</p>
                    </li>
                  ))}
                </ul>
              </section>
            </StaggerItem>
          )}
        </Stagger>
      </MemberBody>
    </div>
  )
}
