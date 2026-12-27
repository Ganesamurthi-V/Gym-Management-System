'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ChevronRight, Target } from 'lucide-react'
import { CountUp, Stagger, StaggerItem } from '@/components/ui/motion'
import { cn } from '@/lib/utils'
import { SectionSwitch } from '@/components/member/SectionSwitch'
import { HeroText, HeroTitle, MemberBody, MemberHero, pageChip } from '@/components/member/MemberHero'
import { DialNumber, DialRing } from '@/components/member/DialRing'
import { LEADERBOARD_BOARD_LABELS } from '@/lib/gamification/constants'
import { formatBoardValue, rankedRows } from '@/lib/gamification/leaderboardDisplay'
import type { LeaderboardRow } from '@/lib/gamification/types'
import type { Achievement, AchievementRarity } from '@/lib/member/achievements/types'
import { RARITY_ORDER } from '@/lib/member/achievements/types'
import AchievementCard from './AchievementCard'
import MemberEvents from './MemberEvents'

type TabId = 'all' | 'earned' | 'locked'

/** How many leaders the card at the top shows; the member's own row is added below them. */
const TOP_ROWS = 3

interface Props {
  xp: number
  level: number
  levelTitle: string
  xpInLevel: number
  xpForNextLevel: number
  totalAchievements: number
  earnedCount: number
  earned: Achievement[]
  locked: Achievement[]
  allAchievements: Achievement[]
  /** The gym's switch; hides the leaderboard entry when off. */
  leaderboardsEnabled: boolean
  /** The "last 7 days" board, names already masked by the RPC. */
  weekRows: LeaderboardRow[]
}

