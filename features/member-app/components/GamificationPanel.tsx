'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'react-hot-toast'
import { CalendarCheck, Flame, Medal, Settings2, ShieldCheck, Trophy, Zap } from 'lucide-react'
import type { GamificationAward, GamificationSummary } from '@/types/member-app'
import type { GamificationSettingsPatch } from '@/lib/gamification/settings'
import type { GamificationSettings, LeaderboardBoard, LeaderboardRow } from '@/lib/gamification/types'
import { useLeaderboard } from '@/lib/hooks/useLeaderboard'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { removeById, upsertBy } from '@/lib/optimistic/core'
import { optimisticErrorMessage } from '@/lib/optimistic/errors'
import {
  markGamificationPrizeAwarded,
  undoGamificationAward,
  updateGamificationSettings,
} from '@/app/owner/member-app/actions'
import {
  OWNER_BOARD_LIMIT,
  summarizeAchievementConfig,
  summarizeBadgeRules,
  summarizeXp,
  type PrizeBoard,
} from '../utils/gamificationConfig'
import { pickKeys, unwrapMessage } from '../utils/optimistic'
import { AchievementConfigEditor, BadgeRulesEditor, XpMultipliersEditor } from './GamificationEditors'
import { CurrentLeaders, LeaderboardPreview } from './GamificationBoards'
import GamificationEvents from './GamificationEvents'
import { Card, SectionHeader, StatCard, Toggle } from './ui'

type EditorId = 'xp' | 'badges' | 'achievements'

