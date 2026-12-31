'use client'

import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import toast from 'react-hot-toast'
import { CheckCircle2, XCircle, Loader2, Sun, Moon, Undo2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatMemberId } from '@/types'
import { api, GymFlowAPIError } from '@/lib/api/client'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { addPresent, removePresent, isRepeat, resolveEntry, type Present, type Entry } from './present'
import { format } from 'date-fns'
import { useGymRealtime } from '@/lib/hooks/useGymRealtime'
import { tourAttr } from '@/lib/tours/anchors'

interface Props {
  gymId: string
  gymName: string
  today: string
  present: Present
}

type MessageState = {
  type: 'success' | 'error' | 'info'
  text: string
  /** Set when "Entered wrong number?" failed and the card came back. */
  error?: string
  memberInfo?: {
    name: string
    memberId: string
    expiryDate: string
  }
  /** What the server just did, so "entered the wrong number?" can reverse exactly that. */
  undo?: { attendanceId: string; action: 'check_in' | 'check_out' }
  attendanceInfo?: {
    checkInTime: string
    checkOutTime?: string
    duration?: string
  }
}

type Session = 'morning' | 'evening'
type Card = NonNullable<MessageState>
type CheckResponse = {
  data: {
    action: 'check_in' | 'check_out' | 'already_in' | 'already_out'
    attendance_id?: string
    member: { name: string; member_number: number }
    expiry_date: string | null
    check_in_time: string
    check_out_time?: string
    duration_minutes?: number
  }
}

/** A request with no answer by now is reported as unconfirmed, so it cannot hold up the queue. */
const CHECK_TIMEOUT_MS = 20_000

function durationText(mins: number) {
  const hrs = Math.floor(mins / 60)
  return `${hrs > 0 ? `${hrs}hr ` : ''}${mins % 60}min`
}

/** `retried`: this number was entered a moment ago and no answer came, so an `already_in` is that entry. */
function resultCard({ data }: CheckResponse, retried: boolean): Card {
  const { action, member, expiry_date, check_in_time, check_out_time, duration_minutes, attendance_id } = data
  const memberInfo = {
    name: member.name,
    memberId: formatMemberId(member.member_number),
    expiryDate: expiry_date ? format(new Date(expiry_date), 'dd MMM yyyy') : 'No active plan',
  }
  const checkInTime = format(new Date(check_in_time), 'hh:mm a')

  if (action === 'check_in') {
    return {
      type: 'success',
      text: 'Checked IN successfully.',
      memberInfo,
      undo: attendance_id ? { attendanceId: attendance_id, action: 'check_in' } : undefined,
      attendanceInfo: { checkInTime },
    }
  }
  if (action === 'already_in') {
    return {
      type: 'info',
      text: 'Already checked IN. Check-out opens after 2 minutes.',
      memberInfo,
      // Otherwise a wrong number whose answer was lost could never be taken back.
      undo: retried && attendance_id ? { attendanceId: attendance_id, action: 'check_in' } : undefined,
      attendanceInfo: { checkInTime },
    }
  }
  const out = new Date(check_out_time!)
  const attendanceInfo = {
    checkInTime,
    checkOutTime: format(out, 'hh:mm a'),
    duration: durationText(duration_minutes ?? Math.floor((out.getTime() - new Date(check_in_time).getTime()) / 60000)),
  }
  if (action === 'check_out') {
    return {
      type: 'success',
      text: 'Checked OUT successfully.',
      memberInfo,
      undo: attendance_id ? { attendanceId: attendance_id, action: 'check_out' } : undefined,
      attendanceInfo,
    }
  }
  return { type: 'info', text: 'Already checked out today.', memberInfo, attendanceInfo }
}

