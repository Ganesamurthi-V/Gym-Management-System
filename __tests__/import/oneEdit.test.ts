/** The linear check must agree with the full distance table it replaced on "0", "1" and "more than 1". */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { oneEditDistance } from '@/lib/import/one-edit'

/** The algorithm column detection used before. */
function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  )
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1])
  return dp[m][n]
}

// The page is a client component, so its alias table is read as text rather than imported.
const page = readFileSync('app/owner/import/page.tsx', 'utf8')
const table = /const COLUMN_ALIASES[^=]*= (\{[\s\S]*?\r?\n\});/.exec(page)![1]
const aliases = [...new Set(Object.values(new Function(`return ${table}`)() as Record<string, string[]>)
  .flat().map(a => a.toLowerCase().replace(/[^a-z0-9]/g, '')))]

// Fixed seed, so a failure repeats.
let seed = 1
const random = (n: number) => { seed = (seed * 48271) % 2147483647; return seed % n }
const letter = () => 'abcdefghijklmnopqrstuvwxyz0123456789'[random(36)]

function edit(s: string): string {
  const i = random(s.length + 1)
  switch (random(4)) {
    case 0: return s.slice(0, i) + letter() + s.slice(i)
    case 1: return s.slice(0, i) + s.slice(i + 1)
    case 2: return s.slice(0, i) + letter() + s.slice(i + 1)
    default: return s.slice(0, i) + (s[i + 1] ?? '') + (s[i] ?? '') + s.slice(i + 2)
  }
}

const capped = (a: string, b: string) => Math.min(levenshtein(a, b), 2)

describe('oneEditDistance', () => {
  it('agrees with the full table on every alias with random edits', () => {
    expect(aliases.length).toBeGreaterThan(200)
    const seen = [0, 0, 0]
    for (const alias of aliases) {
      for (let k = 0; k < 20; k++) {
        let text = alias
        for (let e = random(4); e > 0; e--) text = edit(text)
        const other = k % 5 === 0 ? aliases[random(aliases.length)] : alias
        const expected = capped(text, other)
        seen[expected]++
        expect([text, other, oneEditDistance(text, other)]).toEqual([text, other, expected])
        expect([other, text, oneEditDistance(other, text)]).toEqual([other, text, expected])
      }
    }
    expect(Math.min(...seen)).toBeGreaterThan(500)
  })

  it('calls an adjacent swap more than one edit', () => {
    expect(oneEditDistance('mobile', 'mobiel')).toBe(2)
    expect(oneEditDistance('', 'a')).toBe(1)
    expect(oneEditDistance('', '')).toBe(0)
  })
})
