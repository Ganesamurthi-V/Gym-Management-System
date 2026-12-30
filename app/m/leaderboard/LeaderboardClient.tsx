'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { EyeOff, Gift, RefreshCw, Trophy, type LucideIcon } from 'lucide-react'
import { FadeIn } from '@/components/ui/motion'
import { HeroTitle, MemberBody, MemberHero, heroChip } from '@/components/member/MemberHero'
import { spring } from '@/lib/motion'
import { MemberTopBar, initialsOf } from '@/components/member/MemberTopBar'
import { NotificationBell } from '@/components/member/NotificationBell'
import { SectionSwitch } from '@/components/member/SectionSwitch'
import { StreakBadge } from '@/components/member/StreakBadge'
import { useLeaderboard } from '@/lib/hooks/useLeaderboard'
import { LEADERBOARD_BOARDS, LEADERBOARD_BOARD_LABELS } from '@/lib/gamification/constants'
import { formatBoardValue, motivationLine, rankedRows } from '@/lib/gamification/leaderboardDisplay'
import { cn } from '@/lib/utils'
import type { LeaderboardBoard, LeaderboardRow } from '@/lib/gamification/types'

/**
 * Member leaderboard: four boards, live.
 *
 * The first board is rendered from server rows; after that `useLeaderboard`
 * polls a small JSON route, so a check-in at the kiosk moves the ranking here
 * within one poll without re-running the whole page.
 *
 * Other members arrive already masked ("Akhil P.") and without ids: the RPC
 * does that, so nothing sensitive reaches this component to begin with. That is
 * also why rows are keyed by position, not by member id.
 */

interface Props {
  /** Newest notification, for the dot on the bell. */
  latestAt: string | null
  initialBoard: LeaderboardBoard
  initialRows: LeaderboardRow[]
  /** The gym's switch. Off means the RPC returns no rows to members at all. */
  leaderboardsEnabled: boolean
  /** The member's own opt-out (Profile). They still see their own row. */
  showOnLeaderboard: boolean
  weeklyPrize: string | null
  monthlyPrize: string | null
}

/**
 * Past this many rows the member's own row has probably scrolled off a phone
 * screen, so it is repeated in a bar pinned above the bottom nav.
 */
const PIN_OWN_ROW_AFTER = 5

const PODIUM_SIZE = 3

/** Short chip text; the full board name stays the tab's accessible name. */
const BOARD_CHIPS: Record<LeaderboardBoard, string> = {
  week: '7 days',
  month: '30 days',
  streak: 'Streaks',
  all: 'All XP',
}

