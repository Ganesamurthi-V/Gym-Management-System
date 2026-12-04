'use client'

import { AlertTriangle, Bug, Eye, Info, ShieldCheck } from 'lucide-react'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

// Same icon per type as the owner's notifications list (components/support/SupportTabsClient.tsx
// in the main app); colours use this panel's theme tokens so they work in light and dark.
const TYPES: Record<string, { label: string; icon: typeof Info; className: string }> = {
  info: { label: 'Information', icon: Info, className: 'bg-info/10 text-info' },
  warning: { label: 'Warning', icon: AlertTriangle, className: 'bg-warning/10 text-warning' },
  error: { label: 'Critical Error', icon: Bug, className: 'bg-destructive/10 text-destructive' },
  success: { label: 'Success Note', icon: ShieldCheck, className: 'bg-success/10 text-success' },
}

export function MessagePreview({
  subject,
  body,
  type,
  className,
}: {
  subject: string
  body: string
  type: string
  className?: string
}) {
  const t = TYPES[type] ?? TYPES.info
  const Icon = t.icon
  const empty = !subject && !body

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Eye className="size-4" /> Owner preview
        </CardTitle>
        <CardDescription>How this message appears in the owner's notifications.</CardDescription>
      </CardHeader>
      <CardContent>
        {empty ? (
          <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
            Start typing a subject or message to see the preview.
          </p>
        ) : (
          <div className="bg-muted/50 flex gap-3 rounded-lg border p-4">
            <div className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl', t.className)}>
              <Icon className="size-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <p className="text-muted-foreground text-xs font-medium">{t.label}</p>
              <p className="font-semibold break-words">{subject || 'No subject'}</p>
              <p className="text-muted-foreground text-sm whitespace-pre-wrap break-words">{body}</p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
