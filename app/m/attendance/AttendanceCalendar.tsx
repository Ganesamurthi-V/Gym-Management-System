'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight, CalendarCheck, CalendarDays, Clock } from 'lucide-react'
import { HeroTitle, MemberBody, MemberHero } from '@/components/member/MemberHero'
import { cn } from '@/lib/utils'

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

interface AttendanceRecord {
  id: string
  date: string
  session?: string | null
  check_out_time?: string | null
  created_at?: string | null
}

interface Props {
  checkedInDates: string[]
  records: AttendanceRecord[]
  /** Server-rendered card shown between the calendar and the day detail (the totals). */
  statsSlot?: React.ReactNode
}

/**
 * Build weeks (Mon-Sun) for the given month.
 * Each week is an array of 7 cells.
 */
function buildWeeks(year: number, month: number, checkedInSet: Set<string>, todayStr: string) {
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  // Day of week for the 1st: 0=Sun, we want Mon=0
  const firstDow = (new Date(year, month, 1).getDay() + 6) % 7

  type Cell = { day: number | null; dateStr: string | null; checked: boolean; isToday: boolean; isPast: boolean }
  const weeks: Cell[][] = []
  let currentWeek: Cell[] = []

  // Pad the first week
  for (let i = 0; i < firstDow; i++) {
    currentWeek.push({ day: null, dateStr: null, checked: false, isToday: false, isPast: false })
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const isPast = dateStr < todayStr
    currentWeek.push({ day: d, dateStr, checked: checkedInSet.has(dateStr), isToday: dateStr === todayStr, isPast })

    if (currentWeek.length === 7) {
      weeks.push(currentWeek)
      currentWeek = []
    }
  }

  // Pad the last week
  if (currentWeek.length > 0) {
    while (currentWeek.length < 7) {
      currentWeek.push({ day: null, dateStr: null, checked: false, isToday: false, isPast: false })
    }
    weeks.push(currentWeek)
  }

  return weeks
}

function formatDateFull(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

function formatTime(isoStr: string): string {
  return new Date(isoStr).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })
}

const monthButton =
  'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-transform active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-40'

const cardTitle = 'pt-3.5 text-[19px] font-bold leading-[26px] tracking-[-0.01em] text-slate-900'

