/**
 * Send a payment proof. Never claims success unless the server says so.
 * `refresh` is true when the page should be fetched again (sent, or one is already waiting, which is
 * what a retry gets after a dropped connection that did reach the server).
 */
export async function submitProof(body: FormData): Promise<{ error: string | null; refresh: boolean }> {
  let res: Response
  try {
    // No Content-Type: the browser sets the multipart boundary.
    res = await fetch('/api/member/renewal', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      body,
    })
  } catch {
    return { error: 'Could not reach the server. Check your connection and try again.', refresh: false }
  }
  const json = await res.json().catch(() => null)
  if (res.ok && json?.success) return { error: null, refresh: true }
  // The host refuses large bodies before our route sees them, with no JSON.
  const fallback = res.status === 413
    ? 'That file is too large to upload. Please send a screenshot or a smaller file.'
    : 'Something went wrong. Please try again.'
  return { error: json?.error?.message ?? fallback, refresh: json?.error?.code === 'ALREADY_PENDING' }
}
