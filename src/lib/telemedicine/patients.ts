import "server-only"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  resolveTelemedVet,
  rxSessionUser,
  type TelemedVetActor,
} from "@/lib/telemedicine/prescriptions"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
} from "@/lib/telemedicine/audit"
import {
  listAllergiesForPet,
  listMedicationsForPet,
  type PetAllergy,
  type PetMedication,
} from "@/lib/telemedicine/care-stores"

export type { PetAllergy, PetMedication }

export { resolveTelemedVet, rxSessionUser }
export type { TelemedVetActor }

// ============================================================================
// telemedicine/patients.ts — Telemedicine §3 PATIENTS / PETS (vet faces) +
// §4.3 VISIT NOTES + the §3.3 insurance block (Sunny's ruling, 2026-10-14:
// "if a customer has insurance the vet is entitled to know it and see it").
//
// Census (firsthand, 2026-10-14 — information_schema + pg_constraint reads
// and live-error checks in the foreground; one background-delivered census
// of crm_pets arrived corrupted and was DISCARDED — it invented an
// `allergies` column and a `photo_url`; the live database refuses
// `allergies` with 42703, and the foreground re-read below is the truth):
//
//   §3.1 List / §3.3 Pet Detail — NO vet-side patient face existed. The
//     vet's built faces (Rx §6, referrals §5, claims §7.1, quality §11,
//     consent §10.3) all key off a session id the vet already holds; no
//     route or lib listed a vet's patients or read a pet's record for a
//     vet. The OWNER side is §19's (customer.ts: listTelemedPets,
//     getMyConsult, getConsultPacket — client-predicated). This lib is
//     the vet side's first patient reader.
//
//   crm_pets (the patient record — 37 columns, foreground read):
//     id, tenant_id, household_id, primary_customer_id, source_pet_id,
//     name, species, breed, mixed_breed, sex, altered_status, color,
//     coat_type, date_of_birth, approximate_age_years, weight,
//     weight_unit, microchip_number, veterinarian_name,
//     veterinarian_phone, medical_alert (bool), special_handling,
//     nervous, aggressive, first_visit, senior, puppy, permanent_alert,
//     handling_notes, behavioral_notes, medical_notes, service_notes,
//     preferred_groomer_id, status, deceased_at, created_at, updated_at.
//     Live count at census: 25 rows.
//
//   §3.3.2 Vaccinations — the store EXISTS: crm_pet_vaccinations
//     (pet_id, vaccine_type_id → crm_vaccine_types {name, code,
//     validity_days, is_required}, administered_on, expires_on,
//     lot_number, veterinarian_name, document_id, status, notes).
//     status CHECK (pg_constraint, firsthand): current | expiring |
//     expired | pending | waived | unknown — a currency vocabulary.
//     Composite FKs (tenant_id, pet_id) → crm_pets. 0 rows live; zero
//     vet-side readers before this lib.
//
//   §3.3.3 Medications — at census NO pet-medications store existed,
//     and the platform's only medication-named column was
//     prescriptions.medication_name (all-schemas column search,
//     firsthand); the face below therefore returned the pet's
//     prescription record, labeled as itself. Migration 20261176
//     adds the missing store — clinical.pet_medications, the chart's
//     current medication list — and the detail now returns BOTH:
//     `medications` (the prescription record, unchanged) and
//     `currentMedications` (the med list). The list's writes live
//     in care-stores.ts behind this lib's relationship gate.
//
//   §3.3.4 Allergies — at census NO allergy store and NO allergy
//     column existed anywhere (behaviorally proven: SELECT of the
//     invented column failed 42703; the all-schemas %allerg% column
//     search was empty) and the detail stated the absence
//     (allergies.storeExists = false). Migration 20261176 adds
//     clinical.pet_allergies; the detail now returns the real rows.
//     The nearest pre-existing fields — medical_alert,
//     permanent_alert, medical_notes — still ride the Profile
//     section under their own names.
//
//   §3.3.5 History — the pet's own records: consultation_sessions
//     (pet_id), prescriptions (via sessions), telemed_referrals
//     (pet_id), insurance claims (pet_id), virtual_vcprs (pet_id).
//     The data graph's contract: "Pet medical records → M1, M11 —
//     Both read"; "Pet history → M1, M11".
//
//   §3.2 New — patient CREATION is not a vet write in any contract:
//     the data graph's vet writes are consultation records,
//     prescriptions, referrals, clinical notes, incident reports,
//     insurance claims, billing — never patient creation. Patients are
//     created on the M1 side (CRM + the §19 owner flow:
//     listTelemedPets / ensureCrmPetForDog). No vet-create is built;
//     the vet's first contact with a patient is the consult the owner
//     booked. Named here so the absence is a census result, not an
//     oversight.
//
//   §4.1 Prescriptions — WIRED (module 4: prescriptions.ts writer +
//     vet/partner readers; §19 customer reads). Not rebuilt here.
//   §4.2 Lab Results — NO lab-results store exists in any schema
//     (all-schemas table search: no lab/diagnostic/results store for
//     patients). GATED on Sunny's schema call; not invented.
//   §4.3 Visit Notes — the store is the consult record itself:
//     consultation_sessions carries soap_note_subjective / _objective
//     / _assessment / _plan + soap_finalized_at (the §2.6 Summary
//     store). The only reader was the OWNER's §19.6 packet
//     (getConsultPacket — client-predicated, finalized SOAP only).
//     The vet face below is the first vet-side notes reader.
//
//   INSURANCE (the ruling) — the ONLY customer-insurance record in the
//     platform is PER-CLAIM: telemed_insurance_claims carries
//     insurer_name + policy_number on each claim (pet_id + client_id
//     copied from the consult). No customer-level insurance profile
//     exists in any schema (the only other insurance columns are
//     pharmacy_profiles' own liability insurance — the partner's, not
//     a customer's). The detail's insurance block therefore shows the
//     coverage AS RECORDED ON THIS PET'S CLAIMS — distinct insurer /
//     policy pairs + the full claim history — and says that is the
//     record. It does not fabricate a coverage profile.
//
//   THE RELATIONSHIP PREDICATE (enforced in SQL, tenant-first): a pet
//     is THIS vet's patient when at least one real clinical link ties
//     them: (a) a consultation_sessions row with vet_id = the vet
//     (they treated the pet), (b) a telemed_session_assignments row on
//     one of the pet's sessions with the vet on either side (a handoff
//     they sent or received — §11's participation reading), (c) a
//     virtual_vcprs row with vet_id = the vet (they hold the pet's
//     VCPR — an established clinical relationship by definition), or
//     (d) a telemed_referrals row with referring_vet_id = the vet.
//     A vet with no link reads NOTHING — not the list, not the detail,
//     not the notes (null → the routes answer 404, indistinguishable
//     from a pet that doesn't exist). The whole CRM is never exposed.
//
//   AUDIT — reads here MATERIALIZE a patient's clinical record, which
//     is a disclosure under the trail's own rule (audit.ts:
//     consult.record_downloaded "is also the packet-view read").
//     The detail and notes reads each append ONE telemed_audit_log
//     row — patient.record_viewed, actor = the vet, patient_ref =
//     the pet id, the section in details. The patient LIST is the
//     vet's own work queue (names + counts of their own patients)
//     and is not a record materialization; per the §7/§11 list
//     precedent it writes no row. No record mutation exists in
//     this lib — §3/§4's vet faces here are readers; the §3.3.3 /
//     §3.3.4 writes ride care-stores.ts behind this lib's gate and
//     append their own rows via auditPatientRecordEdit below.
// ============================================================================

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (v: string): boolean => UUID_RE.test(v)

