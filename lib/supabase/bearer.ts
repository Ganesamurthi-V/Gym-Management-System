import 'server-only'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getSupabaseAnonKey, getSupabaseUrl } from '@/lib/supabase/env'

/**
 * Supabase client that acts as the user who owns `accessToken` (an OAuth access token issued by
 * Supabase Auth to an AI client). PostgREST reads the Authorization header, so RLS applies exactly as
 * for that user. No cookies and no session persistence: the token is per request and never stored.
 */
export function createBearerClient(accessToken: string): SupabaseClient {
  return createClient(getSupabaseUrl(), getSupabaseAnonKey(), {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}
