'use client'

import { useEffect, useRef, useState } from 'react'
import { Bot, Check, Copy, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { setAiConnectorEnabled } from './ai-connector-actions'
import { tourAttr } from '@/lib/tours/anchors'
import { useOptimistic } from '@/lib/hooks/useOptimistic'
import { optimisticErrorMessage, unwrapAction } from '@/lib/optimistic/errors'

export default function AiConnectorCard({
  enabled: serverEnabled,
  mcpUrl,
}: {
  enabled: boolean
  mcpUrl: string
}) {
  // Scoped: the switch still shows as changing if the owner leaves and comes back mid-save.
  const { value: enabled, mutate, isPending } = useOptimistic(serverEnabled, 'ai-connector')
  const busy = isPending('ai-connector')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  function toggle() {
    const next = !enabled
    setError(null)
    void mutate({
      key: 'ai-connector',
      apply: () => next,
      serverAction: true,
      commit: async () => unwrapAction(await setAiConnectorEnabled({ enabled: next })),
      onRollback: err => {
        if (!mounted.current) return false
        setError(optimisticErrorMessage(err))
        return true
      },
    })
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
            <p className="text-xs font-bold text-brand-600 uppercase tracking-widest">
              AI assistant ({' '}
              <img src="/logos/claude.svg" alt="" className="inline-block h-3.5 w-3.5 align-[-2px]" /> Claude /{' '}
              {/* The file is black; invert keeps it visible on the dark card. */}
              <img src="/logos/openai.svg" alt="" className="inline-block h-3.5 w-3.5 align-[-2px] dark:invert" /> ChatGPT)
            </p>
            <p className="text-xs text-slate-400 mt-0.5">Ask questions about your gym in plain words</p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Turn the AI assistant on or off"
          disabled={busy}
          aria-busy={busy}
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

      {/* A privacy claim, so it is only made once the server has confirmed. */}
      <p role="status" className={cn('text-xs font-semibold', enabled && !busy ? 'text-emerald-600' : 'text-slate-500')}>
        {busy
          ? enabled ? 'Turning on…' : 'Turning off…'
          : enabled ? 'On. Connected assistants can use your gym data.' : 'Off. No assistant can see your gym data.'}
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
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-xs text-slate-600">
            <li>Open ChatGPT and go to Plugins.</li>
            <li>Tap Add, then Add custom MCP server.</li>
            <li>Name it GymFlow, paste the address above and leave Authentication on OAuth.</li>
            <li>Tick I understand and want to continue, then tap Create as a plugin.</li>
            <li>Tap Continue to GymFlow, sign in, then tap Approve.</li>
            <li>Start a chat with $gymflow followed by your question.</li>
          </ol>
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
    </div>
  )
}
