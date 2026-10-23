import "server-only"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import type { TelemedVetActor } from "@/lib/telemedicine/prescriptions"
import { loadVetContact } from "@/lib/telemedicine/notifications"
import {
  requestIp,
  requestUserAgent,
  writeTelemedAudit,
  type TelemedActorType,
} from "@/lib/telemedicine/audit"
import { sendEmail } from "@/lib/email"
import { detailsCard, esc, eyebrow, frame, h1, p } from "@/lib/email/design"

// ============================================================================
// telemedicine/referral-delivery.ts — REFERRAL DELIVERY: how a pet-owner
// lead actually reaches a referral-path veterinarian.
//
// THE GAP THIS CLOSES (traced firsthand, 2026-10-17):
//   · Leads exist: clinical.vet_leads, written by the public intake
//     (POST /api/vet-leads), the triage handoff (triage.ts), and the
//     signed-in demand capture (growth.ts).
//   · "Routing" (growth.ts) matched a lead to an EXTERNAL directory
//     practice and stamped vet_referral_id + sent_to_vet_at. That
//     practice holds no account and no inbox, and growth.ts's own
//     header records the decision: "Notifications — NONE are written
//     by this module." The stamp said "sent"; nothing was ever sent.
//   · The onboarding engine's referral path was connected to NOTHING:
//     a vet whose state does not allow telemedicine lands a capability
//     row (public.capabilities, status ACTIVE_REFERRAL_ONLY) and, at
//     approval, a clinical.veterinarians roster row — and no code
//     anywhere read those capabilities to give them a lead. The shared
//     workbench pool let any granted vet browse all leads, but a lead
//     was never delivered TO a referral partner, never tracked per
//     vet, and the owner was never told a vet responded.
//   · Live census at build time: vet_leads 0 rows, capabilities 0
//     rows, telemed_referrals 0 rows — no lead or referral had ever
//     flowed in production data.
//
// THE DELIVERY (this module):
//   When a lead is captured (all three writers call
//   deliverLeadQuietly — fail-soft, a delivery failure never fails a
//   capture), the lead is delivered to every ACTIVE referral partner
//   for the lead's state:
//     state    — the caller's recorded state when known (the demand
//                capture's shop state), else the state the lead's ZIP
//                section belongs to, read from the platform's own
//                directory (the §5.2 matcher's recorded-facts signal:
//                the modal practice state for the ZIP's first three
//                digits). No state → no delivery, an honest skip.
//     partners — public.capabilities ACTIVE_REFERRAL_ONLY for that
//                state, on an APPROVED or ACTIVE engine case, joined
//                to the vet's roster row by the case's user_id (the
//                provisioning link). In-flight applicants never
//                receive leads.
//     record   — one clinical.vet_lead_deliveries row per (lead, vet)
//                (migration 20261145) carrying the per-vet lifecycle:
//                sent → viewed → responded, with timestamps and the
//                vet's response. The lead itself is stamped
//                sent_to_vet_at (and 'new' → 'sent') the first time a
//                delivery lands — the stamp now tells the truth.
//     notice   — an in-app row in public.vet_notifications (the vet's
//                own notification store) plus an email through
//                sendEmail to the vet's recorded contact (the roster's
//                linked application, else the engine case's applicant
//                email). Both legs fail-soft, in the notifications.ts
//                writer idiom.
//     consent  — a lead whose owner did not consent to contact is
//                never delivered: delivery shares the owner's contact
//                details with the vet, so the §10.3 consent gate holds
//                here exactly as at capture.
//
// THE VET'S SIDE: the deliveries are the vet's "Referral leads sent to
// you" inbox on /vet/leads (workbench dataset leads:vet_lead_
// deliveries). Marking viewed and responding run through
// /api/telemed/referral-inbox/[id]/… — the delivery row itself is the
// authorization (a referral partner needs no other grant to work
// their own referrals; it confers no session or prescribing rights).
// A response is kept on the delivery, mirrored onto the lead (first
// response wins the lead's own response columns, the pool's existing
// vocabulary), and the OWNER is notified — email to the lead's
// recorded address, plus an in-app row when the owner resolves to a
// shop customer — so the pet owner learns which veterinarian
// responded and what they said.
//
// AUDIT: lead.delivered (once per delivery run) and lead.responded
// (the existing vocabulary) on telemed_audit_log via writeTelemedAudit.
// ============================================================================

const VET_LEADS_LINK = "/vet/leads"
const OWNER_TELEMED_LINK = "/customer/health/telemedicine"

export interface ReferralRecipient {
  vetId: string
  caseId: string
  displayName: string
  contactEmail: string | null
}

