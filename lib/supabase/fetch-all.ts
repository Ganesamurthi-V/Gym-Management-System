/** PostgREST returns at most 1000 rows per request, silently: a longer result is simply cut short. */
export const PAGE_SIZE = 1000

/** Read every row of a query, one page at a time. The query must have a stable order. Throws on a failed page. */
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message?: string } | null }>,
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1)
    if (error) throw new Error(error.message ?? 'query failed')
    const batch = (data ?? []) as T[]
    rows.push(...batch)
    if (batch.length < PAGE_SIZE) return rows
  }
}
