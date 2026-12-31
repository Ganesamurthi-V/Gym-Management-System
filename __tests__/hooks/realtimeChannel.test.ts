import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRealtimeChannel } from '@/lib/hooks/useRealtimeChannel'

// No jsdom here: run the hook's one effect by hand.
vi.mock('react', () => ({
  useState: (initial: unknown) => [initial, () => {}],
  useRef: (current: unknown) => ({ current }),
  useEffect: (effect: () => void) => { effect() },
}))

let doc: EventTarget & { visibilityState: string }

function show(state: 'visible' | 'hidden') {
  doc.visibilityState = state
  doc.dispatchEvent(new Event('visibilitychange'))
}

describe('useRealtimeChannel polling', () => {
  const onResync = vi.fn()
  const mount = () => useRealtimeChannel({ channelName: 't', subscriptions: [], onResync })

  beforeEach(() => {
    vi.useFakeTimers()
    onResync.mockReset()
    doc = Object.assign(new EventTarget(), { visibilityState: 'visible' }) // fresh: the last test's listener stays on the old one
    vi.stubGlobal('document', doc)
    vi.stubGlobal('navigator', { onLine: true })
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('polls every 30 s while visible, not while hidden, and resyncs at once on return', async () => {
    mount()
    expect(onResync).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(onResync).toHaveBeenCalledTimes(2)

    show('hidden')
    await vi.advanceTimersByTimeAsync(120_000)
    expect(onResync).toHaveBeenCalledTimes(2)

    show('visible')
    expect(onResync).toHaveBeenCalledTimes(3)
  })

  it('gives a tab opened in the background its first sync when shown', async () => {
    doc.visibilityState = 'hidden'
    mount()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(onResync).not.toHaveBeenCalled()

    show('visible')
    expect(onResync).toHaveBeenCalledTimes(1)
  })
})
