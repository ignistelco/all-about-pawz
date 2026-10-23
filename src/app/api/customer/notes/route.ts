import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg } from "@/lib/crm/enterprise"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ===========================================================================
// GET /api/customer/notes — the notes the salon marked for the customer.
// Staff file notes in the CRM with note_type 'customer_visible' (the
// "Customer Note" type in the profile's note composer); until this read
// existed (audit §1.18.2) that type was a promise nothing kept — no
// customer-side surface ever read it. Only the session customer's own
// customer_visible rows are returned; internal notes never leave the CRM.
// ===========================================================================

async function sessionUser() {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  if (payload) return sessionFromPayload(payload)
  return null
}

export async function GET() {
  try {
    const user = await sessionUser()
    if (!user?.email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    const crm = await getCustomerByEmail(user.email)
    if (!crm) return NextResponse.json({ notes: [] })

    const notes = await withPg(async (client) => {
      const r = await client.query(
        `SELECT n.id::text AS id, n.body, n.is_pinned,
                n.created_at::text AS created_at,
                p.name AS pet_name
           FROM public.crm_notes n
           LEFT JOIN public.crm_pets p ON p.id = n.pet_id
          WHERE n.tenant_id = $2
            AND n.customer_id = $1::uuid
            AND n.note_type = 'customer_visible'
          ORDER BY n.is_pinned DESC, n.created_at DESC
          LIMIT 100`,
        [crm.id, crm.tenantId],
      )
      return r.rows.map((row: any) => ({
        id: row.id,
        body: row.body,
        pinned: Boolean(row.is_pinned),
        petName: row.pet_name ?? null,
        createdAt: row.created_at,
      }))
    })

    return NextResponse.json({ notes })
  } catch (e) {
    console.error("[customer/notes]", e)
    return NextResponse.json({ error: "Could not load your notes." }, { status: 500 })
  }
}
