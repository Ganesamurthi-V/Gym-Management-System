import type { CSSProperties } from 'react'
import { getLevelTitle, type LevelTitle } from '@/lib/gamification/levelTitle'

const SHIELD = 'M60 25L85 33.500V58C85 75 74.500 86 60 93.500C45.500 86 35 75 35 58V33.500Z'
const INNER_RIM = 'M60 31.500L79 37.700V58C79 71.500 71.500 80.500 60 86.800C48.500 80.500 41 71.500 41 58V37.700Z'
const STAR = 'M60 2.5L62.5 8.5L69 9.1L64.1 13.3L65.6 19.7L60 16.3L54.4 19.7L55.9 13.3L51 9.1L57.5 8.5Z'
const CROWN = 'M45 6.500L52.500 11.500L60 2.500L67.500 11.500L75 6.500L72 19.500H48Z'
/** Leaf pairs, bottom to top. */
const LEAVES = [
  'M65.4 104.1Q73.5 98.6 82.3 105.7Q72.3 111 65.4 104.1ZM54.6 104.1Q47.7 111 37.7 105.7Q46.5 98.6 54.6 104.1Z',
  'M80.6 99.3Q86.3 91.4 97 94.9Q89.4 103.4 80.6 99.3ZM39.4 99.3Q30.6 103.4 23 94.9Q33.7 91.4 39.4 99.3Z',
  'M93.1 89.5Q95.6 80.1 107 79.7Q102.8 90.2 93.1 89.5ZM26.9 89.5Q17.2 90.2 13 79.7Q24.4 80.1 26.9 89.5Z',
  'M101.4 76Q100.4 66.3 110.9 61.9Q110.7 73.2 101.4 76ZM18.6 76Q9.3 73.2 9.1 61.9Q19.6 66.3 18.6 76Z',
  'M104.4 60.4Q100.1 51.6 108.3 43.8Q112.1 54.5 104.4 60.4ZM15.6 60.4Q7.9 54.5 11.7 43.8Q19.9 51.6 15.6 60.4Z',
  'M101.7 44.7Q94.6 38.1 99.5 27.8Q106.8 36.5 101.7 44.7ZM18.3 44.7Q13.2 36.5 20.5 27.8Q25.4 38.1 18.3 44.7Z',
]

/** The shield gets richer with the member's title: leaves, then a star, a crown, and a silver face. */
const LOOKS: Record<LevelTitle, { leaves: number; rim: number; top?: string; silver?: boolean }> = {
  Beginner: { leaves: 0, rim: 1.8 },
  Active: { leaves: 2, rim: 2.2 },
  Regular: { leaves: 4, rim: 3 },
  Dedicated: { leaves: 6, rim: 3 },
  'Elite Member': { leaves: 6, rim: 3, top: STAR },
  Champion: { leaves: 6, rim: 3, top: CROWN },
  Legend: { leaves: 6, rim: 4, top: CROWN, silver: true },
}

/** Where a part comes from and when; the whole intro ends just after the ring has opened (1100ms). */
const enter = (from: string, delay: number) => ({ '--level-from': from, animationDelay: `${delay}ms` }) as CSSProperties

/**
 * The member's level on a shield. The number is drawn, so there is no highest level. Only for the
 * dark header panel, so its colours are literal in both themes, and decorative: the panel says the
 * level in words next to it.
 */
export function LevelBadge({ level, className }: Readonly<{ level: number; className?: string }>) {
  const look = LOOKS[getLevelTitle(level)]
  const fontSize = level > 99 ? 17 : level > 9 ? 23 : 33

  return (
    <svg viewBox="0 0 120 120" fill="none" strokeLinejoin="round" aria-hidden="true" className={className}>
      {look.silver && (
        <linearGradient id="level-silver" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F7F8FA" />
          <stop offset="1" stopColor="#AEB4BC" />
        </linearGradient>
      )}
      {LEAVES.slice(0, look.leaves).map((pair, i) => (
        <path key={i} d={pair} fill="#A9AEB6" className="animate-level-in" style={enter('translateY(8px) scale(0.85)', 350 + i * 80)} />
      ))}
      <g className="animate-level-in" style={enter('scale(0.7)', 100)}>
        <path d={SHIELD} fill={look.silver ? 'url(#level-silver)' : '#292B2E'} stroke={look.silver ? '#6B7179' : '#C3C8CE'} strokeWidth={look.rim} />
        {look.top && <path d={INNER_RIM} stroke={look.silver ? '#8A9098' : '#5A5E65'} strokeWidth={1.4} />}
        <text x={60} y={58 + fontSize * 0.35} textAnchor="middle" fontSize={fontSize} fontWeight={800} fill={look.silver ? '#17181A' : '#F5F6F7'}>
          {level}
        </text>
      </g>
      {look.top && (
        <path d={look.top} fill="#F5F6F7" stroke="#F5F6F7" strokeWidth={1.5} className="animate-level-in" style={enter('translateY(-12px)', 800)} />
      )}
    </svg>
  )
}
