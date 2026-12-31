import 'server-only'

/**
 * Our own test and demo gyms on the live app. PostHog does not record their owner or members, so
 * the recordings only show real customers. Kept in an env var because this repository is public.
 */
export function isRecordingExcludedGym(gymId: string): boolean {
  return (process.env.RECORDING_EXCLUDED_GYM_IDS ?? '')
    .split(',')
    .map(s => s.trim())
    .includes(gymId)
}
