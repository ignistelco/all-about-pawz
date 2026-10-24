import "server-only"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import { pharmacyActionAllowed } from "@/lib/telemedicine/action-gate"
import {
  resolvePharmacyActor,
  resolveTelemedVet,
  type PharmacyPartner,
  type TelemedVetActor,
} from "@/lib/telemedicine/prescriptions"

// ============================================================================
// telemedicine/workbench.ts — the READ side of the /vet working surfaces.
//
// Census note (2026-10-15): the section pages rendered TelemedSurface,
// which showed a permanent "API pending" badge and a hardcoded
// "No records in public.{table} yet" row — it never queried anything,
// and the claim was false for tables that hold rows (triage_sessions,
// vet_referrals, state_vcpr_rules) as well as wrong about the schema
// (the clinical tables live in `clinical`, not `public`). This lib is
// the surfaces' first real reader: one scoped query per registry
// surface, shaped to the registry's own column keys.
//
// Scoping (enforced in SQL, per surface):
//   · vet      → their own records (sessions by vet_id, licenses by
//                vet_id, flags by vet_id, claims/payments via their
//                sessions, VCPRs by vet_id, shifts by vet_id) plus the
//                shared working pools the tree gives the role: the
//                unassigned queue, the assignment trail, triage
//                intakes + knowledge base + rate limits, the referral
//                directory, state VCPR rules, and the triage lead pool.
//   · pharmacy → the partner's own routed prescriptions, profile,
//                applications (by pharmacy name — the converted
//                application's name IS the profile's name), and the
//                audit rows that touch the partner's prescriptions.
//   · admin    → tenant-wide (the platform admin oversees the desk).
// Display shaping happens here: names are joined where the registry
// column names a person/pet (client_id → the customer's name, pet_id →
// the pet's name), timestamps render as UTC text, cents as dollars,
// booleans as Yes/No. Identifiers are never invented; a missing join
// renders "—", exactly like a null column.
// ============================================================================

export type WorkbenchActor =
  | { role: "vet"; vet: TelemedVetActor; authUserId: string | null; email: string | null }
  | { role: "pharmacy"; partner: PharmacyPartner; authUserId: string | null; email: string | null }
  | { role: "admin"; authUserId: string | null; email: string | null }

export interface WorkbenchRow {
  id: string | null
  actions: string[]
  cells: Record<string, string>
}

export async function resolveWorkbenchActor(
  client: pg.Client,
  user: { authUserId?: string | null; email?: string | null },
): Promise<WorkbenchActor | null> {
  const vet = await resolveTelemedVet(client, user.authUserId)
  if (vet) {
    return { role: "vet", vet, authUserId: user.authUserId ?? null, email: user.email ?? null }
  }
  const partner = await resolvePharmacyActor(client, user.authUserId)
  if (partner) {
    return { role: "pharmacy", partner, authUserId: user.authUserId ?? null, email: user.email ?? null }
  }
  if (user.authUserId) {
    try {
      const res = await client.query(
        `SELECT 1 FROM public.platform_admins WHERE user_id = $1::uuid LIMIT 1`,
        [user.authUserId],
      )
      if (res.rows[0]) {
        return { role: "admin", authUserId: user.authUserId, email: user.email ?? null }
      }
    } catch {
      /* platform_admins shape unknown to this lib — admin simply doesn't resolve */
    }
  }
  return null
}

function fmt(value: unknown, key: string): string {
  if (value === null || value === undefined) return "—"
  if (value instanceof Date) {
    return value.toISOString().slice(0, 16).replace("T", " ") + " UTC"
  }
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (Array.isArray(value)) return value.length ? value.map(String).join(", ") : "—"
  if (typeof value === "number") {
    return key.endsWith("_cents") ? `$${(value / 100).toFixed(2)}` : String(value)
  }
  const s = String(value).trim()
  if (!s) return "—"
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) {
    return s.slice(0, 16).replace("T", " ") + " UTC"
  }
  return s
}

