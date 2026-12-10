import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// "Today's Collection" must be money actually taken today, the same rule as get_gym_reports(): what was
// paid at sale (net of due_amount) plus dues collected today, by IST day of created_at, imports excluded.
const root = join(__dirname, '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n')
const fnBody = (sql: string) => {
  const start = sql.indexOf('CREATE OR REPLACE FUNCTION get_gym_dashboard(')
  expect(start).toBeGreaterThanOrEqual(0)
  const end = sql.indexOf('$$ LANGUAGE plpgsql', start)
  // Trailing spaces differ between the two files; nothing else may.
  return sql.slice(start, end).replace(/[ \t]+$/gm, '')
}

const schema = read('supabase-schema.sql')
const migration = read('supabase/migrations/20261210120000_dashboard_today_collection.sql')
const page = read('app/owner/dashboard/page.tsx')

describe('dashboard today collection', () => {
  it('counts dues payments and only the paid part of a sale, by IST day of entry', () => {
    const body = fnBody(schema)
    expect(body).toContain('FROM due_payments dp')
    expect(body).toContain('SUM(ms.amount + ms.admission_fee - ms.due_amount)')
    expect(body).toContain("(p_today::timestamp AT TIME ZONE 'Asia/Kolkata')")
    expect(body).not.toContain('start_date = p_today')
  })

  it('excludes imported memberships like lib/payments/import-membership.ts', () => {
    expect(fnBody(schema)).toContain("ms.created_at = (ms.start_date::timestamp AT TIME ZONE 'UTC')")
    expect(fnBody(schema)).toContain('mb.is_imported')
  })

  it('migration and canonical schema define the same function', () => {
    const strip = (s: string) => s.replace(/^\s*--.*$/gm, '').replace(/\s+/g, ' ')
    expect(strip(fnBody(migration))).toBe(strip(fnBody(schema)))
  })

  it('the JS fallback uses the same rule', () => {
    expect(page).toContain(".from('due_payments').select('amount')")
    expect(page).toContain("- (p.due_amount ?? 0)")
    expect(page).toContain(".gte('created_at', dayStart).lt('created_at', dayEnd)")
    expect(page).not.toContain(".eq('start_date', today)")
  })
})
