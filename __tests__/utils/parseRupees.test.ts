import { describe, expect, it } from 'vitest'
import { parseRupees } from '@/lib/utils'
import { normalizeAmount } from '@/lib/import/normalizers'

describe('parseRupees', () => {
  it.each([['1500', 1500], [' 0 ', 0], ['1500.00', 1500], ['007', 7]])('%s is %i', (typed, n) => expect(parseRupees(typed)).toBe(n))
  it.each(['1500.75', '1e3', '-5', '', 'abc', '1,500', '999999999'])('refuses "%s"', (typed) => expect(parseRupees(typed)).toBeNull())
})

describe('normalizeAmount (import)', () => {
  it.each([
    ['1500', 1500], ['1,500', 1500], ['1,500.00', 1500], ['1500.5', 1501], ['Rs. 1,500/-', 1500], ['₹ 12 000', 12000], ['1,00,000', 100000], ['', 0], ['free', 0],
  ])('"%s" is %i', (raw, n) => expect(normalizeAmount(raw)).toBe(n))
})
