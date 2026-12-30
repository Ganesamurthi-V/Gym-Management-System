/**
 * WhatsApp reminders go to members.phone, so only the gym desk may change it. The RPC is callable with a
 * member login, so leaving the field out of the form is not enough.
 */
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')

function updateMyDetails(sql: string): string {
  const start = sql.indexOf('CREATE OR REPLACE FUNCTION public.update_my_details(')
  expect(start).toBeGreaterThan(-1)
  return sql.slice(start, sql.indexOf('\n$$;', start))
}

describe('update_my_details', () => {
  const schema = updateMyDetails(read('supabase-schema.sql'))

  it('is the same in the schema and the migration', () => {
    expect(updateMyDetails(read('supabase/migrations/20261230120000_member_edit_details.sql'))).toBe(schema)
  })

  it('checks the email format, not only its length', () => {
    expect(schema).toContain("btrim(p_email) !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'")
  })

  it('cannot change the phone number', () => {
    expect(schema).not.toMatch(/\bp_phone\b|\bphone\s*=/)
  })
})
