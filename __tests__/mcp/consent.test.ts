import { describe, it, expect } from 'vitest'
import { isAllowedRedirectUrl, safeConsentReturn } from '@/lib/mcp/consent'

describe('isAllowedRedirectUrl', () => {
  it('accepts the Claude and ChatGPT callbacks', () => {
    expect(isAllowedRedirectUrl('https://claude.ai/api/mcp/auth_callback')).toBe(true)
    expect(isAllowedRedirectUrl('https://chatgpt.com/connector_platform_oauth_redirect?code=x&state=y')).toBe(true)
    expect(isAllowedRedirectUrl('https://claude.ai/api/mcp/auth_callback?code=x&state=y')).toBe(true)
    expect(isAllowedRedirectUrl('https://chatgpt.com/connector/oauth/abc_DEF-123?code=x')).toBe(true)
  })
  it.each([
    'https://claude.ai/',
    'https://claude.ai/login',
    'https://claude.ai/api/mcp/auth_callback/extra',
    'https://claude.ai/api/mcp/auth_callback/../x',
    'https://chatgpt.com/',
    'https://chatgpt.com/c/123',
    'https://chatgpt.com/connector/oauth/',
    'https://chatgpt.com/connector/oauth/abc/def',
    'https://chatgpt.com/connector/oauth/abc/../x',
    'https://chatgpt.com/connector/oauth/abc/%2e%2e/x',
    'https://chatgpt.com/connector/oauth/%2e%2e/x',
    'https://chatgpt.com/connector/oauth/abc%2f..%2fx',
    'https://chatgpt.com/connector/oauth/..',
    'https://chatgpt.com/connector_platform_oauth_redirect/x',
  ])('rejects other or traversing paths: %s', (u) => {
    expect(isAllowedRedirectUrl(u)).toBe(false)
  })
  it.each([
    'http://claude.ai/api/mcp/auth_callback',
    'https://evil.claude.ai.attacker.com/cb',
    'https://claude.ai.evil.com/cb',
    'https://www.claude.ai/cb',
    'https://claude.ai@evil.com/cb',
    'https://evil.com@claude.ai/cb',
    'https://claude.ai:8443/cb',
    'https://example.com/cb',
    'javascript:alert(1)',
    'claude.ai/cb',
    'https://claude.ai\\@evil.com/api/mcp/auth_callback',
    '',
  ])('rejects %s', (u) => {
    expect(isAllowedRedirectUrl(u)).toBe(false)
  })
  it('rejects null and undefined', () => {
    expect(isAllowedRedirectUrl(null)).toBe(false)
    expect(isAllowedRedirectUrl(undefined)).toBe(false)
  })
})

describe('safeConsentReturn', () => {
  it('keeps only the consent path with a valid id', () => {
    expect(safeConsentReturn('/oauth/consent?authorization_id=abcd1234')).toBe('/oauth/consent?authorization_id=abcd1234')
  })
  it.each(['//evil.com', 'https://evil.com/oauth/consent?authorization_id=abcd1234', '/owner/dashboard', '/oauth/consent', '/oauth/consent?authorization_id=a b', null])(
    'rejects %s',
    (v) => expect(safeConsentReturn(v as string | null)).toBeNull(),
  )
})
