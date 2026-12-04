import 'server-only'

const API_BASE = 'https://api.razorpay.com/v1'
// Short: these run inside a member's tap or a webhook that must answer within 5 s.
const TIMEOUT_MS = 8_000

/** The payment fields we read. Amounts are in paise. */
export interface RazorpayPayment {
  id: string
  order_id: string | null
  amount: number
  currency: string
  status: 'created' | 'authorized' | 'captured' | 'refunded' | 'failed' | string
  method: string | null
  amount_refunded?: number
  captured?: boolean
}

export interface RazorpayOrder {
  id: string
  amount: number
  currency: string
  status: string
}

export class RazorpayApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null) {
    super(message)
    this.name = 'RazorpayApiError'
  }
}

async function call<T>(accessToken: string, method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  })
  let json: Record<string, unknown> = {}
  try { json = (await res.json()) as Record<string, unknown> } catch { /* empty body */ }
  if (!res.ok) {
    const err = json.error as { code?: unknown } | undefined
    throw new RazorpayApiError(`Razorpay ${method} ${path.split('/')[1]} failed with ${res.status}`, res.status,
      typeof err?.code === 'string' ? err.code : null)
  }
  return json as T
}

export function createOrder(
  accessToken: string,
  input: { amountPaise: number; receipt: string; notes: Record<string, string> },
): Promise<RazorpayOrder> {
  return call<RazorpayOrder>(accessToken, 'POST', '/orders', {
    amount: input.amountPaise,
    currency: 'INR',
    receipt: input.receipt.slice(0, 40),
    notes: input.notes,
  })
}

export function fetchPayment(accessToken: string, paymentId: string): Promise<RazorpayPayment> {
  return call<RazorpayPayment>(accessToken, 'GET', `/payments/${encodeURIComponent(paymentId)}`)
}

export async function fetchOrderPayments(accessToken: string, orderId: string): Promise<RazorpayPayment[]> {
  const res = await call<{ items?: RazorpayPayment[] }>(accessToken, 'GET', `/orders/${encodeURIComponent(orderId)}/payments`)
  return Array.isArray(res.items) ? res.items : []
}

export function capturePayment(accessToken: string, paymentId: string, amountPaise: number): Promise<RazorpayPayment> {
  return call<RazorpayPayment>(accessToken, 'POST', `/payments/${encodeURIComponent(paymentId)}/capture`, {
    amount: amountPaise,
    currency: 'INR',
  })
}
