'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { Archive, ArrowLeft, Bot, Building2, Inbox, Loader2, Reply, Trash2, UserRound } from 'lucide-react'
import { toast } from 'sonner'

import { BreadcrumbLabel } from '@/components/layout/breadcrumb-context'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { emailApi, errMessage, jsonBody, openAttachment, type EmailThreadDetail } from '@/components/inbox/api'
import { ConfirmButton } from '@/components/inbox/confirm-button'
import { EmailComposer } from '@/components/inbox/email-composer'
import { MessageCard } from '@/components/inbox/message-card'

type ReplyState = { text: string; retryMessageId?: string; key: number }

export default function EmailThreadPage() {
  const { threadId } = useParams<{ threadId: string }>()
  const router = useRouter()
  const [data, setData] = useState<EmailThreadDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [toggled, setToggled] = useState<Set<string>>(new Set())
  const [drafting, setDrafting] = useState(false)
  const [reply, setReply] = useState<ReplyState | null>(null)

  // Opening the thread is what marks it read on the server.
  const load = useCallback(async () => {
    setLoading(true)
    try {
      setData(await emailApi<EmailThreadDetail>(`/api/email/threads/${threadId}`))
      setError(null)
    } catch (e) {
      setError(errMessage(e, 'This conversation could not be loaded.'))
    } finally {
      setLoading(false)
    }
  }, [threadId])

  useEffect(() => { load() }, [load])

  const thread = data?.thread
  const messages = data?.messages ?? []
  const lastId = messages[messages.length - 1]?.id

  // A draft left "queued" (every model was out of budget) is written by the server when the
  // thread is opened. Look once more shortly after instead of waiting for a manual refresh.
  useEffect(() => {
    if (thread?.ai_draft_status !== 'queued') return
    const t = setTimeout(load, 9_000)
    return () => clearTimeout(t)
  }, [thread?.ai_draft_status, load])

  // The newest message starts open, the rest folded; a click flips either.
  const isExpanded = (id: string) => (id === lastId) !== toggled.has(id)
  const toggle = (id: string) =>
    setToggled(prev => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const openReply = (text = '', retryMessageId?: string) => setReply({ text, retryMessageId, key: Date.now() })

  async function setStatus(next: 'open' | 'archived') {
    try {
      await emailApi(`/api/email/threads/${threadId}`, jsonBody('PATCH', { status: next }))
      toast.success(next === 'archived' ? 'Archived' : 'Moved to inbox')
      if (next === 'archived') router.push('/inbox')
      else load()
    } catch (e) {
      toast.error(`Could not update: ${errMessage(e, 'Please try again.')}`)
    }
  }

  async function deleteThread() {
    try {
      await emailApi(`/api/email/threads/${threadId}`, { method: 'DELETE' })
      toast.success('Conversation deleted')
      router.push('/inbox')
    } catch (e) {
      toast.error(`Could not delete: ${errMessage(e, 'Please try again.')}`)
    }
  }

  async function deleteMessage(id: string) {
    try {
      const res = await emailApi<{ threadDeleted: boolean }>(`/api/email/messages/${id}`, { method: 'DELETE' })
      toast.success('Message deleted')
      if (res.threadDeleted) router.push('/inbox')
      else load()
    } catch (e) {
      toast.error(`Could not delete: ${errMessage(e, 'Please try again.')}`)
    }
  }

  async function regenerate() {
    if (drafting) return
    setDrafting(true)
    try {
      await emailApi(`/api/email/threads/${threadId}/draft`, { method: 'POST' })
      await load()
    } catch (e) {
      toast.error(`Could not write a draft: ${errMessage(e, 'Please try again in a minute.')}`)
    } finally {
      setDrafting(false)
    }
  }

  async function dismissDraft() {
    try {
      await emailApi(`/api/email/threads/${threadId}/draft`, { method: 'DELETE' })
      await load()
    } catch (e) {
      toast.error(`Could not dismiss: ${errMessage(e, 'Please try again.')}`)
    }
  }

  if (!data) {
    return loading ? (
      <div className="space-y-4">
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    ) : (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/inbox"><ArrowLeft /> Inbox</Link>
        </Button>
        <Alert variant="destructive">
          <AlertTitle>Could not load the conversation</AlertTitle>
          <AlertDescription>
            {error}
            <Button variant="outline" size="sm" className="mt-2" onClick={load}>Try again</Button>
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  const t = data.thread
  const archived = t.status === 'archived'
  const to = t.counterparty_name ? `${t.counterparty_name} <${t.counterparty_email}>` : t.counterparty_email

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4">
      <BreadcrumbLabel label={t.subject} />

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/inbox"><ArrowLeft /> Inbox</Link>
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setStatus(archived ? 'open' : 'archived')}>
            {archived ? <Inbox /> : <Archive />} {archived ? 'Move to inbox' : 'Archive'}
          </Button>
          <ConfirmButton
            trigger={
              <Button variant="destructive" size="sm">
                <Trash2 /> Delete
              </Button>
            }
            title="Delete this conversation?"
            description="The conversation and all of its messages are deleted for good. It cannot be undone."
            confirmLabel="Delete"
            onConfirm={deleteThread}
          />
        </div>
      </div>

      <div className="space-y-2">
        <h2 className="text-xl font-semibold tracking-tight break-words">{t.subject}</h2>
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline">{archived ? 'Archived' : 'Inbox'}</Badge>
          {t.gyms?.name && t.gym_id && (
            <Badge variant="outline" asChild>
              <Link href={`/gyms/${t.gym_id}`}>
                <Building2 /> {t.gyms.name}
              </Link>
            </Badge>
          )}
        </div>
      </div>

      <Card className="gap-0 overflow-hidden py-0">
        {messages.map(m => (
          <MessageCard
            key={m.id}
            message={m}
            expanded={isExpanded(m.id)}
            onToggle={() => toggle(m.id)}
            onDelete={() => deleteMessage(m.id)}
            onRetry={() => openReply(m.body_text ?? '', m.id)}
            onOpenAttachment={a =>
              openAttachment(m.id, a.id).catch(e => toast.error(`Could not open attachment: ${errMessage(e, 'Please try again.')}`))
            }
          />
        ))}
      </Card>

      {/* The AI draft is only a suggestion: Use draft puts it in the editor, nothing is sent until Send. */}
      {t.ai_draft && (
        <Card className="gap-2 py-3">
          <CardContent className="space-y-2 px-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              {t.ai_needs_human ? <UserRound className="size-4" /> : <Bot className="size-4" />}
              {t.ai_needs_human && <span className="bg-warning size-1.5 rounded-full" />}
              {t.ai_needs_human ? 'Needs a person. Holding reply drafted' : 'AI draft ready. Review before sending'}
            </div>
            <p className="text-muted-foreground line-clamp-3 text-sm whitespace-pre-wrap">{t.ai_draft}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => openReply(t.ai_draft ?? '')}>Use draft</Button>
              <Button variant="ghost" size="sm" onClick={regenerate} disabled={drafting}>
                {drafting && <Loader2 className="animate-spin" />} Regenerate
              </Button>
              <Button variant="ghost" size="sm" onClick={dismissDraft}>Dismiss</Button>
            </div>
          </CardContent>
        </Card>
      )}
      {!t.ai_draft && t.ai_draft_status === 'queued' && (
        <p className="text-muted-foreground flex items-center gap-2 text-xs">
          <Loader2 className="size-3.5 animate-spin" /> Preparing a draft. The AI is busy, so it will appear here in a moment.
        </p>
      )}
      {!t.ai_draft && (t.ai_draft_status === 'failed' || t.ai_draft_status === 'skipped') && (
        <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={regenerate} disabled={drafting}>
          {drafting ? <Loader2 className="animate-spin" /> : <Bot />}
          {t.ai_draft_status === 'skipped' ? "Today's AI draft limit was reached. Try again" : 'No draft could be written. Try again'}
        </Button>
      )}

      {reply ? (
        <Card className="py-4">
          <CardContent className="px-4">
            <EmailComposer
              key={reply.key}
              reply={{ threadId, to, subject: `Re: ${t.subject.replace(/^(re|fwd?):\s*/gi, '')}` }}
              initialText={reply.text}
              retryMessageId={reply.retryMessageId}
              onSent={() => { setReply(null); load() }}
              onCancel={() => setReply(null)}
            />
          </CardContent>
        </Card>
      ) : (
        <Button variant="outline" className="w-full" onClick={() => openReply()}>
          <Reply /> Reply
        </Button>
      )}
    </div>
  )
}
