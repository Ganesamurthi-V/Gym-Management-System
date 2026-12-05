import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { renewalEndDate, renewalStartDate } from '@/lib/renewal/dates'

// Source guards for the Razorpay tables and functions (there is no SQL test harness). They run on
// the migration and on the canonical schema, which must describe the same end state.
const read = (f: string) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const files = {
  migration: read('supabase/migrations/20261203100000_razorpay_member_payments.sql'),
  schema: read('supabase-schema.sql'),
}

const body = (sql: string, name: string) => {
  const start = sql.search(new RegExp(`CREATE (OR REPLACE )?FUNCTION public\\.${name}\\(`))
  expect(start, `${name} definition`).toBeGreaterThan(-1)
  return sql.slice(start, sql.indexOf('\n$$;', start))
}

const SERVICE_ONLY = [
  ['attach_razorpay_order', 'UUID, TEXT'],
  ['apply_razorpay_payment', 'TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, BIGINT'],
  ['record_razorpay_adjustment', 'TEXT, BIGINT, BOOLEAN'],
] as const
// begin_member_online_payment gained the idempotency key in 20261205100000; the canonical file has that end state.
const authenticated = (label: string) => [
  ['begin_member_online_payment', label === 'schema' ? 'TEXT, TEXT, INTEGER, UUID' : 'TEXT, TEXT, INTEGER'],
  ['get_owner_razorpay_status', ''],
] as const
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

