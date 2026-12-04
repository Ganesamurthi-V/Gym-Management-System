'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronUp, FileText, Image as ImageIcon, Loader2, Mail, Paperclip, Send, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { emailApi, errMessage, fmtSize, jsonBody, type EmailContact } from './api'
import { SenderAvatar } from './sender-avatar'

// The limits the server enforces (lib/email-reply-input.ts), checked here first so the admin
// hears about a problem before waiting on an upload.
const MAX_CHARS = 10_000
const MAX_FILES = 5
const MAX_FILE_BYTES = 3 * 1024 * 1024
const MAX_TOTAL_BYTES = 4 * 1024 * 1024

const AI_IDEAS = [
  'Invite them to a free demo this week',
  'Follow up on their pricing question',
  'Thank them for their feedback',
  'Tell them their issue is fixed',
]

function FileIcon({ type }: { type: string }) {
  if (type.startsWith('image/')) return <ImageIcon className="text-muted-foreground size-4" />
  if (type === 'application/pdf') return <FileText className="text-muted-foreground size-4" />
  return <Paperclip className="text-muted-foreground size-4" />
}

/**
 * Writes an email. Reply mode (`reply` given): To and Subject are fixed by the thread, and the
 * server always sends to the thread's other party. New mode: pick or type a recipient and a
 * subject. The body is plain text with the editor's light markup, which the server turns
 * into the HTML email.
 */
