'use client'

import { useEffect } from 'react'
import { isInAppNavigationAway, isLeaveGuardState, LEAVE_GUARD_STATE_KEY } from '@/lib/owner/leave-guard'

/**
 * Asks before the owner leaves a half-filled form.
 *
 * The App Router has no "before navigate" hook, so in-app links (sidebar, bottom nav, back links) are caught with
 * one capture-phase click listener on the document. It runs before React's root listener, so cancelling here also
 * stops next/link from navigating. Closing the tab, reloading or leaving the site goes through beforeunload, where
 * the browser shows its own wording.
 *
 * The browser back button and the phone's back gesture fire no click, so while the form is dirty one extra history
 * entry for this same page sits on top. Back lands on the real entry underneath (same URL, so nothing visible
 * changes) and fires popstate: staying puts the extra entry back, leaving steps back once more. The entry keeps
 * Next's own history.state, so the router treats it as this page. It is left in place when the form is saved or
 * cleared, which costs at most one extra Back later.
 */
export function useUnsavedChangesWarning(active: boolean, message: string) {
  useEffect(() => {
    if (!active) return

    function onBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault()
      // Older Chromium only shows the prompt when returnValue is set.
      e.returnValue = ''
    }

    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return
      if (!isInAppNavigationAway(link.href, window.location.href)) return
      if (!window.confirm(message)) {
        e.preventDefault()
        e.stopPropagation()
      }
    }

    let leaving = false
    function pushGuard() {
      window.history.pushState({ ...(window.history.state ?? {}), [LEAVE_GUARD_STATE_KEY]: true }, '', window.location.href)
    }
    function onPopState() {
      if (leaving) return
      if (window.confirm(message)) {
        leaving = true
        window.history.back()
      } else {
        pushGuard()
      }
    }

    if (!isLeaveGuardState(window.history.state)) pushGuard()
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('popstate', onPopState)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('popstate', onPopState)
      document.removeEventListener('click', onClick, true)
    }
  }, [active, message])
}