export default function RewardsClient({
  xp,
  level,
  levelTitle,
  xpInLevel,
  xpForNextLevel,
  totalAchievements,
  earnedCount,
  earned,
  locked,
  allAchievements,
  leaderboardsEnabled,
  weekRows,
}: Props) {
  const [tab, setTab] = useState<TabId>('all')

  // `isNew` is true only on the server render that recorded the unlock. The
  // member shell re-renders this page in the background every 30 s
  // (useMemberRealtime), and on that render the same badge is no longer new, so
  // without remembering it here the highlight would vanish half a minute after
  // it appeared. Kept for as long as this screen stays mounted.
  const [newIds, setNewIds] = useState<ReadonlySet<string>>(
    () => new Set(allAchievements.filter(a => a.isNew).map(a => a.id)),
  )
  useEffect(() => {
    const fresh = allAchievements.filter(a => a.isNew).map(a => a.id)
    if (fresh.length === 0) return
    setNewIds(prev => (fresh.every(id => prev.has(id)) ? prev : new Set([...prev, ...fresh])))
  }, [allAchievements])

  const levelPct = Math.min(1, xpInLevel / xpForNextLevel)

  const displayed = tab === 'earned' ? earned : tab === 'locked' ? locked : allAchievements

  const ranked = rankedRows(weekRows)
  const top = ranked.slice(0, TOP_ROWS)
  const me = weekRows.find(r => r.isMe)
  const boardRows = me && !top.includes(me) ? [...top, me] : top

  return (
    <>
      <MemberHero overlap={leaderboardsEnabled}>
        {leaderboardsEnabled && (
          <SectionSwitch
            className="mb-4 [@media(max-height:500px)]:mb-2"
            items={[
              { href: '/m/rewards', label: 'Rewards' },
              { href: '/m/leaderboard', label: 'Leaderboard' },
            ]}
          />
        )}

        <div className="flex items-center gap-4 pb-0.5 pt-1 xs:gap-[22px]">
          <DialRing
            size={148}
            // The text beside the ring needs the room on a 320px phone.
            className="!w-[116px] xs:!w-[148px] [@media(max-height:500px)]:!w-[100px]"
            value={levelPct}
            label={`${xpInLevel.toLocaleString('en-IN')} of ${xpForNextLevel.toLocaleString('en-IN')} XP to level ${level + 1}`}
          >
            <DialNumber className="text-[44px] leading-none xs:text-[56px]">{level}</DialNumber>
          </DialRing>
          <div className="min-w-0">
            <HeroTitle className="text-[30px] leading-9">Level {level}</HeroTitle>
            <HeroText className="mt-1">{levelTitle}</HeroText>
            <HeroText>{(xpForNextLevel - xpInLevel).toLocaleString('en-IN')} XP to level {level + 1}</HeroText>
            <HeroText className="text-sm tabular-nums">
              <CountUp value={xp} /> XP in total
            </HeroText>
          </div>
        </div>
      </MemberHero>

      <MemberBody overlap={leaderboardsEnabled}>
        {/* Side by side from md; either card alone takes the whole row. */}
        <div className="flex flex-col gap-3.5 empty:hidden md:grid md:grid-cols-2 md:items-start md:[&>:only-child]:col-span-2">
        {/* ─── Top of the leaderboard ─────────────────────────────────────── */}
        {leaderboardsEnabled && (
          <Link
            href="/m/leaderboard"
            prefetch
            className="tile-float block px-2 pb-2 pt-[18px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emphasis"
          >
            <div className="mx-3 mb-1 flex items-center justify-between gap-3">
              <h2 className="text-[19px] font-bold leading-[26px] tracking-[-0.01em] text-slate-900">{LEADERBOARD_BOARD_LABELS.week}</h2>
              <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-600" />
            </div>
            {boardRows.length === 0 ? (
              <p className="flex min-h-[52px] items-center px-3 text-base text-slate-500">See the leaderboard</p>
            ) : (
              <div>
                {boardRows.map((row, i) => (
                  <span
                    key={i}
                    className={cn(
                      'flex min-h-[52px] items-center gap-3.5 rounded-2xl px-3 text-[17px]',
                      row.isMe ? 'bg-slate-100 font-bold text-slate-900' : 'font-medium text-slate-900',
                    )}
                  >
                    <span className={cn('w-[18px] shrink-0 font-bold tabular-nums', !row.isMe && 'text-slate-500')}>
                      {row.value > 0 ? row.rank : '–'}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{row.isMe ? 'You' : row.displayName || 'Member'}</span>
                    <span className={cn('shrink-0 tabular-nums', !row.isMe && 'text-slate-500')}>{formatBoardValue('week', row.value)}</span>
                  </span>
                ))}
              </div>
            )}
          </Link>
        )}

        <MemberEvents />
        </div>

        {/* ─── Badges ──────────────────────────────────────────────────────── */}
        <div className="mt-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[19px] font-bold leading-[26px] tracking-[-0.01em] text-slate-900">Badges</h2>
            <span className="text-[15px] tabular-nums text-slate-500">{earnedCount} of {totalAchievements} earned</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {([
              ['all', `All (${totalAchievements})`],
              ['earned', `Earned (${earnedCount})`],
              ['locked', `Locked (${locked.length})`],
            ] as [TabId, string][]).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-pressed={tab === id}
                className={cn(pageChip(tab === id), 'max-[359px]:px-2.5')}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* ─── Grid: earned first, then rarest first ───────────────────────── */}
        {displayed.length === 0 ? (
          <div className="tile flex flex-col items-center px-5 py-12 text-center">
            <Target aria-hidden="true" className="mb-3 h-10 w-10 text-slate-600" />
            <p className="text-base font-bold text-slate-900">
              {tab === 'earned' ? 'No achievements earned yet' : 'All achievements unlocked!'}
            </p>
            <p className="mt-1 text-[15px] text-slate-500">Keep training to unlock rewards.</p>
          </div>
        ) : (
          <Stagger key={tab} className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
            {sortBadges(displayed).map(a => (
              <StaggerItem key={a.id} className="min-w-0">
                <AchievementCard achievement={a} isNew={newIds.has(a.id)} />
              </StaggerItem>
            ))}
          </Stagger>
        )}
      </MemberBody>
    </>
  )
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function sortBadges(achievements: Achievement[]): Achievement[] {
  const order = (r: AchievementRarity) => RARITY_ORDER.indexOf(r)
  return [...achievements].sort((a, b) => Number(b.unlocked) - Number(a.unlocked) || order(a.rarity) - order(b.rarity))
}
