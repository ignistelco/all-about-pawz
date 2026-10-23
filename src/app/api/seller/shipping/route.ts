import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth"
import { authedEmail, authedSeller, sellerScopedRows } from "@/app/api/seller/returns/route"
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit"
import { logOrderEvent } from "@/lib/orders/lifecycle"
import { sellerSectionGuard } from "@/lib/sellers/api-context";
import {
  rollupSplitParentFulfillmentSafe,
  sellerQueryFnForPgClient,
} from "@/lib/sellers/order-split";

export const dynamic = "force-dynamic"

// GET /api/seller/shipping — templates, carrier accounts, labels,
// exceptions, delivery promises. The designed stores are the seller_*
// tables (seller_shipping_templates, seller_carrier_accounts,
// seller_shipping_labels, seller_shipping_exceptions,
// seller_delivery_promises); the generic names the original feature
// tree's diagram used do not exist in the live schema — this route
// read them and so read nothing.
// The seller's selected markets (onboarding Step 7 / global-markets,
// stored as regions[] in seller_onboarding_state.data). This is the
// consumer the selection never had (census D.6): delivery promises —
// the shipping behavior lateness judges orders against — are scoped
// to these regions, in the read below and enforced in the promise
// write.
async function sellerMarkets(c: any, tenant: string, sellerId: string): Promise<string[]> {
  const res = await c.query(
    `SELECT data FROM public.seller_onboarding_state
      WHERE tenant_id = $1 AND seller_id = $2::uuid AND step IN ('step-7', 'global-markets')`,
    [tenant, sellerId],
  );
  const markets: string[] = [];
  for (const r of res.rows as { data?: unknown }[]) {
    const regs = (r.data as { regions?: unknown } | null)?.regions;
    if (Array.isArray(regs)) {
      for (const x of regs) {
        const s = String(x);
        if (s && !markets.includes(s)) markets.push(s);
      }
    }
  }
  return markets;
}

export async function GET(req: NextRequest) {
  const denied = await sellerSectionGuard("shipping");
  if (denied) return denied;
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await authedSeller(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      const [templates, carriers, labels, exceptions, promises, markets] = await Promise.all([
        sellerScopedRows(c, "seller_shipping_templates", sellerId),
        sellerScopedRows(c, "seller_carrier_accounts", sellerId),
        sellerScopedRows(c, "seller_shipping_labels", sellerId),
        sellerScopedRows(c, "seller_shipping_exceptions", sellerId),
        sellerScopedRows(c, "seller_delivery_promises", sellerId),
        sellerMarkets(c, tenant, sellerId),
      ])
      return {
        // A template's service label is its service_level, falling back
        // to its carrier (the surface renders `service`, then `carrier`).
        templates: templates.rows.map((t: any) => ({
          ...t,
          service: t.service ?? t.service_level ?? t.carrier ?? null,
        })),
        // A carrier account's standing is its is_active flag (the
        // store carries no status column) — surface it in the shape
        // the carriers page renders, with the carrier name alongside.
        carriers: carriers.rows.map((c: any) => ({
          ...c,
          carrier_name: c.carrier_name ?? c.carrier ?? null,
          status: c.status ?? (c.is_active === false ? "inactive" : "active"),
        })),
        labels: labels.rows,
        exceptions: exceptions.rows,
        promises: promises.rows,
        // The markets the seller selected at onboarding (Step 7) —
        // the region vocabulary delivery promises are scoped to.
        markets,
        tables: {
          seller_shipping_templates: templates.exists,
          seller_carrier_accounts: carriers.exists,
          seller_shipping_labels: labels.exists,
          seller_shipping_exceptions: exceptions.exists,
          seller_delivery_promises: promises.exists,
        },
      }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load shipping" },
      { status: 500 }
    )
  }
}

