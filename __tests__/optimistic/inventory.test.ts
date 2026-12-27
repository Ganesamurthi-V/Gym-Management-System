import { describe, expect, it, vi } from 'vitest'
import { applyPatches, dropPatch, settlePatch, tempId, type Patch } from '@/lib/optimistic/core'
import { optimisticErrorMessage } from '@/lib/optimistic/errors'
import {
  inventoryError, settleWithin, siblingRows, stockAfterSale, withProduct, withSale, withVariant, withoutSale,
} from '@/lib/optimistic/inventory'

const server = {
  product: { id: 'p', initial_stock: 5, selling_price: 100 },
  sales: [{ id: 's1', quantity: 2 }],
  siblings: [{ id: 'p', initial_stock: 5 }],
}
type View = typeof server
const patch = (id: number, apply: Patch<View>['apply']): Patch<View> => ({ id, key: 'stock', apply, status: 'pending' })

describe('selling', () => {
  const row = { id: tempId(), quantity: 3 }
  const stock = stockAfterSale(server.product.initial_stock, 3)
  const apply = (v: View) => withSale(v, row, stock)

  it('drops stock and adds the sale once, however often it is applied', () => {
    const once = apply(server)
    expect(once.product.initial_stock).toBe(2)
    expect(apply(once)).toEqual(once)
    expect(once.sales.map(s => s.id)).toEqual([row.id, 's1'])
  })

  it('never shows negative stock', () => {
    expect(stockAfterSale(1, 4)).toBe(0)
  })

  it('rollback restores stock and removes the row', () => {
    expect(applyPatches(server, dropPatch([patch(1, apply)], 1))).toEqual(server)
  })

  it('takes the stock the server reports', () => {
    const settled = settlePatch([patch(1, apply)], 1, v => withSale(v, row, 1))
    expect(applyPatches(server, settled).product.initial_stock).toBe(1)
  })
})

it('deleting a sale restores stock and rolls back exactly', () => {
  const apply = (v: View) => withoutSale(v, 's1', 7)
  const next = apply(server)
  expect(next.product.initial_stock).toBe(7)
  expect(next.sales).toEqual([])
  expect(apply(next)).toEqual(next)
  expect(applyPatches(server, [])).toBe(server)
})

it('keeps the variant list in step with the edited product and appends a new variant once', () => {
  const edited = withProduct(server, { initial_stock: 9 })
  expect(siblingRows(edited.siblings, edited.product)[0].initial_stock).toBe(9)
  const added = withVariant(edited, { id: 'v2', initial_stock: 1 })
  expect(withVariant(added, { id: 'v2', initial_stock: 1 }).siblings.map(s => s.id)).toEqual(['p', 'v2'])
})

describe('inventoryError', () => {
  it('shows the server text from both response shapes', () => {
    expect(optimisticErrorMessage(inventoryError(400, { error: 'Insufficient stock. Available: 1' })))
      .toBe('Insufficient stock. Available: 1')
    expect(optimisticErrorMessage(inventoryError(403, { error: { code: 'FORBIDDEN', message: 'Not your product' } })))
      .toBe('Not your product')
  })

  it('hides internals for non-JSON bodies and bare internal errors', () => {
    for (const err of [inventoryError(502, null), inventoryError(500, { error: 'Internal error' })]) {
      expect(err.code).toBe('UNKNOWN')
      expect(optimisticErrorMessage(err)).not.toContain('500')
    }
  })
})

it('settleWithin resolves when the server action rejects or never answers', async () => {
  await expect(settleWithin(Promise.reject(new Error('x')))).resolves.toBeUndefined()
  vi.useFakeTimers()
  const waiting = settleWithin(new Promise(() => {}))
  await vi.advanceTimersByTimeAsync(4000)
  await expect(waiting).resolves.toBeUndefined()
  vi.useRealTimers()
})
