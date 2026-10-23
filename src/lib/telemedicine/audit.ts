import "server-only"
import { pgExec } from "@/lib/pg"

// ============================================================================
// telemedicine/audit.ts — the single write path for the telemedicine
// HIPAA-standard audit trail (Sunny's ruling, 2026-10-14: telemedicine
// builds to the HIPAA standard even though HIPAA is not required — every
// PHI action tagged with an ID in an audit trail).
//
// TWO stores, chosen from the live schema (information_schema, 2026-10-14):
//   * Prescription actions → clinical.pharmacy_audit_log — the designed Rx
//     audit store (tenant_id, portal_user_id, action, prescription_id,
//     patient_ref, reason, ip_address, user_agent, created_at). It existed
//     with ZERO writers; this lib is its first. Its record column is the
//     PRESCRIPTION id.
//   * Consult / record actions → clinical.telemed_audit_log (migration
//     20261055) — created for this trail because pharmacy_audit_log is
//     Rx-keyed (prescription_id is its only record column, no actor_type)
//     and no other clinical audit store exists. Its record column is the
//     CONSULTATION SESSION id. Append-only, enforced by trigger (the
//     platform's regulated-log pattern, support_ticket_events §20261031).
//
// Action vocabulary (ours — neither table CHECKs action):
//   consult.created              a consult was booked / requested
//   consult.record_downloaded    the record packet was downloaded (the
//                                records endpoint is the ONLY place the
//                                full packet — consult + finalized SOAP +
//                                prescriptions — is materialized for the
//                                owner, so this event is also the
//                                packet-view read)
//   consult.record_shared        the packet was disclosed by email
//                                (details.recipient + details.messageId)
//   prescription.transfer_requested   (pharmacy_audit_log)
//   prescription.refill_requested     (pharmacy_audit_log)
//   prescription.authored             (pharmacy_audit_log — module 4:
//   prescription.transmitted            the vet-side Rx writer + the
//   prescription.cancelled              fulfillment partner's progression;
//   prescription.fulfillment_accepted   every module-4 mutation is tagged
//   prescription.fulfillment_shipped    with the prescription id)
//   prescription.fulfillment_delivered
//   prescription.fulfillment_verified (pharmacy_audit_log — §16.3: the
//                                fulfillment partner's recorded
//                                verification of an Rx before dispensing,
//                                in fulfillment.ts. The verification
//                                STATE is derived from this row — the
//                                store designed for Rx actions carries
//                                it; no parallel verification store
//                                exists.)
//   referral.created             (telemed_audit_log — module 5: the
//   referral.sent                  referral writer + lifecycle, keyed on
//   referral.accepted              the referral's consultation session;
//   referral.declined              the referral id rides in details)
//   referral.completed
//   referral.cancelled
//   vcpr.established             (telemed_audit_log — §2.1: the
//   vcpr.revoked                   virtual_vcprs writer; keyed on the
//                                establishment session when there is
//                                one, the VCPR id in details)
//   insurance_claim.filed        (telemed_audit_log — §7.1: the
//   insurance_claim.submitted      telemed_insurance_claims writer +
//   insurance_claim.under_review   lifecycle, keyed on the claim's
//   insurance_claim.approved       consultation session; the claim id
//   insurance_claim.partially_approved  and amounts ride in details.
//   insurance_claim.denied         The CHECK's 'paid' state has no
//   insurance_claim.cancelled      writer — see insurance.ts's header)
//   consent.recording_granted    (telemed_audit_log — §10.3: the
//   consent.recording_revoked      consent_recording writer in
//                                consent.ts, keyed on the session. The
//                                booking flow's telemedicine consent
//                                itself is stamped by bookConsult at
//                                creation — consult.created covers
//                                that act; §10.3's log is the read.)
//   quality_flag.raised          (telemed_audit_log — §11: the
//   quality_flag.acknowledged      telemed_quality_flags writer in
//   quality_flag.resolved          quality.ts; actor_type tells the
//   quality_flag.dismissed         raiser apart — admin (clinical ops)
//                                or vet (a peer review, flag_type
//                                'peer_review'). Keyed on the flag's
//                                session when the target carries one;
//                                the flag id rides in details always.)
//   incident.reported            (telemed_audit_log — §11.3: the
//   incident.review_started        telemed_incidents writer in
//   incident.resolved              quality.ts; keyed on the incident's
//   incident.closed                session when it carries one, the
//                                incident id in details always. §16.7's
//                                adverse-event doors in fulfillment.ts
//                                file incident.reported too — actor_type
//                                pharmacy | pet_owner, details carry
//                                reporterType + prescriptionId.)
//   patient.record_viewed        (telemed_audit_log — §3.3/§4.3: the
//                                vet-side patient readers in
//                                patients.ts. A detail or visit-notes
//                                read MATERIALIZES the patient's
//                                clinical record for the attending vet
//                                — a disclosure under THE LINE below,
//                                the vet-side twin of
//                                consult.record_downloaded. Keyed on
//                                the patient (patient_ref = crm_pets
//                                id; no single session), the section
//                                — patient_detail | visit_notes — and
//                                the vet's roster id ride in details.
//                                The vet's patient LIST is their own
//                                index and is not logged, per THE LINE.)
//   demand.captured              (telemed_audit_log — §22.1: the
//   demand.routed                  owner demand-capture writer in
//                                growth.ts. A signed-in pet owner's
//                                consented demand lead (vet_leads) is
//                                captured — or an open lead refreshed —
//                                and, when a directory practice
//                                matches, routed to it. Keyed on the
//                                lead: the lead id and the routed
//                                practice id ride in details; there is
//                                no consultation session. demand.routed
//                                is the admin recruiting act (actor
//                                admin) on the same store. The owner's
//                                own lead LIST is their own index and
//                                is not logged, per THE LINE.)
//   lead.delivered               (telemed_audit_log — referral
//                                delivery, referral-delivery.ts: a
//                                captured lead is delivered to the
//                                ACTIVE referral partners for its
//                                state (vet_lead_deliveries rows +
//                                vet_notifications + email). Keyed on
//                                the lead: lead id, state, delivery
//                                count and recipient vet ids ride in
//                                details; there is no consultation
//                                session. The vet's response to a
//                                delivered lead rides the existing
//                                lead.responded with via =
//                                'referral_delivery' in details.)
//   payment.recorded             (telemed_audit_log — §8.1 billing:
//   payment.succeeded              consultation_payments recorded
//   payment.failed                 state under the decided Connect
//   payment.refunded               agency model. Details carry the
//                                charge id and its recorded split —
//                                amount = vet payout + platform fee —
//                                plus the Stripe ids. The refund row
//                                also carries the refunds.create
//                                CALL DESCRIPTOR the execution runs.
//                                Actors: admin (staff record the
//                                processor-reported state at the
//                                desk) or system (the Stripe webhook
//                                applying the processor's own report
//                                through the same transition machine —
//                                BL-2, charge-execution.ts.)
//   payment.checkout_started     (telemed_audit_log — BL-2: the live
//                                destination charge's Checkout leg was
//                                opened for a recorded charge by
//                                charge-execution.ts; details carry
//                                the Checkout session id, the
//                                destination connected account, and
//                                the split. Actor: pet_owner (the
//                                owner starting their consult's
//                                payment) — the charge itself settles
//                                on Stripe's hosted page.)
//   payment.refund_executed      (telemed_audit_log — BL-2 / §17.5:
//                                the refunds.create call ran against
//                                Stripe from charge-execution.ts
//                                (mode-gated like payout execution);
//                                details carry the Stripe refund id.
//                                Actor: admin. The state transition
//                                itself keeps the payment.refunded
//                                row above.)
//   vcpr_rule.legal_reviewed     (telemed_audit_log — §21.1 / BL-14:
//   vcpr_rule.legal_review_cleared  the legal-review desk's stamps on
//                                clinical.state_vcpr_rules
//                                (legal_reviewed / legal_reviewed_at /
//                                legal_reviewed_by). Details carry the
//                                state code and the reviewer's stamp.
//                                Actor: admin. The rules table is
//                                tenant-less reference data; the row
//                                rides the acting admin's tenant.)
//   insurance_claim.paid         (telemed_audit_log — §8.3: the
//                                filing vet records the insurer→
//                                owner settlement that moves an
//                                approved claim to the CHECK's paid
//                                state; details carry the claim id and
//                                the settled approved amount. The
//                                claim's own filings/moves keep §7.1's
//                                insurance_claim.* rows; this row is
//                                the coordination settle.)
//   payout.scheduled             (telemed_audit_log — §17.3: the vet
//   payout.frozen                  payout records in payouts.ts —
//   payout.unfrozen                telemed_vet_payouts, one per charge.
//   payout.released                Details carry the payout id, the
//   payout.reversed                payment id, the amount, and the
//   payout.cancelled               RECORDED delay; the freeze row
//                                carries the transfers.createReversal
//                                CALL DESCRIPTOR and the unfreeze row
//                                the transfers.create descriptor —
//                                production execution's contracts; NO
//                                live Stripe call is made by any
//                                writer. Actors are admin (the
//                                platform's recorded acts on the
//                                decided Connect model). A refund
//                                recorded on the charge (billing.ts)
//                                cancels a scheduled/frozen payout and
//                                writes payout.cancelled itself.)
//   vet_tax_document.recorded    (telemed_audit_log — §17.4: the vet
//   vet_tax_document.updated       tax-document register in
//                                payouts.ts — telemed_vet_tax_documents
//                                (W-9 collection + 1099-NEC records).
//                                Details carry the document id, type,
//                                year, and status; an 'issued' record
//                                requires the artifact URL, the M4/E3
//                                rule. Actors are admin.)
//   vet_application.converted_referral
//                                (telemed_audit_log — THE VCPR GATE AT
//                                SIGN-UP, signup-gate.ts: at intake, a
//                                telemedicine application whose
//                                recorded states ALL bar virtual VCPR
//                                in state_vcpr_rules is automatically
//                                converted — referral-partner standing
//                                + telemedicine waitlist on the one
//                                application record (Sunny's ruling,
//                                2026-10-14). Actor is system (the
//                                gate act itself; no human step).
//                                Details carry the application id and
//                                the evaluated state set. There is no
//                                consultation session.)
//   video.meeting_recorded       (telemed_audit_log — §2.4.1: the
//                                video provider plug in video.ts — a
//                                minted meeting's facts recorded on
//                                the session. Details carry provider
//                                + meeting id — NEVER a join/host
//                                URL: a meeting link is a bearer
//                                credential for the room.)
//   video_settings.updated       (telemed_audit_log — §2.4.1: the
//   video_settings.cleared         admin settings acts on
//                                telemed_video_settings
//                                (20261065). There is no consultation
//                                session; details carry provider +
//                                enabled + the NAMES of credential
//                                fields that changed — NEVER a
//                                value, never a mask.)
//   video.meeting_started        (telemed_audit_log — §2.4.2: the
//   video.meeting_ended            Zoom event-subscription leg in
//   video.recording_completed      video-events.ts (20261066). Actor
//                                is zoom_webhook — the provider's
//                                signed delivery, admitted to the
//                                actor_type CHECK by 20261066; there
//                                is no auth user id. Keyed on the
//                                session whose recorded
//                                video_meeting_id the event names;
//                                details carry provider + meeting id
//                                + the event's own stamps — NEVER a
//                                join/host URL and NEVER a recording
//                                download/play URL (bearer credentials
//                                all). An event naming no recorded
//                                meeting writes NOTHING.)
//
// THE LINE (what is and is not logged): mutations of clinical records,
// full-record (packet) materializations, and disclosures are logged.
// The owner's lightweight self-indexes (consults / prescriptions list
// reads) and PUBLIC data (the vet_referrals directory, the vet roster,
// VCPR rules, the caller's own pet list) are NOT logged — the directory
// is not PHI and list polls would flood the trail without recording a
// disclosure or a change.
//
// Actor: actor_type is pet_owner | vet | pharmacy | admin | system |
// zoom_webhook (20261066 — signed provider event deliveries only).
// actor_id is the actor's AUTH user id when the session carries one;
// pharmacy_audit_log.portal_user_id (NOT NULL) falls back to the caller's
// crm_customers.id — the only other uuid that identifies the portal user.
//
// DISCIPLINE (fail-soft, the platform's audit pattern — sellers/audit.ts):
// call AFTER the action's own write is known-good, in the same withPg
// callback when there is one. A failed audit write NEVER fails the
// clinical action and is NEVER silent: it is logged to stderr with the
// full input, so the gap is visible in server logs. The alternative —
// failing a patient's booking or record access because the trail write
// hiccuped — trades care-path availability for bookkeeping; the platform
// has already made this call the same way for the seller trail.
// ============================================================================