export default function AttendanceCalendar({ checkedInDates, records, statsSlot }: Props) {
  const now = new Date()
  const todayStr = now.toISOString().slice(0, 10)
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth())
  const [selectedDate, setSelectedDate] = useState<string | null>(null)

  const checkedInSet = new Set(checkedInDates)
  const weeks = buildWeeks(year, month, checkedInSet, todayStr)

  const monthName = new Date(year, month).toLocaleString('en-IN', { month: 'long', year: 'numeric' })
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth()

  const selectedRecords = selectedDate ? records.filter(r => r.date === selectedDate) : []

  function goBack() {
    if (month === 0) { setMonth(11); setYear(year - 1) }
    else setMonth(month - 1)
    setSelectedDate(null)
  }

  function goForward() {
    if (month === 11) { setMonth(0); setYear(year + 1) }
    else setMonth(month + 1)
    setSelectedDate(null)
  }

  function goToToday() {
    setYear(now.getFullYear())
    setMonth(now.getMonth())
    setSelectedDate(null)
  }

  function handleDateTap(dateStr: string | null) {
    if (!dateStr) return
    setSelectedDate(selectedDate === dateStr ? null : dateStr)
  }

  return (
    // From md the panel becomes a card beside the totals, so a wide or sideways screen shows both.
    <div className="md:mx-auto md:grid md:max-w-[64rem] md:grid-cols-2 md:items-start md:gap-5 md:px-6">
      {/* The calendar is the header panel of this screen. */}
      <MemberHero overlap className="md:mt-4 md:rounded-[36px] md:pb-5 md:[&>.page-container]:px-4 [@media(max-height:500px)]:md:mt-2 [@media(max-height:500px)]:md:pb-3">
        <HeroTitle className="sr-only">Attendance</HeroTitle>

        {/* Month navigation */}
        <div className="-mx-2.5 flex items-center justify-between">
          <button type="button" onClick={goBack} className={monthButton} aria-label="Previous month">
            <ChevronLeft aria-hidden="true" className="h-6 w-6" strokeWidth={1.75} />
          </button>
          <h2>
            <button
              type="button"
              onClick={goToToday}
              className="min-h-[44px] rounded-full px-3 text-[22px] font-semibold leading-7 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            >
              {monthName}
            </button>
          </h2>
          <button type="button" onClick={goForward} disabled={isCurrentMonth} className={monthButton} aria-label="Next month">
            <ChevronRight aria-hidden="true" className="h-6 w-6" strokeWidth={1.75} />
          </button>
        </div>

        {/* Day headers */}
        <div aria-hidden="true" className="mt-2.5 grid grid-cols-7 text-center text-sm font-semibold text-hero-muted">
          {DOW.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>

        {/* Weeks grid: a silver circle is a day attended, a white ring is today. */}
        <div key={`${year}-${month}`} className="mt-2.5 animate-rise-in space-y-2 [@media(max-height:500px)]:mt-1 [@media(max-height:500px)]:space-y-0">
          {weeks.map((week, wi) => (
            <div key={wi} className="grid grid-cols-7">
              {week.map((cell, ci) => {
                if (!cell.day) return <div key={ci} />
                const isSelected = cell.dateStr === selectedDate

                return (
                  <button
                    key={ci}
                    type="button"
                    onClick={() => handleDateTap(cell.dateStr)}
                    className="group flex min-h-[44px] min-w-0 cursor-pointer items-center justify-center px-px focus-visible:outline-none"
                    aria-label={`${cell.dateStr}${cell.checked ? ' - Present' : cell.isPast ? ' - Absent' : ''}`}
                    aria-pressed={isSelected}
                  >
                    <span
                      className={cn(
                        'flex aspect-square w-full max-w-[42px] items-center justify-center rounded-full text-base font-semibold tabular-nums group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-white',
                        cell.checked ? 'bg-hero-silver text-ink-950' : cell.isToday ? 'text-white' : 'text-hero-muted',
                        !cell.checked && !cell.isPast && !cell.isToday && 'opacity-70',
                        cell.isToday && (cell.checked ? 'border-[3px] border-hero ring-2 ring-white' : 'border-2 border-white'),
                        isSelected && 'outline outline-2 outline-offset-[3px] outline-white',
                      )}
                    >
                      {cell.day}
                    </span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>

        {/* Legend */}
        <div className="mt-3 flex items-center justify-center gap-5 text-[13px] text-hero-muted">
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3.5 w-3.5 rounded-full bg-hero-silver" />
            Present
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-3.5 w-3.5 rounded-full border border-hero-line" />
            Absent
          </span>
        </div>
      </MemberHero>

      <MemberBody overlap className="md:mt-0 md:px-0 md:pt-4 [@media(max-height:500px)]:md:pt-2">
        {statsSlot}

        {/* Details section below */}
        {selectedDate ? (
          // Keyed so picking a day eases its card in.
          <section key={selectedDate} className="tile px-[18px] pb-1.5">
            <h2 className={cardTitle}>{formatDateFull(selectedDate)}</h2>
            {selectedRecords.length > 0 ? (
              <div className="divide-y divide-surface-border">
                {selectedRecords.map((r) => {
                  const times = [
                    r.created_at && `In ${formatTime(r.created_at)}`,
                    r.check_out_time && `${r.created_at ? 'out' : 'Out'} ${formatTime(r.check_out_time)}`,
                  ].filter(Boolean).join(', ')
                  return (
                    <div key={r.id} className="flex min-h-[64px] items-center gap-3.5 py-2">
                      <Clock aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-slate-600" />
                      <div className="min-w-0">
                        <p className="text-base font-semibold leading-[22px] text-slate-900 first-letter:uppercase">{r.session ?? 'Check-in'} session</p>
                        {times && <p className="text-sm leading-[19px] text-slate-500">{times}</p>}
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="flex min-h-[64px] items-center gap-3.5 py-2">
                <CalendarCheck aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-slate-600" />
                <p className="text-[15px] text-slate-500">No check-in recorded on this day</p>
              </div>
            )}
          </section>
        ) : records.length > 0 ? (
          <section key="recent" className="tile px-[18px] pb-1.5">
            <h2 className={cardTitle}>Recent check-ins</h2>
            <div className="divide-y divide-surface-border">
              {records.slice(0, 20).map((r) => {
                const detail = [
                  r.session ?? 'Check-in',
                  r.created_at && formatTime(r.created_at),
                  r.check_out_time && `out ${formatTime(r.check_out_time)}`,
                ].filter(Boolean).join(', ')
                return (
                  <div key={r.id} className="flex min-h-[64px] items-center gap-3.5 py-2">
                    <CalendarDays aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-slate-600" />
                    <div className="min-w-0">
                      <p className="text-base font-semibold leading-[22px] text-slate-900">{formatDateFull(r.date).split(',').slice(0, 2).join(',')}</p>
                      <p className="text-sm leading-[19px] text-slate-500 first-letter:uppercase">{detail}</p>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ) : (
          <section className="tile flex flex-col items-center px-5 py-10 text-center">
            <CalendarCheck aria-hidden="true" className="mb-3 h-10 w-10 text-slate-600" />
            <h2 className="text-base font-bold text-slate-900">No check-ins recorded yet</h2>
            <p className="mt-1 text-[15px] text-slate-500">Your attendance history will appear here.</p>
          </section>
        )}
      </MemberBody>
    </div>
  )
}