for (const [label, sql] of Object.entries(files)) {
  describe(`razorpay SQL (${label})`, () => {
    for (const [name] of [...SERVICE_ONLY, ...authenticated(label)]) {
      it(`${name} is SECURITY DEFINER with an empty search_path and takes no gym or member id`, () => {
        const b = body(sql, name)
        expect(b).toContain('SECURITY DEFINER')
        expect(b).toContain("SET search_path = ''")
        expect(b).not.toMatch(/p_(gym|member)_id/)
      })
    }

    for (const [name, args] of SERVICE_ONLY) {
      it(`${name} is service role only`, () => {
        expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${name}\\(${esc(args)}\\) FROM PUBLIC, anon, authenticated;`))
        expect(sql).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${name}\\(${esc(args)}\\) TO service_role;`))
        expect(sql).not.toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${name}\\([^)]*\\)\\s+TO (authenticated|anon|public)`, 'i'))
      })
    }

    for (const [name, args] of authenticated(label)) {
      it(`${name} derives the caller from auth.uid() and is granted to authenticated only`, () => {
        expect(body(sql, name)).toContain('auth.uid()')
        expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${name}\\(${esc(args)}\\) FROM PUBLIC, anon;`))
        expect(sql).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${name}\\(${esc(args)}\\) TO authenticated;`))
      })
    }

    it('token table is closed to every client role', () => {
      expect(sql).toMatch(/REVOKE ALL ON public\.gym_razorpay_accounts FROM PUBLIC, anon, authenticated;/)
      expect(sql).not.toMatch(/GRANT [A-Z, ]+ ON public\.gym_razorpay_accounts TO (authenticated|anon)/)
      expect(sql).not.toMatch(/CREATE POLICY [^;]*ON (public\.)?gym_razorpay_accounts FOR SELECT/)
    })

    it('attempts are read-only to clients, with the same-gym member key', () => {
      expect(sql).toMatch(/GRANT SELECT ON public\.razorpay_payment_attempts TO authenticated;/)
      expect(sql).not.toMatch(/ON (public\.)?razorpay_payment_attempts FOR (INSERT|UPDATE|DELETE|ALL)/)
      expect(sql).toContain('fk_razorpay_payment_attempts_member_same_gym')
      expect(sql).toMatch(/razorpay_order_id\s+TEXT\s+UNIQUE/)
      expect(sql).toMatch(/razorpay_payment_id\s+TEXT\s+UNIQUE/)
    })

    it('apply_razorpay_payment locks the attempt and the member, and accepts expired rows', () => {
      const b = body(sql, 'apply_razorpay_payment')
      expect(b).toMatch(/WHERE a\.razorpay_order_id = p_order_id\s+FOR UPDATE;/)
      expect(b).toMatch(/FROM public\.members m[\s\S]*FOR UPDATE;/)
      expect(b).toContain("v_att.status NOT IN ('created', 'expired')")
      expect(b).toContain("'already_applied'")
      expect(b).toContain("'second_payment'")
      // Existing CHECK values only: card for card, everything else upi.
      expect(b).toContain("CASE WHEN p_method = 'card' THEN 'card' ELSE 'upi' END")
    })

    it('uses the IST day and the same renewal date rule as lib/renewal/dates.ts', () => {
      const b = body(sql, 'apply_razorpay_payment')
      expect(b).toContain("(now() AT TIME ZONE 'Asia/Kolkata')::date")
      expect(b).toContain('CASE WHEN v_latest IS NOT NULL AND v_latest >= v_today THEN v_latest + 1 ELSE v_today END')
      expect(b).toContain('(v_start + make_interval(months => v_att.months))::date')
    })

    it('get_member_renewal_options reports online for an active connection only', () => {
      const b = body(sql, 'get_member_renewal_options')
      expect(b).toMatch(/'online', EXISTS \(\s*SELECT 1 FROM public\.gym_razorpay_accounts a WHERE a\.gym_id = v_gym_id AND a\.status = 'active'/)
    })
  })
}

const idempotencyFiles = {
  migration: read('supabase/migrations/20261205100000_razorpay_idempotent_checkout.sql'),
  schema: files.schema,
}
for (const [label, sql] of Object.entries(idempotencyFiles)) {
  describe(`razorpay idempotent checkout SQL (${label})`, () => {
    it('keeps one attempt per member per key', () => {
      expect(sql).toMatch(/idempotency_key\s+UUID/)
      expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS uq_razorpay_payment_attempts_member_idempotency\s+ON (public\.)?razorpay_payment_attempts \(member_id, idempotency_key\) WHERE idempotency_key IS NOT NULL;/)
    })

    it('replaces the 3-argument function and grants the new one to authenticated only', () => {
      expect(sql).toContain('DROP FUNCTION IF EXISTS public.begin_member_online_payment(TEXT, TEXT, INTEGER);')
      expect(sql).toContain('REVOKE ALL ON FUNCTION public.begin_member_online_payment(TEXT, TEXT, INTEGER, UUID) FROM PUBLIC, anon;')
      expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.begin_member_online_payment(TEXT, TEXT, INTEGER, UUID) TO authenticated;')
    })

    it('locks the member, replays a key to the same order, and never reuses a key for another payment', () => {
      const b = body(sql, 'begin_member_online_payment')
      expect(b).toMatch(/WHERE m\.auth_user_id = auth\.uid\(\)\s+LIMIT 1\s+FOR UPDATE;/)
      expect(b).toContain('WHERE a.member_id = v_member.id AND a.idempotency_key = p_idempotency_key;')
      expect(b).toContain("MESSAGE = 'IDEMPOTENCY_MISMATCH'")
      expect(b).toContain("MESSAGE = 'ALREADY_PAID'")
      expect(b).toContain("ELSIF v_prior.status = 'created' AND v_prior.razorpay_account_id = v_account THEN")
      expect(b).toContain("'orderId', v_order")
      expect(b).toMatch(/v_amount, v_amount::bigint \* 100, v_account, p_idempotency_key\)/)
    })
  })
}

describe('renewal date rule the SQL mirrors', () => {
  // The SQL comment claims parity with date-fns; these are the cases it relies on.
  it('covered member starts the day after the latest end, lapsed member starts today', () => {
    expect(renewalStartDate('2026-12-10', '2026-12-03')).toBe('2026-12-11')
    expect(renewalStartDate('2026-12-03', '2026-12-03')).toBe('2026-12-04')
    expect(renewalStartDate('2026-12-02', '2026-12-03')).toBe('2026-12-03')
    expect(renewalStartDate(null, '2026-12-03')).toBe('2026-12-03')
  })
  it('month ends clamp like Postgres date + interval', () => {
    expect(renewalEndDate('2027-01-31', 1)).toBe('2027-02-28')
    expect(renewalEndDate('2028-01-31', 1)).toBe('2028-02-29')
    expect(renewalEndDate('2026-11-30', 3)).toBe('2027-02-28')
  })
})

// Custom-length plans (20261206100000): the canonical schema and the migration agree.
const customFiles = {
  migration: read('supabase/migrations/20261206100000_custom_length_plans.sql'),
  schema: files.schema,
}
for (const [label, sql] of Object.entries(customFiles)) {
  describe(`custom-length plans SQL (${label})`, () => {
    it('lets memberships, renewal requests and online payments hold a custom plan of 1 to 24 months', () => {
      expect(sql).toMatch(/plan IN \('monthly', 'quarterly', 'annual', 'custom'\)/)
      expect((sql.match(/duration IN \('monthly', 'quarterly', 'annual', 'custom'\)/g) ?? []).length).toBe(2)
      expect((sql.match(/months BETWEEN 1 AND 24\)/g) ?? []).length).toBe(2)
      expect(sql).not.toMatch(/months IN \(1, 3, 12\)/)
    })

    it('offers a custom plan with its own month count, only 1 to 24', () => {
      const b = body(sql, 'renewal_plan_options')
      expect(b).toContain("WHEN 'custom' THEN CASE")
      expect(b).toContain("(e.elem->>'customDurationMonths') ~ '^[0-9]{1,2}$'")
      expect(b).toContain("(e.elem->>'customDurationMonths')::int BETWEEN 1 AND 24")
      expect(b).toContain('WHERE t.months IS NOT NULL')
    })
  })
}
