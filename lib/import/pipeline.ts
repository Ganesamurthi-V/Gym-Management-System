/**
 * lib/import/pipeline.ts
 * ──────────────────────
 * Shared post-parse pipeline for both auto-import and manual-mapping import.
 *
 * Stages (in order):
 *   1. Plan price auto-fill      — fills amount=0 rows from gym_plan_prices table
 *   2. Member ID assignment      — auto-assigns IDs, flags conflicts
 *
 * ADD NEW PIPELINE STAGES HERE — both import flows pick them up automatically.
 */

import type { ImportedRow } from "@/app/owner/import/page";
import { api } from "@/lib/api/client";
import { personKey, repeatedRows } from "@/lib/import/existing";
import { fetchMemberNumbers } from "@/lib/import/batches";

/** Keys (see personKey) of the rows whose person is already a member of this gym. */
export async function findExisting(rows: ImportedRow[]): Promise<Set<string>> {
  const keys = [...new Set(rows.map(r => personKey(r)).filter((k): k is string => k !== null))];
  if (keys.length === 0) return new Set();
  const res = await api.post<{ data: { existing: string[] } }>("/api/import/existing", { keys });
  return new Set(res.data.existing);
}

export interface PipelineOptions {
  /** Callback to report progress stage (optional) */
  onStage?: (stage: "prices" | "ids") => void;
}

export interface PipelineResult {
  rows: ImportedRow[];
}

/**
 * Run the full import pipeline on a list of pre-parsed rows.
 * Mutates rows in-place for performance, then returns them.
 */
export async function runImportPipeline(
  parsed: ImportedRow[],
  options: PipelineOptions = {}
): Promise<PipelineResult> {
  const { onStage } = options;

  // ── Stage 1: Plan price auto-fill ─────────────────────────────────────────
  // Fetched through our own API instead of querying `gyms` + `gym_plan_prices`
  // directly from the browser. `hasGym` stands in for the old gym lookup: the
  // route resolves the gym from the session, so a non-2xx response means there
  // is no usable gym context and ID assignment is skipped exactly as before.
  onStage?.("prices");

  // Collect explicit numbers the file contains
  const requestedNums = parsed
    .map((r) => parseInt(r.member_number))
    .filter((n) => !isNaN(n) && n > 0)

  // The three questions do not depend on each other, so they go out together. The last two are only
  // read when the prices call shows there is a gym.
  const pricesRequest = fetch("/api/import/plan-prices");
  // Best-effort: the preview asks again and the save checks for itself.
  const existingRequest = findExisting(parsed).catch(() => new Set<string>());
  const numbersRequest = fetchMemberNumbers(requestedNums);
  // Marks a failure as handled while prices are awaited; it is still thrown where the answer is read.
  numbersRequest.catch(() => {});

  let planPrices: Record<string, number> = {};
  let hasGym = false;

  try {
    const res = await pricesRequest;
    if (res.ok) {
      hasGym = true;
      const json = await res.json();
      const prices = json?.data?.plan_prices;
      if (prices) {
        planPrices = {
          monthly:   prices.monthly   ?? 0,
          quarterly: prices.quarterly ?? 0,
          annual:    prices.annual    ?? 0,
        };
      }
    }
  } catch {
    // Network failure — fall through with empty prices, same as a gym with no
    // gym_plan_prices row. Rows keep whatever amount the file supplied.
  }

  parsed.forEach(r => {
    const rawAmt = parseInt(r.amount);
    if (!r.amount || isNaN(rawAmt) || rawAmt === 0) {
      r.amount = String(planPrices[r.plan] ?? 0);
    }
  });

  // ── Stage 2: ID assignment + phone dedup ──────────────────────────────────
  onStage?.("ids");

  let nextId = 1
  let conflictingNums = new Set<number>()
  const existing = hasGym ? await existingRequest : new Set<string>()
  const repeated = repeatedRows(parsed, r => r._status !== 'error')
  const leftOut = new Set(parsed.filter((r, i) => repeated.has(i) || existing.has(personKey(r) ?? '')))

  if (hasGym) {
    const idRes = await numbersRequest

    if (idRes) {
      nextId           = idRes.next_id
      conflictingNums  = new Set(idRes.conflicts)
    }
  }

  // ID assignment — always start from nextId (above current DB max)
  const assignedNums = new Set<number>()

  function nextAvailable(): number {
    while (assignedNums.has(nextId) || conflictingNums.has(nextId)) nextId++
    const id = nextId++
    assignedNums.add(id)
    return id
  }

  // Track numbers claimed within this file for intra-file dedup
  const usedInFile = new Set<number>()

  // People already in the gym, or repeated in the file, are left out: numbered last, they leave no gap.
  const inOrder = [...parsed.filter(r => !leftOut.has(r)), ...leftOut]
  inOrder.forEach((r) => {
    // A row held back only for its start date still gets an ID, so fixing the date is enough.
    if (r._status === 'error' && !r._start_invalid) return

    const parsedNum = parseInt(r.member_number)
    const hasExplicitNum = !isNaN(parsedNum) && parsedNum > 0

    if (!hasExplicitNum) {
      const newNum = nextAvailable()
      r.member_number = String(newNum)
      r._id_auto = true
    } else {
      const inDB   = conflictingNums.has(parsedNum)
      const inFile = usedInFile.has(parsedNum)

      if (inDB || inFile) {
        if (!r.legacy_member_id) {
          r.legacy_member_id = `GF${parsedNum.toString().padStart(4, '0')}`
        }
        const newNum = nextAvailable()
        r._error = `ID GF${parsedNum.toString().padStart(4, '0')} ${inDB ? 'exists in DB' : 'duplicate in file'} — auto-assigned GF${newNum.toString().padStart(4, '0')}`
        r.member_number = String(newNum)
        r._id_auto = true
        r._id_conflict = false
      } else {
        usedInFile.add(parsedNum)
        if (parsedNum >= nextId) nextId = parsedNum + 1
      }
    }

    const finalNum = parseInt(r.member_number)
    if (!isNaN(finalNum)) usedInFile.add(finalNum)
  })

  return { rows: parsed };
}
