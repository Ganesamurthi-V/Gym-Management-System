import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { createHmac } from 'node:crypto'

vi.mock('server-only', () => ({}))

const m = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  allowed: true,
  enabled: true,
  configured: true,
  access: { state: 'ok', data: { member: { id: 'mem-1', gym_id: 'gym-1' } } } as Record<string, unknown>,
  rpc: vi.fn(),
  adminRpc: vi.fn(),
  attemptRead: vi.fn(),
  createOrder: vi.fn(),
  fetchOrderPayments: vi.fn(),
  confirm: vi.fn(),
  update: vi.fn(),
}))

const chain = () => {
  const c: Record<string, unknown> = {}
  for (const k of ['select', 'eq', 'neq']) c[k] = () => c
  c.update = (...a: unknown[]) => { m.update(...a); return c }
  c.maybeSingle = () => m.attemptRead()
  return c
}
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: m.user } }) },
    rpc: (...a: unknown[]) => m.rpc(...a),
    from: () => chain(),
  }),
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ rpc: (...a: unknown[]) => m.adminRpc(...a), from: () => chain() }),
}))
vi.mock('@/lib/rateLimit', () => ({ checkRateLimit: async () => ({ allowed: m.allowed }) }))
vi.mock('@/lib/logger', () => ({ logger: { warn() {}, error() {}, info() {}, child() { return this } } }))
vi.mock('@/lib/member/member-data', () => ({ getMemberAccessState: async () => m.access }))
vi.mock('@/lib/razorpay/config', () => ({
  isRazorpayEnabledForGym: () => m.enabled,
  isRazorpayConfigured: () => m.configured,
  getRazorpayWebhookSecret: () => 'whsec',
}))
vi.mock('@/lib/razorpay/api', () => ({
  createOrder: (...a: unknown[]) => m.createOrder(...a),
  fetchOrderPayments: (...a: unknown[]) => m.fetchOrderPayments(...a),
}))
vi.mock('@/lib/razorpay/tokens', () => ({
  getGymAccessToken: async () => ({ accessToken: 'tok', publicToken: 'rzp_pub', accountId: 'acc_1' }),
  supabaseTokenStore: () => ({}),
  RazorpayNotConnectedError: class extends Error {},
}))
vi.mock('@/lib/razorpay/confirm', () => ({ confirmRazorpayPayment: (...a: unknown[]) => m.confirm(...a) }))

import { POST as orderPOST } from '@/app/api/member/payments/razorpay/order/route'
import { POST as verifyPOST } from '@/app/api/member/payments/razorpay/verify/route'
import { POST as webhookPOST } from '@/app/api/webhooks/razorpay/route'

const XHR = { 'x-requested-with': 'XMLHttpRequest', 'content-type': 'application/json' }
const post = (fn: (r: NextRequest) => Promise<Response>, path: string, body: unknown, headers: Record<string, string> = XHR) =>
  fn(new NextRequest(`http://localhost${path}`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }))
const order = (body: unknown, headers?: Record<string, string>) => post(orderPOST, '/api/member/payments/razorpay/order', body, headers)
const verify = (body: unknown) => post(verifyPOST, '/api/member/payments/razorpay/verify', body)

const ATTEMPT = '33333333-3333-4333-8333-333333333333'
const begin = {
  attemptId: ATTEMPT, orderId: null, gymId: 'gym-1', gymName: 'Iron Gym', kind: 'renewal', planName: 'Monthly',
  amount: 999, amountPaise: 99900, memberName: 'Akhil', memberPhone: '9876543210', memberEmail: null,
}

beforeEach(() => {
  vi.clearAllMocks()
  m.user = { id: 'u1' }; m.allowed = true; m.enabled = true; m.configured = true
  m.access = { state: 'ok', data: { member: { id: 'mem-1', gym_id: 'gym-1' } } }
  m.rpc.mockResolvedValue({ data: begin, error: null })
  m.adminRpc.mockResolvedValue({ data: true, error: null })
  m.createOrder.mockResolvedValue({ id: 'order_1', amount: 99900, currency: 'INR', status: 'created' })
})

