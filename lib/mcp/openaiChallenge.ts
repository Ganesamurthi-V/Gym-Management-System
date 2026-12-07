// ChatGPT app directory domain verification. The token is public by design (the route serves it
// to anyone), so it lives in code rather than an env var: the Lambda env is near its 4 KB limit.
// Operator: paste the token from platform.openai.com/plugins below and deploy.
// Kept out of the route file because Next.js rejects non-handler exports from route.ts at build time.
export const OPENAI_APPS_CHALLENGE_TOKEN = 'Gee1XtM0ZCQi22OFrFRMRnYjDgqixYIs59f5OWHxPfg'

/** Exact token as text/plain, or 404 while no token is configured. */
export function challengeResponse(token: string): Response {
  if (!token) return new Response('Not configured', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
  return new Response(token, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
}
