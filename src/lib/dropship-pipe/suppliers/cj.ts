// ---------------------------------------------------------------------------
// dropship-pipe/suppliers/cj.ts — the pipe's CJ adapters over the
// desk's EXISTING functions (lib/suppliers/cj-sync): the pipe fires
// pushCjSupplierOrder itself (placed_by 'dropship-pipe') instead of
// a human clicking push, and classifies the outcome for the attempt
// ledger:
//   • CJ answered (a refusal, a validation error, a config gap) →
//     the order provably was NOT placed: not_sent, retryable after
//     the cause is fixed.
//   • CJ accepted but returned no order id, or the network died
//     mid-call → the order MAY exist at CJ: unknown. Unknowns are
//     reconciled (below), never re-fired — CJ keys idempotency on
//     our orderNumber (AAP-<order id>), and reconcile looks the
//     order up by exactly that number.
//   • Tracking rides syncCjSupplierOrderTracking unchanged — the
//     supplier-order desk owns its shipped effects.
// ---------------------------------------------------------------------------

import { withPg } from "@/lib/crm/enterprise"
import { parseShipTo } from "@/lib/orders/lifecycle"
import { CjApiError, CjNotConfiguredError, cjConfig, getCjAccessToken } from "@/lib/suppliers/cj"
import { pushCjSupplierOrder, syncCjSupplierOrderTracking } from "@/lib/suppliers/cj-sync"
import type { PlaceOutcome, ReconcileOutcome, SupplierOrderRowLike } from "../core"

export const PIPE_PLACED_BY = "dropship-pipe"

export function classifyCjPushError(e: unknown): PlaceOutcome {
  if (e instanceof CjNotConfiguredError) {
    return { kind: "not_sent", error: e.message }
  }
  if (e instanceof CjApiError) {
    // CJ accepted the create but returned no order id — the one
    // response shape where the order may exist without a ref.
    if (/returned no order id/i.test(e.message)) return { kind: "unknown", error: e.message }
    return { kind: "not_sent", error: e.message }
  }
  const message = e instanceof Error ? e.message : String(e)
  // The desk push's own pre-send refusals (missing cj_vid, no
  // parseable ship-to, wrong status/s supplier) — nothing was sent.
  if (
    /refusing|no CJ variant id|No parseable ship-to|already '|belongs to|not found|no items to push/i.test(message)
  ) {
    return { kind: "not_sent", error: message }
  }
  // Anything else (network failure mid-call, DB drop after the send)
  // cannot prove the order wasn't placed.
  return { kind: "unknown", error: message }
}

export async function placeCjForPipe(row: SupplierOrderRowLike): Promise<PlaceOutcome> {
  try {
    const result = await pushCjSupplierOrder(row.id, row.tenantId, PIPE_PLACED_BY)
    return { kind: "placed", supplierOrderRef: result.cjOrderRef }
  } catch (e) {
    return classifyCjPushError(e)
  }
}

/** CJ order-list lookup by OUR order number (AAP-<platform order
 *  id>) — the reconcile probe. Only an entry whose orderNumber
 *  matches ours exactly counts; a list page that ignores the filter
 *  can never produce a false match. */
async function findCjOrderByOurNumber(orderId: string): Promise<{ orderId: string } | null> {
  const cfg = cjConfig()
  if (!cfg.apiKey) throw new CjNotConfiguredError(["CJ_API_KEY"])
  const token = await getCjAccessToken()
  const ourNumber = `AAP-${orderId}`.slice(0, 50)
  const q = new URLSearchParams({ pageNum: "1", pageSize: "10", orderNumber: ourNumber })
  const res = await fetch(`${cfg.apiBase}/api2.0/v1/shopping/order/list?${q.toString()}`, {
    method: "GET",
    headers: { "content-type": "application/json", "CJ-Access-Token": token },
  })
  const json: any = await res.json().catch(() => null)
  if (!res.ok || !json || json.code !== 200) {
    throw new CjApiError(res.status, `CJ order lookup failed: ${json?.message || `HTTP ${res.status}`}`, json?.code ?? null, json?.requestId ?? null)
  }
  const data = json.data
  const list: any[] = Array.isArray(data)
    ? data
    : Array.isArray(data?.content)
      ? data.content
      : Array.isArray(data?.list)
        ? data.list
        : []
  const hit = list.find((e) => String(e?.orderNumber || "") === ourNumber)
  return hit?.orderId != null ? { orderId: String(hit.orderId) } : null
}

