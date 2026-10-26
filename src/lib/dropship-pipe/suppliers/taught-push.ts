// ---------------------------------------------------------------------------
// dropship-pipe/suppliers/taught-push.ts — the push + tracking sync
// for taught-operation suppliers, in the EXACT shape of the desk's
// existing pushes (pushCjSupplierOrder / pushKoleSupplierOrder):
//   • wrong-supplier and already-pushed rows are refused;
//   • the mapped payload is re-validated in code before anything is
//     sent (the pipe validated it too — defense in depth, because a
//     live order is the worst place to trust an upstream caller);
//   • the row is marked 'ordered' ONLY with a real supplier order id
//     back from the taught operation;
//   • an untaught site / missing CLI throws before any state change,
//     so the row stays 'to_order' and the failure is honest.
// The per-supplier modules (petdropshipper.ts, petkit.ts) bind their
// PipeSupplierDef to these functions — one implementation, two
// suppliers, no divergence.
// ---------------------------------------------------------------------------

import { withPg } from "@/lib/crm/enterprise"
import { sendEmail } from "@/lib/email"
import { orderShippedHtml } from "@/lib/email/templates/commerce"
import { validateMappedPayload, type MappedOrderPayload, type PipeSupplierDef } from "../core"
import { lookupTaughtOrderStatus, placeTaughtOrder } from "./api-anything"

export type TaughtPushResult = {
  supplierOrderId: string
  supplierOrderRef: string
  via: "api-anything"
  site: string
}

