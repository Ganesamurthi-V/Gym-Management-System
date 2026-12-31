/** The questions asked after the sheet is read go out together; what comes out is what the one-by-one version gave. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runImportPipeline } from '@/lib/import/pipeline'
import type { ImportedRow } from '@/app/owner/import/page'

const row = (name: string, phone: string, member_number: string, extra: Partial<ImportedRow> = {}): ImportedRow => ({
  name, phone, member_number, plan: 'monthly', start_date: '2026-01-01', amount: '0', payment_mode: 'cash',
  gender: '', age: '', area: '', _status: 'ok', _error: '', ...extra,
})

const sheet = (): ImportedRow[] => [
  row('Asha', '9000000001', '5'),
  row('Bala', '9000000002', '', { plan: 'annual', amount: '' }),
  row('Chitra', '9000000003', '7', { amount: '900' }),
  row('Dev', '9000000004', '5', { plan: 'quarterly' }),
  row('Esha', '9000000005', ''),
  row('Asha', '9000000001', ''),
  row('', '9000000006', '', { _status: 'error', _error: 'Missing name' }),
  row('Gita', '9000000007', '', { _status: 'error', _start_invalid: true, _error: 'Bad date' }),
]

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

type Route = 'prices' | 'existing' | 'numbers'
const answers: Record<Route, () => Response> = {
  prices: () => json({ data: { plan_prices: { monthly: 500, quarterly: 1400, annual: 5000 } } }),
  existing: () => json({ data: { existing: ['esha|9000000005'] } }),
  numbers: () => json({ next_id: 20, conflicts: [7] }),
}
const routeOf = (url: string): Route =>
  url.includes('plan-prices') ? 'prices' : url.includes('existing') ? 'existing' : 'numbers'

function serve(over: Partial<typeof answers> = {}) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ...answers, ...over })[routeOf(url)]()))
}

const offline = () => { throw new TypeError('offline') }

async function run(rows = sheet()) {
  const stages: string[] = []
  const result = await runImportPipeline(rows, { onStage: s => stages.push(s) })
  expect(stages).toEqual(['prices', 'ids'])
  return result.rows.map(r =>
    [r.name, r.member_number, r.amount, r._id_auto ? 'auto' : '', r.legacy_member_id ?? '', r._error].join(','))
}

afterEach(() => { vi.unstubAllGlobals() })

describe('runImportPipeline', () => {
  it('asks all three questions before any is answered', async () => {
    const asked: Route[] = []
    const waiting: (() => void)[] = []
    vi.stubGlobal('fetch', vi.fn((url: string) => new Promise<Response>(resolve => {
      asked.push(routeOf(url))
      waiting.push(() => resolve(answers[routeOf(url)]()))
    })))
    const done = runImportPipeline(sheet())
    await new Promise(r => setTimeout(r, 0))
    const before = [...asked].sort()
    // Answer whatever is asked until the run ends, so a failure here does not hang.
    const answering = setInterval(() => waiting.splice(0).forEach(answer => answer()), 1)
    await done
    clearInterval(answering)
    expect(before).toEqual(['existing', 'numbers', 'prices'])
  })

  it('normal', async () => {
    serve()
    expect(await run()).toMatchInlineSnapshot(`
      [
        "Asha,5,500,,,",
        "Bala,20,5000,auto,,",
        "Chitra,21,900,auto,GF0007,ID GF0007 exists in DB — auto-assigned GF0021",
        "Dev,22,1400,auto,GF0005,ID GF0005 duplicate in file — auto-assigned GF0022",
        "Esha,23,500,auto,,",
        "Asha,25,500,auto,,",
        ",,500,,,Missing name",
        "Gita,24,500,auto,,Bad date",
      ]
    `)
  })

  it('prices answered with an error', async () => {
    serve({ prices: () => json({}, 500) })
    expect(await run()).toMatchInlineSnapshot(`
      [
        "Asha,5,0,,,",
        "Bala,6,0,auto,,",
        "Chitra,7,900,,,",
        "Dev,8,0,auto,GF0005,ID GF0005 duplicate in file — auto-assigned GF0008",
        "Esha,9,0,auto,,",
        "Asha,11,0,auto,,",
        ",,0,,,Missing name",
        "Gita,10,0,auto,,Bad date",
      ]
    `)
  })

  it('prices unreachable, the other two failing too', async () => {
    serve({ prices: offline, existing: offline, numbers: offline })
    expect(await run()).toMatchInlineSnapshot(`
      [
        "Asha,5,0,,,",
        "Bala,6,0,auto,,",
        "Chitra,7,900,,,",
        "Dev,8,0,auto,GF0005,ID GF0005 duplicate in file — auto-assigned GF0008",
        "Esha,9,0,auto,,",
        "Asha,11,0,auto,,",
        ",,0,,,Missing name",
        "Gita,10,0,auto,,Bad date",
      ]
    `)
  })

  it('existing check failing', async () => {
    serve({ existing: () => json({}, 500) })
    expect(await run()).toMatchInlineSnapshot(`
      [
        "Asha,5,500,,,",
        "Bala,20,5000,auto,,",
        "Chitra,21,900,auto,GF0007,ID GF0007 exists in DB — auto-assigned GF0021",
        "Dev,22,1400,auto,GF0005,ID GF0005 duplicate in file — auto-assigned GF0022",
        "Esha,23,500,auto,,",
        "Asha,25,500,auto,,",
        ",,500,,,Missing name",
        "Gita,24,500,auto,,Bad date",
      ]
    `)
  })

  it('member numbers answered with an error', async () => {
    serve({ numbers: () => json({}, 500) })
    expect(await run()).toMatchInlineSnapshot(`
      [
        "Asha,5,500,,,",
        "Bala,6,5000,auto,,",
        "Chitra,7,900,,,",
        "Dev,8,1400,auto,GF0005,ID GF0005 duplicate in file — auto-assigned GF0008",
        "Esha,9,500,auto,,",
        "Asha,11,500,auto,,",
        ",,500,,,Missing name",
        "Gita,10,500,auto,,Bad date",
      ]
    `)
  })

  it('member numbers unreachable fails the run', async () => {
    serve({ numbers: offline })
    await expect(runImportPipeline(sheet())).rejects.toThrow('offline')
  })

  it('no rows', async () => {
    serve()
    expect(await run([])).toMatchInlineSnapshot(`[]`)
  })
})
