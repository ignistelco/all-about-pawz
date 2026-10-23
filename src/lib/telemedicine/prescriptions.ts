import "server-only"
import { cookies } from "next/headers"
import type pg from "pg"
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  sessionFromPayload,
} from "@/lib/pawz-auth"
import { MASTER_TENANT, getVcprRule, type VcprRule } from "@/lib/telemedicine/customer"
import {
  writePharmacyAudit,
  requestIp,
  requestUserAgent,
} from "@/lib/telemedicine/audit"

// ============================================================================
// telemedicine/prescriptions.ts — Telemedicine Module 4: PRESCRIPTIONS →
// PHARMACY → FULFILLMENT (tree §4.1, §6.2, §6.3, §6.4; fulfillment per
// Sunny's 2026-10-14 addendum: ONE national fulfillment partner — the vet
// clicks "Send to Pharmacy", the partner ships overnight via FedEx).
//
// This lib is the prescriptions store's FIRST writer. Everything below was
// read from the live schema (information_schema, 2026-10-14), not inferred:
//
//   prescriptions — tenant_id, session_id (FK → consultation_sessions),
//     vcpr_id (FK → virtual_vcprs), product_id, medication_name, strength,
//     quantity, refills_allowed, days_supply, sig_instructions,
//     is_controlled_substance, is_extra_label_use, is_compounded,
//     prescribed_under_state (char 2), vcpr_type, pharmacy_partner,
//     pharmacy_order_id, pharmacy_status, tracking_number, status.
//     status CHECK: written | transmitted | fulfilled | cancelled | expired.
//     The CHECK vocabulary IS the lifecycle: an Rx is WRITTEN by its vet,
//     TRANSMITTED to the partner, FULFILLED when the partner completes it.
//     Partner-side stages ride pharmacy_status (the routing-stage field
//     the §19 customer routes already write: 'transfer_requested',
//     'refill_requested'): this module writes 'transmitted' at send, then
//     'accepted' → 'shipped' (tracking_number stamped) → 'delivered'
//     (which also flips status to 'fulfilled'). No carrier API exists or
//     is faked — tracking numbers are DATA the partner records.
//
//   The partner — clinical.pharmacy_profiles is the partner's record (§1.7's
//   packet lives there per the addendum: license, DEA, Vet-VIPPS,
//   insurance, W-9). Under the single-partner ruling a tenant has ONE
//   fulfillment partner record; resolution takes the tenant's earliest
//   pharmacy_profiles row. NO row → sending refuses honestly: there is
//   no partner to send to until the partner agreement/onboarding lands.
//
//   §6.2 CONTROLLED SUBSTANCES — the tree's text, verbatim: "Controlled
//   substances (gated, DEA-verified pharmacies only)". That sentence is
//   the gate his text states: a controlled-substance prescription may
//   be TRANSMITTED only to a DEA-verified pharmacy. DEA-verified is
//   read from the partner record's §1.7 packet: dea_number_on_file AND
//   a dea_number present AND its registration unexpired (dea_expires_at
//   null or >= today). The gate is enforced at TRANSMISSION (the only
//   point a pharmacy is involved).
//
//   STATE FLAG (BL-14 / §21.3, enforced 2026-10-23): the prescribed-
//   under state's rule row ALSO gates transmission and authoring now.
//   At census the state_vcpr_rules.allows_controlled_substances flag
//   was display-only, enforced NOWHERE, and this file's first writer
//   deliberately left it uninvoked pending a ruling. The owner's
//   2026-10-23 ruling closed that question — everything in the
//   document is a build item, and a state rule that forbids
//   controlled substances is law data the platform holds, not a
//   display decoration. So: a controlled Rx whose prescribed-under
//   state's SEEDED rule row sets allows_controlled_substances = false
//   refuses transmission (controlled_barred_by_state), and the
//   sibling allowances gate at AUTHORING: a compounded Rx where the
//   state bars compounding (compounding_barred_by_state) and an
//   extra-label Rx where the state bars extra-label use
//   (extra_label_barred_by_state) refuse to be written. A state with
//   no rule row bars nothing — an absent row is not a law. If a rule
//   row is wrong, the correction seat is the §21 surface (the rules
//   read + the legal-review desk), not silence at the gate.
//
//   vcpr_type — prescriptions.vcpr_type is NOT NULL free text; no code or
//   tree anywhere names its values, so this first writer sets the
//   vocabulary from the data: 'virtual' when the Rx rides an established
//   virtual_vcprs record (session.vcpr_id, copied onto the Rx), and
//   'consult_established' when the consult itself established the VCPR
//   under the state rule (§2.1 intake "captures and logs VCPR per
//   state"; the §19 booking gate ran that rule). Flagged for Sunny's
//   ratification in the module report.
//
//   Actors — a vet acts through veterinarians.user_id = their auth user
//   id (the roster record consultation_sessions.vet_id FKs to); a vet
//   may author/send/cancel ONLY on their own consults' prescriptions
//   (enforced in SQL through the session join). The partner acts through
//   pharmacy_profiles.portal_user_id and may advance ONLY prescriptions
//   routed to their own pharmacy record.
//
//   Audit — EVERY mutation writes pharmacy_audit_log through
//   writePharmacyAudit (audit.ts — the store's established writer, HIPAA
//   standard: actor ID-tagged): prescription.authored /
//   prescription.transmitted / prescription.cancelled /
//   prescription.fulfillment_accepted / _shipped / _delivered.
//   A §6.2 refusal is not a mutation and writes no row (audit.ts's line:
//   mutations, materializations, disclosures are logged).
// ============================================================================