// POST /api/seller/shipping — { kind: "template" | "promise" | "carrier" | "exception", ...fields }
// Writes the designed seller_* stores with their real columns:
// a template is (name, carrier, service_level, rate_type, base_rate,
// free_over, is_active); a delivery promise is (listing_id, region,
// promised_days) — the surface's handling + transit days are the two
// components of the promised delivery window, stored as their sum.
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("shipping");
  if (denied) return denied;
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const body = await req.json().catch(() => ({}))
    const kind =
      body.kind === "promise"
        ? "promise"
        : body.kind === "carrier"
          ? "carrier"
          : body.kind === "exception"
            ? "exception"
            : "template"
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await authedSeller(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      if (kind === "exception") {
        // G.6: the seller reports a shipping problem (address issue,
        // delay, loss, damage…) — a real row in
        // seller_shipping_exceptions, the store the exceptions surface
        // and performance counts read. (The label flow also files its
        // own exceptions there for failed purchases; this is the
        // seller-reported path.) When an order is named it must be the
        // seller's own; its id is stored when it fits the uuid column
        // (commerce ids are mixed text — a slug id rides in the notes
        // prefix instead of breaking the insert).
        const exceptionType = String(body.exception_type || "").trim().slice(0, 80)
        if (!exceptionType) return { error: "Say what kind of problem it is.", status: 400 }
        const rawNotes = typeof body.notes === "string" ? body.notes.trim().slice(0, 1000) : ""
        const orderId = typeof body.order_id === "string" && body.order_id ? body.order_id : null
        const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        let notes = rawNotes || null
        if (orderId) {
          const o = await c.query(
            `SELECT id FROM public.commerce_orders WHERE id::text = $1 AND metadata->>'seller_id' = $2 LIMIT 1`,
            [orderId, sellerId],
          )
          if (!o.rows.length) return { error: "That order isn't one of yours.", status: 404 }
          if (!uuidRe.test(orderId)) {
            notes = `Order ${orderId}${notes ? ` — ${notes}` : ""}`
          }
        }
        const ins = await c.query(
          `INSERT INTO public.seller_shipping_exceptions
             (tenant_id, seller_id, order_id, exception_type, status, notes)
           VALUES ($1, $2::uuid, $3::uuid, $4, 'open', $5)
           RETURNING id, exception_type, status, created_at`,
          [tenant, sellerId, orderId && uuidRe.test(orderId) ? orderId : null, exceptionType, notes],
        )
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorType: "seller",
          action: "shipping_exception.reported",
          entityType: "seller_shipping_exception",
          entityId: String(ins.rows[0].id),
          afterState: { exception_type: exceptionType, order_id: orderId },
          ipAddress: requestIp(req),
        })
        return { ok: true, exception: ins.rows[0] }
      }

      if (kind === "carrier") {
        // Carrier-account connect (tree §7.2): the seller records
        // their own carrier account — the carrier and their account
        // reference with that carrier. No credentials are collected
        // or stored here; the reference is the account identifier the
        // seller holds with the carrier (account number / customer
        // id), and label buying itself still runs through the
        // platform's configured providers.
        const carrier = String(body.carrier || "").trim()
        if (!carrier) return { error: "A carrier is required.", status: 400 }
        const ins = await c.query(
          `INSERT INTO public.seller_carrier_accounts
             (tenant_id, seller_id, carrier, account_ref, is_active)
           VALUES ($1, $2::uuid, $3, $4, true)
           RETURNING id, carrier, account_ref, is_active, created_at`,
          [
            tenant,
            sellerId,
            carrier,
            typeof body.account_ref === "string" && body.account_ref.trim()
              ? body.account_ref.trim()
              : null,
          ],
        )
        return { ok: true, carrier: ins.rows[0] }
      }

      if (kind === "promise") {
        const meta = body.metadata && typeof body.metadata === "object" ? body.metadata : {}
        const handling = Number(meta.handling_days ?? body.handling_days)
        const transit = Number(meta.transit_days ?? body.transit_days)
        const promised =
          Number.isFinite(handling) || Number.isFinite(transit)
            ? Math.max(0, Math.trunc((Number.isFinite(handling) ? handling : 0) + (Number.isFinite(transit) ? transit : 0)))
            : Number.isFinite(Number(body.promised_days))
              ? Math.max(0, Math.trunc(Number(body.promised_days)))
              : null
        if (promised === null) {
          return { error: "A delivery promise needs handling and transit days.", status: 400 }
        }
        // Market scoping (D.6's consumer): a promise may only name a
        // region the seller actually selected at onboarding — the
        // Step 7 selection keys shipping behavior, it isn't a survey.
        const region =
          typeof body.region === "string" && body.region ? body.region : null
        if (region) {
          const markets = await sellerMarkets(c, tenant, sellerId)
          if (markets.length > 0 && !markets.includes(region)) {
            return {
              error: `"${region}" isn't one of your selected markets. Delivery promises are scoped to the markets you sell in — add the region under Account → Onboarding settings (Global markets) first.`,
              status: 400,
            }
          }
        }
        const ins = await c.query(
          `INSERT INTO public.seller_delivery_promises
             (tenant_id, seller_id, listing_id, region, promised_days)
           VALUES ($1, $2::uuid, $3::uuid, $4, $5)
           RETURNING id, promised_days, created_at`,
          [
            tenant,
            sellerId,
            typeof body.listing_id === "string" && body.listing_id ? body.listing_id : null,
            region,
            promised,
          ],
        )
        return { ok: true, promise: ins.rows[0] }
      }

      const name = String(body.name || "").trim()
      if (!name) return { error: "A template name is required.", status: 400 }
      const ins = await c.query(
        `INSERT INTO public.seller_shipping_templates
           (tenant_id, seller_id, name, carrier, service_level, rate_type, base_rate, free_over, is_active)
         VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, true)
         RETURNING id, name, carrier, service_level, created_at`,
        [
          tenant,
          sellerId,
          name,
          typeof body.carrier === "string" && body.carrier ? body.carrier : null,
          typeof body.service_level === "string" && body.service_level ? body.service_level : null,
          typeof body.rate_type === "string" && body.rate_type ? body.rate_type : null,
          Number.isFinite(Number(body.base_rate)) && body.base_rate !== undefined ? Number(body.base_rate) : null,
          Number.isFinite(Number(body.free_over)) && body.free_over !== undefined ? Number(body.free_over) : null,
        ],
      )
      return { ok: true, template: ins.rows[0] }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save" },
      { status: 500 }
    )
  }
}

