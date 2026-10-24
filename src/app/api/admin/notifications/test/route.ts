import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import type { Client } from "pg"
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg, platformAudit } from "@/lib/crm/enterprise"
import { getCurrentUser } from "@/lib/auth/server"
import { sendEmail } from "@/lib/email"

// ---------------------------------------------------------------------------
// POST /api/admin/notifications/test — the "Send test alert" button on the
// admin Analytics & Reporting screen (Notifications box). The sibling
// route's recent-activity feed has always listed the `alert_routing_test`
// template, but this endpoint was never built, so the button 404'd.
//
// Sends ONE real email through the normal sendEmail path (which writes
// the email_messages audit row the panel's feed reads) to the currently
// configured alert destination, using the routing stored in
// cms_global_content — the same read the GET payload performs.
// ---------------------------------------------------------------------------

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const DEFAULT_DESTINATION = "booking@aapawz.com"
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

async function readRouting(
  client: Client,
  tenant: string,
): Promise<{ destination: string; alertsEnabled: boolean }> {
  const res = await client.query(
    `SELECT content_key, value_text FROM public.cms_global_content
      WHERE tenant_id = $1 AND locale = 'en-US' AND content_key IN ('alert_email','alerts_enabled')`,
    [tenant],
  )
  let destination = DEFAULT_DESTINATION
  let alertsEnabled = true
  for (const row of res.rows) {
    if (row.content_key === "alert_email") {
      const v = String(row.value_text || "").trim().toLowerCase()
      if (EMAIL_RE.test(v)) destination = v
    } else if (row.content_key === "alerts_enabled") {
      alertsEnabled = String(row.value_text ?? "true").trim().toLowerCase() !== "false"
    }
  }
  return { destination, alertsEnabled }
}

export async function POST(req: NextRequest) {
  const tenant = resolveTenantId(req)
  const gate = await requireModuleApi("administration", "write")
  if (gate) return gate

  const routing = await withPg((client) => readRouting(client, tenant))
  if (!routing) {
    return NextResponse.json(
      { error: "Database unavailable — alert routing could not be read." },
      { status: 503 },
    )
  }
  if (!routing.alertsEnabled) {
    return NextResponse.json(
      { error: "Salon alerts are turned off. Turn them on to send a test alert." },
      { status: 409 },
    )
  }

  const sent = await sendEmail({
    to: routing.destination,
    template: "alert_routing_test",
    subject: "All About Pawz — alert routing test",
    html: `<p>This is a test of the salon alert routing from the All About Pawz admin.</p>
<p>If this landed in <strong>${routing.destination}</strong>, booking, subscription, and shop-order alerts will reach this inbox too.</p>`,
    tenantId: tenant,
  })
  if (!sent.ok) {
    return NextResponse.json(
      { error: sent.error || "Test alert could not be sent." },
      { status: 502 },
    )
  }

  const actor = await getCurrentUser()
  await withPg((client) =>
    platformAudit(client, {
      action: "notifications.test",
      targetType: "cms_global_content",
      actorUserId: actor?.id || null,
      actorRole: "admin",
      metadata: { destination: routing.destination },
    }),
  ).catch((e: any) => console.error("[notifications/test] audit failed:", e.message))

  return NextResponse.json({ ok: true, destination: routing.destination })
}
