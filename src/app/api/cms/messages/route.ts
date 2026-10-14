import { NextRequest, NextResponse } from "next/server"
import { repo } from "@/lib/repo"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"

// POST /api/cms/messages — public contact form (Help Center → Contact Us)
// Writes to contact_messages via the repo lib (adds tenant_id, which the
// catch-all was missing — that was the 500). Also creates a crm_leads row
// (best-effort) so the submission appears in the admin CRM pipeline.
export const dynamic = "force-dynamic"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function POST(req: NextRequest) {
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const name = String(body.name || "").trim()
  const email = String(body.email || "").trim().toLowerCase()
  const subject = String(body.subject || "").trim()
  const message = String(body.message || "").trim()

  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 })
  if (!EMAIL_RE.test(email)) return NextResponse.json({ error: "Valid email is required" }, { status: 400 })
  if (!message) return NextResponse.json({ error: "Message is required" }, { status: 400 })

  const tenantId = ADMIN_TENANT_ID()

  // 1. Primary store: contact_messages (must succeed).
  // repo.create throws on HTTP error; if we get here the row was written.
  // (PostgREST doesn't always return the representation, so we don't rely on rec.id.)
  try {
    await repo.create("messages", {
      tenant_id: tenantId,
      name,
      email,
      subject: subject || null,
      message,
      status: "UNREAD",
    })
  } catch (e) {
    const msg = (e as Error).message
    console.error("[cms/messages] contact_messages insert failed:", msg)
    return NextResponse.json({ error: "Could not save message", detail: msg }, { status: 500 })
  }

  // 2. CRM lead (best-effort — visible in /admin CRM leads pipeline).
  let leadId: string | null = null
  try {
    const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || ""
    const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ""
    const r = await fetch(`${sbUrl.replace(/\/$/, "")}/rest/v1/crm_leads`, {
      method: "POST",
      headers: {
        apikey: sbKey,
        Authorization: `Bearer ${sbKey}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        tenant_id: tenantId,
        contact_name: name,
        email,
        lead_source: "website_contact",
        lead_type: "contact_form",
        status: "new",
        notes: `Contact form${subject ? ` — ${subject}` : ""}: ${message.slice(0, 500)}`,
      }),
    })
    if (r.ok) {
      const rows = await r.json()
      leadId = rows?.[0]?.id || null
    } else {
      console.error("[cms/messages] crm_leads insert non-fatal:", r.status, await r.text().catch(() => ""))
    }
  } catch (e) {
    console.error("[cms/messages] crm_leads insert failed (non-fatal):", (e as Error).message)
  }

  return NextResponse.json({ ok: true, leadId })
}
