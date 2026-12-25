'use client'

import { LogOut } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import toast from 'react-hot-toast'
import { signOutViaApi } from '@/lib/auth/client-auth'

export function LogoutButton() {
  const router = useRouter()
  const [loading, setLoading] = useState(false)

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
        .filter((key) => key.startsWith('gymflow-member:'))
        .forEach((key) => localStorage.removeItem(key))
      sessionStorage.clear()
    } catch { /* best effort */ }

    router.replace('/auth/login')
    router.refresh()
  }

  return (
    <button type="button" className="tap-target flex min-h-[52px] w-full items-center justify-center gap-2 rounded-3xl px-4 text-sm font-semibold text-red-600 transition-colors active:bg-red-50 disabled:opacity-60" onClick={logout} disabled={loading} aria-busy={loading}>
      <LogOut aria-hidden="true" className="h-5 w-5" />
      {loading ? 'Signing out…' : 'Sign out'}
    </button>
  )
}
