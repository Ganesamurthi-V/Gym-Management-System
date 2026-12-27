'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'react-hot-toast'
import { Gift, Plus } from 'lucide-react'
import { api, GymFlowAPIError } from '@/lib/api/client'
import { EVENT_LIMITS } from '@/lib/gamification/constants'
import {
  dateRangeText,
  eventStatus,
  formatEventDate,
  goalSentence,
  rewardSentence,
  type EventStatus,
} from '@/lib/gamification/eventCopy'
import { istDateOf, istToday } from '@/lib/gamification/periods'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { isTempId, tempId } from '@/lib/optimistic/core'
import { whenReachable } from '@/lib/optimistic/errors'
import { useGymEvents, type OwnerEvent } from '../hooks/useGymEvents'
import {
  deleteEvent,
  giveReward,
  patchEvent,
  removeEvent,
  upsertEvent,
  type Completion,
  type EventRow,
  type EventsData,
} from '../utils/optimistic'
import type { GymEvent } from '@/lib/gamification/events'
import EventEditor, { friendlyError, type EventForm, type EventSubmission } from './EventEditor'
import Modal, { PrimaryButton, SecondaryButton } from './Modal'
import { Badge, Card, EmptyState, SectionHeader, type BadgeTone } from './ui'

const STATUS: Record<EventStatus, { label: string; tone: BadgeTone }> = {
  upcoming: { label: 'Upcoming', tone: 'blue' },
  running: { label: 'Running', tone: 'green' },
  ended: { label: 'Ended', tone: 'slate' },
  paused: { label: 'Paused', tone: 'amber' },
}

type Mutate = ReturnType<typeof useOptimistic<EventsData>>['mutate']
type Update = ReturnType<typeof useGymEvents>['update']

