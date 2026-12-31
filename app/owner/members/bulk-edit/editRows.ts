import { changedFields, type EditedRow, type MemberRow } from './changedFields'

/** What a row shows: the server row, with whatever the owner typed on top. */
export function editedRow(m: MemberRow, draft: Partial<EditedRow> | undefined): EditedRow {
  return {
    id: m.id,
    member_number: String(m.member_number),
    name: m.name,
    phone: m.phone,
    gender: m.gender ?? '',
    age: m.age ? String(m.age) : '',
    area: m.area ?? '',
    pending_amount: String(m.pending_amount ?? 0),
    ...draft,
  }
}

/** Members whose values differ from the server's, in list order. Only a typed-in row can differ. */
export function findChanges(members: MemberRow[], drafts: Record<string, Partial<EditedRow>>) {
  const changes: Array<{ original: MemberRow; edited: EditedRow }> = []
  for (const original of members) {
    const draft = drafts[original.id]
    if (!draft) continue
    const edited = editedRow(original, draft)
    if (Object.keys(changedFields(original, edited)).length > 0) changes.push({ original, edited })
  }
  return changes
}

/** Every area the gym uses, once each, in the spelling met first. */
export function areaNames(members: MemberRow[]): string[] {
  const names = new Map<string, string>()
  for (const m of members) {
    const name = m.area?.trim()
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name)
  }
  return Array.from(names.values())
}

/** Up to 6 areas containing the typed text (prefix matches first), never the text itself. */
export function suggestAreas(areas: string[], query: string): string[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const starts = (name: string) => Number(name.toLowerCase().startsWith(q))
  return areas
    .filter(name => name.toLowerCase() !== q && name.toLowerCase().includes(q))
    .sort((a, b) => starts(b) - starts(a) || a.localeCompare(b))
    .slice(0, 6)
}
