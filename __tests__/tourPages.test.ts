/** A new owner gets a short first tour; every other page explains itself once, on first visit. */

import { describe, expect, it } from 'vitest'
import { chaptersFor, pageChapterToShow } from '@/lib/tours/definitions'
import { EMPTY_TOUR_PROGRESS, TOUR_CHAPTER_IDS, sanitizeTourProgress } from '@/lib/tours/progress'

const fresh = { ...EMPTY_TOUR_PROGRESS, perPage: true }

describe('first-login tour', () => {
  it('covers only the dashboard, account and integrations', () => {
    expect(chaptersFor('intro').map(c => c.id)).toEqual(['welcome', 'dashboard', 'account', 'integrations', 'wrap-up'])
  })
})

describe('page guides', () => {
  it('shows a page once for a new owner', () => {
    expect(pageChapterToShow(fresh, '/owner/members')).toBe('members')
    expect(pageChapterToShow({ ...fresh, seen: ['members'] }, '/owner/members')).toBeNull()
  })

  it('stays quiet for existing owners, first-tour pages and sub-pages', () => {
    expect(pageChapterToShow(EMPTY_TOUR_PROGRESS, '/owner/members')).toBeNull()
    expect(pageChapterToShow(fresh, '/owner/dashboard')).toBeNull()
    expect(pageChapterToShow(fresh, '/owner/account/integrations')).toBeNull()
    expect(pageChapterToShow(fresh, '/owner/members/attendance')).toBeNull()
  })

  it('drops the menu steps, since the owner is already on the page', () => {
    const [members] = chaptersFor('page', 'members')
    expect(members.steps.length).toBeGreaterThan(0)
    expect(members.steps.some(s => s.navTarget || s.openNav)).toBe(false)
  })
})

describe('full replay', () => {
  it('shows every chapter', () => {
    expect(chaptersFor('full').map(c => c.id)).toEqual([...TOUR_CHAPTER_IDS])
  })
})

describe('saved progress', () => {
  it('keeps only known chapter ids', () => {
    expect(sanitizeTourProgress({ seen: ['members', 'nope', 'members'], perPage: 'yes' }))
      .toMatchObject({ seen: ['members'], perPage: false })
  })
})
