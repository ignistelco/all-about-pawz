import { NextRequest, NextResponse } from "next/server"
import { sessionForPortal } from "@/lib/portal-session-scope"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import {
  AttachmentError, getAttachmentForRequester, mintDownload,
} from "@/lib/support/attachments"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/support/attachments/[attachmentId]
//   GET → mint a download of one of the customer's OWN attachments.
// The lookup joins the ticket and filters requester + visibility in
// the query (§16): another customer's attachment, and any internal
// attachment — including one on the customer's own ticket — return
// the same 404, so existence is never leaked across that line. The
// scan gate is the shared one: nothing mints until the scan is clean.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status })
  res.headers.set("Cache-Control", "no-store, max-age=0")
  return res
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ attachmentId: string }> }) {
  try {
    const { user } = await sessionForPortal("customer")
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401)
    const crm = await getCustomerByEmail(String(user.email || ""))
    if (!crm) return noStore({ error: "no customer record" }, 404)
    const { attachmentId } = await ctx.params

    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req)
      const attachment = await getAttachmentForRequester(client, tenant, crm.id, attachmentId)
      if (!attachment) return noStore({ ok: false, error: "Attachment not found" }, 404)
      const name = [crm.firstName, crm.lastName].filter(Boolean).join(" ") || null
      const dl = await mintDownload(client, tenant, {
        attachment,
        actorLabel: name ?? crm.email ?? null,
        actorKind: "requester",
      })
      return noStore({ ok: true, ...dl })
    })
    return out ?? noStore({ error: "Database unavailable" }, 500)
  } catch (e) {
    if (e instanceof AttachmentError) return noStore({ ok: false, error: e.message }, e.status)
    const msg = e instanceof Error ? e.message : String(e)
    console.error("[customer/support/attachments/item] failed:", msg)
    return noStore({ ok: false, error: "Attachment request failed" }, 500)
  }
}
