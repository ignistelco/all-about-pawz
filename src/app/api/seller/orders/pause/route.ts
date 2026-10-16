import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { sellerContext, sellerSectionGuard } from "@/lib/sellers/api-context"
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// E.8 Pause operations — the seller-level operations flag
// (sellers.operations_paused + pause window, migration 20261132).
//
// GET  → the seller's current pause state.
// POST → { action: "pause", from?, to?, note? } sets the flag and the
//        away window; { action: "resume" } clears it. While the flag is
//        set, the orders APIs refuse acknowledge / ship / label
//        purchases (see orders/paused.ts) and the orders list reports
//        the pause so every orders surface shows it. This replaces the
//        old support-ticket request, which changed nothing by itself.
// ---------------------------------------------------------------------------

async function pauseState(c: any, sellerId: string) {
  const r = await c.query(
    `SELECT operations_paused, operations_pause_from::text AS pause_from,
            operations_pause_to::text AS pause_to, operations_pause_note,
            operations_paused_at::text AS paused_at
       FROM public.sellers WHERE id = $1::uuid LIMIT 1`,
    [sellerId],
  )
  const row = r.rows[0]
  return {
    paused: row?.operations_paused === true,
    from: row?.pause_from ?? null,
    to: row?.pause_to ?? null,
    note: row?.operations_pause_note ?? null,
    paused_at: row?.paused_at ?? null,
  }
}

export async function GET() {
  const denied = await sellerSectionGuard("orders")
  if (denied) return denied
  const res = await sellerContext()
  if (!res.ok) {
    return NextResponse.json(
      { error: res.reason === "unauthenticated" ? "Not authenticated" : "Seller not found" },
      { status: res.reason === "unauthenticated" ? 401 : 404 },
    )
  }
  const out = await withPg((c) => pauseState(c, res.ctx.sellerId))
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json(out)
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("orders")
  if (denied) return denied
  const res = await sellerContext()
  if (!res.ok) {
    return NextResponse.json(
      { error: res.reason === "unauthenticated" ? "Not authenticated" : "Seller not found" },
      { status: res.reason === "unauthenticated" ? 401 : 404 },
    )
  }
  const body = await req.json().catch(() => ({}))
  const action = body?.action === "resume" ? "resume" : body?.action === "pause" ? "pause" : null
  if (!action) {
    return NextResponse.json({ error: "Provide action: 'pause' or 'resume'." }, { status: 400 })
  }
  const from = typeof body?.from === "string" && DATE_RE.test(body.from) ? body.from : null
  const to = typeof body?.to === "string" && DATE_RE.test(body.to) ? body.to : null
  const note =
    typeof body?.note === "string" ? body.note.trim().slice(0, 500) || null : null
  if (action === "pause" && from && to && to < from) {
    return NextResponse.json(
      { error: "The return date must be after the away date." },
      { status: 400 },
    )
  }
  const { sellerId, tenant } = res.ctx

  const out = await withPg(async (c) => {
    if (action === "pause") {
      await c.query(
        `UPDATE public.sellers
            SET operations_paused = true,
                operations_pause_from = $2::date,
                operations_pause_to = $3::date,
                operations_pause_note = $4,
                operations_paused_at = now(),
                updated_at = now()
          WHERE id = $1::uuid AND tenant_id = $5`,
        [sellerId, from, to, note, tenant],
      )
    } else {
      await c.query(
        `UPDATE public.sellers
            SET operations_paused = false,
                operations_paused_at = NULL,
                updated_at = now()
          WHERE id = $1::uuid AND tenant_id = $2`,
        [sellerId, tenant],
      )
    }
    await writeSellerAudit(c, {
      tenantId: tenant,
      sellerId,
      actorType: "seller",
      action: action === "pause" ? "operations.paused" : "operations.resumed",
      entityType: "seller",
      entityId: sellerId,
      afterState: action === "pause" ? { from, to, note } : { paused: false },
      ipAddress: requestIp(req),
    })
    return pauseState(c, sellerId)
  })
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json({ ok: true, ...out })
}
