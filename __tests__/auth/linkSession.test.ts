import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { emailFromAccessToken } from '@/lib/auth/link-session'

const jwt = (payload: string) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(payload).toString('base64url')}.sig`

describe('emailFromAccessToken', () => {
  it('reads the email claim', () => {
    expect(emailFromAccessToken(jwt(JSON.stringify({ email: 'owner@example.com' })))).toBe('owner@example.com')
  })
  it('decodes unicode as UTF-8', () => {
    expect(emailFromAccessToken(jwt(JSON.stringify({ email: 'jösé@exämple.in' })))).toBe('jösé@exämple.in')
  })
  it('returns null for malformed tokens', () => {
    for (const bad of ['', 'abc', 'a.b', 'a.!!!.c', jwt('not json'), jwt('null')]) {
      expect(emailFromAccessToken(bad)).toBeNull()
    }
  })
  it('returns null when the email is missing', () => {
    expect(emailFromAccessToken(jwt(JSON.stringify({ sub: 'x' })))).toBeNull()
    expect(emailFromAccessToken(jwt(JSON.stringify({ email: '' })))).toBeNull()
  })
  it('returns null when the email is not a string', () => {
    expect(emailFromAccessToken(jwt(JSON.stringify({ email: 42 })))).toBeNull()
    expect(emailFromAccessToken(jwt(JSON.stringify({ email: ['a@b.co'] })))).toBeNull()
  })
})

// Login CSRF: a link carrying someone else's tokens must not sign the visitor in by
// merely being opened. No DOM here, so check the source: the slice is the whole async
// function the on-load effect runs. Its markers are asserted, so a rename fails loudly
// instead of passing on an empty slice.
function onLoadSource(path: string, start: string, end: string) {
  const source = readFileSync(join(process.cwd(), path), 'utf8')
  const from = source.indexOf(start)
  const to = source.indexOf(end)
  expect(from).toBeGreaterThan(-1)
  expect(to).toBeGreaterThan(from)
  // The endpoint still has a caller, outside the on-load function.
  expect(source.split("fetch('/api/auth/set-session'").length).toBe(2)
  return source.slice(from, to)
}

describe('fragment session links wait for a tap', () => {
  it('setup-password does not set the session on load', () => {
    const onLoad = onLoadSource('app/auth/setup-password/page.tsx', 'async function initializeVerification', 'void initializeVerification()')
    expect(onLoad).not.toMatch(/\/api\/auth\/set-session|confirmPendingSession/)
  })
  it('activate/verifying does not set the session on load', () => {
    const onLoad = onLoadSource('app/activate/verifying/page.tsx', 'async function run()', 'void run()')
    expect(onLoad).not.toMatch(/\/api\/auth\/set-session|confirmPendingSession/)
  })
})
