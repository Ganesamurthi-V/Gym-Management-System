/** Who a program is assigned to, as the assign dialog shows it. Pure, so optimistic updates can be tested. */

export interface Assignments {
  assigned: string[]
  /** Members whose assignment or removal the server has not confirmed yet. */
  saving: string[]
}

const union = (a: string[], b: string[]) => [...new Set([...a, ...b])]
// A Set: both lists can hold thousands of members.
const without = (a: string[], b: string[]) => {
  const drop = new Set(b)
  return a.filter(id => !drop.has(id))
}

export function assignMembers(value: Assignments, ids: string[], saving = false): Assignments {
  return { assigned: union(value.assigned, ids), saving: saving ? union(value.saving, ids) : value.saving }
}

export function unassignMembers(value: Assignments, ids: string[], saving = false): Assignments {
  return { assigned: without(value.assigned, ids), saving: saving ? union(value.saving, ids) : value.saving }
}
