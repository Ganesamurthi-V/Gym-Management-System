import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { gymIsWritable } from '@/lib/subscription-utils'

// The paywall also lives in the database: an owner of a lapsed or deactivated gym must not be
// able to write through PostgREST or an owner RPC. These tests read the canonical schema and the
// migration, so an edit that drops the gate from a policy or function fails here.
const stripComments = (sql: string) => sql.replace(/--[^\n]*/g, '')
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8').replace(/\r\n/g, '\n')
const schema = stripComments(read('supabase-schema.sql'))
const migrationRaw = read('supabase/migrations/20261209140000_owner_paywall_rls.sql')
const migration = stripComments(migrationRaw)

const policies = (sql: string) => (sql.match(/CREATE POLICY[^;]*;/gi) ?? []).map(text => {
  const name = text.match(/CREATE POLICY\s+("[^"]+"|\w+)/i)![1].replace(/"/g, '')
  const table = text.match(/\bON\s+(?:public\.)?(\w+)/i)![1]
  const cmd = (text.match(/\bFOR\s+(SELECT|INSERT|UPDATE|DELETE|ALL)\b/i)?.[1] ?? 'ALL').toUpperCase()
  return { name, table, cmd, text }
})

const GATED = [
  'attendance', 'attendance_devices', 'device_user_map', 'due_payments', 'gamification_awards',
  'gym_event_completions', 'gym_events', 'gym_gamification_settings', 'gym_notices', 'gym_plan_prices',
  'gym_upi_config', 'inventory', 'inventory_sales', 'inventory_units', 'member_portal_activity',
  'members', 'memberships', 'program_assignments', 'workout_programs', 'whatsapp_messages',
  'ai_action_previews', 'ai_connector_audit',
]
// Stay writable for a lapsed owner: their routes (allowWhenExpired, subscription page, support) write
// these with the user token.
const EXEMPT = ['gyms', 'subscription_requests', 'support_tickets', 'admin_messages', 'owner_feedback_prompts']

const all = policies(schema)
const ownerWrite = (t: string) =>
  all.filter(p => p.table === t && p.cmd !== 'SELECT' && /auth\.uid\(\)|owner_gym_writable/.test(p.text)
    // member-side policies are keyed on members.auth_user_id / member_app_allowed, not on gyms.owner_id
    && !/member_app_allowed|auth_user_id/.test(p.text))

describe('owner_gym_writable', () => {
  const fn = schema.match(/CREATE OR REPLACE FUNCTION public\.owner_gym_writable[\s\S]*?\$\$;/)?.[0] ?? ''

  it('exists as a STABLE SECURITY DEFINER function with a pinned search_path', () => {
    expect(fn).not.toBe('')
    expect(fn).toMatch(/SECURITY DEFINER/)
    expect(fn).toMatch(/STABLE/)
    expect(fn).toMatch(/SET search_path = ''/)
    expect(fn).toMatch(/owner_id = auth\.uid\(\)/)
    expect(fn).toMatch(/is_active IS NOT FALSE/)
  })

  it('is granted to authenticated only', () => {
    expect(schema).toMatch(/REVOKE ALL ON FUNCTION public\.owner_gym_writable\(UUID\)\s+FROM PUBLIC, anon;/)
    expect(schema).toMatch(/GRANT EXECUTE ON FUNCTION public\.owner_gym_writable\(UUID\) TO authenticated;/)
  })

  it('is defined once in the schema and once in the migration', () => {
    expect(schema.match(/CREATE OR REPLACE FUNCTION public\.owner_gym_writable/g)).toHaveLength(1)
    expect(migration.match(/CREATE OR REPLACE FUNCTION public\.owner_gym_writable/g)).toHaveLength(1)
  })
})

