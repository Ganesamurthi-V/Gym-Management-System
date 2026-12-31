import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { withAuth, apiError, apiSuccess } from '@/lib/api/withAuth'
import { loadMemberKeys } from '@/lib/import/existing-members'

/** The whole sheet is asked about at once, not one save group: the keys are only looked up in a set held in memory. */
const MAX_KEYS = 10_000
const schema = z.object({ keys: z.array(z.string().max(400)).max(MAX_KEYS) })

/** Which people of an import file the gym already has (see lib/import/existing.ts for the keys). Reads only. */
export const POST = withAuth('IMPORT_EXISTING', async (req: NextRequest, { supabase, gym, log }) => {
  const parsed = schema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return apiError(400, 'BAD_REQUEST', 'Invalid import data')

  const { keys, error } = await loadMemberKeys(supabase, gym.id)
  if (!keys) {
    log.error('import existing members lookup failed', error)
    return apiError(500, 'DATABASE_ERROR', 'Could not check your members. Please try again.')
  }
  return apiSuccess({ existing: parsed.data.keys.filter(k => keys.has(k)) })
})
