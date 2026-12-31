/**
 * Integration tests for the WhatsApp automation engine (lib/whatsapp/automation.ts).
 *
 * These run the real scheduler against an in-memory fake of Supabase and a mocked
 * template sender, advancing a fake clock day by day. They prove the two headline
 * fixes end-to-end:
 *
 *   B1 — payment_due_reminder sends every 3 days (max 7), NOT every day.
 *   B2 — cancelReminderCycles actually stops a cycle, even when a reminder was
 *        already sent on the same day (partial unique index lets the 'cancelled'
 *        sentinel row through).
 *
 * plus the surrounding guarantees: same-day dedup, expiry cadence, renewal
 * cancellation, welcome idempotency, and birthday once-per-year.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { format } from 'date-fns'

// ─── Shared mock state (hoisted so the vi.mock factories can see it) ──────────

const h = vi.hoisted(() => {
  return {
    store: { 
      gyms: [] as any[], 
      members: [] as any[], 
      whatsapp_automation_logs: [] as any[],
      whatsapp_send_queue: [] as any[],
      attendance: [] as any[],
      gym_gamification_settings: [] as any[],
    },
    sendMock: vi.fn(),
    /** null = the real enable-list (empty by default); an array = pretend these are enabled. */
    enabledGamification: null as string[] | null,
    /** PostgREST cuts every select at this many rows. */
    maxRows: Infinity,
    /** Database requests made so far. */
    requests: 0,
    /** Make a select on this table fail when it matches. */
    failRead: null as ((table: string, eqs: Record<string, unknown>) => boolean) | null,
    /** Runs right before an insert, to plant a row another run got in first. */
    beforeInsert: null as ((table: string) => void) | null,
    /** Arguments of every kickDrain call, with the queue length at that moment. */
    kicks: [] as { args: any[]; queued: number }[],
    autoDrain: true,
    /** Enforce the queue's one-active-row index too (off where a test relies on the clock standing still). */
    queueUnique: false,
  }
})

vi.mock('@/lib/whatsapp/sender', () => ({
  sendWhatsAppTemplate: (...args: any[]) => h.sendMock(...args),
}))

// The gamification enable-list ships empty. Tests that need a template "approved" set
// h.enabledGamification; everything else runs against the real list.
vi.mock('@/config/whatsapp', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    isGamificationTemplateEnabled: (id: string) =>
      h.enabledGamification ? h.enabledGamification.includes(id) : actual.isGamificationTemplateEnabled(id),
  }
})

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => makeFakeClient(),
}))

// The automation module checks SUPABASE_URL/SERVICE_ROLE_KEY before calling
// createClient (which is mocked above). Set dummy values so the guard passes.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321'
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-role-key'

vi.mock('@/lib/whatsapp/queue', async (importOriginal) => {
  const actual = await importOriginal<any>()
  return {
    ...actual,
    kickDrain: async (...args: any[]) => {
      h.kicks.push({ args, queued: h.store.whatsapp_send_queue.length })
      if (!h.autoDrain) return true
      const supabase = makeFakeClient()
      // Drain the queue fully until empty.
      // drainSendQueue handles 5 at a time, so loop if needed.
      let remaining = 1
      while (remaining > 0) {
        const stats = await actual.drainSendQueue({
          supabase,
          sender: (...args: any[]) => h.sendMock(...args),
          takeToken: async () => ({ success: true, remaining: 100 }),
          reschedule: async () => false,
        })
        remaining = stats.remaining
      }
      return true
    }
  }
})

// ─── Minimal in-memory Supabase query builder ────────────────────────────────

let seqCounter = 0
function stamp(): string {
  // Align sent_at with the LOCAL date used by the engine's `today` so date-only
  // comparisons are internally consistent regardless of the test runner's TZ.
  // A monotonic millisecond field guarantees insertion order == sort order, which
  // real Postgres NOW() gives us for free (the fake clock is day-granular).
  const ms = String(seqCounter++ % 1000).padStart(3, '0')
  return `${format(new Date(), 'yyyy-MM-dd')}T12:00:00.${ms}Z`
}

/** The two partial unique indexes the automation relies on. */
function violatesUnique(table: string, row: any, others: any[]): boolean {
  // One 'sent' row per member+template+day.
  if (row.status === 'sent') {
    const day = row.sent_at.slice(0, 10)
    return others.some(
      r => r.status === 'sent'
        && r.member_id === row.member_id
        && r.template_name === row.template_name
        && String(r.sent_at).slice(0, 10) === day,
    )
  }
  // One active queue row per member+template+cycle.
  if (h.queueUnique && table === 'whatsapp_send_queue' && row.status === 'pending') {
    return others.some(
      r => (r.status === 'pending' || r.status === 'sending')
        && r.member_id === row.member_id
        && r.template_name === row.template_name
        && r.cycle_key === row.cycle_key,
    )
  }
  return false
}

class FakeQuery {
  private filters: Array<(r: any) => boolean> = []
  private _orders: { col: string; ascending: boolean }[] = []
  private _eqs: Record<string, unknown> = {}
  private _limit: number | null = null
  private _range: [number, number] | null = null
  private _mode: 'select' | 'insert' | 'update' = 'select'
  private _row: any = null
  private _updates: any = null
  private _single = false

  constructor(private store: Record<string, any[]>, private table: string) {}

  select() { return this }
  single() { this._single = true; return this }
  maybeSingle() { this._single = true; return this }
  update(row: any) { this._mode = 'update'; this._updates = row; return this }
  eq(col: string, val: unknown) { this._eqs[col] = val; this.filters.push(r => r[col] === val); return this }
  gte(col: string, val: string) { this.filters.push(r => r[col] >= val); return this }
  gt(col: string, val: string) { this.filters.push(r => r[col] > val); return this }
  lt(col: string, val: string) { this.filters.push(r => r[col] < val); return this }
  lte(col: string, val: string) { this.filters.push(r => r[col] <= val); return this }
  in(col: string, vals: unknown[]) { this.filters.push(r => vals.includes(r[col])); return this }
  not(col: string, _op: string, _val: unknown) {
    this.filters.push(r => r[col] !== null && r[col] !== undefined)
    return this
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this._orders.push({ col, ascending: opts?.ascending !== false })
    return this
  }
  limit(n: number) { this._limit = n; return this }
  range(from: number, to: number) { this._range = [from, to]; return this }
  insert(row: any) { this._mode = 'insert'; this._row = row; return this }

  private runSelect() {
    if (h.failRead?.(this.table, this._eqs)) return { data: null, error: { message: 'connection reset' } }
    let rows = (this.store[this.table] ?? []).filter(r => this.filters.every(f => f(r)))
    if (this._orders.length) {
      rows = rows.slice().sort((a, b) => {
        for (const { col, ascending } of this._orders) {
          if (a[col] < b[col]) return ascending ? -1 : 1
          if (a[col] > b[col]) return ascending ? 1 : -1
        }
        return 0
      })
    }
    if (this._limit != null) rows = rows.slice(0, this._limit)
    if (this._range) rows = rows.slice(this._range[0], this._range[1] + 1)
    rows = rows.slice(0, h.maxRows)
    return { data: this._single ? (rows[0] ?? null) : rows, error: null }
  }

  private runInsert() {
    h.beforeInsert?.(this.table)
    const table = this.store[this.table]
    const added: any[] = []
    // One statement: a conflict on any row rejects all of them.
    for (const source of Array.isArray(this._row) ? this._row : [this._row]) {
      const row = { ...source }
      if (!row.sent_at) row.sent_at = stamp()
      if (!row.id) row.id = `log_${table.length + added.length + 1}`

      if (this.table === 'whatsapp_send_queue') {
        // Postgres defaults
        if (row.attempts === undefined) row.attempts = 0
        if (row.max_attempts === undefined) row.max_attempts = 3
        if (!row.scheduled_at) row.scheduled_at = new Date(Date.now() - 1000).toISOString()
      }

      if (violatesUnique(this.table, row, [...table, ...added])) {
        return { data: null, error: { message: 'duplicate key value violates unique constraint' } }
      }
      added.push(row)
    }

    table.push(...added)
    return { data: this._single ? added[0] : added, error: null }
  }

  private runUpdate() {
    const rows = (this.store[this.table] ?? []).filter(r => this.filters.every(f => f(r)))
    for (const r of rows) Object.assign(r, this._updates)
    return { data: this._single ? (rows[0] ?? null) : rows, error: null }
  }

  private run() {
    if (this._mode === 'insert') return this.runInsert()
    if (this._mode === 'update') return this.runUpdate()
    return this.runSelect()
  }

