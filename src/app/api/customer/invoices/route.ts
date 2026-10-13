import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg } from "@/lib/crm/enterprise"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/customer/invoices — the signed-in customer's invoices from the
// canonical public.invoices table (the same rows the admin billing screens
// and the CRM profile read). Identity: pawz_session cookie → email →
// crm_customers; invoices link by "customerId" = crm_customers.id.
// Money columns are TEXT on this table ("120.00") — parsed here, never
// reformatted from invented values. Read-only: online invoice payment is
// not a wired customer path (processor decision pending); payments made
// in the salon appear under Receipts.
// ============================================================================

async function sessionUser() {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  if (payload) return sessionFromPayload(payload)
  return null
}

function money(v: unknown): number {
  const n = parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, ""))
  return Number.isFinite(n) ? n : 0
}

export async function GET() {
  try {
    const user = await sessionUser()
    if (!user?.email) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    }
    const crm = await getCustomerByEmail(user.email)
    if (!crm) {
      return NextResponse.json({ invoices: [], totalBalance: 0 })
    }

    const out = await withPg(async (client) => {
      const r = await client.query(
        `SELECT id, number, status, total, "balanceDue", amount_paid,
                "dueDate"::text AS due_date, "sentAt"::text AS sent_at,
                "paidAt"::text AS paid_at, "createdAt"::text AS created_at
           FROM public.invoices
          WHERE "customerId" = $1 AND tenant_id = $2
          ORDER BY "createdAt" DESC
          LIMIT 200`,
        [crm.id, crm.tenantId],
      )
      const invoices = r.rows.map((row: any) => ({
        id: row.id,
        number: row.number,
        status: row.status,
        total: money(row.total),
        balanceDue: money(row.balanceDue),
        amountPaid: row.amount_paid != null ? Number(row.amount_paid) : null,
        dueDate: row.due_date,
        sentAt: row.sent_at,
        paidAt: row.paid_at,
        issuedAt: row.created_at,
      }))
      const totalBalance = invoices.reduce((acc: number, i: any) => acc + (i.balanceDue || 0), 0)
      return NextResponse.json({ invoices, totalBalance })
    })
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
  } catch (e: any) {
    console.error("[GET /api/customer/invoices]", e)
    return NextResponse.json({ error: e.message || "Failed to load invoices" }, { status: 500 })
  }
}
