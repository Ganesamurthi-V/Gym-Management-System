export interface MemberRow {
  id: string
  member_number: number
  name: string
  phone: string
  gender: string | null
  age: number | null
  area: string | null
  pending_amount: number
}

export interface EditedRow {
  id: string
  member_number: string
  name: string
  phone: string
  gender: string
  age: string
  area: string
  pending_amount: string
}

export type MemberFields = Partial<Omit<MemberRow, 'id' | 'gender'> & { gender: 'male' | 'female' | 'other' | null }>

/**
 * What a save sends for one member: only the fields the owner edited. Sending the rest would write
 * back values loaded with the page, undoing anything since (a collected due came back this way).
 */
export function changedFields(original: MemberRow, edited: EditedRow): MemberFields {
  const fields: MemberFields = {}
  if (parseInt(edited.member_number) !== original.member_number) {
    fields.member_number = parseInt(edited.member_number) || original.member_number
  }
  if (edited.name !== original.name) fields.name = edited.name.trim()
  if (edited.phone !== original.phone) fields.phone = edited.phone.trim()
  if (edited.gender !== (original.gender ?? '')) {
    fields.gender = (edited.gender || null) as 'male' | 'female' | 'other' | null
  }
  if (edited.age !== (original.age ? String(original.age) : '')) fields.age = edited.age ? parseInt(edited.age) : null
  if (edited.area !== (original.area ?? '')) fields.area = edited.area.trim() || null
  if (parseInt(edited.pending_amount) !== (original.pending_amount ?? 0)) {
    fields.pending_amount = parseInt(edited.pending_amount) || 0
  }
  return fields
}