export interface TelemedVetActor {
  id: string
  displayName: string
  credentialStatus: string
  status: string
}

export interface PharmacyPartner {
  id: string
  portalUserId: string
  pharmacyName: string
  deaVerified: boolean
  deaOnFile: boolean
  deaNumberPresent: boolean
  deaExpired: boolean
}

/** The signed-in user from the pawz-auth session cookie (no identity resolution). */
export async function rxSessionUser(): Promise<{
  email?: string | null
  authUserId?: string | null
} | null> {
  const cookieStore = await cookies()
  const payload = verifySessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value)
  const user = payload ? sessionFromPayload(payload) : null
  if (!user || !user.email) return null
  return user as { email?: string | null; authUserId?: string | null }
}

/** The caller's telemedicine roster record (veterinarians.user_id = auth id). */
export async function resolveTelemedVet(
  client: pg.Client,
  authUserId?: string | null,
): Promise<TelemedVetActor | null> {
  if (!authUserId) return null
  const res = await client.query(
    `SELECT id, display_name, first_name, last_name, credential_status, status
       FROM clinical.veterinarians
      WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
    [MASTER_TENANT(), authUserId],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    id: r.id,
    displayName:
      r.display_name ||
      `${r.first_name || ""} ${r.last_name || ""}`.trim() ||
      "Veterinarian",
    credentialStatus: r.credential_status,
    status: r.status,
  }
}

function shapePartner(r: any): PharmacyPartner {
  const deaOnFile = r.dea_number_on_file === true
  const deaNumberPresent = Boolean(String(r.dea_number || "").trim())
  const deaExpired = r.dea_expires_at
    ? new Date(r.dea_expires_at).getTime() < Date.now()
    : false
  return {
    id: r.id,
    portalUserId: r.portal_user_id,
    pharmacyName: r.pharmacy_name || "Fulfillment partner",
    deaVerified: deaOnFile && deaNumberPresent && !deaExpired,
    deaOnFile,
    deaNumberPresent,
    deaExpired,
  }
}

const PARTNER_COLS = `id, portal_user_id, pharmacy_name, dea_number_on_file,
  dea_number, dea_expires_at, status`

/**
 * THE fulfillment partner for the tenant — the single partner record the
 * addendum's model runs on (earliest pharmacy_profiles row). Null when no
 * partner record exists yet.
 */
export async function getFulfillmentPartner(
  client: pg.Client,
): Promise<PharmacyPartner | null> {
  const res = await client.query(
    `SELECT ${PARTNER_COLS} FROM clinical.pharmacy_profiles
      WHERE tenant_id = $1 ORDER BY created_at ASC LIMIT 1`,
    [MASTER_TENANT()],
  )
  return res.rows[0] ? shapePartner(res.rows[0]) : null
}

/** The partner-side actor: the caller's own pharmacy_profiles record. */
export async function resolvePharmacyActor(
  client: pg.Client,
  authUserId?: string | null,
): Promise<PharmacyPartner | null> {
  if (!authUserId) return null
  const res = await client.query(
    `SELECT ${PARTNER_COLS} FROM clinical.pharmacy_profiles
      WHERE tenant_id = $1 AND portal_user_id = $2::uuid LIMIT 1`,
    [MASTER_TENANT(), authUserId],
  )
  return res.rows[0] ? shapePartner(res.rows[0]) : null
}

export interface VetPrescription {
  id: string
  sessionId: string
  vcprId: string | null
  vcprType: string
  medicationName: string
  strength: string | null
  quantity: number
  refillsAllowed: number
  daysSupply: number
  sigInstructions: string
  isControlledSubstance: boolean
  isExtraLabelUse: boolean
  isCompounded: boolean
  prescribedUnderState: string
  status: string
  pharmacyPartner: string | null
  pharmacyStatus: string | null
  pharmacyOrderId: string | null
  trackingNumber: string | null
  petId: string
  patientState: string
  createdAt: string
  updatedAt: string
}

const VET_RX_SELECT = `
  SELECT rx.id, rx.session_id, rx.vcpr_id, rx.vcpr_type, rx.medication_name,
         rx.strength, rx.quantity, rx.refills_allowed, rx.days_supply,
         rx.sig_instructions, rx.is_controlled_substance,
         rx.is_extra_label_use, rx.is_compounded, rx.prescribed_under_state,
         rx.status, rx.pharmacy_partner, rx.pharmacy_status,
         rx.pharmacy_order_id, rx.tracking_number, rx.created_at,
         rx.updated_at, s.pet_id::text AS pet_id, s.patient_state
    FROM clinical.prescriptions rx
    JOIN clinical.consultation_sessions s ON s.id = rx.session_id`

function shapeVetRx(r: any): VetPrescription {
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

/** §6.2 + state-rule facts shown at authoring/send time (data, not policy). */
export interface RxGateFacts {
  isControlledSubstance: boolean
  partner: { name: string; deaVerified: boolean } | null
  /** §6.2's gate outcome for transmission right now — BOTH gates. */
  transmissionAllowed: boolean
  gateRule: string
  stateRule: VcprRule | null
  /**
   * The prescribed-under state's rule forbids controlled substances
   * outright (allows_controlled_substances = false on a seeded row).
   * Enforced at transmission since BL-14/§6.2 (2026-10-23) — see the
   * header. A state with NO rule row does not bar: an absent row is
   * not a law.
   */
  stateBarsControlledSubstances: boolean
}

const SECTION_62_RULE =
  "§6.2 Controlled substances (gated, DEA-verified pharmacies only, and only where the prescribed-under state allows them)"

async function gateFacts(
  client: pg.Client,
  isControlledSubstance: boolean,
  prescribedUnderState: string,
): Promise<RxGateFacts> {
  const partner = await getFulfillmentPartner(client)
  const stateRule = await getVcprRule(client, prescribedUnderState)
  const stateBarsControlledSubstances =
    isControlledSubstance &&
    stateRule !== null &&
    stateRule.allowsControlledSubstances === false
  const transmissionAllowed = stateBarsControlledSubstances
    ? false
    : !isControlledSubstance
      ? partner !== null
      : partner !== null && partner.deaVerified
  return {
    isControlledSubstance,
    partner: partner
      ? { name: partner.pharmacyName, deaVerified: partner.deaVerified }
      : null,
    transmissionAllowed,
    gateRule: SECTION_62_RULE,
    stateRule,
    stateBarsControlledSubstances,
  }
}

export interface AuthorRxInput {
  sessionId: string
  medicationName: string
  strength?: string | null
  productId?: string | null
  quantity: number
  refillsAllowed?: number
  daysSupply: number
  sigInstructions: string
  isControlledSubstance?: boolean
  isExtraLabelUse?: boolean
  isCompounded?: boolean
}

export type AuthorRxResult =
  | { ok: true; prescription: VetPrescription; gate: RxGateFacts }
  | {
      ok: false
      error:
        | "consult_not_found"
        | "consult_not_completed"
        | "compounding_barred_by_state"
        | "extra_label_barred_by_state"
      status?: string
    }

/**
 * Author a prescription from a COMPLETED consult (§6.3's input side).
 * The consult must be the vet's own and completed — prescribing rides a
 * finished clinical encounter. VCPR fields are copied from the consult
 * record, never re-asserted by the caller.
 */
export async function authorPrescription(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  input: AuthorRxInput,
): Promise<AuthorRxResult> {
  const sRes = await client.query(
    `SELECT id, pet_id::text AS pet_id, patient_state, vcpr_id, status
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid LIMIT 1`,
    [MASTER_TENANT(), input.sessionId, vet.id],
  )
  const session = sRes.rows[0]
  if (!session) return { ok: false, error: "consult_not_found" }
  if (session.status !== "completed") {
    return { ok: false, error: "consult_not_completed", status: session.status }
  }
  const prescribedUnderState = String(session.patient_state || "").trim().toUpperCase()
  // §21.3 state allowances at authoring: compounding and extra-label
  // use are lawful only where the prescribed-under state's rule row
  // allows them. A seeded row that forbids the act refuses the write;
  // a state with no rule row bars nothing (an absent row is not a law).
  const stateRule = prescribedUnderState
    ? await getVcprRule(client, prescribedUnderState)
    : null
  if (input.isCompounded && stateRule && stateRule.allowsCompounding === false) {
    return { ok: false as const, error: "compounding_barred_by_state" as const }
  }
  if (input.isExtraLabelUse && stateRule && stateRule.allowsExtraLabelUse === false) {
    return { ok: false as const, error: "extra_label_barred_by_state" as const }
  }
  const vcprType = session.vcpr_id ? "virtual" : "consult_established"
  const ins = await client.query(
    `INSERT INTO clinical.prescriptions
       (tenant_id, session_id, vcpr_id, product_id, medication_name, strength,
        quantity, refills_allowed, days_supply, sig_instructions,
        is_controlled_substance, is_extra_label_use, is_compounded,
        prescribed_under_state, vcpr_type)
     VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10,
             $11, $12, $13, $14, $15)
     RETURNING id`,
    [
      MASTER_TENANT(),
      input.sessionId,
      session.vcpr_id ?? null,
      input.productId ?? null,
      input.medicationName,
      input.strength ?? null,
      input.quantity,
      input.refillsAllowed ?? 0,
      input.daysSupply,
      input.sigInstructions,
      input.isControlledSubstance === true,
      input.isExtraLabelUse === true,
      input.isCompounded === true,
      prescribedUnderState,
      vcprType,
    ],
  )
  const rxId = ins.rows[0]?.id
  if (!rxId) return { ok: false, error: "consult_not_found" }
  await writePharmacyAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action: "prescription.authored",
    prescriptionId: rxId,
    patientRef: session.pet_id,
    reason: `authored by ${vet.displayName} from completed consult ${input.sessionId}`,
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  const rx = await getVetPrescription(client, vet, rxId)
  const gate = await gateFacts(
    client,
    input.isControlledSubstance === true,
    prescribedUnderState,
  )
  return { ok: true, prescription: rx as VetPrescription, gate }
}

/** One of the vet's own prescriptions (ownership enforced via the session join). */
export async function getVetPrescription(
  client: pg.Client,
  vet: TelemedVetActor,
  rxId: string,
): Promise<VetPrescription | null> {
  const res = await client.query(
    `${VET_RX_SELECT}
      WHERE rx.tenant_id = $1 AND rx.id = $2::uuid AND s.vet_id = $3::uuid
      LIMIT 1`,
    [MASTER_TENANT(), rxId, vet.id],
  )
  return res.rows[0] ? shapeVetRx(res.rows[0]) : null
}

/** The vet's authored prescriptions, newest first (optionally one consult's). */
export async function listVetPrescriptions(
  client: pg.Client,
  vet: TelemedVetActor,
  sessionId?: string | null,
): Promise<VetPrescription[]> {
  const params: unknown[] = [MASTER_TENANT(), vet.id]
  let sql = `${VET_RX_SELECT}
      WHERE rx.tenant_id = $1 AND s.vet_id = $2::uuid`
  if (sessionId) {
    params.push(sessionId)
    sql += ` AND rx.session_id = $3::uuid`
  }
  sql += ` ORDER BY rx.created_at DESC LIMIT 100`
  const res = await client.query(sql, params)
  return res.rows.map(shapeVetRx)
}

export type SendRxResult =
  | { ok: true; prescription: VetPrescription }
  | {
      ok: false
      error:
        | "not_found"
        | "not_written"
        | "no_fulfillment_partner"
        | "controlled_substance_gate"
        | "controlled_barred_by_state"
      status?: string
      rule?: string
      partnerName?: string
      stateCode?: string
    }

/**
 * "Send to Pharmacy" (§6.3) — transmits a written Rx to THE fulfillment
 * partner (addendum model). §6.2's gates are enforced here: a
 * controlled substance transmits only where the prescribed-under
 * state's rule allows controlled substances at all, and only to a
 * DEA-verified partner.
 */
export async function sendPrescriptionToPharmacy(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  rxId: string,
): Promise<SendRxResult> {
  const rx = await getVetPrescription(client, vet, rxId)
  if (!rx) return { ok: false, error: "not_found" }
  if (rx.status !== "written") {
    return { ok: false, error: "not_written", status: rx.status }
  }
  // §6.2 state bar (BL-14): the prescribed-under state's seeded rule
  // forbids controlled substances — the prescription cannot lawfully
  // transmit there, whatever the partner's packet says. Checked
  // before partner resolution: a barred state has no lawful send.
  if (rx.isControlledSubstance) {
    const stateRule = rx.prescribedUnderState
      ? await getVcprRule(client, rx.prescribedUnderState.toUpperCase())
      : null
    if (stateRule && stateRule.allowsControlledSubstances === false) {
      return {
        ok: false,
        error: "controlled_barred_by_state",
        stateCode: rx.prescribedUnderState,
        rule: SECTION_62_RULE,
      }
    }
  }
  const partner = await getFulfillmentPartner(client)
  if (!partner) return { ok: false, error: "no_fulfillment_partner" }
  if (rx.isControlledSubstance && !partner.deaVerified) {
    return {
      ok: false,
      error: "controlled_substance_gate",
      rule: SECTION_62_RULE,
      partnerName: partner.pharmacyName,
    }
  }
  const upd = await client.query(
    `UPDATE clinical.prescriptions
        SET status = 'transmitted', pharmacy_partner = $3,
            pharmacy_status = 'transmitted', updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND status = 'written'
      RETURNING id`,
    [MASTER_TENANT(), rxId, partner.pharmacyName],
  )
  if (!upd.rows[0]) return { ok: false, error: "not_written", status: rx.status }
  await writePharmacyAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action: "prescription.transmitted",
    prescriptionId: rxId,
    patientRef: rx.petId,
    reason: `sent to pharmacy partner "${partner.pharmacyName}" by ${vet.displayName}`,
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  const after = await getVetPrescription(client, vet, rxId)
  return { ok: true, prescription: after as VetPrescription }
}

/** The vet cancels their own written/transmitted Rx (status vocabulary). */
export async function cancelPrescription(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  rxId: string,
  reason?: string | null,
): Promise<{ ok: true } | { ok: false; error: "not_found" | "not_cancellable"; status?: string }> {
  const rx = await getVetPrescription(client, vet, rxId)
  if (!rx) return { ok: false, error: "not_found" }
  if (rx.status !== "written" && rx.status !== "transmitted") {
    return { ok: false, error: "not_cancellable", status: rx.status }
  }
  await client.query(
    `UPDATE clinical.prescriptions
        SET status = 'cancelled', updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND status IN ('written','transmitted')`,
    [MASTER_TENANT(), rxId],
  )
  await writePharmacyAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action: "prescription.cancelled",
    prescriptionId: rxId,
    patientRef: rx.petId,
    reason: reason?.trim() || `cancelled by ${vet.displayName}`,
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true }
}

export interface PartnerQueueItem extends VetPrescription {
  vetName: string | null
  chiefComplaint: string | null
}

/**
 * The partner's Rx queue (§16.2's data face — per the addendum the queue
 * itself is the partner's own system; this read is the platform's record
 * of what stands transmitted to them): prescriptions routed to THIS
 * partner record, still in status 'transmitted', oldest first.
 */
export async function listPartnerQueue(
  client: pg.Client,
  partner: PharmacyPartner,
): Promise<PartnerQueueItem[]> {
  const res = await client.query(
    `SELECT rx.id, rx.session_id, rx.vcpr_id, rx.vcpr_type, rx.medication_name,
            rx.strength, rx.quantity, rx.refills_allowed, rx.days_supply,
            rx.sig_instructions, rx.is_controlled_substance,
            rx.is_extra_label_use, rx.is_compounded, rx.prescribed_under_state,
            rx.status, rx.pharmacy_partner, rx.pharmacy_status,
            rx.pharmacy_order_id, rx.tracking_number, rx.created_at,
            rx.updated_at, s.pet_id::text AS pet_id, s.patient_state,
            s.chief_complaint,
            COALESCE(v.display_name, NULLIF(TRIM(COALESCE(v.first_name,'') || ' ' || COALESCE(v.last_name,'')), '')) AS vet_name
       FROM clinical.prescriptions rx
       JOIN clinical.consultation_sessions s ON s.id = rx.session_id
       LEFT JOIN clinical.veterinarians v ON v.id = s.vet_id
      WHERE rx.tenant_id = $1 AND rx.pharmacy_partner = $2
        AND rx.status = 'transmitted'
      ORDER BY rx.created_at ASC LIMIT 200`,
    [MASTER_TENANT(), partner.pharmacyName],
  )
  return res.rows.map((r: any) => ({
    ...shapeVetRx(r),
    vetName: r.vet_name ?? null,
    chiefComplaint: r.chief_complaint ?? null,
  }))
}

export type AdvanceAction = "accept" | "ship" | "deliver"

export type AdvanceResult =
  | { ok: true; prescription: VetPrescription }
  | {
      ok: false
      error:
        | "not_found"
        | "bad_transition"
        | "tracking_required"
      pharmacyStatus?: string | null
      status?: string
    }

const ADVANCE_AUDIT_ACTION: Record<AdvanceAction, string> = {
  accept: "prescription.fulfillment_accepted",
  ship: "prescription.fulfillment_shipped",
  deliver: "prescription.fulfillment_delivered",
}

/**
 * Partner-side fulfillment progression (§6.4 status, §16.4 tracking):
 *   transmitted --accept--> pharmacy_status 'accepted'
 *   accepted    --ship----> pharmacy_status 'shipped' (+ tracking_number,
 *                           + pharmacy_order_id when the partner gives one)
 *   shipped     --deliver-> pharmacy_status 'delivered', status 'fulfilled'
 * Statuses are DATA recorded from the partner — no carrier is called.
 */
export async function advanceFulfillment(
  client: pg.Client,
  partner: PharmacyPartner,
  actorAuthUserId: string | null,
  req: Request,
  rxId: string,
  action: AdvanceAction,
  fields?: { trackingNumber?: string | null; pharmacyOrderId?: string | null },
): Promise<AdvanceResult> {
  const res = await client.query(
    `${VET_RX_SELECT}
      WHERE rx.tenant_id = $1 AND rx.id = $2::uuid AND rx.pharmacy_partner = $3
      LIMIT 1`,
    [MASTER_TENANT(), rxId, partner.pharmacyName],
  )
  const row = res.rows[0]
  if (!row) return { ok: false, error: "not_found" }
  const rx = shapeVetRx(row)
  if (rx.status !== "transmitted") {
    return { ok: false, error: "bad_transition", pharmacyStatus: rx.pharmacyStatus, status: rx.status }
  }
  let sql: string
  let params: unknown[]
  if (action === "accept") {
    if (rx.pharmacyStatus !== "transmitted") {
      return { ok: false, error: "bad_transition", pharmacyStatus: rx.pharmacyStatus, status: rx.status }
    }
    sql = `UPDATE clinical.prescriptions
              SET pharmacy_status = 'accepted', updated_at = now()
            WHERE tenant_id = $1 AND id = $2::uuid AND pharmacy_status = 'transmitted'
            RETURNING id`
    params = [MASTER_TENANT(), rxId]
  } else if (action === "ship") {
    if (rx.pharmacyStatus !== "accepted") {
      return { ok: false, error: "bad_transition", pharmacyStatus: rx.pharmacyStatus, status: rx.status }
    }
    const tracking = String(fields?.trackingNumber || "").trim()
    if (!tracking) return { ok: false, error: "tracking_required" }
    sql = `UPDATE clinical.prescriptions
              SET pharmacy_status = 'shipped', tracking_number = $3,
                  pharmacy_order_id = COALESCE($4, pharmacy_order_id),
                  updated_at = now()
            WHERE tenant_id = $1 AND id = $2::uuid AND pharmacy_status = 'accepted'
            RETURNING id`
    params = [MASTER_TENANT(), rxId, tracking, fields?.pharmacyOrderId ?? null]
  } else {
    if (rx.pharmacyStatus !== "shipped") {
      return { ok: false, error: "bad_transition", pharmacyStatus: rx.pharmacyStatus, status: rx.status }
    }
    sql = `UPDATE clinical.prescriptions
              SET pharmacy_status = 'delivered', status = 'fulfilled',
                  updated_at = now()
            WHERE tenant_id = $1 AND id = $2::uuid AND pharmacy_status = 'shipped'
            RETURNING id`
    params = [MASTER_TENANT(), rxId]
  }
  const upd = await client.query(sql, params)
  if (!upd.rows[0]) {
    return { ok: false, error: "bad_transition", pharmacyStatus: rx.pharmacyStatus, status: rx.status }
  }
  await writePharmacyAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId ?? partner.portalUserId,
    actorType: "pharmacy",
    action: ADVANCE_AUDIT_ACTION[action],
    prescriptionId: rxId,
    patientRef: rx.petId,
    reason:
      action === "ship"
        ? `shipped by partner "${partner.pharmacyName}" — tracking ${String(fields?.trackingNumber || "").trim()}`
        : `${action} by partner "${partner.pharmacyName}"`,
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  const afterRes = await client.query(
    `${VET_RX_SELECT} WHERE rx.tenant_id = $1 AND rx.id = $2::uuid LIMIT 1`,
    [MASTER_TENANT(), rxId],
  )
  return { ok: true, prescription: shapeVetRx(afterRes.rows[0]) }
}
