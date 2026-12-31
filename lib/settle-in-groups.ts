/**
 * Runs `run` over `items`, `size` at a time: enough parallelism to finish inside the 60 s request
 * limit without flooding the database or Auth. A failure never stops the rest; read the results.
 */
export async function settleInGroups<T, R>(
  items: readonly T[], size: number, run: (item: T) => PromiseLike<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = []
  for (let i = 0; i < items.length; i += size) {
    results.push(...await Promise.allSettled(items.slice(i, i + size).map(async item => run(item))))
  }
  return results
}