/** The relationship predicate — see the header. $1 = tenant, $2 = vet id;
 *  the pet row is aliased `p` in every query that embeds this fragment. */
const RELATIONSHIP_SQL = `(
       EXISTS (SELECT 1 FROM clinical.consultation_sessions s
                WHERE s.tenant_id = $1 AND s.pet_id = p.id
                  AND s.vet_id = $2::uuid)
    OR EXISTS (SELECT 1 FROM clinical.telemed_session_assignments a
                 JOIN clinical.consultation_sessions s2 ON s2.id = a.session_id
                WHERE a.tenant_id = $1 AND s2.tenant_id = $1
                  AND s2.pet_id = p.id
                  AND (a.from_vet_id = $2::uuid OR a.to_vet_id = $2::uuid))
    OR EXISTS (SELECT 1 FROM clinical.virtual_vcprs vc
                WHERE vc.tenant_id = $1 AND vc.pet_id = p.id
                  AND vc.vet_id = $2::uuid)
    OR EXISTS (SELECT 1 FROM clinical.telemed_referrals r
                WHERE r.tenant_id = $1 AND r.pet_id = p.id
                  AND r.referring_vet_id = $2::uuid)
  )`

const VET_NAME_SQL = `COALESCE(v.display_name, NULLIF(TRIM(COALESCE(v.first_name,'') || ' ' || COALESCE(v.last_name,'')), ''))`

