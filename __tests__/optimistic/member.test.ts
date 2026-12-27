import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  openOutbox, saveWorkout, unsentWorkouts, discardWorkout, isWorkoutSaved, type WorkoutPayload,
} from '@/app/m/workout/outbox'
import { submitProof } from '@/app/m/membership/renew/submitProof'

vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }))
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }))

const reply = (status: number, body: string) => new Response(body, { status })

describe('workout outbox', () => {
  const store = new Map<string, string>()
  const payload: WorkoutPayload = {
    client_id: 'c1', program_name: 'P', day_label: 'Mon', started_at: '2026-12-10T05:00:00.000Z',
    duration_seconds: 60, exercises: [{ name: 'Squat', sets: [{ reps: 10, weight_kg: 40, done: true }] }],
  }

  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps a failed session on the phone, per member, and sends it again with the same id', async () => {
    openOutbox('m1')
    const fetchMock = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(reply(201, '{"success":true}'))
    vi.stubGlobal('fetch', fetchMock)

    expect(await saveWorkout(payload)).toBe(false)
    expect(unsentWorkouts()[0]).toMatchObject({ sending: false, payload: { client_id: 'c1' } })
    expect(unsentWorkouts()[0].error).toMatch(/Could not connect/)

    openOutbox('m2')
    expect(unsentWorkouts()).toEqual([])
    openOutbox('m1')
    expect(unsentWorkouts()).toHaveLength(1)

    expect(await saveWorkout(unsentWorkouts()[0].payload)).toBe(true)
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).client_id).toBe('c1')
    expect(unsentWorkouts()).toEqual([])
    expect(store.size).toBe(0)
    expect(isWorkoutSaved('c1')).toBe(true)
  })

  it('stores before sending, sends once for a double call, and can be discarded', async () => {
    openOutbox('m3')
    let fail!: (e: unknown) => void
    const fetchMock = vi.fn(() => new Promise<Response>((_, reject) => { fail = reject }))
    vi.stubGlobal('fetch', fetchMock)

    const first = saveWorkout({ ...payload, client_id: 'c2' })
    const second = saveWorkout({ ...payload, client_id: 'c2' })
    expect(store.get('gf-unsaved-workouts:m3')).toContain('c2')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fail(new TypeError('x'))
    expect(await Promise.all([first, second])).toEqual([false, false])
    discardWorkout('c2')
    expect(unsentWorkouts()).toEqual([])
  })
})

describe('payment proof', () => {
  afterEach(() => vi.unstubAllGlobals())
  const send = (impl: () => Promise<Response>) => {
    vi.stubGlobal('fetch', vi.fn(impl))
    return submitProof(new FormData())
  }

  it('succeeds only on a success body', async () => {
    expect(await send(async () => reply(201, '{"success":true}'))).toEqual({ error: null, refresh: true })
    expect((await send(async () => reply(200, '<html>portal</html>'))).error).toBeTruthy()
  })

  it('gives a message for every failure', async () => {
    expect((await send(async () => { throw new TypeError('x') })).error).toMatch(/Could not reach/)
    expect((await send(async () => reply(413, 'Request Entity Too Large'))).error).toMatch(/too large/)
    expect(await send(async () => reply(409, '{"error":{"code":"ALREADY_PENDING","message":"Waiting"}}')))
      .toEqual({ error: 'Waiting', refresh: true })
  })
})
