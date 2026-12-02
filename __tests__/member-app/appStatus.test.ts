import { describe, expect, it } from 'vitest'
import type { MemberPortalRow } from '@/types/member-app'
import {
  APP_USE_LABEL, appUseStatus, duplicatePhones, lastOpenedText, summarise,
} from '@/features/member-app/utils/appStatus'

function row(overrides: Partial<MemberPortalRow> = {}): MemberPortalRow {
  return {
    memberId: 'm1',
    memberName: 'Akhil',
    memberNumber: 1,
    phone: '9876543210',
    portalStatus: 'enabled',
    invitationStatus: 'not_sent',
    activatedOn: null,
    lastLogin: null,
    ...overrides,
  }
}

describe('appUseStatus', () => {
  it('is blocked when suspended, even if activated', () => {
    expect(appUseStatus(row({ suspended: true, invitationStatus: 'activated' }))).toBe('blocked')
  })
  it('is blocked when the portal is disabled', () => {
    expect(appUseStatus(row({ portalStatus: 'disabled', invitationStatus: 'activated' }))).toBe('blocked')
  })
  it('is using when activated', () => {
    expect(appUseStatus(row({ invitationStatus: 'activated' }))).toBe('using')
  })
  it.each(['pending', 'delivered', 'expired'] as const)('is invited when %s', status => {
    expect(appUseStatus(row({ invitationStatus: status }))).toBe('invited')
  })
  it('is not_invited when no invite was sent', () => {
    expect(appUseStatus(row({ portalStatus: 'not_invited' }))).toBe('not_invited')
  })
  it('has a label for every status', () => {
    expect(APP_USE_LABEL.invited).toBe('Invited, not joined')
  })
})

describe('lastOpenedText', () => {
  // 2026-12-02 00:45 IST == 2026-12-01 19:15 UTC: the UTC day is still "yesterday".
  const now = new Date('2026-12-01T19:15:00Z')

  it('says Never for null', () => {
    expect(lastOpenedText(null, now)).toBe('Never')
  })
  it('uses the IST day: 00:30 IST today is Today', () => {
    expect(lastOpenedText('2026-12-01T19:00:00Z', now)).toBe('Today')
  })
  it('uses the IST day: 23:30 IST yesterday is Yesterday', () => {
    expect(lastOpenedText('2026-12-01T18:00:00Z', now)).toBe('Yesterday')
  })
  it('counts days ago under 30', () => {
    expect(lastOpenedText('2026-11-22T06:00:00Z', now)).toBe('10 days ago')
  })
  it('shows a short date from 30 days', () => {
    expect(lastOpenedText('2026-10-12T06:00:00Z', now)).toBe('12 Oct')
  })
})

describe('duplicatePhones', () => {
  it('returns trimmed phones used by more than one row, ignoring blanks', () => {
    const dupes = duplicatePhones([
      row({ phone: '111' }), row({ phone: ' 111 ' }), row({ phone: '222' }), row({ phone: '' }), row({ phone: '  ' }),
    ])
    expect([...dupes]).toEqual(['111'])
  })
})

describe('summarise', () => {
  it('counts each status and weekly opens', () => {
    const now = new Date('2026-12-02T06:00:00Z')
    const s = summarise([
      row({ invitationStatus: 'activated', lastLogin: '2026-12-01T06:00:00Z' }),
      row({ invitationStatus: 'activated', lastLogin: '2026-11-20T06:00:00Z' }),
      row({ invitationStatus: 'pending' }),
      row(),
      row({ suspended: true, lastLogin: '2026-11-30T06:00:00Z' }),
    ], now)
    expect(s).toEqual({ total: 5, using: 2, invited: 1, notInvited: 1, blocked: 1, usedThisWeek: 2 })
  })
})
