import { describe, expect, it } from 'vitest'
import { OPENAI_APPS_CHALLENGE_TOKEN, challengeResponse } from '@/lib/mcp/openaiChallenge'
import { GET } from '@/app/.well-known/openai-apps-challenge/route'

describe('openai apps domain challenge', () => {
  it('404s for an empty token, and the route serves the configured one', async () => {
    const res = challengeResponse('')
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('Not configured')
    expect(await GET().text()).toBe(OPENAI_APPS_CHALLENGE_TOKEN)
  })

  it('serves the exact token as text/plain, uncached', async () => {
    const res = challengeResponse('abc123_TOKEN')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.text()).toBe('abc123_TOKEN')
  })
})
