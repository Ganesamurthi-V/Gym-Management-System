import { describe, expect, it, vi } from 'vitest'

const serwist = vi.hoisted(() => ({ options: {} as any }))
vi.mock('@serwist/next', () => ({
  default: (options: unknown) => { serwist.options = options; return (config: unknown) => config },
}))
vi.mock('@sentry/nextjs', () => ({ withSentryConfig: (config: unknown) => config }))

describe('service worker precache', () => {
  it('holds only the offline page and its logo, never build output', async () => {
    await import('../../next.config.mjs')
    const { exclude, additionalPrecacheEntries } = serwist.options

    expect(exclude?.some((rule: any) => rule({ asset: { name: 'static/chunks/exceljs.js' } }))).toBe(true)
    expect(additionalPrecacheEntries.map((entry: any) => entry.url)).toEqual(['/offline.html', '/favicon-192.png'])
  })
})
