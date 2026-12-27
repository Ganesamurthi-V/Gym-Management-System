'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

/**
 * Full-screen focus mode for a live workout. Portalled to <body> so it covers the bottom nav and
 * top bar (both are inside the page shell), and locks body scroll while open.
 */
export default function FocusOverlay({ children }: Readonly<{ children: React.ReactNode }>) {
  // Portals need `document`: render nothing on the server and on the first client pass.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  if (!mounted) return null
  return createPortal(
    <div className="member-motion animate-soft-fade fixed inset-0 z-[var(--z-overlay)] overflow-y-auto bg-hero text-white">
      {/* The finished-workout summary has its own header and page colour, so it spans the window like a page. */}
      <div className="mx-auto flex min-h-full max-w-lg flex-col md:max-w-4xl [&:has([data-workout-done])]:max-w-none pt-[env(safe-area-inset-top,0px)]">
        {children}
      </div>
    </div>,
    document.body,
  )
}