export default function GamificationPanel({
  summary,
  leaderboard,
}: {
  summary: GamificationSummary
  /** Server-rendered "Last 7 days" rows, so the board paints before the first poll. */
  leaderboard: LeaderboardRow[]
}) {
  // ── Settings ───────────────────────────────────────────────────────────────
  // Each save is keyed by its card and touches only that card's fields (the server
  // writes only the fields sent), so two saves in flight do not undo each other.
  const { value: settings, mutate: mutateSettings, isPending: isSaving } =
    useOptimistic(summary.settings, 'gamification-settings')
  const [editor, setEditor] = useState<{ id: EditorId; draft?: GamificationSettingsPatch; error?: string } | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  function saveSettings(
    key: EditorId | 'leaderboardsEnabled',
    patch: GamificationSettingsPatch,
    successMessage: string,
  ) {
    void mutateSettings({
      key,
      apply: prev => ({ ...prev, ...patch } as GamificationSettings),
      serverAction: true,
      commit: async () => unwrapMessage(await updateGamificationSettings(patch)),
      confirm: result => prev => (result.settings ? { ...prev, ...pickKeys(result.settings, patch) } : prev),
      onSuccess: () => toast.success(successMessage),
      onRollback: err => {
        // Reopen the form with what was typed, unless the owner has moved on.
        if (key === 'leaderboardsEnabled' || !alive.current || document.querySelector('[role="dialog"]')) return false
        setEditor({ id: key, draft: patch, error: optimisticErrorMessage(err) })
        return true
      },
    })
  }

  const toggleLeaderboards = (next: boolean) =>
    saveSettings(
      'leaderboardsEnabled',
      { leaderboardsEnabled: next },
      next ? 'Leaderboard is now visible in the member app' : 'Leaderboard is now hidden in the member app',
    )

  // ── Boards ─────────────────────────────────────────────────────────────────
  // The week and month boards feed both the table and "Current leaders", so
  // each is fetched by ONE hook and shared. The third hook serves whichever of
  // the other two boards is open and is idle otherwise.
  const [board, setBoard] = useState<LeaderboardBoard>('week')
  const week = useLeaderboard('week', { initialRows: leaderboard, limit: OWNER_BOARD_LIMIT })
  const month = useLeaderboard('month', { limit: OWNER_BOARD_LIMIT })
  const otherBoard: LeaderboardBoard = board === 'all' ? 'all' : 'streak'
  const other = useLeaderboard(otherBoard, {
    limit: OWNER_BOARD_LIMIT,
    enabled: board === 'streak' || board === 'all',
  })
  const active = board === 'week' ? week : board === 'month' ? month : other

  // ── Prizes ─────────────────────────────────────────────────────────────────
  const { value: awards, mutate: mutateAwards, isPending: isPrizePending } =
    useOptimistic(summary.awards, 'gamification-awards')

  // Recording a prize also notifies the member and the server decides who leads, so it
  // shows as saving and is not shown as awarded until the server says so.
  function awardPrize(prizeBoard: PrizeBoard, memberId: string) {
    void mutateAwards({
      key: `prize:${prizeBoard}:${memberId}`,
      apply: list => list,
      serverAction: true,
      commit: async () => unwrapMessage(await markGamificationPrizeAwarded({ board: prizeBoard, memberId })),
      confirm: ({ award }) => list => (award ? upsertBy(list, award) : list),
      onSuccess: result => toast.success(result.message),
      // Most likely "the leader has changed": show the owner the current board.
      onRollback: () => (prizeBoard === 'week' ? week.refresh() : month.refresh()),
    })
  }

  function undoAward(award: GamificationAward) {
    void mutateAwards({
      key: `prize:${award.board}:${award.memberId}`,
      apply: list => removeById(list, award.id),
      serverAction: true,
      commit: async () => unwrapMessage(await undoGamificationAward(award.id)),
      onSuccess: result => toast.success(result.message),
    })
  }

  const configCards: Array<{ id: EditorId; title: string; summary: string; icon: React.ReactNode }> = [
    { id: 'xp', title: 'XP Multipliers', summary: summarizeXp(settings), icon: <Zap className="w-3.5 h-3.5" /> },
    { id: 'badges', title: 'Badge Rules', summary: summarizeBadgeRules(settings), icon: <ShieldCheck className="w-3.5 h-3.5" /> },
    {
      id: 'achievements',
      title: 'Achievement Config',
      summary: summarizeAchievementConfig(settings),
      icon: <Settings2 className="w-3.5 h-3.5" />,
    },
  ]

  const editorProps = editor && {
    // A failed save reopens with the values that were being saved.
    settings: { ...settings, ...editor.draft } as GamificationSettings,
    error: editor.error,
    onClose: () => setEditor(null),
  }

  const saveCard = (successMessage: string) => (patch: GamificationSettingsPatch) => {
    if (!editor) return
    setEditor(null)
    saveSettings(editor.id, patch, successMessage)
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label="Total XP Earned"
          value={summary.totalXpEarned.toLocaleString('en-IN')}
          icon={<Trophy className="w-4 h-4" />}
          iconBg="bg-amber-50"
          iconColor="text-amber-600"
        />
        <StatCard
          label="Badges Unlocked"
          value={summary.badgesUnlocked.toLocaleString('en-IN')}
          icon={<Medal className="w-4 h-4" />}
          iconBg="bg-violet-50"
          iconColor="text-violet-600"
        />
        <StatCard
          label="Active Streaks"
          value={summary.activeStreaks.toLocaleString('en-IN')}
          icon={<Flame className="w-4 h-4" />}
          iconBg="bg-red-50"
          iconColor="text-red-600"
        />
        <StatCard
          label="Checked In, Last 7 Days"
          value={summary.checkedInLast7Days.toLocaleString('en-IN')}
          icon={<CalendarCheck className="w-4 h-4" />}
          iconBg="bg-emerald-50"
          iconColor="text-emerald-600"
        />
      </div>

      <LeaderboardPreview board={board} onBoardChange={setBoard} state={active} />

      <CurrentLeaders
        boards={{ week, month }}
        settings={settings}
        awards={awards}
        periods={summary.periods}
        isPending={isPrizePending}
        prizesSaving={isSaving('achievements')}
        onAward={awardPrize}
        onUndo={undoAward}
        onEditPrizes={() => setEditor({ id: 'achievements' })}
      />

      <GamificationEvents />

      <Card>
        <SectionHeader title="Configuration" description="Tune how gamification behaves in the member app." />

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-4 p-4 bg-slate-50 rounded-xl border border-surface-border">
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">Leaderboards</p>
              <p className="text-xs text-slate-500 mt-0.5">
                {settings.leaderboardsEnabled
                  ? 'Members can see the leaderboard in their app. Turn this off to hide it from them.'
                  : 'The leaderboard is hidden in the member app. You still see the preview here.'}
              </p>
            </div>
            <Toggle
              checked={settings.leaderboardsEnabled}
              onChange={toggleLeaderboards}
              disabled={isSaving('leaderboardsEnabled')}
              label="Show the leaderboard in the member app"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {configCards.map(card => (
              <div
                key={card.id}
                className="p-4 bg-surface-secondary rounded-xl border border-surface-border flex flex-col gap-2"
              >
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center flex-shrink-0">
                    {card.icon}
                  </div>
                  <p className="text-sm font-bold text-slate-900">{card.title}</p>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">{card.summary}</p>
                <button
                  type="button"
                  onClick={() => setEditor({ id: card.id })}
                  disabled={isSaving(card.id)}
                  aria-busy={isSaving(card.id)}
                  aria-label={`Configure ${card.title}`}
                  className="mt-auto self-start min-h-[36px] -ml-2 px-2 rounded-lg text-xs font-semibold text-brand-600 hover:bg-brand-50 hover:text-brand-700 transition-colors"
                >
                  {isSaving(card.id) ? 'Saving...' : 'Configure'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </Card>

      {editorProps && editor?.id === 'xp' && (
        <XpMultipliersEditor {...editorProps} onSave={saveCard('XP settings saved')} />
      )}
      {editorProps && editor?.id === 'badges' && (
        <BadgeRulesEditor {...editorProps} onSave={saveCard('Badge rules saved')} />
      )}
      {editorProps && editor?.id === 'achievements' && (
        <AchievementConfigEditor {...editorProps} onSave={saveCard('Goal and prizes saved')} />
      )}
    </div>
  )
}
