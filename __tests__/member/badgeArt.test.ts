import { describe, expect, it } from 'vitest'
import { BADGE_GLYPHS } from '@/lib/member/achievements/badgeArt'
import { ACHIEVEMENT_DEFINITIONS } from '@/lib/member/achievements/definitions'
import { getLevelTitle } from '@/lib/gamification/levelTitle'

describe('achievement badge artwork', () => {
  // A badge without a picture would render as an empty medal.
  it('has one picture for every achievement and none left over', () => {
    expect(Object.keys(BADGE_GLYPHS).sort()).toEqual(ACHIEVEMENT_DEFINITIONS.map((a) => a.id).sort())
  })
})

describe('getLevelTitle', () => {
  it.each([[1, 'Beginner'], [2, 'Beginner'], [3, 'Active'], [5, 'Regular'], [7, 'Dedicated'], [10, 'Elite Member'], [15, 'Champion'], [19, 'Champion'], [20, 'Legend'], [120, 'Legend']])(
    'level %i is %s',
    (level, title) => expect(getLevelTitle(level)).toBe(title),
  )
})
