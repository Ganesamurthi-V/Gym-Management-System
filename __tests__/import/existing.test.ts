import { describe, it, expect } from 'vitest'
import { memberKeys, personKey, repeatedRows, type ImportPerson } from '@/lib/import/existing'
import { importConfirmSchema } from '@/lib/import/schema'

const same = (row: ImportPerson, member: ImportPerson) => memberKeys(member).includes(personKey(row) ?? '')
const akhil = { name: 'Akhil P', phone: '919876543210', member_number: 5, legacy_member_id: null }

describe('import: is this person already in the gym', () => {
  it('matches the same name and phone however they are written', () => {
    for (const phone of ['9876543210', '+91 98765 43210', '09876543210', 9876543210]) {
      expect(same({ name: '  akhil   p ', phone }, akhil)).toBe(true)
    }
    expect(same({ name: 'Akhil P', phone: '9876543210' }, { ...akhil, phone: '98765 43210' })).toBe(true)
  })
  it('keeps a family sharing one phone apart', () => {
    expect(same({ name: 'Anita P', phone: '9876543210' }, akhil)).toBe(false)
  })
  it('keeps two people with the same name apart', () => {
    expect(same({ name: 'Akhil P', phone: '9876500000', legacy_member_id: 'GF0005' }, akhil)).toBe(false)
  })
  it('without a phone, compares the name and the ID from the file', () => {
    expect(same({ name: 'Akhil P', phone: '', legacy_member_id: 'GF0005', member_number: '51' }, akhil)).toBe(true)
    expect(same({ name: 'Akhil P', phone: '12', legacy_member_id: 'MEM7' }, { ...akhil, legacy_member_id: 'mem7' })).toBe(true)
    expect(same({ name: 'Akhil P', phone: '', member_number: '51' }, akhil)).toBe(false)
    expect(personKey({ name: 'Akhil P', phone: '' })).toBeNull()
  })
  it('does not take another system\'s plain number for a GymFlow ID', () => {
    expect(same({ name: 'Akhil P', phone: '', legacy_member_id: '5' }, akhil)).toBe(false)
  })
  it('two members saved without a phone are not the same person', () => {
    const noPhone = { ...akhil, phone: 'INVALID_NUMBER' }
    expect(same({ name: 'Akhil P', phone: 'INVALID_NUMBER' }, noPhone)).toBe(false)
  })
  it('the save accepts "Add anyway" only as a real true', () => {
    const parse = (add_anyway: unknown) => importConfirmSchema.parse({ rows: [{ name: 'A', start_date: '2026-03-01', add_anyway }] }).rows[0].add_anyway
    expect(parse(true)).toBe(true)
    expect(parse('yes')).toBeUndefined()
  })
})

describe('repeatedRows', () => {
  const row = (name: string, phone: string, start_date = '2026-12-01') => ({ name, phone, start_date })
  it('keeps one row per person, the one with the latest start date', () => {
    expect([...repeatedRows([row('Asha', '9876543210'), row('Bala', '9876543211'), row('ASHA ', '+91 9876543210', '2026-12-05')])]).toEqual([0])
    expect([...repeatedRows([row('Asha', '9876543210', '2026-12-05'), row('Asha', '9876543210'), row('Asha', '9876543210')])]).toEqual([1, 2])
  })
  it('keeps the first of two equal rows, and relatives on one phone', () => {
    expect([...repeatedRows([row('Asha', '9876543210'), row('Asha', '9876543210'), row('Ravi', '9876543210')])]).toEqual([1])
  })
  it('does not compare rows that are not counted or have no phone and ID', () => {
    const rows = [{ ...row('Asha', '9876543210'), add_anyway: true }, { ...row('Asha', '9876543210'), add_anyway: false }, row('Mani', ''), row('Mani', '')]
    expect(repeatedRows(rows, (r) => !('add_anyway' in r && r.add_anyway)).size).toBe(0)
  })
})
