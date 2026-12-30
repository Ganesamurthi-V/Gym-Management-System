'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import { fetchSession, signOutViaApi } from '@/lib/auth/client-auth'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { LogOut, User, Bell, ChevronRight, Compass, Plug } from 'lucide-react'
import { useRealtimeChannel } from '@/lib/hooks/useRealtimeChannel'
import { useRealtimeInvalidation } from '@/lib/hooks/useRealtimeInvalidation'
import { tourAttr } from '@/lib/tours/anchors'
import { requestTourRestart } from '@/lib/tours/tour-state'

interface AccountMenuProps {
  initialEmail?: string | null
  initialGymId?: string | null
  initialGymName?: string | null
}

export default function AccountMenu({ initialEmail, initialGymId, initialGymName }: AccountMenuProps = {}) {
  const [isOpen, setIsOpen] = useState(false)
  const [email, setEmail] = useState<string | null>(initialEmail ?? null)
  const [gymId, setGymId] = useState<string | null>(initialGymId ?? null)
  const [gymName, setGymName] = useState<string | null>(initialGymName ?? null)
  const [unreadCount, setUnreadCount] = useState(0)
  const currentUserId = useRef<string | null>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const router = useRouter()

  useEffect(() => {
    /**
     * Resolves just the notification badge.
     *
     * Split out from `fetchForUser` because the common path has valid gym props
     * but an unknown count: AppShell does not query unread messages, so that a
     * cosmetic badge cannot gate the shell's time-to-first-byte.
     */
    async function fetchUnreadCount() {
      try {
        const res = await fetch('/api/support/unread-count')
        const json = await res.json()
        if (!cancelled && res.ok && json.data) {
          setUnreadCount(json.data.count ?? 0)
        }
      } catch {
        // A badge that fails to load must never disturb the shell.
      }
    }

    async function fetchForUser(_userId: string, userEmail: string) {
      setEmail(userEmail)
      // Fetch gym info via API
      const res = await fetch('/api/account/gym')
      const json = await res.json()
      if (res.ok && json.data) {
        setGymName(json.data.name ?? null)
        setGymId(json.data.id ?? null)
      }

      // Fetch unread count via API
      const unreadRes = await fetch('/api/support/unread-count')
      const unreadJson = await unreadRes.json()
      if (unreadRes.ok && unreadJson.data) {
        setUnreadCount(unreadJson.data.count ?? 0)
      }
    }

    // Resolve who is signed in from the session cookie, server-side.
    //
    // This replaced `supabase.auth.onAuthStateChange(...)`. That subscription
    // existed to seed the menu on mount — it fires immediately with the current
    // session — and to react to login/logout. Both sign-in and sign-out in this
    // app perform a full navigation (`window.location.href` / `router.replace`),
    // so the component remounts and this effect re-runs. The one-shot read is
    // therefore equivalent, minus the direct connection to Supabase.
    let cancelled = false

    fetchSession().then(session => {
      if (cancelled) return

      if (!session.authenticated || !session.userId) {
        currentUserId.current = null
        setEmail(null)
        setGymName(null)
        setGymId(null)
        setUnreadCount(0)
        return
      }

      if (currentUserId.current === session.userId) return
      currentUserId.current = session.userId

      // Use server-rendered props only when we have all of them AND the
      // session belongs to the same user the server rendered for.
      // If initialGymId or initialGymName is missing (e.g. mid-onboarding),
      // fall through to fetchForUser so we don't silently show stale/empty state.
      const isSameUser = session.email === initialEmail
      const haveAllProps = initialGymId && initialGymName

      if (isSameUser && haveAllProps) {
        setEmail(initialEmail ?? null)
        setGymId(initialGymId ?? null)
        setGymName(initialGymName ?? null)

        // Not server-rendered — fetch it without blocking anything.
        void fetchUnreadCount()
      } else {
        fetchForUser(session.userId, session.email ?? '')
      }
    })

    return () => { cancelled = true }
  }, [initialEmail, initialGymId, initialGymName])

  // Sync prop changes from ShellGuard (for instant name updates)
  useEffect(() => {
    if (initialGymName && initialGymName !== gymName) {
      setGymName(initialGymName)
    }
  }, [initialGymName, gymName])

  const syncUnreadCount = useCallback(async () => {
    if (!gymId) return
    const res = await fetch('/api/support/unread-count')
    const json = await res.json()
    if (res.ok && json.data) {
      setUnreadCount(json.data.count ?? 0)
    }
  }, [gymId])

  useRealtimeChannel({
    channelName: `owner_account_messages_${gymId ?? 'disabled'}`,
    enabled: Boolean(gymId),
    subscriptions: [],
    onResync: syncUnreadCount,
  })

  useRealtimeInvalidation({
    channelName: `gym:${gymId ?? 'disabled'}:support`,
    enabled: Boolean(gymId),
    privateChannel: true,
    onInvalidate: syncUnreadCount,
  })

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleLogout = async () => {
    await signOutViaApi()
    router.push('/auth/login')
  }

  // Show gym name initials (up to 2 words), fallback to email initials
  const initials = gymName
    ? gymName.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()
    : email
    ? email.substring(0, 2).toUpperCase()
    : 'GY'

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        {...tourAttr('accountMenu')}
        className="relative w-8 h-8 bg-gradient-to-br from-brand-100 to-brand-200 rounded-full flex items-center justify-center hover:ring-2 hover:ring-brand-300 transition-all"
        title={gymName ?? email ?? ''}
      >
        <span className="text-brand-700 font-bold text-xs">{initials}</span>
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-red-500 border-2 border-white rounded-full" />
        )}
      </button>

      {isOpen && (
        <>
          {/* Mobile Overlay */}
          <div className="fixed inset-0 bg-black/20 z-40 md:hidden" onClick={() => setIsOpen(false)} />

          {/* Dropdown Panel */}
          <div className="fixed md:absolute top-[calc(3.5rem+var(--gf-banner-h,0px))] md:top-full left-3 right-3 xs:left-4 xs:right-4 md:left-auto md:right-0 mt-2 md:w-64 bg-surface rounded-2xl shadow-xl border border-slate-100 z-50 overflow-hidden transition-all animate-pop-in">
            <div className="p-4 border-b border-slate-50">
              {gymName && <p className="text-sm font-bold text-slate-900 truncate">{gymName}</p>}
              <p className="text-xs font-medium text-slate-400 truncate mt-0.5">{email}</p>
            </div>

            <div className="p-2">
              <Link href="/owner/account" onClick={() => setIsOpen(false)}
                className="w-full flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 transition-colors group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-brand-50 rounded-lg flex items-center justify-center text-brand-600">
                    <User className="w-4 h-4" />
                  </div>
                  <span className="text-sm font-semibold text-slate-700">Account Settings</span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-slate-400" />
              </Link>

              <Link href="/owner/account/notifications" onClick={() => setIsOpen(false)}
                className="w-full flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 transition-colors group"
              >
                <div className="flex items-center gap-3">
                  <div className="relative w-8 h-8 bg-amber-50 rounded-lg flex items-center justify-center text-amber-600">
                    <Bell className="w-4 h-4" />
                    {unreadCount > 0 && (
                      <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-red-500 border-2 border-white rounded-full flex items-center justify-center">
                        <span className="text-[8px] font-bold text-white leading-none">{unreadCount > 99 ? '99+' : unreadCount}</span>
                      </span>
                    )}
                  </div>
                  <span className="text-sm font-semibold text-slate-700">Contact & Support</span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-slate-400" />
              </Link>

              <button
                onClick={() => { setIsOpen(false); requestTourRestart() }}
                className="w-full flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 transition-colors group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-emerald-50 rounded-lg flex items-center justify-center text-emerald-600">
                    <Compass className="w-4 h-4" />
                  </div>
                  <span className="text-sm font-semibold text-slate-700">Take the tour again</span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-slate-400" />
              </button>

              <Link href="/owner/account/integrations" onClick={() => setIsOpen(false)}
                className="w-full flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 transition-colors group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-violet-50 rounded-lg flex items-center justify-center text-violet-600">
                    <Plug className="w-4 h-4" />
                  </div>
                  <span className="text-sm font-semibold text-slate-700">Integrations</span>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-slate-400" />
              </Link>
            </div>

            <div className="p-2 border-t border-slate-50">
              <button onClick={handleLogout}
                className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-red-50 text-red-600 transition-colors"
              >
                <div className="w-8 h-8 bg-red-50 rounded-lg flex items-center justify-center">
                  <LogOut className="w-4 h-4" />
                </div>
                <span className="text-sm font-bold">Logout</span>
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
