import { cache } from 'react'
import type { User } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { timed } from '@/lib/perf'
import { computeSubscriptionState } from './subscription-utils'

// ── Auth ──────────────────────────────────────────────────────────────────────
// Two local, zero-network calls:
//
//   getClaims()  — verifies the JWT signature locally. This project signs access
//                  tokens with ES256 and publishes a JWKS, so verification uses
//                  the cached public key. Measured at ~1ms, versus ~173ms for
//                  auth.getUser(), which makes an HTTP call to the Auth server
//                  to learn the same thing. Verified against the live project:
//                  a token with an edited payload is rejected outright.
//   getSession() — supplies the full User object (email, user_metadata,
//                  created_at) that callers rely on. Reads the cookie only.
//
// getClaims() is the authorization signal; getSession() only shapes the result.
// Middleware performs the same verified check before any Server Component
// renders, and Postgres RLS remains the authority on row access.
export const getAuthUser = cache(async () => {
  const supabase = await createClient()
  const { data, error } = await supabase.auth.getClaims()

  // No valid signature → treat as signed out regardless of cookie contents.
  const claims = data?.claims
  if (error || !claims?.sub) {
    return { user: null as User | null, error: error ?? null }
  }

  // Built from the VERIFIED claims rather than from `getSession().user`.
  // Besides being strictly more trustworthy, this avoids the
  // "Using the user object as returned from supabase.auth.getSession() could be
  // insecure" warning that supabase-js logged on every single render.
  //
  // `created_at` is not carried in the JWT. No consumer of getAuthUser() reads
  // it (no code reads it from here), so it is left empty rather than faked.
  const user = {
    id: claims.sub,
    aud: (claims.aud as string) ?? 'authenticated',
    role: claims.role as string | undefined,
    email: claims.email as string | undefined,
    phone: claims.phone as string | undefined,
    app_metadata: (claims.app_metadata as Record<string, unknown>) ?? {},
    user_metadata: (claims.user_metadata as Record<string, unknown>) ?? {},
    is_anonymous: Boolean(claims.is_anonymous),
    created_at: '',
  } as unknown as User

  return { user, error: null }
})

// ── Gym core row (ONE query, never cached) ────────────────────────────────────
// Every gym-related helper below reads from this single query.
//
// Previously there were three separate single-row SELECTs against `gyms` on
// every navigation — getGym (Redis 120s), getGymSubscription (uncached) and
// getGymIsActive (uncached). Measured on the live project, ANY single-row gyms
// query costs ~200ms, and a query selecting ALL of these columns also costs
// ~205ms. So the extra columns are free and the extra round trips were not:
//
//   before: getGym(73ms Redis hit) → then max(sub 195ms, active 209ms) = ~282ms
//           (cold: 206 + 209 = ~415ms)
//   after:  one merged query                                          = ~205ms
//
// Deliberately NOT Redis-cached. `is_active` and the subscription columns are
// access-control critical — caching them is what caused the historical paywall
// bypass and "stuck on expired page" bugs. Wrapping in React `cache()` still
// deduplicates within a single render pass (AppShell + layout + page all share
// one query) without ever serving a cross-request cached result, so a ban or an
// expiry takes effect on the very next navigation. `is_active` covers
// login_disabled too: a database trigger keeps login_disabled = NOT is_active.
export type GymCoreRow = {
  id: string
  name: string
  owner_id: string
  created_at: string
  onboarding_completed: boolean | null
  onboarding_data: Record<string, unknown> | null
  is_active: boolean | null
  subscription_status: string | null
  plan_type: string | null
  trial_ends_at: string | null
  subscription_ends_at: string | null
  whatsapp_addon_until: string | null
}

const GYM_CORE_COLUMNS =
  'id, name, owner_id, created_at, onboarding_completed, onboarding_data, is_active, subscription_status, plan_type, trial_ends_at, subscription_ends_at, whatsapp_addon_until'

export const getGymCore = cache(async (userId: string) => {
  const supabase = await createClient()
  const { data: gym, error } = await timed('gym core (merged, 1 query)', () =>
    supabase.from('gyms').select(GYM_CORE_COLUMNS).eq('owner_id', userId).single()
  )
  return { gym: (gym as GymCoreRow | null) ?? null, error }
})

// ── Gym identity ──────────────────────────────────────────────────────────────
// Same shape callers already expect (id, name, onboarding_completed, owner_id,
// created_at, onboarding_data). Now served from the shared getGymCore query, so
// this no longer costs its own round trip or needs Redis invalidation.
export const getGym = cache(async (userId: string) => {
  const { gym, error } = await getGymCore(userId)
  if (!gym) return { gym: null, error }
  return {
    gym: {
      id: gym.id,
      name: gym.name,
      onboarding_completed: gym.onboarding_completed,
      owner_id: gym.owner_id,
      created_at: gym.created_at,
      onboarding_data: gym.onboarding_data,
    },
    error,
  }
})

// ── Unread admin messages ─────────────────────────────────────────────────────
// REMOVED from the server render path.
//
// This used to be awaited inside AppShell's `Promise.all`, which meant the shell
// paid the slower of it and the gym row. Measured on this project the unread
// count is the slower one whenever its Redis entry has expired (~214ms vs
// ~157ms), and because AppShell is a LAYOUT nothing downstream — not even the
// `loading.tsx` skeleton — could be streamed until it resolved. A cosmetic
// notification badge was therefore setting time-to-first-byte for every owner
// page roughly every 30 seconds.
//
// `AccountMenu` now fetches it from `/api/support/unread-count` on mount, off
// the critical path. The gym row still blocks, because it carries `is_active`
// and the subscription columns behind the paywall redirect, and a redirect has
// to be decided before any HTML is streamed.

// ── Subscription state helper ─────────────────────────────────────────────────
// Computes the effective subscription state from a full gym row or from just its
// subscription columns.
type GymSubFields = {
  subscription_status?: string | null
  plan_type?: string | null
  trial_ends_at?: string | null
  subscription_ends_at?: string | null
} | null

export function getSubscriptionState(gym: GymSubFields) {
  return computeSubscriptionState(gym as any)
}
