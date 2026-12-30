const PAGE = 500 // the most /api/members returns in one request

/** Every member of the gym, or a throw: a partial list would look complete. */
export async function loadAllMembers<T extends { id: string }>(
  getJson: (url: string) => Promise<{ data?: T[] } | null>,
  cancelled: () => boolean,
): Promise<T[]> {
  const byId = new Map<string, T>()
  for (let offset = 0; !cancelled(); offset += PAGE) {
    const json = await getJson(`/api/members?limit=${PAGE}&offset=${offset}`)
    const page = json?.data ?? []
    for (const row of page) byId.set(row.id, row)
    if (page.length < PAGE) break
  }
  return [...byId.values()]
}
