import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { SESSION_COOKIE_NAME, verifySessionToken, sessionFromPayload } from "@/lib/pawz-auth"
import { getCustomerByEmail } from "@/lib/enterprise/customer"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/customer/preferences — the customer's own preference record.
//
//   GET   → communication opt-ins (crm_customers columns — the same flags
//           the reminder engine reads), booking preferences
//           (crm_customer_preferences: preferred groomer, days, time
//           window, shampoo, cut style, special handling notes,
//           preferred payment method), and the active groomer list for
//           the preferred-groomer picker.
//   PATCH → writes exactly those stores. Nothing here is cosmetic: the
//           toggles land on the customer record, the booking preferences
//           upsert the preferences row (PK customer_id).
//
// Auth: pawz_session cookie → email → crm_customers (the account pattern).
// ============================================================================

async function sessionUser() {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  if (payload) return sessionFromPayload(payload)
  return null
}

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]

export async function GET(req: NextRequest) {
  try {
    const user = await sessionUser()
    if (!user?.email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    const crm = await getCustomerByEmail(user.email)
    if (!crm) return NextResponse.json({ error: "No customer profile found for this account." }, { status: 404 })

    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req)
      const flags = await client.query(
        `SELECT marketing_email_opt_in, marketing_sms_opt_in,
                transactional_email_opt_in, transactional_sms_opt_in,
                preferred_groomer_id::text AS preferred_groomer_id
           FROM public.crm_customers WHERE id = $1::uuid`,
        [crm.id],
      )
      const prefs = await client.query(
        `SELECT preferred_days, preferred_time_start::text AS preferred_time_start,
                preferred_time_end::text AS preferred_time_end,
                preferred_shampoo, preferred_cut_style, special_handling_notes,
                preferred_payment_method,
                preferred_groomer_id::text AS preferred_groomer_id
           FROM public.crm_customer_preferences WHERE customer_id = $1::uuid`,
        [crm.id],
      )
      const groomers = await client.query(
        `SELECT id::text AS id, display_name
           FROM public.crm_staff
          WHERE tenant_id = $1 AND is_groomer = true AND is_active = true
          ORDER BY display_name ASC`,
        [tenant],
      )
      const f = flags.rows[0] || {}
      const p = prefs.rows[0] || {}
      return NextResponse.json({
        comms: {
          transactionalEmail: f.transactional_email_opt_in !== false,
          transactionalSms: f.transactional_sms_opt_in === true,
          marketingEmail: f.marketing_email_opt_in === true,
          marketingSms: f.marketing_sms_opt_in === true,
        },
        booking: {
          preferredGroomerId: p.preferred_groomer_id || f.preferred_groomer_id || null,
          preferredDays: Array.isArray(p.preferred_days) ? p.preferred_days : [],
          preferredTimeStart: p.preferred_time_start ? String(p.preferred_time_start).slice(0, 5) : "",
          preferredTimeEnd: p.preferred_time_end ? String(p.preferred_time_end).slice(0, 5) : "",
          preferredShampoo: p.preferred_shampoo || "",
          preferredCutStyle: p.preferred_cut_style || "",
          specialHandling: p.special_handling_notes || "",
          preferredPaymentMethod: p.preferred_payment_method || "",
        },
        groomers: groomers.rows.map((g: any) => ({ id: g.id, name: g.display_name })),
      })
    })
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
  } catch (e: any) {
    console.error("[GET /api/customer/preferences]", e)
    return NextResponse.json({ error: e.message || "Failed to load preferences" }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await sessionUser()
    if (!user?.email) return NextResponse.json({ error: "Sign in required." }, { status: 401 })
    const crm = await getCustomerByEmail(user.email)
    if (!crm) return NextResponse.json({ error: "No customer profile found for this account." }, { status: 404 })
    const body = await req.json().catch(() => ({}))

    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req)

      if (body.comms && typeof body.comms === "object") {
        const c = body.comms
        await client.query(
          `UPDATE public.crm_customers SET
             transactional_email_opt_in = COALESCE($2, transactional_email_opt_in),
             transactional_sms_opt_in = COALESCE($3, transactional_sms_opt_in),
             marketing_email_opt_in = COALESCE($4, marketing_email_opt_in),
             marketing_sms_opt_in = COALESCE($5, marketing_sms_opt_in),
             updated_at = now()
           WHERE id = $1::uuid`,
          [
            crm.id,
            typeof c.transactionalEmail === "boolean" ? c.transactionalEmail : null,
            typeof c.transactionalSms === "boolean" ? c.transactionalSms : null,
            typeof c.marketingEmail === "boolean" ? c.marketingEmail : null,
            typeof c.marketingSms === "boolean" ? c.marketingSms : null,
          ],
        )
        // §6.17.1.4: the flags are a preference; the suppression store
        // is the ENFORCEMENT the mailer checks before a marketing send.
        // Turning a marketing channel off writes the suppression,
        // turning it back on lifts it — same client, same transaction
        // scope as the flag write above.
        if (typeof c.marketingEmail === "boolean") {
          if (c.marketingEmail === false) {
            await client.query(
              `INSERT INTO public.marketing_suppressions (tenant_id, contact, channel, source)
               VALUES ($1, $2, 'email', 'customer_preferences')
               ON CONFLICT (tenant_id, contact, channel) DO UPDATE SET source = EXCLUDED.source, created_at = now()`,
              [tenant, user.email.toLowerCase()],
            )
          } else {
            await client.query(
              `DELETE FROM public.marketing_suppressions WHERE tenant_id = $1 AND contact = $2 AND channel = 'email'`,
              [tenant, user.email.toLowerCase()],
            )
          }
        }
        if (typeof c.marketingSms === "boolean") {
          const phone = String((crm as any).mobile_phone || (crm as any).phone || "")
          if (phone) {
            if (c.marketingSms === false) {
              await client.query(
                `INSERT INTO public.marketing_suppressions (tenant_id, contact, channel, source)
                 VALUES ($1, $2, 'sms', 'customer_preferences')
                 ON CONFLICT (tenant_id, contact, channel) DO UPDATE SET source = EXCLUDED.source, created_at = now()`,
                [tenant, phone.toLowerCase()],
              )
            } else {
              await client.query(
                `DELETE FROM public.marketing_suppressions WHERE tenant_id = $1 AND contact = $2 AND channel = 'sms'`,
                [tenant, phone.toLowerCase()],
              )
            }
          }
        }
      }

      if (body.booking && typeof body.booking === "object") {
        const b = body.booking
        // Merge with the stored row: fields absent from the payload keep
        // their stored values (a partial save never erases a preference);
        // fields present — including an explicit empty — are written.
        const existing = await client.query(
          `SELECT preferred_days, preferred_time_start::text AS ts, preferred_time_end::text AS te,
                  preferred_shampoo, preferred_cut_style, special_handling_notes,
                  preferred_payment_method, preferred_groomer_id::text AS groomer
             FROM public.crm_customer_preferences WHERE customer_id = $1::uuid`,
          [crm.id],
        )
        const ex = existing.rows[0] || {}
        const days = Array.isArray(b.preferredDays)
          ? b.preferredDays.map((d: any) => String(d).toLowerCase()).filter((d: string) => DAYS.includes(d))
          : (Array.isArray(ex.preferred_days) ? ex.preferred_days : null)
        let groomerId: string | null = ex.groomer || null
        if (b.preferredGroomerId !== undefined) {
          groomerId = null
          if (b.preferredGroomerId) {
            const g = await client.query(
              `SELECT id::text AS id FROM public.crm_staff
                WHERE tenant_id = $1 AND id = $2::uuid AND is_groomer = true AND is_active = true`,
              [tenant, String(b.preferredGroomerId)],
            )
            if (g.rows.length === 0) {
              return NextResponse.json({ error: "That groomer is not available" }, { status: 400 })
            }
            groomerId = g.rows[0].id
          }
        }
        const timeStart = b.preferredTimeStart !== undefined
          ? (/^\d{2}:\d{2}$/.test(String(b.preferredTimeStart || "")) ? String(b.preferredTimeStart) : null)
          : (ex.ts ? String(ex.ts).slice(0, 5) : null)
        const timeEnd = b.preferredTimeEnd !== undefined
          ? (/^\d{2}:\d{2}$/.test(String(b.preferredTimeEnd || "")) ? String(b.preferredTimeEnd) : null)
          : (ex.te ? String(ex.te).slice(0, 5) : null)
        const shampoo = b.preferredShampoo !== undefined
          ? (String(b.preferredShampoo || "").slice(0, 200) || null)
          : (ex.preferred_shampoo || null)
        const cutStyle = b.preferredCutStyle !== undefined
          ? (String(b.preferredCutStyle || "").slice(0, 200) || null)
          : (ex.preferred_cut_style || null)
        const specialHandling = b.specialHandling !== undefined
          ? (String(b.specialHandling || "").slice(0, 500) || null)
          : (ex.special_handling_notes || null)
        const paymentMethod = b.preferredPaymentMethod !== undefined
          ? (String(b.preferredPaymentMethod || "").slice(0, 50) || null)
          : (ex.preferred_payment_method || null)

        await client.query(
          `INSERT INTO public.crm_customer_preferences
             (customer_id, tenant_id, preferred_days, preferred_time_start, preferred_time_end,
              preferred_shampoo, preferred_cut_style, special_handling_notes,
              preferred_payment_method, preferred_groomer_id, updated_at)
           VALUES ($1::uuid, $2, $3, $4::time, $5::time, $6, $7, $8, $9, $10::uuid, now())
           ON CONFLICT (customer_id) DO UPDATE SET
             preferred_days = EXCLUDED.preferred_days,
             preferred_time_start = EXCLUDED.preferred_time_start,
             preferred_time_end = EXCLUDED.preferred_time_end,
             preferred_shampoo = EXCLUDED.preferred_shampoo,
             preferred_cut_style = EXCLUDED.preferred_cut_style,
             special_handling_notes = EXCLUDED.special_handling_notes,
             preferred_payment_method = EXCLUDED.preferred_payment_method,
             preferred_groomer_id = EXCLUDED.preferred_groomer_id,
             updated_at = now()`,
          [crm.id, tenant, days, timeStart, timeEnd, shampoo, cutStyle, specialHandling, paymentMethod, groomerId],
        )
        // The customer record carries the same preferred groomer (the CRM
        // reads it from there) — keep the two stores in agreement.
        await client.query(
          `UPDATE public.crm_customers SET preferred_groomer_id = $2::uuid, updated_at = now() WHERE id = $1::uuid`,
          [crm.id, groomerId],
        )
      }

      return NextResponse.json({ ok: true })
    })
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 })
  } catch (e: any) {
    console.error("[PATCH /api/customer/preferences]", e)
    return NextResponse.json({ error: e.message || "Failed to save preferences" }, { status: 500 })
  }
}