describe('POST /api/member/payments/razorpay/order', () => {
  it('rejects a cross-site request and a signed-out caller', async () => {
    expect((await order({ kind: 'renewal', plan_key: '0' }, { origin: 'https://evil.test', 'content-type': 'application/json' })).status).toBe(403)
    m.user = null
    expect((await order({ kind: 'renewal', plan_key: '0' })).status).toBe(401)
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('does not exist for a gym where the feature is off', async () => {
    m.enabled = false
    expect((await order({ kind: 'renewal', plan_key: '0' })).status).toBe(404)
  })

  it('refuses a blocked member', async () => {
    m.access = { state: 'blocked' }
    expect((await order({ kind: 'renewal', plan_key: '0' })).status).toBe(403)
  })

  it('validates the body', async () => {
    const bad = await order({ kind: 'renewal', plan_key: 'x' })
    expect(bad.status).toBe(400)
    expect((await bad.json()).error.code).toBe('INVALID_PLAN')
    const badAmount = await order({ kind: 'due', amount: 0 })
    expect((await badAmount.json()).error.code).toBe('INVALID_AMOUNT')
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('never passes a client price for a renewal', async () => {
    await order({ kind: 'renewal', plan_key: '1', amount: 1, price: 1 })
    expect(m.rpc).toHaveBeenCalledWith('begin_member_online_payment', {
      p_kind: 'renewal', p_plan_key: '1', p_amount: null, p_idempotency_key: null,
    })
  })

  it('passes the idempotency key to the database, and rejects one that is not a UUID', async () => {
    const key = '44444444-4444-4444-8444-444444444444'
    await order({ kind: 'due', amount: 100, idempotency_key: key })
    expect(m.rpc).toHaveBeenCalledWith('begin_member_online_payment', {
      p_kind: 'due', p_plan_key: null, p_amount: 100, p_idempotency_key: key,
    })
    m.rpc.mockClear()
    expect((await order({ kind: 'due', amount: 100, idempotency_key: 'abc' })).status).toBe(400)
    expect(m.rpc).not.toHaveBeenCalled()
  })

  it('refuses a key that was already paid or reused for another payment', async () => {
    for (const code of ['ALREADY_PAID', 'IDEMPOTENCY_MISMATCH']) {
      m.rpc.mockResolvedValue({ data: null, error: { message: code } })
      const res = await order({ kind: 'due', amount: 100, idempotency_key: '44444444-4444-4444-8444-444444444444' })
      expect(res.status).toBe(409)
      expect((await res.json()).error.code).toBe(code)
    }
    expect(m.createOrder).not.toHaveBeenCalled()
  })

  it('maps database refusals to contract codes', async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: 'ALREADY_PENDING' } })
    const res = await order({ kind: 'due', amount: 100 })
    expect(res.status).toBe(409)
    expect((await res.json()).error.code).toBe('ALREADY_PENDING')
  })

  it('creates the order on the gym account and returns the checkout data', async () => {
    const res = await order({ kind: 'renewal', plan_key: '0' })
    expect(res.status).toBe(201)
    const { data } = await res.json()
    expect(data).toEqual({
      attemptId: ATTEMPT, orderId: 'order_1', key: 'rzp_pub', amountPaise: 99900, currency: 'INR',
      name: 'Iron Gym', description: 'Monthly', prefill: { name: 'Akhil', contact: '9876543210' },
    })
    expect(m.adminRpc).toHaveBeenCalledWith('attach_razorpay_order', { p_attempt_id: ATTEMPT, p_order_id: 'order_1' })
  })

  it('answers GATEWAY_ERROR when Razorpay fails, and frees the draft for a retry', async () => {
    m.createOrder.mockRejectedValue(new Error('timeout'))
    const res = await order({ kind: 'renewal', plan_key: '0' })
    expect(res.status).toBe(502)
    expect((await res.json()).error.code).toBe('GATEWAY_ERROR')
    expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'expired' }))
  })

  it('hands back the open order instead of creating a second payable one', async () => {
    m.rpc.mockResolvedValue({ data: { ...begin, orderId: 'order_0' }, error: null })
    const res = await order({ kind: 'renewal', plan_key: '0' })
    expect(res.status).toBe(201)
    expect((await res.json()).data.orderId).toBe('order_0')
    expect(m.createOrder).not.toHaveBeenCalled()
    expect(m.adminRpc).not.toHaveBeenCalled()
    expect(m.update).not.toHaveBeenCalled()
  })

  it('tells a second concurrent tap that the payment is already starting', async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: 'PAYMENT_STARTING' } })
    const res = await order({ kind: 'due', amount: 100 })
    expect(res.status).toBe(409)
    expect((await res.json()).error.code).toBe('PAYMENT_STARTING')
    expect(m.createOrder).not.toHaveBeenCalled()
  })
})