  // Thenable so `await query...` and `await query.insert(...)` both work.
  then(resolve: (v: any) => void, reject?: (e: unknown) => void) {
    h.requests++
    try { resolve(this.run()) } catch (e) { reject ? reject(e) : Promise.reject(e) }
  }
}

function makeFakeClient() {
  return { from: (table: string) => new FakeQuery(h.store, table) }
}

// ─── Test harness ─────────────────────────────────────────────────────────────

// Import AFTER mocks are registered.
import {
  runDailyWhatsAppAutomation,
  runImportBatchAutomation,
  cancelReminderCycles,
  sendWelcomeMessage,
  sendPrizeAwardedMessage,
} from '@/lib/whatsapp/automation'
import { drainSendQueue, enqueueSend, enqueueSends } from '@/lib/whatsapp/queue'
import { finalizeSendRow } from '@/lib/whatsapp/finalize'
import {
  MAX_REMINDER_SENDS,
  REMINDER_WINDOW_DAYS,
  daysUntil,
  isExpiringInWindow,
  isExpiredWithinWindow,
  isBirthdayToday,
  decideScheduledSend,
} from '@/lib/whatsapp/scheduling'
import { isExpiredBeyondReminderWindow } from '@/lib/whatsapp/reminderWindow'
import { todayIST } from '@/lib/utils'
import { formatMemberId } from '@/types'
import type { TemplateId, TemplateContext, SendResult } from '@/types/whatsapp'

const DAY = 86_400_000
const START = Date.UTC(2026, 6, 6, 12, 0, 0) // 2026-07-06 12:00 UTC

function setDay(n: number) { vi.setSystemTime(new Date(START + n * DAY)) }
function label(n: number) { return format(new Date(START + n * DAY), 'yyyy-MM-dd') }

function sendCountFor(template: string) {
  return h.sendMock.mock.calls.filter(c => c[0] === template).length
}
function logsFor(template: string) {
  return h.store.whatsapp_automation_logs.filter(r => r.template_name === template)
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'x'.repeat(120)

  h.store.gyms = [{ id: 'gym-1', name: 'Iron Temple', onboarding_completed: true, is_active: true, subscription_status: 'active', whatsapp_enabled: true }]
  h.store.members = []
  h.store.whatsapp_automation_logs = []
  h.store.whatsapp_send_queue = []
  h.store.attendance = []
  h.store.gym_gamification_settings = []
  h.enabledGamification = null
  h.maxRows = Infinity
  h.requests = 0
  h.failRead = null
  h.beforeInsert = null
  h.kicks = []
  h.autoDrain = true
  h.queueUnique = false
  h.sendMock.mockReset()
  h.sendMock.mockImplementation(async (template: string) => ({
    success: true,
    messageId: `wamid.${template}.${seqCounter}`,
  }))
  seqCounter = 0

  vi.useFakeTimers()
  setDay(0)
})

afterEach(() => {
  vi.useRealTimers()
})

function addMember(overrides: Partial<any> = {}) {
  const member = {
    id: overrides.id ?? 'mem-1',
    gym_id: 'gym-1',
    name: overrides.name ?? 'Arjun',
    phone: overrides.phone ?? '9876543210',
    date_of_birth: overrides.date_of_birth ?? null,
    pending_amount: overrides.pending_amount ?? 0,
    memberships: overrides.memberships ?? [],
  }
  h.store.members.push(member)
  return member
}

// ═══════════════════════════════════════════════════════════════════════════
// B1 — payment_due_reminder cadence
// ═══════════════════════════════════════════════════════════════════════════

