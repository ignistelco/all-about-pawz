import { NextRequest, NextResponse } from "next/server"
import { pgQuery, pgQueryStrict } from "@/lib/pg"
import { resolveTenantId } from "@/lib/admin-api"
import { requireAdminApi } from "@/lib/admin/gate"
import { telemedActor } from "@/lib/telemed/server"
import { listPartnerDocumentsSoft, signedPartnerDocumentUrl } from "@/lib/partner-wizard/groomer-documents"
import { activateGroomer, type GroomerApplication } from "@/lib/partners/groomer-activation"

export const dynamic = "force-dynamic"

// /api/admin/partners/grooming/[id] — one grooming application, whole
// record: the full wizard packet step by step + its documents (with
// short-lived signed download URLs), and the review actions.
//
// POST actions:
//   begin_review  submitted → in_review
//   activate      franchise → S7-style provisioning (child tenant +
//                 location + portal owner + module grants) and status
//                 approved; lead_only → status active
//   reject        → rejected (reason appended to notes)
// Every action stamps reviewed_by / reviewed_at from the admin actor.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function loadApp(tenant: string, id: string) {
  const rows = await pgQuery<Record<string, unknown>>(
    `SELECT id, tenant_id, business_name, contact_name, email, phone, address,
            city, state, zip, zip_codes_served, services_offered, partner_type,
            status, notes, entity_type, tax_id_last4, bank_name,
            bank_account_last4, bank_routing_last4, service_states,
            policies_accepted_at::text AS policies_accepted_at,
            wizard_steps, current_step,
            submitted_at::text AS submitted_at, reviewed_by,
            reviewed_at::text AS reviewed_at, activated_tenant_id,
            created_at::text AS created_at
       FROM public.grooming_partner_applications
      WHERE id = $1::uuid AND tenant_id = $2 LIMIT 1`,
    [id, tenant],
  ).catch(() =>
    pgQuery<Record<string, unknown>>(
      `SELECT id, tenant_id, business_name, contact_name, email, phone, address,
              city, state, zip, zip_codes_served, services_offered, partner_type,
              status, notes, NULL::text AS entity_type, NULL::text AS tax_id_last4,
              NULL::text AS bank_name, NULL::text AS bank_account_last4,
              NULL::text AS bank_routing_last4, NULL::text AS service_states,
              NULL::text AS policies_accepted_at, '{}'::jsonb AS wizard_steps,
              1 AS current_step, NULL::text AS submitted_at, NULL::text AS reviewed_by,
              NULL::text AS reviewed_at, NULL::uuid AS activated_tenant_id,
              created_at::text AS created_at
         FROM public.grooming_partner_applications
        WHERE id = $1::uuid AND tenant_id = $2 LIMIT 1`,
      [id, tenant],
    ),
  )
  return rows[0] || null
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminApi()
  if (gate) return gate
  const { id } = await params
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid application id." }, { status: 400 })
  const tenant = resolveTenantId(req)
  try {
    const application = await loadApp(tenant, id)
    if (!application) return NextResponse.json({ error: "Application not found." }, { status: 404 })
    const documents = await listPartnerDocumentsSoft("groomer", id)
    const withUrls = await Promise.all(
      documents.map(async (d) => ({ ...d, downloadUrl: await signedPartnerDocumentUrl(d.id).catch(() => null) })),
    )
    return NextResponse.json({ application, documents: withUrls })
  } catch (e) {
    console.error("[admin/partners/grooming/[id] GET]", e)
    return NextResponse.json({ error: "Failed to load the application." }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminApi()
  if (gate) return gate
  const { id } = await params
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid application id." }, { status: 400 })
  const tenant = resolveTenantId(req)
  const b = await req.json().catch(() => null)
  const action = typeof b?.action === "string" ? b.action : ""
  if (!action) return NextResponse.json({ error: "action is required." }, { status: 400 })
  const actor = await telemedActor()

  try {
    const app = (await loadApp(tenant, id)) as unknown as GroomerApplication | null
    if (!app) return NextResponse.json({ error: "Application not found." }, { status: 404 })

    if (action === "begin_review") {
      if (app.status !== "submitted") {
        return NextResponse.json({ error: `Cannot begin review from status "${app.status}".` }, { status: 422 })
      }
      await pgQueryStrict(
        `UPDATE public.grooming_partner_applications SET status='in_review', reviewed_by=$2, reviewed_at=now() WHERE id=$1::uuid`,
        [id, actor],
      )
      return NextResponse.json({ ok: true, status: "in_review" })
    }

    if (action === "reject") {
      const reason = typeof b?.reason === "string" ? b.reason.trim().slice(0, 500) : ""
      await pgQueryStrict(
        `UPDATE public.grooming_partner_applications
            SET status='rejected', reviewed_by=$2, reviewed_at=now(),
                notes = trim(both E'\n' from coalesce(notes,'') || $3)
          WHERE id=$1::uuid`,
        [id, actor, reason ? `\nRejected: ${reason}` : "\nRejected."],
      )
      return NextResponse.json({ ok: true, status: "rejected" })
    }

    if (action === "activate") {
      if (app.status !== "submitted" && app.status !== "in_review") {
        return NextResponse.json(
          { error: `Cannot activate from status "${app.status}" — begin review first.` },
          { status: 422 },
        )
      }
      const result = await activateGroomer(app, actor)
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })
      const { ok: _activated, ...activation } = result
      return NextResponse.json({ ok: true, ...activation })
    }

    return NextResponse.json({ error: `Unknown action "${action}".` }, { status: 400 })
  } catch (e) {
    console.error("[admin/partners/grooming/[id] POST]", e)
    return NextResponse.json({ error: "Action failed. Please try again." }, { status: 500 })
  }
}
