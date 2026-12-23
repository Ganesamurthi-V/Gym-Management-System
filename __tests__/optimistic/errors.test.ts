import { describe, expect, it } from 'vitest'
import { GymFlowAPIError } from '@/lib/api/client'
import { ActionError, optimisticErrorMessage, unwrapAction, whenReachable } from '@/lib/optimistic/errors'

describe('optimistic errors', () => {
  it('shows our own messages', () => {
    expect(optimisticErrorMessage(new GymFlowAPIError(409, 'CONFLICT', 'GF0001 is already taken'))).toBe('GF0001 is already taken')
    expect(optimisticErrorMessage(new ActionError('Device not found'))).toBe('Device not found')
  })

  it('never shows browser, framework or bare HTTP text', () => {
    for (const err of [
      new TypeError('Failed to fetch'), new GymFlowAPIError(0, 'NETWORK_ERROR', 'x'), new GymFlowAPIError(502, 'UNKNOWN', 'HTTP 502'),
      new Error('An unexpected response was received from the server.'), 'boom', undefined,
    ]) expect(optimisticErrorMessage(err)).toMatch(/your change was undone/)
  })

  it('turns a failed action result into a throw and passes a good one through', () => {
    expect(() => unwrapAction({ success: false, error: 'Nope' })).toThrow('Nope')
    expect(() => unwrapAction({ ok: false })).toThrow(ActionError)
    expect(unwrapAction({ ok: true })).toEqual({ ok: true })
    expect(unwrapAction({ success: true, id: 1 } as { success: boolean; id: number })).toEqual({ success: true, id: 1 })
  })

  it('refreshes at once when the server answered with an error', async () => {
    await expect(whenReachable(new GymFlowAPIError(500, 'X', 'x'))).resolves.toBeUndefined()
  })
})
