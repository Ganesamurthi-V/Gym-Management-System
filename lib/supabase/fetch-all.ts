/** PostgREST returns at most 1000 rows per request, silently: a longer result is simply cut short. */
export const PAGE_SIZE = 1000

/**
 * Read every row of a query, one page at a time. The query must have a stable order. Throws on a failed page.
 * With `max`, stops there: give it only where the caller tells the owner that the list was cut short.
 */
export async function fetchAllRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message?: string } | null }>,
  max = Infinity,
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const size = Math.min(PAGE_SIZE, max - from)
    const { data, error } = await page(from, from + size - 1)
    if (error) throw new Error(error.message ?? 'query failed')
    const batch = (data ?? []) as T[]
    rows.push(...batch)
    if (batch.length < size || rows.length >= max) return rows
  }
}
