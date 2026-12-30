'use client'

import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { AlertCircle, Check, Gift, Megaphone } from 'lucide-react'
import { addRemoved, hasUnread, readRemoved, readSeen, writeRemoved } from '@/lib/member/notificationSeen'
import { cn } from '@/lib/utils'

const ICONS = { notice: Megaphone, offer: Gift, approved: Check, rejected: AlertCircle }

export interface InboxItem {
  id: string
  at: string
  /** "Holiday, 27 Dec" */
  meta: string
  title: string
  body: string
  icon: keyof typeof ICONS
  closure: boolean
}

/** A swipe further left than this removes the row. */
const REMOVE_PX = 90

// Full width: the rows cancel the page gutter and put it back as their own padding.
const gutter = 'px-4 xs:px-5 sm:px-6'
const bleed = '-mx-4 xs:-mx-5 sm:-mx-6'

export function NotificationList({ items }: Readonly<{ items: InboxItem[] }>) {
  // null until the phone's storage is read, so removed rows never flash up.
  const [stored, setStored] = useState<{ seenAt: string | null; removed: string[] } | null>(null)
  // Kept from the first read: `MarkNotificationsSeen` (rendered after this list) then moves the stored time on.
  const seenAtOpen = useRef<string | null | undefined>(undefined)

  useEffect(() => {
    if (seenAtOpen.current === undefined) seenAtOpen.current = readSeen()
    setStored({ seenAt: seenAtOpen.current, removed: readRemoved() })
  }, [])

  if (!stored) return null
  const shown = items.filter((n) => !stored.removed.includes(n.id))

  function remove(ids: string[]) {
    setStored((s) => {
      if (!s) return s
      const removed = addRemoved(s.removed, ids)
      writeRemoved(removed)
      return { ...s, removed }
    })
  }

  if (shown.length === 0) {
    return <p role="status" className="my-10 text-center text-base text-slate-500">No notifications</p>
  }

  return (
    <div>
      <div className="-mt-2.5 flex items-center justify-between gap-3">
        <p className="text-sm text-slate-500">Swipe left to remove</p>
        <button
          type="button"
          onClick={() => remove(shown.map((n) => n.id))}
          className="min-h-[44px] px-1 text-[15px] font-bold text-red-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-600"
        >
          Clear all
        </button>
      </div>
      <ul className={cn('divide-y divide-surface-border', bleed)}>
        {shown.map((n) => (
          <Row key={n.id} item={n} isNew={hasUnread(n.at, stored.seenAt)} onRemove={() => remove([n.id])} />
        ))}
      </ul>
    </div>
  )
}

function Row({ item, isNew, onRemove }: Readonly<{ item: InboxItem; isNew: boolean; onRemove: () => void }>) {
  const [dx, setDx] = useState(0)
  const drag = useRef<{ x: number; y: number; dx: number; sideways: boolean } | null>(null)
  const Icon = ICONS[item.icon]

  function reset() {
    drag.current = null
    setDx(0)
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    // A mouse button released outside the row never sent us its pointerup.
    if (e.buttons === 0) return reset()
    const x = e.clientX - d.x
    const y = e.clientY - d.y
    if (!d.sideways) {
      if (Math.abs(x) < 8 && Math.abs(y) < 8) return
      // Up or down is a scroll: leave it to the browser (`touch-action: pan-y`).
      if (Math.abs(y) >= Math.abs(x)) return reset()
      d.sideways = true
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    d.dx = Math.min(0, x)
    setDx(d.dx)
  }

  function up() {
    const far = (drag.current?.dx ?? 0) < -REMOVE_PX
    reset()
    if (far) onRemove()
  }

  return (
    <li className="relative overflow-hidden">
      <span
        aria-hidden="true"
        className={cn('absolute inset-0 flex items-center justify-end bg-[#B42318] px-6 font-bold text-white', dx === 0 && 'invisible')}
      >
        Remove
      </span>
      <div
        tabIndex={0}
        onPointerDown={(e) => { if (e.button === 0) drag.current = { x: e.clientX, y: e.clientY, dx: 0, sideways: false } }}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={reset}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); onRemove() }
        }}
        style={{ transform: `translateX(${dx}px)` }}
        className={cn(
          'relative flex touch-pan-y select-none gap-3.5 bg-surface-card py-4 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emphasis',
          dx === 0 && 'transition-transform',
          gutter,
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
            isNew || item.closure ? 'bg-emphasis text-emphasis-fg' : 'bg-slate-100 text-slate-900',
          )}
        >
          <Icon className="h-[21px] w-[21px]" />
        </span>
        <div className="min-w-0 flex-1 break-words">
          <p className="flex items-center justify-between gap-2 text-[15px] leading-5 text-slate-500">
            {item.meta}
            {isNew && <strong className="rounded-[10px] bg-emphasis px-[9px] text-[13px] text-emphasis-fg">New</strong>}
          </p>
          <h2 className="mt-px text-lg font-bold leading-6 text-slate-900">{item.title}</h2>
          <p className="whitespace-pre-line text-base leading-[22px] text-slate-500">{item.body}</p>
          {/* For keyboards and screen readers, which cannot swipe. */}
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${item.title}`}
            className="sr-only focus:not-sr-only focus:mt-2 focus:min-h-[44px] focus:rounded-[14px] focus:border-[1.5px] focus:border-solid focus:border-red-600 focus:px-4 focus:font-bold focus:text-red-600"
          >
            Remove
          </button>
        </div>
      </div>
    </li>
  )
}
