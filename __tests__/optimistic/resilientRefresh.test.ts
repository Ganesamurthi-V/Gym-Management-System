import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isRefresh, refreshesDone, refreshRunning, resilientRefresh } from '@/lib/net/resilientRefresh'

const refresh = { headers: { rsc: '1', 'next-router-state-tree': '%5B%22%22%2C%7B%7D%2Cnull%2C%22refetch%22%5D' } }
const win = Object.assign(new EventTarget(), { location: { href: 'http://x/a' } })

describe('resilientRefresh', () => {
  beforeEach(() => { vi.useFakeTimers(); win.location.href = 'http://x/a'; vi.stubGlobal('window', win) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  it('only claims refreshes', () => {
    expect(isRefresh('/a', refresh)).toBe(true)
    expect(isRefresh('/a', { headers: { rsc: '1', 'next-router-state-tree': '%5B%22%22%5D' } })).toBe(false)
    expect(isRefresh('/api/dues', { method: 'POST' })).toBe(false)
  })

  it('never repeats anything else, so a save is sent once', async () => {
    const send = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(resilientRefresh(send)('/api/dues/collect', { method: 'POST' })).rejects.toThrow('Failed to fetch')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('retries a dropped connection, a gateway page and a reply cut off half way', async () => {
    const cut = new Response(new ReadableStream({ start: (c) => c.error(new TypeError('network error')) }))
    const send = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('<html>', { status: 502 }))
      .mockResolvedValueOnce(cut)
      .mockResolvedValueOnce(new Response('data', { headers: { 'content-type': 'text/x-component' } }))
    const answer = resilientRefresh(send)('/a', refresh)
    await vi.advanceTimersByTimeAsync(10_000)
    const res = await answer
    expect(await res.text()).toBe('data')
    expect(res.headers.get('content-type')).toBe('text/x-component')
    expect(send).toHaveBeenCalledTimes(4)
  })

  it('tries at once when the browser comes back online', async () => {
    const send = vi.fn().mockRejectedValueOnce(new TypeError('x')).mockResolvedValueOnce(new Response('ok'))
    const answer = resilientRefresh(send)('/a', refresh)
    await vi.advanceTimersByTimeAsync(10)
    win.dispatchEvent(new Event('online'))
    expect(await (await answer).text()).toBe('ok')
  })

  it('asks again when no answer ever comes', async () => {
    const send = vi.fn().mockReturnValueOnce(new Promise(() => {})).mockResolvedValueOnce(new Response('ok'))
    const answer = resilientRefresh(send)('/a', refresh)
    await vi.advanceTimersByTimeAsync(47_000)
    expect(await (await answer).text()).toBe('ok')
    expect(refreshRunning()).toBe(false)
  })

  it('does not hold up the next page with a refresh of the last one', async () => {
    const answer = resilientRefresh(vi.fn().mockReturnValue(new Promise(() => {})))('/a', refresh)
    const settled = expect(answer).rejects.toThrow('No answer')
    expect(refreshRunning()).toBe(true)
    win.location.href = 'http://x/b'
    expect(refreshRunning()).toBe(false)
    await refreshesDone()
    await vi.advanceTimersByTimeAsync(46_000)
    await settled
  })

  it('stops once the user has left the page', async () => {
    const send = vi.fn().mockRejectedValue(new TypeError('x'))
    const answer = resilientRefresh(send)('/a', refresh)
    const settled = expect(answer).rejects.toThrow('x')
    await vi.advanceTimersByTimeAsync(10)
    win.location.href = 'http://x/b'
    await vi.advanceTimersByTimeAsync(1_000)
    await settled
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('a save waiting behind a refresh retries it at once and goes ahead when it is answered', async () => {
    const send = vi.fn().mockRejectedValueOnce(new TypeError('x')).mockResolvedValueOnce(new Response('ok'))
    const answer = resilientRefresh(send)('/a', refresh)
    await vi.advanceTimersByTimeAsync(10)
    expect(refreshRunning()).toBe(true)
    const ready = refreshesDone()
    await vi.advanceTimersByTimeAsync(10)
    await ready
    expect(refreshRunning()).toBe(false)
    expect((await answer).status).toBe(200)
  })

  it('a save waiting behind a refresh fails quickly when the server is out of reach', async () => {
    const send = vi.fn().mockRejectedValue(new TypeError('x'))
    const answer = resilientRefresh(send)('/a', refresh)
    const stopped = expect(answer).rejects.toThrow('x')
    await vi.advanceTimersByTimeAsync(10)
    const refused = expect(refreshesDone()).rejects.toThrow('Server out of reach')
    await vi.advanceTimersByTimeAsync(50)
    await refused
    win.location.href = 'http://x/b'
    await vi.advanceTimersByTimeAsync(5_000)
    await stopped
    expect(refreshRunning()).toBe(false)
  })
})
