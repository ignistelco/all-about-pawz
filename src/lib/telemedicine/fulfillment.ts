import "server-only"
import type pg from "pg"
import { MASTER_TENANT, type TelemedIdentity } from "@/lib/telemedicine/customer"
import {
  getVetPrescription,
  type PharmacyPartner,
  type TelemedVetActor,
  type VetPrescription,
} from "@/lib/telemedicine/prescriptions"
import {
  isIncidentSeverity,
  type TelemedIncident,
} from "@/lib/telemedicine/quality"
import {
  requestIp,
  requestUserAgent,
  writePharmacyAudit,
  writeTelemedAudit,
} from "@/lib/telemedicine/audit"

// ============================================================================
// telemedicine/fulfillment.ts — Telemedicine §16 FULFILLMENT remainder
// (the platform-side leaves module 4 left standing). Everything below was
// read FIRSTHAND from the live schema + code this run (information_schema
// / pg_constraint foreground reads), not inferred:
//
//   The tree (§16, verbatim):
//     16.1 Rx routing (client choice / best price / nearest) ⚡ M11,M14 P1
//     16.2 Pharmacy Rx queue (accept / reject / transfer)    ⚡ M11,M14 P1
//     16.3 Verification & substitution rules                 ⚡ M11    P1
//     16.4 Pick-up, delivery & tracking                      ⚡ M14    P1
//     16.5 Auto-refill & subscription orders                 ⚡ M3,M14 P2
//     16.6 Out-of-stock / backorder handling                 ⚡ M14    P2
//     16.7 Returns, recalls & adverse-event reports          ⚡ M13,M14 P2
//
//   Sunny's addendum (2026-10-14, verbatim): "§16.1 routing rules,
//   §16.2 queue, §16.6 backorder logic → **the partner owns these**."
//   and the model: "ONE national fulfillment partner — the vet clicks
//   'Send to Pharmacy' and the partner ships overnight (FedEx). Not a
//   multi-pharmacy marketplace."
//
// PER-LEAF DISPOSITIONS (this run's census):
//   16.1 PARTNER-OWNED (addendum). The platform's routing act under the
//        collapsed model is module 4's send: getFulfillmentPartner
//        resolves the tenant's ONE partner record and stamps
//        pharmacy_partner at transmission. No multi-pharmacy routing
//        (client choice / best price / nearest) exists to build — the
//        addendum retired it. Census only.
//   16.2 PARTNER-OWNED (addendum). The platform's record read exists:
//        listPartnerQueue + GET /api/telemed/pharmacy/queue (module 4).
//        Census only.
//   16.3 IN SCOPE — SPLIT. His text names the leaf and nothing more
//        (no rule text in the tree, the data graph, or the original
//        feature tree). The all-schema column sweep (foreground) finds
//        NO substitution or verification representation on any telemed
//        store: prescriptions carries no dispensed-as / substituted-
//        with fields, and mutating medication_name/strength would
//        falsify the prescribing vet's authored record — SUBSTITUTION
//        IS A STORE GAP, named for Sunny's schema call, NOT built.
//        VERIFICATION has a designed home: pharmacy_audit_log is the
//        Rx-action record (§20.4 "Audit log (every Rx action)"), so
//        the partner's verification of an Rx before dispensing is
//        built here as a RECORDED partner act on that store
//        (action 'prescription.fulfillment_verified') with the state
//        surfaced on the entitled fulfillment reads. No ordering rule
//        (verify-before-accept) is enforced: his text states none.
//   16.4 WIRED by module 4 + §19, except pick-up. Delivery/tracking:
//        the partner records progression accept → shipped (tracking_
//        number REQUIRED, recorded as DATA — no carrier is called) →
//        delivered (status 'fulfilled'); the vet read (listVet
//        Prescriptions) and the owner read (listMyPrescriptions) both
//        carry pharmacy_status + tracking_number. PICK-UP has NO
//        representation in any store and no path in the addendum's
//        model (a national partner shipping FedEx overnight) — named,
//        not built.
//   16.5 MONEY-TAGGED (⚡ M3) — census only, per the track's money
//        order. What exists: refills_allowed on the Rx + the owner's
//        refill REQUEST leg (§19.4: pharmacy_status 'refill_requested',
//        refused honestly when no refills are on file). The auto-refill
//        machinery itself (scheduled re-orders, subscription orders,
//        charges) rides §8's money build in the decided Connect
//        architecture. Nothing money-moving is built here.
//   16.6 PARTNER-OWNED (addendum, verbatim above). Census only.
//   16.7 SPLIT. ADVERSE-EVENT REPORTS — BUILT here: the designed store
//        already exists and was built for exactly these reporters.
//        telemed_incidents (foreground pg_constraint read):
//        reporter_type CHECK = vet | pharmacy | customer | staff |
//        system; prescription_id FK → prescriptions (SET NULL);
//        incident_type free text; severity CHECK low | medium | high |
//        critical; status CHECK open | under_review | resolved |
//        closed. §11.3 built the VET door (quality.ts reportIncident,
//        reporter_type 'vet') + the admin review lifecycle — but no
//        pharmacy or customer writer existed anywhere. §16.7's
//        adverse-event leaf is the fulfillment-side face of that SAME
//        store (one incident store, reporter doors per party — the
//        CHECK's vocabulary is the design), so this module files
//        incident_type 'adverse_event' reports from the two remaining
//        entitled reporters — the dispensing partner and the owning
//        customer — into it, where §11's admin review already works
//        them. RETURNS: no telemed returns representation exists (the
//        ERP return stores are commerce goods, not dispensed Rx) —
//        STORE GAP, named. RECALLS: no recall store or hold flag
//        exists for prescriptions (status CHECK is exactly written |
//        transmitted | fulfilled | cancelled | expired — no hold
//        state); the data graph's "Safety recalls" arrow is an Admin
//        A3 → Seller Portal governance item, not telemed fulfillment —
//        STORE GAP, named for Sunny's schema call. Nothing invented.
//
//   Actors & scopes (the relationship carries every read):
//     * the partner acts through resolvePharmacyActor and touches ONLY
//       prescriptions routed to their pharmacy record
//       (pharmacy_partner = their pharmacy_profiles.pharmacy_name —
//       module 4's routing stamp).
//     * the prescribing vet reads fulfillment state ONLY on their own
//       consults' prescriptions (getVetPrescription's session join).
//     * the owning customer acts ONLY on prescriptions under THEIR
//       consults (consultation_sessions.client_id = their
//       crm_customers.id — §19's ownership join).
//   An adverse-event description is the reporter's own words about an
//   identified patient's reaction: contains_phi is stamped TRUE on
//   both doors (the platform's HIPAA-standard posture — §11's vet door
//   takes the flag from its caller; these doors concern an identified
//   pet's health event by construction).
//
//   Audit — verification writes pharmacy_audit_log (the Rx-action
//   store, via writePharmacyAudit); adverse-event filings append
//   telemed_audit_log 'incident.reported' (the §11 vocabulary —
//   actor_type tells the reporter apart), keyed on the consult session.
// ============================================================================

