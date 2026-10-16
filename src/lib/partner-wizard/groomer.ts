import { pgQueryStrict } from "@/lib/pg"
import { emailOk, str } from "@/lib/partner-applications"
import { partnerApplicationFollowup } from "@/lib/partner-application-followup"
import { listPartnerDocuments } from "./groomer-documents"

// ============================================================================
// Groomer wizard — finalize (step 10 submit). Projects the wizard_steps
// packet onto grooming_partner_applications' structured columns, flips
// status draft → submitted exactly once (the UPDATE is conditioned on
// status='draft', so a re-submit can never re-fire the follow-up), and
// fires the existing partnerApplicationFollowup (CRM lead + emails)
// once, at submit — the same follow-up the old flat form fired.
// ============================================================================

type Steps = Record<string, Record<string, unknown>>

const REQUIRED_DOCS_LEAD = ["tax_id", "government_id", "insurance_certificate"]
const REQUIRED_DOCS_FRANCHISE = [...REQUIRED_DOCS_LEAD, "financials", "territory"]

export function validateGroomerSteps(steps: Steps): string | null {
  const s1 = steps["1"] ?? {}
  if (s1.partnerType !== "lead_only" && s1.partnerType !== "franchise") {
    return "Step 1: choose whether you are applying for grooming leads or a franchise."
  }
  const s2 = steps["2"] ?? {}
  if (!str(s2.businessName, 160) || !str(s2.entityType, 40)) {
    return "Step 2: business name and entity type are required."
  }
  const s3 = steps["3"] ?? {}
  if (!str(s3.contactName, 120) || !emailOk(str(s3.email, 200)) || !str(s3.zipCodesServed, 500)) {
    return "Step 3: contact name, a valid email and the zip codes you serve are required."
  }
  const s4 = steps["4"] ?? {}
  if (!/^\d{4}$/.test(str(s4.taxIdLast4, 4))) {
    return "Step 4: enter the last 4 digits of your tax ID."
  }
  const s7 = steps["7"] ?? {}
  if (!str(s7.servicesOffered, 1000)) return "Step 7: tell us which services you offer."
  const s8 = steps["8"] ?? {}
  if (!str(s8.bankName, 120) || !/^\d{4}$/.test(str(s8.bankAccountLast4, 4))) {
    return "Step 8: bank name and the last 4 digits of the payout account are required."
  }
  const s9 = steps["9"] ?? {}
  if (s9.acceptPolicies !== true) return "Step 9: please accept the partner policies to continue."
  const s10 = steps["10"] ?? {}
  if (!str(s10.serviceStates, 200)) return "Step 10: declare the state(s) you will serve."
  return null
}

export async function finalizeGroomerDraft(id: string): Promise<
  | { ok: true; alreadySubmitted: boolean }
  | { ok: false; status: number; error: string }
> {
  const rows = await pgQueryStrict<{
    id: string
    status: string
    partner_type: string
    wizard_steps: Steps
  }>(
    `select id, status, partner_type, wizard_steps
       from public.grooming_partner_applications where id = $1::uuid limit 1`,
    [id],
  )
  const app = rows[0]
  if (!app) return { ok: false, status: 404, error: "Application not found." }
  if (app.status !== "draft") return { ok: true, alreadySubmitted: true }

  const steps = app.wizard_steps ?? {}
  const invalid = validateGroomerSteps(steps)
  if (invalid) return { ok: false, status: 422, error: invalid }

  const docs = await listPartnerDocuments("groomer", id).catch(() => [])
  const present = new Set(docs.map((d) => d.docType))
  const required = app.partner_type === "franchise" ? REQUIRED_DOCS_FRANCHISE : REQUIRED_DOCS_LEAD
  const missing = required.filter((t) => !present.has(t))
  if (missing.length) {
    return {
      ok: false,
      status: 422,
      error: `Please upload the required documents before submitting: ${missing.join(", ")}.`,
    }
  }

  const s2 = steps["2"] ?? {}
  const s3 = steps["3"] ?? {}
  const s4 = steps["4"] ?? {}
  const s7 = steps["7"] ?? {}
  const s8 = steps["8"] ?? {}
  const s10 = steps["10"] ?? {}
  const capacity = str(s7.capacityNotes, 500)
  const services = [str(s7.servicesOffered, 1000), capacity ? `Capacity: ${capacity}` : ""]
    .filter(Boolean)
    .join("\n")

  const updated = await pgQueryStrict<{ id: string }>(
    `update public.grooming_partner_applications
        set business_name = $2, entity_type = $3,
            contact_name = $4, email = $5, phone = $6,
            address = $7, city = $8, state = $9, zip = $10,
            zip_codes_served = $11, services_offered = $12,
            tax_id_last4 = $13, bank_name = $14,
            bank_account_last4 = $15, bank_routing_last4 = $16,
            service_states = $17, policies_accepted_at = now(),
            status = 'submitted', submitted_at = now(), current_step = 10
      where id = $1::uuid and status = 'draft'
      returning id`,
    [
      id,
      str(s2.businessName, 160),
      str(s2.entityType, 40) || null,
      str(s3.contactName, 120),
      str(s3.email, 200),
      str(s3.phone, 40) || null,
      str(s3.address, 200) || null,
      str(s3.city, 80) || null,
      str(s3.state, 40) || null,
      str(s3.zip, 10) || null,
      str(s3.zipCodesServed, 500),
      services || null,
      str(s4.taxIdLast4, 4),
      str(s8.bankName, 120),
      str(s8.bankAccountLast4, 4),
      str(s8.bankRoutingLast4, 4) || null,
      str(s10.serviceStates, 200),
    ],
  )
  if (!updated.length) return { ok: true, alreadySubmitted: true }

  partnerApplicationFollowup({
    kind: "grooming",
    contactName: str(s3.contactName, 120),
    email: str(s3.email, 200),
    phone: str(s3.phone, 40) || null,
    businessName: str(s2.businessName, 160),
    partnerType: app.partner_type,
    applicationId: id,
  }).catch(() => {})

  return { ok: true, alreadySubmitted: false }
}
