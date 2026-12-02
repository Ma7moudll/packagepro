// Pure orders-history loader (T134 follow-up). The orders page used to `break` silently when a page
// came back as a failure envelope, which rendered the "No orders yet" empty state for a failed
// load (and a partial list for a failed later page). This returns an explicit outcome instead:
//   ok         - every page succeeded (orders may genuinely be [])
//   failed     - a page returned a failure/no-list envelope, or a call threw a non-401 error;
//                any pages already read are discarded, never shown as the full history
//   unauthorized - a call threw an error with status 401 (the page redirects to login)
type Envelope<T> = { success?: boolean; data?: T[] | unknown; pagination?: { total?: number; totalPages?: number } }

export type LoadAllOutcome<T> =
  | { status: "ok"; orders: T[] }
  | { status: "failed"; error?: unknown }
  | { status: "unauthorized" }

export async function loadAllPages<T>(
  list: (params: { page: number; limit: number }) => Promise<Envelope<T>>,
  limit = 100,
): Promise<LoadAllOutcome<T>> {
  try {
    let all: T[] = []
    let pageNum = 1
    for (;;) {
      const res = await list({ page: pageNum, limit })
      if (!res || !res.success || !Array.isArray(res.data)) return { status: "failed" }
      all = all.concat(res.data as T[])
      // The backend (order.service getCustomerOrders) always sends finite integer total and
      // totalPages = ceil(total / limit). A missing/non-numeric value is a malformed envelope, so it
      // is a failed load rather than a guess that this page was the whole history.
      const total = res.pagination?.total
      const totalPages = res.pagination?.totalPages
      if (typeof total !== "number" || !Number.isFinite(total) || typeof totalPages !== "number" || !Number.isFinite(totalPages)) {
        return { status: "failed" }
      }
      if (all.length >= total) break
      // More rows are promised but the pages are exhausted, or a page came back empty (no progress):
      // the history is incomplete, so it is failed, never shown as complete.
      if (pageNum >= totalPages || res.data.length === 0) return { status: "failed" }
      pageNum += 1
    }
    return { status: "ok", orders: all }
  } catch (error: any) {
    if (error?.status === 401) return { status: "unauthorized" }
    return { status: "failed", error }
  }
}

// How a page should present a loader outcome (billing, T139). Pure so the failure/empty/redirect
// decision is executed by tests rather than pinned by source text. `failed` drives the load-failed
// block (and the dashed summary cards); a genuinely empty history is { orders: [], failed: false }.
export type LoadView<T> = { orders: T[]; failed: boolean; redirectToLogin: boolean }

export function viewOfOutcome<T>(outcome: LoadAllOutcome<T>): LoadView<T> {
  if (outcome.status === "ok") return { orders: outcome.orders, failed: false, redirectToLogin: false }
  if (outcome.status === "unauthorized") return { orders: [], failed: false, redirectToLogin: true }
  return { orders: [], failed: true, redirectToLogin: false }
}