describe('B1: payment_due_reminder sends every 3 days, not daily', () => {
  it('sends on days 0, 3, 6, 9 over a 10-day run (4 sends, not 10)', async () => {
    addMember({ pending_amount: 500 })

    for (let day = 0; day < 10; day++) {
      setDay(day)
      await runDailyWhatsAppAutomation()
    }

    expect(sendCountFor('payment_due_reminder')).toBe(4)
  })

  it('caps a persistent due at 7 reminders over a long run', async () => {
    addMember({ pending_amount: 500 })

    for (let day = 0; day < 40; day++) {
      setDay(day)
      await runDailyWhatsAppAutomation()
    }

    expect(sendCountFor('payment_due_reminder')).toBe(7)
  })

  it('keeps the whole cycle under a single stable cycle_key', async () => {
    addMember({ pending_amount: 500 })
    for (let day = 0; day < 10; day++) {
      setDay(day)
      await runDailyWhatsAppAutomation()
    }
    const keys = new Set(logsFor('payment_due_reminder').filter(r => r.status === 'sent').map(r => r.cycle_key))
    expect(keys.size).toBe(1)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// Transient vs permanent send failures
// ═══════════════════════════════════════════════════════════════════════════

describe('send failures: transient retries, permanent consumes a slot', () => {
  const sentCount = (t: string) => logsFor(t).filter(r => r.status === 'sent').length

  // The next day's retry is for a queue that gave up; this fake would otherwise hold its retry until then.
  const giveUpQueuedRetries = () => h.store.whatsapp_send_queue.forEach(r => { r.status = 'failed' })

  it('does not send again the next day when the queue retry succeeded', async () => {
    addMember({ pending_amount: 500 })
    h.sendMock.mockResolvedValueOnce({ success: false, httpStatus: 429, error: 'HTTP 429' })
    await runDailyWhatsAppAutomation()

    vi.setSystemTime(new Date(START + 10 * 60_000))
    await drainSendQueue({
      supabase: makeFakeClient() as any,
      sender: (...args: any[]) => h.sendMock(...args),
      takeToken: async () => ({ success: true, remaining: 100 }),
      reschedule: async () => false,
    })
    setDay(1)
    await runDailyWhatsAppAutomation()

    expect(h.sendMock).toHaveBeenCalledTimes(2) // the 429, then its retry
    expect(sentCount('payment_due_reminder')).toBe(1)
  })

  it('does NOT consume a slot on a transient failure and retries the next day', async () => {
    addMember({ pending_amount: 500 })

    // Day 0 — transient failure (thrown exception → no httpStatus).
    h.sendMock.mockResolvedValueOnce({ success: false, error: 'network timeout' })
    setDay(0)
    await runDailyWhatsAppAutomation()

    const rows = logsFor('payment_due_reminder')
    expect(rows.some(r => r.status === 'error')).toBe(true)
    expect(rows.some(r => r.status === 'sent')).toBe(false)

    giveUpQueuedRetries()

    // Day 1 — API recovered. The slot was not consumed and the 3-day gate was
    // not advanced, so it retries immediately.
    setDay(1)
    await runDailyWhatsAppAutomation()
    expect(sentCount('payment_due_reminder')).toBe(1)
  })

  it('treats an exhausted 429/5xx as transient (retryable)', async () => {
    addMember({ pending_amount: 500 })

    h.sendMock.mockResolvedValueOnce({ success: false, httpStatus: 503, error: 'HTTP 503' })
    setDay(0)
    await runDailyWhatsAppAutomation()
    expect(logsFor('payment_due_reminder').some(r => r.status === 'error')).toBe(true)
    giveUpQueuedRetries()

    setDay(1)
    await runDailyWhatsAppAutomation()
    expect(sentCount('payment_due_reminder')).toBe(1)
  })

  it('consumes a slot on a permanent 4xx and enforces the 3-day gap', async () => {
    addMember({ pending_amount: 500 })

    // Day 0 — permanent failure (Meta 4xx, e.g. invalid recipient).
    h.sendMock.mockResolvedValueOnce({ success: false, httpStatus: 400, error: 'invalid recipient' })
    setDay(0)
    await runDailyWhatsAppAutomation()
    expect(logsFor('payment_due_reminder').some(r => r.status === 'failed')).toBe(true)

    // Day 1 — within the 3-day gap the failed attempt holds the slot: no retry.
    setDay(1)
    await runDailyWhatsAppAutomation()
    expect(sentCount('payment_due_reminder')).toBe(0)

    // Day 3 — gap elapsed: sends.
    setDay(3)
    await runDailyWhatsAppAutomation()
    expect(sentCount('payment_due_reminder')).toBe(1)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// Atomic claim-before-send (no duplicate message under concurrency)
// ═══════════════════════════════════════════════════════════════════════════

describe('claim-before-send prevents duplicate messages', () => {
  it('does not double-send when a second run overlaps the first mid-send', async () => {
    addMember({ pending_amount: 500 })
    setDay(0)

    // Fire a *concurrent* cron run WHILE the first send is in flight. Under the
    // old send-then-record order the second run would see no 'sent' row yet and
    // send again. With claim-before-send the slot is already recorded, so the
    // overlapping run sees it and skips.
    let reentered = false
    h.sendMock.mockImplementationOnce(async (template: string) => {
      if (!reentered) {
        reentered = true
        await runDailyWhatsAppAutomation()
      }
      return { success: true, messageId: `wamid.${template}` }
    })

    await runDailyWhatsAppAutomation()

    expect(sendCountFor('payment_due_reminder')).toBe(1)
    expect(logsFor('payment_due_reminder').filter(r => r.status === 'sent').length).toBe(1)
  })

  it('welcome message survives a double-submit racing mid-send', async () => {
    addMember({ id: 'mem-1' })
    const args = {
      gymId: 'gym-1', gymName: 'Iron Temple', memberId: 'mem-1',
      memberName: 'Arjun', phone: '9876543210', plan: 'monthly', startDate: label(0),
    }

    let reentered = false
    h.sendMock.mockImplementationOnce(async (template: string) => {
      if (!reentered) {
        reentered = true
        await sendWelcomeMessage(args) // concurrent double-submit
      }
      return { success: true, messageId: `wamid.${template}` }
    })

    await sendWelcomeMessage(args)
    expect(sendCountFor('_gymflow_welcome_member')).toBe(1)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// Same-day dedup
// ═══════════════════════════════════════════════════════════════════════════

describe('same-day dedup', () => {
  it('does not send twice if the cron runs twice in one day', async () => {
    addMember({ pending_amount: 500 })
    setDay(0)
    await runDailyWhatsAppAutomation()
    await runDailyWhatsAppAutomation()
    expect(sendCountFor('payment_due_reminder')).toBe(1)
  })

  // The unique index only covers 'sent' rows, so this one rests on the read of today's rows alone.
  it('does not send again the day a message of an earlier cycle could not be delivered', async () => {
    const m = addMember({ memberships: [{ plan: 'monthly', end_date: label(10), created_at: label(-30) }] })
    h.store.whatsapp_automation_logs.push({
      id: 'earlier', gym_id: 'gym-1', member_id: m.id, template_name: 'membership_expiry_reminder',
      cycle_key: `membership_expiry_reminder:${m.id}:${label(1)}`, send_count: 1, status: 'delivery_failed',
      sent_at: `${label(0)}T04:00:00.000Z`,
    })
    setDay(0)
    await runDailyWhatsAppAutomation()
    expect(sendCountFor('membership_expiry_reminder')).toBe(0)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// B2 — cancellation
// ═══════════════════════════════════════════════════════════════════════════

describe('B2: cancelReminderCycles actually stops the cycle', () => {
  it('sends no further due reminders after the due is cleared', async () => {
    const m = addMember({ pending_amount: 500 })

    setDay(0)
    await runDailyWhatsAppAutomation()
    expect(sendCountFor('payment_due_reminder')).toBe(1)

    // Member pays in full → balance cleared + cycle cancelled (same day as a
    // send: this exercises the partial-index fix — the 'cancelled' row must
    // insert despite an existing same-day 'sent' row).
    m.pending_amount = 0
    await cancelReminderCycles({
      gymId: 'gym-1', memberId: m.id, phone: m.phone,
      templates: ['payment_due_reminder'],
    })

    expect(logsFor('payment_due_reminder').some(r => r.status === 'cancelled')).toBe(true)

    for (let day = 3; day <= 12; day += 3) {
      setDay(day)
      await runDailyWhatsAppAutomation()
    }
    expect(sendCountFor('payment_due_reminder')).toBe(1)
  })

  it('starts a fresh cycle if a NEW due appears after a cancelled one', async () => {
    const m = addMember({ pending_amount: 500 })

    setDay(0)
    await runDailyWhatsAppAutomation()
    await cancelReminderCycles({
      gymId: 'gym-1', memberId: m.id, phone: m.phone,
      templates: ['payment_due_reminder'],
    })

    // New due arises later → the scheduler should open a new cycle and send again.
    setDay(20)
    await runDailyWhatsAppAutomation()
    expect(sendCountFor('payment_due_reminder')).toBe(2)
  })

  it('restarts reminders for a re-incurred due after the FIRST cycle ran to completion', async () => {
    // Regression: once a due cycle hits the 7-send cap, cancelReminderCycles used
    // to skip writing the 'cancelled' sentinel, so resolveDueCycleKey() returned
    // null forever and a later re-incurred due got no reminders.
    const m = addMember({ pending_amount: 500 })

    // Run long enough for the cycle to reach its 7-send cap.
    for (let day = 0; day < 40; day++) {
      setDay(day)
      await runDailyWhatsAppAutomation()
    }
    expect(sendCountFor('payment_due_reminder')).toBe(7)

    // Member clears the due (due-cleared endpoint) even though the cycle is done.
    m.pending_amount = 0
    await cancelReminderCycles({
      gymId: 'gym-1', memberId: m.id, phone: m.phone,
      templates: ['payment_due_reminder'],
    })
    expect(logsFor('payment_due_reminder').some(r => r.status === 'cancelled')).toBe(true)

    // Later the member owes again → a fresh cycle must open and send.
    m.pending_amount = 800
    setDay(60)
    await runDailyWhatsAppAutomation()
    expect(sendCountFor('payment_due_reminder')).toBe(8)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// Expiry cadence + renewal cancellation
// ═══════════════════════════════════════════════════════════════════════════

describe('membership_expiry_reminder', () => {
  it('reminds every 3 days while inside the expiry window', async () => {
    // Expires on day 18 → stays "expiring" across the whole 0..9 run.
    addMember({
      memberships: [{ plan: 'monthly', end_date: label(18), created_at: label(-30) }],
    })

    for (let day = 0; day < 10; day++) {
      setDay(day)
      await runDailyWhatsAppAutomation()
    }
    // Reminders on days 0, 3, 6, 9
    expect(sendCountFor('membership_expiry_reminder')).toBe(4)
  })

  it('stops reminding after the cycle is cancelled (e.g. renewal)', async () => {
    const m = addMember({
      memberships: [{ plan: 'monthly', end_date: label(18), created_at: label(-30) }],
    })

    setDay(0)
    await runDailyWhatsAppAutomation()
    expect(sendCountFor('membership_expiry_reminder')).toBe(1)

    // Renewal cancels the active expiry cycle. The membership is STILL inside the
    // window, so only the cancellation can prevent further sends.
    await cancelReminderCycles({
      gymId: 'gym-1', memberId: m.id, phone: m.phone,
      templates: ['membership_expiry_reminder', 'membership_expired'],
    })

    for (let day = 3; day <= 9; day += 3) {
      setDay(day)
      await runDailyWhatsAppAutomation()
    }
    expect(sendCountFor('membership_expiry_reminder')).toBe(1)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// Welcome idempotency + birthday
// ═══════════════════════════════════════════════════════════════════════════

describe('event-driven & annual sends', () => {
  it('sends the welcome message only once', async () => {
    addMember({ id: 'mem-1' })
    const args = {
      gymId: 'gym-1', gymName: 'Iron Temple', memberId: 'mem-1',
      memberName: 'Arjun', phone: '9876543210', plan: 'monthly', startDate: label(0),
    }
    await sendWelcomeMessage(args)
    await sendWelcomeMessage(args) // retry / double-submit
    expect(sendCountFor('_gymflow_welcome_member')).toBe(1)
  })

  it('sends a birthday wish once, only on the birthday', async () => {
    addMember({ date_of_birth: label(2).replace(/^\d{4}/, '1995') })

    // Not the birthday yet
    setDay(0)
    await runDailyWhatsAppAutomation()
    expect(sendCountFor('_birthday_wishes')).toBe(0)

    // On the birthday — send once even if cron somehow runs twice
    setDay(2)
    await runDailyWhatsAppAutomation()
    await runDailyWhatsAppAutomation()
    expect(sendCountFor('_birthday_wishes')).toBe(1)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// Stats
// ═══════════════════════════════════════════════════════════════════════════

describe('runDailyWhatsAppAutomation stats', () => {
  it('reports processed/queued counts', async () => {
    addMember({ pending_amount: 500 })
    setDay(0)
    const stats = await runDailyWhatsAppAutomation()
    expect(stats.processed).toBe(1)
    expect(stats.queued).toBe(1)
    expect(stats.errors).toEqual([])
  })

  it('skips members with an invalid phone number', async () => {
    addMember({ id: 'mem-bad', phone: '123', pending_amount: 500 })
    setDay(0)
    const stats = await runDailyWhatsAppAutomation()
    expect(stats.processed).toBe(0)
    expect(sendCountFor('payment_due_reminder')).toBe(0)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// The per-gym WhatsApp switch (gyms.whatsapp_enabled)
// ═══════════════════════════════════════════════════════════════════════════

describe('per-gym WhatsApp switch', () => {
  function addGym(id: string, whatsapp_enabled: boolean) {
    h.store.gyms.push({ id, name: id, onboarding_completed: true, is_active: true, subscription_status: 'active', whatsapp_enabled })
  }
  function addMemberTo(gymId: string, id: string) {
    h.store.members.push({
      id, gym_id: gymId, name: id, phone: '9876543210', date_of_birth: null, pending_amount: 500, memberships: [],
    })
  }

  it('sends the daily reminders of a gym that has WhatsApp on', async () => {
    addMember({ pending_amount: 500 })
    await runDailyWhatsAppAutomation()
    expect(sendCountFor('payment_due_reminder')).toBe(1)
  })

  it('processes, queues and logs nothing for a gym with WhatsApp off', async () => {
    h.store.gyms[0].whatsapp_enabled = false
    addMember({ pending_amount: 500 })
    const stats = await runDailyWhatsAppAutomation()
    expect(stats.processed).toBe(0)
    expect(stats.queued).toBe(0)
    expect(h.sendMock).not.toHaveBeenCalled()
    expect(h.store.whatsapp_send_queue).toHaveLength(0)
    expect(h.store.whatsapp_automation_logs).toHaveLength(0)
  })

  it('switches off ONLY the gym that was switched off; other gyms keep sending', async () => {
    h.store.gyms = []
    addGym('gym-on', true)
    addGym('gym-off', false)
    addMemberTo('gym-on', 'mem-on')
    addMemberTo('gym-off', 'mem-off')
    await runDailyWhatsAppAutomation()
    const sentTo = h.sendMock.mock.calls.map(c => c[1].memberName)
    expect(sentTo).toEqual(['mem-on'])
  })

  it('a fixture gym with no switch value is not processed (the filter is an explicit = true)', async () => {
    delete h.store.gyms[0].whatsapp_enabled
    addMember({ pending_amount: 500 })
    // The daily query filters on whatsapp_enabled = true, which is what the real column holds
    // for every existing gym. A fixture row with no value mirrors none of them, so this only
    // pins that the filter is an explicit "= true" and an absent value is not sent.
    await runDailyWhatsAppAutomation()
    expect(h.sendMock).not.toHaveBeenCalled()
  })

  it('sends no welcome message for a gym with WhatsApp off, and leaves no log row', async () => {
    h.store.gyms[0].whatsapp_enabled = false
    addMember()
    await sendWelcomeMessage({
      gymId: 'gym-1', gymName: 'Iron Temple', memberId: 'mem-1', memberName: 'Arjun',
      phone: '9876543210', plan: 'Monthly', startDate: label(0),
    })
    expect(h.sendMock).not.toHaveBeenCalled()
    expect(h.store.whatsapp_automation_logs).toHaveLength(0)
  })

  it('sends the welcome message again once WhatsApp is switched back on', async () => {
    h.store.gyms[0].whatsapp_enabled = false
    addMember()
    const args = {
      gymId: 'gym-1', gymName: 'Iron Temple', memberId: 'mem-1', memberName: 'Arjun',
      phone: '9876543210', plan: 'Monthly', startDate: label(0),
    }
    await sendWelcomeMessage(args)
    h.store.gyms[0].whatsapp_enabled = true
    await sendWelcomeMessage(args)
    expect(sendCountFor('_gymflow_welcome_member')).toBe(1)
    // and the gym id travels with the send, so the sender's own check can see it
    expect(h.sendMock.mock.calls[0][1].gymId).toBe('gym-1')
  })

  it('an import batch for a gym with WhatsApp off sends nothing', async () => {
    h.store.gyms[0].whatsapp_enabled = false
    addMember({ pending_amount: 0 })
    const stats = await runImportBatchAutomation({ gymId: 'gym-1', memberIds: ['mem-1'] })
    expect(stats.queued).toBe(0)
    expect(stats.skipped).toBe(1)
    expect(h.sendMock).not.toHaveBeenCalled()
  })

  it('reminders resume after the switch is turned back on (a skipped send does not close the cycle)', async () => {
    h.store.gyms[0].whatsapp_enabled = false
    addMember({ pending_amount: 500 })
    setDay(0)
    await runDailyWhatsAppAutomation()
    h.store.gyms[0].whatsapp_enabled = true
    setDay(1)
    await runDailyWhatsAppAutomation()
    expect(sendCountFor('payment_due_reminder')).toBe(1)
  })

  it('a send that was already queued is stopped, not retried, when the gym is switched off', async () => {
    h.store.whatsapp_send_queue.push({
      id: 'q1', gym_id: 'gym-1', template_name: 'payment_due_reminder',
      context: { phone: '9876543210', gymName: 'Iron Temple', memberName: 'Arjun', dueAmount: 500 },
      log_row_id: null, attempts: 0, max_attempts: 3, status: 'pending',
      scheduled_at: new Date(Date.now() - 1000).toISOString(),
    })
    // Stand-in for sendTemplate's own check: what it returns for a gym that is switched off.
    const sender = vi.fn(async (_template: TemplateId, _ctx: TemplateContext): Promise<SendResult> => ({
      success: false, skipped: true, error: 'WhatsApp is turned off for this gym',
    }))
    const stats = await drainSendQueue({
      supabase: makeFakeClient() as any,
      sender,
      takeToken: async () => ({ success: true, remaining: 100 }),
      reschedule: async () => true,
    })
    expect(sender).toHaveBeenCalledTimes(1)
    expect(sender.mock.calls[0][1]).toMatchObject({ gymId: 'gym-1' })
    expect(h.store.whatsapp_send_queue[0].status).toBe('cancelled')
    expect(stats.retried).toBe(0)
    expect(stats.failed).toBe(0)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// Gamification nudges (one more step of the daily run) + the prize message
// ═══════════════════════════════════════════════════════════════════════════

const NUDGES = ['gym_streak_at_risk', 'gym_weekly_goal_reached', 'gym_leaderboard_rank_up']
const NO_GAMIFICATION = { gyms: 0, queued: 0, streakAtRisk: 0, weeklyGoalReached: 0, rankUp: 0, skipped: 0, failed: 0 }

/** Check a member in on the given day offsets (relative to day 0), each saved at 10:00 IST that day. */
function attend(memberId: string, dayOffsets: number[], gymId = 'gym-1') {
  for (const n of dayOffsets) {
    const date = label(n)
    h.store.attendance.push({
      id: `att_${String(h.store.attendance.length + 1).padStart(5, '0')}`,
      member_id: memberId,
      gym_id: gymId,
      date,
      created_at: `${date}T04:30:00.000Z`,
    })
  }
}

function gamificationSends() {
  return h.sendMock.mock.calls.filter(c => String(c[0]).startsWith('gym_')).map(c => c[0])
}

describe('gamification nudges: off until a template is enabled', () => {
  it('queues, claims and sends nothing with the shipped (empty) enable-list', async () => {
    addMember()
    attend('mem-1', [-4, -3, -2, -1]) // a 4-day streak, the weekly goal, and nobody to beat
    const stats = await runDailyWhatsAppAutomation()
    expect(h.sendMock).not.toHaveBeenCalled()
    expect(h.store.whatsapp_send_queue).toHaveLength(0)
    expect(h.store.whatsapp_automation_logs).toHaveLength(0)
    expect(stats.gamification).toEqual(NO_GAMIFICATION)
    expect(stats.queued).toBe(0)
  })

  it('sends only the templates that are enabled', async () => {
    h.enabledGamification = ['gym_weekly_goal_reached']
    addMember()
    setDay(4) // a Friday: the four days before it are all in this Sunday-to-Saturday week
    attend('mem-1', [0, 1, 2, 3]) // streak applies too, but that template is not enabled
    await runDailyWhatsAppAutomation()
    expect(gamificationSends()).toEqual(['gym_weekly_goal_reached'])
    expect(logsFor('gym_streak_at_risk')).toHaveLength(0)
  })
})

describe('gamification nudges: the daily step', () => {
  beforeEach(() => { h.enabledGamification = [...NUDGES] })

  it('queues a streak-at-risk nudge through the send queue with the claim row attached', async () => {
    addMember()
    attend('mem-1', [-3, -2, -1])
    const stats = await runDailyWhatsAppAutomation()

    expect(stats.gamification).toEqual({ ...NO_GAMIFICATION, gyms: 1, queued: 1, streakAtRisk: 1 })
    expect(stats.queued).toBe(1)
    expect(stats.errors).toEqual([])

    // claimed in the automation log...
    const logs = logsFor('gym_streak_at_risk')
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({
      gym_id: 'gym-1', member_id: 'mem-1', status: 'sent', send_count: 1,
      cycle_key: `gym_streak_at_risk:mem-1:${label(-1)}`,
    })
    // ...queued, not sent inline, and reconciled by the drain
    expect(h.store.whatsapp_send_queue).toHaveLength(1)
    expect(h.store.whatsapp_send_queue[0]).toMatchObject({
      gym_id: 'gym-1', member_id: 'mem-1', template_name: 'gym_streak_at_risk', log_row_id: logs[0].id, status: 'sent',
    })
    expect(logs[0].message_id).toMatch(/^wamid\./)

    // the gym id rides along so sendTemplate can check the gym's WhatsApp switch
    expect(h.sendMock).toHaveBeenCalledTimes(1)
    expect(h.sendMock.mock.calls[0][0]).toBe('gym_streak_at_risk')
    expect(h.sendMock.mock.calls[0][1]).toMatchObject({
      gymId: 'gym-1', gymName: 'Iron Temple', memberName: 'Arjun', phone: '9876543210', streakDays: 3,
    })
  })

  it('reports the real length of a streak longer than the first attendance window', async () => {
    addMember()
    attend('mem-1', Array.from({ length: 15 }, (_, i) => -(i + 1)))
    await runDailyWhatsAppAutomation()
    expect(h.sendMock.mock.calls[0][1].streakDays).toBe(15)
  })

  it('reports the real length when weekends were off', async () => {
    addMember()
    // Weekdays only, back over three weeks from yesterday.
    const back = Array.from({ length: 24 }, (_, i) => -(i + 1)).filter(n => ![0, 6].includes(new Date(`${label(n)}T00:00:00Z`).getUTCDay()))
    attend('mem-1', back)
    await runDailyWhatsAppAutomation()
    expect(h.sendMock.mock.calls[0][1].streakDays).toBe(back.length)
  })

  it('queues nothing on a second run the same day', async () => {
    addMember()
    attend('mem-1', [-4, -3, -2, -1])
    await runDailyWhatsAppAutomation()
    const again = await runDailyWhatsAppAutomation()
    expect(gamificationSends()).toEqual(['gym_streak_at_risk'])
    expect(again.gamification).toEqual({ ...NO_GAMIFICATION, gyms: 1 })
    expect(h.store.whatsapp_send_queue).toHaveLength(1)
  })

  it('does not double-send when a second run overlaps the first mid-send', async () => {
    addMember()
    attend('mem-1', [-3, -2, -1])
    let reentered = false
    h.sendMock.mockImplementationOnce(async (template: string) => {
      if (!reentered) {
        reentered = true
        await runDailyWhatsAppAutomation()
      }
      return { success: true, messageId: `wamid.${template}` }
    })
    await runDailyWhatsAppAutomation()
    expect(gamificationSends()).toEqual(['gym_streak_at_risk'])
  })

  it('sends one message per member per day, by priority: streak first, then rank the next day', async () => {
    addMember({ id: 'mem-1' })
    addMember({ id: 'mem-2', name: 'Bala' })
    attend('mem-1', [-4, -3, -2, -1]) // streak 4 + weekly goal 4 + alone at #1
    attend('mem-2', [-1])

    setDay(0)
    await runDailyWhatsAppAutomation()
    expect(gamificationSends()).toEqual(['gym_streak_at_risk'])
    expect(logsFor('gym_weekly_goal_reached')).toHaveLength(0)
    expect(logsFor('gym_leaderboard_rank_up')).toHaveLength(0)

    // Next morning, no new check-in: the streak is gone, the goal message is no longer
    // fresh, and mem-1 still leads the board.
    setDay(1)
    await runDailyWhatsAppAutomation()
    expect(gamificationSends()).toEqual(['gym_streak_at_risk', 'gym_leaderboard_rank_up'])
    expect(h.sendMock.mock.calls[1][1]).toMatchObject({ memberName: 'Arjun', rank: 1, boardName: 'last 7 days' })

    // Still #1 the day after: not told again within 7 days.
    setDay(2)
    await runDailyWhatsAppAutomation()
    expect(gamificationSends()).toHaveLength(2)
  })

  it('uses the gym\'s weekly goal from its settings row', async () => {
    h.enabledGamification = ['gym_weekly_goal_reached']
    h.store.gym_gamification_settings.push({ gym_id: 'gym-1', leaderboards_enabled: true, weekly_goal_days: 2 })
    addMember()
    setDay(4) // a Friday, so both days are in this week
    attend('mem-1', [2, 3])
    await runDailyWhatsAppAutomation()
    expect(gamificationSends()).toEqual(['gym_weekly_goal_reached'])
    expect(h.sendMock.mock.calls[0][1]).toMatchObject({ daysAttended: 2 })
  })

  it('skips a member with an invalid phone number', async () => {
    addMember({ phone: '123' })
    attend('mem-1', [-3, -2, -1])
    const stats = await runDailyWhatsAppAutomation()
    expect(h.sendMock).not.toHaveBeenCalled()
    expect(stats.gamification.queued).toBe(0)
  })

  it('does not disturb the reminders: a due reminder and a nudge both go out', async () => {
    addMember({ pending_amount: 500 })
    attend('mem-1', [-3, -2, -1])
    const stats = await runDailyWhatsAppAutomation()
    expect(h.sendMock.mock.calls.map(c => c[0]).sort()).toEqual(['gym_streak_at_risk', 'payment_due_reminder'])
    expect(stats.queued).toBe(2)
  })
})

describe('gamification nudges: gym switches', () => {
  beforeEach(() => { h.enabledGamification = [...NUDGES] })

  it('queues, claims and sends nothing for a gym with WhatsApp switched off', async () => {
    h.store.gyms[0].whatsapp_enabled = false
    addMember()
    attend('mem-1', [-3, -2, -1])
    const stats = await runDailyWhatsAppAutomation()
    expect(h.sendMock).not.toHaveBeenCalled()
    expect(h.store.whatsapp_send_queue).toHaveLength(0)
    expect(h.store.whatsapp_automation_logs).toHaveLength(0)
    expect(stats.gamification).toEqual(NO_GAMIFICATION)
  })

  it('queues, claims and sends nothing for a gym with leaderboards switched off', async () => {
    h.store.gym_gamification_settings.push({ gym_id: 'gym-1', leaderboards_enabled: false, weekly_goal_days: 4 })
    addMember()
    attend('mem-1', [-4, -3, -2, -1])
    const stats = await runDailyWhatsAppAutomation()
    expect(h.sendMock).not.toHaveBeenCalled()
    expect(h.store.whatsapp_send_queue).toHaveLength(0)
    expect(h.store.whatsapp_automation_logs).toHaveLength(0)
    expect(stats.gamification).toEqual(NO_GAMIFICATION)
  })

  it('a gym with no settings row uses the defaults (leaderboards on)', async () => {
    addMember()
    attend('mem-1', [-3, -2, -1])
    const stats = await runDailyWhatsAppAutomation()
    expect(stats.gamification.gyms).toBe(1)
    expect(gamificationSends()).toEqual(['gym_streak_at_risk'])
  })

  it('skips ONLY the gyms that are switched off; the others still get their nudges', async () => {
    const gym = (id: string, whatsapp_enabled: boolean) =>
      ({ id, name: id, onboarding_completed: true, is_active: true, subscription_status: 'active', whatsapp_enabled })
    h.store.gyms.push(gym('gym-no-boards', true), gym('gym-no-whatsapp', false))
    h.store.gym_gamification_settings.push({ gym_id: 'gym-no-boards', leaderboards_enabled: false, weekly_goal_days: 4 })

    addMember({ id: 'mem-1' })
    for (const [id, gymId] of [['mem-b', 'gym-no-boards'], ['mem-w', 'gym-no-whatsapp']]) {
      h.store.members.push({ id, gym_id: gymId, name: id, phone: '9876543210', date_of_birth: null, pending_amount: 0, memberships: [] })
      attend(id, [-3, -2, -1], gymId)
    }
    attend('mem-1', [-3, -2, -1])

    const stats = await runDailyWhatsAppAutomation()
    expect(h.sendMock.mock.calls.map(c => [c[0], c[1].memberName])).toEqual([['gym_streak_at_risk', 'Arjun']])
    expect(stats.gamification.gyms).toBe(1)
  })

  it('reads attendance of the gym being processed only', async () => {
    // A row for mem-1 filed under another gym must not extend mem-1's streak here.
    addMember()
    attend('mem-1', [-2, -1])
    attend('mem-1', [-3], 'some-other-gym')
    await runDailyWhatsAppAutomation()
    expect(logsFor('gym_streak_at_risk')).toHaveLength(0)
  })
})

describe('gym_prize_awarded (event send)', () => {
  const args = { gymId: 'gym-1', memberId: 'mem-1', prize: 'Free protein shaker', periodLabel: 'Last 7 days', board: 'week' }

  it('sends nothing and writes nothing while the template is not enabled (the default)', async () => {
    addMember()
    const result = await sendPrizeAwardedMessage(args)
    expect(result).toEqual({ sent: false, reason: 'template_disabled' })
    expect(h.sendMock).not.toHaveBeenCalled()
    expect(h.store.whatsapp_automation_logs).toHaveLength(0)
  })

  describe('once enabled', () => {
    beforeEach(() => { h.enabledGamification = ['gym_prize_awarded'] })

    it('claims, sends inline with the gym id, and records the message id', async () => {
      addMember()
      const result = await sendPrizeAwardedMessage(args)
      expect(result).toEqual({ sent: true })
      expect(h.sendMock).toHaveBeenCalledTimes(1)
      expect(h.sendMock.mock.calls[0][0]).toBe('gym_prize_awarded')
      expect(h.sendMock.mock.calls[0][1]).toMatchObject({
        gymId: 'gym-1', gymName: 'Iron Temple', memberName: 'Arjun', phone: '9876543210',
        prize: 'Free protein shaker', periodLabel: 'Last 7 days',
      })
      const logs = logsFor('gym_prize_awarded')
      expect(logs).toHaveLength(1)
      expect(logs[0]).toMatchObject({ status: 'sent', cycle_key: 'gym_prize_awarded:mem-1:week:Last 7 days' })
      expect(logs[0].message_id).toMatch(/^wamid\./)
      expect(h.store.whatsapp_send_queue).toHaveLength(0) // event send: not queued
    })

    it('sends once for the same member, board and period, even on a later day', async () => {
      addMember()
      await sendPrizeAwardedMessage(args)
      expect(await sendPrizeAwardedMessage(args)).toEqual({ sent: false, reason: 'already_sent' })
      setDay(3)
      expect(await sendPrizeAwardedMessage(args)).toEqual({ sent: false, reason: 'already_sent' })
      expect(sendCountFor('gym_prize_awarded')).toBe(1)
    })

    it('survives a double tap racing mid-send', async () => {
      addMember()
      let reentered = false
      h.sendMock.mockImplementationOnce(async (template: string) => {
        if (!reentered) {
          reentered = true
          await sendPrizeAwardedMessage(args)
        }
        return { success: true, messageId: `wamid.${template}` }
      })
      await sendPrizeAwardedMessage(args)
      expect(sendCountFor('gym_prize_awarded')).toBe(1)
    })

    it('sends nothing, and leaves no log row, for a gym with WhatsApp switched off', async () => {
      h.store.gyms[0].whatsapp_enabled = false
      addMember()
      expect(await sendPrizeAwardedMessage(args)).toEqual({ sent: false, reason: 'whatsapp_disabled' })
      expect(h.sendMock).not.toHaveBeenCalled()
      expect(h.store.whatsapp_automation_logs).toHaveLength(0)
    })

    it('does not message a member of another gym', async () => {
      h.store.gyms.push({ id: 'gym-2', name: 'Other', onboarding_completed: true, is_active: true, subscription_status: 'active', whatsapp_enabled: true })
      addMember() // mem-1 belongs to gym-1
      expect(await sendPrizeAwardedMessage({ ...args, gymId: 'gym-2' })).toEqual({ sent: false, reason: 'not_found' })
      expect(h.sendMock).not.toHaveBeenCalled()
    })

    it('skips a member with no usable phone number', async () => {
      addMember({ phone: '123' })
      expect(await sendPrizeAwardedMessage(args)).toEqual({ sent: false, reason: 'no_phone' })
      expect(h.sendMock).not.toHaveBeenCalled()
    })

    it('releases the slot on a transient failure so the owner can retry', async () => {
      addMember()
      h.sendMock.mockResolvedValueOnce({ success: false, error: 'network timeout' })
      expect(await sendPrizeAwardedMessage(args)).toMatchObject({ sent: false, reason: 'send_failed' })
      expect(await sendPrizeAwardedMessage(args)).toEqual({ sent: true })
    })
  })
})

describe('3-month reminder window (import batch)', () => {
  it('skips a long-expired member but still queues a recently expired one', async () => {
    addMember({ id: 'old', memberships: [{ plan: 'monthly', end_date: label(-120), created_at: label(-150) }] })
    addMember({ id: 'recent', memberships: [{ plan: 'monthly', end_date: label(-10), created_at: label(-40) }] })
    await runImportBatchAutomation({ gymId: 'gym-1', memberIds: ['old', 'recent'] })
    const queued = h.store.whatsapp_send_queue.map((r: any) => r.member_id)
    expect(queued).toEqual(['recent'])
  })
})

describe('gyms with more members than one PostgREST page', () => {
  it('reaches a member past row 1000', async () => {
    h.maxRows = 1000
    for (let i = 0; i < 1000; i++) addMember({ id: `mem-${10000 + i}` })
    addMember({ id: 'mem-99999', pending_amount: 500 })
    await runDailyWhatsAppAutomation()
    expect(sendCountFor('payment_due_reminder')).toBe(1)
  })
})

// ═══════════════════════════════════════════════════════════════════════════
// The daily run in batches: same messages as one member at a time, far fewer requests
// ═══════════════════════════════════════════════════════════════════════════

// ─── Reference: the old per-member algorithm, as it was before batching ───────
// Kept here so the batched run can be compared with it row for row.

type RefStats = { processed: number; queued: number; skipped: number; failed: number }

async function refCycleState(db: any, memberId: string, template: string, cycleKey: string) {
  const { data } = await db.from('whatsapp_automation_logs').select('send_count, status, sent_at')
    .eq('member_id', memberId).eq('template_name', template).eq('cycle_key', cycleKey)
    .in('status', ['sent', 'failed', 'cancelled', 'delivery_failed'])
    .order('sent_at', { ascending: false }).limit(1)
  if (!data || data.length === 0) return { sendCount: 0, lastSentAt: null, cancelled: false }
  const row = data[0]
  const cancelled = row.status === 'cancelled'
  return { sendCount: cancelled ? MAX_REMINDER_SENDS : row.send_count, lastSentAt: row.sent_at, cancelled }
}

async function refSentToday(db: any, memberId: string, template: string, today: string) {
  const { data } = await db.from('whatsapp_automation_logs').select('id')
    .eq('member_id', memberId).eq('template_name', template).in('status', ['sent', 'delivery_failed'])
    .gte('sent_at', `${today}T00:00:00.000Z`).lt('sent_at', `${today}T23:59:59.999Z`).limit(1)
  return data.length > 0
}

async function refDueCycleKey(db: any, memberId: string, today: string) {
  const { data } = await db.from('whatsapp_automation_logs').select('cycle_key, send_count, status')
    .eq('member_id', memberId).eq('template_name', 'payment_due_reminder')
    .in('status', ['sent', 'failed', 'cancelled', 'delivery_failed'])
    .order('sent_at', { ascending: false }).limit(1)
  const newKey = `payment_due_reminder:${memberId}:${today}`
  if (!data || data.length === 0) return newKey
  if (data[0].status === 'cancelled') return newKey
  if (data[0].send_count >= MAX_REMINDER_SENDS) return null
  return data[0].cycle_key as string
}

async function refClaimAndQueue(db: any, gym: any, member: any, stats: RefStats, c: {
  template: TemplateId; cycleKey: string; sendCount: number; triggerDate: string; ctx: TemplateContext; metadata?: object
}) {
  const { data, error } = await db.from('whatsapp_automation_logs').insert({
    gym_id: gym.id, member_id: member.id, phone_number: member.phone, template_name: c.template,
    cycle_key: c.cycleKey, send_count: c.sendCount, message_id: null, status: 'sent',
    error_message: null, trigger_date: c.triggerDate, metadata: c.metadata ?? {},
  }).select('id').single()
  if (error) { stats.skipped++; return }
  const enq = await enqueueSend(db, {
    gymId: gym.id, memberId: member.id, templateName: c.template, context: c.ctx,
    cycleKey: c.cycleKey, triggerDate: c.triggerDate, logRowId: data.id,
  })
  if (enq.enqueued) stats.queued++
  else {
    await finalizeSendRow(db, data.id, { success: false, error: 'enqueue failed' })
    stats.failed++
  }
}

async function refScheduled(db: any, gym: any, member: any, today: string, stats: RefStats,
  template: TemplateId, cycleKey: string, triggerDate: string, ctx: TemplateContext) {
  const state = await refCycleState(db, member.id, template, cycleKey)
  const alreadyToday = await refSentToday(db, member.id, template, today)
  if (!decideScheduledSend(state, { alreadySentToday: alreadyToday, today }).send) { stats.skipped++; return }
  await refClaimAndQueue(db, gym, member, stats, {
    template, cycleKey, sendCount: state.sendCount + 1, triggerDate, ctx,
    metadata: { daysRemaining: ctx.daysRemaining, dueAmount: ctx.dueAmount },
  })
}

async function referenceRun(): Promise<RefStats> {
  const db: any = makeFakeClient()
  const today = todayIST()
  const stats: RefStats = { processed: 0, queued: 0, skipped: 0, failed: 0 }
  const gym = h.store.gyms[0]
  for (const raw of [...h.store.members].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const phone: string = raw.phone ?? ''
    if (!phone || phone.replace(/\D/g, '').length < 10) continue
    const memberships: any[] = raw.memberships ?? []
    const latest = memberships.slice().sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0] ?? null
    const maxEnd = memberships.reduce((m: string | null, x) => (x.end_date && (!m || x.end_date > m) ? x.end_date : m), null)
    const member = { ...raw, phone }
    stats.processed++

    if (latest) {
      const endDate = latest.end_date
      if (isExpiredBeyondReminderWindow(maxEnd ?? endDate, today)) stats.skipped++
      else if (isExpiringInWindow(endDate, today)) {
        await refScheduled(db, gym, member, today, stats, 'membership_expiry_reminder',
          `membership_expiry_reminder:${member.id}:${endDate}`, endDate,
          { phone, gymName: gym.name, memberName: member.name, plan: latest.plan, expiryDate: endDate, daysRemaining: daysUntil(endDate, today) })
      } else if (isExpiredWithinWindow(endDate, today, REMINDER_WINDOW_DAYS)) {
        await refScheduled(db, gym, member, today, stats, 'membership_expired',
          `membership_expired:${member.id}:${endDate}`, endDate,
          { phone, gymName: gym.name, memberName: member.name, plan: latest.plan, expiryDate: endDate, memberId: formatMemberId(member.member_number) })
      }
    }

    if (member.pending_amount > 0) {
      const key = await refDueCycleKey(db, member.id, today)
      if (key) {
        await refScheduled(db, gym, member, today, stats, 'payment_due_reminder', key, key.split(':').pop() ?? today,
          { phone, gymName: gym.name, memberName: member.name, dueAmount: member.pending_amount })
      } else stats.skipped++
    }

    if (member.date_of_birth && isBirthdayToday(member.date_of_birth, today)) {
      const year = parseInt(today.slice(0, 4), 10)
      const { data } = await db.from('whatsapp_automation_logs').select('id')
        .eq('member_id', member.id).eq('template_name', '_birthday_wishes').in('status', ['sent', 'delivery_failed'])
        .gte('sent_at', `${year}-01-01T00:00:00.000Z`).lte('sent_at', `${year}-12-31T23:59:59.999Z`).limit(1)
      if (data.length > 0) stats.skipped++
      else {
        await refClaimAndQueue(db, gym, member, stats, {
          template: '_birthday_wishes', cycleKey: `_birthday_wishes:${member.id}:${year}`, sendCount: 1,
          triggerDate: today, ctx: { phone, gymName: gym.name, memberName: member.name },
        })
      }
    }
  }
  return stats
}

async function drainAll() {
  await drainSendQueue({
    supabase: makeFakeClient() as any,
    sender: (...args: any[]) => h.sendMock(...args),
    takeToken: async () => ({ success: true, remaining: 100 }),
    reschedule: async () => false,
  })
}

/** Members covering every branch of the daily run, plus the log history some of them need. */
function seedVariety() {
  const ms = (end: number, created = -40) => ({ plan: 'monthly', end_date: label(end), created_at: label(created) })
  const birthday = (day: number) => label(day).replace(/^\d{4}/, '1995')
  let n = 0
  const add = (id: string, extra: any = {}) => {
    addMember({ id, name: id, ...extra })
    h.store.members.at(-1).member_number = ++n
  }
  const log = (memberId: string, template: string, cycleKey: string, status: string, day: number, sendCount = 1) => {
    h.store.whatsapp_automation_logs.push({
      id: `seed_${h.store.whatsapp_automation_logs.length}`, gym_id: 'gym-1', member_id: memberId,
      template_name: template, cycle_key: cycleKey, send_count: sendCount, status,
      sent_at: `${label(day)}T09:00:00.000Z`,
    })
  }
  const due = (id: string, day: number) => `payment_due_reminder:${id}:${label(day)}`

  add('expiring', { memberships: [ms(18)] })
  add('expiring-soon', { memberships: [ms(5)] })
  add('expired', { memberships: [ms(-2)] })
  add('long-gone', { memberships: [ms(-120, -150)] })
  add('long-gone-due', { memberships: [ms(-120, -150)], pending_amount: 100 })
  add('renewed', { memberships: [ms(3, -40)] })
  add('several', { memberships: [ms(25, -60), ms(-4, -10)] })
  add('due-new', { pending_amount: 500 })
  add('due-active', { pending_amount: 500 })
  log('due-active', 'payment_due_reminder', due('due-active', -4), 'sent', -4)
  log('due-active', 'payment_due_reminder', due('due-active', -4), 'sent', -1, 2)
  add('due-exhausted', { pending_amount: 500 })
  log('due-exhausted', 'payment_due_reminder', due('due-exhausted', -90), 'sent', -70, 7)
  add('due-cancelled', { pending_amount: 500 })
  log('due-cancelled', 'payment_due_reminder', due('due-cancelled', -9), 'sent', -9)
  log('due-cancelled', 'payment_due_reminder', due('due-cancelled', -9), 'cancelled', -8, 7)
  add('due-cancelled-today', { pending_amount: 500 })
  log('due-cancelled-today', 'payment_due_reminder', due('due-cancelled-today', 0), 'sent', 0)
  log('due-cancelled-today', 'payment_due_reminder', due('due-cancelled-today', 0), 'cancelled', 0, 7)
  add('due-error', { pending_amount: 500 })
  log('due-error', 'payment_due_reminder', due('due-error', -5), 'sent', -5, 3)
  log('due-error', 'payment_due_reminder', due('due-error', -1), 'error', -1, 1)
  add('due-failed', { pending_amount: 500 })
  log('due-failed', 'payment_due_reminder', due('due-failed', -1), 'failed', -1)
  add('due-undelivered', { pending_amount: 500 })
  log('due-undelivered', 'payment_due_reminder', due('due-undelivered', -2), 'delivery_failed', -2, 2)
  add('due-other-cycle-today', { pending_amount: 500 })
  log('due-other-cycle-today', 'payment_due_reminder', due('due-other-cycle-today', -30), 'sent', -30, 2)
  log('due-other-cycle-today', 'payment_due_reminder', due('due-other-cycle-today', -30), 'cancelled', -20, 7)
  log('due-other-cycle-today', 'payment_due_reminder', 'payment_due_reminder:elsewhere', 'delivery_failed', 0)
  add('expired-other-cycle-today', { memberships: [ms(-6)] })
  log('expired-other-cycle-today', 'membership_expired', 'membership_expired:older', 'sent', 0)
  add('birthday', { date_of_birth: birthday(2), pending_amount: 50 })
  add('birthday-wished', { date_of_birth: birthday(2) })
  log('birthday-wished', '_birthday_wishes', '_birthday_wishes:x', 'sent', -100)
  add('birthday-last-year', { date_of_birth: birthday(3) })
  log('birthday-last-year', '_birthday_wishes', '_birthday_wishes:x', 'sent', -365)
  add('bad-phone', { phone: '123', pending_amount: 500 })
  add('rejected', { pending_amount: 500, memberships: [ms(10)] })
  add('flaky', { pending_amount: 500 })
}

/** What happens at the gym between runs. Identical for both versions. */
async function gymDay(day: number, run: () => Promise<any>) {
  const member = (id: string) => h.store.members.find(m => m.id === id)
  const cancel = (id: string, templates: TemplateId[]) =>
    cancelReminderCycles({ gymId: 'gym-1', memberId: id, phone: '9876543210', templates })

  const stats = [await run()]
  if (day === 4) {
    member('renewed').memberships.push({ plan: 'quarterly', end_date: label(93), created_at: label(4) })
    await cancel('renewed', ['membership_expiry_reminder', 'membership_expired'])
  }
  if (day === 7) { member('due-new').pending_amount = 0; await cancel('due-new', ['payment_due_reminder']) }
  if (day === 12) member('due-new').pending_amount = 900
  if (day === 24) { member('due-exhausted').pending_amount = 0; await cancel('due-exhausted', ['payment_due_reminder']) }
  if (day === 26) member('due-exhausted').pending_amount = 300
  if (day === 9) {
    // Paid and owing again on the same day, then the cron fires a second time.
    await cancel('due-active', ['payment_due_reminder'])
    stats.push(await run())
  }
  return stats
}

describe('the daily run in batches', () => {
  function deterministicSender() {
    let flaky = 0
    h.sendMock.mockImplementation(async (template: string, ctx: any) => {
      if (ctx.memberName === 'rejected') return { success: false, httpStatus: 400, error: 'invalid recipient' }
      if (ctx.memberName === 'flaky' && flaky++ % 2 === 0) return { success: false, httpStatus: 429, error: 'HTTP 429' }
      return { success: true, messageId: `wamid.${template}` }
    })
  }

  const claims = () => h.store.whatsapp_automation_logs
    .map(r => [r.member_id, r.template_name, r.cycle_key, r.send_count, r.trigger_date, r.status].join(' | '))
    .sort()
  const queue = () => h.store.whatsapp_send_queue
    .map(r => {
      const log = h.store.whatsapp_automation_logs.find(l => l.id === r.log_row_id)
      return JSON.stringify([r.member_id, r.template_name, r.context, r.cycle_key, r.trigger_date,
        log && [log.member_id, log.template_name, log.cycle_key, log.send_count]])
    })
    .sort()

  async function simulate(run: () => Promise<any>) {
    h.store.members = []
    h.store.whatsapp_automation_logs = []
    h.store.whatsapp_send_queue = []
    seqCounter = 0
    deterministicSender()
    setDay(0)
    seedVariety()
    const days: any[] = []
    for (let day = 0; day < 30; day++) {
      setDay(day)
      const stats = await gymDay(day, async () => {
        const { processed, queued, skipped, failed, errors = [] } = await run()
        await drainAll()
        return { processed, queued, skipped, failed, errors }
      })
      days.push({ day, stats: stats.map(({ errors: _errors, ...s }) => s), errors: stats.flatMap(s => s.errors), claims: claims(), queue: queue() })
    }
    return days
  }

  it('claims and queues exactly what the old per-member run did, day by day', async () => {
    h.autoDrain = false
    const before = await simulate(referenceRun)
    const after = await simulate(runDailyWhatsAppAutomation)
    for (let day = 0; day < 30; day++) expect(after[day]).toEqual(before[day])
    // Guard against comparing two runs that both did nothing.
    expect(after[29].queue.length).toBeGreaterThan(60)
  })

  it('needs few database requests for a large gym', async () => {
    h.autoDrain = false
    for (let i = 0; i < 300; i++) addMember({ id: `mem-${1000 + i}`, pending_amount: i % 2 ? 500 : 0 })
    const stats = await runDailyWhatsAppAutomation()
    expect(stats.queued).toBe(150)
    expect(h.requests).toBeLessThan(40)
  })

  it('two runs at the same moment send each message once', async () => {
    h.queueUnique = true
    for (let i = 0; i < 120; i++) addMember({ id: `mem-${1000 + i}`, pending_amount: 500 })
    await Promise.all([runDailyWhatsAppAutomation(), runDailyWhatsAppAutomation()])
    const sentTo = h.sendMock.mock.calls.map(c => c[1].memberRowId)
    expect(sentTo).toHaveLength(120)
    expect(new Set(sentTo).size).toBe(120)
    expect(logsFor('payment_due_reminder').filter(r => r.status === 'sent')).toHaveLength(120)
  })

  it('a claim another run got first costs only that member', async () => {
    for (const id of ['mem-1', 'mem-2', 'mem-3']) addMember({ id, pending_amount: 500 })
    h.beforeInsert = table => {
      if (table !== 'whatsapp_automation_logs') return
      h.beforeInsert = null
      h.store.whatsapp_automation_logs.push({
        id: 'theirs', gym_id: 'gym-1', member_id: 'mem-2', template_name: 'payment_due_reminder',
        cycle_key: 'theirs', send_count: 1, status: 'sent', sent_at: stamp(),
      })
    }
    const stats = await runDailyWhatsAppAutomation()
    expect(h.sendMock.mock.calls.map(c => c[1].memberRowId).sort()).toEqual(['mem-1', 'mem-3'])
    expect(stats).toMatchObject({ queued: 2, skipped: 1, failed: 0 })
  })

  it('a queue row that already exists releases only that member slot', async () => {
    h.queueUnique = true
    for (const id of ['mem-1', 'mem-2', 'mem-3']) addMember({ id, pending_amount: 500 })
    h.store.whatsapp_send_queue.push({
      id: 'waiting', gym_id: 'gym-1', member_id: 'mem-2', template_name: 'payment_due_reminder',
      cycle_key: `payment_due_reminder:mem-2:${label(0)}`, status: 'pending', context: {},
      scheduled_at: new Date(Date.now() + DAY).toISOString(),
    })
    const stats = await runDailyWhatsAppAutomation()
    expect(h.sendMock.mock.calls.map(c => c[1].memberRowId).sort()).toEqual(['mem-1', 'mem-3'])
    expect(stats).toMatchObject({ queued: 2, failed: 1 })
    expect(h.store.whatsapp_automation_logs.find(r => r.member_id === 'mem-2').status).toBe('error')
  })

  function addGymWithDue(gymId: string) {
    h.store.gyms.push({ id: gymId, name: gymId, onboarding_completed: true, is_active: true, subscription_status: 'active', whatsapp_enabled: true })
    h.store.members.push({ id: `mem-${gymId}`, gym_id: gymId, name: gymId, phone: '9876543210', date_of_birth: null, pending_amount: 500, memberships: [] })
  }

  it('a gym whose history cannot be read sends nothing, and the others still send', async () => {
    h.store.gyms = []
    for (const id of ['gym-a', 'gym-b', 'gym-c']) addGymWithDue(id)
    h.failRead = (table, eqs) => table === 'whatsapp_automation_logs' && eqs.gym_id === 'gym-b'
    const stats = await runDailyWhatsAppAutomation()
    expect(h.sendMock.mock.calls.map(c => c[1].memberName).sort()).toEqual(['gym-a', 'gym-c'])
    expect(h.store.whatsapp_automation_logs.map(r => r.gym_id).sort()).toEqual(['gym-a', 'gym-c'])
    expect(stats.errors).toEqual(['Gym gym-b: connection reset'])
  })

  it('an import batch whose history cannot be read sends nothing and says so', async () => {
    addMember({ memberships: [{ plan: 'monthly', end_date: label(-10), created_at: label(-40) }] })
    h.failRead = table => table === 'whatsapp_automation_logs'
    const stats = await runImportBatchAutomation({ gymId: 'gym-1', memberIds: ['mem-1'] })
    expect(h.store.whatsapp_send_queue).toHaveLength(0)
    expect(h.store.whatsapp_automation_logs).toHaveLength(0)
    expect(stats.errors).toEqual(['Import batch: connection reset'])
  })

  it('starts the drain after the first gym with something queued, then once more at the end', async () => {
    h.autoDrain = false
    h.store.gyms = []
    for (let i = 1; i <= 7; i++) addGymWithDue(`gym-${i}`)
    await runDailyWhatsAppAutomation()
    // The second kick needs its own deduplication id, or QStash drops it.
    expect(h.kicks.map(k => k.args)).toEqual([[], [0, { continuation: true }]])
    expect(h.kicks[0].queued).toBeLessThan(7)
    expect(h.kicks[1].queued).toBe(7)
  })

  it('does not start the drain when nothing was queued', async () => {
    addMember()
    await runDailyWhatsAppAutomation()
    expect(h.kicks).toEqual([])
  })
})

describe('enqueueSends', () => {
  const params = (i: number) => ({
    gymId: 'gym-1', memberId: `mem-${i}`, templateName: 'payment_due_reminder' as const,
    context: { phone: '9876543210', gymName: 'Iron Temple', memberName: 'Arjun' },
    cycleKey: `payment_due_reminder:mem-${i}`, logRowId: null,
  })

  it('returns one result per input in order, re-doing only a rejected chunk row by row', async () => {
    h.queueUnique = true
    h.store.whatsapp_send_queue.push({ id: 'waiting', ...{ member_id: 'mem-150', template_name: 'payment_due_reminder', cycle_key: 'payment_due_reminder:mem-150' }, status: 'pending' })
    const results = await enqueueSends(makeFakeClient() as any, Array.from({ length: 250 }, (_, i) => params(i)))
    expect(results).toEqual(Array.from({ length: 250 }, (_, i) => i !== 150))
    expect(h.store.whatsapp_send_queue).toHaveLength(250)
    // Two clean chunks of one request each, plus one rejected chunk and its 100 rows.
    expect(h.requests).toBe(103)
  })
})
