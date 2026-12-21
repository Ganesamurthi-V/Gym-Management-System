'use client'

import { useEffect } from 'react'
import { isInAppNavigationAway } from '@/lib/owner/leave-guard'

/**
 * Asks before the owner leaves a half-filled form.
 *
 * The App Router has no "before navigate" hook, so in-app links (sidebar, bottom nav, back links) are caught with
 * one capture-phase click listener on the document. It runs before React's root listener, so cancelling here also
 * stops next/link from navigating. Closing the tab, reloading or leaving the site goes through beforeunload, where
 * the browser shows its own wording.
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

    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [active, message])
}
