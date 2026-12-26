import { describe, expect, it } from 'vitest'
import { draftProgress, parseDraft, type SessionDraft } from '@/app/m/workout/sessionDraft'

const set = (completed: boolean) => ({ planned: { reps: '10' }, completed, completedAt: null, actualWeight: '40' })
const draft = (over: Partial<SessionDraft> = {}): SessionDraft => ({
  clientId: 'c1', programName: 'Push', dayLabel: 'Mon', startedAt: '2026-12-26T04:00:00.000Z', elapsedMs: 1000, exIdx: 0, setIdx: 1,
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
