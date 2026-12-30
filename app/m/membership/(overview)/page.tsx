import Link from 'next/link'
import { getMembershipPageData } from '@/lib/member/member-data'
import { formatDate, formatDateShort, formatCurrency, shortPlanName } from '@/lib/member/member-utils'
import { startPageTimer } from '@/lib/perf'
import { MemberTopBar } from '@/components/member/MemberTopBar'
import { HeroText, HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { DialCaption, DialNumber, DialRing } from '@/components/member/DialRing'
import { DetailRows } from '@/components/member/Rows'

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
        { label: 'Pending dues', value: dues > 0 ? <span className="text-red-600">{formatCurrency(dues)}</span> : 'None' },
      ]
    : []

  return (
    <>
      <MemberTopBar variant="sub" title="Membership" backHref="/m/profile" />

      <MemberHero>
        {latest ? (
          <div className="flex items-center gap-5">
            <DialRing size={148} className="[@media(max-height:500px)]:!w-[112px]" value={share} label={`${left} of ${planDays} plan days left`}>
              <DialNumber className="text-[46px] leading-[42px] [@media(max-height:500px)]:text-[34px] [@media(max-height:500px)]:leading-8">{left}</DialNumber>
              <DialCaption className="text-[15px] leading-[18px] [@media(max-height:500px)]:text-xs">{left === 1 ? 'day left' : 'days left'}</DialCaption>
            </DialRing>
            <div className="min-w-0 flex-1">
              <HeroTitle className="break-words text-2xl xs:text-[32px] xs:leading-[38px]">{shortPlanName(latest.plan)}</HeroTitle>
              <HeroText className="mt-0.5">{validity}</HeroText>
              <p className="text-lg font-bold leading-6 text-white">{formatDate(latest.end_date)}</p>
            </div>
          </div>
        ) : (
          <div className="pt-1">
            <HeroTitle>No active membership</HeroTitle>
            <HeroText className="mt-0.5">Contact your gym to get started.</HeroText>
          </div>
        )}
      </MemberHero>

      <MemberBody>
        {dues > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-red-50 p-4">
            <p className="min-w-0">
              <span className="block text-xl font-bold leading-[26px] text-red-600">{formatCurrency(dues)} pending</span>
              <span className="block text-[15px] text-slate-500">Pay here or at the desk</span>
            </p>
            <Link href="/m/membership/pay-due" className="pill-btn w-auto shrink-0">
              Pay dues
            </Link>
          </div>
        )}

        <Link href="/m/membership/renew" className="pill-btn">
          Renew membership
        </Link>

        {rows.length > 0 && (
          <section aria-label="Membership details" className="border-t border-surface-border">
            <DetailRows rows={rows} />
          </section>
        )}

        {memberships.length > 1 && (
          <section aria-labelledby="past-title" className="border-t border-surface-border pt-4">
            <h2 id="past-title" className="text-[19px] font-bold leading-[26px] tracking-[-0.01em] text-slate-900">Past plans</h2>
            <ul className="divide-y divide-surface-border">
              {memberships.slice(1).map((m) => (
                <li key={m.id} className="flex min-h-[62px] items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="break-words font-bold text-slate-900">{shortPlanName(m.plan)}</p>
                    <p className="text-[15px] text-slate-500">
                      {/* The year once, unless the plan crossed it. */}
                      {m.start_date.slice(0, 4) === m.end_date.slice(0, 4) ? formatDateShort(m.start_date) : formatDate(m.start_date)} to {formatDate(m.end_date)}
                    </p>
                  </div>
                  <p className="shrink-0 text-[17px] font-bold text-slate-900">{formatCurrency(m.amount)}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </MemberBody>
    </>
  )
}
