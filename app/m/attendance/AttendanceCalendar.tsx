'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { MemberBody, MemberHero } from '@/components/member/MemberHero'
import { CountUp } from '@/components/ui/motion'
import { cn, todayIST } from '@/lib/utils'

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** The loaded data goes back six months; this month and the five before it are complete. */
const MONTHS_BACK = 5
const PAGE_SIZE = 5

interface AttendanceRecord {
  id: string
  date: string
  check_out_time?: string | null
  created_at?: string | null
}

interface Props {
  checkedInDates: string[]
  records: AttendanceRecord[]
  thisWeekCount: number
  /** The card for the challenge the member is working on, if there is one. */
  challenge: React.ReactNode
}

// Calendar days are plain 'YYYY-MM-DD' text, so all the date maths runs in UTC to keep the phone's zone out of it.
const utc = (dateStr: string) => new Date(`${dateStr}T00:00:00Z`)
const monthName = (dateStr: string, withYear = false) =>
  utc(dateStr).toLocaleDateString('en-IN', { month: 'long', year: withYear ? 'numeric' : undefined, timeZone: 'UTC' })

function dayName(dateStr: string): string {
  const d = utc(dateStr)
  return `${d.toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' })}, ${d.getUTCDate()} ${monthName(dateStr)}`
}

function formatTime(isoStr: string): string {
  return new Date(isoStr).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
}

function visitTimes(sessions: AttendanceRecord[]): string {
  return [...sessions]
    .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''))
    .map((r) => {
      const inAt = r.created_at ? formatTime(r.created_at) : null
      const outAt = r.check_out_time ? formatTime(r.check_out_time) : null
      if (inAt && outAt) return `${inAt} to ${outAt}`
      return inAt ?? (outAt ? `Out at ${outAt}` : 'Checked in')
    })
    .join(' and ')
}

const monthButton =
  'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-transform active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-35'

const pageButton =
  'min-h-[44px] px-2.5 font-semibold text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emphasis disabled:cursor-default disabled:text-slate-500 disabled:opacity-50'

