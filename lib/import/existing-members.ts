import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { memberKeys } from '@/lib/import/existing'

/** PostgREST returns at most 1000 rows per request. */
const PAGE = 1000

/** Keys of every member of the gym. Phones are compared here, not in SQL: hand-typed ones are stored as typed. */
export async function loadMemberKeys(supabase: SupabaseClient, gymId: string) {
  const keys = new Set<string>()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('members')
      .select('name, phone, legacy_member_id, member_number')
      .eq('gym_id', gymId)
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) return { keys: null, error }
    for (const m of data) for (const k of memberKeys(m)) keys.add(k)
    if (data.length < PAGE) return { keys, error: null }
  }
}
