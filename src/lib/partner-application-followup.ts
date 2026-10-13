// Shared follow-up for partner application submissions:
// 1. Creates a crm_leads row (fire-and-forget — never blocks the response)
// 2. Sends applicant confirmation email via Resend
// 3. Sends admin notification email
// All failures are swallowed — the application itself already succeeded.

import { pgQueryStrict } from "@/lib/pg"
import { ADMIN_TENANT_ID } from "@/lib/admin-api"
import { esc, simpleEmail } from "@/lib/email/design"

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
      html: simpleEmail({
        preheader: `Thanks ${opts.contactName} — your ${label} application is in review.`,
        eyebrowText: "Application received",
        heading: `Thanks, ${opts.contactName}!`,
        paragraphs: [
          `We've received your <strong>${esc(label)}</strong> application for <strong>${esc(opts.businessName)}</strong>.`,
          "Our partnerships team reviews every application personally. You'll hear from us within 2–3 business days.",
        ],
        note: "— The All About Pawz partnerships team",
      }),
    }).catch(() => {})

    // Admin notification
    const adminTo = process.env.PARTNER_ALERT_EMAIL || "booking@aapawz.com"
    sendEmail({
      to: adminTo,
      template: "partner_application_admin",
      subject: `New ${label} application: ${opts.businessName}`,
      html: simpleEmail({
        preheader: `New ${label} application from ${opts.businessName}.`,
        eyebrowText: "New application",
        heading: `New ${label} application`,
        paragraphs: [`A new partner application just came in. Review it in the admin panel.`],
        rows: [
          { label: "Business", value: opts.businessName },
          { label: "Contact", value: opts.contactName },
          { label: "Email", value: opts.email },
          { label: "Phone", value: opts.phone || "—" },
          { label: "Type", value: opts.partnerType },
          { label: "Application ID", value: opts.applicationId },
        ],
        cta: { href: "https://www.aapawz.com/admin/leads", label: "Review in CRM" },
        reason: "You're receiving this because you're an All About Pawz admin.",
      }),
    }).catch(() => {})
  } catch (e) {
    console.error("[partner-followup] email failed:", (e as Error).message)
  }
}
