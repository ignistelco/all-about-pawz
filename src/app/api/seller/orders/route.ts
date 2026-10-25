import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { computeSellerOrderLateness } from "@/lib/sellers/lateness"
import type { SellerQueryFn } from "@/lib/sellers/attribution"
import { sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic"

// GET /api/seller/orders — seller's orders
export async function GET(req: NextRequest) {
  const denied = await sellerSectionGuard("orders");
  if (denied) return denied;
  try {
    const cookieStore = await cookies()
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value
    const payload = verifySessionToken(token)
    if (!payload) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    }

    const email = (payload as any).email || ""
    const tenant = TENANT_ID()
    const sp = req.nextUrl.searchParams
    const status = (sp.get("status") || "").trim()

    const out = await withPg(async (c) => {
      const sellerRes = await c.query(
        `SELECT id FROM public.sellers WHERE tenant_id = $1 AND LOWER(email) = LOWER($2) LIMIT 1`,
        [tenant, email]
      )
      const seller = sellerRes.rows[0]
      if (!seller) return { orders: [] }

      // E.8 operations pause (migration 20261132): the list reports the
      // flag so every orders surface can show it; the action routes
      // enforce it. Failure-isolated — a missing column (pre-migration
      // environment) reads as not paused, never as a broken list.
      let operationsPaused = false
      try {
        const pr = await c.query(
          `SELECT operations_paused FROM public.sellers WHERE id = $1::uuid LIMIT 1`,
          [seller.id],
        )
        operationsPaused = pr.rows[0]?.operations_paused === true
      } catch {
        operationsPaused = false
      }

      // §5.3 lateness leg: refresh seller_orders.is_late (and the
      // fulfillment status mirror) from the real promise/ship records
      // before the merge below reads them — nothing else ever computed
      // the flag, so the Late surface read a permanently-false column.
      // Failure-isolated: a failed refresh must not break the list.
      try {
        const q: SellerQueryFn = async (sql, params) =>
          (await c.query(sql, params as any[])).rows as Record<string, unknown>[]
        await computeSellerOrderLateness(q, tenant, String(seller.id))
      } catch (e) {
        console.error(
          "[seller/orders] lateness computation failed:",
          e instanceof Error ? e.message : e,
        )
      }

      // seller_orders carries the fulfillment record the platform keeps per
      // seller order (fraud score, lateness against the delivery promise);
      // merge its is_late flag so the Late Shipments surface reads truth
      // instead of guessing from dates.
      const { rows } = await c.query(
        `SELECT o.id,
                (ROUND((regexp_match(COALESCE(NULLIF(o.total_amount, ''), o.subtotal, ''), '[0-9]+(?:\\.[0-9]+)?'))[1]::numeric * 100))::int AS total_cents,
                o.status, o.payment_status, o.fulfillment_status,
                o.created_at, o.customer_email,
                o.metadata->>'split_from' AS split_from,
                o.metadata->>'split_by' AS split_by,
                COALESCE(so.is_late, false) AS is_late
           FROM public.commerce_orders o
           LEFT JOIN public.seller_orders so
             ON so.order_id::text = o.id::text AND so.seller_id = $1::uuid
          WHERE o.metadata->>'seller_id' = $1::text
            AND ($2 = '' OR o.status = $2 OR o.fulfillment_status = $2)
          ORDER BY o.created_at DESC
          LIMIT 100`,
        [seller.id, status]
      )

      // Contract step 8: this seller's fulfillment packages ride each
      // order. Packages persist on the CUSTOMER (parent) order and
      // name their seller, so a checkout-split child resolves to its
      // parent here; the read is scoped to THIS seller in SQL — a
      // seller never receives another seller's packages. Failure-
      // isolated like the lateness leg above: a plan-store failure
      // must not break the orders list. Returns null pre-cutover
      // (migration 20261195 unapplied), in which case the field is
      // omitted entirely rather than rendered as a false empty.
      try {
        const q: SellerQueryFn = async (sql, params) =>
          (await c.query(sql, params as any[])).rows as Record<string, unknown>[]
        const { readPackagesForOrders } = await import("@/lib/fulfillment/plan")
        const { deriveOrderFulfillment } = await import("@/lib/fulfillment/tracking-core")
        const parentIdFor = (r: any) =>
          r.split_from && r.split_by === "checkout" ? String(r.split_from) : String(r.id)
        const parentIds = [...new Set(rows.map(parentIdFor))]
        const packagesByOrder = await readPackagesForOrders(q, tenant, parentIds, {
          sellerId: String(seller.id),
        })
        if (packagesByOrder) {
          for (const r of rows as any[]) {
            r.packages = packagesByOrder.get(parentIdFor(r)) || []
            // Step 10: the seller's view of the order's fulfillment
            // state derives from THEIR packages by the same one
            // derivation the customer surface uses.
            if (r.packages.length > 0) {
              r.fulfillment = deriveOrderFulfillment(r.packages)
            }
          }
        }
      } catch (e) {
        console.error(
          "[seller/orders] fulfillment packages read failed:",
          e instanceof Error ? e.message : e,
        )
      }

      return { orders: rows, operations_paused: operationsPaused }
    })

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    }
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: "Failed to load orders" },
      { status: 500 }
    )
  }
}