export default function AttendanceCalendar({ checkedInDates, records, thisWeekCount, challenge }: Readonly<Props>) {
  const today = todayIST()
  const [monthsAgo, setMonthsAgo] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [page, setPage] = useState(0)

  const first = utc(`${today.slice(0, 7)}-01`)
  first.setUTCMonth(first.getUTCMonth() - monthsAgo)
  const firstStr = first.toISOString().slice(0, 10)
  const month = firstStr.slice(0, 7)
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  const days = Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
  const came = new Set(checkedInDates)

  const visitDates = days.filter((d) => came.has(d)).reverse()
  const pages = Math.max(1, Math.ceil(visitDates.length / PAGE_SIZE))
  const current = Math.min(page, pages - 1)
  const listed = selected ? [selected] : visitDates.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)

  const stats = [
    { label: monthsAgo === 0 ? 'This month' : `In ${monthName(firstStr)}`, value: visitDates.length },
    ...(monthsAgo === 0 ? [{ label: 'This week', value: thisWeekCount }] : []),
    // Days, not all time: only six months are loaded.
    { label: 'Last 6 months', value: came.size },
  ]

  function show(next: number) {
    setMonthsAgo(next)
    setSelected(null)
    setPage(0)
  }

  return (
    <>
      <MemberHero>
        {/* Month navigation */}
        <div className="-mx-2 flex items-center justify-between">
          <button type="button" onClick={() => show(monthsAgo + 1)} disabled={monthsAgo >= MONTHS_BACK} className={monthButton} aria-label="Previous month">
            <ChevronLeft aria-hidden="true" className="h-[22px] w-[22px]" />
          </button>
          <h1>
            <button
              type="button"
              onClick={() => show(0)}
              className="min-h-[44px] rounded-xl px-3 text-[22px] font-bold leading-7 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              {monthName(firstStr, true)}
            </button>
          </h1>
          <button type="button" onClick={() => show(monthsAgo - 1)} disabled={monthsAgo === 0} className={monthButton} aria-label="Next month">
            <ChevronRight aria-hidden="true" className="h-[22px] w-[22px]" />
          </button>
        </div>

        <div aria-hidden="true" className="-mx-2 mt-1 grid grid-cols-7 text-center text-sm font-semibold text-hero-muted">
          {DOW.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>

        {/* A silver circle is a day attended, a white ring is today. */}
        <div key={month} className="-mx-2 mt-1 grid animate-rise-in grid-cols-7 gap-y-0.5">
          {Array.from({ length: first.getUTCDay() }, (_, i) => <span key={`pad-${i}`} />)}
          {days.map((date, i) => {
            const attended = came.has(date)
            const isToday = date === today
            const future = date > today
            return (
              <button
                key={date}
                type="button"
                onClick={() => setSelected(selected === date ? null : date)}
                disabled={future}
                aria-label={`${i + 1} ${monthName(date)}${isToday ? ', today' : ''}${attended ? ', you came' : ''}`}
                aria-pressed={selected === date}
                className="group flex h-[46px] min-w-0 items-center justify-center focus-visible:outline-none"
              >
                <span
                  className={cn(
                    'flex aspect-square w-full max-w-[38px] items-center justify-center rounded-full text-base tabular-nums group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-white',
                    attended ? 'bg-hero-silver font-bold text-ink-950' : isToday ? 'font-medium text-white' : future ? 'font-medium text-[#7C828B]' : 'font-medium text-hero-muted',
                    isToday && (attended ? 'border-[3px] border-hero ring-2 ring-white' : 'border-2 border-white'),
                    selected === date && 'ring-2 ring-white ring-offset-[3px] ring-offset-hero',
                  )}
                >
                  {i + 1}
                </span>
              </button>
            )
          })}
        </div>

        <div className="mt-2 flex items-center justify-center gap-[18px] text-sm text-hero-muted">
          <span className="flex items-center gap-[7px]">
            <span aria-hidden="true" className="h-[13px] w-[13px] rounded-full bg-hero-silver" />
            You came
          </span>
          <span className="flex items-center gap-[7px]">
            <span aria-hidden="true" className="h-[13px] w-[13px] rounded-full border-2 border-white" />
            Today
          </span>
        </div>
      </MemberHero>

      <MemberBody>
        {challenge}
        <section aria-label="Attendance totals" className="flex divide-x divide-surface-border">
          {stats.map(({ label, value }) => (
            <div key={label} className="min-w-0 flex-1 pl-4 first:pl-0 max-[359px]:pl-3">
              <p className="text-[30px] font-bold leading-[34px] tracking-[-0.02em] tabular-nums text-slate-900"><CountUp value={value} /></p>
              <p className="text-[15px] leading-[22px] text-slate-500">{label}</p>
            </div>
          ))}
        </section>

        <section className="border-t border-surface-border pt-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[19px] font-bold leading-[26px] tracking-[-0.01em] text-slate-900">
              {selected ? 'Selected day' : 'Your visits'}
            </h2>
            {selected && (
              <button type="button" onClick={() => setSelected(null)} className="-my-2 min-h-[44px] text-[15px] font-bold text-slate-900">
                Show all
              </button>
            )}
          </div>

          {listed.length > 0 ? (
            <ul className="divide-y divide-surface-border">
              {listed.map((date) => (
                <li key={date} className="py-2.5">
                  <p className="text-base font-bold leading-[22px] text-slate-900">{dayName(date)}</p>
                  <p className="text-[15px] leading-5 text-slate-500">
                    {came.has(date) ? visitTimes(records.filter((r) => r.date === date)) : 'No check-in on this day'}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-2.5 text-[15px] leading-[22px] text-slate-500">
              {came.size === 0 ? 'No check-ins recorded yet. Your visits will appear here.' : `No visits in ${monthName(firstStr)}.`}
            </p>
          )}

          {!selected && pages > 1 && (
            <nav aria-label="Pages" className="mt-1.5 flex items-center justify-center gap-1.5 border-t border-surface-border text-sm">
              <button type="button" onClick={() => setPage(current - 1)} disabled={current === 0} className={pageButton}>Previous</button>
              <span className="whitespace-nowrap text-slate-500">{current + 1} of {pages}</span>
              <button type="button" onClick={() => setPage(current + 1)} disabled={current === pages - 1} className={pageButton}>Next</button>
            </nav>
          )}
        </section>
      </MemberBody>
    </>
  )
}
