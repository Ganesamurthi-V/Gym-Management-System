/**
 * True when the app is being served from the developer's own machine.
 *
 * PostHog session recordings from `npm run dev` (localhost:3004) were landing in the same project as real
 * owners on app.thegymflow.in and skewing the new-user behaviour reports, so recording is switched off for
 * these hosts. Kept import-free so it can be unit tested and used from `instrumentation-client.ts`.
 */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '')
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    /^127(\.\d{1,3}){3}$/.test(host)
  )
}

/** Set in this browser once a test account signs in, so later page loads skip recording from the first moment. */
export const NO_RECORDING_KEY = 'gf-no-recording'

/** Hosts whose sessions are worth recording: not a developer's machine and not staging or a preview (Vercel). */
export function isRecordingHost(hostname: string): boolean {
  return !isLocalHost(hostname) && !hostname.trim().toLowerCase().endsWith('.vercel.app')
}
