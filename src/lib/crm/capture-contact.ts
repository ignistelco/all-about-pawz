import "server-only"
import { pgQueryStrict } from "@/lib/pg"

// ---------------------------------------------------------------------------
// captureCrmContact — the ONE writer that turns a public submission into
// a CRM contact: a crm_customers person record, the table the admin CRM
// customers path (/api/admin/crm/customers) reads.
//
// Before this module, the public intakes each landed somewhere else: the
// contact form wrote contact_messages + a crm_leads row, the support
// forms filed desk tickets — and no submission ever created the person
// record, so nobody who wrote in existed in the CRM as a contact.
// Callers: /api/cms/messages (contact form), /api/support/tickets (the
// support family). The primary record (message / lead / ticket) stays
// the caller's job; this adds the contact beside it.
//
// Dedupe: one contact per (tenant, email) — an existing contact is
// touched (last_activity_at, first_contact_at coalesced, empty
// name/phone fields filled), never duplicated. A form submission is
// NOT marketing consent: marketing_email_opt_in keeps its default
// (false) on new contacts.
//
// Never throws: a failed capture logs and returns null, so a CRM write
// can never take down the intake that called it.
// ---------------------------------------------------------------------------

export interface CrmContactCapture {
  id: string
  /** True when this call created the contact; false when it matched one. */
  created: boolean
}

export async function captureCrmContact(opts: {
  tenantId: string
  name?: string | null
  email: string
  phone?: string | null
}): Promise<CrmContactCapture | null> {
  const email = opts.email.trim().toLowerCase()
  if (!email) return null
  const name = (opts.name || "").trim()
  const firstName = name ? name.split(/\s+/)[0].slice(0, 80) : null
  const lastName =
    name && name.includes(" ")
      ? name.slice(name.indexOf(" ") + 1).slice(0, 80)
      : null
  const phone = opts.phone?.trim() ? opts.phone.trim().slice(0, 40) : null

  try {
    const existing = await pgQueryStrict<{ id: string }>(
      `select id from public.crm_customers
        where tenant_id = $1 and lower(email) = $2
          and merged_into_customer_id is null and archived_at is null
        order by created_at asc
        limit 1`,
      [opts.tenantId, email],
    )
    if (existing.length > 0) {
      await pgQueryStrict(
        `update public.crm_customers
            set last_activity_at = now(),
                first_contact_at = coalesce(first_contact_at, now()),
                first_name = coalesce(nullif(first_name, ''), $3),
                last_name = coalesce(nullif(last_name, ''), $4),
                phone = coalesce(nullif(phone, ''), $5),
                updated_at = now()
          where id = $1 and tenant_id = $2`,
        [existing[0].id, opts.tenantId, firstName, lastName, phone],
      )
      return { id: existing[0].id, created: false }
    }

    const src = await pgQueryStrict<{ id: string }>(
      `select id from public.crm_lead_sources
        where tenant_id = $1 and name = 'Website' and is_active
        limit 1`,
      [opts.tenantId],
    )
    const rows = await pgQueryStrict<{ id: string }>(
      `insert into public.crm_customers
         (tenant_id, first_name, last_name, email, phone, customer_type,
          lifecycle_stage, lifecycle_status, lead_source_id,
          customer_since, first_contact_at, last_activity_at)
       values ($1, $2, $3, $4, $5, 'individual', 'new_lead', 'healthy', $6,
               now(), now(), now())
       returning id`,
      [opts.tenantId, firstName, lastName, email, phone, src[0]?.id ?? null],
    )
    return { id: rows[0].id, created: true }
  } catch (e) {
    console.error("[crm/capture-contact]", e)
    return null
  }
}
