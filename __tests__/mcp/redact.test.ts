import { describe, expect, it } from 'vitest'
import { redactMember, statusFor, daysBetween } from '@/lib/mcp/redact'

const row = {
  id: 'abc', member_number: 12, name: 'Akhil P', pending_amount: 500,
  phone: '9876543210', email: 'a@b.com', area: 'Velachery', auth_user_id: 'u', photo_url: 'x.png', medical_notes: 'asthma',
  memberships: [{ plan: 'monthly', start_date: '2026-12-01', end_date: '2026-12-31', amount: 1000 }],
}

describe('redactMember', () => {
  it('keeps only the allowlisted fields and drops contact and internal data', () => {
    const out = redactMember(row, '2026-12-06')
    const json = JSON.stringify(out)
    for (const leaked of ['9876543210', 'a@b.com', 'Velachery', 'asthma', 'x.png', 'auth_user_id', 'phone', 'email']) {
      expect(json).not.toContain(leaked)
    }
    expect(out).toMatchObject({ member_id: 'GF0012', name: 'Akhil P', plan: 'monthly', status: 'active', days_remaining: 25 })
    expect(out.pending_dues.amount).toBe(500)
    expect(out).not.toHaveProperty('id')
  })
  it('treats a member with no plan as expired', () => {
    expect(redactMember({ member_number: 1, name: 'x', memberships: [] }, '2026-12-06').status).toBe('expired')
  })
})

describe('latest plan', () => {
  // PostgREST ignored the embed order when the same table was embedded twice, so a renewed
  // member's years-old plan came first and "who is expiring" answered "nobody".
  it('picks the latest end date whatever order the rows arrive in', () => {
    const out = redactMember({
      member_number: 1, name: 'x',
      memberships: [{ plan: 'quarterly', end_date: '2022-03-13' }, { plan: 'monthly', end_date: '2026-12-08' }],
    }, '2026-12-07')
    expect(out).toMatchObject({ plan: 'monthly', end_date: '2026-12-08', status: 'expiring' })
  })
})

describe('statusFor', () => {
  it('uses the dashboard thresholds', () => {
    expect(statusFor('2026-12-05', '2026-12-06')).toBe('expired')
    expect(statusFor('2026-12-06', '2026-12-06')).toBe('expiring')
    expect(statusFor('2026-12-13', '2026-12-06')).toBe('expiring')
    expect(statusFor('2026-12-14', '2026-12-06')).toBe('active')
    expect(daysBetween('2026-12-06', '2026-12-13')).toBe(7)
  })
})