type QueryFn = (
  client: pg.Client,
  actor: WorkbenchActor,
) => Promise<WorkbenchRow[]>

function shape(rows: any[], keys: string[], actions?: (r: any) => string[]): WorkbenchRow[] {
  return rows.map((r) => {
    const cells: Record<string, string> = {}
    for (const k of keys) cells[k] = fmt(r[k], k)
    return { id: r.id ?? null, actions: actions ? actions(r) : [], cells }
  })
}

const T = () => MASTER_TENANT()

const CLIENT_NAME = `NULLIF(TRIM(COALESCE(c."firstName", '') || ' ' || COALESCE(c."lastName", '')), '')`
const SESSION_KEYS = [
  "scheduled_at",
  "client_id",
  "pet_id",
  "chief_complaint",
  "urgency_level",
  "assigned_mode",
  "status",
]

const SESSION_SELECT = `
  SELECT s.id, s.scheduled_at, ${CLIENT_NAME} AS client_id, p.name AS pet_id,
         s.chief_complaint, s.urgency_level, s.assigned_mode, s.status,
         s.soap_finalized_at, s.consent_at, s.confirmed_by_vet_at
    FROM clinical.consultation_sessions s
    LEFT JOIN public.customers c ON c.id = s.client_id::text
    LEFT JOIN public.crm_pets p ON p.id = s.pet_id`

