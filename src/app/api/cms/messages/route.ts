import { NextRequest, NextResponse } from "next/server"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"

// POST /api/cms/messages — public contact form (/contact)
// Writes to contact_messages (primary store) AND crm_leads (so it appears
// in the admin CRM pipeline). Uses Supabase REST (service role) — the same
// path as the repo lib. The lead insert is best-effort: if the crm_leads
// schema hasn't been patched yet, the message still lands.
export const dynamic = "force-dynamic"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function sbHeaders() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || ""
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  }
}

function sbUrl() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || ""
  return `${url.replace(/\/$/, "")}/rest/v1`
}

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
  const base = sbUrl()
  const headers = sbHeaders()

  // 1. Primary store: contact_messages (must succeed)
  let msgId: string | null = null
  try {
    const r = await fetch(`${base}/contact_messages`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        tenant_id: tenantId,
        name,
        email,
        subject: subject || null,
        message,
        status: "UNREAD",
      }),
    })
    if (!r.ok) throw new Error(`contact_messages: HTTP ${r.status}`)
    const rows = await r.json()
    msgId = rows?.[0]?.id || null
  } catch (e) {
    console.error("[cms/messages] contact_messages insert failed:", (e as Error).message)
    return NextResponse.json({ error: "Could not save message" }, { status: 500 })
  }

  // 2. CRM lead (best-effort — visible in /admin CRM leads pipeline)
  let leadId: string | null = null
  try {
    const r = await fetch(`${base}/crm_leads`, {
      method: "POST",
      headers,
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
      console.error("[cms/messages] crm_leads insert non-fatal:", r.status)
    }
  } catch (e) {
    console.error("[cms/messages] crm_leads insert failed (non-fatal):", (e as Error).message)
  }

  return NextResponse.json({ ok: true, id: msgId, leadId })
}
