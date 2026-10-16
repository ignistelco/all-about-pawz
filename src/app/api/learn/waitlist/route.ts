import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"
import { notifyCapture } from "@/lib/notify"
import { learnWaitlistConfirmationHtml } from "@/lib/email/templates/learning"
import { simpleEmail } from "@/lib/email/design"

// POST /api/learn/waitlist — Learning Center "Enrolling soon" waitlist.
// A waitlist signup is a CRM lead: it lands in public.crm_leads with the
// same shape the platform's other web captures use (partner applications
// via partnerApplicationFollowup, the contact form via /api/cms/messages):
// status 'new', a descriptive lead_source/lead_type pair, tenant from
// ADMIN_TENANT_ID(). Deduped on (tenant, source, lower(email)) — a repeat
// signup enriches nothing and mints no second row, per the platform's
// one-record-per-email pattern.
//
// Confirmation: the alerts pattern (src/lib/notify.ts) — the signer
// gets the waitlist receipt (awaited, recorded in email_messages) and
// a NEW signup alerts the operator inbox. An earlier version of this
// route sent no confirmation by design; the pattern supersedes that —
// every capture owes the user a receipt.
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
    const isNew = !existing[0]
    let leadId: string | null = existing[0]?.id || null

    if (isNew) {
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
      leadId = rows[0]?.id || null
    }

    const notice = await notifyCapture({
      user: {
        to: email,
        template: "learn_waitlist_confirmation",
        subject: "You're on the Learning Center waitlist",
        html: learnWaitlistConfirmationHtml(),
      },
      ...(isNew
        ? {
            operator: {
              template: "learn_waitlist_admin",
              subject: `New Learning Center waitlist signup — ${email}`,
              html: simpleEmail({
                preheader: "A new Learning Center waitlist signup just landed.",
                eyebrowText: "Learning Center",
                heading: "New waitlist signup",
                paragraphs: ["A new signup just joined the Learning Center waitlist (Enrolling soon page)."],
                rows: [{ label: "Email", value: email }],
                cta: { href: "https://www.aapawz.com/admin/leads", label: "Review in CRM" },
                reason: "You're receiving this because you're an All About Pawz admin.",
              }),
            },
          }
        : {}),
    })

    return NextResponse.json({
      ok: true,
      leadId,
      deduped: !isNew,
      confirmation: notice.user.ok ? "sent" : "failed",
    })
  } catch (e) {
    console.error("[learn/waitlist] lead insert failed:", (e as Error).message)
    return NextResponse.json({ error: "Could not join the waitlist" }, { status: 500 })
  }
}