export default function GamificationEvents() {
  const { events: serverEvents, completions, error, reload, update } = useGymEvents()
  const base = useMemo<EventsData>(() => ({ events: serverEvents ?? [], completions }), [serverEvents, completions])
  const { value, mutate, isPending, anyPending } = useOptimistic(base, 'gym-events')
  const events = serverEvents === null ? null : value.events

  // These are fetched by this card, so the route refresh does not reload them.
  const wasPending = useRef(false)
  useEffect(() => {
    if (wasPending.current && !anyPending) void reload()
    wasPending.current = anyPending
  }, [anyPending, reload])

  // Computed after mount: the server's clock/timezone must not decide a status.
  const [today, setToday] = useState<string | null>(null)
  useEffect(() => setToday(istToday()), [])

  const [editing, setEditing] = useState<{ event?: OwnerEvent; draft?: EventForm; error?: string; newId?: string } | null>(null)
  const [viewing, setViewing] = useState<OwnerEvent | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  function saveEvent(target: OwnerEvent | undefined, { form, data, changes }: EventSubmission) {
    // Kept with the draft, so trying again after a lost reply cannot create the event twice.
    const newId = editing?.newId ?? crypto.randomUUID()
    setEditing(null)
    const id = target?.id ?? tempId()
    const now = new Date().toISOString()
    const row: EventRow = {
      ...data,
      id,
      createdAt: now,
      updatedAt: now,
      completionCount: 0,
      pendingRewardCount: 0,
      saving: true,
    }
    let stored: (d: EventsData) => EventsData = d => d
    void mutate({
      key: `event:${id}`,
      apply: d => (target ? patchEvent(d, id, { ...changes, saving: true }) : upsertEvent(removeEvent(d, newId), row)),
      commit: async () => {
        const res = target
          ? await api.patch<{ data: { event: GymEvent; newCompletions: number } }>(`/api/gamification/events/${id}`, changes)
          : await api.post<{ data: { event: GymEvent; newCompletions: number } }>('/api/gamification/events', { ...data, newId })
        const { event, newCompletions } = res.data
        stored = d =>
          target
            ? patchEvent(d, id, { ...event, saving: false })
            : upsertEvent(removeEvent(removeEvent(d, id), newId), {
                ...event,
                completionCount: newCompletions,
                pendingRewardCount: event.rewardText ? newCompletions : 0,
              })
        update(stored)
        return newCompletions
      },
      confirm: () => stored,
      onSuccess: newCompletions => {
        toast.success(target ? 'Event saved' : 'Event created')
        if (newCompletions > 0) {
          toast(`${newCompletions} ${newCompletions === 1 ? 'member has' : 'members have'} already completed it`)
        }
      },
      onRollback: err => {
        void whenReachable(err).then(reload)
        // Do not put the form on top of something else the owner has opened since.
        if (!alive.current || document.querySelector('[role="dialog"]')) return false
        setEditing({ event: target, draft: form, error: friendlyError(err), newId })
        return true
      },
    })
  }

  const activeCount = events?.filter(e => e.isActive).length ?? 0
  const atLimit = activeCount >= EVENT_LIMITS.maxActiveEvents

  const createButton = (
    <PrimaryButton onClick={() => setEditing({})} disabled={atLimit}>
      <Plus className="w-4 h-4 mr-1" aria-hidden="true" />
      Create event
    </PrimaryButton>
  )

  return (
    <Card>
      <SectionHeader
        title="Events"
        description="Challenges with a reward, like 'Check in 7 days this month and win a protein shaker'."
        action={events && events.length > 0 ? createButton : undefined}
      />

      {atLimit && (
        <p className="text-xs text-amber-700 mb-3">
          You have {EVENT_LIMITS.maxActiveEvents} active events, the most allowed. Pause or delete one to add another.
        </p>
      )}

      {events === null && !error && <p className="text-sm text-slate-500 py-6 text-center">Loading events...</p>}

      {events === null && error && (
        <div className="py-6 text-center">
          <p className="text-sm text-slate-500 mb-3">We could not load your events.</p>
          <SecondaryButton onClick={() => void reload()}>Try again</SecondaryButton>
        </div>
      )}

      {events && events.length === 0 && (
        <div className="flex flex-col items-center">
          <EmptyState
            icon={<Gift className="w-5 h-5" />}
            title="No events yet"
            message="Set a goal and a reward, for example: members who check in on 7 days this month get 200 XP and a protein shaker."
          />
          {createButton}
        </div>
      )}

      {events && events.length > 0 && today && (
        <ul className="space-y-3">
          {events.map(ev => {
            const status = STATUS[eventStatus(ev, today)]
            const creating = isTempId(ev.id)
            return (
              <li key={ev.id} aria-busy={ev.saving || undefined}>
                <button
                  type="button"
                  onClick={() => setViewing(ev)}
                  disabled={creating}
                  className={`w-full text-left p-4 bg-surface-secondary rounded-xl border border-surface-border hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${creating ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-bold text-slate-900 min-w-0 break-words">{ev.title}</p>
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </div>
                  <p className="text-sm text-slate-700 mt-1">{goalSentence(ev)}</p>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {dateRangeText(ev.startDate, ev.endDate, today)}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Reward: <span className="font-semibold text-slate-700">{rewardSentence(ev)}</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    {ev.saving && <span className="text-xs font-semibold text-slate-500">Saving...</span>}
                    <span className="text-xs font-semibold text-slate-600 tabular-nums">
                      {ev.completionCount} completed
                    </span>
                    {ev.pendingRewardCount > 0 && (
                      <Badge tone="amber">
                        {ev.pendingRewardCount} {ev.pendingRewardCount === 1 ? 'reward' : 'rewards'} to hand over
                      </Badge>
                    )}
                  </div>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {editing && (
        <EventEditor
          event={editing.event}
          draft={editing.draft}
          error={editing.error}
          onClose={() => setEditing(null)}
          onSubmit={submission => saveEvent(editing.event, submission)}
        />
      )}
      {viewing && (
        <EventDetail
          // Always show the freshest copy of the event from the reloaded list.
          event={events?.find(e => e.id === viewing.id) ?? viewing}
          completions={value.completions[viewing.id] ?? null}
          mutate={mutate}
          update={update}
          reload={reload}
          busy={isPending(`event:${viewing.id}`)}
          today={today ?? istToday()}
          onClose={() => setViewing(null)}
          onEdit={ev => {
            setViewing(null)
            setEditing({ event: ev })
          }}
        />
      )}
    </Card>
  )
}

function EventDetail({
  event,
  completions,
  mutate,
  update,
  reload,
  busy,
  today,
  onClose,
  onEdit,
}: {
  event: OwnerEvent
  completions: Completion[] | null
  mutate: Mutate
  update: Update
  reload: () => Promise<void>
  /** A change to this event is still being saved. */
  busy: boolean
  today: string
  onClose: () => void
  onEdit: (e: OwnerEvent) => void
}) {
  const [loadError, setLoadError] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await api.get<{ data: { completions: Completion[] } }>(`/api/gamification/events/${event.id}`)
      update(d => ({ ...d, completions: { ...d.completions, [event.id]: res.data.completions } }))
      setLoadError(false)
    } catch {
      setLoadError(true)
    }
  }, [event.id, update])
  useEffect(() => {
    void load()
  }, [load])

  const rollback = (err: unknown) => {
    void whenReachable(err).then(reload)
  }

  const give = (memberId: string) => {
    const tappedAt = new Date().toISOString()
    let givenAt = tappedAt
    void mutate({
      key: `give:${event.id}:${memberId}`,
      apply: d => giveReward(d, event.id, memberId, tappedAt, true),
      commit: async () => {
        const res = await api.post<{ data: { rewardGivenAt: string | null } }>(
          `/api/gamification/events/${event.id}/give`,
          { memberId },
        )
        givenAt = res.data.rewardGivenAt ?? tappedAt
        update(d => giveReward(d, event.id, memberId, givenAt))
      },
      confirm: () => d => giveReward(d, event.id, memberId, givenAt),
      onSuccess: () => toast.success('Marked as given'),
      onRollback: rollback,
    })
  }

  const togglePause = () => {
    const isActive = !event.isActive
    void mutate({
      key: `event:${event.id}`,
      apply: d => patchEvent(d, event.id, { isActive, saving: true }),
      commit: async () => {
        await api.patch(`/api/gamification/events/${event.id}`, { isActive })
        update(d => patchEvent(d, event.id, { isActive }))
      },
      confirm: () => d => patchEvent(d, event.id, { isActive, saving: false }),
      onSuccess: () => toast.success(isActive ? 'Event resumed' : 'Event paused'),
      onRollback: rollback,
    })
  }

  const remove = () => {
    // A guess from the count on screen; the server has the last word in `confirm`.
    const expected = event.completionCount > 0 ? 'deactivated' : 'deleted'
    let mode: 'deleted' | 'deactivated' = expected
    onClose()
    void mutate({
      key: `event:${event.id}`,
      apply: d =>
        expected === 'deleted' ? removeEvent(d, event.id) : patchEvent(d, event.id, { isActive: false, saving: true }),
      commit: async () => {
        const res = await api.delete<{ data: { mode: 'deleted' | 'deactivated' } }>(`/api/gamification/events/${event.id}`)
        mode = res.data.mode
        update(d => deleteEvent(d, event.id, mode))
      },
      confirm: () => d => deleteEvent(d, event.id, mode),
      onSuccess: () =>
        toast.success(
          mode === 'deactivated'
            ? 'Members already completed this event, so it was paused instead of deleted. Their rewards are kept.'
            : 'Event deleted',
          { duration: 6000 },
        ),
      onRollback: rollback,
    })
  }

  const status = STATUS[eventStatus(event, today)]
  const dateOf = (iso: string) => formatEventDate(istDateOf(iso), today)

  return (
    <Modal
      title={event.title}
      description={goalSentence(event)}
      onClose={onClose}
      footer={
        confirmDelete ? (
          <>
            <SecondaryButton onClick={() => setConfirmDelete(false)}>
              Keep event
            </SecondaryButton>
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              className="inline-flex items-center justify-center min-h-[40px] px-4 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 disabled:opacity-60"
            >
              Yes, delete
            </button>
          </>
        ) : (
          <>
            <SecondaryButton onClick={() => setConfirmDelete(true)} disabled={busy}>
              Delete
            </SecondaryButton>
            <SecondaryButton onClick={togglePause} disabled={busy || status.label === 'Ended'} aria-busy={busy}>
              {event.isActive ? 'Pause' : 'Resume'}
            </SecondaryButton>
            <PrimaryButton onClick={() => onEdit(event)} disabled={busy}>
              Edit
            </PrimaryButton>
          </>
        )
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={status.tone}>{status.label}</Badge>
          <span className="text-xs text-slate-500 tabular-nums">{dateRangeText(event.startDate, event.endDate, today)}</span>
        </div>
        <p className="text-sm text-slate-700">
          Reward: <span className="font-semibold">{rewardSentence(event)}</span>
        </p>

        {confirmDelete && (
          <p role="alert" className="text-sm rounded-xl bg-red-50 text-red-700 p-3">
            Delete this event? If members have already completed it, it will only be paused so their rewards are kept.
          </p>
        )}

        <div>
          <h4 className="text-sm font-bold text-slate-900 mb-2">
            Completed by <span className="tabular-nums">{completions?.length ?? event.completionCount}</span>
          </h4>
          {loadError && (
            <div className="text-center py-3">
              <p className="text-sm text-slate-500 mb-2">We could not load the list.</p>
              <SecondaryButton onClick={() => void load()}>Try again</SecondaryButton>
            </div>
          )}
          {!loadError && completions === null && <p className="text-sm text-slate-500">Loading...</p>}
          {completions && completions.length === 0 && (
            <p className="text-sm text-slate-500">Nobody has completed this event yet.</p>
          )}
          {completions && completions.length > 0 && (
            <ul className="divide-y divide-surface-border">
              {completions.map(c => (
                <li key={c.memberId} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{c.memberName}</p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      Completed {dateOf(c.completedAt)}
                      {c.xpAwarded > 0 ? ` - ${c.xpAwarded.toLocaleString('en-IN')} XP added` : ''}
                    </p>
                    {c.rewardText && <p className="text-xs text-slate-600 mt-0.5">{c.rewardText}</p>}
                  </div>
                  {c.rewardText &&
                    (c.rewardGivenAt ? (
                      <span className="text-xs font-semibold text-emerald-700 text-right tabular-nums" aria-busy={c.saving || undefined}>
                        Given on {dateOf(c.rewardGivenAt)}
                        {c.saving && <span className="block text-slate-500">Saving...</span>}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => give(c.memberId)}
                        aria-label={`Mark ${c.rewardText} as given to ${c.memberName}`}
                        className="flex-shrink-0 min-h-[40px] px-3 rounded-xl bg-brand-500 text-white text-xs font-semibold hover:bg-brand-600 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:opacity-60"
                      >
                        Mark as given
                      </button>
                    ))}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  )
}
