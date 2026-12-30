'use client'

import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Bell, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { usePushState } from '@/lib/push/usePushState'
import { cn } from '@/lib/utils'

type Sheet = 'help' | 'confirm-off' | 'error' | null

function isIos(): boolean {
  const ua = navigator.userAgent
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function isInstalled(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

/**
 * A web page cannot open the phone's notification settings, and once a member has blocked notifications the
 * browser will not show its permission prompt again. So the denied and iPhone-not-installed cases show the exact
 * steps for the member's phone instead, and re-check by themselves when the member comes back to the app.
 */
function helpSteps(state: 'denied' | 'ios-needs-install'): { title: string; steps: string[] } {
  if (state === 'ios-needs-install') {
    return {
      title: 'Add GymFlow to your Home Screen',
      steps: [
        'Open this page in Safari.',
        'Tap the Share button, then Add to Home Screen.',
        'Open GymFlow from your Home Screen, come to this page and tap Turn on.',
      ],
    }
  }
  if (isIos()) {
    return {
      title: 'Allow notifications in Settings',
      steps: [
        'Open the Settings app on your iPhone.',
        'Tap Notifications, then GymFlow.',
        'Turn on Allow Notifications.',
        'Come back to GymFlow.',
      ],
    }
  }
  if (isInstalled()) {
    return {
      title: 'Allow notifications in Settings',
      steps: [
        'Touch and hold the GymFlow icon on your home screen, then tap App info.',
        'Tap Notifications.',
        'Turn notifications on.',
        'Come back to GymFlow.',
      ],
    }
  }
  return {
    title: 'Allow notifications in your browser',
    steps: [
      'Tap the lock or settings icon next to the address bar.',
      'Tap Permissions (or Site settings), then Notifications.',
      'Choose Allow.',
      'Come back to this page.',
    ],
  }
}

/** Turn push on or off from the header panel of /m/notifications: one line of explanation and the button. */
export function PushHeaderButton({ publicKey }: { publicKey: string }) {
  const { state, busy, error, enable, disable, refresh } = usePushState(publicKey)
  const [sheet, setSheet] = useState<Sheet>(null)

  // Back from the phone's settings: pick up a permission the member just allowed.
  const recheck = useCallback(async () => {
    const next = await refresh()
    if (next === 'on') { setSheet(null); return }
    if (next === 'off' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const after = await enable()
      if (after === 'on') setSheet(null)
    }
  }, [refresh, enable])

  useEffect(() => {
    if (sheet !== 'help') return
    const onVisible = () => { if (document.visibilityState === 'visible') void recheck() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [sheet, recheck])

  // A failure with no sheet open (turning off, or the server not being told) still has to be said.
  useEffect(() => {
    if (!busy && error && !sheet) toast.error(error)
    // Only when an attempt finishes, not when a sheet is closed later.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, error])

  if (state === 'unsupported') return null
  // Holds the row's height until the browser has answered, so the list below does not jump.
  if (state === null) return <div aria-hidden="true" className="min-h-[44px]" />

  async function onPress() {
    if (state === 'on') { setSheet('confirm-off'); return }
    if (state === 'denied' || state === 'ios-needs-install') { setSheet('help'); return }
    const next = await enable() // shows the browser's own Allow / Block prompt
    if (next === 'denied') setSheet('help')
    else if (next !== 'on') setSheet('error')
  }

  const on = state === 'on'
  const help = state === 'denied' || state === 'ios-needs-install' ? helpSteps(state) : null

  return (
    <>
      <div className="flex items-center gap-4">
        <p className="min-w-0 flex-1 text-base leading-[22px] text-hero-muted">
          {on ? 'Notifications are on for this phone.' : 'Get gym notices on this phone, even when the app is closed.'}
        </p>
        <button
          type="button"
          onClick={onPress}
          disabled={busy}
          aria-busy={busy}
          aria-label={on ? 'Notifications are on. Tap to turn off.' : 'Turn on notifications'}
          className={cn(
            'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-[14px] px-5 text-base font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60',
            on ? 'bg-hero-raised text-hero-silver' : 'bg-white text-ink-950',
          )}
        >
          {on && <Bell aria-hidden="true" className="h-4 w-4" />}
          {busy ? 'Please wait' : on ? 'On' : 'Turn on'}
        </button>
      </div>

      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {sheet && (
            <motion.div exit={{ opacity: 0, pointerEvents: 'none' }} transition={{ duration: 0.2 }} className="modal-overlay fixed inset-0 z-[var(--z-modal)] flex items-end justify-center bg-ink-900/50" onClick={() => setSheet(null)}>
              <div
                role="dialog"
                aria-modal="true"
                className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-surface-card p-5 pb-8 text-slate-900"
                onClick={e => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-[19px] font-bold leading-[26px] text-slate-900">
                    {sheet === 'confirm-off' ? 'Turn off notifications?' : sheet === 'error' ? 'Could not turn on' : help?.title ?? 'Notifications'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSheet(null)}
                    aria-label="Close"
                    className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500"
                  >
                    <X aria-hidden="true" className="h-5 w-5" />
                  </button>
                </div>

                {sheet === 'confirm-off' && (
                  <>
                    <p className="mt-2 text-[15px] leading-[22px] text-slate-500">
                      You will stop getting gym notices and reminders on this phone. You can turn them on again any time.
                    </p>
                    <div className="mt-5 grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setSheet(null)} className="pill-btn-outline">
                        Keep on
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => { await disable(); setSheet(null) }}
                        className="min-h-[50px] rounded-[14px] bg-red-600 text-base font-bold text-white disabled:opacity-60"
                      >
                        Turn off
                      </button>
                    </div>
                  </>
                )}

                {sheet === 'error' && (
                  <>
                    <p role="alert" className="mt-2 text-[15px] leading-[22px] text-slate-500">{error ?? 'Something went wrong. Please try again.'}</p>
                    <button type="button" onClick={() => setSheet(null)} className="pill-btn-outline mt-5">
                      Close
                    </button>
                  </>
                )}

                {sheet === 'help' && help && (
                  <>
                    <ol className="mt-3 space-y-2.5 text-[15px] leading-[22px] text-slate-500">
                      {help.steps.map((step, i) => (
                        <li key={step} className="flex gap-2.5">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[13px] font-bold text-slate-900">{i + 1}</span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                    <button
                      type="button"
                      onClick={() => void recheck()}
                      className="pill-btn mt-5"
                    >
                      I have done this. Check again
                    </button>
                  </>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}
