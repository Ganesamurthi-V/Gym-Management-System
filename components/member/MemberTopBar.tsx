import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { cn } from '@/lib/utils'

type Props =
  | { variant: 'root'; title: string; memberName: string; actions?: React.ReactNode }
  | { variant: 'sub'; title: string; backHref: string; backLabel?: string; actions?: React.ReactNode }

const circle =
  'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white'

export function initialsOf(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0]?.toUpperCase() ?? '')
    .join('')
  return letters || 'M'
}

/**
 * Shared top bar for every member screen. Render it as the FIRST child of the page, followed by
 * `MemberHero`: both are the same colour, so they read as one header panel. The title here is
 * plain text; the screen's h1 is the `HeroTitle` inside the panel.
 *
 * MemberShell already pads the top safe area with `pt-safe-top` above <main>. A sticky element
 * would otherwise stick at the very top of the viewport, under the status bar, so the bar cancels
 * that shell padding with a negative margin and re-adds it as its own padding: it sits in the same
 * place at rest and keeps clear of the notch once stuck.
 */
export function MemberTopBar(props: Props) {
  return (
    <header className="sticky top-0 [@media(max-height:500px)]:relative z-[var(--z-sticky)] -mt-[env(safe-area-inset-top,0px)] bg-hero pt-[env(safe-area-inset-top,0px)] text-white">
      <div className="page-container flex h-[68px] items-center gap-1.5">
        {props.variant === 'sub' && (
          <Link href={props.backHref} prefetch aria-label={props.backLabel ?? 'Back'} className={cn(circle, '-ml-2.5')}>
            <ChevronLeft aria-hidden="true" className="h-6 w-6" strokeWidth={1.75} />
          </Link>
        )}

        <p className="min-w-0 flex-1 truncate text-[17px] font-semibold">{props.title}</p>

        {props.actions && <div className="flex shrink-0 items-center gap-1.5">{props.actions}</div>}

        {props.variant === 'root' && (
          <Link
            href="/m/profile"
            prefetch
            aria-label="Your profile"
            className={cn(circle, 'border border-hero-line bg-hero-raised text-[15px] font-semibold')}
          >
            {initialsOf(props.memberName)}
          </Link>
        )}
      </div>
    </header>
  )
}

/** 44px icon link for the bar's `actions` slot. */
export function TopBarButton({
  href,
  label,
  children,
}: Readonly<{ href: string; label: string; children: React.ReactNode }>) {
  return (
    <Link href={href} prefetch aria-label={label} className={circle}>
      {children}
    </Link>
  )
}
