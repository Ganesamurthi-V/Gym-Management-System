/**
 * Pure `apply` functions for the product page (components/inventory/InventoryDetailClient).
 * Every number is an absolute value computed when the user tapped, so applying twice is harmless.
 */
import { GymFlowAPIError } from '@/lib/api/client'
import { patchById, removeById, upsertBy } from '@/lib/optimistic/core'

type View<P, S> = { product: P; sales: S[] }
type Stocked = { initial_stock: number }

/** Stock left after selling, never below zero. */
export function stockAfterSale(stock: number, quantity: number): number {
  return Math.max(0, stock - quantity)
}

export function withSale<P extends Stocked, S extends { id: string }, V extends View<P, S>>(view: V, sale: S, stock: number): V {
  return { ...view, product: { ...view.product, initial_stock: stock }, sales: upsertBy(view.sales, sale) }
}

export function withoutSale<P extends Stocked, S extends { id: string }, V extends View<P, S>>(view: V, saleId: string, stock: number): V {
  return { ...view, product: { ...view.product, initial_stock: stock }, sales: removeById(view.sales, saleId) }
}

export function withProduct<V extends { product: object }>(view: V, fields: Partial<V['product']>): V {
  return { ...view, product: { ...view.product, ...fields } }
}

export function withVariant<R extends { id: string }, V extends { siblings: R[] }>(view: V, row: R): V {
  return { ...view, siblings: upsertBy(view.siblings, row, 'end') }
}

/** The list also shows this product, so keep its own entry in step with `product`. */
export function siblingRows<R extends { id: string }>(siblings: R[], product: R): R[] {
  return patchById(siblings, product.id, product)
}

/**
 * The inventory routes answer with `{ error: 'text' }` or `{ error: { code, message } }`.
 * UNKNOWN makes the toast say "could not save" instead of showing internals.
 */
export function inventoryError(status: number, body: unknown): GymFlowAPIError {
  const error = (body as { error?: unknown } | null)?.error
  if (typeof error === 'string' && error !== 'Internal error') return new GymFlowAPIError(status, 'SERVER_MESSAGE', error)
  const { code, message } = (error ?? {}) as { code?: string; message?: string }
  if (message) return new GymFlowAPIError(status, code ?? 'SERVER_MESSAGE', message)
  return new GymFlowAPIError(status, 'UNKNOWN', `HTTP ${status}`)
}

/**
 * Wait for a cache-clearing server action, but never for ever and never fail the save over it.
 * Next.js never resolves a server action's promise if the user navigates while it is in flight,
 * and the inventory routes already clear the same keys themselves.
 */
export async function settleWithin(action: Promise<unknown>, ms = 4000): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    action.catch(() => {}),
    new Promise<void>((resolve) => { timer = setTimeout(resolve, ms) }),
  ])
  clearTimeout(timer)
}
