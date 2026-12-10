import { afterEach, describe, expect, it, vi } from 'vitest'
import { getClientIp } from '@/lib/client-ip'

afterEach(() => vi.unstubAllEnvs())

describe('getClientIp', () => {
  it('ignores x-gf-client-ip when TRUSTED_CLIENT_IP_HEADER is unset (spoof case)', () => {
    vi.stubEnv('TRUSTED_CLIENT_IP_HEADER', '')
    const h = new Headers({ 'x-gf-client-ip': '6.6.6.6', 'x-forwarded-for': '1.2.3.4' })
    expect(getClientIp(h)).toBe('1.2.3.4')
  })

  it('prefers the trusted header over x-forwarded-for when the env names it', () => {
    vi.stubEnv('TRUSTED_CLIENT_IP_HEADER', 'x-gf-client-ip')
    const h = new Headers({ 'x-gf-client-ip': '203.0.113.9', 'x-forwarded-for': '1.2.3.4, 203.0.113.9' })
    expect(getClientIp(h)).toBe('203.0.113.9')
  })

  it('falls back to x-forwarded-for when the trusted header is absent', () => {
    vi.stubEnv('TRUSTED_CLIENT_IP_HEADER', 'x-gf-client-ip')
    expect(getClientIp(new Headers({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' }))).toBe('1.2.3.4')
  })

  it('falls back to x-real-ip', () => {
    expect(getClientIp(new Headers({ 'x-real-ip': '9.9.9.9' }))).toBe('9.9.9.9')
  })

  it('returns null when nothing is present', () => {
    expect(getClientIp(new Headers())).toBeNull()
  })
})
