import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { resolveTenantId } from "@/lib/admin-api"
import { requireAdminApi } from "@/lib/admin/gate"

export const dynamic = "force-dynamic"

// GET /api/admin/partners/grooming — grooming partner applications queue
// for the admin partners desk. Before Crew D, NO admin surface read
// grooming_partner_applications at all: applications arrived and were
// invisible. Drafts (status 'draft') are excluded — the queue is
// submitted work awaiting review, plus decided history.

export async function GET(req: NextRequest) {
  const gate = await requireAdminApi()
  if (gate) return gate
  const tenant = resolveTenantId(req)
  try {
    const rows = await pgQuery(
      `SELECT id, business_name, contact_name, email, phone, city, state,
              partner_type, status, submitted_at::text AS submitted_at,
              created_at::text AS created_at, activated_tenant_id
         FROM public.grooming_partner_applications
        WHERE tenant_id = $1 AND status <> 'draft'
        ORDER BY created_at DESC
        LIMIT 200`,
      [tenant],
    ).catch(() =>
      pgQuery(
        `SELECT id, business_name, contact_name, email, phone, city, state,
                partner_type, status, NULL::text AS submitted_at,
                created_at::text AS created_at, NULL::uuid AS activated_tenant_id
           FROM public.grooming_partner_applications
          WHERE tenant_id = $1
          ORDER BY created_at DESC LIMIT 200`,
        [tenant],
      ),
    )
    return NextResponse.json({ applications: rows })
  } catch (e) {
    console.error("[admin/partners/grooming GET]", e)
    return NextResponse.json({ error: "Failed to load grooming applications." }, { status: 500 })
  }
}
