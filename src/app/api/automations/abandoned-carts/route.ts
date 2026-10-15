import { NextRequest, NextResponse } from "next/server"
import { pgQuery, pgQueryStrict } from "@/lib/pg"
import { sendAbandonedCart } from "@/lib/email"
import { SITE_URL } from "@/lib/site-url"
import { TENANT_ID } from "@/lib/crm/enterprise"

// ---------------------------------------------------------------------------
// GET /api/automations/abandoned-carts
//
// ABANDONED-CART RECOVERY — the shop twin of abandoned-bookings, same
// discipline: for every 'open' server-mirrored bag (commerce_carts, written
// by /api/shop/bag/sync for signed-in shoppers) idle more than 4 hours and
// less than 7 days, send exactly ONE branded "complete your purchase" email
// (template abandoned_cart) with the bag's items and a link back to the bag.
// Idempotent by the cart's abandon_email_sent_at stamp — one recovery email
// per ABANDONMENT EPISODE. An episode ends when the stamp fires; a later
// sync that ADDS a product the bag did not hold starts a new episode and
// clears the stamp (see /api/shop/bag/sync), so a partial checkout — buy
// one item, leave another behind — still earns the leftover its email. A
// customer whose CRM record opts out of transactional email receives
// NOTHING (Sunny's soft-track ruling, same as bookings).
//
// TRIGGERS:
//   - Vercel Cron (vercel.json) — daily 13:30 UTC.
//   - Manual: /api/automations/abandoned-carts?secret=<redacted>
// ---------------------------------------------------------------------------

const MIN_AGE_HOURS = 4
const MAX_AGE_DAYS = 7

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const auth = req.headers.get("authorization") || ""
    const querySecret = new URL(req.url).searchParams.get("secret") || ""
    if (auth !== `Bearer ${cronSecret}` && querySecret !== cronSecret) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  }

  try {
    const tenantId = TENANT_ID()
    const carts = await pgQuery<{
      id: string; customer_id: string; subtotal: string | number
      email: string; first_name: string | null; transactional_email_opt_in: boolean | null
    }>(
      `select c.id, c.customer_id, c.subtotal,
              cu.email, cu.first_name, cu.transactional_email_opt_in
         from public.commerce_carts c
         join public.crm_customers cu on cu.tenant_id = c.tenant_id and cu.id = c.customer_id
        where c.tenant_id = $1
          and c.status = 'active'
          and c.abandon_email_sent_at is null
          and c.updated_at < now() - ($2 || ' hours')::interval
          and c.updated_at > now() - ($3 || ' days')::interval
          and cu.email is not null and cu.email <> ''
        order by c.updated_at asc
        limit 50`,
      [tenantId, String(MIN_AGE_HOURS), String(MAX_AGE_DAYS)],
    )

    let sent = 0
    let optedOut = 0
    let empty = 0
    const failures: string[] = []

    for (const cart of carts) {
      if (cart.transactional_email_opt_in === false) { optedOut++; continue }
      const lines = await pgQuery<{ description: string; quantity: number; unit_price: string | number }>(
        `select description, quantity, unit_price from public.commerce_cart_lines where cart_id = $1 order by line_no asc`,
        [cart.id],
      )
      if (lines.length === 0) { empty++; continue }

      const money = (v: string | number) => `$${Number(v || 0).toFixed(2)}`
      const result = await sendAbandonedCart({
        customerId: cart.customer_id,
        email: cart.email,
        firstName: cart.first_name || undefined,
        items: lines.map((l) => ({ name: l.description, qty: l.quantity, price: money(l.unit_price) })),
        subtotal: money(cart.subtotal),
        bagUrl: `${SITE_URL}/shop/bag`,
      })
      if (result.ok) {
        sent++
        await pgQueryStrict(`update public.commerce_carts set abandon_email_sent_at = now() where id = $1`, [cart.id])
      } else {
        failures.push(`${cart.id}: ${result.error || "send failed"}`)
      }
    }

    return NextResponse.json({
      checked: carts.length,
      sent,
      optedOut,
      empty,
      ...(failures.length ? { failures } : {}),
    })
  } catch (e: any) {
    console.error("[automations/abandoned-carts]", e)
    return NextResponse.json({ error: e?.message || "Automation failed" }, { status: 500 })
  }
}
