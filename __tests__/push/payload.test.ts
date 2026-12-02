import { describe, it, expect } from 'vitest'
import { buildPushPayload, sanitizePushUrl, PUSH_COPY } from '@/lib/push/payload'
import { PUSH_LIMITS } from '@/types/push'
import { DAILY_QUOTES } from '@/lib/member/daily-quote'

describe('buildPushPayload', () => {
  it('uses the gym name as title and defaults the tag to the kind', () => {
    const p = buildPushPayload('notice', { gymName: 'Iron Gym', body: 'Closed Sunday', url: '/m/notifications' })
    expect(p).toEqual({ title: 'Iron Gym', body: 'Closed Sunday', url: '/m/notifications', tag: 'notice' })
  })
  it('trims title and body with an ellipsis', () => {
    const p = buildPushPayload('notice', { gymName: 'G'.repeat(100), body: 'b'.repeat(300), url: '/m/home', tag: 't' })
    expect(p.title.length).toBe(PUSH_LIMITS.titleMax)
    expect(p.body.length).toBe(PUSH_LIMITS.bodyMax)
    expect(p.body.endsWith('…')).toBe(true)
    expect(p.tag).toBe('t')
  })
  it('does not add an ellipsis to text at the limit', () => {
    expect(buildPushPayload('notice', { gymName: 'G', body: 'x'.repeat(PUSH_LIMITS.bodyMax), url: '/m/home' }).body).not.toContain('…')
  })
})

describe('sanitizePushUrl', () => {
  it('keeps /m/ paths', () => expect(sanitizePushUrl('/m/progress/body?x=1')).toBe('/m/progress/body?x=1'))
  for (const u of ['https://evil.com/m/home', '//evil.com/m/x', '/owner/members', '/m', 'm/home', '/m/..\\evil', '/m/a\nb', ''])
    it(`replaces ${JSON.stringify(u)}`, () => expect(sanitizePushUrl(u)).toBe('/m/home'))
})

describe('emoji truncation', () => {
  it('never leaves half of a surrogate pair', () => {
    for (let pad = 0; pad < 3; pad++) {
      const long = 'x'.repeat(pad) + '💪'.repeat(200)
      const p = buildPushPayload('notice', { gymName: long, body: long, url: '/m/home' })
      for (const s of [p.title, p.body]) {
        expect(s).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
        expect(s.endsWith('…')).toBe(true)
      }
      expect(p.title.length).toBeLessThanOrEqual(PUSH_LIMITS.titleMax)
      expect(p.body.length).toBeLessThanOrEqual(PUSH_LIMITS.bodyMax)
    }
  })
})

describe('PUSH_COPY', () => {
  const rotating = [
    'motivation', 'eveningMotivation', 'weighIn', 'measurements', 'bodyNudge', 'goalDateNear',
    'goalReached', 'goalNudge', 'leaderboard', 'missYou', 'streakRisk',
  ] as const
  const variants = (k: (typeof rotating)[number]) => [...new Set(Array.from({ length: 12 }, (_, i) => PUSH_COPY[k](i)))]
  const all: string[] = [
    PUSH_COPY.renewalApproved, PUSH_COPY.renewalRejected, PUSH_COPY.dueApproved, PUSH_COPY.dueRejected,
    PUSH_COPY.expiring(1), PUSH_COPY.expiring(3), ...rotating.flatMap(variants),
  ]
  it('has one or two emojis, no money, weights or grace wording, and fits the body limit', () => {
    for (const s of all) {
      const n = s.match(/\p{Extended_Pictographic}/gu)?.length ?? 0
      expect(n, s).toBeGreaterThanOrEqual(1)
      expect(n, s).toBeLessThanOrEqual(2)
      expect(s).not.toMatch(/₹|\brs\b|\bkg\b|grace|overdue/i)
      expect(s.length).toBeLessThanOrEqual(PUSH_LIMITS.bodyMax)
    }
  })
  it('rotates enough variants', () => {
    expect(variants('motivation').length).toBeGreaterThanOrEqual(5)
    expect(variants('eveningMotivation').length).toBeGreaterThanOrEqual(5)
    for (const k of rotating) expect(variants(k).length, k).toBeGreaterThanOrEqual(3)
  })
  it('adds an emoji to the notice title and the quote, which stays within the limit', () => {
    expect(PUSH_COPY.notice('Holiday')).toBe('📢 Holiday')
    expect(PUSH_COPY.weeklyQuote('Keep going')).toBe('Keep going ✨')
    for (const q of DAILY_QUOTES) expect(PUSH_COPY.weeklyQuote(q).length).toBeLessThanOrEqual(PUSH_LIMITS.bodyMax)
  })
})