export interface DeliverOutcome {
  delivered: number
  state: string | null
  reason?: string
  vetIds: string[]
}

interface LeadFacts {
  id: string
  ownerName: string | null
  ownerEmail: string | null
  ownerPhone: string | null
  ownerZip: string | null
  petName: string | null
  petSpecies: string | null
  petBreed: string | null
  urgency: string
  need: string | null
  consentToContact: boolean
  status: string
}

async function loadLead(
  client: pg.Client,
  leadId: string,
): Promise<LeadFacts | null> {
  const res = await client.query(
    `SELECT id, owner_name, owner_email, owner_phone, owner_zip,
            pet_name, pet_species, pet_breed, urgency, symptoms_summary,
            consent_to_contact, status
       FROM clinical.vet_leads
      WHERE tenant_id = $1 AND id = $2::uuid
      LIMIT 1`,
    [MASTER_TENANT(), leadId],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    id: String(r.id),
    ownerName: r.owner_name ?? null,
    ownerEmail: r.owner_email ?? null,
    ownerPhone: r.owner_phone ?? null,
    ownerZip: r.owner_zip ?? null,
    petName: r.pet_name ?? null,
    petSpecies: r.pet_species ?? null,
    petBreed: r.pet_breed ?? null,
    urgency: String(r.urgency || "ROUTINE"),
    need: r.symptoms_summary ?? null,
    consentToContact: r.consent_to_contact === true,
    status: String(r.status || "new"),
  }
}

/**
 * The lead's state: the caller's recorded state when one exists,
 * otherwise the state of the lead's ZIP section in the platform's own
 * practice directory (the modal state among active practices sharing
 * the ZIP's first three digits — recorded facts only, §5.2's signal).
 * Null when neither exists: the lead stays undelivered, honestly.
 */
export async function resolveLeadState(
  client: pg.Client,
  zip: string | null,
  hintState?: string | null,
): Promise<string | null> {
  const hint = (hintState || "").trim().toUpperCase()
  if (/^[A-Z]{2}$/.test(hint)) return hint
  const zip3 = zip && zip.trim().length >= 3 ? zip.trim().slice(0, 3) : null
  if (!zip3) return null
  const res = await client.query(
    `SELECT upper(address_state) AS state, count(*)::int AS n
       FROM clinical.vet_referrals
      WHERE tenant_id = $1 AND is_active = true
        AND substr(address_zip, 1, 3) = $2
        AND address_state IS NOT NULL AND TRIM(address_state) <> ''
      GROUP BY upper(address_state)
      ORDER BY n DESC, state ASC
      LIMIT 1`,
    [MASTER_TENANT(), zip3],
  )
  const state = res.rows[0]?.state ? String(res.rows[0].state).trim().toUpperCase() : null
  return state && /^[A-Z]{2}$/.test(state) ? state : null
}

/**
 * The ACTIVE referral partners for a state: engine capabilities
 * (ACTIVE_REFERRAL_ONLY) on decided cases (APPROVED / ACTIVE), joined
 * to the vet's roster row through the case's user_id — the link
 * provisioning writes. Contact email: the roster's linked partner
 * application (loadVetContact), else the case's applicant email.
 */
export async function findActiveReferralVets(
  client: pg.Client,
  state: string,
): Promise<ReferralRecipient[]> {
  const res = await client.query(
    `SELECT cap.case_id::text AS case_id, oc.applicant_email,
            v.id::text AS vet_id,
            COALESCE(v.display_name,
                     NULLIF(TRIM(COALESCE(v.first_name, '') || ' ' || COALESCE(v.last_name, '')), ''),
                     'Veterinarian') AS display_name
       FROM public.capabilities cap
       JOIN public.onboarding_cases oc ON oc.id = cap.case_id
       JOIN clinical.veterinarians v
         ON v.user_id = oc.user_id AND v.tenant_id = $1
      WHERE cap.capability = 'telemedicine'
        AND cap.jurisdiction = $2
        AND cap.status = 'ACTIVE_REFERRAL_ONLY'
        AND oc.type = 'veterinarian'
        AND oc.state IN ('APPROVED', 'ACTIVE')
        AND oc.user_id IS NOT NULL
        AND v.status = 'active'`,
    [MASTER_TENANT(), state],
  )
  const out: ReferralRecipient[] = []
  for (const r of res.rows) {
    const contact = await loadVetContact(client, String(r.vet_id)).catch(() => null)
    out.push({
      vetId: String(r.vet_id),
      caseId: String(r.case_id),
      displayName: String(r.display_name),
      contactEmail: contact?.email ?? (r.applicant_email ? String(r.applicant_email) : null),
    })
  }
  return out
}