describe('POST /api/member/payments/razorpay/verify', () => {
  it('rejects a malformed attempt id', async () => {
    expect((await verify({ attemptId: 'nope' })).status).toBe(400)
  })

  it('returns an applied attempt without calling Razorpay', async () => {
    m.attemptRead.mockResolvedValue({ data: { id: ATTEMPT, gym_id: 'gym-1', kind: 'renewal', status: 'applied', razorpay_order_id: 'order_1', end_date: '2027-01-03', collected: 999 }, error: null })
    const res = await verify({ attemptId: ATTEMPT })
    expect((await res.json()).data).toEqual({ status: 'applied', kind: 'renewal', endDate: '2027-01-03' })
    expect(m.fetchOrderPayments).not.toHaveBeenCalled()
  })

  it('confirms captured payments it fetched itself, then reports the row', async () => {
    m.attemptRead
      .mockResolvedValueOnce({ data: { id: ATTEMPT, gym_id: 'gym-1', kind: 'due', status: 'created', razorpay_order_id: 'order_1', end_date: null, collected: null }, error: null })
      .mockResolvedValueOnce({ data: { id: ATTEMPT, gym_id: 'gym-1', kind: 'due', status: 'applied', razorpay_order_id: 'order_1', end_date: null, collected: 500 }, error: null })
    m.fetchOrderPayments.mockResolvedValue([{ id: 'pay_f', status: 'failed' }, { id: 'pay_1', order_id: 'order_1', status: 'captured' }])
    const res = await verify({ attemptId: ATTEMPT })
    expect((await res.json()).data).toEqual({ status: 'applied', kind: 'due', collected: 500 })
    expect(m.confirm).toHaveBeenCalledTimes(1)
    expect(m.confirm.mock.calls[0][2]).toBe('acc_1')
  })
})

describe('POST /api/webhooks/razorpay', () => {
  const body = JSON.stringify({
    event: 'payment.captured', account_id: 'acc_1',
    payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 99900, currency: 'INR', status: 'captured', method: 'upi' } } },
  })
  const sign = (b: string) => createHmac('sha256', 'whsec').update(b).digest('hex')
  const hook = (b: string, sig: string | null) =>
    post(webhookPOST, '/api/webhooks/razorpay', b, { 'content-type': 'application/json', ...(sig ? { 'x-razorpay-signature': sig } : {}) })

  it('rejects a missing or wrong signature before doing anything', async () => {
    expect((await hook(body, null)).status).toBe(401)
    expect((await hook(body, sign(body + 'x'))).status).toBe(401)
    expect(m.confirm).not.toHaveBeenCalled()
  })

  it('is 404 while the feature is not configured', async () => {
    m.configured = false
    expect((await hook(body, sign(body))).status).toBe(404)
  })

  it('confirms a captured payment with the webhook account id', async () => {
    m.confirm.mockResolvedValue({ result: 'applied' })
    expect((await hook(body, sign(body))).status).toBe(200)
    expect(m.confirm).toHaveBeenCalledWith(
      expect.anything(), expect.objectContaining({ id: 'pay_1' }), 'acc_1', undefined, { deferEffects: true },
    )
  })

  it('does not apply a refund-first payment without the account id', async () => {
    m.adminRpc.mockResolvedValue({ data: false, error: null })
    const r = JSON.stringify({
      event: 'refund.processed',
      payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 99900, amount_refunded: 99900, currency: 'INR', status: 'refunded' } } },
    })
    expect((await hook(r, sign(r))).status).toBe(200)
    expect(m.adminRpc).toHaveBeenCalledWith('record_razorpay_adjustment', { p_payment_id: 'pay_1', p_refunded_paise: 99900, p_disputed: false })
    expect(m.confirm).not.toHaveBeenCalled()
  })

  it('answers 500 on a transient failure so Razorpay retries', async () => {
    m.confirm.mockRejectedValue(new Error('db down'))
    expect((await hook(body, sign(body))).status).toBe(500)
  })

  it('records a dispute order-independently', async () => {
    const d = JSON.stringify({ event: 'payment.dispute.created', account_id: 'acc_1', payload: { dispute: { entity: { payment_id: 'pay_1' } } } })
    expect((await hook(d, sign(d))).status).toBe(200)
    expect(m.adminRpc).toHaveBeenCalledWith('record_razorpay_adjustment', { p_payment_id: 'pay_1', p_refunded_paise: 0, p_disputed: true })
  })
})
