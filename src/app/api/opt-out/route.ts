import { NextRequest, NextResponse } from "next/server"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"
import { withPg } from "@/lib/crm/enterprise"
import { appendTicketMessage, createTicket, type SupportCategory } from "@/lib/support/tickets"
import { notifyTicketReceived } from "@/lib/support/notify"
import { OPT_OUT_FORMS, type OptOutFormConfig } from "@/lib/opt-out/config"

// POST /api/opt-out — the Opt-Out & Request Center intake (Jaizon's
// request-center designs, 2026-10-21). One route for all seven forms;
// `type` discriminates. Every submission files a REAL Support Desk
// ticket in the house tenant through the desk's own intake
// (createTicket + first message) — the dual-sided coin: the requester
// gets the designed form + a receipt confirmation, the global admin
// gets an actionable ticket in the desk queue for approval. The
// marketing-preferences ticket IS the opt-out record (there is no
// newsletter suppression store to write to).

export const dynamic = "force-dynamic"

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

// Form type → Support Desk category (the desk vocabulary is the
// support_categories master table, verified live 2026-10-21: billing,
// chargeback, dmca, feedback, general, law_enforcement, legal,
// payments, privacy_request, seller_support, technical, trust_safety).
// The service-directory form is the hub's seventh card; the brief's
// map does not name it — directory corrections route to the general
// queue with the form type carried in subject + metadata.
const TYPE_CATEGORY: Record<string, SupportCategory> = {
  "privacy-personal-data-request": "privacy_request",
  "seller-business-account": "seller_support",
  "report-seller-or-listing": "trust_safety",
  "brand-or-product-removal": "trust_safety",
  "service-directory-request": "general",
  "marketing-preferences": "general",
  "other-support-request": "general",
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : ""
}

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null)

  const type = typeof b?.type === "string" ? b.type.trim() : ""
  const config: OptOutFormConfig | undefined = OPT_OUT_FORMS[type]
  const category = TYPE_CATEGORY[type]
  if (!config || !category) {
    return NextResponse.json({ error: "Unknown request type." }, { status: 400 })
  }

  const choiceRaw = typeof b?.choice === "string" ? b.choice.trim() : ""
  const choice = config.choices.find((c) => c.value === choiceRaw)
  if (!choice) {
    return NextResponse.json({ error: "Choose a request type." }, { status: 400 })
  }

  const rawFields =
    b?.fields && typeof b.fields === "object" ? (b.fields as Record<string, unknown>) : {}

  // Extract + validate the form's fields per his HTML: a field is
  // required unless his label marks it "(optional)" / "(if applicable)"
  // (config.optional) — selects always carry a value.
  const values: Record<string, string> = {}
  const allFields = [...config.step2Fields, ...config.step3Fields]
  for (const f of allFields) {
    if (f.mirrorChoice) {
      values[f.key] = choice.title
      continue
    }
    const max = f.kind === "textarea" ? 2000 : 300
    let value = str(rawFields[f.key], max)
    if (f.kind === "select") {
      if (!f.options?.includes(value)) value = f.options?.[0] ?? ""
    } else if (!f.optional && !value) {
      return NextResponse.json(
        { error: `Please complete the “${f.label.replace(/\s*\(optional\)\s*/i, "")}” field.` },
        { status: 400 },
      )
    }
    values[f.key] = value
  }

  const email = (values[config.emailKey] || "").toLowerCase()
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Enter a valid email so we can reply." }, { status: 400 })
  }
  const name =
    (config.nameKey ? values[config.nameKey] : "")?.slice(0, 120) || email

  // Subject: form + selected option + the request's lead identifier,
  // so the desk queue reads at a glance.
  const identifier =
    values.sellerName || values.company || values.accountName || values.businessName || ""
  const subject = `[Opt-Out Center — ${config.label}] ${choice.title}${
    identifier ? ` — ${identifier}` : ""
  }`.slice(0, 200)

  // Body: every submitted field, labeled, in his form's order.
  const lines: string[] = [
    `Request type: ${config.label}`,
    `Selected option: ${choice.title}`,
    "",
  ]
  for (const f of allFields) {
    const v = values[f.key]
    if (v) lines.push(`${f.label.replace(/\s*\(optional\)\s*/i, "")}: ${v}`)
  }
  const body = lines.join("\n").slice(0, 6000)

  // Metadata: type + choice + the request's key fields (short fields;
  // long textareas live in the message body) for desk triage/approval.
  const metadata: Record<string, string | null> = {
    source: "opt-out-center",
    type,
    choice: choice.value,
  }
  for (const f of allFields) {
    if (f.kind === "textarea") continue
    metadata[f.key] = values[f.key] || null
  }

  const tenantId = ADMIN_TENANT_ID()
  try {
    const ticket = await withPg(async (client) => {
      const t = await createTicket(client, tenantId, {
        requesterType: "external",
        requesterName: name,
        requesterEmail: email,
        subject,
        category,
        priority: "normal",
        channel: "chat",
        metadata,
      })
      await appendTicketMessage(client, tenantId, t, {
        channel: "web_form",
        direction: "inbound",
        status: "received",
        body,
        fromAddress: email,
      })
      return t
    })
    if (!ticket) throw new Error("ticket filing unavailable")

    const sent = await notifyTicketReceived(ticket).catch(() => false)
    return NextResponse.json(
      { ok: true, ticketId: ticket.id, ticketRef: ticket.ticketRef, confirmation: sent ? "sent" : "failed" },
      { status: 201 },
    )
  } catch (e) {
    console.error("[opt-out]", e)
    return NextResponse.json(
      { error: "Could not file your request right now. Please try again in a moment." },
      { status: 500 },
    )
  }
}
