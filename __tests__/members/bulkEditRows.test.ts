import { describe, expect, it } from 'vitest'
import { changedFields, type EditedRow, type MemberRow } from '@/app/owner/members/bulk-edit/changedFields'
import { areaNames, editedRow, findChanges, suggestAreas } from '@/app/owner/members/bulk-edit/editRows'

const member = (i: number, over: Partial<MemberRow> = {}): MemberRow => ({
  id: `m${i}`, member_number: i, name: `Member ${i}`, phone: '9876543210',
  gender: null, age: null, area: null, pending_amount: 0, ...over,
})

describe('edit members rows', () => {
  it('shows the server values with the typing on top', () => {
    const m = member(7, { gender: 'male', age: 30, area: 'Anna Nagar', pending_amount: 500 })
    expect(editedRow(m, undefined)).toEqual({
      id: 'm7', member_number: '7', name: 'Member 7', phone: '9876543210',
      gender: 'male', age: '30', area: 'Anna Nagar', pending_amount: '500',
    })
    expect(editedRow(m, { age: '', name: 'A' })).toMatchObject({ age: '', name: 'A', area: 'Anna Nagar' })
    expect(editedRow(member(1), undefined)).toMatchObject({ gender: '', age: '', area: '', pending_amount: '0' })
  })

  it('finds the same changes from drafts as comparing every member did', () => {
    const members = [
      member(1), member(2, { pending_amount: 500 }), member(3, { area: 'Adyar' }),
      member(4, { gender: 'female', age: 22 }), member(5),
    ]
    const drafts: Record<string, Partial<EditedRow>> = {
      m4: { age: '23' },
      m2: { pending_amount: '' },
      m3: { area: 'Adyar' }, // typed back to the original
      m5: { member_number: '' },
      gone: { name: 'deleted member' },
    }
    const everyMember = members
      .map(m => ({ original: m, edited: editedRow(m, drafts[m.id]) }))
      .filter(c => Object.keys(changedFields(c.original, c.edited)).length > 0)
    expect(findChanges(members, drafts)).toEqual(everyMember)
    expect(findChanges(members, drafts).map(c => c.original.id)).toEqual(['m2', 'm4', 'm5'])
  })

  it('suggests the same areas as scanning every member did', () => {
    const spellings = [
      'Anna Nagar', ' anna nagar ', 'ANNA NAGAR West', null, '', 'Nagar', 'T Nagar', 'nagar', 'KK Nagar',
      'Nagarjuna', 'Ashok Nagar', 'Nanganallur', 'Indira Nagar', 'Nagar Colony', 'Adyar', 'Anna nagar west',
    ]
    const members = spellings.map((area, i) => member(i, { area }))
    const old = (query: string) => {
      const q = query.trim().toLowerCase()
      if (!q) return []
      const seen = new Set<string>()
      const matches: Array<{ id: string; name: string }> = []
      for (const m of members) {
        const name = m.area?.trim()
        const key = name?.toLowerCase()
        if (!name || !key || key === q || !key.includes(q) || seen.has(key)) continue
        seen.add(key)
        matches.push({ id: key, name })
      }
      matches.sort((a, b) => Number(b.id.startsWith(q)) - Number(a.id.startsWith(q)) || a.name.localeCompare(b.name))
      return matches.slice(0, 6).map(a => a.name)
    }
    const areas = areaNames(members)
    for (const q of ['', '  ', 'n', 'Na', 'nagar', ' ANNA NAGAR ', 'a', 'zzz']) {
      expect(suggestAreas(areas, q), q).toEqual(old(q))
    }
    expect(suggestAreas(areas, 'nag')).toHaveLength(6)
  })
})
