'use client'

import type { MouseEvent, ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { backFrom } from '@/lib/member/backTrail'

/** Back arrow: returns to the screen this one was opened from; `href` is used after a reload or a direct visit.
 * Replaces the history entry, so the phone's own Back does not reopen the screen just left. */
export function BackLink({ href, label, className, children }: Readonly<{ href: string; label: string; className?: string; children: ReactNode }>) {
  const pathname = usePathname()
  const router = useRouter()

  // Read on tap, not in render: the trail lives in the browser only, so the markup matches the server's.
  const onClick = (e: MouseEvent) => {
    const to = backFrom(pathname)
    if (!to || to === href || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    router.replace(to)
  }

  return (
    <Link href={href} replace prefetch aria-label={label} onClick={onClick} className={className}>
      {children}
    </Link>
  )
}
