/** Which sessions PostHog and Clarity must not record: localhost, staging, and our own test gyms. */

import { afterEach, describe, it, expect, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { isRecordingHost } from '@/lib/local-host'
import { isRecordingExcludedGym } from '@/lib/analytics-exclusions'

afterEach(() => vi.unstubAllEnvs())

describe('isRecordingHost', () => {
  it('records the live app only', () => {
    expect(isRecordingHost('app.thegymflow.in')).toBe(true)
    for (const host of ['localhost', '127.0.0.1', 'gymflow-aws-architecture.vercel.app', 'GymFlow-git-x.VERCEL.app']) {
      expect(isRecordingHost(host), host).toBe(false)
    }
  })

  it('is not fooled by a lookalike host', () => {
    expect(isRecordingHost('vercel.app.example.com')).toBe(true)
  })
})

describe('isRecordingExcludedGym', () => {
  it('excludes nobody when the list is unset or empty', () => {
    vi.stubEnv('RECORDING_EXCLUDED_GYM_IDS', undefined)
    expect(isRecordingExcludedGym('gym-1')).toBe(false)
    vi.stubEnv('RECORDING_EXCLUDED_GYM_IDS', '')
    expect(isRecordingExcludedGym('gym-1')).toBe(false)
  })

  it('excludes exactly the listed gyms, ignoring spaces', () => {
    vi.stubEnv('RECORDING_EXCLUDED_GYM_IDS', ' gym-1 , gym-2')
    expect(isRecordingExcludedGym('gym-1')).toBe(true)
    expect(isRecordingExcludedGym('gym-2')).toBe(true)
    expect(isRecordingExcludedGym('gym-3')).toBe(false)
  })
})
