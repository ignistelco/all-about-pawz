import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg } from "@/lib/crm/enterprise"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/customer/invoices — the signed-in customer's invoices from the
// single invoice record, public.acct_ar_invoices (the same rows the admin
// billing screens and the CRM profile read). Identity: pawz_session
// cookie → email → crm_customers; invoices link by source_customer_id =
// crm_customers.id, or through the AR customer whose
// external_customer_id is that id. Balance is derived (total − paid −
// credited − deposit); the acct_document_status enum is translated to
// the labels this page renders (open invoices read UNPAID here).
// Read-only: online invoice payment is not a wired customer path
// (processor decision pending); payments made in the salon appear under
// Receipts.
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
        `SELECT id::text AS id, invoice_number AS number,
                CASE status WHEN 'paid' THEN 'PAID' WHEN 'partially_paid' THEN 'PARTIAL'
                            WHEN 'void' THEN 'VOID' WHEN 'cancelled' THEN 'CANCELLED'
                            WHEN 'draft' THEN 'DRAFT' ELSE 'UNPAID' END AS status,
                total::text AS total,
                (total - amount_paid - amount_credited - deposit_paid)::text AS "balanceDue",
                amount_paid,
                due_date::text AS due_date, sent_at::text AS sent_at,
                paid_at::text AS paid_at, created_at::text AS created_at
           FROM public.acct_ar_invoices
          WHERE tenant_id = $2
            AND (source_customer_id = $1
                 OR customer_id IN (SELECT id FROM public.acct_customers
                                     WHERE tenant_id = $2 AND external_customer_id = $1))
          ORDER BY created_at DESC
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
