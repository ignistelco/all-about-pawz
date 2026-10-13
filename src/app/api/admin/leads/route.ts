import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { resolveTenantId } from "@/lib/admin-api"

// GET /api/admin/leads — list CRM leads (partner applications feed the pipeline).
// ?status=new|contacted|qualified|booking_pending|booked|converted|lost|no_response
// ?source=partner_grooming|...

export const dynamic = "force-dynamic"

// Real crm_leads.status CHECK vocabulary. ('closed' was here before and is
// NOT a stored status — saving it could only fail.)
const STATUSES = new Set(["new", "contacted", "qualified", "booking_pending", "booked", "converted", "lost", "no_response"])
// B.1.16 booking outcomes — crm_leads.booking_outcome CHECK vocabulary.
const BOOKING_OUTCOMES = new Set(["booked", "pending", "cancelled", "lost", "no_response"])
// B.1.17 lost reasons — crm_leads.lost_reason CHECK vocabulary (snake_case
// keys of the crm_lost_reasons config rows seeded for the tenant).
const LOST_REASONS = new Set(["price", "schedule", "location", "no_availability", "found_another_groomer", "other"])

export async function GET(req: NextRequest) {
  const tenantId = await resolveTenantId(req)
  const { searchParams } = new URL(req.url)
  const status = searchParams.get("status") || ""
  const source = searchParams.get("source") || ""
  const q = searchParams.get("q") || ""

  const conds: string[] = ["tenant_id = $1"]
  const params: unknown[] = [tenantId]
  let i = 2

  if (status && STATUSES.has(status)) {
    conds.push(`status = $${i++}`)
    params.push(status)
  }
  if (source) {
    conds.push(`lead_source = $${i++}`)
    params.push(source)
  }
  if (q) {
    conds.push(`(contact_name ilike $${i} or email ilike $${i} or coalesce(notes,'') ilike $${i})`)
    params.push(`%${q}%`)
    i++
  }

  try {
    const rows = await pgQueryStrict(
      `select id, contact_name, email, phone, lead_source, lead_type, status,
              booking_outcome, lost_reason,
              lead_source_id, lead_owner_id,
              first_contact_at, last_activity_at, conversion_date,
              notes, next_follow_up_at, created_at, updated_at
       from crm_leads
       where ${conds.join(" and ")}
       order by created_at desc
       limit 200`,
      params,
    )

    // Status counts for the filter tabs
    const counts = await pgQueryStrict<{ status: string; n: string }>(
      `select status, count(*)::text as n from crm_leads
       where tenant_id = $1 group by status`,
      [tenantId],
    )

    return NextResponse.json({ ok: true, leads: rows, counts })
  } catch (e) {
    const code = (e as { code?: string } | null)?.code
    const msg = e instanceof Error ? e.message : String(e)
    if (code === "42P01" || /relation .* does not exist/i.test(msg)) {
      return NextResponse.json({ ok: true, leads: [], counts: [], missing: true })
    }
    console.error("[admin/leads]", e)
    return NextResponse.json({ error: "Could not load leads." }, { status: 500 })
  }
}

// PATCH /api/admin/leads — update lead status / follow-up / outcome.
// Body: { id, status?, next_follow_up_at?, notes?, booking_outcome?, lost_reason? }
// booking_outcome is the B.1.16 store on the lead; when it is 'lost' the
// B.1.17 lost_reason (CHECK vocabulary) is stored with it, and moving away
// from 'lost' clears the reason.
export async function PATCH(req: NextRequest) {
  const tenantId = await resolveTenantId(req)
  const b = await req.json().catch(() => null)
  const id = typeof b?.id === "string" ? b.id : ""
  if (!id) return NextResponse.json({ error: "Lead id required." }, { status: 400 })

  const sets: string[] = ["updated_at = now()"]
  const params: unknown[] = [tenantId, id]
  let i = 3

  if (b.status && STATUSES.has(String(b.status))) {
    sets.push(`status = $${i++}`)
    params.push(String(b.status))
  }
  if (typeof b.next_follow_up_at === "string" && b.next_follow_up_at) {
    sets.push(`next_follow_up_at = $${i++}`)
    params.push(b.next_follow_up_at)
  }
  if (typeof b.notes === "string") {
    sets.push(`notes = $${i++}`)
    params.push(b.notes.slice(0, 2000))
  }
  if (b.booking_outcome !== undefined) {
    if (b.booking_outcome !== null && !BOOKING_OUTCOMES.has(String(b.booking_outcome))) {
      return NextResponse.json({ error: "Invalid booking outcome." }, { status: 400 })
    }
    sets.push(`booking_outcome = $${i++}`)
    params.push(b.booking_outcome === null ? null : String(b.booking_outcome))
    if (b.booking_outcome !== "lost") {
      // Leaving 'lost' clears the reason unless one is explicitly sent.
      if (b.lost_reason === undefined) {
        sets.push(`lost_reason = $${i++}`)
        params.push(null)
      }
    }
  }
  if (b.lost_reason !== undefined) {
    if (b.lost_reason !== null && !LOST_REASONS.has(String(b.lost_reason))) {
      return NextResponse.json({ error: "Invalid lost reason." }, { status: 400 })
    }
    sets.push(`lost_reason = $${i++}`)
    params.push(b.lost_reason === null ? null : String(b.lost_reason))
  }

  try {
    const rows = await pgQueryStrict<{ id: string }>(
      `update crm_leads set ${sets.join(", ")}
       where tenant_id = $1 and id = $2
       returning id`,
      params,
    )
    if (!rows.length) return NextResponse.json({ error: "Lead not found." }, { status: 404 })
    return NextResponse.json({ ok: true, id: rows[0].id })
  } catch (e) {
    console.error("[admin/leads PATCH]", e)
    return NextResponse.json({ error: "Could not update lead." }, { status: 500 })
  }
}