export async function reconcileCjForPipe(row: SupplierOrderRowLike): Promise<ReconcileOutcome> {
  // First control: our own row. If the original push's write landed
  // after all, the row already carries the ref.
  const current = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT status, supplier_order_ref FROM public.commerce_supplier_orders WHERE id = $1 AND tenant_id = $2`,
      [row.id, row.tenantId],
    )
    return rows[0] ?? null
  }).catch(() => null)
  if (current && String(current.status) !== "to_order" && current.supplier_order_ref) {
    return { kind: "found", supplierOrderRef: String(current.supplier_order_ref) }
  }
  let found: { orderId: string } | null
  try {
    found = await findCjOrderByOurNumber(row.orderId)
  } catch (e) {
    return { kind: "inconclusive", error: e instanceof Error ? e.message : String(e) }
  }
  if (!found) return { kind: "not_found" }
  // Repair the row the way the desk push would have written it, so
  // the attempt ledger and the desk agree.
  await withPg(async (c) => {
    await c.query(
      `UPDATE public.commerce_supplier_orders
          SET status = 'ordered', supplier_order_ref = $2, placed_by = $3,
              placed_at = COALESCE(placed_at, now()),
              notes = COALESCE(notes, '') || $4,
              updated_at = now()
        WHERE id = $1 AND tenant_id = $5 AND status = 'to_order'`,
      [
        row.id,
        found.orderId.slice(0, 120),
        `${PIPE_PLACED_BY} (reconciled)`,
        ` [CJ reconcile ${new Date().toISOString()}: order found at CJ by order number after an unknown-outcome push]`,
        row.tenantId,
      ],
    )
  }).catch(() => {})
  return { kind: "found", supplierOrderRef: found.orderId }
}

/** Parse the row's ship-to for the pass (order's address first, the
 *  supplier row's snapshot second — the desk push's own order). */
export async function loadShipToForRow(row: SupplierOrderRowLike) {
  const loaded = await withPg(async (c) => {
    const { rows: orderRows } = await c.query(
      `SELECT shipping_address, customer_id FROM public.commerce_orders WHERE id::text = $1 AND tenant_id = $2`,
      [row.orderId, row.tenantId],
    )
    const { rows: soRows } = await c.query(
      `SELECT ship_to FROM public.commerce_supplier_orders WHERE id = $1 AND tenant_id = $2`,
      [row.id, row.tenantId],
    )
    const order = orderRows[0] || {}
    let customerName = ""
    if (order.customer_id) {
      const { rows: custRows } = await c
        .query(`SELECT * FROM public.customers WHERE id::text = $1`, [String(order.customer_id)])
        .catch(() => ({ rows: [] as any[] }))
      const cust = custRows[0]
      if (cust) customerName = [cust.firstName, cust.lastName].filter(Boolean).join(" ").trim() || String(cust.name || "")
    }
    return { shippingAddress: order.shipping_address, rowShipTo: soRows[0]?.ship_to, customerName }
  }).catch(() => null)
  if (!loaded) return null
  return (
    parseShipTo(loaded.shippingAddress, loaded.customerName || "Customer") ??
    parseShipTo(loaded.rowShipTo, loaded.customerName || "Customer")
  )
}

export async function syncCjTrackingForPipe(row: SupplierOrderRowLike) {
  return syncCjSupplierOrderTracking(row.id, row.tenantId)
}
