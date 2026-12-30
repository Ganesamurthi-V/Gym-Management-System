import { describe, expect, it } from 'vitest'
import { draftProgress, nextOpenExercise, parseDraft, resumedLog, switchExercise, undoLastSet, type SessionDraft } from '@/app/m/workout/sessionDraft'

const set = (completed: boolean) => ({ planned: { reps: '10' }, completed, completedAt: null, actualWeight: '40' })
const draft = (over: Partial<SessionDraft> = {}): SessionDraft => ({
  clientId: 'c1', programName: 'Push', dayLabel: 'Mon', startedAt: '2026-12-26T04:00:00.000Z', savedAt: 5000, elapsedMs: 1000, exIdx: 0, setIdx: 1,
  log: [{ exercise: { id: 'a', name: 'Bench', target: '', type: '', notes: '', sets: [] }, sets: [set(true), set(false)], startedAt: 1, finishedAt: null }],
  ...over,
})

describe('parseDraft', () => {
  it('gives back what was stored', () => {
    expect(parseDraft(JSON.stringify(draft()))).toEqual(draft())
    expect(draftProgress(draft())).toEqual({ done: 1, total: 2 })
  })
  it.each([
    ['nothing stored', null], ['damaged text', '{broken'], ['another shape', '{"log":5}'], ['an array', '[]'],
    ['a position past the end', JSON.stringify(draft({ setIdx: 9 }))], ['a set already done', JSON.stringify(draft({ setIdx: 0 }))],
    ['no id', JSON.stringify(draft({ clientId: '' }))],
  ])('ignores %s', (_n, raw) => expect(parseDraft(raw)).toBeNull())
})

describe('resumedLog', () => {
  it('does not count the time away in the exercise that was open, and leaves the finished ones alone', () => {
    const [ex] = draft().log
    const d = draft({ exIdx: 1, log: [{ ...ex, startedAt: 1000, finishedAt: 3000 }, { ...ex, startedAt: 4000 }] })
    const log = resumedLog(d, 5000 + 3 * 3600_000)
    expect(log[0]).toEqual(d.log[0])
    expect(5000 + 3 * 3600_000 - log[1].startedAt!).toBe(1000)
  })
})

describe('moving between exercises', () => {
  const ex = (...done: (number | null)[]): SessionDraft['log'][number] => ({
    exercise: draft().log[0].exercise,
    sets: done.map((at) => ({ ...set(at != null), completedAt: at })),
    startedAt: 100, finishedAt: null,
  })

  it('goes to the next exercise with a set to do, then back to one skipped', () => {
    const log = [ex(null), ex(10), ex(null)]
    expect(nextOpenExercise(log, 0)).toBe(2)
    expect(nextOpenExercise(log, 2)).toBe(0)
    expect(nextOpenExercise([ex(10), ex(null)], 1)).toBe(-1)
  })

  it('leaves the time spent elsewhere out of a part done exercise', () => {
    const away = switchExercise([ex(200, null), ex(null)], 0, 1, 300)
    const back = switchExercise(away, 1, 0, 1300)
    expect(back[0].startedAt).toBe(1100)
    expect(back[1].startedAt).toBeNull()
  })

  it('takes back the set completed last, wherever it was', () => {
    const log = [{ ...ex(200, 500), finishedAt: 500 }, ex(300, null)]
    const undone = undoLastSet(log, 1, 900)!
    expect([undone.exIdx, undone.setIdx]).toEqual([0, 1])
    expect(undone.log[0].sets[1]).toMatchObject({ completed: false, completedAt: null })
    expect(undone.log[0]).toMatchObject({ startedAt: 500, finishedAt: null })
    expect(undoLastSet([ex(null)], 0, 900)).toBeNull()
  })
})
