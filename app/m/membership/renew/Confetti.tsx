'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, useReducedMotion } from 'framer-motion'

// Brand blue, its light tint, success green, gold and a warm red: festive, still on-palette.
// Literal hex on purpose: confetti should look the same in light and dark mode.
const COLORS = ['#2563EB', '#93C5FD', '#10B981', '#FBBF24', '#F87171']
const PIECES = 70
const DURATION_S = 2.8

type Piece = { x: number; drift: number; delay: number; spin: number; size: number; color: string; round: boolean }

function makePieces(): Piece[] {
  return Array.from({ length: PIECES }, (_, i) => ({
    x: Math.random() * 100, // start across the full width, vw
    drift: (Math.random() - 0.5) * 30, // sideways travel while falling, vw
    delay: Math.random() * 0.5,
    spin: (Math.random() - 0.5) * 900,
    size: 6 + Math.random() * 6,
    color: COLORS[i % COLORS.length],
    round: Math.random() < 0.3,
  }))
}

/**
 * One burst of confetti falling over the whole screen, then gone. Portalled to <body> so the page
 * wrapper's transform cannot clip it, never catches taps, and renders nothing for members who ask
 * their phone for reduced motion.
 */
export default function Confetti() {
  const reduce = useReducedMotion()
  // Random values only after mount: the server render and the first client render must match.
  const [pieces, setPieces] = useState<Piece[] | null>(null)
  const [done, setDone] = useState(false)
  useEffect(() => {
    setPieces(makePieces())
    const t = setTimeout(() => setDone(true), (DURATION_S + 0.6) * 1000)
    return () => clearTimeout(t)
  }, [])

  if (reduce || !pieces || done) return null
  return createPortal(
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[var(--z-modal)] overflow-hidden">
      {pieces.map((p, i) => (
        <motion.span
          key={i}
          className="absolute top-0 block"
          style={{
            left: `${p.x}vw`,
            width: p.size,
            height: p.round ? p.size : p.size * 0.45,
            backgroundColor: p.color,
            borderRadius: p.round ? '50%' : '2px',
          }}
          initial={{ y: '-5vh', x: 0, rotate: 0, opacity: 1 }}
          animate={{ y: '105vh', x: `${p.drift}vw`, rotate: p.spin, opacity: [1, 1, 0] }}
          transition={{ duration: DURATION_S, delay: p.delay, ease: [0.2, 0.6, 0.4, 1], opacity: { times: [0, 0.8, 1], duration: DURATION_S, delay: p.delay } }}
        />
      ))}
    </div>,
    document.body,
  )
}
