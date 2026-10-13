import { NextResponse } from "next/server"
import { getCurrentUser } from "@/lib/auth/server"
import { supabaseConfig, supabaseReady } from "@/lib/repo"
import { TENANT_ID } from "@/lib/crm/enterprise"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/account — the signed-in storefront customer's OWN data for the
// /account page: their shop customer record, their dogs, their bookings,
// and their payment history. Identity comes ONLY from the server-side
// Supabase session (the @supabase/ssr cookie the browser client writes) —
// never from a client-supplied email or id. Every query below is scoped
// to the resolved customer on the server; the browser never receives
// anyone else's rows.
//
// This replaces the page's old pattern of fetching the FULL /api/cms
// lists (customers, dogs, bookings) and filtering by email in the
// browser, which shipped the entire customer list to every signed-in
// customer. (The old payments fetch, /api/cms/payments, never existed
// as a resource at all — payment history is now sourced for real from
// commerce_payments through the customer's CRM identity, the same
// unification the customer portal's Receipts page uses.)
//
// Shop record resolution: customers."userId" = auth user id first (the
// link /api/auth/session uses), then the session email — both values
// come from the validated session, never from the request.
// ============================================================================

async function sb<T = any>(path: string): Promise<T> {
  const { url, key } = supabaseConfig
  if (!url || !key) throw new Error("Supabase is not configured.")
  const res = await fetch(`${url}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    cache: "no-store",
  })
  if (!res.ok) {
    const t = await res.text().catch(() => res.statusText)
    throw new Error(`Supabase ${res.status}: ${t}`)
  }
  return (await res.json()) as T
}

/** Escape a literal email for a PostgREST ilike pattern. */
function ilikeLiteral(email: string): string {
  return encodeURIComponent(email.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_"))
}

const CUSTOMER_COLS = "id,firstName,lastName,email,stripeCustomerId"
const DOG_COLS = "id,customerId,name,breedName,weightLbs,sex,birthDate,color,markings,photoUrl"
const BOOKING_COLS = "id,customerId,dogName,service,date,time,status,servicePrice"

type PaymentRow = {
  id: string
  amount: string
  type: string
  status: string
  createdAt: string
}

export async function GET() {
  try {
    if (!supabaseReady) {
      return NextResponse.json({ error: "Accounts are not configured." }, { status: 503 })
    }
    const user = await getCurrentUser().catch(() => null)
    if (!user) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    }

    // --- Resolve THIS session's shop customer record (server-side only) ---
    let customer: any = null
    const byUserId = await sb<any[]>(
      `customers?userId=eq.${encodeURIComponent(user.id)}&select=${CUSTOMER_COLS}&limit=1`,
    )
    customer = byUserId?.[0] ?? null
    if (!customer && user.email) {
      const byEmail = await sb<any[]>(
        `customers?email=ilike.${ilikeLiteral(user.email)}&select=${CUSTOMER_COLS}&limit=1`,
      )
      customer = byEmail?.[0] ?? null
    }
    if (!customer) {
      return NextResponse.json(
        { error: "No customer record found for this account." },
        { status: 404 },
      )
    }

    const cid = encodeURIComponent(customer.id)
    const [dogs, bookings] = await Promise.all([
      sb<any[]>(`dogs?customerId=eq.${cid}&select=${DOG_COLS}&order=createdAt.desc`),
      sb<any[]>(`bookings?customerId=eq.${cid}&select=${BOOKING_COLS}&order=createdAt.desc`),
    ])

    // --- Payment history: commerce_payments via the CRM identity that
    // shares this customer's email (the receipts unification). Scoped to
    // the master tenant; only this person's CRM records are consulted.
    let payments: PaymentRow[] = []
    if (user.email || customer.email) {
      const email = (user.email || customer.email) as string
      const tenant = TENANT_ID()
      const crmRows = await sb<any[]>(
        `crm_customers?tenant_id=eq.${tenant}&email=ilike.${ilikeLiteral(email)}&select=id`,
      ).catch(() => [])
      const crmIds = (crmRows || []).map((r) => r.id).filter(Boolean)
      if (crmIds.length > 0) {
        const inList = crmIds.map((id) => encodeURIComponent(id)).join(",")
        const raw = await sb<any[]>(
          `commerce_payments?tenant_id=eq.${tenant}&customer_id=in.(${inList})` +
            `&select=id,amount,status,created_at,payment_method_id&order=created_at.desc`,
        ).catch(() => [])
        const methodIds = [...new Set((raw || []).map((p) => p.payment_method_id).filter(Boolean))]
        const methodNames = new Map<string, string>()
        if (methodIds.length > 0) {
          const methods = await sb<any[]>(
            `commerce_payment_methods?id=in.(${methodIds.map((id) => encodeURIComponent(id)).join(",")})&select=id,name`,
          ).catch(() => [])
          for (const m of methods || []) methodNames.set(m.id, m.name)
        }
        payments = (raw || []).map((p) => ({
          id: p.id,
          amount: `$${Number(p.amount || 0).toFixed(2)}`,
          type: methodNames.get(p.payment_method_id) || "Card",
          // The page's vocabulary: a completed processor payment is "paid".
          status: p.status === "succeeded" ? "paid" : p.status,
          createdAt: p.created_at,
        }))
      }
    }

    return NextResponse.json(
      { customer, dogs: dogs || [], bookings: bookings || [], payments },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (e: any) {
    console.error("[GET /api/account]", e)
    return NextResponse.json({ error: e.message || "Failed to load account" }, { status: 500 })
  }
}