// ---------------------------------------------------------------------------
// PATCH /api/seller/shipping — update the seller's shipping records:
//   kind:"template"  — edit fields (name, carrier, service_level,
//                      rate_type, base_rate, free_over) or toggle
//                      is_active (action:"toggle").
//   kind:"carrier"   — toggle is_active (action:"toggle") or edit the
//                      account reference.
//   kind:"exception" — action:"resolve" marks a shipping exception
//                      resolved; action:"reopen" puts it back to open.
//   kind:"label"     — action:"void" voids a purchased label (G.4).
// DELETE /api/seller/shipping?kind=template|carrier|promise&id=… —
//   remove the seller's own row of that kind.
// Every write is scoped to the signed-in seller's own rows and audited.
// ---------------------------------------------------------------------------
export async function PATCH(req: NextRequest) {
  const denied = await sellerSectionGuard("shipping");
  if (denied) return denied;
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const body = await req.json().catch(() => ({}))
    const kind = String((body as any)?.kind || "")
    if (!["template", "carrier", "exception", "label"].includes(kind)) {
      return NextResponse.json({ error: "Unknown kind" }, { status: 400 })
    }
    const id = typeof (body as any)?.id === "string" ? (body as any).id : ""
    if (!id) return NextResponse.json({ error: "An id is required." }, { status: 400 })
    const action = String((body as any)?.action || "update")
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await authedSeller(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }

      if (kind === "template") {
        const cur = await c.query(
          `SELECT * FROM public.seller_shipping_templates
            WHERE id = $1::uuid AND seller_id = $2::uuid AND tenant_id = $3 LIMIT 1`,
          [id, sellerId, tenant],
        )
        const row = cur.rows[0]
        if (!row) return { error: "Template not found", status: 404 }
        const next = {
          name: typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 200) : row.name,
          carrier: typeof body.carrier === "string" ? body.carrier.trim() || null : row.carrier,
          service_level:
            typeof body.service_level === "string" ? body.service_level.trim() || null : row.service_level,
          rate_type: typeof body.rate_type === "string" ? body.rate_type.trim() || null : row.rate_type,
          base_rate:
            body.base_rate === null || body.base_rate === ""
              ? null
              : body.base_rate !== undefined && Number.isFinite(Number(body.base_rate))
                ? Number(body.base_rate)
                : row.base_rate,
          free_over:
            body.free_over !== undefined
              ? body.free_over === null || body.free_over === ""
                ? null
                : Number.isFinite(Number(body.free_over))
                  ? Number(body.free_over)
                  : row.free_over
              : row.free_over,
          is_active:
            action === "toggle"
              ? row.is_active === false
              : typeof body.is_active === "boolean"
                ? body.is_active
                : row.is_active,
        }
        const upd = await c.query(
          `UPDATE public.seller_shipping_templates
              SET name = $4, carrier = $5, service_level = $6, rate_type = $7,
                  base_rate = $8, free_over = $9, is_active = $10, updated_at = now()
            WHERE id = $1::uuid AND seller_id = $2::uuid AND tenant_id = $3
            RETURNING id, name, carrier, service_level, rate_type, base_rate, free_over, is_active`,
          [id, sellerId, tenant, next.name, next.carrier, next.service_level, next.rate_type, next.base_rate, next.free_over, next.is_active],
        )
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorType: "seller",
          action: action === "toggle" ? "shipping_template.toggled" : "shipping_template.updated",
          entityType: "seller_shipping_template",
          entityId: id,
          afterState: { is_active: next.is_active },
          ipAddress: requestIp(req),
        })
        return { ok: true, template: upd.rows[0] }
      }

      if (kind === "carrier") {
        const cur = await c.query(
          `SELECT * FROM public.seller_carrier_accounts
            WHERE id = $1::uuid AND seller_id = $2::uuid AND tenant_id = $3 LIMIT 1`,
          [id, sellerId, tenant],
        )
        const row = cur.rows[0]
        if (!row) return { error: "Carrier account not found", status: 404 }
        const isActive =
          action === "toggle"
            ? row.is_active === false
            : typeof body.is_active === "boolean"
              ? body.is_active
              : row.is_active
        const accountRef =
          typeof body.account_ref === "string" ? body.account_ref.trim() || null : row.account_ref
        const upd = await c.query(
          `UPDATE public.seller_carrier_accounts
              SET is_active = $4, account_ref = $5, updated_at = now()
            WHERE id = $1::uuid AND seller_id = $2::uuid AND tenant_id = $3
            RETURNING id, carrier, account_ref, is_active`,
          [id, sellerId, tenant, isActive, accountRef],
        )
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorType: "seller",
          action: "carrier_account.updated",
          entityType: "seller_carrier_account",
          entityId: id,
          afterState: { is_active: isActive },
          ipAddress: requestIp(req),
        })
        return { ok: true, carrier: upd.rows[0] }
      }

      if (kind === "label") {
        // G.4 void label — the house record-level void (the semantics
        // the admin reroute flow uses: the void is recorded, the old
        // tracking stops being the order's live tracking). The label
        // row is marked voided with when/why; when it is still its
        // order's live label and the order is merely 'shipped' (not
        // delivered), the order's tracking is cleared and it returns to
        // unshipped so a replacement label can be bought. A label whose
        // parcel is already with the carrier can't be un-tendered from
        // here — the copy on the labels page says exactly that; postage
        // recovery for a tendered label is a carrier claim.
        if (action !== "void") return { error: "Unknown action", status: 400 }
        const reason =
          typeof body.reason === "string" ? body.reason.trim().slice(0, 500) || null : null
        const cur = await c.query(
          `SELECT * FROM public.seller_shipping_labels
            WHERE id = $1::uuid AND seller_id = $2::uuid AND tenant_id = $3 LIMIT 1`,
          [id, sellerId, tenant],
        )
        const label = cur.rows[0]
        if (!label) return { error: "Label not found", status: 404 }
        if (String(label.status || "active") === "voided") {
          return { error: "This label is already voided.", status: 409 }
        }
        const upd = await c.query(
          `UPDATE public.seller_shipping_labels
              SET status = 'voided', voided_at = now(), void_reason = $4
            WHERE id = $1::uuid AND seller_id = $2::uuid AND tenant_id = $3
            RETURNING id, status, voided_at`,
          [id, sellerId, tenant, reason],
        )
        let orderReleased = false
        if (label.order_id && label.tracking_number) {
          const or = await c.query(
            `SELECT id, fulfillment_status, tracking_number FROM public.commerce_orders
              WHERE id::text = $1 AND metadata->>'seller_id' = $2 LIMIT 1`,
            [String(label.order_id), sellerId],
          )
          const order = or.rows[0]
          if (
            order &&
            String(order.tracking_number || "") === String(label.tracking_number) &&
            String(order.fulfillment_status || "").toLowerCase() === "shipped"
          ) {
            await c.query(
              `UPDATE public.commerce_orders
                  SET tracking_number = NULL, carrier = NULL, fulfillment_status = 'pending',
                      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
                        'label_voided_at', now()::text,
                        'label_voided_tracking', $3::text,
                        'label_voided_by', 'seller'),
                      updated_at = now()
                WHERE id::text = $1 AND metadata->>'seller_id' = $2`,
              [String(label.order_id), sellerId, String(label.tracking_number)],
            )
            await logOrderEvent(c, tenant, String(label.order_id), "label_voided", "shipped", "pending", {
              trackingNumber: String(label.tracking_number),
              carrier: label.carrier ?? null,
              reason,
              via: "seller_portal",
            })
            // The order just went back to unshipped — if it is a
            // checkout-split child, its parent's roll-up follows.
            await rollupSplitParentFulfillmentSafe(
              sellerQueryFnForPgClient(c),
              String(label.order_id),
            )
            orderReleased = true
          }
        }
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorType: "seller",
          action: "shipping_label.voided",
          entityType: "seller_shipping_label",
          entityId: id,
          afterState: { tracking_number: label.tracking_number, order_released: orderReleased, reason },
          ipAddress: requestIp(req),
        })
        return { ok: true, label: upd.rows[0], order_released: orderReleased }
      }

      // kind === "exception"
      if (!["resolve", "reopen"].includes(action)) {
        return { error: "Unknown action", status: 400 }
      }
      const nextStatus = action === "resolve" ? "resolved" : "open"
      const upd = await c.query(
        `UPDATE public.seller_shipping_exceptions
            SET status = $4, updated_at = now()
          WHERE id = $1::uuid AND seller_id = $2::uuid AND tenant_id = $3
          RETURNING id, status`,
        [id, sellerId, tenant, nextStatus],
      )
      if (!upd.rows.length) return { error: "Exception not found", status: 404 }
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: action === "resolve" ? "shipping_exception.resolved" : "shipping_exception.reopened",
        entityType: "seller_shipping_exception",
        entityId: id,
        afterState: { status: nextStatus },
        ipAddress: requestIp(req),
      })
      return { ok: true, exception: upd.rows[0] }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "That update didn't go through — please try again." },
      { status: 500 }
    )
  }
}

