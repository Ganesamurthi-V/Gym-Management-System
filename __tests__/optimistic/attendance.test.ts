import { describe, it, expect } from 'vitest'
import { addPresent, removePresent, isRepeat, resolveEntry, type Entry } from '@/app/owner/attendance/present'

describe('kiosk present count', () => {
  const server = { total: 4, ids: ['a'] }

  it('counts a check-in once, even when the refreshed server value already has it', () => {
    const next = addPresent(server, 'b')
    expect(next.total).toBe(5)
    expect(addPresent(next, 'b')).toEqual(next)
  })

  it('undo removes only that row, and only once', () => {
    const next = removePresent(addPresent(server, 'b'), 'b')
    expect(next).toEqual(server)
    expect(removePresent(next, 'b')).toEqual(server)
  })
})

describe('kiosk queue', () => {
  const entry = (id: number, key: string, card: string | null = null): Entry<string> => ({ id, key, label: key, card })

  it('ignores a number that has not been told its result', () => {
    expect(isRepeat([entry(1, 'm:12')], 'm:12')).toBe(true)
    expect(isRepeat([entry(1, 'm:9'), entry(2, 'm:12', 'done')], 'm:12')).toBe(true)
  })

  it('allows a number whose card is on screen, and other numbers', () => {
    expect(isRepeat([entry(1, 'm:12', 'done')], 'm:12')).toBe(false)
    expect(isRepeat([entry(1, 'm:12')], 'm:13')).toBe(false)
  })

  it('lets a number whose queued card is a failure be entered again', () => {
    const failed = (card: string) => card === 'error'
    expect(isRepeat([entry(1, 'm:9'), entry(2, 'm:12', 'error')], 'm:12', failed)).toBe(false)
    expect(isRepeat([entry(1, 'm:9'), entry(2, 'm:12', 'done')], 'm:12', failed)).toBe(true)
  })

  it('keeps submit order when a later answer arrives first', () => {
    const list = resolveEntry([entry(1, 'a'), entry(2, 'b')], 2, 'B')
    expect(list.map(e => [e.id, e.card])).toEqual([[1, null], [2, 'B']])
  })
})