export default function LeaderboardClient({
  latestAt,
  initialBoard,
  initialRows,
  leaderboardsEnabled,
  showOnLeaderboard,
  weeklyPrize,
  monthlyPrize,
}: Props) {
  const [board, setBoard] = useState<LeaderboardBoard>(initialBoard)

  const { rows, loading, error, refresh } = useLeaderboard(board, {
    initialRows,
    // Nothing to poll for when the gym has the feature off.
    enabled: leaderboardsEnabled,
  })

  const view = useMemo(() => {
    const ranked = rankedRows(rows)
    const me = rows.find(r => r.isMe) ?? null
    // The podium stands even for one or two members; the open steps invite the rest.
    const podium = ranked.slice(0, PODIUM_SIZE)
    const list = ranked.slice(PODIUM_SIZE)
    // The RPC always returns the caller, even with nothing to rank; show that
    // row last and unranked so the member can see where they will appear.
    const unrankedMe = me && me.value <= 0 ? me : null
    const myIndex = me ? ranked.indexOf(me) : -1
    // Rows carry no ids (masked), so a key is the name plus an occurrence count:
    // stable across polls, which is what lets a reordered row glide instead of remount.
    const seen = new Map<string, number>()
    const keys = new Map<LeaderboardRow, string>()
    for (const r of ranked) {
      const base = `${r.isMe ? 'me' : 'm'}:${r.displayName}`
      const n = (seen.get(base) ?? 0) + 1
      seen.set(base, n)
      keys.set(r, `${base}#${n}`)
    }
    return { ranked, me, podium, list, unrankedMe, pinMe: myIndex >= PIN_OWN_ROW_AFTER, keys }
  }, [rows])

  const line = useMemo(() => motivationLine(board, rows), [board, rows])
  const reduce = useReducedMotion()
  const prize = board === 'week' ? weeklyPrize : board === 'month' ? monthlyPrize : null

  const hasPodium = leaderboardsEnabled && !loading && view.podium.length > 0

  return (
    <>
      <MemberTopBar variant="root" title="Leaderboard" actions={<NotificationBell latestAt={latestAt} />} />

      {/* With a podium the blocks stand on the panel's lower edge. */}
      <MemberHero className={hasPodium || (leaderboardsEnabled && loading) ? 'pb-0' : undefined}>
        <HeroTitle className="sr-only">Leaderboard</HeroTitle>

        {leaderboardsEnabled && (
          <>
            <SectionSwitch
              className="mb-2.5"
              items={[
                { href: '/m/rewards', label: 'Rewards' },
                { href: '/m/leaderboard', label: 'Leaderboard' },
              ]}
            />

            {/* Boards */}
            <div role="tablist" aria-label="Leaderboard" className="flex gap-1.5">
              {LEADERBOARD_BOARDS.map((id) => {
                const active = id === board
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    id={`board-tab-${id}`}
                    aria-selected={active}
                    aria-controls="board-panel"
                    aria-label={LEADERBOARD_BOARD_LABELS[id]}
                    onClick={() => setBoard(id)}
                    // Always the inactive chip: the sliding pill below supplies the silver.
                    className={cn(heroChip(false), 'relative h-11 flex-1 whitespace-nowrap px-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white', active && 'font-bold text-ink-950')}
                  >
                    {active && <motion.span layoutId="board-tab" transition={spring} className="absolute inset-0 rounded-xl bg-hero-silver" />}
                    <span className="relative">{BOARD_CHIPS[id]}</span>
                  </button>
                )
              })}
            </div>

            {/* Holds the podium's height while another board loads. */}
            {loading && <div aria-hidden="true" className="mt-3.5 h-[214px] animate-pulse rounded-t-2xl bg-hero-track [@media(max-height:500px)]:h-32" />}
            {hasPodium && <Podium key={board} rows={view.podium} board={board} keys={view.keys} />}
          </>
        )}
      </MemberHero>

      <MemberBody>
      {!leaderboardsEnabled ? (
        <EmptyState
          icon={Trophy}
          title="Leaderboards are switched off"
          body="Your gym has turned leaderboards off for now. Your streak, XP and badges still count."
        >
          <Link href="/m/rewards" prefetch className="pill-btn-outline mt-4 !w-auto">
            View my rewards
          </Link>
        </EmptyState>
      ) : (
          <div id="board-panel" role="tabpanel" aria-labelledby={`board-tab-${board}`} className="flex flex-col gap-[18px]">
            {/* polite: a poll that changes the ranking is announced, without interrupting. */}
            {line && <p aria-live="polite" className="break-words text-[17px] font-bold leading-6 text-slate-900">{line}</p>}

            {!showOnLeaderboard && (
              <div className="flex items-start gap-3.5">
                <EyeOff aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-slate-600" />
                <p className="text-[15px] leading-[22px] text-slate-500">
                  You are hidden from this leaderboard. Other members cannot see you; only you can see your own row.{' '}
                  <Link href="/m/profile" prefetch className="font-bold text-slate-900 underline underline-offset-2">
                    Change this in Profile
                  </Link>
                </p>
              </div>
            )}

            {error && rows.length > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-1">
                <p className="text-[13px] font-semibold text-amber-700">Could not refresh. Showing the last result.</p>
                <button
                  type="button"
                  onClick={refresh}
                  className="tap-target inline-flex shrink-0 items-center justify-center gap-1 text-[13px] font-bold text-amber-700"
                >
                  <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
                  Retry
                </button>
              </div>
            )}

            {loading ? (
              <BoardSkeleton />
            ) : error && rows.length === 0 ? (
              <EmptyState icon={RefreshCw} title="Could not load the leaderboard" body={error}>
                <button type="button" onClick={refresh} className="pill-btn-outline mt-4 !w-auto">
                  Try again
                </button>
              </EmptyState>
            ) : view.ranked.length === 0 ? (
              <>
                <EmptyState
                  icon={Trophy}
                  title="No one is on this board yet"
                  body="The first check-in takes the top spot. It could be yours."
                />
                {view.unrankedMe && (
                  <ol className="-mx-3">
                    <BoardRow row={view.unrankedMe} board={board} reduce={reduce} />
                  </ol>
                )}
              </>
            ) : (
              <>
                {(view.list.length > 0 || view.unrankedMe) && (
                  <div className="border-t border-surface-border pt-2.5">
                    {/* Keyed by board only, so a new board eases in while a live poll still glides the rows. */}
                    <ol key={board} className="-mx-3 animate-rise-in">
                      <AnimatePresence initial={false}>
                        {view.list.map((row) => (
                          <BoardRow key={view.keys.get(row)} row={row} board={board} reduce={reduce} />
                        ))}
                      </AnimatePresence>
                      {view.unrankedMe && <BoardRow row={view.unrankedMe} board={board} reduce={reduce} />}
                    </ol>
                  </div>
                )}

                {view.pinMe && view.me && (
                  // Sticks just above the fixed bottom nav while the list scrolls under it.
                  <div className="sticky bottom-[calc(var(--bottom-nav-height)+var(--pwa-safe-bottom))] z-10 -mx-3 border-t border-surface-border bg-surface-card py-1">
                    <ol aria-label="Your position">
                      <BoardRow row={view.me} board={board} reduce={reduce} />
                    </ol>
                  </div>
                )}
              </>
            )}

            {prize && (
              <div className="flex items-center gap-3.5 border-t border-surface-border pt-4">
                <Gift aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-slate-600" />
                <div className="min-w-0">
                  <p className="text-[15px] leading-5 text-slate-500">{board === 'week' ? 'Weekly prize' : 'Monthly prize'}</p>
                  <p className="break-words text-base font-semibold leading-[22px] text-slate-900">{prize}</p>
                </div>
              </div>
            )}
          </div>
      )}
      </MemberBody>
    </>
  )
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