export async function pushTaughtSupplierOrder(
  def: PipeSupplierDef,
  supplierOrderId: string,
  tenantId: string,
  placedBy: string,
  payload: MappedOrderPayload,
): Promise<TaughtPushResult> {
  const site = def.apiAnythingSite
  if (!site) throw new Error(`${def.displayName} has no API Anything site binding`)

  const loaded = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT * FROM public.commerce_supplier_orders WHERE id = $1 AND tenant_id = $2`,
      [supplierOrderId, tenantId],
    )
    const row = rows[0]
    if (!row) return { error: "Supplier order not found", status: 404 } as const
    if (String(row.supplier_id) !== def.supplierId) {
      return { error: `Supplier order belongs to '${row.supplier_id}', not ${def.displayName}`, status: 400 } as const
    }
    if (String(row.status) !== "to_order") {
      return { error: `Supplier order is already '${row.status}' — refusing to push twice`, status: 409 } as const
    }
    return { row } as const
  })
  if (!loaded) throw new Error("Database unavailable")
  if ("error" in loaded) {
    const err = new Error(loaded.error) as Error & { status?: number }
    err.status = loaded.status
    throw err
  }
  const { row } = loaded

  const items: any[] = Array.isArray(row.items) ? row.items : []
  const check = validateMappedPayload(
    payload,
    items.map((li) => ({
      productId: String(li?.productId || ""),
      quantity: Math.max(0, Math.trunc(Number(li?.quantity) || 0)),
      name: li?.name ? String(li.name) : null,
    })),
  )
  if (!check.ok) {
    throw new Error(`Mapped payload failed validation — refusing to send: ${check.errors.join("; ")}`)
  }

  // The transmission. Throws ApiAnythingNotTaughtError when the site
  // was never taught (or the CLI/session is absent) and
  // ApiAnythingError on a supplier-side refusal — in both cases the
  // row is untouched and stays 'to_order'.
  const placed = await placeTaughtOrder(site, payload)

  await withPg(async (c) => {
    await c.query(
      `UPDATE public.commerce_supplier_orders
          SET status = 'ordered', supplier_order_ref = $2, placed_by = $3,
              placed_at = now(),
              notes = COALESCE(notes, '') || $4,
              updated_at = now()
        WHERE id = $1 AND tenant_id = $5`,
      [
        supplierOrderId,
        placed.supplierOrderRef.slice(0, 120),
        placedBy,
        ` [${def.displayName} push via API Anything ${new Date().toISOString()}${placed.status ? `: status=${placed.status}` : ""}]`,
        tenantId,
      ],
    )
  })
  return { supplierOrderId, supplierOrderRef: placed.supplierOrderRef, via: "api-anything", site }
}

export type TaughtTrackingResult = {
  supplierOrderId: string
  synced: boolean
  supplierStatus?: string
  trackingNumber?: string
  carrier?: string
  reason?: string
}

/** Tracking sync in syncCjSupplierOrderTracking's shape: when the
 *  supplier reports a tracking number on a shipped order, the desk's
 *  mark_shipped effects apply verbatim (row → shipped, the parent
 *  order flips once every supplier order is shipped, the customer
 *  is emailed). */
export async function syncTaughtSupplierOrderTracking(
  def: PipeSupplierDef,
  supplierOrderId: string,
  tenantId: string,
): Promise<TaughtTrackingResult> {
  const site = def.apiAnythingSite
  if (!site) throw new Error(`${def.displayName} has no API Anything site binding`)

  const loaded = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT * FROM public.commerce_supplier_orders WHERE id = $1 AND tenant_id = $2`,
      [supplierOrderId, tenantId],
    )
    const row = rows[0]
    if (!row) return { error: "Supplier order not found", status: 404 } as const
    if (String(row.supplier_id) !== def.supplierId) {
      return { error: `Supplier order belongs to '${row.supplier_id}', not ${def.displayName}`, status: 400 } as const
    }
    if (String(row.status) !== "ordered" || !row.supplier_order_ref) {
      return {
        error: `Supplier order is '${row.status}' — tracking sync needs an ordered row with a supplier order ref`,
        status: 409,
      } as const
    }
    return { row } as const
  })
  if (!loaded) throw new Error("Database unavailable")
  if ("error" in loaded) {
    const err = new Error(loaded.error) as Error & { status?: number }
    err.status = loaded.status
    throw err
  }
  const { row } = loaded
  const ref = String(row.supplier_order_ref)

  const status = await lookupTaughtOrderStatus(site, ref)
  if (!status.found) {
    return { supplierOrderId, synced: false, reason: `${def.displayName} has no record of order ${ref} yet` }
  }
  const tracking = status.trackingNumber || ""
  const supplierStatus = status.status || undefined
  const shippedStates = ["shipped", "in_transit", "in transit", "delivered", "completed"]
  if (!tracking || (supplierStatus && !shippedStates.includes(supplierStatus.toLowerCase()))) {
    return { supplierOrderId, synced: false, supplierStatus, reason: "No tracking number from the supplier yet" }
  }
  const carrier = status.carrier || def.displayName

  await withPg(async (c) => {
    await c.query(
      `UPDATE public.commerce_supplier_orders
          SET status = 'shipped', tracking_number = $2, carrier = $3, shipped_at = now(), updated_at = now()
        WHERE id = $1 AND tenant_id = $4`,
      [supplierOrderId, tracking.slice(0, 120), carrier.slice(0, 60), tenantId],
    )
    const open = await c.query(
      `SELECT count(*)::int n FROM public.commerce_supplier_orders
        WHERE order_id = $1 AND status NOT IN ('shipped','cancelled')`,
      [row.order_id],
    )
    if (open.rows[0].n === 0) {
      await c.query(
        `UPDATE public.commerce_orders SET fulfillment_status = 'shipped', tracking_number = $2, carrier = $3, updated_at = now() WHERE id = $1`,
        [row.order_id, tracking.slice(0, 120), carrier.slice(0, 60)],
      )
    }
  })
  if (row.customer_email) {
    const items: any[] = Array.isArray(row.items) ? row.items : []
    await sendEmail({
      to: row.customer_email,
      template: "order_shipped",
      relatedOrderId: row.order_id,
      subject: "Your All About Pawz order is on its way",
      html: orderShippedHtml({
        firstName: String(row.customer_email).split("@")[0],
        orderNumber: row.order_id,
        carrier,
        trackingNumber: tracking,
        itemNames: items.map((i) => String(i.name)),
      }),
    }).catch((e: any) => console.error("[dropship-pipe] shipped email failed:", e?.message))
  }
  return { supplierOrderId, synced: true, supplierStatus, trackingNumber: tracking, carrier }
}
