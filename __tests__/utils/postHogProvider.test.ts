/** Signing in as one of our test accounts must stop the PostHog recording, and only then. */

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'

const h = vi.hoisted(() => {
  const config = { disable_session_recording: false }
  return {
    config,
    posthog: {
      __loaded: true,
      config,
      register: vi.fn(),
      identify: vi.fn(),
      stopSessionRecording: vi.fn(() => { config.disable_session_recording = true }),
      startSessionRecording: vi.fn(() => { config.disable_session_recording = false }),
    },
  }
})
vi.mock('posthog-js', () => ({ default: h.posthog }))
// Tests run in Node without a DOM, so the effect is run directly.
vi.mock('react', async importOriginal => ({ ...(await importOriginal<object>()), useEffect: (fn: () => void) => fn() }))

import { PostHogProvider } from '@/components/analytics/PostHogProvider'
import { NO_RECORDING_KEY } from '@/lib/local-host'

const storage = new Map<string, string>()
function openOn(hostname: string, recordingOff: boolean) {
  h.config.disable_session_recording = recordingOff
  vi.stubGlobal('window', {
    location: { hostname },
    localStorage: {
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    },
  })
}
const signIn = (testAccount?: boolean) =>
  PostHogProvider({ app: 'owner', userId: 'u1', gymName: 'Iron Gym', label: 'Iron Gym (Owner)', testAccount })

beforeEach(() => { storage.clear(); vi.clearAllMocks() })
afterEach(() => { vi.unstubAllGlobals() })

describe('PostHogProvider recording', () => {
  it('stops recording a test account and remembers the browser', () => {
    openOn('app.thegymflow.in', false)
    signIn(true)
    expect(h.config.disable_session_recording).toBe(true)
    expect(storage.get(NO_RECORDING_KEY)).toBe('1')
  })

  it('leaves a real account recording', () => {
    openOn('app.thegymflow.in', false)
    signIn(false)
    expect(h.config.disable_session_recording).toBe(false)
    expect(h.posthog.startSessionRecording).not.toHaveBeenCalled()
  })

  it('records again when a real account uses a browser a test account used', () => {
    storage.set(NO_RECORDING_KEY, '1')
    openOn('app.thegymflow.in', true)
    signIn(false)
    expect(h.config.disable_session_recording).toBe(false)
    expect(storage.has(NO_RECORDING_KEY)).toBe(false)
  })

  it('never starts recording on staging or localhost', () => {
    for (const host of ['gymflow-aws-architecture.vercel.app', 'localhost']) {
      openOn(host, true)
      signIn(false)
      expect(h.config.disable_session_recording, host).toBe(true)
    }
  })

  it('changes nothing when the gym could not be loaded', () => {
    storage.set(NO_RECORDING_KEY, '1')
    openOn('app.thegymflow.in', true)
    signIn(undefined)
    expect(h.config.disable_session_recording).toBe(true)
    expect(storage.get(NO_RECORDING_KEY)).toBe('1')
  })
})
