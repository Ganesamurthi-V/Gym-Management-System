/**
 * The support inbox's optimistic changes, as cache patches.
 *
 * Each patch can run again over a server value that already holds the change, so rows and
 * messages are looked up by id and unread counts are only subtracted from a row that still
 * has them. `unreadTotal` (the tab badge) is only meaningful on the open list.
 */
import { CacheKeys, patch, peek, type Patch } from '@/lib/cache';
import { parseBlocks } from '@/lib/email-markup';
import type {
  EmailContact, EmailMessage, EmailThread, EmailThreadDetail, EmailThreadStatus, EmailThreadsResponse,
  LocalAttachment,
} from '@/lib/api';

/** Text whose send failed. Both are stored as lists, so a second failure never replaces the first. */
export type UnsentReply = { body: string; files: LocalAttachment[]; retryMessageId?: string; sentAt: number };
export type UnsentEmail = { contact: EmailContact | null; subject: string; body: string; files: LocalAttachment[] };

export const byNewest = (a: EmailThread, b: EmailThread) => b.last_message_at.localeCompare(a.last_message_at);

/** The thread's row in whichever cached list holds it. */
export function findThreadRow(id: string): EmailThread | undefined {
  for (const status of ['open', 'archived'] as const) {
    const row = peek<EmailThreadsResponse>(CacheKeys.emailThreads(status))?.data.threads.find(t => t.id === id);
    if (row) return row;
  }
  return undefined;
}

/** The editor's markup as the server stores it, so a local message reads like the saved one. */
export function plainText(markup: string): string {
  return parseBlocks(markup)
    .map(b => {
      const mark = b.kind === 'bullet' ? '✦ ' : b.kind === 'number' ? `${b.index}. ` : '';
      return mark + b.runs.map(r => (r.href && r.href !== r.text ? `${r.text} (${r.href})` : r.text)).join('');
    })
    .join('\n')
    .trim();
}

/**
 * Whether a reply that looked failed did go out: a request can time out after the server
 * has sent the email, and offering it again would send the person a second copy. The
 * minute of slack covers a phone clock that runs ahead of the server.
 */
export function wasDelivered(entry: UnsentReply, messages: EmailMessage[]): boolean {
  return messages.some(m => m.direction === 'outbound' && m.status === 'sent' && (
    entry.retryMessageId
      ? m.id === entry.retryMessageId
      : m.body_text?.trim() === plainText(entry.body) && new Date(m.created_at).getTime() > entry.sentAt - 60_000
  ));
}

/**
 * Which failed message row holds which kept reply (row id to entry), for the failures the
 * server recorded itself. Each row takes one entry, because two replies can read the same:
 * exact row ids are matched first, then same text, nearest in time.
 */
export function failedRowEntries<T extends UnsentReply>(entries: T[], messages: EmailMessage[]): Map<string, T> {
  const failed = messages.filter(m => m.status === 'failed');
  const byRow = new Map<string, T>();
  const free = new Set(entries);
  const take = (rowId: string, entry: T) => { byRow.set(rowId, entry); free.delete(entry); };
  for (const m of failed) {
    const entry = entries.find(u => u.retryMessageId === m.id);
    if (entry) take(m.id, entry);
  }
  for (const m of failed) {
    if (byRow.has(m.id)) continue;
    const at = new Date(m.created_at).getTime();
    const [nearest] = [...free]
      .filter(u => plainText(u.body) === m.body_text?.trim())
      .sort((a, b) => Math.abs(a.sentAt - at) - Math.abs(b.sentAt - at));
    if (nearest) take(m.id, nearest);
  }
  return byRow;
}

/** Changes one row (null removes it) and returns how to undo that. */
type ChangeRow = (id: string, apply: (row: EmailThread) => EmailThread | null) => () => void;

// Inbox pages after the first are the list screen's own state, out of the cache's reach, so
// the screen lends its way of changing them to whoever else acts on a thread.
let olderRows: ChangeRow | null = null;

export function registerOlderRows(change: ChangeRow): () => void {
  olderRows = change;
  return () => {
    if (olderRows === change) olderRows = null;
  };
}

/** Does nothing when no inbox is mounted or the row is not on an older page. */
export const changeOlderRow: ChangeRow = (id, apply) => olderRows?.(id, apply) ?? (() => {});

function withoutRow(status: EmailThreadStatus, id: string): Patch {
  return patch<EmailThreadsResponse>(CacheKeys.emailThreads(status), d => {
    const row = d.threads.find(t => t.id === id);
    if (!row) return d;
    return {
      ...d,
      threads: d.threads.filter(t => t.id !== id),
      unreadTotal: status === 'open' ? Math.max(0, d.unreadTotal - row.unread_count) : d.unreadTotal,
    };
  });
}

export function threadRemoved(id: string): Patch[] {
  return [withoutRow('open', id), withoutRow('archived', id)];
}

