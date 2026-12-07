import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/logger', () => ({ logger: { warn() {}, error() {}, info() {}, child() { return this } } }))

const m = vi.hoisted(() => ({
  runAfterApproval: vi.fn(async () => {}),
  capturePayment: vi.fn(),
  fetchPayment: vi.fn(),
  rpc: vi.fn(),
  attempt: null as Record<string, unknown> | null,
  after: vi.fn(),
}))

vi.mock('next/server', () => ({ after: m.after }))
vi.mock('@/lib/renewal/afterApproval', () => ({ runAfterApproval: m.runAfterApproval }))
vi.mock('@/lib/razorpay/api', () => ({
  capturePayment: m.capturePayment,
  fetchPayment: m.fetchPayment,
  RazorpayApiError: class extends Error { constructor(msg: string, public status: number) { super(msg) } },
}))
vi.mock('@/lib/razorpay/tokens', () => ({
  getGymAccessToken: vi.fn(async () => ({ accessToken: 'tok', publicToken: 'pub', accountId: 'acc_1' })),
  supabaseTokenStore: vi.fn(() => ({})),
}))

import { confirmRazorpayPayment } from '@/lib/razorpay/confirm'
import type { SupabaseClient } from '@supabase/supabase-js'

const chain = (result: unknown) => {
  const c: Record<string, unknown> = {}
  for (const k of ['select', 'eq']) c[k] = () => c
  c.maybeSingle = async () => result
  return c
}
const admin = {
  rpc: (...a: unknown[]) => m.rpc(...a),
  from: (t: string) => chain(t === 'gyms' ? { data: { name: 'Iron Gym' }, error: null } : { data: m.attempt, error: null }),
} as unknown as SupabaseClient

const applied = {
  result: 'applied', attemptId: 'att-1', gymId: 'gym-1', memberId: 'mem-1', kind: 'renewal', planName: 'Monthly',
  duration: 'monthly', membershipId: 'ms-1', duePaymentId: null, startDate: '2026-12-03', endDate: '2027-01-03',
  previousEndDate: '2026-11-30', collected: 999, excess: 0, reviewReason: null, manualPending: false,
}
const captured = { id: 'pay_1', order_id: 'order_1', amount: 99900, currency: 'INR', status: 'captured', method: 'upi' }

beforeEach(() => {
  vi.clearAllMocks()
  m.attempt = null
})

describe('confirmRazorpayPayment', () => {
  it('runs the side effects once, however many times the same payment is confirmed', async () => {
    m.rpc
      .mockResolvedValueOnce({ data: applied, error: null })
      .mockResolvedValue({ data: { result: 'already_applied', attemptId: 'att-1', kind: 'renewal', endDate: '2027-01-03', collected: 999 }, error: null })

    const results = []
    for (let i = 0; i < 3; i++) results.push(await confirmRazorpayPayment(admin, captured, 'acc_1'))

    expect(results.map(r => r.result)).toEqual(['applied', 'already_applied', 'already_applied'])
    expect(m.runAfterApproval).toHaveBeenCalledTimes(1)
    expect(m.runAfterApproval).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'renewal', gymId: 'gym-1', memberId: 'mem-1', gymName: 'Iron Gym', plan: 'monthly',
      endDate: '2027-01-03', previousEndDate: '2026-11-30', pushRef: 'rzp-att-1-approved',
    }))
    expect(m.rpc).toHaveBeenCalledWith('apply_razorpay_payment', {
      p_order_id: 'order_1', p_payment_id: 'pay_1', p_account_id: 'acc_1', p_amount_paise: 99900,
      p_currency: 'INR', p_method: 'upi', p_refunded_paise: 0,
    })
  })

  it('defers the side effects past the response when asked (the webhook 5 s limit)', async () => {
    m.rpc.mockResolvedValueOnce({ data: applied, error: null })
    const res = await confirmRazorpayPayment(admin, captured, 'acc_1', undefined, { deferEffects: true })
    expect(res.result).toBe('applied')
    expect(m.runAfterApproval).not.toHaveBeenCalled()
    expect(m.after).toHaveBeenCalledTimes(1)
    await m.after.mock.calls[0][0]()
    expect(m.runAfterApproval).toHaveBeenCalledTimes(1)
  })

  it('never runs effects for needs_review or a second payment', async () => {
    m.rpc.mockResolvedValueOnce({ data: { result: 'needs_review', attemptId: 'a', kind: 'due' }, error: null })
    m.rpc.mockResolvedValueOnce({ data: { result: 'second_payment', attemptId: 'a', kind: 'due', endDate: null, collected: 10 }, error: null })
    await confirmRazorpayPayment(admin, captured, 'acc_1')
    await confirmRazorpayPayment(admin, captured, 'acc_1')
    expect(m.runAfterApproval).not.toHaveBeenCalled()
  })

  it('does not apply a payment that is not captured', async () => {
    const res = await confirmRazorpayPayment(admin, { ...captured, status: 'failed' }, 'acc_1')
    expect(res.result).toBe('not_captured')
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('captures an authorized payment only when it matches an open attempt', async () => {
    m.attempt = { id: 'att-1', gym_id: 'gym-1', status: 'created', amount_paise: 99900, razorpay_account_id: 'acc_1' }
    m.capturePayment.mockResolvedValue(captured)
    m.rpc.mockResolvedValue({ data: applied, error: null })
    await confirmRazorpayPayment(admin, { ...captured, status: 'authorized' }, 'acc_1')
    expect(m.capturePayment).toHaveBeenCalledWith('tok', 'pay_1', 99900)
    expect(m.rpc).toHaveBeenCalledTimes(1)
  })

  it('leaves an authorized payment uncaptured on a wrong amount, account or a finished attempt', async () => {
    for (const [attempt, account] of [
      [{ status: 'created', amount_paise: 50000, razorpay_account_id: 'acc_1' }, 'acc_1'],
      [{ status: 'created', amount_paise: 99900, razorpay_account_id: 'acc_1' }, 'acc_other'],
      [{ status: 'applied', amount_paise: 99900, razorpay_account_id: 'acc_1' }, 'acc_1'],
    ] as const) {
      m.attempt = { id: 'att-1', gym_id: 'gym-1', ...attempt }
      const res = await confirmRazorpayPayment(admin, { ...captured, status: 'authorized' }, account)
      expect(res.result).toBe('not_captured')
    }
    expect(m.capturePayment).not.toHaveBeenCalled()
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('throws when the apply call fails, so a webhook gets a retry', async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: 'deadlock' } })
    await expect(confirmRazorpayPayment(admin, captured, 'acc_1')).rejects.toThrow(/apply_razorpay_payment failed/)
  })
})
