import type { ReactNode } from 'react'
import Link from 'next/link'
import { ChevronRight, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Label / value lines inside a card (receipt, membership details, personal details). */
export function DetailRows({ rows, className }: Readonly<{ rows: ReadonlyArray<{ label: string; value: ReactNode }>; className?: string }>) {
  return (
    <dl className={cn('divide-y divide-surface-border', className)}>
      {rows.map(({ label, value }) => (
        <div key={label} className="flex min-h-[51px] items-center justify-between gap-4 py-2 text-base">
          <dt className="shrink-0 text-slate-500">{label}</dt>
          <dd className="min-w-0 break-words text-right font-semibold text-slate-900">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Tappable line with an icon and a chevron. Put several in a `divide-y divide-surface-border` box. */
export function LinkRow({
  href,
  icon: Icon,
  title,
  detail,
  right,
}: Readonly<{ href: string; icon: LucideIcon; title: string; detail?: ReactNode; right?: ReactNode }>) {
  return (
    <Link
      href={href}
      className="flex min-h-[60px] items-center gap-3 py-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emphasis"
    >
      <Icon aria-hidden="true" className="h-[22px] w-[22px] shrink-0 text-slate-900" />
      <span className="min-w-0 flex-1">
        <span className="block text-base font-bold leading-[22px] text-slate-900">{title}</span>
        {detail && <span className="block text-[15px] leading-5 text-slate-500">{detail}</span>}
      </span>
      {right && <span className="shrink-0 text-base text-slate-500">{right}</span>}
      <ChevronRight aria-hidden="true" className="h-[17px] w-[17px] shrink-0 text-slate-900" />
    </Link>
  )
}