export function listCleared(status: EmailThreadStatus): Patch[] {
  return [patch<EmailThreadsResponse>(CacheKeys.emailThreads(status), d => {
    const unreadTotal = status === 'open' ? 0 : d.unreadTotal;
    if (d.threads.length === 0 && d.nextCursor === null && d.unreadTotal === unreadTotal) return d;
    return { threads: [], nextCursor: null, unreadTotal };
  })];
}

export function threadMoved(row: EmailThread, target: EmailThreadStatus): Patch[] {
  const moved: EmailThread = { ...row, status: target };
  return [
    withoutRow(target === 'open' ? 'archived' : 'open', row.id),
    patch<EmailThreadsResponse>(CacheKeys.emailThreads(target), d => {
      if (d.threads.some(t => t.id === row.id)) return d;
      return {
        ...d,
        threads: [...d.threads, moved].sort(byNewest),
        unreadTotal: target === 'open' ? d.unreadTotal + row.unread_count : d.unreadTotal,
      };
    }),
    patch<EmailThreadDetail>(CacheKeys.emailThread(row.id), d =>
      (d.thread.status === target ? d : { ...d, thread: { ...d.thread, status: target } })),
  ];
}

export function threadRead(id: string): Patch[] {
  return (['open', 'archived'] as const).map(status =>
    patch<EmailThreadsResponse>(CacheKeys.emailThreads(status), d => {
      const row = d.threads.find(t => t.id === id);
      if (!row || row.unread_count === 0) return d;
      return {
        ...d,
        threads: d.threads.map(t => (t.id === id ? { ...t, unread_count: 0 } : t)),
        unreadTotal: status === 'open' ? Math.max(0, d.unreadTotal - row.unread_count) : d.unreadTotal,
      };
    }));
}

export function messageRemoved(threadId: string, messageId: string): Patch[] {
  return [patch<EmailThreadDetail>(CacheKeys.emailThread(threadId), d =>
    (d.messages.some(m => m.id === messageId)
      ? { ...d, messages: d.messages.filter(m => m.id !== messageId) }
      : d))];
}

export function draftDismissed(threadId: string): Patch[] {
  return [patch<EmailThreadDetail>(CacheKeys.emailThread(threadId), d =>
    (d.thread.ai_draft === null && d.thread.ai_draft_status === 'none' && !d.thread.ai_needs_human
      ? d
      : { ...d, thread: { ...d.thread, ai_draft: null, ai_draft_status: 'none', ai_needs_human: false } }))];
}

/** A reply shown before the server has it: a new message, or a failed one going out again. */
export function replyQueued({ threadId, text, files, retryMessageId }: {
  threadId: string;
  text: string;
  files: LocalAttachment[];
  retryMessageId?: string;
}): Patch[] {
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const body = plainText(text);
  const attachments = files.map((f, i) => ({ id: `local-${now}-${i}`, filename: f.name, content_type: f.type, size: f.size }));
  const detailKey = CacheKeys.emailThread(threadId);

  if (retryMessageId) {
    // The server updates the failed row in place and leaves the thread's list row alone.
    return [patch<EmailThreadDetail>(detailKey, d => {
      if (!d.messages.some(m => m.id === retryMessageId && m.status === 'failed')) return d;
      return {
        ...d,
        messages: d.messages.map(m => (m.id === retryMessageId
          ? { ...m, status: 'sending', error: null, body_text: body, attachments }
          : m)),
      };
    })];
  }

  // A refresh during the send can already hold the server's own row for this reply: any
  // outbound message that was not there when Send was pressed means "do not add another".
  const known = new Set(peek<EmailThreadDetail>(detailKey)?.data.messages.map(m => m.id));
  const lastAt = findThreadRow(threadId)?.last_message_at;

  const detail = patch<EmailThreadDetail>(detailKey, d => {
    if (d.messages.some(m => m.direction === 'outbound' && !known.has(m.id))) return d;
    const message: EmailMessage = {
      id: `local-${now}`,
      direction: 'outbound',
      from_email: '',
      from_name: 'GymFlow Support',
      to_emails: [d.thread.counterparty_email],
      subject: d.thread.subject,
      body_text: body,
      auth_result: null,
      attachments,
      is_auto: false,
      status: 'sending',
      error: null,
      created_at: createdAt,
    };
    return {
      thread: { ...d.thread, ai_draft: null, ai_draft_status: 'none', ai_needs_human: false },
      messages: [...d.messages, message],
    };
  });

  const lists = (['open', 'archived'] as const).map(status =>
    patch<EmailThreadsResponse>(CacheKeys.emailThreads(status), d => {
      const row = d.threads.find(t => t.id === threadId);
      // A row that has moved on since Send was pressed already tells a newer story.
      if (!row || row.last_message_at !== lastAt) return d;
      const updated: EmailThread = {
        ...row,
        snippet: body.replace(/\s+/g, ' ').slice(0, 140),
        last_direction: 'outbound',
        last_message_at: createdAt,
        unread_count: 0,
      };
      return {
        ...d,
        threads: [updated, ...d.threads.filter(t => t.id !== threadId)],
        unreadTotal: status === 'open' ? Math.max(0, d.unreadTotal - row.unread_count) : d.unreadTotal,
      };
    }));

  return [detail, ...lists];
}
