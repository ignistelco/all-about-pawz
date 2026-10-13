import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"

// POST /api/cms/messages — public contact form (/contact)
// Writes to contact_messages (primary store) AND crm_leads (so it appears
// in the admin CRM pipeline). The lead insert is best-effort: if the
// crm_leads schema hasn't been patched yet, the message still lands.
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
  const status = "UNREAD"

  // 1. Primary store: contact_messages (must succeed)
  let msgRow: any
  try {
    const rows = await pgQueryStrict(
      `insert into contact_messages (tenant_id, name, email, subject, message, status)
       values ($1,$2,$3,$4,$5,$6)
       returning id, createdAt`,
      [tenantId, name, email, subject || null, message, status],
    )
    msgRow = rows[0]
  } catch (e) {
    console.error("[cms/messages] contact_messages insert failed:", (e as Error).message)
    return NextResponse.json({ error: "Could not save message" }, { status: 500 })
  }

  // 2. CRM lead (best-effort — visible in /admin CRM leads pipeline)
  let leadId: string | null = null
  try {
    const rows = await pgQueryStrict(
      `insert into crm_leads
         (tenant_id, contact_name, email, lead_source, lead_type, status, notes)
       values ($1,$2,$3,'website_contact','contact_form','new',$4)
       returning id`,
      [
        tenantId,
        name,
        email,
        `Contact form${subject ? ` — ${subject}` : ""}: ${message.slice(0, 500)}`,
      ],
    )
    leadId = (rows[0]?.id as string) || null
  } catch (e) {
    // Schema may not have the denormalized columns yet — message already saved.
    console.error("[cms/messages] crm_leads insert failed (non-fatal):", (e as Error).message)
  }

  return NextResponse.json({ ok: true, id: msgRow?.id, leadId })
}
