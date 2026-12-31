export type LevelTitle = 'Beginner' | 'Active' | 'Regular' | 'Dedicated' | 'Elite Member' | 'Champion' | 'Legend'

export function getLevelTitle(level: number): LevelTitle {
  if (level >= 20) return 'Legend'
  if (level >= 15) return 'Champion'
  if (level >= 10) return 'Elite Member'
  if (level >= 7) return 'Dedicated'
  if (level >= 5) return 'Regular'
  if (level >= 3) return 'Active'
  return 'Beginner'
}
