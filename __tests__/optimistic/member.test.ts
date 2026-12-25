import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  logFromBody, logProblem, profileFromBody, profileProblem, upsertLog,
} from '@/app/m/progress/body/optimistic'
import {
  openOutbox, saveWorkout, unsentWorkouts, discardWorkout, isWorkoutSaved, type WorkoutPayload,
} from '@/app/m/workout/outbox'
import { submitProof } from '@/app/m/membership/renew/submitProof'

vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }))
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }))

const reply = (status: number, body: string) => new Response(body, { status })

describe('body log optimistic rows', () => {
  const old = logFromBody('a', { logged_on: '2026-12-01', weight_kg: 80, waist_cm: 90 })

  it('rounds like the database', () => {
    const row = logFromBody('x', { logged_on: '2026-12-02', weight_kg: 70.456, waist_cm: 80.26 })
    expect([row.weightKg, row.waistCm, row.chestCm]).toEqual([70.46, 80.3, null])
  })

  it('replaces the same day, keeping the row id and clearing fields not sent', () => {
    const next = upsertLog([old], logFromBody('tmp', { logged_on: '2026-12-01', weight_kg: 79 }))
    expect(next).toEqual([{ ...old, weightKg: 79, waistCm: null }])
  })

  it('adds newest first and is idempotent', () => {
    const entry = logFromBody('tmp', { logged_on: '2026-12-10', weight_kg: 79 })
    const once = upsertLog([old], entry)
    expect(once.map((l) => l.id)).toEqual(['tmp', 'a'])
    expect(upsertLog(once, entry)).toEqual(once)
  })

  it('refuses what the server refuses', () => {
    const ok = { logged_on: '2026-12-10', weight_kg: 70 }
    expect(logProblem(ok, '2025-12-10', '2026-12-10')).toBeNull()
    expect(logProblem({ ...ok, weight_kg: 5 }, '2025-12-10', '2026-12-10')).toMatch(/20 to 300/)
    expect(logProblem({ ...ok, waist_cm: 400 }, '2025-12-10', '2026-12-10')).toMatch(/10 to 250/)
    expect(logProblem({ ...ok, logged_on: '2026-12-11' }, '2025-12-10', '2026-12-10')).toMatch(/last year/)
    expect(profileProblem({ height_cm: 90 })).toMatch(/100 to 230/)
    expect(profileProblem({ height_cm: 170, target_weight_kg: 500 })).toMatch(/target weight/)
  })

  it('drops the target date with the target weight', () => {
    expect(profileFromBody({ height_cm: 170.04, goal: 'stay_fit' }))
      .toEqual({ heightCm: 170, goal: 'stay_fit', targetWeightKg: null, targetDate: null })
  })
})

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
