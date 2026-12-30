'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import toast from 'react-hot-toast'
import { Sheet } from '@/components/ui/motion/Sheet'
import { signOutViaApi } from '@/lib/auth/client-auth'
import { NOTIF_SEEN_KEY } from '@/lib/member/notificationSeen'

export function LogoutButton() {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [asking, setAsking] = useState(false)

  async function logout() {
    setLoading(true)
    try {
      const signedOut = await signOutViaApi('local')
      if (!signedOut) throw new Error('Sign-out request failed')
    } catch {
      toast.error('Could not sign out. Please try again.')
      setLoading(false)
      return
    }

    // Signed out on the server: a phone that refuses to clear its storage must not leave us stuck here.
    try {
      if ('caches' in window) {
        const cacheNames = await caches.keys()
        await Promise.all(cacheNames.map((name) => caches.delete(name)))
      }
      Object.keys(localStorage)
        .filter((key) => key.startsWith('gymflow-member:') || key === NOTIF_SEEN_KEY)
        .forEach((key) => localStorage.removeItem(key))
      sessionStorage.clear()
    } catch { /* best effort */ }

    router.replace('/auth/login')
    router.refresh()
  }

  return (
    <>
      <button
        type="button"
        className="pill-btn-outline border-red-600 text-red-600 focus-visible:outline-red-600"
        onClick={() => setAsking(true)}
      >
        Sign out
      </button>
      <Sheet
        open={asking}
        onOpenChange={(open) => { if (!loading) setAsking(open) }}
        title="Sign out?"
        description="You will need to sign in again to see your workouts and membership."
      >
        <div className="pt-2">
          <button type="button" className="pill-btn" onClick={() => setAsking(false)} disabled={loading}>
            Stay signed in
          </button>
          <button
            type="button"
            className="mt-1 min-h-[48px] w-full text-base font-bold text-red-600 disabled:opacity-60"
            onClick={logout}
            disabled={loading}
            aria-busy={loading}
          >
            {loading ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </Sheet>
    </>
  )
}
