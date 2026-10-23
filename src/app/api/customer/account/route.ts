import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  sessionFromPayload,
  getSupabaseAdmin,
  requestHost,
  sessionCookieOptions,
  signSession,
} from "@/lib/pawz-auth"
import {
  getCustomerByEmail,
  ensureCustomerAccount,
  updateCustomerProfile,
  updateCustomerAccount,
} from "@/lib/enterprise/customer"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/account — the signed-in customer's profile + commerce account.
//   GET    → { profile: CrmCustomer, account: CustomerAccount }
//   PATCH  → updates first_name/last_name/phone on crm_customers +
//            tax_exempt/tax_exemption_number on commerce_customer_accounts
//   PATCH { email } → the sign-in email change (§6.3.6 / §6.17.4.4):
//            Supabase Auth is the identity (admin updateUserById with
//            email_confirm, the onboarding pattern), crm_customers.email
//            follows it (every customer surface joins on that address),
//            and the session cookie is re-signed with the new email so
//            the customer is never stranded on a stale identity.
// Auth: pawz_session cookie (same pattern as /api/customer/orders).
// ============================================================================

async function sessionUser() {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  if (payload) return sessionFromPayload(payload)
  return null
}

export async function GET() {
  try {
    const user = await sessionUser()
    if (!user?.email) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    }

    const crm = await getCustomerByEmail(user.email)
    if (!crm) {
      return NextResponse.json({ error: "No customer profile found for this account." }, { status: 404 })
    }
    const account = await ensureCustomerAccount(crm.id)
    return NextResponse.json({ profile: crm, account })
  } catch (e: any) {
    console.error("[GET /api/customer/account]", e)
    return NextResponse.json({ error: e.message || "Failed to load account" }, { status: 500 })
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await sessionUser()
    if (!user?.email) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    }
    const body = await req.json().catch(() => ({}))
    const crm = await getCustomerByEmail(user.email)
    if (!crm) {
      return NextResponse.json({ error: "No customer profile found for this account." }, { status: 404 })
    }

    // ---- Sign-in email change (§6.3.6 / §6.17.4.4) --------------------
    let effectiveEmail = user.email
    let emailChanged = false
    if (typeof body.email === "string" && body.email.trim().toLowerCase() !== user.email.toLowerCase()) {
      const newEmail = body.email.trim().toLowerCase()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail)) {
        return NextResponse.json({ error: "That email address doesn't look right." }, { status: 400 })
      }
      const conflict = await getCustomerByEmail(newEmail)
      if (conflict && String(conflict.id) !== String(crm.id)) {
        return NextResponse.json(
          { error: "That email already belongs to another account." },
          { status: 409 },
        )
      }
      const admin = getSupabaseAdmin()
      if (!admin || !user.authUserId) {
        return NextResponse.json(
          { error: "Email changes are unavailable right now — please contact us." },
          { status: 503 },
        )
      }
      const { error: authError } = await admin.auth.admin.updateUserById(user.authUserId, {
        email: newEmail,
        email_confirm: true,
      })
      if (authError) {
        return NextResponse.json(
          { error: `That email couldn't be set: ${authError.message}` },
          { status: 409 },
        )
      }
      await updateCustomerProfile(crm.id, { email: newEmail })
      effectiveEmail = newEmail
      emailChanged = true
      // Re-sign the session with the new identity email (the switch
      // route's pattern) so every email-keyed surface keeps working.
      const cookieStore = await cookies()
      cookieStore.set(
        SESSION_COOKIE_NAME,
        signSession({ ...user, email: newEmail }),
        sessionCookieOptions(requestHost(req as any)),
      )
    }

    // Profile fields (crm_customers)
    if (
      body.firstName !== undefined ||
      body.lastName !== undefined ||
      body.phone !== undefined ||
      body.mobilePhone !== undefined ||
      body.dateOfBirth !== undefined ||
      body.preferredLanguage !== undefined
    ) {
      // §6.17.4.2 / §6.17.4.7 — date of birth + preferred language:
      // the columns exist on crm_customers but no surface wrote them
      // (census fix 2026-10-23). DOB must arrive as YYYY-MM-DD.
      let dateOfBirth: string | undefined
      if (typeof body.dateOfBirth === "string" && body.dateOfBirth.trim()) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(body.dateOfBirth.trim())) {
          return NextResponse.json({ error: "Date of birth must be YYYY-MM-DD." }, { status: 400 })
        }
        dateOfBirth = body.dateOfBirth.trim()
      }
      await updateCustomerProfile(crm.id, {
        firstName: body.firstName,
        lastName: body.lastName,
        phone: body.phone,
        mobilePhone: body.mobilePhone,
        dateOfBirth,
        preferredLanguage:
          typeof body.preferredLanguage === "string" ? body.preferredLanguage.trim() || undefined : undefined,
      })
    }
    // Account fields (commerce_customer_accounts)
    if (body.taxExempt !== undefined || body.taxExemptionNumber !== undefined || body.creditLimit !== undefined) {
      await ensureCustomerAccount(crm.id)
      await updateCustomerAccount(crm.id, {
        taxExempt: body.taxExempt,
        taxExemptionNumber: body.taxExemptionNumber,
        creditLimit: body.creditLimit,
      })
    }

    // Re-fetch + return the updated state.
    const refreshed = await getCustomerByEmail(effectiveEmail)
    const account = await ensureCustomerAccount(crm.id)
    return NextResponse.json({ profile: refreshed, account, ...(emailChanged ? { emailChanged: true } : {}) })
  } catch (e: any) {
    console.error("[PATCH /api/customer/account]", e)
    return NextResponse.json({ error: e.message || "Failed to update account" }, { status: 500 })
  }
}