type PgClientLike = {
  query: (text: string, params?: unknown[]) => Promise<unknown>
}

export type TelemedActorType =
  | "pet_owner"
  | "vet"
  | "pharmacy"
  | "admin"
  | "system"
  | "zoom_webhook"

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const asUuid = (v?: string | null): string | null =>
  v && UUID_RE.test(v) ? v : null

/** First hop of x-forwarded-for, when the request carries one. */
export function requestIp(req: Request): string | null {
  try {
    const xff = req.headers.get("x-forwarded-for")
    if (xff) return xff.split(",")[0].trim() || null
    return req.headers.get("x-real-ip")
  } catch {
    return null
  }
}

export function requestUserAgent(req: Request): string | null {
  try {
    return req.headers.get("user-agent")
  } catch {
    return null
  }
}

export interface TelemedAuditInput {
  tenantId: string
  /** The actor's auth user id, when the session carries one. */
  actorId?: string | null
  actorType: TelemedActorType
  action: string
  /** THE record id the action touched — consultation_sessions.id. */
  consultationSessionId?: string | null
  /** The patient the record concerns — crm_pets.id, as text. */
  patientRef?: string | null
  reason?: string | null
  /** Event facts (share recipient, book/request mode, message id…). */
  details?: Record<string, unknown> | null
  ipAddress?: string | null
  userAgent?: string | null
}