const QUERIES: Record<string, QueryFn> = {
  // ── Consultation Queue ──────────────────────────────────────────
  "queue:consultation_sessions": async (client) => {
    const res = await client.query(
      `${SESSION_SELECT}
        WHERE s.tenant_id = $1 AND s.vet_id IS NULL AND s.status = 'booked'
        ORDER BY s.scheduled_at ASC NULLS LAST LIMIT 100`,
      [T()],
    )
    return shape(res.rows, SESSION_KEYS, () => ["claim"])
  },
  "queue:telemed_session_assignments": async (client) => {
    const res = await client.query(
      `SELECT a.id, a.created_at, a.session_id,
              fv.display_name AS from_vet_id, tv.display_name AS to_vet_id,
              a.assignment_type, a.status
         FROM clinical.telemed_session_assignments a
         LEFT JOIN clinical.veterinarians fv ON fv.id = a.from_vet_id
         LEFT JOIN clinical.veterinarians tv ON tv.id = a.to_vet_id
        WHERE a.tenant_id = $1
        ORDER BY a.created_at DESC LIMIT 100`,
      [T()],
    )
    return shape(res.rows, ["created_at", "session_id", "from_vet_id", "to_vet_id", "assignment_type", "status"])
  },

  // ── Consultations (mine) ────────────────────────────────────────
  "sessions:consultation_sessions": async (client, actor) => {
    const mine = actor.role === "vet" ? actor.vet.id : null
    const res = await client.query(
      `${SESSION_SELECT}
        WHERE s.tenant_id = $1 AND ($2::uuid IS NULL OR s.vet_id = $2::uuid)
        ORDER BY s.scheduled_at DESC NULLS LAST LIMIT 100`,
      [T(), mine],
    )
    const keys = [...SESSION_KEYS, "soap_finalized_at", "consent_at", "confirmed_by_vet_at"]
    return shape(res.rows, keys, (r) => {
      if (actor.role !== "vet") return []
      if (r.status === "booked") {
        const acts = ["start", "soap", "video"]
        if (!r.confirmed_by_vet_at) acts.unshift("confirm")
        acts.push("reschedule", "cancel")
        return acts
      }
      if (r.status === "in_progress") return ["soap", "video", "complete"]
      return []
    })
  },

  // ── AI Triage ───────────────────────────────────────────────────
  "triage:triage_sessions": async (client) => {
    const res = await client.query(
      `SELECT t.id, t.created_at, p.name AS pet_id,
              LEFT(t.symptoms_text, 140) AS symptoms_text,
              t.ai_urgency, t.ai_recommendation, t.escalated_to_booking
         FROM clinical.triage_sessions t
         LEFT JOIN public.crm_pets p ON p.id = t.pet_id
        WHERE t.tenant_id = $1
        ORDER BY t.created_at DESC LIMIT 100`,
      [T()],
    )
    return shape(res.rows, ["created_at", "pet_id", "symptoms_text", "ai_urgency", "ai_recommendation", "escalated_to_booking"])
  },
  "triage:vet_knowledge_base": async (client) => {
    // The knowledge base is a platform library: the seeded documents
    // ride the zero tenant, practices may add their own — the surface
    // shows the library a triage retrieval would see for this tenant,
    // never another tenant's additions.
    const res = await client.query(
      `SELECT id, title, category, species, source, is_active
         FROM clinical.vet_knowledge_base
        WHERE tenant_id = $1 OR tenant_id = '00000000-0000-0000-0000-000000000000'::uuid
        ORDER BY title ASC LIMIT 100`,
      [T()],
    )
    return shape(res.rows, ["title", "category", "species", "source", "is_active"])
  },
  "triage:triage_rate_limits": async (client) => {
    const res = await client.query(
      `SELECT id, created_at, ip_address::text AS ip_address
         FROM clinical.triage_rate_limits
        ORDER BY created_at DESC LIMIT 100`,
    )
    return shape(res.rows, ["created_at", "ip_address"])
  },

  // ── Prescriptions (vet) ─────────────────────────────────────────
  "prescriptions:prescriptions": async (client, actor) => {
    const mine = actor.role === "vet" ? actor.vet.id : null
    const res = await client.query(
      `SELECT rx.id, rx.created_at, rx.medication_name, rx.strength,
              rx.quantity, rx.refills_allowed, rx.pharmacy_partner, rx.status
         FROM clinical.prescriptions rx
         JOIN clinical.consultation_sessions s ON s.id = rx.session_id
        WHERE rx.tenant_id = $1 AND ($2::uuid IS NULL OR s.vet_id = $2::uuid)
        ORDER BY rx.created_at DESC LIMIT 100`,
      [T(), mine],
    )
    return shape(res.rows, ["created_at", "medication_name", "strength", "quantity", "refills_allowed", "pharmacy_partner", "status"])
  },

  // ── Pharmacy ────────────────────────────────────────────────────
  "pharmacy:prescriptions": async (client, actor) => {
    if (actor.role !== "pharmacy") return []
    const res = await client.query(
      `SELECT id, created_at, medication_name, strength, quantity,
              pharmacy_status, pharmacy_order_id, tracking_number
         FROM clinical.prescriptions
        WHERE tenant_id = $1 AND pharmacy_partner = $2 AND status <> 'written'
        ORDER BY created_at DESC LIMIT 100`,
      [T(), actor.partner.pharmacyName],
    )
    // §16.2 — the queue's actions, offered exactly where the
    // fulfillment state machine (prescriptions.ts advanceFulfillment
    // + fulfillment.ts verifyPrescriptionForFulfillment) can take
    // them, and only when the actor's action gate allows dispensing
    // work (action-gate.ts: "pharmacy.dispense" is native to the
    // partner's staff accounts; an admin can revoke it per user).
    // The routes enforce the same gate server-side; every act is
    // written to pharmacy_audit_log by the libs.
    const canDispense = await pharmacyActionAllowed(
      client,
      actor.authUserId,
      "pharmacy.dispense",
    )
    return shape(
      res.rows,
      ["created_at", "medication_name", "strength", "quantity", "pharmacy_status", "pharmacy_order_id", "tracking_number"],
      (r) => {
        if (!canDispense) return []
        switch (r.pharmacy_status) {
          case "transmitted":
            return ["rx_verify", "rx_accept"]
          case "accepted":
            return ["rx_verify", "rx_ship"]
          case "shipped":
            return ["rx_deliver"]
          default:
            return []
        }
      },
    )
  },
  "pharmacy:pharmacy_profiles": async (client, actor) => {
    if (actor.role !== "pharmacy") return []
    const res = await client.query(
      `SELECT id, pharmacy_name, license_number, license_state,
              license_expires_at, dea_number_on_file, status
         FROM clinical.pharmacy_profiles
        WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
      [T(), actor.partner.id],
    )
    return shape(res.rows, ["pharmacy_name", "license_number", "license_state", "license_expires_at", "dea_number_on_file", "status"])
  },
  "pharmacy:pharmacy_partner_applications": async (client, actor) => {
    if (actor.role !== "pharmacy") return []
    const res = await client.query(
      `SELECT id, created_at, pharmacy_name, pharmacist_name, partner_type,
              zip_codes_served, status
         FROM clinical.pharmacy_partner_applications
        WHERE tenant_id = $1 AND pharmacy_name = $2
        ORDER BY created_at DESC LIMIT 100`,
      [T(), actor.partner.pharmacyName],
    )
    return shape(res.rows, ["created_at", "pharmacy_name", "pharmacist_name", "partner_type", "zip_codes_served", "status"])
  },
  "pharmacy-audit:pharmacy_audit_log": async (client, actor) => {
    if (actor.role === "pharmacy") {
      const res = await client.query(
        `SELECT pal.id, pal.created_at, pal.action, pal.prescription_id,
                pal.patient_ref, pal.reason
           FROM clinical.pharmacy_audit_log pal
           LEFT JOIN clinical.prescriptions rx ON rx.id = pal.prescription_id
          WHERE pal.tenant_id = $1
            AND (pal.portal_user_id = $2::uuid OR rx.pharmacy_partner = $3)
          ORDER BY pal.created_at DESC LIMIT 100`,
        [T(), actor.partner.portalUserId, actor.partner.pharmacyName],
      )
      return shape(res.rows, ["created_at", "action", "prescription_id", "patient_ref", "reason"])
    }
    const res = await client.query(
      `SELECT id, created_at, action, prescription_id, patient_ref, reason
         FROM clinical.pharmacy_audit_log
        WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [T()],
    )
    return shape(res.rows, ["created_at", "action", "prescription_id", "patient_ref", "reason"])
  },

  // ── Referrals ───────────────────────────────────────────────────
  "referrals:telemed_referrals": async (client, actor) => {
    const mine = actor.role === "vet" ? actor.vet.id : null
    const res = await client.query(
      `SELECT r.id, r.created_at, p.name AS pet_id, r.specialty,
              LEFT(r.reason, 140) AS reason, r.urgency, r.status
         FROM clinical.telemed_referrals r
         LEFT JOIN public.crm_pets p ON p.id = r.pet_id
        WHERE r.tenant_id = $1 AND ($2::uuid IS NULL OR r.referring_vet_id = $2::uuid)
        ORDER BY r.created_at DESC LIMIT 100`,
      [T(), mine],
    )
    return shape(res.rows, ["created_at", "pet_id", "specialty", "reason", "urgency", "status"])
  },
  "referrals:vet_referrals": async (client) => {
    const res = await client.query(
      `SELECT id, practice_name, address_city, address_state, specialties,
              is_emergency, is_24hr, is_active
         FROM clinical.vet_referrals
        WHERE tenant_id = $1 AND is_active = true
          AND COALESCE(TRIM(practice_name), '') <> ''
          AND COALESCE(TRIM(website), '') <> ''
          AND phone IS NOT NULL AND length(phone) >= 10
        ORDER BY practice_name ASC LIMIT 100`,
      [T()],
    )
    return shape(res.rows, ["practice_name", "address_city", "address_state", "specialties", "is_emergency", "is_24hr", "is_active"])
  },

  // ── Patient Records (VCPRs) ─────────────────────────────────────
  "records:virtual_vcprs": async (client, actor) => {
    const mine = actor.role === "vet" ? actor.vet.id : null
    const res = await client.query(
      `SELECT vc.id, vc.established_at, ${CLIENT_NAME} AS client_id,
              p.name AS pet_id, vc.state_code, vc.expires_at, vc.is_active
         FROM clinical.virtual_vcprs vc
         LEFT JOIN public.customers c ON c.id = vc.client_id::text
         LEFT JOIN public.crm_pets p ON p.id = vc.pet_id
        WHERE vc.tenant_id = $1 AND ($2::uuid IS NULL OR vc.vet_id = $2::uuid)
        ORDER BY vc.established_at DESC LIMIT 100`,
      [T(), mine],
    )
    return shape(res.rows, ["established_at", "client_id", "pet_id", "state_code", "expires_at", "is_active"])
  },

  // ── Availability ────────────────────────────────────────────────
  "availability:vet_shifts": async (client, actor) => {
    const mine = actor.role === "vet" ? actor.vet.id : null
    const res = await client.query(
      `SELECT id, state_code, start_time, end_time, is_booked, consultation_id
         FROM clinical.vet_shifts
        WHERE tenant_id = $1 AND ($2::uuid IS NULL OR vet_id = $2::uuid)
        ORDER BY start_time DESC LIMIT 100`,
      [T(), mine],
    )
    return shape(res.rows, ["state_code", "start_time", "end_time", "is_booked", "consultation_id"])
  },

  // ── Credentials & Compliance ────────────────────────────────────
  "credentials:veterinarians": async (client, actor) => {
    const mine = actor.role === "vet" ? actor.vet.id : null
    const res = await client.query(
      `SELECT id, display_name, specialties, credential_status,
              credential_verified_at, malpractice_expires_at, status
         FROM clinical.veterinarians
        WHERE tenant_id = $1 AND ($2::uuid IS NULL OR id = $2::uuid)
        ORDER BY display_name ASC LIMIT 100`,
      [T(), mine],
    )
    return shape(res.rows, ["display_name", "specialties", "credential_status", "credential_verified_at", "malpractice_expires_at", "status"])
  },
  "credentials:veterinarian_licenses": async (client, actor) => {
    const mine = actor.role === "vet" ? actor.vet.id : null
    const res = await client.query(
      `SELECT id, state_code, license_number, license_status, issued_at,
              expires_at, verified_at
         FROM clinical.veterinarian_licenses
        WHERE tenant_id = $1 AND ($2::uuid IS NULL OR vet_id = $2::uuid)
        ORDER BY state_code ASC LIMIT 100`,
      [T(), mine],
    )
    return shape(res.rows, ["state_code", "license_number", "license_status", "issued_at", "expires_at", "verified_at"])
  },
  "credentials:state_vcpr_rules": async (client) => {
    // The rulebook is global (no tenant, no id — keyed by state_code).
    const res = await client.query(
      `SELECT state_code AS id, state_name, virtual_vcpr_allowed,
              requires_synchronous_video, max_antimicrobial_days,
              allows_controlled_substances, legal_reviewed
         FROM clinical.state_vcpr_rules
        ORDER BY state_name ASC LIMIT 100`,
    )
    return shape(res.rows, ["state_name", "virtual_vcpr_allowed", "requires_synchronous_video", "max_antimicrobial_days", "allows_controlled_substances", "legal_reviewed"])
  },
  "credentials:vet_partner_applications": async (client, actor) => {
    if (actor.role === "vet") {
      if (!actor.email) return []
      const res = await client.query(
        `SELECT id, created_at, practice_name, contact_name, partner_type, status
           FROM clinical.vet_partner_applications
          WHERE tenant_id = $1 AND email = $2
          ORDER BY created_at DESC LIMIT 100`,
        [T(), actor.email],
      )
      return shape(res.rows, ["created_at", "practice_name", "contact_name", "partner_type", "status"])
    }
    const res = await client.query(
      `SELECT id, created_at, practice_name, contact_name, partner_type, status
         FROM clinical.vet_partner_applications
        WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [T()],
    )
    return shape(res.rows, ["created_at", "practice_name", "contact_name", "partner_type", "status"])
  },
  "credentials:telemed_quality_flags": async (client, actor) => {
    const mine = actor.role === "vet" ? actor.vet.id : null
    const res = await client.query(
      `SELECT id, created_at, target_type, flag_type, severity, status
         FROM clinical.telemed_quality_flags
        WHERE tenant_id = $1 AND ($2::uuid IS NULL OR vet_id = $2::uuid)
        ORDER BY created_at DESC LIMIT 100`,
      [T(), mine],
    )
    return shape(res.rows, ["created_at", "target_type", "flag_type", "severity", "status"])
  },

  // ── Leads ───────────────────────────────────────────────────────
  "leads:vet_leads": async (client) => {
    const res = await client.query(
      `SELECT id, created_at, owner_name, pet_name, pet_species, urgency,
              sent_to_vet_at, status
         FROM clinical.vet_leads
        WHERE tenant_id = $1
        ORDER BY created_at DESC LIMIT 100`,
      [T()],
    )
    return shape(
      res.rows,
      ["created_at", "owner_name", "pet_name", "pet_species", "urgency", "sent_to_vet_at", "status"],
      (r) => (r.status === "responded" ? [] : ["lead_respond"]),
    )
  },

  // Referral deliveries (migration 20261145): the leads the platform
  // DELIVERED to a referral partner for their state — the vet's own
  // inbox (admin oversees all). Lifecycle sent → viewed → responded
  // lives on the delivery row (referral-delivery.ts); the row id IS
  // the delivery id the referral-inbox routes act on.
  "leads:vet_lead_deliveries": async (client, actor) => {
    if (actor.role === "pharmacy") return []
    const vetId = actor.role === "vet" ? actor.vet.id : null
    const res = await client.query(
      `SELECT d.id, d.sent_at, d.jurisdiction, d.status AS delivery_status,
              CASE d.status
                WHEN 'sent' THEN 'Sent to you'
                WHEN 'viewed' THEN 'Viewed'
                WHEN 'responded' THEN 'Responded'
                ELSE d.status
              END AS delivery_label,
              l.owner_name, l.pet_name, l.pet_species, l.urgency,
              COALESCE(v.display_name,
                       NULLIF(TRIM(COALESCE(v.first_name, '') || ' ' || COALESCE(v.last_name, '')), ''),
                       'Veterinarian') AS vet_name
         FROM clinical.vet_lead_deliveries d
         JOIN clinical.vet_leads l ON l.id = d.lead_id
         LEFT JOIN clinical.veterinarians v ON v.id = d.vet_id
        WHERE d.tenant_id = $1 AND ($2::uuid IS NULL OR d.vet_id = $2::uuid)
        ORDER BY d.sent_at DESC LIMIT 100`,
      [T(), vetId],
    )
    return shape(
      res.rows,
      ["sent_at", "owner_name", "pet_name", "pet_species", "urgency", "jurisdiction", "vet_name", "delivery_label"],
      (r) =>
        actor.role !== "vet"
          ? []
          : r.delivery_status === "sent"
            ? ["referral_view", "referral_respond"]
            : r.delivery_status === "viewed"
              ? ["referral_respond"]
              : [],
    )
  },

  // ── Insurance Claims ────────────────────────────────────────────
  "claims:telemed_insurance_claims": async (client, actor) => {
    const mine = actor.role === "vet" ? actor.vet.id : null
    const res = await client.query(
      `SELECT cl.id, cl.created_at, cl.insurer_name, cl.claim_number,
              cl.amount_claimed_cents, cl.amount_approved_cents, cl.status
         FROM clinical.telemed_insurance_claims cl
         JOIN clinical.consultation_sessions s ON s.id = cl.session_id
        WHERE cl.tenant_id = $1 AND ($2::uuid IS NULL OR s.vet_id = $2::uuid)
        ORDER BY cl.created_at DESC LIMIT 100`,
      [T(), mine],
    )
    return shape(res.rows, ["created_at", "insurer_name", "claim_number", "amount_claimed_cents", "amount_approved_cents", "status"])
  },
  // §7.2 — the insurance-partner register (reference data; the admin
  // desk maintains it). clinical.insurance_partners is live (verified
  // 2026-10-23), so this surface reads like every other: a database
  // error surfaces as an error, never a silent empty state. (The
  // pre-20261085 fail-soft catch was removed by the ship census.)
  "claims:insurance_partners": async (client) => {
    const res = await client.query(
      `SELECT id, name, status, contact_name, contact_email,
              contact_phone, website, claims_portal_url
         FROM clinical.insurance_partners
        WHERE tenant_id = $1
        ORDER BY (status = 'active') DESC, name ASC LIMIT 100`,
      [T()],
    )
    return shape(res.rows, ["name", "status", "contact_name", "contact_email", "contact_phone", "website", "claims_portal_url"])
  },

  // ── Incidents ───────────────────────────────────────────────────
  "incidents:telemed_incidents": async (client, actor) => {
    const res = await client.query(
      `SELECT id, created_at, incident_type, severity, reporter_type,
              contains_phi, status
         FROM clinical.telemed_incidents
        WHERE tenant_id = $1
          AND ($2::uuid IS NULL OR reporter_vet_id = $2::uuid OR reporter_user_id = $3::uuid)
        ORDER BY created_at DESC LIMIT 100`,
      [
        T(),
        actor.role === "vet" ? actor.vet.id : actor.role === "admin" ? null : "00000000-0000-0000-0000-000000000000",
        actor.authUserId,
      ],
    )
    return shape(res.rows, ["created_at", "incident_type", "severity", "reporter_type", "contains_phi", "status"])
  },

  // ── Dashboard profile cards ─────────────────────────────────────
  "dashboard:vet_profiles": async (client, actor) => {
    if (actor.role !== "vet" || !actor.authUserId) return []
    const res = await client.query(
      `SELECT id, license_number, license_state, license_expires_at,
              specialty, clinic_name, status
         FROM clinical.vet_profiles
        WHERE tenant_id = $1
          AND (portal_user_id = $2::uuid
               OR portal_user_id IN (SELECT id FROM public.portal_users WHERE user_id = $2::uuid))
        LIMIT 1`,
      [T(), actor.authUserId],
    )
    return shape(res.rows, ["license_number", "license_state", "license_expires_at", "specialty", "clinic_name", "status"])
  },

  // ── Billing & Payouts ───────────────────────────────────────────
  "billing:consultation_payments": async (client, actor) => {
    const mine = actor.role === "vet" ? actor.vet.id : null
    const res = await client.query(
      `SELECT pay.id, pay.created_at, pay.session_id, pay.amount_cents,
              pay.vet_payout_cents, pay.platform_fee_cents, pay.status
         FROM clinical.consultation_payments pay
         JOIN clinical.consultation_sessions s ON s.id = pay.session_id
        WHERE pay.tenant_id = $1 AND ($2::uuid IS NULL OR s.vet_id = $2::uuid)
        ORDER BY pay.created_at DESC LIMIT 100`,
      [T(), mine],
    )
    return shape(res.rows, ["created_at", "session_id", "amount_cents", "vet_payout_cents", "platform_fee_cents", "status"])
  },
}

export async function getWorkbenchSurface(
  client: pg.Client,
  actor: WorkbenchActor,
  section: string,
  table: string,
): Promise<WorkbenchRow[] | null> {
  const fn = QUERIES[`${section}:${table}`]
  if (!fn) return null
  return fn(client, actor)
}
