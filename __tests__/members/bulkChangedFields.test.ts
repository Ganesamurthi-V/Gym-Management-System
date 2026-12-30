import { describe, expect, it } from 'vitest'
import { changedFields, type EditedRow, type MemberRow } from '@/app/owner/members/bulk-edit/changedFields'

const original: MemberRow = {
  id: 'a', member_number: 7, name: 'Akhil', phone: '9876543210',
  gender: null, age: null, area: null, pending_amount: 500,
}
const untouched: EditedRow = {
  id: 'a', member_number: '7', name: 'Akhil', phone: '9876543210',
  gender: '', age: '', area: '', pending_amount: '500',
}
const diff = (edit: Partial<EditedRow>, row: Partial<MemberRow> = {}) =>
  changedFields({ ...original, ...row }, { ...untouched, ...edit })

describe('bulk edit sends only what was edited', () => {
  it('nothing edited, nothing sent', () => expect(diff({})).toEqual({}))
  it('a name edit does not write the old due back', () => {
    expect(diff({ name: ' Akhil P ' })).toEqual({ name: 'Akhil P' })
  })
  it('includes a due set to 0, typed or blanked', () => {
    expect(diff({ pending_amount: '0' })).toEqual({ pending_amount: 0 })
    expect(diff({ pending_amount: '' })).toEqual({ pending_amount: 0 })
  })
  it('falls back to the original member number when blanked', () => {
    expect(diff({ member_number: '' })).toEqual({ member_number: 7 })
  })
  it('converts cleared and filled optional fields', () => {
    expect(diff({ gender: '', age: '', area: ' ' }, { gender: 'male', age: 30, area: 'Anna Nagar' }))
      .toEqual({ gender: null, age: null, area: null })
    expect(diff({ gender: 'female', age: '25', phone: ' 9000000000 ' }))
      .toEqual({ gender: 'female', age: 25, phone: '9000000000' })
  })
})
