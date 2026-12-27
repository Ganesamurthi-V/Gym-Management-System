import { beforeEach, describe, expect, it, vi } from 'vitest'

const post = vi.fn()
vi.mock('@/lib/api/client', () => ({ api: { post }, GymFlowAPIError: class extends Error {} }))
vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }))
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn() } }))

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
})

const workout = (client_id: string) => ({ client_id, program_name: 'P', day_label: 'Mon', started_at: '2026-01-01T00:00:00Z', duration_seconds: 60, exercises: [] })
const stored = (member: string) => (JSON.parse(store.get(`gf-unsaved-workouts:${member}`) ?? '[]') as { client_id: string }[]).map((p) => p.client_id)

/** A fresh module is a fresh browser tab over the same localStorage. */
async function tab(member: string) {
  vi.resetModules()
  const outbox = await import('@/app/m/workout/outbox')
  outbox.openOutbox(member)
  return outbox
}

describe('workout outbox', () => {
  beforeEach(() => { store.clear(); post.mockReset(); post.mockRejectedValue(new Error('down')) })

  it('keeps what another open tab stored', async () => {
    const one = await tab('a')
    const two = await tab('a')
    await one.saveWorkout(workout('x'))
    await two.saveWorkout(workout('y'))
    expect(stored('a').sort()).toEqual(['x', 'y'])

    post.mockResolvedValue({})
    await two.saveWorkout(workout('y'))
    expect(stored('a')).toEqual(['x'])
    one.discardWorkout('x')
    expect(stored('a')).toEqual([])
  })

  it('names the login that finished the workout, and never loads another member\'s', async () => {
    const one = await tab('a')
    await one.saveWorkout(workout('x'))
    expect(post.mock.calls[0][2]).toEqual({ 'X-Workout-Owner': 'a' })
    const two = await tab('b')
    expect(two.unsentWorkouts()).toEqual([])
  })
})
