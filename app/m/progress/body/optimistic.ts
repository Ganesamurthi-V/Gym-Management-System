/**
 * What the Progress screen shows while a save is in flight. Pure, so it is unit tested. Each
 * function mirrors the database (save_body_log, save_body_profile); change them together.
 */
import { PROGRESS_LIMITS as L, type BodyGoal, type BodyLog, type BodyProfile } from '@/types/progress'

export interface BodyState { logs: BodyLog[]; profile: BodyProfile | null }

const round = (n: unknown, dp: number): number | null =>
  typeof n === 'number' ? Math.round(n * 10 ** dp) / 10 ** dp : null

/** The row the server will store for this request body. */
export function logFromBody(id: string, body: Record<string, unknown>): BodyLog {
  return {
    id,
    loggedOn: String(body.logged_on),
    weightKg: round(body.weight_kg, 2),
    waistCm: round(body.waist_cm, 1),
    chestCm: round(body.chest_cm, 1),
    hipsCm: round(body.hips_cm, 1),
    armCm: round(body.arm_cm, 1),
    thighCm: round(body.thigh_cm, 1),
  }
}

/**
 * One entry per day: a second save for the same day REPLACES every value (a field left empty is
 * cleared), and the server keeps the row's id. Newest first, as getBodyLogs returns them.
 */
export function upsertLog(logs: BodyLog[], entry: BodyLog): BodyLog[] {
  const same = logs.find((l) => l.loggedOn === entry.loggedOn)
  const row = same ? { ...entry, id: same.id } : entry
  return [...logs.filter((l) => l.loggedOn !== entry.loggedOn), row].sort((a, b) => b.loggedOn.localeCompare(a.loggedOn))
}

export function profileFromBody(body: {
  height_cm: number; goal: BodyGoal; target_weight_kg?: unknown; target_date?: unknown
}): BodyProfile {
  const target = round(body.target_weight_kg, 2)
  return {
    heightCm: round(body.height_cm, 1) as number,
    goal: body.goal,
    targetWeightKg: target,
    targetDate: target != null ? String(body.target_date) : null,
  }
}

const within = (v: unknown, min: number, max: number) => typeof v === 'number' && v >= min && v <= max

/** The server's refusals, checked before the sheet closes. */
export function logProblem(body: Record<string, unknown>, minDate: string, today: string): string | null {
  const date = String(body.logged_on)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < minDate || date > today) {
    return 'Choose today or a date within the last year.'
  }
  if ('weight_kg' in body && !within(body.weight_kg, L.weightMin, L.weightMax)) {
    return `Enter a weight from ${L.weightMin} to ${L.weightMax} kg.`
  }
  for (const key of ['waist_cm', 'chest_cm', 'hips_cm', 'arm_cm', 'thigh_cm']) {
    if (key in body && !within(body[key], L.lengthMin, L.lengthMax)) {
      return `Measurements must be from ${L.lengthMin} to ${L.lengthMax} cm.`
    }
  }
  return null
}

export function profileProblem(body: { height_cm: number; target_weight_kg?: unknown }): string | null {
  if (!within(body.height_cm, 100, 230)) return 'Enter a height from 100 to 230 cm.'
  if (body.target_weight_kg !== undefined && !within(body.target_weight_kg, L.weightMin, L.weightMax)) {
    return `Enter a target weight from ${L.weightMin} to ${L.weightMax} kg.`
  }
  return null
}
