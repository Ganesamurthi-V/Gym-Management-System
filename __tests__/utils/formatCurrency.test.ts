import { describe, expect, it, vi } from 'vitest'

describe('formatCurrency', () => {
  it('gives the same text as a freshly built formatter', async () => {
    const { formatCurrency } = await import('@/lib/utils')
    for (const n of [0, 1, 999, 1500, 100000, 12345678, -1, -250000, 0.5, 1500.49, 1500.75, -99.5]) {
      const fresh = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
      expect(formatCurrency(n)).toBe(fresh.format(n))
    }
  })

  // Building a formatter costs far more than using one, and lists call this for every row.
  it('does not build a formatter per call', async () => {
    let built = 0
    const Real = Intl.NumberFormat
    class Counted extends Real {
      constructor(...args: ConstructorParameters<typeof Real>) { super(...args); built++ }
    }
    vi.resetModules()
    Intl.NumberFormat = Counted as unknown as typeof Real
    try {
      const { formatCurrency } = await import('@/lib/utils')
      built = 0
      formatCurrency(1)
      formatCurrency(2)
      expect(built).toBe(0)
    } finally {
      Intl.NumberFormat = Real
    }
  })
})