export function EmailComposer({
  reply,
  initialText = '',
  retryMessageId,
  onSent,
  onCancel,
}: {
  reply?: { threadId: string; to: string; subject: string }
  initialText?: string
  retryMessageId?: string
  onSent: (threadId: string) => void
  onCancel?: () => void
}) {
  const [contact, setContact] = useState<EmailContact | null>(null)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState(initialText)
  const [files, setFiles] = useState<File[]>([])
  const [sending, setSending] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [aiText, setAiText] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const canSend = body.trim().length > 0 && !sending && (!!reply || (!!contact && subject.trim().length > 0))

  function addFiles(list: FileList | null) {
    const next = [...files]
    for (const f of Array.from(list ?? [])) {
      if (next.length >= MAX_FILES) { toast.error(`You can attach up to ${MAX_FILES} files.`); break }
      if (f.size > MAX_FILE_BYTES) { toast.error(`${f.name} is ${fmtSize(f.size)}. Each file can be up to 3 MB.`); continue }
      if (next.reduce((n, x) => n + x.size, 0) + f.size > MAX_TOTAL_BYTES) {
        toast.error('Attachments together can be up to 4 MB.')
        break
      }
      if (!next.some(x => x.name === f.name && x.size === f.size)) next.push(f)
    }
    setFiles(next)
  }

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!canSend) return
    setSending(true)
    try {
      const form = new FormData()
      form.append('text', body.trim())
      for (const f of files) form.append('attachments', f, f.name)
      if (reply) {
        if (retryMessageId) form.append('retryMessageId', retryMessageId)
        await emailApi(`/api/email/threads/${reply.threadId}/reply`, { method: 'POST', body: form })
        toast.success('Reply sent')
        onSent(reply.threadId)
      } else {
        form.append('to', contact!.email)
        if (contact!.name) form.append('toName', contact!.name)
        form.append('subject', subject.trim())
        const res = await emailApi<{ threadId: string }>('/api/email/compose', { method: 'POST', body: form })
        toast.success('Email sent')
        onSent(res.threadId)
      }
    } catch (err) {
      // Text and files stay in place, so Send can simply be pressed again.
      toast.error(`Could not send: ${errMessage(err, 'Please try again.')}`)
    } finally {
      setSending(false)
    }
  }

  async function runAi() {
    const instruction = aiText.trim()
    if (instruction.length < 3 || aiBusy) return
    setAiBusy(true)
    try {
      const result = await emailApi<{ subject: string; body: string }>(
        '/api/email/ai-compose',
        jsonBody('POST', { instruction, to: contact?.email, threadId: reply?.threadId }),
      )
      if (!reply && !subject.trim() && result.subject) setSubject(result.subject)
      setBody(result.body)
      setAiOpen(false)
      setAiText('')
    } catch (err) {
      toast.error(`The AI could not write it: ${errMessage(err, 'Please try again.')}`)
    } finally {
      setAiBusy(false)
    }
  }

  return (
    <form onSubmit={send} className="space-y-4">
      <div className="divide-y rounded-lg border text-sm">
        <div className="flex min-h-11 items-center gap-3 px-3 py-2">
          <span className="text-muted-foreground w-16 shrink-0">From</span>
          <span className="truncate">GymFlow Support</span>
        </div>
        {reply ? (
          <div className="flex min-h-11 items-center gap-3 px-3 py-2">
            <span className="text-muted-foreground w-16 shrink-0">To</span>
            <span className="truncate">{reply.to}</span>
          </div>
        ) : (
          <ContactPicker value={contact} onChange={setContact} disabled={sending} />
        )}
        <div className="flex min-h-11 items-center gap-3 px-3 py-2">
          <span className="text-muted-foreground w-16 shrink-0">Subject</span>
          {reply ? (
            <span className="line-clamp-2 break-words">{reply.subject}</span>
          ) : (
            <Input
              value={subject}
              onChange={e => setSubject(e.target.value)}
              placeholder="Subject"
              maxLength={200}
              disabled={sending}
              className="h-8 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
          )}
        </div>
      </div>

      <div className="space-y-2">
        <Textarea
          value={body}
          onChange={e => setBody(e.target.value)}
          placeholder="Write your email"
          maxLength={MAX_CHARS}
          rows={10}
          disabled={sending}
          aria-label="Message"
          className="min-h-48"
        />
        <p className="text-muted-foreground text-xs">
          Formatting: **bold**, _italic_, ++underline++, [text](https://link), lines starting with - or 1.
        </p>
      </div>

      {files.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {files.map(f => (
            <Badge key={`${f.name}-${f.size}`} variant="outline" className="h-auto max-w-full gap-2 py-1 pr-1 pl-2">
              <FileIcon type={f.type} />
              <span className="truncate">{f.name}</span>
              <span className="text-muted-foreground">{fmtSize(f.size)}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => setFiles(prev => prev.filter(x => x !== f))}
                disabled={sending}
                aria-label={`Remove ${f.name}`}
              >
                <X />
              </Button>
            </Badge>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={e => { addFiles(e.target.files); e.target.value = '' }}
        />
        <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={sending}>
          <Paperclip /> Attach
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setAiOpen(true)} disabled={sending}>
          <Sparkles /> Write with AI
        </Button>
        <div className="ml-auto flex gap-2">
          {onCancel && (
            <Button type="button" variant="ghost" onClick={onCancel} disabled={sending}>
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={!canSend}>
            {sending ? <Loader2 className="animate-spin" /> : <Send />}
            {sending ? 'Sending...' : 'Send'}
          </Button>
        </div>
      </div>

      <Dialog open={aiOpen} onOpenChange={o => !aiBusy && setAiOpen(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Write with AI</DialogTitle>
            <DialogDescription>
              Describe the email. It goes into the editor for you to check; nothing is sent.
              {body.trim() && ' It replaces what you have written.'}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={aiText}
            onChange={e => setAiText(e.target.value)}
            placeholder="e.g. Invite him for a free demo this week and ask what time suits him"
            rows={4}
            maxLength={1000}
            disabled={aiBusy}
            autoFocus
          />
          <div className="flex flex-wrap gap-2">
            {AI_IDEAS.map(idea => (
              <Button key={idea} type="button" variant="outline" size="xs" onClick={() => setAiText(idea)} disabled={aiBusy}>
                {idea}
              </Button>
            ))}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAiOpen(false)} disabled={aiBusy}>
              Cancel
            </Button>
            <Button type="button" onClick={runAi} disabled={aiText.trim().length < 3 || aiBusy}>
              {aiBusy ? <Loader2 className="animate-spin" /> : <Sparkles />}
              {aiBusy ? 'Writing...' : 'Write email'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </form>
  )
}

/**
 * The "To" field of a new message: searches correspondents and gym owners as the admin types.
 * An address that is in neither list can still be typed; the compose route accepts any.
 */
function ContactPicker({
  value,
  onChange,
  disabled,
}: {
  value: EmailContact | null
  onChange: (c: EmailContact | null) => void
  disabled?: boolean
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState<EmailContact[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const ticket = useRef(0)

  // A slower, older answer must never overwrite a newer one, hence the ticket.
  useEffect(() => {
    if (!open) return
    const mine = ++ticket.current
    setLoading(true)
    const t = setTimeout(async () => {
      try {
        const res = await emailApi<{ contacts: EmailContact[] }>(`/api/email/contacts?q=${encodeURIComponent(query.trim())}`)
        if (mine !== ticket.current) return
        setResults(res.contacts)
        setFailed(null)
      } catch (e) {
        if (mine === ticket.current) setFailed(errMessage(e, 'Could not load contacts'))
      } finally {
        if (mine === ticket.current) setLoading(false)
      }
    }, query ? 250 : 0)
    return () => clearTimeout(t)
  }, [query, open])

  const typed = query.trim().toLowerCase()
  const typedIsEmail = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(typed)
  const typedKnown = results.some(r => r.email === typed)

  function choose(c: EmailContact) {
    onChange(c)
    setOpen(false)
    setQuery('')
  }

  if (value) {
    const name = value.name || value.email
    return (
      <div className="flex min-h-11 items-center gap-3 px-3 py-2">
        <span className="text-muted-foreground w-16 shrink-0">To</span>
        <Badge variant="outline" className="h-auto max-w-full gap-2 py-0.5 pr-1 pl-0.5">
          <SenderAvatar name={name} className="size-5 text-xs" />
          <span className="truncate">{value.name ? `${value.name} <${value.email}>` : value.email}</span>
          <Button type="button" variant="ghost" size="icon-xs" onClick={() => onChange(null)} disabled={disabled} aria-label="Change recipient">
            <X />
          </Button>
        </Badge>
      </div>
    )
  }

  return (
    <div>
      <div className="flex min-h-11 items-center gap-3 px-3 py-2">
        <span className="text-muted-foreground w-16 shrink-0">To</span>
        <Input
          value={query}
          onChange={e => setQuery(e.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              if (typedIsEmail) choose({ email: typed, name: null, gymName: null, lastAt: '' })
            }
          }}
          type="email"
          autoComplete="off"
          placeholder="Name, gym or email address"
          disabled={disabled}
          className="h-8 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        {loading && <Loader2 className="text-muted-foreground size-4 animate-spin" />}
        {open && !loading && (
          <Button type="button" variant="ghost" size="icon-xs" onClick={() => { setOpen(false); setQuery('') }} aria-label="Close list">
            <ChevronUp />
          </Button>
        )}
      </div>

      {open && (
        <div className="max-h-72 divide-y overflow-y-auto border-t">
          {typedIsEmail && !typedKnown && (
            <button
              type="button"
              className="hover:bg-muted flex w-full items-center gap-3 px-3 py-2 text-left"
              onClick={() => choose({ email: typed, name: null, gymName: null, lastAt: '' })}
            >
              <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-full">
                <Mail className="text-muted-foreground size-4" />
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium">Send to {typed}</span>
                <span className="text-muted-foreground text-xs">New address</span>
              </span>
            </button>
          )}
          {failed ? (
            <p className="text-destructive p-3">{failed}</p>
          ) : results.length === 0 && !loading ? (
            typedIsEmail ? null : (
              <p className="text-muted-foreground p-3">
                {query ? 'No customer matches that. Type a full email address to write to someone new.' : 'No customers yet.'}
              </p>
            )
          ) : (
            results.map(c => (
              <button
                key={c.email}
                type="button"
                className="hover:bg-muted flex w-full items-center gap-3 px-3 py-2 text-left"
                onClick={() => choose(c)}
              >
                <SenderAvatar name={c.name || c.email} className="size-8" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{c.name || c.email}</span>
                  {c.name && <span className="text-muted-foreground block truncate text-xs">{c.email}</span>}
                </span>
                {c.gymName && (
                  <Badge variant="outline" className="max-w-[40%] shrink truncate">
                    {c.gymName}
                  </Badge>
                )}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
