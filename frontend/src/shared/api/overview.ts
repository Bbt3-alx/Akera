type Page<T> = {
  data: T[]
  pagination?: { page: number; limit: number; total: number; pages?: number }
}

// Never publish a partial total if the result set changes between requests.
export async function loadOverview<T extends { id: string }>(
  fetchPage: (page: number) => Promise<Page<T>>,
  signal: AbortSignal,
): Promise<Page<T>> {
  const rows = new Map<string, T>()
  let total: number | undefined
  for (let page = 1; ; page++) {
    signal.throwIfAborted()
    const result = await fetchPage(page)
    signal.throwIfAborted()
    const { pagination, data } = result
    if (!pagination && page === 1) return { data }
    if (!pagination || pagination.page !== page || !Number.isSafeInteger(pagination.limit) ||
        pagination.limit < 1 || !Number.isSafeInteger(pagination.total) || pagination.total < 0 ||
        (total !== undefined && total !== pagination.total)) {
      throw new Error('Liste modifiée pendant le chargement. Veuillez actualiser.')
    }
    total = pagination.total
    for (const row of data) rows.set(row.id, row)
    if (rows.size !== Math.min(page * pagination.limit, total)) {
      throw new Error('Liste incomplète. Veuillez actualiser.')
    }
    if (rows.size === total) return { data: Array.from(rows.values()) }
  }
}