/**
 * Append one row to telemed_audit_log (consult / record events). Pass the
 * withPg client when the caller is inside a withPg callback; pass null to
 * write via pgExec. Never throws.
 */
export async function writeTelemedAudit(
  client: PgClientLike | null,
  input: TelemedAuditInput,
): Promise<void> {
  try {
    const sql = `INSERT INTO clinical.telemed_audit_log
        (tenant_id, actor_id, actor_type, action, consultation_session_id,
         patient_ref, reason, details, ip_address, user_agent)
      VALUES ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6, $7, $8::jsonb, $9, $10)`
    const params: unknown[] = [
      input.tenantId,
      asUuid(input.actorId),
      input.actorType,
      input.action,
      asUuid(input.consultationSessionId),
      input.patientRef ?? null,
      input.reason ?? null,
      input.details ? JSON.stringify(input.details) : "{}",
      input.ipAddress ?? null,
      input.userAgent ?? null,
    ]
    if (client) await client.query(sql, params)
    else await pgExec(sql, params)
  } catch (e) {
    console.error("[telemed-audit] write failed (non-fatal):", e, input)
  }
}

export interface PharmacyAuditInput {
  tenantId: string
  /**
   * pharmacy_audit_log.portal_user_id (NOT NULL): the actor's auth user
   * id; falls back to their crm_customers.id. One of the two must be a
   * uuid or the write is skipped (and logged) — the column cannot be
   * stamped honestly with anything else.
   */
  actorId?: string | null
  crmCustomerId?: string | null
  actorType: TelemedActorType
  action: string
  /** THE record id the action touched — prescriptions.id. */
  prescriptionId: string
  patientRef?: string | null
  reason?: string | null
  ipAddress?: string | null
  userAgent?: string | null
}

