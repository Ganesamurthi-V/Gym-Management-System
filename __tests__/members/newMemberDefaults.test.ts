import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadNewMemberDefaults } from '@/app/owner/members/new/load-defaults'

const GYM = '/api/account/gym'
const NUMBER = '/api/members/next-number'
const UPI = '/api/account/upi-config'

/** fetch whose answers arrive only when the test says so. */
function heldFetch() {
  const held = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
  vi.stubGlobal('fetch', vi.fn((url: string) => new Promise((resolve, reject) => held.set(url, { resolve, reject }))))
  return {
    asked: () => [...held.keys()],
    answer: (url: string, data: unknown, ok = true) => held.get(url)!.resolve({ ok, json: async () => ({ data }) }),
    fail: (url: string) => held.get(url)!.reject(new Error('offline')),
  }
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const spies = () => ({ gym: vi.fn(), nextNumber: vi.fn(), upi: vi.fn() })

afterEach(() => { vi.unstubAllGlobals() })

describe('loadNewMemberDefaults', () => {
  it('asks for all three at once and applies each as it arrives', async () => {
    const net = heldFetch()
    const apply = spies()
    const done = loadNewMemberDefaults(apply)
    expect(net.asked()).toEqual([GYM, NUMBER, UPI])

    net.answer(GYM, { id: 'g' })
    await tick()
    expect(apply.gym).toHaveBeenCalledWith({ id: 'g' })
    net.answer(UPI, { upi_id: 'a@b' })
    await tick()
    expect(apply.upi).toHaveBeenCalledWith({ upi_id: 'a@b' })
    expect(apply.nextNumber).not.toHaveBeenCalled()
    net.answer(NUMBER, { next_number: 7 })
    await done
    expect(apply.nextNumber).toHaveBeenCalledWith(7)
  })

  it('applies nothing before the gym has answered, and nothing at all without a gym', async () => {
    const net = heldFetch()
    const apply = spies()
    const done = loadNewMemberDefaults(apply)
    net.answer(NUMBER, { next_number: 7 })
    net.answer(UPI, { upi_id: 'a@b' })
    await tick()
    expect(apply.nextNumber).not.toHaveBeenCalled()
    expect(apply.upi).not.toHaveBeenCalled()
    net.answer(GYM, undefined, false)
    await done
    for (const spy of Object.values(apply)) expect(spy).not.toHaveBeenCalled()
  })

  it.each([UPI, NUMBER])('still applies the rest when %s fails, and reports the failure', async failing => {
    const net = heldFetch()
    const apply = spies()
    const done = loadNewMemberDefaults(apply)
    const rejected = expect(done).rejects.toThrow('offline')
    net.fail(failing)
    await rejected
    net.answer(GYM, { id: 'g' })
    if (failing !== NUMBER) net.answer(NUMBER, { next_number: 7 })
    if (failing !== UPI) net.answer(UPI, { upi_id: 'a@b' })
    await tick()
    expect(apply.gym).toHaveBeenCalled()
    expect(failing === UPI ? apply.nextNumber : apply.upi).toHaveBeenCalled()
  })

  it('reports a network failure of the gym request', async () => {
    const net = heldFetch()
    const apply = spies()
    const done = loadNewMemberDefaults(apply)
    net.fail(GYM)
    await expect(done).rejects.toThrow('offline')
    for (const spy of Object.values(apply)) expect(spy).not.toHaveBeenCalled()
  })
})
