import { afterEach, describe, expect, it, vi } from 'vitest'
import { addRemoved, parseRemoved, readRemoved, writeRemoved } from '@/lib/member/notificationSeen'

afterEach(() => { vi.unstubAllGlobals() })

describe('removed notifications', () => {
  it('reads only a list of ids', () => {
    expect(parseRemoved('["a","b"]')).toEqual(['a', 'b'])
    expect(parseRemoved('[1,"a",null]')).toEqual(['a'])
    for (const raw of [null, '', 'not json', '{"a":1}']) expect(parseRemoved(raw)).toEqual([])
  })

  it('adds without repeats and keeps the newest 100', () => {
    expect(addRemoved(['a'], ['a', 'b'])).toEqual(['a', 'b'])
    const many = Array.from({ length: 100 }, (_, i) => `n${i}`)
    const out = addRemoved(many, ['new'])
    expect(out).toHaveLength(100)
    expect(out[0]).toBe('n1')
    expect(out[99]).toBe('new')
  })

  it('round trips through storage', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
    writeRemoved(['a'])
    expect(store.get('gf-notif-removed')).toBe('["a"]')
    expect(readRemoved()).toEqual(['a'])
  })

  it('does nothing harmful when storage is blocked', () => {
    const blocked = () => { throw new Error('blocked') }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
    expect(readRemoved()).toEqual([])
    expect(() => writeRemoved(['a'])).not.toThrow()
  })
})
