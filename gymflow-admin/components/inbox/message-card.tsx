'use client'

import { useState } from 'react'
import { ChevronDown, ChevronUp, Download, Ellipsis, FileText, Image as ImageIcon, Paperclip, RefreshCw, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { fmtSize, fullDate, shortDate, type EmailAttachment, type EmailMessage } from './api'
import { ConfirmButton } from './confirm-button'
import { SenderAvatar } from './sender-avatar'

/**
 * Splits a message into what the person wrote and the quoted history under it ("On Mon,
 * X wrote:", "-----Original Message-----", or lines starting with ">"). The history is
 * folded behind a button, so a long chain does not bury the new message.
 */
function splitQuoted(text: string): { fresh: string; quoted: string } {
  const lines = text.split('\n')
  const cut = lines.findIndex(
    (line, i) =>
      /^on .{5,200} wrote:\s*$/i.test(line.trim()) ||
      /^-{2,}\s*original message\s*-{2,}$/i.test(line.trim()) ||
      /^_{5,}$/.test(line.trim()) ||
      (line.startsWith('>') && i > 0),
  )
  if (cut <= 0) return { fresh: text.trim(), quoted: '' }
  return { fresh: lines.slice(0, cut).join('\n').trim(), quoted: lines.slice(cut).join('\n').trim() }
}

function AttachmentIcon({ type }: { type: string }) {
  if (type.startsWith('image/')) return <ImageIcon className="text-muted-foreground size-4" />
  if (type === 'application/pdf') return <FileText className="text-muted-foreground size-4" />
  return <Paperclip className="text-muted-foreground size-4" />
}

/**
 * One message of the conversation. Bodies are plain text (the API never returns HTML), shown
 * as React text, so nothing in a received mail can run in the page.
 */
export function MessageCard({
  message,
  expanded,
  onToggle,
  onDelete,
  onRetry,
  onOpenAttachment,
}: {
  message: EmailMessage
  expanded: boolean
  onToggle: () => void
  onDelete: () => void
  onRetry: () => void
  onOpenAttachment: (a: EmailAttachment) => void
}) {
  const [showQuoted, setShowQuoted] = useState(false)
  const [details, setDetails] = useState(false)
  const mine = message.direction === 'outbound'
  const name = mine ? 'GymFlow Support' : message.from_name || message.from_email
  const { fresh, quoted } = splitQuoted(message.body_text ?? '')
  const failed = message.status === 'failed'

  return (
    <div className={cn('border-b last:border-b-0', failed && 'bg-destructive/5')}>
      <div className="flex items-start gap-3 px-4 py-3">
        <button type="button" onClick={onToggle} aria-expanded={expanded} className="flex min-w-0 flex-1 items-start gap-3 text-left">
          <SenderAvatar name={name} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold">{name}</span>
              <span className="text-muted-foreground shrink-0 text-xs">{shortDate(message.created_at)}</span>
            </span>
            <span className="text-muted-foreground block truncate text-sm">
              {expanded ? `to ${mine ? message.to_emails.join(', ') : 'me'}` : (fresh || '(no text)').replace(/\s+/g, ' ')}
            </span>
          </span>
        </button>
        {expanded && (
          <div className="flex shrink-0 items-center">
            <Button variant="ghost" size="icon-sm" onClick={() => setDetails(v => !v)} aria-label="Message details">
              {details ? <ChevronUp /> : <ChevronDown />}
            </Button>
            <ConfirmButton
              trigger={
                <Button variant="ghost" size="icon-sm" aria-label="Delete message">
                  <Trash2 />
                </Button>
              }
              title="Delete this message?"
              description="Only this message is removed from the conversation. It cannot be undone."
              confirmLabel="Delete"
              onConfirm={onDelete}
            />
          </div>
        )}
      </div>

      {expanded && (
        <div className="space-y-3 px-4 pb-4 sm:pl-16">
          {details && (
            <div className="bg-muted text-muted-foreground space-y-1 rounded-md p-3 text-xs break-words">
              <div><span className="font-semibold">From </span>{message.from_name ? `${message.from_name} <${message.from_email}>` : message.from_email}</div>
              <div><span className="font-semibold">To </span>{message.to_emails.join(', ') || 'me'}</div>
              <div><span className="font-semibold">Date </span>{fullDate(message.created_at)}</div>
            </div>
          )}

          {message.auth_result?.dmarc === 'fail' && (
            <div className="bg-muted text-muted-foreground flex items-center gap-2 rounded-md border p-2 text-xs font-medium">
              <span className="bg-warning size-1.5 shrink-0 rounded-full" />
              Sender could not be verified. Be careful with links.
            </div>
          )}
          {message.is_auto && (
            <p className="text-muted-foreground text-[10px] font-bold tracking-wider uppercase">Automatic reply</p>
          )}

          <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{fresh || '(no text)'}</p>

          {quoted && (
            <>
              <Button variant="secondary" size="xs" onClick={() => setShowQuoted(v => !v)} aria-label="Show trimmed content">
                <Ellipsis />
              </Button>
              {showQuoted && (
                <p className="text-muted-foreground border-l-2 pl-3 text-xs leading-relaxed break-words whitespace-pre-wrap">{quoted}</p>
              )}
            </>
          )}

          {message.attachments.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2">
              {message.attachments.map(a => {
                const inner = (
                  <>
                    <span className="bg-background flex size-8 shrink-0 items-center justify-center rounded-md">
                      <AttachmentIcon type={a.content_type} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{a.filename ?? 'attachment'}</span>
                      <span className="text-muted-foreground text-xs">{fmtSize(a.size)}</span>
                    </span>
                  </>
                )
                // Files we sent are only listed (their bytes are not kept); received ones download.
                return mine ? (
                  <div key={a.id} className="bg-muted flex items-center gap-3 rounded-md border p-2" title="Sent with your reply">
                    {inner}
                  </div>
                ) : (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onOpenAttachment(a)}
                    className="bg-muted hover:bg-accent flex items-center gap-3 rounded-md border p-2 text-left"
                  >
                    {inner}
                    <Download className="text-muted-foreground size-4 shrink-0" />
                  </button>
                )
              })}
            </div>
          )}

          {mine && message.status === 'sending' && <p className="text-muted-foreground text-xs">Sending...</p>}
          {failed && (
            <Button variant="destructive" size="sm" onClick={onRetry}>
              <RefreshCw /> Not sent. Edit and send again
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