const RX_SELECT = `
  SELECT rx.id, rx.session_id, rx.vcpr_id, rx.vcpr_type, rx.medication_name,
         rx.strength, rx.quantity, rx.refills_allowed, rx.days_supply,
         rx.sig_instructions, rx.is_controlled_substance,
         rx.is_extra_label_use, rx.is_compounded, rx.prescribed_under_state,
         rx.status, rx.pharmacy_partner, rx.pharmacy_status,
         rx.pharmacy_order_id, rx.tracking_number, rx.created_at,
         rx.updated_at, s.pet_id::text AS pet_id, s.patient_state
    FROM clinical.prescriptions rx
    JOIN clinical.consultation_sessions s ON s.id = rx.session_id`

function shapeRx(r: any): VetPrescription {
  return {
    id: r.id,
    sessionId: r.session_id,
    vcprId: r.vcpr_id ?? null,
    vcprType: r.vcpr_type,
    medicationName: r.medication_name,
    strength: r.strength ?? null,
    quantity: r.quantity,
    refillsAllowed: r.refills_allowed,
    daysSupply: r.days_supply,
    sigInstructions: r.sig_instructions,
    isControlledSubstance: r.is_controlled_substance === true,
    isExtraLabelUse: r.is_extra_label_use === true,
    isCompounded: r.is_compounded === true,
    prescribedUnderState: String(r.prescribed_under_state || "").trim(),
    status: r.status,
    pharmacyPartner: r.pharmacy_partner ?? null,
    pharmacyStatus: r.pharmacy_status ?? null,
    pharmacyOrderId: r.pharmacy_order_id ?? null,
    trackingNumber: r.tracking_number ?? null,
    petId: r.pet_id,
    patientState: String(r.patient_state || "").trim(),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** One prescription routed to THIS partner record (their fulfillment scope). */
async function getPartnerPrescription(
  client: pg.Client,
  partner: PharmacyPartner,
  rxId: string,
): Promise<VetPrescription | null> {
  const res = await client.query(
    `${RX_SELECT}
      WHERE rx.tenant_id = $1 AND rx.id = $2::uuid AND rx.pharmacy_partner = $3
      LIMIT 1`,
    [MASTER_TENANT(), rxId, partner.pharmacyName],
  )
  return res.rows[0] ? shapeRx(res.rows[0]) : null
}

/** One of the customer's own prescriptions (ownership via the session join). */
async function getCustomerPrescription(
  client: pg.Client,
  identity: TelemedIdentity,
  rxId: string,
): Promise<VetPrescription | null> {
  if (!identity.crmCustomerId) return null
  const res = await client.query(
    `${RX_SELECT}
      WHERE rx.tenant_id = $1 AND rx.id = $2::uuid AND s.client_id = $3::uuid
      LIMIT 1`,
    [MASTER_TENANT(), rxId, identity.crmCustomerId],
  )
  return res.rows[0] ? shapeRx(res.rows[0]) : null
}

// ---------------------------------------------------------------------------
// §16.3 — partner verification (recorded on pharmacy_audit_log)
// ---------------------------------------------------------------------------

export interface RxVerification {
  verifiedAt: string
  verifiedByPortalUserId: string
  note: string | null
}

/** The verification state of one Rx, derived from the Rx-action record. */
export async function getRxVerification(
  client: pg.Client,
  rxId: string,
): Promise<RxVerification | null> {
  const res = await client.query(
    `SELECT portal_user_id::text AS portal_user_id, reason, created_at
       FROM clinical.pharmacy_audit_log
      WHERE tenant_id = $1 AND prescription_id = $2::uuid
        AND action = 'prescription.fulfillment_verified'
      ORDER BY created_at DESC LIMIT 1`,
    [MASTER_TENANT(), rxId],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    verifiedAt: r.created_at,
    verifiedByPortalUserId: r.portal_user_id,
    note: r.reason ?? null,
  }
}

export type VerifyRxResult =
  | {
      ok: true
      alreadyVerified: boolean
      verification: RxVerification
      prescription: VetPrescription
    }
  | {
      ok: false
      error: "not_found" | "bad_transition"
      status?: string
      pharmacyStatus?: string | null
    }

/**
 * §16.3 — the partner records that they verified a prescription routed
 * to them (pharmacist verification before dispensing). A recorded act
 * on pharmacy_audit_log, not a state move: the Rx's own lifecycle is
 * module 4's. Verifiable while the fulfillment is pre-shipment
 * (pharmacy_status 'transmitted' or 'accepted'); re-verifying returns
 * the standing record and writes nothing twice.
 */
export async function verifyPrescriptionForFulfillment(
  client: pg.Client,
  partner: PharmacyPartner,
  actorAuthUserId: string | null,
  req: Request,
  rxId: string,
  note?: string | null,
): Promise<VerifyRxResult> {
  const rx = await getPartnerPrescription(client, partner, rxId)
  if (!rx) return { ok: false, error: "not_found" }
  if (
    rx.status !== "transmitted" ||
    (rx.pharmacyStatus !== "transmitted" && rx.pharmacyStatus !== "accepted")
  ) {
    return {
      ok: false,
      error: "bad_transition",
      status: rx.status,
      pharmacyStatus: rx.pharmacyStatus,
    }
  }
  const existing = await getRxVerification(client, rxId)
  if (existing) {
    return { ok: true, alreadyVerified: true, verification: existing, prescription: rx }
  }
  const cleanNote = String(note || "").trim().slice(0, 500)
  await writePharmacyAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId ?? partner.portalUserId,
    actorType: "pharmacy",
    action: "prescription.fulfillment_verified",
    prescriptionId: rxId,
    patientRef: rx.petId,
    reason:
      cleanNote ||
      `verified for fulfillment by partner "${partner.pharmacyName}"`,
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  const verification = await getRxVerification(client, rxId)
  if (!verification) return { ok: false, error: "not_found" }
  return { ok: true, alreadyVerified: false, verification, prescription: rx }
}

// ---------------------------------------------------------------------------
// §16.7 — adverse-event reports (telemed_incidents, reporter doors)
// ---------------------------------------------------------------------------

const INCIDENT_SELECT = `
  SELECT id, session_id::text AS session_id,
         prescription_id::text AS prescription_id, reporter_type,
         reporter_vet_id::text AS reporter_vet_id,
         reporter_user_id::text AS reporter_user_id, incident_type,
         severity, description, contains_phi, status,
         reviewed_by::text AS reviewed_by, reviewed_at, resolution_notes,
         created_at, updated_at
    FROM clinical.telemed_incidents`

function shapeIncident(r: any): TelemedIncident {
  return {
    id: r.id,
    sessionId: r.session_id ?? null,
    prescriptionId: r.prescription_id ?? null,
    reporterType: r.reporter_type,
    reporterVetId: r.reporter_vet_id ?? null,
    reporterUserId: r.reporter_user_id ?? null,
    incidentType: r.incident_type,
    severity: r.severity,
    description: r.description,
    containsPhi: r.contains_phi === true,
    status: r.status,
    reviewedBy: r.reviewed_by ?? null,
    reviewedAt: r.reviewed_at ?? null,
    resolutionNotes: r.resolution_notes ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Every adverse-event report filed against one prescription. */
export async function listAdverseEventsForRx(
  client: pg.Client,
  rxId: string,
): Promise<TelemedIncident[]> {
  const res = await client.query(
    `${INCIDENT_SELECT}
      WHERE tenant_id = $1 AND prescription_id = $2::uuid
        AND incident_type = 'adverse_event'
      ORDER BY created_at DESC LIMIT 100`,
    [MASTER_TENANT(), rxId],
  )
  return res.rows.map(shapeIncident)
}

export interface FileAdverseEventInput {
  severity: string
  description: string
}

export type FileAdverseEventResult =
  | { ok: true; incident: TelemedIncident }
  | {
      ok: false
      error: "not_found" | "not_reportable" | "bad_severity" | "description_required"
      status?: string
    }

async function insertAdverseEvent(
  client: pg.Client,
  actorType: "pharmacy" | "pet_owner",
  reporterType: "pharmacy" | "customer",
  reporterUserId: string | null,
  actorAuthUserId: string | null,
  req: Request,
  rx: VetPrescription,
  input: FileAdverseEventInput,
): Promise<FileAdverseEventResult> {
  const severity = String(input.severity || "").trim()
  if (!isIncidentSeverity(severity)) return { ok: false, error: "bad_severity" }
  const description = String(input.description || "").trim().slice(0, 4000)
  if (description.length < 3) return { ok: false, error: "description_required" }
  const ins = await client.query(
    `INSERT INTO clinical.telemed_incidents
       (tenant_id, session_id, prescription_id, reporter_type,
        reporter_vet_id, reporter_user_id, incident_type, severity,
        description, contains_phi, status)
     VALUES ($1, $2::uuid, $3::uuid, $4, NULL, $5::uuid, 'adverse_event',
             $6, $7, TRUE, 'open')
     RETURNING id`,
    [
      MASTER_TENANT(),
      rx.sessionId,
      rx.id,
      reporterType,
      reporterUserId,
      severity,
      description,
    ],
  )
  const incidentId = ins.rows[0]?.id
  if (!incidentId) return { ok: false, error: "not_found" }
  const got = await client.query(
    `${INCIDENT_SELECT} WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
    [MASTER_TENANT(), incidentId],
  )
  const incident = shapeIncident(got.rows[0])
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType,
    action: "incident.reported",
    consultationSessionId: rx.sessionId,
    patientRef: rx.petId,
    reason: `adverse-event report (${severity}) filed by ${reporterType} against prescription ${rx.id}`,
    details: {
      incidentId: incident.id,
      incidentType: incident.incidentType,
      severity: incident.severity,
      status: incident.status,
      prescriptionId: rx.id,
      containsPhi: true,
      reporterType,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true, incident }
}

/**
 * §16.7 — the dispensing partner files an adverse-event report against
 * a prescription routed to them (in their hands or already fulfilled).
 * A merely-written Rx never reached the partner and cannot be reported
 * on by them.
 */
export async function filePartnerAdverseEvent(
  client: pg.Client,
  partner: PharmacyPartner,
  actorAuthUserId: string | null,
  req: Request,
  rxId: string,
  input: FileAdverseEventInput,
): Promise<FileAdverseEventResult> {
  const rx = await getPartnerPrescription(client, partner, rxId)
  if (!rx) return { ok: false, error: "not_found" }
  if (rx.status !== "transmitted" && rx.status !== "fulfilled") {
    return { ok: false, error: "not_reportable", status: rx.status }
  }
  return insertAdverseEvent(
    client,
    "pharmacy",
    "pharmacy",
    partner.portalUserId,
    actorAuthUserId ?? partner.portalUserId,
    req,
    rx,
    input,
  )
}

/**
 * §16.7 — the owning customer files an adverse-event report against
 * their own FULFILLED prescription (the medication was delivered; an
 * in-flight or unwritten Rx has nothing to react to yet).
 */
export async function fileCustomerAdverseEvent(
  client: pg.Client,
  identity: TelemedIdentity,
  actorAuthUserId: string | null,
  req: Request,
  rxId: string,
  input: FileAdverseEventInput,
): Promise<FileAdverseEventResult> {
  const rx = await getCustomerPrescription(client, identity, rxId)
  if (!rx) return { ok: false, error: "not_found" }
  if (rx.status !== "fulfilled") {
    return { ok: false, error: "not_reportable", status: rx.status }
  }
  return insertAdverseEvent(
    client,
    "pet_owner",
    "customer",
    actorAuthUserId,
    actorAuthUserId,
    req,
    rx,
    input,
  )
}

// ---------------------------------------------------------------------------
// Fulfillment detail reads (Rx + verification + adverse events)
// ---------------------------------------------------------------------------

export interface FulfillmentDetail {
  prescription: VetPrescription
  verification: RxVerification | null
  adverseEvents: TelemedIncident[]
}

/** The partner's fulfillment detail for one of their routed prescriptions. */
export async function getPartnerFulfillmentDetail(
  client: pg.Client,
  partner: PharmacyPartner,
  rxId: string,
): Promise<FulfillmentDetail | null> {
  const rx = await getPartnerPrescription(client, partner, rxId)
  if (!rx) return null
  const [verification, adverseEvents] = await Promise.all([
    getRxVerification(client, rxId),
    listAdverseEventsForRx(client, rxId),
  ])
  return { prescription: rx, verification, adverseEvents }
}

/** The prescribing vet's fulfillment detail for one of their own Rx. */
export async function getVetFulfillmentDetail(
  client: pg.Client,
  vet: TelemedVetActor,
  rxId: string,
): Promise<FulfillmentDetail | null> {
  const rx = await getVetPrescription(client, vet, rxId)
  if (!rx) return null
  const [verification, adverseEvents] = await Promise.all([
    getRxVerification(client, rxId),
    listAdverseEventsForRx(client, rxId),
  ])
  return { prescription: rx, verification, adverseEvents }
}

/** The partner's own filed adverse-event reports (their reporter record). */
export async function listPartnerAdverseEvents(
  client: pg.Client,
  partner: PharmacyPartner,
): Promise<TelemedIncident[]> {
  const res = await client.query(
    `${INCIDENT_SELECT}
      WHERE tenant_id = $1 AND reporter_type = 'pharmacy'
        AND reporter_user_id = $2::uuid AND incident_type = 'adverse_event'
      ORDER BY created_at DESC LIMIT 100`,
    [MASTER_TENANT(), partner.portalUserId],
  )
  return res.rows.map(shapeIncident)
}

/** The customer's own filed adverse-event reports, on their own Rx only. */
export async function listCustomerAdverseEventsForRx(
  client: pg.Client,
  identity: TelemedIdentity,
  rxId: string,
): Promise<TelemedIncident[] | null> {
  const rx = await getCustomerPrescription(client, identity, rxId)
  if (!rx) return null
  const all = await listAdverseEventsForRx(client, rxId)
  return all.filter((i) => i.reporterType === "customer")
}
