import { useId } from 'react'
import { BADGE_GLYPHS, BADGE_PLATES } from '@/lib/member/achievements/badgeArt'
import type { AchievementRarity } from '@/lib/member/achievements/types'

/** Rim colours read on both the light and the dark card; the other colours are the `--badge-*` tokens in theme.css. */
const RIMS: Record<AchievementRarity, string> = {
  common: '#757A82',
  rare: '#9AA0A8',
  epic: '#B9BFC6',
  legendary: '#B9BFC6',
  mythic: 'none',
}

/** One achievement's medal. Decorative: the card around it carries the name and the state. */
export function AchievementBadge({
  id,
  rarity,
  locked,
  className,
}: Readonly<{ id: string; rarity: AchievementRarity; locked: boolean; className?: string }>) {
  const silver = `badge-silver-${useId().replace(/:/g, '')}`
  const plate = BADGE_PLATES[rarity]
  const glyph = BADGE_GLYPHS[id]
  const mythic = rarity === 'mythic'

  const outer = locked
    ? mythic ? 'var(--badge-locked-rim)' : 'var(--badge-locked)'
    : mythic ? 'var(--badge-edge)' : 'var(--badge-plate)'
  const rim = locked ? 'var(--badge-locked-rim)' : RIMS[rarity]
  const ink = locked ? 'var(--badge-locked-ink)' : mythic ? '#17181A' : '#E6E9ED'
  // What the picture sits on, for the parts cut out of it.
  const ground = mythic ? (locked ? 'var(--badge-locked-face)' : '#D3D7DC') : outer
  const offset = 48 - 24 * plate.scale

  return (
    <svg viewBox="0 0 96 96" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      {mythic && !locked && (
        <linearGradient id={silver} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F7F8FA" />
          <stop offset="1" stopColor="#AEB4BC" />
        </linearGradient>
      )}
      <path d={plate.outer} fill={outer} stroke={mythic ? 'none' : rim} strokeWidth={plate.rimWidth} />
      {plate.inner && (mythic
        ? <path d={plate.inner} fill={locked ? ground : `url(#${silver})`} />
        : <path d={plate.inner} stroke={locked ? rim : '#5A5E65'} strokeWidth={1.2} />)}
      {plate.ticks && <path d={plate.ticks} stroke={locked ? rim : '#8B9098'} strokeWidth={1.2} />}
      {glyph && (
        <g transform={`translate(${offset} ${offset}) scale(${plate.scale})`}>
          {glyph.line && <path d={glyph.line} stroke={ink} strokeWidth={glyph.lineWidth ?? 3} />}
          {glyph.solid && <path d={glyph.solid} fill={ink} fillRule="evenodd" />}
          {glyph.over && <path d={glyph.over} fill={ink} stroke={ground} strokeWidth={2.4} paintOrder="stroke" />}
          {glyph.cut && <path d={glyph.cut} stroke={ground} strokeWidth={glyph.cutWidth ?? 3.6} />}
          {glyph.text && (
            <text x={24} y={glyph.text.y} textAnchor="middle" fontSize={glyph.text.size} fontWeight={800} fill={glyph.text.cut ? ground : ink}>
              {glyph.text.value}
            </text>
          )}
        </g>
      )}
    </svg>
  )
}