function leadCard(lead: LeadFacts, state: string): { label: string; value: string }[] {
  return [
    { label: "Pet", value: lead.petName || "—" },
    { label: "Species", value: lead.petSpecies || "—" },
    { label: "Urgency", value: lead.urgency },
    { label: "State", value: state },
    { label: "ZIP", value: lead.ownerZip || "—" },
  ]
}

/** Email leg to one referral vet — fail-soft, recorded by sendEmail. */
async function notifyVetByEmail(
  lead: LeadFacts,
  state: string,
  vet: ReferralRecipient,
): Promise<void> {
  if (!vet.contactEmail) return
  const pet = lead.petName || "A pet"
  const html = frame({
    preheader: `A pet owner in ${state} is looking for a veterinarian.`,
    nav: false,
    body: [
      eyebrow("All About Pawz · Telemedicine"),
      h1("A referral lead was sent to you"),
      p(
        `${esc(vet.displayName)}, a pet owner in ${esc(state)} asked for a veterinarian and consented to be contacted. Because telemedicine isn't offered in ${esc(state)}, you're one of our referral partners there — this lead was sent to you in your veterinarian portal, where you can read it and respond to the owner.`,
      ),
      detailsCard("The lead", leadCard(lead, state)),
      ...(lead.need
        ? [p(`What they told us: “${esc(lead.need.slice(0, 500))}”`, { muted: true, small: true })]
        : []),
      p(`Open your portal to respond: ${esc(VET_LEADS_LINK)}`),
    ].join(""),
    reason:
      "You're receiving this because you're an All About Pawz referral partner for this state.",
  })
  await sendEmail({
    to: vet.contactEmail,
    template: "telemed_referral_lead_vet",
    subject: `New referral lead in ${state} — ${pet} needs a veterinarian`,
    html,
    tenantId: MASTER_TENANT(),
  }).catch(() => null)
}

/**
 * Deliver one lead to every active referral partner for its state.
 * Idempotent per (lead, vet): a re-run delivers only to partners who
 * have not received it yet. Never throws on the notification legs;
 * database failures propagate to the caller's fail-soft wrapper.
 */
export async function deliverLeadToReferralVets(
  client: pg.Client,
  leadId: string,
  opts: {
    hintState?: string | null
    actorId?: string | null
    actorType?: TelemedActorType
    req?: Request
  } = {},
): Promise<DeliverOutcome> {
  const lead = await loadLead(client, leadId)
  if (!lead) return { delivered: 0, state: null, reason: "lead_not_found", vetIds: [] }
  if (!lead.consentToContact) {
    return { delivered: 0, state: null, reason: "no_consent", vetIds: [] }
  }
  const state = await resolveLeadState(client, lead.ownerZip, opts.hintState)
  if (!state) return { delivered: 0, state: null, reason: "state_unresolved", vetIds: [] }
  const vets = await findActiveReferralVets(client, state)
  if (vets.length === 0) {
    return { delivered: 0, state, reason: "no_referral_vets", vetIds: [] }
  }

  const tenant = MASTER_TENANT()
  let delivered = 0
  const deliveredVetIds: string[] = []
  for (const vet of vets) {
    const ins = await client.query(
      `INSERT INTO clinical.vet_lead_deliveries
         (tenant_id, lead_id, vet_id, case_id, jurisdiction, status)
       VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5, 'sent')
       ON CONFLICT (lead_id, vet_id) DO NOTHING
       RETURNING id`,
      [tenant, lead.id, vet.vetId, vet.caseId, state],
    )
    if (!ins.rows[0]) continue
    delivered++
    deliveredVetIds.push(vet.vetId)
    // The vet's in-app notification (their own store).
    await client
      .query(
        `INSERT INTO public.vet_notifications
           (tenant_id, vet_id, notification_type, title, body, link, is_read)
         VALUES ($1, $2::uuid, 'referral_lead', $3, $4, $5, false)`,
        [
          tenant,
          vet.vetId,
          `New referral lead in ${state}`,
          `A pet owner in ${state} is looking for a veterinarian${lead.petName ? ` for ${lead.petName}` : ""}. Open your Leads page to read it and respond.`,
          VET_LEADS_LINK,
        ],
      )
      .catch(() => null)
    await notifyVetByEmail(lead, state, vet)
  }

  if (delivered > 0) {
    // The lead's own stamp now tells the truth: it HAS been sent to a
    // veterinarian. Status follows the store's vocabulary ('new' →
    // 'sent'); a lead already further along is never moved backwards.
    await client.query(
      `UPDATE clinical.vet_leads
          SET sent_to_vet_at = COALESCE(sent_to_vet_at, now()),
              status = CASE WHEN status = 'new' THEN 'sent' ELSE status END,
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid`,
      [tenant, lead.id],
    )
    await writeTelemedAudit(client, {
      tenantId: tenant,
      actorId: opts.actorId ?? null,
      actorType: opts.actorType ?? "system",
      action: "lead.delivered",
      reason: `lead delivered to ${delivered} referral partner(s) in ${state}`,
      details: { leadId: lead.id, state, delivered, vetIds: deliveredVetIds },
      ipAddress: opts.req ? requestIp(opts.req) : null,
      userAgent: opts.req ? requestUserAgent(opts.req) : null,
    })
  }
  return { delivered, state, vetIds: deliveredVetIds }
}

