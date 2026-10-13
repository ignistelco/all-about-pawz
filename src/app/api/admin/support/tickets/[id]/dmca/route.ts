import { NextRequest, NextResponse } from "next/server"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { withPg } from "@/lib/crm/enterprise"
import { getTicketById, logTicketEvent } from "@/lib/support/tickets"
import { resolveActingStaff } from "@/lib/support/actor"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/admin/support/tickets/[id]/dmca — advance the DMCA
// sub-workflow on a dmca_details row (needs_info → under_review →
// actioned_takedown → uploader_notified → counter_notice_window →
// restored / closed). Enforcement itself (unpublishing a listing) stays
// with the existing moderation/Trust & Safety paths — this endpoint
// records the workflow state and its dated stamps on the case file, and
// resolves the target seller/listing during review. If a takedown
// becomes a seller violation, staff open the governance case in the
// Trust Center; this ticket remains the communication record.

const WORKFLOW = [
  "needs_info", "under_review", "actioned_takedown", "rejected_no_action",
  "uploader_notified", "counter_notice_window", "restored", "closed_no_restore", "closed",
]

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("support", "write")
  if (gate) return gate
  const { id } = await ctx.params
  const payload = await req.json().catch(() => null)
  if (!payload) return NextResponse.json({ ok: false, error: "Invalid body" }, { status: 400 })
  const staff = await resolveActingStaff()

  const out = await withPg(async (c) => {
    const tenant = resolveTenantId(req)
    const ticket = await getTicketById(c, tenant, id)
    if (!ticket) return NextResponse.json({ ok: false, error: "Ticket not found" }, { status: 404 })
    const cur = await c.query(`SELECT * FROM public.dmca_details WHERE ticket_id = $1::uuid`, [ticket.id])
    if (cur.rows.length === 0) {
      return NextResponse.json({ ok: false, error: "Ticket has no DMCA details" }, { status: 404 })
    }
    const d = cur.rows[0] as any

    const sets: string[] = ["updated_at = now()"]
    const args: any[] = [ticket.id]
    if (payload.workflowStatus !== undefined) {
      if (!WORKFLOW.includes(payload.workflowStatus)) {
        return NextResponse.json({ ok: false, error: `Unknown workflow status "${payload.workflowStatus}"` }, { status: 400 })
      }
      args.push(payload.workflowStatus); sets.push(`workflow_status = $${args.length}`)
      if (payload.workflowStatus !== "under_review" && payload.workflowStatus !== "needs_info") {
        sets.push("reviewed_at = COALESCE(reviewed_at, now())")
      }
      if (payload.workflowStatus === "actioned_takedown") sets.push("actioned_at = now()")
      if (payload.workflowStatus === "uploader_notified") sets.push("uploader_notified_at = now()")
      if (payload.workflowStatus === "restored") sets.push("restored_at = now()")
      if (payload.workflowStatus === "counter_notice_window" && payload.counterNoticeDueAt) {
        args.push(payload.counterNoticeDueAt); sets.push(`counter_notice_due_at = $${args.length}::timestamptz`)
      }
    }
    if (payload.targetSellerId !== undefined) {
      if (payload.targetSellerId === null) sets.push("target_seller_id = NULL")
      else { args.push(payload.targetSellerId); sets.push(`target_seller_id = $${args.length}::uuid`) }
    }
    if (payload.targetListingRef !== undefined) {
      args.push(payload.targetListingRef || null); sets.push(`target_listing_ref = $${args.length}`)
    }

    await c.query(`UPDATE public.dmca_details SET ${sets.join(", ")} WHERE ticket_id = $1::uuid`, args)
    await logTicketEvent(c, tenant, ticket.id, {
      type: "dmca_updated", actorStaffId: staff?.staffId ?? null, actorLabel: staff?.name ?? null,
      detail: {
        from: d.workflow_status, to: payload.workflowStatus ?? d.workflow_status,
        targetSellerId: payload.targetSellerId ?? d.target_seller_id,
        targetListingRef: payload.targetListingRef ?? d.target_listing_ref,
      },
    }).catch(() => {})

    const after = await c.query(`SELECT * FROM public.dmca_details WHERE ticket_id = $1::uuid`, [ticket.id])
    return NextResponse.json({ ok: true, dmca: after.rows[0] })
  })
  return out ?? NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 500 })
}
