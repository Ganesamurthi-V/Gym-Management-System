'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Bot, Check, ChevronLeft, ChevronRight, Copy, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { setAiConnectorEnabled } from './ai-connector-actions'
import { tourAttr } from '@/lib/tours/anchors'

export interface AiActivityRow {
  id: string
  tool: string
  ok: boolean
  created_at: string
}

const istFormat = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
})

function readableTool(tool: string) {
  return tool.replace(/_/g, ' ')
}

const ACTIVITY_PAGE_SIZE = 5

export default function AiConnectorCard({
  enabled: serverEnabled,
  mcpUrl,
  activity,
}: {
  enabled: boolean
  mcpUrl: string
  activity: AiActivityRow[]
}) {
  const router = useRouter()
  const [enabled, setEnabled] = useState(serverEnabled)
  const [prevServerEnabled, setPrevServerEnabled] = useState(serverEnabled)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [activityPage, setActivityPage] = useState(0)

  // Clamped at render so a refresh that returns fewer rows never leaves the list on a page that no longer exists.
  const pageCount = Math.max(1, Math.ceil(activity.length / ACTIVITY_PAGE_SIZE))
  const currentPage = Math.min(activityPage, pageCount - 1)
  const pageStart = currentPage * ACTIVITY_PAGE_SIZE
  const pageRows = activity.slice(pageStart, pageStart + ACTIVITY_PAGE_SIZE)

  // Resync when router.refresh() brings a new server value (a copied prop would otherwise go stale).
  if (serverEnabled !== prevServerEnabled) {
    setPrevServerEnabled(serverEnabled)
    setEnabled(serverEnabled)
  }

  async function toggle() {
    const next = !enabled
    setBusy(true)
    setError(null)
    try {
      const res = await setAiConnectorEnabled({ enabled: next })
      if (!res.ok) {
        setError(res.error ?? 'Could not save. Please try again.')
        return
      }
      setEnabled(next)
      router.refresh()
    } catch {
      setError('Could not save. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(mcpUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Could not copy. Select the address and copy it by hand.')
    }
  }

  return (
    <div className="card p-5 space-y-4" {...tourAttr('integrationsAi')}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 bg-brand-100 rounded-lg flex items-center justify-center flex-shrink-0">
            <Bot className="w-4 h-4 text-brand-600" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-bold text-brand-600 uppercase tracking-widest">AI assistant (Claude / ChatGPT)</p>
            <p className="text-xs text-slate-400 mt-0.5">Ask questions about your gym in plain words</p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Turn the AI assistant on or off"
          disabled={busy}
          onClick={toggle}
          className={cn(
            'relative inline-flex h-7 w-12 flex-shrink-0 items-center rounded-full transition-colors disabled:opacity-60',
            enabled ? 'bg-brand-500' : 'bg-slate-300',
          )}
        >
          <span
            className={cn(
              'inline-flex h-5 w-5 items-center justify-center rounded-full bg-white shadow transition-transform',
              enabled ? 'translate-x-6' : 'translate-x-1',
            )}
          >
            {busy && <Loader2 className="h-3 w-3 animate-spin text-slate-500" aria-hidden="true" />}
          </span>
        </button>
      </div>

      <p className={cn('text-xs font-semibold', enabled ? 'text-emerald-600' : 'text-slate-500')}>
        {enabled ? 'On. Connected assistants can use your gym data.' : 'Off. No assistant can see your gym data.'}
      </p>
      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
          {error}
        </p>
      )}

      <div className="rounded-xl border border-surface-border bg-surface-secondary p-4 space-y-3">
        <p className="text-sm font-semibold text-slate-800">How to connect</p>
        <div>
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">Your connector address</p>
          <div className="mt-1 flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-lg border border-surface-border bg-surface-card px-3 py-2 text-xs text-slate-800">
              {mcpUrl}
            </code>
            <button
              type="button"
              onClick={copyUrl}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-surface-border bg-surface-card px-3 text-xs font-semibold text-slate-700 hover:bg-surface-secondary"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>

        <div>
          <p className="text-xs font-bold text-slate-700">Claude</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-xs text-slate-600">
            <li>Open Claude, then Settings, then Connectors.</li>
            <li>Choose Add custom connector.</li>
            <li>Name it GymFlow and paste the address above.</li>
            <li>Tap Connect, sign in to GymFlow, then tap Approve.</li>
          </ol>
        </div>
        <div>
          <p className="text-xs font-bold text-slate-700">ChatGPT</p>
          <p className="mt-1 text-xs text-slate-600">
            Needs a ChatGPT plan that allows custom connectors (Business or Enterprise, with developer mode on). Add a
            new connector with the same address, then sign in and approve.
          </p>
        </div>
      </div>

      <a
        href="https://www.thegymflow.in/ai-assistant-guide"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-block text-xs font-semibold text-brand-600 hover:underline"
      >
        Read the full guide
      </a>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <p className="text-xs font-bold text-emerald-800">What it can do</p>
          <p className="mt-1 text-xs text-emerald-800">
            Answer questions about members, renewals, dues, attendance and revenue. It can prepare reminders, check-ins
            and due payments, but they happen only after you confirm.
          </p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="text-xs font-bold text-amber-800">What it never does</p>
          <p className="mt-1 text-xs text-amber-800">
            It never deletes anything, gives refunds or changes your settings. Member phone numbers are not shared with
            it.
          </p>
        </div>
      </div>

      <div>
        <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">Recent activity</p>
        {activity.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">Nothing yet. Activity shows here once an assistant uses your gym data.</p>
        ) : (
          <>
          <ul className="mt-2 divide-y divide-surface-border rounded-xl border border-surface-border">
            {pageRows.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-800 capitalize">{readableTool(row.tool)}</p>
                  <p className="text-[11px] text-slate-400">{istFormat.format(new Date(row.created_at))} IST</p>
                </div>
                <span
                  className={cn(
                    'flex-shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold',
                    row.ok ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700',
                  )}
                >
                  {row.ok ? 'OK' : 'Failed'}
                </span>
              </li>
            ))}
          </ul>
          {pageCount > 1 && (
            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setActivityPage(currentPage - 1)}
                disabled={currentPage === 0}
                aria-label="Newer activity"
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-surface-border bg-surface-card px-3 text-xs font-semibold text-slate-700 hover:bg-surface-secondary disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Newer
              </button>
              <p className="text-xs text-slate-500" aria-live="polite">
                {pageStart + 1}-{pageStart + pageRows.length} of {activity.length}
              </p>
              <button
                type="button"
                onClick={() => setActivityPage(currentPage + 1)}
                disabled={currentPage >= pageCount - 1}
                aria-label="Older activity"
                className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border border-surface-border bg-surface-card px-3 text-xs font-semibold text-slate-700 hover:bg-surface-secondary disabled:opacity-40"
              >
                Older
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
          </>
        )}
      </div>
    </div>
  )
}
