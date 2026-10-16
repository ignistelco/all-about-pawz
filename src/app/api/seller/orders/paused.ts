// E.8 operations pause — shared enforcement helper for the seller
// orders routes (sellers.operations_paused, migration 20261132). Kept
// out of any route.ts on purpose: extra exports from a route file fail
// Next's generated route-type validation.

export const PAUSED_ERROR =
  "Operations are paused for your shop — resume operations (Orders → Pause operations) before acknowledging or shipping orders."

/** Failure-isolated: a missing column (pre-migration environment)
 *  reads as not paused, never as a broken orders API. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function operationsPaused(c: any, sellerId: string): Promise<boolean> {
  try {
    const r = await c.query(
      `SELECT operations_paused FROM public.sellers WHERE id = $1::uuid LIMIT 1`,
      [String(sellerId)],
    )
    return r.rows[0]?.operations_paused === true
  } catch {
    return false
  }
}
