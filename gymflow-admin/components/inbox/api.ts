// Shapes returned by app/api/email/**. Same as the mobile app's lib/api/email.api.ts.

export type EmailThreadStatus = 'open' | 'archived'

export type EmailThread = {
  id: string
  subject: string
  counterparty_email: string
  counterparty_name: string | null
  gym_id: string | null
  status: EmailThreadStatus
  snippet: string | null
  last_message_at: string
  last_direction: 'inbound' | 'outbound' | null
  unread_count: number
  gyms: { name: string } | null
}

export type EmailThreadsResponse = { threads: EmailThread[]; nextCursor: string | null; unreadTotal: number }

export type EmailAttachment = { id: string; filename: string | null; content_type: string; size: number }

export type EmailMessage = {
  id: string
  direction: 'inbound' | 'outbound'
  from_email: string
  from_name: string | null
  to_emails: string[]
  subject: string
  body_text: string | null
  auth_result: { spf: string | null; dkim: string | null; dmarc: string | null } | null
  attachments: EmailAttachment[]
  is_auto: boolean
  status: 'received' | 'sending' | 'sent' | 'failed'
  error: string | null
  created_at: string
}

export type AiDraftStatus = 'none' | 'ready' | 'queued' | 'failed' | 'skipped'

export type EmailThreadDetail = {
  thread: Omit<EmailThread, 'snippet' | 'last_direction'> & {
    ai_draft: string | null
    ai_draft_status: AiDraftStatus
    ai_needs_human: boolean
  }
  messages: EmailMessage[]
}

export type EmailContact = { email: string; name: string | null; gymName: string | null; lastAt: string; source?: 'mail' | 'gym' }

/**
 * Same-origin fetch: the admin session cookie goes with it, which is what verifyRequestAuth
 * checks. A non-2xx answer throws with the route's own `error` text, so the UI can show it.
 */
export async function emailApi<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`)
  return data as T
}

export const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export function errMessage(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback
}

export const fmtSize = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`

export function shortDate(iso: string): string {
  const d = new Date(iso)
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

export function fullDate(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/**
 * Opens a received attachment. The link is fetched at click time (Resend links expire after
 * an hour). The tab is opened before the await so the popup blocker treats it as the click's.
 */
export async function openAttachment(messageId: string, attachmentId: string): Promise<void> {
  const win = window.open('', '_blank')
  try {
    const link = await emailApi<{ url: string }>(`/api/email/attachments/${messageId}/${attachmentId}`)
    if (!link.url.startsWith('https://')) throw new Error('Unexpected download link')
    if (win) {
      win.opener = null
      win.location.href = link.url
    } else {
      window.location.assign(link.url)
    }
  } catch (e) {
    win?.close()
    throw e
  }
}