/** First letter for the avatar circle; Array.from keeps multi-byte characters whole. */
function initialOf(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? '?'
}

function BoardRow({ row, board, reduce }: { row: LeaderboardRow; board: LeaderboardBoard; reduce: boolean | null }) {
  const ranked = row.value > 0
  return (
    <motion.li
      // Rows glide to their new slot when the live poll reorders them.
      layout={reduce ? false : 'position'}
      initial={reduce ? false : { opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={spring}
      aria-current={row.isMe ? 'true' : undefined}
      className={cn(
        'flex min-h-[54px] items-center gap-3.5 rounded-[14px] px-3 py-1.5 text-[17px] text-slate-900',
        row.isMe ? 'bg-slate-100 font-bold' : 'font-medium',
      )}
    >
      <span className={cn('min-w-[18px] shrink-0 font-bold tabular-nums', !row.isMe && 'text-slate-500')}>
        <span className="sr-only">{ranked ? 'Rank ' : 'Not ranked yet'}</span>
        {ranked ? row.rank : <span aria-hidden="true">–</span>}
      </span>

      <span
        aria-hidden="true"
        className={cn(
          'flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full text-sm font-bold',
          row.isMe ? 'bg-emphasis text-emphasis-fg' : 'bg-slate-100 text-slate-900',
        )}
      >
        {row.isMe ? initialsOf(row.displayName) : initialOf(row.displayName)}
      </span>

      <span className="min-w-0 flex-1 truncate">{row.isMe ? 'You' : row.displayName || 'Member'}</span>

      {/* The streak board already shows the streak as its value. */}
      {row.isMe && board !== 'streak' && row.streak > 0 && (
        <span className="shrink-0">
          <span className="sr-only">Day streak </span>
          <StreakBadge streak={row.streak} pending={row.streakPending} size="sm" />
        </span>
      )}

      <span className="shrink-0 text-right tabular-nums">
        {board === 'streak' ? (
          <StreakBadge
            streak={row.value}
            pending={row.streakPending}
            size="sm"
            valueText={formatBoardValue('streak', row.value)}
          />
        ) : (
          <span>{formatBoardValue(board, row.value)}</span>
        )}
      </span>
    </motion.li>
  )
}

// Gold, silver and bronze, indexed by place (1st, 2nd, 3rd). Literal: the panel is dark in both themes.
const STEPS = [
  'h-[102px] bg-[#F5C443] [@media(max-height:500px)]:h-[60px]',
  'h-[78px] bg-[#C3CEDB] [@media(max-height:500px)]:h-[52px]',
  'h-16 bg-[#DE9160] [@media(max-height:500px)]:h-11',
] as const
// The sheet covers the lower 24px of a block, so the number is centred above that.
const STEP = 'mt-1.5 flex w-full items-center justify-center rounded-t-[14px] pb-6 text-[28px] font-bold text-ink-950 animate-grow-up [@media(max-height:500px)]:text-base'
const RINGS = ['border-[#F5C443]', 'border-[#C3CEDB]', 'border-[#DE9160]'] as const
const VALUES = ['text-[#F5C443] [&_span]:text-[#F5C443]', 'text-[#C3CEDB] [&_span]:text-[#C3CEDB]', 'text-[#DE9160] [&_span]:text-[#DE9160]'] as const
const AVATAR = 'mb-[5px] flex h-12 w-12 items-center justify-center rounded-full text-lg font-bold [@media(max-height:500px)]:h-9 [@media(max-height:500px)]:w-9'

// Third place rises first and the winner last.
const riseDelay = (place: number) => ({ animationDelay: `${100 + (PODIUM_SIZE - 1 - place) * 150}ms` })

// Visual order 2-1-3, so first place stands in the middle.
const PODIUM_ORDER = ['order-2', 'order-1', 'order-3'] as const

/**
 * Top three on a stepped podium, drawn 2-1-3 so first place stands in the middle.
 * That is visual order only (`order-*`): the DOM stays 1-2-3 so a screen reader
 * hears the leader first. Colour and step height follow the RPC's rank, not the
 * slot, so two members sharing #1 both get the tall gold block.
 */
function Podium({
  rows,
  board,
  keys,
}: {
  rows: LeaderboardRow[]
  board: LeaderboardBoard
  keys: Map<LeaderboardRow, string>
}) {
  return (
    <FadeIn>
      <ol aria-label="Top three" className="mt-3.5 grid grid-cols-3 items-end gap-2 [@media(max-height:500px)]:mt-3">
        {PODIUM_ORDER.map((order, i) => {
          const row = rows[i]
          const place = row ? Math.min(Math.max(row.rank, 1), PODIUM_SIZE) - 1 : i

          if (!row) {
            return (
              <li key={`open-${i}`} aria-hidden="true" className={`${order} flex min-w-0 flex-col items-center text-center`}>
                <span className={cn(AVATAR, 'border-2 border-dashed border-hero-line text-hero-muted')}>?</span>
                <span className="text-[15px] leading-[19px] text-hero-muted">Open spot</span>
                <span className={cn(STEP, STEPS[place], 'opacity-40')} style={riseDelay(place)}>
                  {place + 1}
                </span>
              </li>
            )
          }

          return (
            <li
              key={keys.get(row) ?? i}
              aria-current={row.isMe ? 'true' : undefined}
              className={`${order} flex min-w-0 flex-col items-center text-center`}
            >
              <span
                aria-hidden="true"
                className={cn(AVATAR, 'border-[3px]', RINGS[place], row.isMe ? 'bg-white text-ink-950' : 'bg-hero-raised text-white')}
              >
                {row.isMe ? initialsOf(row.displayName) : initialOf(row.displayName)}
              </span>
              <span className="w-full truncate text-[15px] font-bold leading-[19px]">
                {row.isMe ? 'You' : row.displayName || 'Member'}
              </span>
              <span className={cn('text-sm font-semibold leading-[19px] tabular-nums', VALUES[place])}>
                {board === 'streak' ? (
                  // StreakBadge draws slate text meant for light cards; VALUES recolours it for the dark panel.
                  <StreakBadge
                    streak={row.value}
                    pending={row.streakPending}
                    size="sm"
                    valueText={formatBoardValue('streak', row.value)}
                    className={cn('justify-center max-[359px]:[&_svg.lucide-flame]:hidden', VALUES[place])}
                  />
                ) : (
                  formatBoardValue(board, row.value)
                )}
              </span>
              <span className={cn(STEP, STEPS[place])} style={riseDelay(place)}>
                <span className="sr-only">Rank </span>
                {row.rank}
              </span>
            </li>
          )
        })}
      </ol>
    </FadeIn>
  )
}

function EmptyState({
  icon: Icon,
  title,
  body,
  children,
}: {
  icon: LucideIcon
  title: string
  body: string
  children?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center px-5 py-8 text-center">
      <Icon aria-hidden="true" className="mb-3 h-10 w-10 text-slate-600" />
      <p className="text-base font-bold text-slate-900">{title}</p>
      <p className="mt-1 text-[15px] leading-[22px] text-slate-500">{body}</p>
      {children}
    </div>
  )
}

function BoardSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only">Loading…</span>
      <div className="space-y-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-[54px] animate-pulse rounded-[14px] bg-slate-100" />
        ))}
      </div>
    </div>
  )
}
