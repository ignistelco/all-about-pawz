import { NextRequest, NextResponse } from "next/server"
import { pgQueryStrict } from "@/lib/pg"
import { resolveTenantId } from "@/lib/admin-api"

// GET /api/admin/leads — list CRM leads (partner applications feed the pipeline).
// ?status=new|contacted|qualified|converted|closed  ?source=partner_grooming|...

export const dynamic = "force-dynamic"

const STATUSES = new Set(["new", "contacted", "qualified", "converted", "closed"])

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

// PATCH /api/admin/leads — update lead status / follow-up.
// Body: { id, status?, next_follow_up_at?, notes? }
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
