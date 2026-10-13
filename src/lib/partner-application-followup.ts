// Shared follow-up for partner application submissions:
// 1. Creates a crm_leads row (fire-and-forget — never blocks the response)
// 2. Sends applicant confirmation email via Resend
// 3. Sends admin notification email
// All failures are swallowed — the application itself already succeeded.

import { pgQueryStrict } from "@/lib/pg"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"

export type PartnerKind = "grooming" | "vet" | "pharmacy" | "seller"

const KIND_LABEL: Record<PartnerKind, string> = {
  grooming: "Grooming Partner",
  vet: "Veterinary Partner",
  pharmacy: "Pharmacy Partner",
  seller: "Seller / Manufacturer / Brand Partner",
}

export async function partnerApplicationFollowup(opts: {
  kind: PartnerKind
  contactName: string
  email: string
  phone?: string | null
  businessName: string
  partnerType: string
  applicationId: string
}): Promise<void> {
  const tenantId = ADMIN_TENANT_ID()
  const label = KIND_LABEL[opts.kind]

  // 1. CRM lead (best-effort — table may not exist yet)
  try {
    await pgQueryStrict(
      `insert into crm_leads
         (tenant_id, contact_name, email, phone, lead_source, lead_type, status, notes)
       values ($1,$2,$3,$4,$5,$6,'new',$7)`,
      [
        tenantId,
        opts.contactName,
        opts.email,
        opts.phone || null,
        `partner_${opts.kind}`,
        opts.partnerType,
        `${label} application (${opts.partnerType}): ${opts.businessName} — application ID ${opts.applicationId}`,
      ],
    )
  } catch (e) {
    console.error("[partner-followup] crm_leads insert failed:", (e as Error).message)
  }

  // 2 + 3. Emails (best-effort)
  try {
    const { sendEmail } = await import("@/lib/email")

    // Applicant confirmation
    sendEmail({
      to: opts.email,
      template: "partner_application_received",
      subject: `We received your ${label} application — All About Pawz`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: #1a1a1a;">Thanks, ${escapeHtml(opts.contactName)}!</h1>
          <p>We've received your <strong>${label}</strong> application for <strong>${escapeHtml(opts.businessName)}</strong>.</p>
          <p>Our partnerships team reviews every application personally. You'll hear from us within 2–3 business days.</p>
          <p style="color: #666; font-size: 13px;">— The All About Pawz partnerships team</p>
        </div>
      `,
    }).catch(() => {})

    // Admin notification
    const adminTo = process.env.PARTNER_ALERT_EMAIL || "booking@aapawz.com"
    sendEmail({
      to: adminTo,
      template: "partner_application_admin",
      subject: `New ${label} application: ${opts.businessName}`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: #1a1a1a;">New ${label} application</h1>
          <table style="border-collapse: collapse; width: 100%;">
            <tr><td style="padding: 6px 0; color: #666;">Business</td><td style="padding: 6px 0;"><strong>${escapeHtml(opts.businessName)}</strong></td></tr>
            <tr><td style="padding: 6px 0; color: #666;">Contact</td><td style="padding: 6px 0;">${escapeHtml(opts.contactName)}</td></tr>
            <tr><td style="padding: 6px 0; color: #666;">Email</td><td style="padding: 6px 0;">${escapeHtml(opts.email)}</td></tr>
            <tr><td style="padding: 6px 0; color: #666;">Phone</td><td style="padding: 6px 0;">${escapeHtml(opts.phone || "—")}</td></tr>
            <tr><td style="padding: 6px 0; color: #666;">Type</td><td style="padding: 6px 0;">${escapeHtml(opts.partnerType)}</td></tr>
            <tr><td style="padding: 6px 0; color: #666;">Application ID</td><td style="padding: 6px 0; font-family: monospace;">${escapeHtml(opts.applicationId)}</td></tr>
          </table>
        </div>
      `,
    }).catch(() => {})
  } catch (e) {
    console.error("[partner-followup] email failed:", (e as Error).message)
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}