describe('owner write policies', () => {
  for (const t of GATED) {
    it(`${t}: every owner INSERT/UPDATE/DELETE policy uses owner_gym_writable`, () => {
      const ps = ownerWrite(t)
      expect(ps.length, `${t}: no owner write policy found`).toBeGreaterThan(0)
      for (const p of ps) {
        expect(p.text, `${p.name} on ${t}`).toMatch(/owner_gym_writable\(/)
        expect(p.text, `${p.name} still tests plain ownership`).not.toMatch(/owner_id\s*=/)
      }
    })
  }

  it('SELECT policies are not gated (a lapsed owner can still read)', () => {
    for (const p of all.filter(p => p.cmd === 'SELECT')) {
      expect(p.text, p.name).not.toMatch(/owner_gym_writable/)
    }
  })

  for (const t of EXEMPT) {
    it(`${t}: stays writable for a lapsed owner`, () => {
      for (const p of all.filter(p => p.table === t)) {
        expect(p.text, p.name).not.toMatch(/owner_gym_writable/)
      }
    })
  }

  it('member-side policies are untouched', () => {
    for (const p of all.filter(p => /Members can/.test(p.name))) {
      expect(p.text, p.name).not.toMatch(/owner_gym_writable/)
    }
  })

  it('the migration redefines exactly the gated policies, each once, matching the schema', () => {
    const mig = policies(migration)
    expect(mig.length).toBeGreaterThan(40)
    for (const p of mig) {
      expect(p.text, p.name).toMatch(/owner_gym_writable\(/)
      expect(migration, `${p.name}: no DROP POLICY IF EXISTS`).toMatch(
        new RegExp(`DROP POLICY IF EXISTS\\s+"?${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"?\\s+ON`, 'i'),
      )
      const inSchema = all.filter(s => s.name === p.name && s.table === p.table)
      expect(inSchema, `${p.name} must be defined once in the schema`).toHaveLength(1)
      // Normalised so a policy created inside a guarded EXECUTE '...' (inventory_units only exists on some
      // databases) still compares equal: drop the schema prefix, the closing quote and spacing around parens.
      const norm = (s: string) =>
        s.replace(/\s+/g, ' ').replace(/ ON public\./i, ' ON ').replace(/';$/, ';').replace(/\( /g, '(').replace(/ \)/g, ')')
      expect(norm(inSchema[0].text)).toBe(norm(p.text))
    }
  })
})

describe('owner write RPCs (SECURITY DEFINER bypasses RLS)', () => {
  const GATED_FUNCTIONS = [
    'approve_member_renewal_request',
    'approve_member_due_payment_request',
    'reject_member_renewal_request',
    'evaluate_gym_events',
    'increment_inventory_stock',
    'sell_inventory_item',
  ]
  const body = (sql: string, name: string) => {
    const re = new RegExp(`CREATE (?:OR REPLACE )?FUNCTION (?:public\\.)?${name}\\(([\\s\\S]*?)\\n\\$\\$(?:;| LANGUAGE)`)
    return sql.match(re)?.[0] ?? ''
  }

  for (const name of GATED_FUNCTIONS) {
    it(`${name} refuses a lapsed gym`, () => {
      for (const [where, sql] of [['schema', schema], ['migration', migration]] as const) {
        const text = body(sql, name)
        expect(text, `${name} not found in ${where}`).not.toBe('')
        expect(text).toMatch(/IF NOT public\.owner_gym_writable\(/)
        expect(text).toMatch(/MESSAGE = 'SUBSCRIPTION_REQUIRED'/)
        // the check must come before the first write
        const check = text.search(/owner_gym_writable/)
        const write = text.search(/\b(INSERT INTO|UPDATE\s+(?:public\.)?\w+\s+SET|UPDATE\s+(?:public\.)?\w+\s*$)/m)
        expect(check).toBeGreaterThan(-1)
        if (write > -1) expect(check).toBeLessThan(write)
      }
    })
  }

  it('lapsed-reachable functions are not gated', () => {
    expect(body(schema, 'owner_switch_to_free')).not.toMatch(/owner_gym_writable/)
    expect(body(schema, 'record_owner_activity')).not.toMatch(/owner_gym_writable/)
  })
})

// Same case list as the header of the migration, so SQL and TypeScript can be compared by hand.
// The SQL rule is: is_active IS NOT FALSE AND (status IS NULL
//   OR (status = 'active' AND (ends IS NULL OR ends > now()))
//   OR (status = 'trial' AND trial_end IS NOT NULL AND trial_end > now())).
describe('parity with gymIsWritable (see the header of the migration)', () => {
  const day = 24 * 60 * 60 * 1000
  const at = (d: number) => new Date(Date.now() + d * day).toISOString()
  const cases: Array<[string, Parameters<typeof gymIsWritable>[0], boolean]> = [
    ['trial in date', { plan_type: 'trial', subscription_status: 'trial', is_active: true, trial_ends_at: at(3) }, true],
    ['trial lapsed', { plan_type: 'trial', subscription_status: 'trial', is_active: true, trial_ends_at: at(-1) }, false],
    ['trial with NULL end', { plan_type: 'trial', subscription_status: 'trial', is_active: true, trial_ends_at: null }, false],
    ['paid in date', { plan_type: 'paid', subscription_status: 'active', is_active: true, subscription_ends_at: at(30) }, true],
    ['paid lapsed', { plan_type: 'paid', subscription_status: 'active', is_active: true, subscription_ends_at: at(-1) }, false],
    ['paid lifetime', { plan_type: 'paid', subscription_status: 'active', is_active: true, subscription_ends_at: null }, true],
    ['free', { plan_type: 'free', subscription_status: 'active', is_active: true, subscription_ends_at: null }, true],
    ['expired status', { plan_type: 'paid', subscription_status: 'expired', is_active: true, subscription_ends_at: at(30) }, false],
    ['cancelled', { plan_type: 'paid', subscription_status: 'cancelled', is_active: true, subscription_ends_at: at(30) }, false],
    ['suspended', { plan_type: 'paid', subscription_status: 'suspended', is_active: true, subscription_ends_at: at(30) }, false],
    ['unknown status', { plan_type: 'paid', subscription_status: 'weird', is_active: true, subscription_ends_at: at(30) }, false],
    ['legacy NULL status', { plan_type: 'paid', subscription_status: null, is_active: true, subscription_ends_at: null }, true],
    ['deactivated', { plan_type: 'paid', subscription_status: 'active', is_active: false, subscription_ends_at: at(30) }, false],
    ['NULL is_active', { plan_type: 'paid', subscription_status: 'active', is_active: null, subscription_ends_at: at(30) }, true],
  ]
  for (const [label, gym, expected] of cases) {
    it(label, () => expect(gymIsWritable(gym)).toBe(expected))
  }

  it('every case label appears in the migration header', () => {
    expect(migrationRaw).toMatch(/Parity cases/)
    expect(migrationRaw.match(/^--\s+\S+,\s+\S+,\s+\S+,.*->\s+(true|false)/gm)).toHaveLength(12 + 2)
  })
})
