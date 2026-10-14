import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"

// POST /api/learn/waitlist — Learning Center "Enrolling soon" waitlist.
// A waitlist signup is a CRM lead: it lands in public.crm_leads with the
// same shape the platform's other web captures use (partner applications
// via partnerApplicationFollowup, the contact form via /api/cms/messages):
// status 'new', a descriptive lead_source/lead_type pair, tenant from
// ADMIN_TENANT_ID(). Deduped on (tenant, source, lower(email)) — a repeat
// signup enriches nothing and mints no second row, per the platform's
// one-record-per-email pattern. No confirmation email: the contact-form
// capture — the closest existing fit — sends none, and the form's own
// success state is the confirmation.
export const dynamic = "force-dynamic"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const LEAD_SOURCE = "learn_waitlist"

export async function POST(req: NextRequest) {
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const email = String(body.email || "").trim().toLowerCase()
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Valid email is required" }, { status: 400 })
  }

  const tenantId = ADMIN_TENANT_ID()

  try {
    const existing = await pgQuery<{ id: string }>(
      `SELECT id FROM public.crm_leads
        WHERE tenant_id = $1 AND lead_source = $2 AND lower(email) = $3
        LIMIT 1`,
      [tenantId, LEAD_SOURCE, email],
    )
    if (existing[0]) {
      return NextResponse.json({ ok: true, deduped: true })
    }

    const rows = await pgQuery<{ id: string }>(
      `INSERT INTO public.crm_leads
         (tenant_id, email, lead_source, lead_type, status, notes)
       VALUES ($1, $2, $3, 'waitlist', 'new', $4)
       RETURNING id`,
      [
        tenantId,
        email,
        LEAD_SOURCE,
        "Learning Center waitlist signup — Enrolling soon page. Wants enrollment notification when courses open.",
      ],
    )
    return NextResponse.json({ ok: true, leadId: rows[0]?.id || null })
  } catch (e) {
    console.error("[learn/waitlist] lead insert failed:", (e as Error).message)
    return NextResponse.json({ error: "Could not join the waitlist" }, { status: 500 })
  }
}
