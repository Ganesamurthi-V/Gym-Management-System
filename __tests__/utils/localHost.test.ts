/**
 * PostHog session recording is off on these hosts (see instrumentation-client.ts), so a dev run never shows up
 * next to real owners' recordings.
 */

import { describe, it, expect } from 'vitest'
import { isLocalHost } from '@/lib/local-host'

describe('isLocalHost', () => {
  it('matches the hosts a dev server is reached on', () => {
    for (const host of ['localhost', 'LOCALHOST', 'app.localhost', '127.0.0.1', '127.1.2.3', '0.0.0.0', '::1', '[::1]']) {
      expect(isLocalHost(host), host).toBe(true)
    }
  })

  it('does not match production or preview hosts', () => {
    for (const host of [
      'app.thegymflow.in',
      'gymflow-aws-architecture.vercel.app',
      'localhost.evil.com',
      'mylocalhost',
      '127.0.0.1.nip.io',
      '192.168.1.10',
      '',
    ]) {
      expect(isLocalHost(host), host).toBe(false)
    }
  })
})