function ownerName(r: any): string | null {
  const name = [r?.owner_first_name, r?.owner_last_name]
    .filter(Boolean)
    .join(" ")
    .trim()
  return r?.owner_preferred_name || name || r?.owner_company_name || null
}

// ---------------------------------------------------------------------------
// §3.1 — the vet's patient list
// ---------------------------------------------------------------------------

export interface VetPatientSummary {
  petId: string
  name: string
  species: string | null
  breed: string | null
  sex: string | null
  dateOfBirth: string | null
  ownerId: string | null
  ownerName: string | null
  consultCount: number
  lastConsultAt: string | null
  hasActiveVcpr: boolean
}

/** The vet's patients — pets tied to the vet by a real clinical link
 *  (the header's predicate), each with the pet's record-level summary.
 *  Tenant + relationship predicates in SQL. */
export async function listVetPatients(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<VetPatientSummary[]> {
  const tenant = MASTER_TENANT()
  const res = await client.query(
    `SELECT p.id, p.name, p.species, p.breed, p.sex, p.date_of_birth,
            p.primary_customer_id::text AS owner_id,
            c.first_name AS owner_first_name,
            c.last_name AS owner_last_name,
            c.preferred_name AS owner_preferred_name,
            c.company_name AS owner_company_name,
            (SELECT count(*)::int FROM clinical.consultation_sessions sx
              WHERE sx.tenant_id = $1 AND sx.pet_id = p.id) AS consult_count,
            (SELECT max(sx.created_at) FROM clinical.consultation_sessions sx
              WHERE sx.tenant_id = $1 AND sx.pet_id = p.id) AS last_consult_at,
            EXISTS (SELECT 1 FROM clinical.virtual_vcprs vx
                     WHERE vx.tenant_id = $1 AND vx.pet_id = p.id
                       AND vx.is_active = true
                       AND vx.expires_at > now()) AS has_active_vcpr
       FROM public.crm_pets p
       LEFT JOIN public.crm_customers c
         ON c.id = p.primary_customer_id AND c.tenant_id = $1
      WHERE p.tenant_id = $1 AND ${RELATIONSHIP_SQL}
      ORDER BY last_consult_at DESC NULLS LAST, p.name ASC
      LIMIT 200`,
    [tenant, vet.id],
  )
  return res.rows.map((r: any) => ({
    petId: r.id,
    name: r.name,
    species: r.species ?? null,
    breed: r.breed ?? null,
    sex: r.sex ?? null,
    dateOfBirth: r.date_of_birth ?? null,
    ownerId: r.owner_id ?? null,
    ownerName: ownerName(r),
    consultCount: r.consult_count ?? 0,
    lastConsultAt: r.last_consult_at ?? null,
    hasActiveVcpr: r.has_active_vcpr === true,
  }))
}

// ---------------------------------------------------------------------------
// §3.3 — the pet detail (profile / vaccinations / medications / allergies /
// history) + the insurance block
// ---------------------------------------------------------------------------

export interface VetPatientDetail {
  profile: {
    petId: string
    name: string
    species: string | null
    breed: string | null
    mixedBreed: boolean
    sex: string | null
    alteredStatus: string | null
    color: string | null
    coatType: string | null
    dateOfBirth: string | null
    approximateAgeYears: number | null
    weight: number | null
    weightUnit: string | null
    microchipNumber: string | null
    status: string | null
    deceasedAt: string | null
    /** The pet's own regular veterinarian, as the record carries it. */
    regularVetName: string | null
    regularVetPhone: string | null
    medicalAlert: boolean
    permanentAlert: string | null
    medicalNotes: string | null
    handlingNotes: string | null
    behavioralNotes: string | null
    serviceNotes: string | null
    ownerId: string | null
    ownerName: string | null
  }
  vaccinations: {
    id: string
    vaccineName: string | null
    vaccineCode: string | null
    administeredOn: string | null
    expiresOn: string | null
    lotNumber: string | null
    veterinarianName: string | null
    status: string | null
    notes: string | null
  }[]
  /** §3.3.3 — the pet's PRESCRIPTION record (module 4's store,
   *  keyed to the pet through its sessions). Kept under its own
   *  name alongside the medication list below. */
  medications: {
    prescriptionId: string
    sessionId: string
    medicationName: string
    strength: string | null
    quantity: number | null
    refillsAllowed: number | null
    daysSupply: number | null
    sigInstructions: string | null
    isControlledSubstance: boolean
    status: string
    prescribedAt: string
  }[]
  /** §3.3.3 — the chart's CURRENT medication list
   *  (clinical.pet_medications, migration 20261176): what the pet
   *  is on, recorded by the care team and the owner. */
  currentMedications: PetMedication[]
  /** §3.3.4 — the allergy record (clinical.pet_allergies,
   *  migration 20261176). */
  allergies: PetAllergy[]
  history: {
    consults: {
      id: string
      vetId: string | null
      vetName: string | null
      status: string
      patientState: string | null
      chiefComplaint: string | null
      urgencyLevel: string | null
      scheduledAt: string | null
      createdAt: string
      soapFinalizedAt: string | null
    }[]
    referrals: {
      id: string
      specialty: string | null
      reason: string | null
      urgency: string | null
      status: string
      targetName: string | null
      createdAt: string
    }[]
  }
  vcprs: {
    id: string
    vetId: string
    vetName: string | null
    stateCode: string | null
    establishedAt: string
    expiresAt: string
    isActive: boolean
    activeNow: boolean
  }[]
  /** Sunny's ruling: the attending vet sees the customer's insurance.
   *  The record is the pet's claims (see the header) — coverage pairs
   *  are derived from them, never fabricated. */
  insurance: {
    source: "telemed_insurance_claims"
    hasInsuranceOnRecord: boolean
    coverage: { insurerName: string; policyNumber: string | null }[]
    claims: {
      id: string
      sessionId: string | null
      insurerName: string
      policyNumber: string | null
      claimNumber: string | null
      amountClaimedCents: number | null
      amountApprovedCents: number | null
      status: string
      submittedAt: string | null
      decidedAt: string | null
      denialReason: string | null
      createdAt: string
    }[]
  }
}

/** The gate every detail read passes through: the pet's row in this
 *  tenant AND a real clinical link to this vet — else null (the routes
 *  answer 404; an unrelated pet is indistinguishable from a missing
 *  one). Returns the pet row + owner names when the gate passes. */
async function gatedPetRow(
  client: pg.Client,
  vet: TelemedVetActor,
  petId: string,
): Promise<any | null> {
  const tenant = MASTER_TENANT()
  const res = await client.query(
    `SELECT p.*,
            c.first_name AS owner_first_name,
            c.last_name AS owner_last_name,
            c.preferred_name AS owner_preferred_name,
            c.company_name AS owner_company_name
       FROM public.crm_pets p
       LEFT JOIN public.crm_customers c
         ON c.id = p.primary_customer_id AND c.tenant_id = $1
      WHERE p.tenant_id = $1 AND p.id = $3::uuid AND ${RELATIONSHIP_SQL}
      LIMIT 1`,
    [tenant, vet.id, petId],
  )
  return res.rows[0] ?? null
}

/** The §3.3 gate in the shape the medication/allergy sub-routes
 *  use: the pet's identity + its owner's CRM id (the client_id the
 *  care-stores rows carry — derived from the pet's record, never
 *  supplied by the caller) when this vet holds a real clinical
 *  link, else null (the routes answer 404). */
export async function getGatedPatient(
  client: pg.Client,
  vet: TelemedVetActor,
  petId: string,
): Promise<{ petId: string; petName: string; ownerId: string | null } | null> {
  const p = await gatedPetRow(client, vet, petId)
  if (!p) return null
  return { petId: p.id, petName: p.name, ownerId: p.primary_customer_id ?? null }
}

/** §3.3 — one patient's full detail for a vet who holds a real clinical
 *  link to the pet; null when no link exists. */
export async function getVetPatientDetail(
  client: pg.Client,
  vet: TelemedVetActor,
  petId: string,
): Promise<VetPatientDetail | null> {
  const tenant = MASTER_TENANT()
  const p = await gatedPetRow(client, vet, petId)
  if (!p) return null

  const [vaccRes, rxRes, consultRes, refRes, vcprRes, claimRes, currentMedications, petAllergies] =
    await Promise.all([
      client.query(
        `SELECT pv.id, pv.administered_on, pv.expires_on, pv.lot_number,
                pv.veterinarian_name, pv.status, pv.notes,
                vt.name AS vaccine_name, vt.code AS vaccine_code
           FROM public.crm_pet_vaccinations pv
           LEFT JOIN public.crm_vaccine_types vt ON vt.id = pv.vaccine_type_id
          WHERE pv.tenant_id = $1 AND pv.pet_id = $2::uuid
          ORDER BY pv.administered_on DESC NULLS LAST, pv.created_at DESC
          LIMIT 100`,
        [tenant, petId],
      ),
      client.query(
        `SELECT rx.id, rx.session_id, rx.medication_name, rx.strength,
                rx.quantity, rx.refills_allowed, rx.days_supply,
                rx.sig_instructions, rx.is_controlled_substance, rx.status,
                rx.created_at
           FROM clinical.prescriptions rx
           JOIN clinical.consultation_sessions s ON s.id = rx.session_id
          WHERE rx.tenant_id = $1 AND s.tenant_id = $1
            AND s.pet_id = $2::uuid
          ORDER BY rx.created_at DESC
          LIMIT 100`,
        [tenant, petId],
      ),
      client.query(
        `SELECT s.id, s.vet_id, s.status, s.patient_state, s.chief_complaint,
                s.urgency_level, s.scheduled_at, s.created_at,
                s.soap_finalized_at,
                ${VET_NAME_SQL} AS vet_name
           FROM clinical.consultation_sessions s
           LEFT JOIN clinical.veterinarians v ON v.id = s.vet_id
          WHERE s.tenant_id = $1 AND s.pet_id = $2::uuid
          ORDER BY s.created_at DESC
          LIMIT 100`,
        [tenant, petId],
      ),
      client.query(
        `SELECT r.id, r.specialty, r.reason, r.urgency, r.status,
                r.created_at,
                COALESCE(dp.practice_name, r.external_practice_name) AS target_name
           FROM clinical.telemed_referrals r
           LEFT JOIN clinical.vet_referrals dp ON dp.id = r.practice_id
          WHERE r.tenant_id = $1 AND r.pet_id = $2::uuid
          ORDER BY r.created_at DESC
          LIMIT 100`,
        [tenant, petId],
      ),
      client.query(
        `SELECT vc.id, vc.vet_id, vc.state_code, vc.established_at,
                vc.expires_at, vc.is_active,
                (vc.is_active = true AND vc.expires_at > now()) AS active_now,
                ${VET_NAME_SQL} AS vet_name
           FROM clinical.virtual_vcprs vc
           LEFT JOIN clinical.veterinarians v ON v.id = vc.vet_id
          WHERE vc.tenant_id = $1 AND vc.pet_id = $2::uuid
          ORDER BY vc.established_at DESC
          LIMIT 20`,
        [tenant, petId],
      ),
      client.query(
        `SELECT id, session_id, insurer_name, policy_number, claim_number,
                amount_claimed_cents, amount_approved_cents, status,
                submitted_at, decided_at, denial_reason, created_at
           FROM clinical.telemed_insurance_claims
          WHERE tenant_id = $1 AND pet_id = $2::uuid
          ORDER BY created_at DESC
          LIMIT 100`,
        [tenant, petId],
      ),
      listMedicationsForPet(client, petId),
      listAllergiesForPet(client, petId),
    ])

  const claims = claimRes.rows.map((r: any) => ({
    id: r.id,
    sessionId: r.session_id ?? null,
    insurerName: r.insurer_name,
    policyNumber: r.policy_number ?? null,
    claimNumber: r.claim_number ?? null,
    amountClaimedCents: r.amount_claimed_cents ?? null,
    amountApprovedCents: r.amount_approved_cents ?? null,
    status: r.status,
    submittedAt: r.submitted_at ?? null,
    decidedAt: r.decided_at ?? null,
    denialReason: r.denial_reason ?? null,
    createdAt: r.created_at,
  }))
  const coverageByKey = new Map<string, { insurerName: string; policyNumber: string | null }>()
  for (const c of claims) {
    const key = `${c.insurerName} ${c.policyNumber ?? ""}`
    if (!coverageByKey.has(key)) {
      coverageByKey.set(key, {
        insurerName: c.insurerName,
        policyNumber: c.policyNumber,
      })
    }
  }

  return {
    profile: {
      petId: p.id,
      name: p.name,
      species: p.species ?? null,
      breed: p.breed ?? null,
      mixedBreed: p.mixed_breed === true,
      sex: p.sex ?? null,
      alteredStatus: p.altered_status ?? null,
      color: p.color ?? null,
      coatType: p.coat_type ?? null,
      dateOfBirth: p.date_of_birth ?? null,
      approximateAgeYears:
        p.approximate_age_years == null ? null : Number(p.approximate_age_years),
      weight: p.weight == null ? null : Number(p.weight),
      weightUnit: p.weight_unit ?? null,
      microchipNumber: p.microchip_number ?? null,
      status: p.status ?? null,
      deceasedAt: p.deceased_at ?? null,
      regularVetName: p.veterinarian_name ?? null,
      regularVetPhone: p.veterinarian_phone ?? null,
      medicalAlert: p.medical_alert === true,
      permanentAlert: p.permanent_alert ?? null,
      medicalNotes: p.medical_notes ?? null,
      handlingNotes: p.handling_notes ?? null,
      behavioralNotes: p.behavioral_notes ?? null,
      serviceNotes: p.service_notes ?? null,
      ownerId: p.primary_customer_id ?? null,
      ownerName: ownerName(p),
    },
    vaccinations: vaccRes.rows.map((r: any) => ({
      id: r.id,
      vaccineName: r.vaccine_name ?? null,
      vaccineCode: r.vaccine_code ?? null,
      administeredOn: r.administered_on ?? null,
      expiresOn: r.expires_on ?? null,
      lotNumber: r.lot_number ?? null,
      veterinarianName: r.veterinarian_name ?? null,
      status: r.status ?? null,
      notes: r.notes ?? null,
    })),
    medications: rxRes.rows.map((r: any) => ({
      prescriptionId: r.id,
      sessionId: r.session_id,
      medicationName: r.medication_name,
      strength: r.strength ?? null,
      quantity: r.quantity ?? null,
      refillsAllowed: r.refills_allowed ?? null,
      daysSupply: r.days_supply ?? null,
      sigInstructions: r.sig_instructions ?? null,
      isControlledSubstance: r.is_controlled_substance === true,
      status: r.status,
      prescribedAt: r.created_at,
    })),
    currentMedications,
    allergies: petAllergies,
    history: {
      consults: consultRes.rows.map((r: any) => ({
        id: r.id,
        vetId: r.vet_id ?? null,
        vetName: r.vet_name ?? null,
        status: r.status,
        patientState: r.patient_state ? String(r.patient_state).trim() : null,
        chiefComplaint: r.chief_complaint ?? null,
        urgencyLevel: r.urgency_level ?? null,
        scheduledAt: r.scheduled_at ?? null,
        createdAt: r.created_at,
        soapFinalizedAt: r.soap_finalized_at ?? null,
      })),
      referrals: refRes.rows.map((r: any) => ({
        id: r.id,
        specialty: r.specialty ?? null,
        reason: r.reason ?? null,
        urgency: r.urgency ?? null,
        status: r.status,
        targetName: r.target_name ?? null,
        createdAt: r.created_at,
      })),
    },
    vcprs: vcprRes.rows.map((r: any) => ({
      id: r.id,
      vetId: r.vet_id,
      vetName: r.vet_name ?? null,
      stateCode: r.state_code ? String(r.state_code).trim() : null,
      establishedAt: r.established_at,
      expiresAt: r.expires_at,
      isActive: r.is_active === true,
      activeNow: r.active_now === true,
    })),
    insurance: {
      source: "telemed_insurance_claims",
      hasInsuranceOnRecord: claims.length > 0,
      coverage: [...coverageByKey.values()],
      claims,
    },
  }
}

// ---------------------------------------------------------------------------
// §4.3 — visit notes (the consult records' SOAP)
// ---------------------------------------------------------------------------

export interface VetPatientNote {
  sessionId: string
  vetId: string | null
  vetName: string | null
  sessionStatus: string
  createdAt: string
  /** True when this note is the requesting vet's own session. */
  isOwn: boolean
  /** null = the vet's own unfinalized working note (drafts are visible
   *  only to their author — see the header rule). */
  finalizedAt: string | null
  soap: {
    subjective: string | null
    objective: string | null
    assessment: string | null
    plan: string | null
  }
}

/** §4.3 — the visit notes on one patient's record, for a vet with a
 *  real clinical link to the pet. Visibility follows the §19.6
 *  packet's rule — finalized SOAP is the shared record — extended one
 *  step: a vet also sees their OWN unfinalized working notes (their
 *  drafts are theirs); another vet's unfinalized session carries no
 *  note here. Sessions with no SOAP content and no finalization are
 *  not notes and are not listed. */
export async function listVetPatientNotes(
  client: pg.Client,
  vet: TelemedVetActor,
  petId: string,
): Promise<VetPatientNote[] | null> {
  const tenant = MASTER_TENANT()
  const gate = await gatedPetRow(client, vet, petId)
  if (!gate) return null
  const res = await client.query(
    `SELECT s.id, s.vet_id, s.status, s.created_at, s.soap_finalized_at,
            s.soap_note_subjective, s.soap_note_objective,
            s.soap_note_assessment, s.soap_note_plan,
            ${VET_NAME_SQL} AS vet_name
       FROM clinical.consultation_sessions s
       LEFT JOIN clinical.veterinarians v ON v.id = s.vet_id
      WHERE s.tenant_id = $1 AND s.pet_id = $2::uuid
        AND (s.soap_finalized_at IS NOT NULL OR s.vet_id = $3::uuid)
      ORDER BY s.created_at DESC
      LIMIT 100`,
    [tenant, petId, vet.id],
  )
  return res.rows
    .filter(
      (r: any) =>
        r.soap_finalized_at != null ||
        r.soap_note_subjective != null ||
        r.soap_note_objective != null ||
        r.soap_note_assessment != null ||
        r.soap_note_plan != null,
    )
    .map((r: any) => ({
      sessionId: r.id,
      vetId: r.vet_id ?? null,
      vetName: r.vet_name ?? null,
      sessionStatus: r.status,
      createdAt: r.created_at,
      isOwn: r.vet_id === vet.id,
      finalizedAt: r.soap_finalized_at ?? null,
      soap: {
        subjective: r.soap_note_subjective ?? null,
        objective: r.soap_note_objective ?? null,
        assessment: r.soap_note_assessment ?? null,
        plan: r.soap_note_plan ?? null,
      },
    }))
}

// ---------------------------------------------------------------------------
// Disclosure audit (the trail's materialization rule — see the header)
// ---------------------------------------------------------------------------

/** Append the patient.record_viewed disclosure row for a successful
 *  detail/notes read. Never throws (writeTelemedAudit's discipline). */
export async function auditPatientRecordView(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  petId: string,
  section:
    | "patient_detail"
    | "visit_notes"
    | "medications"
    | "allergies"
    | "recommendations",
): Promise<void> {
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action: "patient.record_viewed",
    consultationSessionId: null,
    patientRef: petId,
    details: { section, vetId: vet.id },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
}

/** Append the audit row for a §3.3.3 / §3.3.4 write on a patient's
 *  record — the write-side companion to the record_viewed
 *  disclosure rows. Never throws (writeTelemedAudit's discipline). */
export async function auditPatientRecordEdit(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  petId: string,
  action:
    | "patient.medication_recorded"
    | "patient.medication_updated"
    | "patient.medication_removed"
    | "patient.allergy_recorded"
    | "patient.allergy_updated"
    | "patient.allergy_removed"
    | "patient.recommendation_recorded"
    | "patient.recommendation_removed",
  entryId: string,
): Promise<void> {
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action,
    consultationSessionId: null,
    patientRef: petId,
    details: {
      section: action.startsWith("patient.medication")
        ? "medications"
        : action.startsWith("patient.allergy")
          ? "allergies"
          : "recommendations",
      entryId,
      vetId: vet.id,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
}