/**
 * The capture-hook wrapper: delivery is a follow-on to a capture that
 * has already succeeded, so it NEVER throws — a failed delivery is
 * logged and reported in the outcome, never un-captures a lead.
 */
export async function deliverLeadQuietly(
  client: pg.Client,
  leadId: string,
  opts: {
    hintState?: string | null
    actorId?: string | null
    actorType?: TelemedActorType
    req?: Request
  } = {},
): Promise<DeliverOutcome> {
  try {
    return await deliverLeadToReferralVets(client, leadId, opts)
  } catch (e) {
    console.error("[referral-delivery] delivery failed (non-fatal):", e, { leadId })
    // Class-A fix (2026-10-23): every current caller awaits this wrapper
    // and ignores the outcome, so a returned reason alone was a silent
    // drop. Record the failure in the telemed audit log (the module's own
    // durable record; writeTelemedAudit never throws and logs its own
    // failure). The lead row itself also stays visibly undelivered —
    // status 'new', sent_to_vet_at NULL, no vet_lead_deliveries rows —
    // so it remains retryable through the admin delivery act.
    await writeTelemedAudit(client, {
      tenantId: MASTER_TENANT(),
      actorId: opts.actorId ?? null,
      actorType: opts.actorType ?? "system",
      action: "lead.delivery_failed",
      reason: `referral delivery failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500),
      details: { leadId },
      ipAddress: opts.req ? requestIp(opts.req) : null,
      userAgent: opts.req ? requestUserAgent(opts.req) : null,
    })
    return { delivered: 0, state: null, reason: "delivery_error", vetIds: [] }
  }
}

export interface ReferralInboxRow {
  id: string
  sentAt: string
  jurisdiction: string
  status: string
  ownerName: string | null
  petName: string | null
  petSpecies: string | null
  urgency: string
}

/** One vet's delivered referrals, newest first (their inbox). */
export async function listReferralInbox(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<ReferralInboxRow[]> {
  const res = await client.query(
    `SELECT d.id, d.sent_at::text AS sent_at, d.jurisdiction, d.status,
            l.owner_name, l.pet_name, l.pet_species, l.urgency
       FROM clinical.vet_lead_deliveries d
       JOIN clinical.vet_leads l ON l.id = d.lead_id
      WHERE d.tenant_id = $1 AND d.vet_id = $2::uuid
      ORDER BY d.sent_at DESC
      LIMIT 100`,
    [MASTER_TENANT(), vet.id],
  )
  return res.rows.map((r: any) => ({
    id: String(r.id),
    sentAt: String(r.sent_at),
    jurisdiction: String(r.jurisdiction),
    status: String(r.status),
    ownerName: r.owner_name ?? null,
    petName: r.pet_name ?? null,
    petSpecies: r.pet_species ?? null,
    urgency: String(r.urgency || "ROUTINE"),
  }))
}

/** sent → viewed, stamped once. Only the delivery's own vet can mark it. */
export async function markReferralViewed(
  client: pg.Client,
  vet: TelemedVetActor,
  deliveryId: string,
): Promise<{ ok: boolean; changed: boolean }> {
  const res = await client.query(
    `UPDATE clinical.vet_lead_deliveries
        SET status = 'viewed', viewed_at = COALESCE(viewed_at, now()),
            updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid
        AND status = 'sent'
      RETURNING id`,
    [MASTER_TENANT(), deliveryId, vet.id],
  )
  if (res.rows[0]) return { ok: true, changed: true }
  // Not changed — either not theirs (refused as not found) or already
  // viewed/responded (a truthful no-op). Distinguish the two.
  const own = await client.query(
    `SELECT id FROM clinical.vet_lead_deliveries
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid LIMIT 1`,
    [MASTER_TENANT(), deliveryId, vet.id],
  )
  return own.rows[0] ? { ok: true, changed: false } : { ok: false, changed: false }
}

/**
 * The referral vet responds to the pet owner. The response is kept on
 * the delivery, mirrored onto the lead when the lead has no response
 * yet (first response wins the lead's own columns), and the owner is
 * notified by email and — when they resolve to a shop customer — an
 * in-app row, naming the veterinarian who responded.
 */
export async function respondToReferral(
  client: pg.Client,
  vet: TelemedVetActor,
  ctx: { actorId: string | null; req?: Request },
  deliveryId: string,
  notes: string,
): Promise<{ ok: true } | { ok: false; error: "not_found" }> {
  const tenant = MASTER_TENANT()
  const res = await client.query(
    `SELECT d.id, d.lead_id, l.owner_name, l.owner_email, l.pet_name
       FROM clinical.vet_lead_deliveries d
       JOIN clinical.vet_leads l ON l.id = d.lead_id
      WHERE d.tenant_id = $1 AND d.id = $2::uuid AND d.vet_id = $3::uuid
      LIMIT 1`,
    [tenant, deliveryId, vet.id],
  )
  const row = res.rows[0]
  if (!row) return { ok: false, error: "not_found" }
  const leadId = String(row.lead_id)

  await client.query(
    `UPDATE clinical.vet_lead_deliveries
        SET status = 'responded',
            viewed_at = COALESCE(viewed_at, now()),
            responded_at = COALESCE(responded_at, now()),
            response_notes = $4, updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid`,
    [tenant, deliveryId, vet.id, notes],
  )
  // Mirror onto the lead — only while the lead carries no response, so
  // the pool's shared response columns keep the FIRST responder.
  await client.query(
    `UPDATE clinical.vet_leads
        SET vet_response_notes = $3, vet_response_at = now(),
            status = 'responded', updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_response_at IS NULL`,
    [tenant, leadId, notes],
  )

  // Tell the owner a veterinarian responded — email + in-app legs,
  // fail-soft in the notifications.ts idiom.
  const petName = row.pet_name ? String(row.pet_name) : null
  const ownerEmail = row.owner_email ? String(row.owner_email) : null
  if (ownerEmail) {
    const html = frame({
      preheader: `${vet.displayName} responded to your request for a veterinarian.`,
      nav: false,
      body: [
        eyebrow("All About Pawz · Telemedicine"),
        h1("A veterinarian responded to your request"),
        p(
          `${esc(vet.displayName)} — one of our referral partner veterinarians — responded to your request${petName ? ` about ${esc(petName)}` : ""}:`,
        ),
        p(`“${esc(notes.slice(0, 2000))}”`),
        p(
          "You can reach the practice directly to book a visit, or open your telemedicine page to see your requests.",
        ),
      ].join(""),
      reason:
        "You're receiving this because you asked All About Pawz to help you find a veterinarian and agreed to be contacted.",
    })
    await sendEmail({
      to: ownerEmail,
      template: "telemed_referral_response_owner",
      subject: `${vet.displayName} responded about ${petName || "your pet"}`,
      html,
      tenantId: tenant,
    }).catch(() => null)

    // The owner's in-app copy, when they hold a shop account under
    // this email (the customer_notifications store's own keying).
    const shop = await client
      .query(
        `SELECT id FROM public.customers
          WHERE tenant_id = $1 AND lower(email) = lower($2) LIMIT 1`,
        [tenant, ownerEmail],
      )
      .catch(() => ({ rows: [] as any[] }))
    const shopCustomerId = shop.rows[0]?.id ? String(shop.rows[0].id) : null
    if (shopCustomerId) {
      await client
        .query(
          `INSERT INTO public.customer_notifications
             (id, tenant_id, "customerId", type, title, body, link,
              "relatedId", "createdAt")
           VALUES (gen_random_uuid()::text, $1, $2, 'message', $3, $4,
                   $5, $6::text, now())`,
          [
            tenant,
            shopCustomerId,
            `${vet.displayName} responded to your veterinarian request`,
            notes.slice(0, 500),
            OWNER_TELEMED_LINK,
            leadId,
          ],
        )
        .catch(() => null)
    }
  }

  await writeTelemedAudit(client, {
    tenantId: tenant,
    actorId: ctx.actorId,
    actorType: "vet",
    action: "lead.responded",
    reason: `referral partner ${vet.displayName} responded to a delivered lead`,
    details: { leadId, deliveryId, via: "referral_delivery" },
    ipAddress: ctx.req ? requestIp(ctx.req) : null,
    userAgent: ctx.req ? requestUserAgent(ctx.req) : null,
  })
  return { ok: true }
}
