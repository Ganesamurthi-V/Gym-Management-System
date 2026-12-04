import { describe, it, expect, vi, afterEach } from 'vitest'
import { createHmac, randomBytes } from 'node:crypto'

vi.mock('server-only', () => ({}))

import { decryptToken, encryptToken, verifyWebhookSignature } from '@/lib/razorpay/crypto'
import { isRazorpayConfigured, isRazorpayEnabledForGym, razorpayMode } from '@/lib/razorpay/config'

const key = randomBytes(32)
const GYM = '11111111-1111-4111-8111-111111111111'
const OTHER_GYM = '22222222-2222-4222-8222-222222222222'

describe('token encryption (AES-256-GCM, gym id as AAD)', () => {
  it('round-trips and uses a fresh IV every time', () => {
    const a = encryptToken('rzp_access_token', GYM, key)
    const b = encryptToken('rzp_access_token', GYM, key)
    expect(a).not.toBe(b)
    expect(a).not.toContain('rzp_access_token')
    expect(decryptToken(a, GYM, key)).toBe('rzp_access_token')
  })

  it('refuses a ciphertext moved to another gym', () => {
    const enc = encryptToken('secret', GYM, key)
    expect(() => decryptToken(enc, OTHER_GYM, key)).toThrow()
  })

  it('refuses a tampered ciphertext or tag', () => {
    const enc = encryptToken('secret', GYM, key)
    const [v, iv, tag, ct] = enc.split('.')
    const flip = (s: string) => {
      const buf = Buffer.from(s, 'base64url')
      buf[0] ^= 1
      return buf.toString('base64url')
    }
    expect(() => decryptToken([v, iv, tag, flip(ct)].join('.'), GYM, key)).toThrow()
    expect(() => decryptToken([v, iv, flip(tag), ct].join('.'), GYM, key)).toThrow()
    expect(() => decryptToken('garbage', GYM, key)).toThrow()
  })

  it('refuses the wrong key', () => {
    const enc = encryptToken('secret', GYM, key)
    expect(() => decryptToken(enc, GYM, randomBytes(32))).toThrow()
  })
})

describe('webhook signature', () => {
  const secret = 'whsec_test'
  const body = '{"event":"payment.captured","account_id":"acc_1"}'
  const sig = createHmac('sha256', secret).update(body).digest('hex')

  it('accepts the HMAC of the raw body', () => {
    expect(verifyWebhookSignature(body, sig, secret)).toBe(true)
  })

  it('rejects a changed body, a wrong secret, and missing or malformed headers', () => {
    expect(verifyWebhookSignature(body + ' ', sig, secret)).toBe(false)
    expect(verifyWebhookSignature(body, sig, 'other')).toBe(false)
    expect(verifyWebhookSignature(body, null, secret)).toBe(false)
    expect(verifyWebhookSignature(body, 'abc', secret)).toBe(false)
    expect(verifyWebhookSignature(body, sig, '')).toBe(false)
  })
})

describe('feature switch', () => {
  const keys = ['RAZORPAY_CLIENT_ID', 'RAZORPAY_CLIENT_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'RAZORPAY_TOKEN_ENC_KEY', 'RAZORPAY_PILOT_GYM_IDS', 'RAZORPAY_MODE']
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]))
  afterEach(() => {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k]
      else process.env[k] = saved[k]
    }
  })
  const setAll = () => {
    process.env.RAZORPAY_CLIENT_ID = 'id'
    process.env.RAZORPAY_CLIENT_SECRET = 'secret'
    process.env.RAZORPAY_WEBHOOK_SECRET = 'wh'
    process.env.RAZORPAY_TOKEN_ENC_KEY = randomBytes(32).toString('base64')
    delete process.env.RAZORPAY_PILOT_GYM_IDS
  }

  it('is off unless all four secrets are set and the key is 32 bytes', () => {
    setAll()
    expect(isRazorpayConfigured()).toBe(true)
    process.env.RAZORPAY_WEBHOOK_SECRET = ''
    expect(isRazorpayConfigured()).toBe(false)
    setAll()
    process.env.RAZORPAY_TOKEN_ENC_KEY = randomBytes(16).toString('base64')
    expect(isRazorpayConfigured()).toBe(false)
    expect(isRazorpayEnabledForGym(GYM)).toBe(false)
  })

  it('limits to the pilot list when one is set', () => {
    setAll()
    expect(isRazorpayEnabledForGym(GYM)).toBe(true)
    process.env.RAZORPAY_PILOT_GYM_IDS = ` ${OTHER_GYM} , x`
    expect(isRazorpayEnabledForGym(GYM)).toBe(false)
    expect(isRazorpayEnabledForGym(OTHER_GYM)).toBe(true)
  })

  it('is live unless the mode is exactly test', () => {
    process.env.RAZORPAY_MODE = 'test'
    expect(razorpayMode()).toBe('test')
    process.env.RAZORPAY_MODE = 'TEST '
    expect(razorpayMode()).toBe('live')
    delete process.env.RAZORPAY_MODE
    expect(razorpayMode()).toBe('live')
  })
})
