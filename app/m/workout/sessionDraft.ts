/**
 * The workout a member is in the middle of, kept on the phone so a refresh, a closed app or Exit does not
 * lose the sets already done. One per member: a shared phone never offers one member's workout to another.
 * It is removed once the finished workout is in the outbox, which has its own copy.
 */
import type { SessionExercise } from './WorkoutSession'

export interface SessionDraft {
  clientId: string
  programName: string
  dayLabel: string
  startedAt: string
  savedAt: number
  elapsedMs: number
  exIdx: number
  setIdx: number
  log: {
    exercise: SessionExercise
    /** `actualReps` is set once the member does a set or changes its reps; older drafts have none. */
    sets: { planned: SessionExercise['sets'][number]; completed: boolean; completedAt: number | null; actualWeight: string; actualReps?: number }[]
    startedAt: number | null
    finishedAt: number | null
    /** When the member moved to another exercise, leaving this one part done. */
    leftAt?: number | null
  }[]
}

const PREFIX = 'gf-workout-in-progress:'

/** Anything that does not point at a real, unfinished set (damaged or older data) is ignored. */
export function parseDraft(raw: string | null): SessionDraft | null {
  try {
    const d = JSON.parse(raw ?? 'null') as SessionDraft | null
    const set = d?.log?.[d.exIdx]?.sets?.[d.setIdx]
    const whole = d?.log.every((ex) => typeof ex.exercise?.name === 'string' && Array.isArray(ex.sets) && ex.sets.length > 0)
    return d && d.clientId && d.startedAt && d.savedAt && set && !set.completed && whole ? d : null
  } catch {
    return null
  }
}

export function readDraft(memberId: string): SessionDraft | null {
  try { return parseDraft(localStorage.getItem(PREFIX + memberId)) } catch { return null }
}

export function writeDraft(memberId: string, draft: SessionDraft): void {
  try { localStorage.setItem(PREFIX + memberId, JSON.stringify(draft)) } catch { /* storage full or blocked: as before, it lives on this screen only */ }
}

export function clearDraft(memberId: string): void {
  try { localStorage.removeItem(PREFIX + memberId) } catch { /* nothing was stored */ }
}

/** The log to carry on with: the exercise that was open does not count the time away as training. */
export function resumedLog(d: SessionDraft, now: number): SessionDraft['log'] {
  return d.log.map((ex, i) => (i === d.exIdx && ex.startedAt ? { ...ex, startedAt: ex.startedAt + (now - d.savedAt) } : ex))
}

export const draftProgress = (d: SessionDraft) => {
  const sets = d.log.flatMap((ex) => ex.sets)
  return { done: sets.filter((s) => s.completed).length, total: sets.length }
}

type Log = SessionDraft['log']

/** The next exercise with a set still to do: later ones first, then ones skipped earlier. -1 when none. */
export function nextOpenExercise(log: Log, from: number): number {
  const open = (i: number) => i !== from && log[i].sets.some((s) => !s.completed)
  const later = log.findIndex((_, i) => i > from && open(i))
  return later >= 0 ? later : log.findIndex((_, i) => open(i))
}

/** Move between exercises without counting the time spent elsewhere in either one. */
export function switchExercise(log: Log, from: number, to: number, now: number): Log {
  if (from === to) return log
  return log.map((ex, i) => {
    if (i === from && !ex.finishedAt) {
      // Nothing done here yet: its clock starts when the member comes back.
      return ex.sets.some((s) => s.completed) ? { ...ex, leftAt: now } : { ...ex, startedAt: null }
    }
    if (i === to && ex.leftAt && ex.startedAt) return { ...ex, startedAt: ex.startedAt + (now - ex.leftAt), leftAt: null }
    return ex
  })
}

/** Take back the set completed last and go back to it. null when no set is done. */
export function undoLastSet(log: Log, from: number, now: number): { log: Log; exIdx: number; setIdx: number } | null {
  let exIdx = -1
  let setIdx = -1
  let latest = 0
  log.forEach((ex, i) => ex.sets.forEach((s, j) => {
    if (s.completed && (s.completedAt ?? 0) >= latest) { latest = s.completedAt ?? 0; exIdx = i; setIdx = j }
  }))
  if (exIdx < 0) return null
  const undone = log.map((ex, i) => i !== exIdx ? ex : {
    ...ex,
    sets: ex.sets.map((s, j) => (j === setIdx ? { ...s, completed: false, completedAt: null } : s)),
    finishedAt: null,
    leftAt: i === from ? null : ex.finishedAt ?? ex.leftAt,
  })
  return { log: switchExercise(undone, from, exIdx, now), exIdx, setIdx }
}