export function AttendanceClient({ gymId, gymName, today, present: serverPresent }: Props) {
  // Only the count can change from outside (a device, another desk), and this screen stays open all day.
  useGymRealtime(gymId, ['attendance'], { pollIntervalMs: 120_000 })
  // Each answer already updates the count, so a queue of members shares one refresh instead of one each.
  const { value: present, mutate } = useOptimistic(serverPresent, undefined, { refreshAfterMs: 30_000 })
  const [memberId, setMemberId] = useState('')
  const [entries, setEntries] = useState<Entry<Card>[]>([])
  // Read synchronously by submit: two Enter presses can land before React re-renders.
  const entriesRef = useRef<Entry<Card>[]>([])
  const nextId = useRef(0)
  /** Entries whose answer never arrived, kept until retried or dismissed so no one is lost. */
  const [unconfirmed, setUnconfirmed] = useState<{ number: number; session: Session }[]>([])
  const [notice, setNotice] = useState('')
  const undoing = useRef(new Map<string, Promise<unknown>>())
  const [sessionType, setSessionType] = useState<Session>('morning')
  const inputRef = useRef<HTMLInputElement>(null)
  // The card is rendered into document.body (see the overlay below), which needs a
  // client-only mount guard so the server render and first client render agree.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  // A save that fails after the kiosk was left has no card to appear on, so it is toasted instead.
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const displayDate = format(new Date(today), 'EEEE, dd MMM yyyy')

  function changeEntries(change: (list: Entry<Card>[]) => Entry<Card>[]) {
    entriesRef.current = change(entriesRef.current)
    setEntries(entriesRef.current)
  }

  const head = entries[0]
  const message = head?.card ?? null
  const waiting = entries.filter(e => e !== head || !e.card)
  // Someone is already typing: show the result without covering their number.
  const typing = memberId !== ''

  // Auto focus input on mount, and set session based on time
  useEffect(() => {
    inputRef.current?.focus()
    const hour = new Date().getHours()
    if (hour >= 14) {
      setSessionType('evening')
    } else {
      setSessionType('morning')
    }
  }, [])

  // Auto clear the result card so the next one can show. It never touches the input:
  // the next member may already be typing.
  useEffect(() => {
    if (!message) return
    const ms = message.error ? 6000 : entriesRef.current.length > 1 ? 2000 : 3500
    const t = setTimeout(() => {
      changeEntries(list => list.slice(1))
      inputRef.current?.focus()
    }, ms)
    return () => clearTimeout(t)
  }, [message])

  /**
   * "Entered wrong number?" — the kiosk is shared, so a mistyped ID checks in the
   * wrong person. This reverses what that entry just did (a check-in is removed, a
   * check-out is cleared) and gives the owner a clean input to try again. For an
   * "already checked out" card nothing was changed, so it only dismisses.
   */
  function handleWrongNumber() {
    const entry = entriesRef.current[0]
    const card = entry?.card
    if (!entry || !card) return
    changeEntries(list => list.slice(1))
    inputRef.current?.focus()
    const undo = card.undo
    if (!undo) return

    const done = mutate({
      key: `undo:${undo.attendanceId}`,
      apply: p => (undo.action === 'check_in' ? removePresent(p, undo.attendanceId) : p),
      commit: () => api.post('/api/attendance/undo', { attendance_id: undo.attendanceId, action: undo.action }),
      onRollback: err => {
        // A 5xx message is the database's own wording, not something to show at the desk.
        const reason = err instanceof GymFlowAPIError && err.status > 0 && err.code !== 'UNKNOWN'
          ? (err.status < 500 ? err.message : 'Please try again.')
          : 'Check the connection and try again.'
        if (!alive.current) {
          toast.error(`Could not undo the entry for ${card.memberInfo?.memberId}. ${reason}`)
          return true
        }
        changeEntries(list => [{ ...entry, card: { ...card, error: `Could not undo that entry. ${reason}` } }, ...list])
        return true
      },
    })
    undoing.current.set(entry.key, done)
  }

  /** Returns at once; the answer arrives on the card, in the order the numbers were entered. */
  function check(number: number, session: Session) {
    const key = `${session}:${number}`
    const label = formatMemberId(number)
    if (isRepeat(entriesRef.current, key, card => card.type === 'error')) {
      setNotice(`${label} is already being checked.`)
      return
    }
    setNotice('')
    const retried = unconfirmed.some(u => u.number === number && u.session === session)
    setUnconfirmed(list => list.filter(u => u.number !== number || u.session !== session))
    const id = ++nextId.current
    changeEntries(list => [...list, { id, key, label, card: null }])
    const show = (card: Card) => changeEntries(list => resolveEntry(list, id, card))

    void mutate({
      key: `check:${id}`,
      // Who this is, and whether it is in or out, only the server knows: nothing changes until it answers.
      apply: p => p,
      commit: async () => {
        let timer: ReturnType<typeof setTimeout> | undefined
        let gaveUp = false
        const send = async () => {
          // Inside the time limit: an undo that never answers used to hold up everyone behind it.
          await undoing.current.get(key)
          if (gaveUp) throw new GymFlowAPIError(0, 'TIMEOUT', 'No answer')
          return api.post<CheckResponse>('/api/attendance/check', { member_number: number, session, date: today })
        }
        try {
          return await Promise.race([
            send(),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => { gaveUp = true; reject(new GymFlowAPIError(0, 'TIMEOUT', 'No answer')) }, CHECK_TIMEOUT_MS)
            }),
          ])
        } finally {
          clearTimeout(timer)
        }
      },
      confirm: ({ data }) => p =>
        data.action === 'check_in' && data.attendance_id ? addPresent(p, data.attendance_id) : p,
      onSuccess: res => show(resultCard(res, retried)),
      onRollback: err => {
        if (err instanceof GymFlowAPIError && err.status > 0 && err.code !== 'UNKNOWN') {
          const text =
            err.status === 404 ? `Member ID ${label} not found. Please try again.`
            : err.status >= 500 ? `${label} was not saved. Please try again.`
            : `${label} was not saved. ${err.message}`
          if (alive.current) show({ type: 'error', text })
          else toast.error(text)
        } else if (alive.current) {
          setUnconfirmed(list => [...list.filter(u => u.number !== number || u.session !== session), { number, session }])
          show({ type: 'error', text: `No connection. ${label} may not be saved.` })
        } else {
          toast.error(`No connection. ${label} may not be saved.`)
        }
        return true
      },
    })
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!memberId.trim()) return

    const numId = parseInt(memberId.trim(), 10)
    setMemberId('')
    inputRef.current?.focus()
    if (isNaN(numId) || numId < 1) {
      const id = ++nextId.current
      changeEntries(list => [...list, { id, key: `invalid:${id}`, label: '', card: { type: 'error', text: 'Please enter a valid numeric Member ID.' } }])
      return
    }
    check(numId, sessionType)
  }

  return (
    <div className="relative w-full min-h-[80vh] flex flex-col items-center justify-center p-3 xs:p-4 md:p-8 animate-slide-up overflow-hidden rounded-2xl xs:rounded-3xl">
      
      {/* Session Toggle */}
      <div {...tourAttr('attendanceSession')} className="absolute top-3 right-3 xs:top-4 xs:right-4 md:top-8 md:right-8 z-20">
        <div className="bg-surface-card/90 backdrop-blur-md rounded-full p-1 shadow-md border border-surface-border flex items-center">
          <button
            type="button"
            onClick={() => { setSessionType('morning'); inputRef.current?.focus() }}
            className={cn(
              "flex items-center gap-1 xs:gap-2 px-2.5 xs:px-4 py-1.5 xs:py-2 rounded-full text-xs xs:text-sm font-bold transition-all",
              sessionType === 'morning' 
                ? "bg-brand-50 text-brand-700 shadow-sm" 
                : "text-slate-400 hover:text-slate-600 hover:bg-slate-50"
            )}
          >
            <Sun className="w-3.5 h-3.5 xs:w-4 xs:h-4" />
            <span className="hidden xs:inline">Morning</span>
          </button>
          <button
            type="button"
            onClick={() => { setSessionType('evening'); inputRef.current?.focus() }}
            className={cn(
              "flex items-center gap-1 xs:gap-2 px-2.5 xs:px-4 py-1.5 xs:py-2 rounded-full text-xs xs:text-sm font-bold transition-all",
              sessionType === 'evening' 
                ? "bg-brand-50 text-brand-700 shadow-sm" 
                : "text-slate-400 hover:text-slate-600 hover:bg-slate-50"
            )}
          >
            <Moon className="w-3.5 h-3.5 xs:w-4 xs:h-4" />
            <span className="hidden xs:inline">Evening</span>
          </button>
        </div>
      </div>

      <div className="w-full max-w-5xl flex flex-col items-center z-10">
        
        <div className="text-center mb-8 xs:mb-10 md:mb-12 pt-14">
          <h1 className="text-2xl xs:text-3xl sm:text-4xl md:text-5xl font-black text-slate-900 tracking-tight mb-2">
            {gymName}
          </h1>
          <p className="text-sm xs:text-base md:text-lg text-slate-500 font-bold tracking-widest uppercase">Self-Service Attendance</p>
          <p className="text-xs xs:text-sm text-slate-400 mt-2">{displayDate}</p>
        </div>

        <form onSubmit={handleSubmit} className="w-full flex flex-col items-center">
          <div className="w-full max-w-2xl space-y-3 xs:space-y-4">
            <label htmlFor="memberId" className="block text-xs xs:text-sm md:text-base font-bold text-slate-400 text-center uppercase tracking-widest">
              Enter your Member ID
            </label>
            <input
              ref={inputRef}
              id="memberId"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              value={memberId}
              onChange={(e) => setMemberId(e.target.value)}
              {...tourAttr('attendanceInput')}
              placeholder="1042"
              className="w-full text-center text-4xl xs:text-5xl md:text-6xl font-black text-brand-600 bg-transparent border-b-2 border-slate-200 py-3 xs:py-4 focus:border-brand-500 transition-colors outline-none placeholder:text-slate-200 placeholder:font-bold"
            />
          </div>

          <button
            type="submit"
            disabled={!memberId.trim()}
            {...tourAttr('attendanceSubmit')}
            className="w-full max-w-sm mt-8 xs:mt-10 bg-emphasis hover:bg-emphasis-hover text-emphasis-fg rounded-full py-3.5 xs:py-4 md:py-5 font-bold text-base xs:text-lg md:text-xl transition-all active:scale-[0.98] disabled:active:scale-100 disabled:bg-surface-secondary disabled:text-slate-400 disabled:border disabled:border-surface-border disabled:shadow-none disabled:hover:bg-surface-secondary flex items-center justify-center gap-3 shadow-xl shadow-ink-900/20"
          >
            Confirm
          </button>
        </form>

        <div className="w-full max-w-sm mt-4 space-y-2 text-center" aria-live="polite">
          {waiting.map(e => e.label && (
            <p key={e.id} className="flex items-center justify-center gap-2 text-sm font-bold text-slate-500" aria-busy="true">
              <Loader2 className="w-4 h-4 animate-spin" /> Checking {e.label}
            </p>
          ))}
          {notice && waiting.length > 0 && <p className="text-xs text-slate-500">{notice}</p>}
          {unconfirmed.map(u => (
            <div key={`${u.session}:${u.number}`} role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-600">
              <p>{formatMemberId(u.number)} ({u.session}) was not confirmed. Retry; if it then shows Checked OUT by mistake, tap Entered wrong number.</p>
              <div className="flex justify-center gap-4 mt-1">
                <button type="button" className="min-h-[44px] px-3 underline" onClick={() => { inputRef.current?.focus(); check(u.number, u.session) }}>Retry</button>
                <button type="button" className="min-h-[44px] px-3 text-slate-500" onClick={() => { setUnconfirmed(list => list.filter(x => x !== u)); inputRef.current?.focus() }}>Dismiss</button>
              </div>
            </div>
          ))}
        </div>

        <div {...tourAttr('attendanceTotal')} className="mt-8 xs:mt-12 text-center">
          <p className="text-sm xs:text-base font-bold text-slate-400">
            Total Checked-in Today: <span className="text-slate-700 bg-surface shadow-sm px-3 xs:px-4 py-1 xs:py-1.5 rounded-full border border-slate-100 ml-2">{present.total}</span>
          </p>
        </div>

      </div>

      {/* Success / Error Overlay Modal.
          Portalled to <body> and fixed to the viewport so the card covers the whole screen,
          sidebar and header included. Inside the page it was clipped by this component's
          own overflow-hidden/rounded box and by the AppShell. */}
      {mounted && createPortal(
      <div role="dialog" aria-modal={!typing} aria-live="polite" className={cn(
        "fixed inset-0 z-[100] flex flex-col items-center p-4 text-center transition-all duration-300",
        typing ? 'justify-end pointer-events-none' : 'justify-center',
        !message ? 'opacity-0 invisible pointer-events-none' : typing ? 'opacity-100 visible' : 'bg-ink-900/40 backdrop-blur-md opacity-100 visible'
      )}>
        
        {/* Modal Card */}
        <div className={cn(
          "bg-surface w-full max-w-md rounded-[2rem] shadow-2xl p-6 md:p-8 flex flex-col items-center border border-slate-100 transform transition-all duration-300",
          typing && 'pointer-events-auto !p-3 max-h-[45vh] overflow-y-auto',
          message ? 'scale-100 translate-y-0' : 'scale-95 translate-y-8'
        )}>
          
          {/* Icon */}
          <div className={cn(
            "w-20 h-20 shrink-0 rounded-full flex items-center justify-center mb-6 shadow-inner",
            typing && 'hidden',
            message?.type === 'success' ? 'bg-emerald-100 text-emerald-600' :
            message?.type === 'error'   ? 'bg-red-100 text-red-600' :
            'bg-amber-100 text-amber-600'
          )}>
            {message?.type === 'success' && <CheckCircle2 className="w-10 h-10 animate-bounce" />}
            {message?.type === 'error'   && <XCircle className="w-10 h-10" />}
            {message?.type === 'info'    && <CheckCircle2 className="w-10 h-10" />}
          </div>
          
          <h2 className={cn('font-black text-slate-900 leading-tight tracking-tight', typing ? 'text-base mb-2' : 'text-2xl md:text-3xl mb-6')}>
            {message?.text}
          </h2>

          {message?.error && <p role="alert" className="text-sm font-bold text-red-600 mb-4">{message.error}</p>}

          {!typing && message?.attendanceInfo && (
             <div className="w-full bg-slate-50 rounded-2xl p-5 mb-4 border border-slate-100">
               {message.attendanceInfo.duration ? (
                 <div className="text-center">
                   <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Workout Duration</p>
                   <p className="text-3xl font-black text-brand-600">{message.attendanceInfo.duration}</p>
                   <div className="flex items-center justify-center gap-3 mt-3 text-xs font-semibold text-slate-500">
                     <span className="bg-surface border border-slate-200 px-3 py-1.5 rounded-lg shadow-sm">In: {message.attendanceInfo.checkInTime}</span> 
                     <span className="bg-surface border border-slate-200 px-3 py-1.5 rounded-lg shadow-sm">Out: {message.attendanceInfo.checkOutTime}</span>
                   </div>
                 </div>
               ) : (
                 <div className="text-center">
                   <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Check-in Time</p>
                   <p className="text-3xl font-black text-brand-600">{message.attendanceInfo.checkInTime}</p>
                 </div>
               )}
             </div>
          )}

          {message?.memberInfo && (
            <div className="w-full bg-slate-50 rounded-2xl p-5 text-left border border-slate-100">
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2">
                  <p className="text-[10px] uppercase text-slate-400 font-bold tracking-widest mb-0.5">Member Name</p>
                  <p className="font-bold text-slate-900 text-lg">{message.memberInfo.name}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-slate-400 font-bold tracking-widest mb-0.5">ID</p>
                  <p className="font-bold text-slate-900">{message.memberInfo.memberId}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-slate-400 font-bold tracking-widest mb-0.5">Plan Expires</p>
                  <p className="font-bold text-slate-900">{message.memberInfo.expiryDate}</p>
                </div>
              </div>
            </div>
          )}

          {message?.memberInfo && (
            <button
              type="button"
              onClick={handleWrongNumber}
              className="mt-5 w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-red-200 bg-red-50 text-sm font-bold text-red-600 hover:bg-red-100 active:scale-[0.98] transition"
            >
              <Undo2 className="w-4 h-4" />
              Entered wrong number? Re-enter ID
            </button>
          )}
        </div>
      </div>,
      document.body)}
    </div>
  )
}
