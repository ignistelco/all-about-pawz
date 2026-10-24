import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { sendEmail } from "@/lib/email"
import { groomerLeadHtml } from "@/lib/email/templates/commerce"
import { isPartnerContactComplete } from "@/lib/partners/completeness"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/directory/groomer-lead — the buyer-side lead form on a
// grooming partner's directory profile. The leads model is lead-only
// contact: the partner's email never appears on their public card;
// the buyer sends this form, the lead is recorded in crm_leads (the
// platform's lead store, tagged to the partner), and the partner is
// emailed the lead at the address on their own record. The buyer
// hears back from the groomer directly.
// Body: { profileId, name, email, phone?, petName?, serviceName?,
//         preferredDate?, message? }
export async function POST(req: NextRequest) {
  try {
    const b = await req.json().catch(() => null)
    if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })
    const str = (v: unknown, max = 200): string => (typeof v === "string" ? v.trim().slice(0, max) : "")
    const profileId = str(b.profileId, 60)
    const name = str(b.name, 160)
    const email = str(b.email, 200)
    const phone = str(b.phone, 40)
    const petName = str(b.petName, 120)
    const serviceName = str(b.serviceName, 120)
    const preferredDate = str(b.preferredDate, 120)
    const message = str(b.message, 2000)
    if (!profileId) return NextResponse.json({ error: "Missing groomer" }, { status: 400 })
    if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return NextResponse.json(
        { error: "Add your name and a valid email so the groomer can reply." },
        { status: 400 },
      )
    }
    const tenant = TENANT_ID()
    const rows = await pgQuery<{
      id: string
      business_name: string
      email: string | null
      phone: string | null
      website: string | null
      location: unknown
    }>(
      `SELECT id::text AS id, business_name, email, phone, website, location
         FROM public.groomer_self_serve_profiles
        WHERE tenant_id = $1 AND id = $2::uuid AND model = 'leads'
          AND completion_ticket_ref IS NOT NULL
        LIMIT 1`,
      [tenant, profileId],
    )
    const partner = rows[0]
    if (!partner) return NextResponse.json({ error: "That groomer isn't listed right now." }, { status: 404 })
    // The listing rule applies here too — a partner whose record went
    // incomplete stops receiving directory leads.
    const loc = (partner.location ?? {}) as { line1?: string; city?: string; state?: string; postalCode?: string }
    const complete = isPartnerContactComplete({
      email: partner.email,
      website: partner.website,
      phone: partner.phone,
      address: { street: loc.line1, city: loc.city, state: loc.state, zip: loc.postalCode },
    })
    if (!complete || !partner.email) {
      return NextResponse.json({ error: "That groomer isn't listed right now." }, { status: 404 })
    }

    const notes = [
      `Directory lead for grooming partner: ${partner.business_name} (profile ${partner.id})`,
      serviceName ? `Service: ${serviceName}` : null,
      petName ? `Pet: ${petName}` : null,
      preferredDate ? `Preferred timing: ${preferredDate}` : null,
      message ? `Message: ${message}` : null,
    ]
      .filter(Boolean)
      .join("\n")
    const leadRows = await pgQuery<{ id: string }>(
      `INSERT INTO public.crm_leads
         (tenant_id, contact_name, email, phone, lead_source, lead_type, status, notes,
          first_contact_at, last_activity_at)
       VALUES ($1, $2, $3, $4, 'partner_directory', 'grooming', 'new', $5, now(), now())
       RETURNING id::text AS id`,
      [tenant, name, email, phone || null, notes],
    )
    const leadId = leadRows[0]?.id

    const sent = await sendEmail({
      to: partner.email,
      template: "groomer_lead",
      tenantId: tenant,
      subject: `New grooming lead — ${serviceName || "grooming request"} (${name})`,
      html: groomerLeadHtml({
        businessName: partner.business_name,
        buyerName: name,
        buyerEmail: email,
        buyerPhone: phone || undefined,
        petName: petName || undefined,
        serviceName: serviceName || undefined,
        preferredDate: preferredDate || undefined,
        message: message || undefined,
      }),
    }).catch(() => null)

    return NextResponse.json({ ok: true, leadId, emailed: !!(sent as any)?.ok })
  } catch (e) {
    console.error("[directory/groomer-lead POST]", e)
    return NextResponse.json(
      { error: "Your request didn't go through — please try again." },
      { status: 500 },
    )
  }
}
