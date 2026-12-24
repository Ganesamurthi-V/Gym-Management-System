/**
 * Decides whether a row in an import file is someone the gym already has, so importing the
 * same file twice does not add everyone again. Pure: used by the preview and by the save.
 *
 * Same name AND same phone. Phone alone is not enough: families share one number.
 * A row without a usable phone is compared by name and the ID from its file instead.
 */
import { normalizePhoneForImport } from '@/lib/import/normalizers'

export interface ImportPerson {
  name: string
  phone?: string | number | null
  legacy_member_id?: string | null
  member_number?: string | number | null
}

const cleanName = (name: string) => name.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ')
/** GF5, gf-005 and GF0005 are one ID. A plain "5" is another system's ID, not GymFlow's number 5. */
const cleanId = (id: string) => id.trim().toLowerCase().replace(/^gf[-_\s]?0*(\d+)$/, 'gf$1')
const phoneKey = (p: ImportPerson) => {
  const { phone, valid } = normalizePhoneForImport(p.phone)
  return valid ? [`${cleanName(p.name)}|${phone}`] : []
}
const idKey = (p: ImportPerson, id: string) => `${cleanName(p.name)}|#${cleanId(id)}`

/** What to look a file row up by, or null when it has neither a usable phone nor an ID. */
export function personKey(row: ImportPerson): string | null {
  const [byPhone] = phoneKey(row)
  if (byPhone) return byPhone
  const id = row.legacy_member_id || (row.member_number ? `GF${row.member_number}` : '')
  return id ? idKey(row, id) : null
}

/** Every key an existing member can be found by. */
export function memberKeys(member: ImportPerson): string[] {
  return [
    ...phoneKey(member),
    ...(member.legacy_member_id ? [idKey(member, member.legacy_member_id)] : []),
    ...(member.member_number ? [idKey(member, `GF${member.member_number}`)] : []),
  ]
}