const DELETE_TABLES: Record<string, { table: string; entity: string }> = {
  template: { table: "seller_shipping_templates", entity: "seller_shipping_template" },
  carrier: { table: "seller_carrier_accounts", entity: "seller_carrier_account" },
  promise: { table: "seller_delivery_promises", entity: "seller_delivery_promise" },
}

export async function DELETE(req: NextRequest) {
  const denied = await sellerSectionGuard("shipping");
  if (denied) return denied;
  try {
    const email = await authedEmail()
    if (!email) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const sp = req.nextUrl.searchParams
    const kind = sp.get("kind") || ""
    const id = sp.get("id") || ""
    const target = DELETE_TABLES[kind]
    if (!target) return NextResponse.json({ error: "Unknown kind" }, { status: 400 })
    if (!id) return NextResponse.json({ error: "An id is required." }, { status: 400 })
    const tenant = TENANT_ID()

    const out = await withPg(async (c) => {
      const sellerId = await authedSeller(c, tenant, email)
      if (!sellerId) return { error: "Seller not found", status: 404 }
      const del = await c.query(
        `DELETE FROM public.${target.table}
          WHERE id = $1::uuid AND seller_id = $2::uuid AND tenant_id = $3
          RETURNING id`,
        [id, sellerId, tenant],
      )
      if (!del.rows.length) return { error: "Record not found", status: 404 }
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: `${target.entity}.deleted`,
        entityType: target.entity,
        entityId: id,
        ipAddress: requestIp(req),
      })
      return { ok: true, id, deleted: true }
    })

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    if ((out as any).error)
      return NextResponse.json({ error: (out as any).error }, { status: (out as any).status || 500 })
    return NextResponse.json(out)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Delete failed — please try again." },
      { status: 500 }
    )
  }
}
