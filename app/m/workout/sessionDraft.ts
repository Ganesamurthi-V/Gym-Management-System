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
    sets: { planned: SessionExercise['sets'][number]; completed: boolean; completedAt: number | null; actualWeight: string }[]
    startedAt: number | null
    finishedAt: number | null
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
