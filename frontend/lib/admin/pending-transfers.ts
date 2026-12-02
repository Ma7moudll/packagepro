// Batch T77 — pure helpers for the admin pending-transfers
// queue (the component lives in components/admin/). Kept
// framework-free so the rules are unit-testable: which rows
// remain after a confirmation, and whether the two figures the
// confirm dialog shows side by side agree.

/**
 * T97: the text an admin surface should show for a
 * failed call. Since T93, the API client's error
 * carries the customer display text in .message and
 * the backend's own sentence in .serverMessage — an
 * admin needs the specific sentence (e.g. why a
 * confirmation was refused), so prefer it; fall back
 * to .message. (Read structurally, keeping this
 * module framework-free like the helpers below.)
 */
export function refusalText(error: unknown): string {
  if (error instanceof Error) {
    const server = (error as { serverMessage?: unknown }).serverMessage
    if (typeof server === "string" && server) return server
    return error.message
  }
  return String(error)
}

export interface PendingTransfer {
  orderId: string
  orderNumber: string
  customerName: string
  amount: number
  currency: string
  orderTotal: number
  createdAt: string
  reference: string
}

/** After a successful confirm the row leaves the queue. */
export function removeConfirmed(rows: PendingTransfer[], orderId: string): PendingTransfer[] {
  return rows.filter((row) => row.orderId !== orderId)
}

/**
 * The dialog's amount check: the payment amount must equal the
 * order total (the backend refuses a mismatch at confirm time;
 * the dialog shows it before the click). Compared in minor
 * units to dodge float dust on decimal strings.
 */
export function amountsMatch(row: PendingTransfer): boolean {
  return Math.round(row.amount * 100) === Math.round(row.orderTotal * 100)
}
