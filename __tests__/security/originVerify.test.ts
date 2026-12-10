import { afterEach, describe, expect, it } from 'vitest'
import { originVerifyFailed } from '@/lib/origin-verify'

const H = 'x-gf-origin-verify'

afterEach(() => {
  delete process.env.ORIGIN_VERIFY_SECRET
  delete process.env.ORIGIN_VERIFY_SECRET_PREVIOUS
})

describe('originVerifyFailed', () => {
  it('does not check anything when the secret is unset or empty', () => {
    expect(originVerifyFailed(new Headers())).toBe(false)
    process.env.ORIGIN_VERIFY_SECRET = ''
    expect(originVerifyFailed(new Headers())).toBe(false)
  })

  it('fails a missing or wrong header when the secret is set', () => {
    process.env.ORIGIN_VERIFY_SECRET = 'current-secret'
    expect(originVerifyFailed(new Headers())).toBe(true)
    expect(originVerifyFailed(new Headers({ [H]: 'wrong' }))).toBe(true)
    expect(originVerifyFailed(new Headers({ [H]: 'current-secret-longer' }))).toBe(true)
    expect(originVerifyFailed(new Headers({ [H]: 'current' }))).toBe(true)
  })

  it('passes the right header', () => {
    process.env.ORIGIN_VERIFY_SECRET = 'current-secret'
    expect(originVerifyFailed(new Headers({ [H]: 'current-secret' }))).toBe(false)
  })

  it('also accepts the previous secret during rotation', () => {
    process.env.ORIGIN_VERIFY_SECRET = 'new-secret'
    process.env.ORIGIN_VERIFY_SECRET_PREVIOUS = 'old-secret'
    expect(originVerifyFailed(new Headers({ [H]: 'old-secret' }))).toBe(false)
    expect(originVerifyFailed(new Headers({ [H]: 'new-secret' }))).toBe(false)
    expect(originVerifyFailed(new Headers({ [H]: 'other' }))).toBe(true)
  })
})
