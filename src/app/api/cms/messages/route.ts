import { NextRequest, NextResponse } from "next/server"
import { repo } from "@/lib/repo"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"
import { notifyCapture } from "@/lib/notify"
import { contactReceivedHtml } from "@/lib/email/templates/support"
import { esc, simpleEmail } from "@/lib/email/design"
import { pgQueryStrict } from "@/lib/pg"
import { captureCrmContact } from "@/lib/crm/capture-contact"
import { fileContactToDesk } from "@/lib/contact-desk"

// POST /api/cms/messages — public contact form (Help Center → Contact Us)
// Writes to contact_messages via the repo lib (adds tenant_id, which the
// catch-all was missing — that was the 500). Also creates a crm_leads row
// (best-effort) so the submission appears in the admin CRM pipeline, and
// a crm_customers CONTACT (captureCrmContact) so the person exists in
// the admin CRM — the lead links to it via crm_leads.customer_id.
// The submission ALSO opens the chat in the admin support module
// (src/lib/contact-desk.ts, owner directive 2026-10-24): a Support
// Desk ticket under the 'contact' category with the message as the
// thread's first message, back-linked onto the store row.
// Follow-up rides the alerts pattern (src/lib/notify.ts): the sender
// gets the "received and in queue" receipt (carrying the ticket
// reference) and the operator inbox gets the alert — both awaited
// and recorded in email_messages. This path previously sent neither.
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
    console.error("[cms/messages] contact_messages insert failed:", (e as Error).message)
    return NextResponse.json({ error: "Could not save your message right now. Please try again later." }, { status: 500 })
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

  // 2b. CRM contact: the person record the admin CRM customers path
  // reads (crm_customers). Deduped by (tenant, email) inside
  // captureCrmContact; the lead above links to it so the pipeline and
  // the contact agree on who this is.
  const contact = await captureCrmContact({ tenantId, name, email })
  if (contact && leadId) {
    try {
      await pgQueryStrict(
        `update public.crm_leads set customer_id = $1
          where id = $2 and tenant_id = $3 and customer_id is null`,
        [contact.id, leadId, tenantId],
      )
    } catch (e) {
      console.error("[cms/messages] lead→contact link failed:", (e as Error).message)
    }
  }

  // 2c. Support Desk: open the chat in the admin support module
  // (fail-soft — the store row, lead, and contact above stand even if
  // the filing fails). The ticket reference rides the receipt below.
  const desk = await fileContactToDesk({ name, email, subject: subject || null, message })
  if (desk) {
    try {
      const msgRows = await pgQueryStrict<{ id: string }>(
        `select id from public.contact_messages
          where tenant_id = $1 and email = $2
          order by "createdAt" desc
          limit 1`,
        [tenantId, email],
      )
      if (msgRows[0]) {
        await pgQueryStrict(
          `update public.contact_messages set support_ticket_id = $2 where id = $1`,
          [msgRows[0].id, desk.ticketId],
        )
      }
    } catch (e) {
      console.error("[cms/messages] support_ticket_id back-link failed:", (e as Error).message)
    }
  }

  // 3. Alerts pattern: receipt to the sender + alert to the salon inbox.
  const firstName = name.split(/\s+/)[0] || undefined
  const notice = await notifyCapture({
    user: {
      to: email,
      template: "contact_received",
      subject: "We got your message — All About Pawz",
      html: contactReceivedHtml({ firstName, ticketRef: desk?.ticketRef || undefined }),
    },
    operator: {
      template: "contact_message_admin",
      subject: `New contact message — ${name}${subject ? ` · ${subject}` : ""}`,
      html: simpleEmail({
        preheader: `New contact message from ${name}.`,
        eyebrowText: "Contact form",
        heading: "New contact message",
        paragraphs: [esc(message).slice(0, 600)],
        rows: [
          { label: "Name", value: name },
          { label: "Email", value: email },
          { label: "Subject", value: subject || "—" },
          ...(desk ? [{ label: "Desk ticket", value: desk.ticketRef }] : []),
        ],
        cta: { href: "https://www.aapawz.com/admin/leads", label: "Review in CRM" },
        reason: "You're receiving this because you're an All About Pawz admin.",
      }),
    },
  })

  return NextResponse.json({
    ok: true,
    leadId,
    contactId: contact?.id ?? null,
    ticketRef: desk?.ticketRef ?? null,
    confirmation: notice.user.ok ? "sent" : "failed",
  })
}