/**
 * Append one row to pharmacy_audit_log (prescription events) — the
 * designed Rx audit store's first writer. Same fail-soft discipline as
 * writeTelemedAudit. Never throws.
 */
export async function writePharmacyAudit(
  client: PgClientLike | null,
  input: PharmacyAuditInput,
): Promise<void> {
  try {
    const portalUserId =
      asUuid(input.actorId) ?? asUuid(input.crmCustomerId)
    if (!portalUserId) {
      console.error(
        "[telemed-audit] pharmacy write skipped: no uuid actor identity",
        input,
      )
      return
    }
    const sql = `INSERT INTO clinical.pharmacy_audit_log
        (tenant_id, portal_user_id, action, prescription_id, patient_ref,
         reason, ip_address, user_agent)
      VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5, $6, $7, $8)`
    const params: unknown[] = [
      input.tenantId,
      portalUserId,
      input.action,
      asUuid(input.prescriptionId),
      input.patientRef ?? null,
      input.reason ?? null,
      input.ipAddress ?? null,
      input.userAgent ?? null,
    ]
    if (client) await client.query(sql, params)
    else await pgExec(sql, params)
  } catch (e) {
    console.error("[telemed-audit] pharmacy write failed (non-fatal):", e, input)
  }
}

/** The patient (pet) a consult session concerns — for Rx-side audit rows. */
export async function patientRefForSession(
  client: PgClientLike,
  tenantId: string,
  sessionId: string,
): Promise<string | null> {
  try {
    const res = (await client.query(
      `SELECT pet_id::text AS pet_id FROM clinical.consultation_sessions
        WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
      [tenantId, sessionId],
    )) as { rows?: { pet_id?: string }[] }
    return res.rows?.[0]?.pet_id ?? null
  } catch {
    return null
  }
}
