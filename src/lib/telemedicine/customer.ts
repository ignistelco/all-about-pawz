import "server-only"
import type pg from "pg"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import type { ConsultPacket } from "@/lib/telemedicine/packet-types"
import {
  getVideoSettingsState,
  shapeVideoDoor,
  type SessionVideoDoor,
} from "@/lib/telemedicine/video"
import { getConsultFeeCents } from "@/lib/telemedicine/pricing"

// ============================================================================
// telemedicine/customer.ts — Customer Portal §19 · PET OWNER EXPERIENCE
// (Sunny's addendum, 2026-10-14: "Book a doctor. Or request a doc.")
//
// The customer-side data layer for telemedicine, over the DESIGNED stores —
// every mapping below was read from the live schema (information_schema,
// 2026-10-14), not inferred from names:
//
//   Vet discovery (§19.1)
//     veterinarians          — the telemedicine provider roster (person name,
//                              specialties[], credential_status, Stripe Connect
//                              payout fields). consultation_sessions.vet_id
//                              FKs HERE. 0 rows today — no vet has onboarded.
//     vet_referrals          — the local-practice referral directory (69 real
//                              practices: name, city/state, region, emergency /
//                              24hr flags, hours, phone). Referral-out data —
//                              these practices are NOT bookable telemed vets.
//     state_vcpr_rules       — 51 rows of per-state VCPR law (virtual VCPR
//                              allowed?, synchronous video?, Rx day caps).
//                              TN: virtual_vcpr_allowed = FALSE.
//
//   Book / Request (§19.3's submitted unit)
//     consultation_sessions  — THE consult record: client_id, vet_id (FK →
//                              veterinarians; NULLABLE since migration
//                              20261051 = an open "request a doc" awaiting
//                              assignment), pet_id, patient_state, vcpr_id
//                              (FK → virtual_vcprs, set when a VCPR exists),
//                              gross_consult_fee_cents (stamped at booking
//                              from the ADMIN-SET consult fee —
//                              telemedicine/pricing.ts; until the admin
//                              sets it, the $75 default applies. The fee
//                              comes from the RECORD, never code),
//                              Stripe payment/payout split columns, SOAP
//                              fields, status CHECK (booked/in_progress/
//                              completed/cancelled/no_show/failed),
//                              assigned_mode CHECK (TELEMEDICINE/TELETRIAGE —
//                              this surface only ever writes TELEMEDICINE;
//                              tele-triage is a different designed family and
//                              is NOT written from here).
//
//   Identity (§19 writes)
//     client_id = crm_customers.id (uuid) — the telemed family's ids are
//     uuid; the shop `customers`/`dogs` ids are short TEXT and cannot be
//     cast. pet_id = crm_pets.id (uuid), the clinical pet registry
//     (primary_customer_id → crm_customers, source_pet_id → dogs.id link).
//     A shop pet with no crm_pets twin gets the twin created at booking
//     (find-or-create on source_pet_id) so the consult can reference it.
//
//   Prescriptions (§19.2 / §19.5)
//     prescriptions          — session_id FK → consultation_sessions (an Rx
//                              exists only under a consult), medication,
//                              quantity, days_supply, sig, status CHECK
//                              (written/transmitted/fulfilled/cancelled/
//                              expired), and the pharmacy routing fields
//                              pharmacy_partner / pharmacy_status /
//                              pharmacy_order_id / tracking_number. A
//                              transfer or refill REQUEST is recorded on the
//                              Rx's own routing state (pharmacy_status =
//                              'transfer_requested' / 'refill_requested',
//                              pharmacy_partner = the requested pharmacy) —
//                              the schema has no separate request table.
//
//   NOT used, deliberately: the telemed_* tables (live, 0 rows). Their
//   disposition is the owner's pending call; telemed_session_assignments is
//   a from_vet → to_vet REASSIGNMENT log for sessions that already have a
//   vet — it cannot hold an unassigned request (session_id + to_vet_id are
//   both NOT NULL) — and telemed_referrals records referral-outs FROM a
//   session. Neither is a §19 intake store.
//
// Every query carries tenant + identity predicates in SQL — nothing is
// listed-then-filtered in memory.
// ============================================================================

export const MASTER_TENANT = () => TENANT_ID()

export interface TelemedIdentity {
  /** shop `customers` row id (TEXT) — the portal account record, may be null */
  shopCustomerId: string | null
  /** shop customer's saved state (customers.state), may be null */
  shopState: string | null
  /** crm_customers.id (uuid) — consultation_sessions.client_id, may be null */
  crmCustomerId: string | null
  email: string
}

/** Resolve the signed-in user to their shop + CRM records (tenant-scoped). */
export async function resolveTelemedIdentity(user: {
  email?: string | null
  authUserId?: string | null
}): Promise<TelemedIdentity | null> {
  const email = String(user?.email || "").toLowerCase()
  if (!email) return null
  const tenant = MASTER_TENANT()
  return withPg(async (client) => {
    // The shop customers/dogs tables predate tenant stamping: in
    // production most customers rows and every dogs row carry
    // tenant_id NULL (verified 2026-10-24: 15/23 customers, 15/15
    // dogs). Filtering them on the master tenant made the shop record
    // invisible here, so shopCustomerId came back null and every
    // downstream pet/consult lookup failed ("That pet isn't on your
    // account" for a pet the customer had just added). A NULL tenant
    // on these two legacy tables is the platform's own row, so it is
    // in scope alongside the master tenant.
    const shop = await client.query(
      `SELECT id, state FROM public.customers
        WHERE (tenant_id = $1 OR tenant_id IS NULL) AND (lower(email) = $2 OR "userId" = $3)
        LIMIT 1`,
      [tenant, email, String(user?.authUserId || "")],
    )
    const crm = await client.query(
      `SELECT id FROM public.crm_customers
        WHERE tenant_id = $1 AND lower(email) = $2
        LIMIT 1`,
      [tenant, email],
    )
    return {
      shopCustomerId: shop.rows[0]?.id ?? null,
      shopState: shop.rows[0]?.state ?? null,
      crmCustomerId: crm.rows[0]?.id ?? null,
      email,
    }
  })
}

export interface TelemedPet {
  crmPetId: string
  name: string
  breed: string | null
  species: string | null
  /** dogs.id when this crm_pets row links to a shop pet */
  dogId: string | null
}

export interface ShopOnlyPet {
  dogId: string
  name: string
  breed: string | null
}

/** The customer's pets: crm_pets (clinical registry) + shop dogs with no twin. */
export async function listTelemedPets(
  client: pg.Client,
  identity: TelemedIdentity,
): Promise<{ pets: TelemedPet[]; shopOnlyPets: ShopOnlyPet[] }> {
  const tenant = MASTER_TENANT()
  let pets: TelemedPet[] = []
  if (identity.crmCustomerId) {
    const res = await client.query(
      `SELECT id, name, breed, species, source_pet_id
         FROM public.crm_pets
        WHERE tenant_id = $1 AND primary_customer_id = $2
        ORDER BY name ASC`,
      [tenant, identity.crmCustomerId],
    )
    pets = res.rows.map((r: any) => ({
      crmPetId: r.id,
      name: r.name,
      breed: r.breed ?? null,
      species: r.species ?? null,
      dogId: r.source_pet_id ?? null,
    }))
  }
  let shopOnlyPets: ShopOnlyPet[] = []
  if (identity.shopCustomerId) {
    const linked = new Set(pets.map((p) => p.dogId).filter(Boolean))
    const res = await client.query(
      `SELECT id, name, "breedName", breed FROM public.dogs
        WHERE (tenant_id = $1 OR tenant_id IS NULL) AND "customerId" = $2
        ORDER BY name ASC`,
      [tenant, identity.shopCustomerId],
    )
    shopOnlyPets = res.rows
      .filter((r: any) => !linked.has(r.id))
      .map((r: any) => ({
        dogId: r.id,
        name: r.name,
        breed: r.breedName || r.breed || null,
      }))
  }
  return { pets, shopOnlyPets }
}

/**
 * Find-or-create the crm_pets twin for a shop dog, so a consult can carry a
 * uuid pet_id. Idempotent on (tenant, source_pet_id). Returns the crm_pets id.
 */
export async function ensureCrmPetForDog(
  client: pg.Client,
  identity: TelemedIdentity,
  dogId: string,
): Promise<string | null> {
  if (!identity.crmCustomerId || !identity.shopCustomerId) return null
  const tenant = MASTER_TENANT()
  const existing = await client.query(
    `SELECT id FROM public.crm_pets
      WHERE tenant_id = $1 AND source_pet_id = $2 LIMIT 1`,
    [tenant, dogId],
  )
  if (existing.rows[0]?.id) return existing.rows[0].id
  const dog = await client.query(
    `SELECT id, name, breed, "breedName", sex, color, "weightLbs"
       FROM public.dogs
      WHERE (tenant_id = $1 OR tenant_id IS NULL) AND id = $2 AND "customerId" = $3 LIMIT 1`,
    [tenant, dogId, identity.shopCustomerId],
  )
  const d = dog.rows[0]
  if (!d) return null
  // crm_pets.sex is CHECK-constrained to male/female/unknown — the shop
  // dog's free-text sex is mapped onto that vocabulary, never passed raw.
  const sexRaw = String(d.sex || "").toLowerCase()
  const sex = sexRaw.startsWith("f")
    ? "female"
    : sexRaw.startsWith("m")
      ? "male"
      : "unknown"
  const ins = await client.query(
    `INSERT INTO public.crm_pets
       (tenant_id, primary_customer_id, source_pet_id, name, species, breed,
        sex, color, weight, weight_unit, status)
     VALUES ($1, $2, $3, $4, 'dog', $5, $6, $7, $8, 'lb', 'active')
     RETURNING id`,
    [
      tenant,
      identity.crmCustomerId,
      d.id,
      d.name,
      d.breedName || d.breed || null,
      sex,
      d.color || null,
      d.weightLbs ? Number.parseFloat(String(d.weightLbs)) || null : null,
    ],
  )
  return ins.rows[0]?.id ?? null
}

/** Verify a crm_pets row belongs to this customer; returns it or null. */
export async function ownedCrmPet(
  client: pg.Client,
  identity: TelemedIdentity,
  crmPetId: string,
): Promise<{ id: string; name: string } | null> {
  if (!identity.crmCustomerId) return null
  const res = await client.query(
    `SELECT id, name FROM public.crm_pets
      WHERE tenant_id = $1 AND id = $2 AND primary_customer_id = $3 LIMIT 1`,
    [MASTER_TENANT(), crmPetId, identity.crmCustomerId],
  )
  return res.rows[0] ?? null
}

export interface VcprRule {
  stateCode: string
  stateName: string
  virtualVcprAllowed: boolean
  requiresSynchronousVideo: boolean
  maxNonAntimicrobialDays: number | null
  maxAntimicrobialDays: number | null
  maxFleaTickDays: number | null
  allowsControlledSubstances: boolean
  allowsCompounding: boolean
  allowsExtraLabelUse: boolean
  notes: string | null
}

export async function getVcprRule(
  client: pg.Client,
  stateCode: string,
): Promise<VcprRule | null> {
  const res = await client.query(
    `SELECT state_code, state_name, virtual_vcpr_allowed,
            requires_synchronous_video, max_non_antimicrobial_days,
            max_antimicrobial_days, max_flea_tick_days,
            allows_controlled_substances, allows_compounding,
            allows_extra_label_use, notes
       FROM clinical.state_vcpr_rules WHERE state_code = $1 LIMIT 1`,
    [stateCode.toUpperCase()],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    stateCode: r.state_code,
    stateName: r.state_name,
    virtualVcprAllowed: r.virtual_vcpr_allowed,
    requiresSynchronousVideo: r.requires_synchronous_video,
    maxNonAntimicrobialDays: r.max_non_antimicrobial_days,
    maxAntimicrobialDays: r.max_antimicrobial_days,
    maxFleaTickDays: r.max_flea_tick_days,
    allowsControlledSubstances: r.allows_controlled_substances,
    allowsCompounding: r.allows_compounding,
    allowsExtraLabelUse: r.allows_extra_label_use,
    notes: r.notes ?? null,
  }
}

/** An active, unexpired VCPR for this client+pet (follow-up consults ride it). */
export async function activeVcprFor(
  client: pg.Client,
  identity: TelemedIdentity,
  crmPetId: string,
): Promise<{ id: string; vetId: string } | null> {
  if (!identity.crmCustomerId) return null
  const res = await client.query(
    `SELECT id, vet_id FROM clinical.virtual_vcprs
      WHERE tenant_id = $1 AND client_id = $2 AND pet_id = $3
        AND is_active = true AND expires_at > now()
      ORDER BY established_at DESC LIMIT 1`,
    [MASTER_TENANT(), identity.crmCustomerId, crmPetId],
  )
  return res.rows[0] ? { id: res.rows[0].id, vetId: res.rows[0].vet_id } : null
}

export interface TelemedVet {
  id: string
  displayName: string
  specialties: string[]
  credentialStatus: string
  status: string
}

/** The telemedicine provider roster (veterinarians) — tenant-scoped. */
export async function listTelemedVets(client: pg.Client): Promise<TelemedVet[]> {
  const res = await client.query(
    `SELECT id, first_name, last_name, display_name, specialties,
            credential_status, status
       FROM clinical.veterinarians
      WHERE tenant_id = $1
      ORDER BY last_name ASC, first_name ASC`,
    [MASTER_TENANT()],
  )
  return res.rows.map((r: any) => ({
    id: r.id,
    displayName:
      r.display_name || `${r.first_name || ""} ${r.last_name || ""}`.trim(),
    specialties: Array.isArray(r.specialties) ? r.specialties : [],
    credentialStatus: r.credential_status,
    status: r.status,
  }))
}

export interface DirectoryPractice {
  id: string
  practiceName: string
  city: string
  state: string
  zip: string | null
  region: string
  phone: string | null
  website: string | null
  isEmergency: boolean
  is24hr: boolean
  specialties: string[]
  hoursSummary: string | null
  /** Miles from the visitor, when both sides have coordinates — else null. */
  distanceMiles: number | null
}

/**
 * §19.1 — the local-practice referral directory (vet_referrals, active).
 *
 * §10.1 emergency intent (Sunny, 2026-10-14): a crisis arrival
 * (emergencyIntent) sees emergency / 24hr practices FIRST, nearest first
 * when the visitor's coordinates ride along (lat/lng) — in-person care,
 * where distance matters. Distance is a haversine over the directory's
 * own latitude/longitude columns; it is computed only when BOTH the
 * visitor's position and the practice's coordinates exist, and is null
 * otherwise. Honest state of the data (verified 2026-10-14): the
 * coordinate columns exist on vet_referrals but no row carries them
 * yet, so today every distance is null and the emergency ordering
 * degrades to emergency-first, then name — the surface says so rather
 * than inventing distances. Non-emergency searches keep the directory's
 * original name ordering untouched.
 */
export async function searchDirectory(
  client: pg.Client,
  filters: {
    q?: string
    state?: string
    region?: string
    emergency?: boolean
    emergencyIntent?: boolean
    lat?: number | null
    lng?: number | null
  },
): Promise<DirectoryPractice[]> {
  // Yelp-model completeness (Sunny's directory ruling): a practice is
  // LISTED only when the contact facts the store carries are present —
  // name, website, and phone. (clinical.vet_referrals has no email
  // column; the public partner directory applies the same predicate —
  // see (site)/partners/directory.) Applied in SQL so inactive or
  // incomplete rows never reach a listing surface.
  const clauses = [
    `tenant_id = $1`,
    `is_active = true`,
    `COALESCE(TRIM(practice_name), '') <> ''`,
    `COALESCE(TRIM(website), '') <> ''`,
    `phone IS NOT NULL AND length(phone) >= 10`,
  ]
  const params: any[] = [MASTER_TENANT()]
  if (filters.q) {
    params.push(`%${filters.q}%`)
    clauses.push(
      `(practice_name ILIKE $${params.length} OR address_city ILIKE $${params.length})`,
    )
  }
  if (filters.state) {
    params.push(filters.state.toUpperCase())
    clauses.push(`address_state = $${params.length}`)
  }
  if (filters.region) {
    params.push(filters.region)
    clauses.push(`region = $${params.length}`)
  }
  if (filters.emergency) clauses.push(`is_emergency = true`)

  const hasGeo =
    typeof filters.lat === "number" &&
    Number.isFinite(filters.lat) &&
    typeof filters.lng === "number" &&
    Number.isFinite(filters.lng)
  let distanceExpr = `NULL::double precision`
  if (hasGeo) {
    params.push(filters.lat as number)
    const latIdx = params.length
    params.push(filters.lng as number)
    const lngIdx = params.length
    distanceExpr = `CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL THEN
        3959 * acos(LEAST(1.0, GREATEST(-1.0,
          cos(radians($${latIdx})) * cos(radians(latitude)) *
          cos(radians(longitude) - radians($${lngIdx})) +
          sin(radians($${latIdx})) * sin(radians(latitude)))))
      ELSE NULL END`
  }

  const orderParts: string[] = []
  if (filters.emergencyIntent) {
    orderParts.push(`(is_emergency OR is_24hr) DESC`)
    if (hasGeo) orderParts.push(`distance_miles ASC NULLS LAST`)
  }
  orderParts.push(`practice_name ASC`)

  const res = await client.query(
    `SELECT id, practice_name, address_city, address_state, address_zip,
            region, phone, website, is_emergency, is_24hr, specialties,
            hours_summary, ${distanceExpr} AS distance_miles
       FROM clinical.vet_referrals
      WHERE ${clauses.join(" AND ")}
      ORDER BY ${orderParts.join(", ")}
      LIMIT 200`,
    params,
  )
  return res.rows.map((r: any) => ({
    id: r.id,
    practiceName: r.practice_name,
    city: r.address_city,
    state: r.address_state,
    zip: r.address_zip ?? null,
    region: r.region,
    phone: r.phone ?? null,
    website: r.website ?? null,
    isEmergency: r.is_emergency,
    is24hr: r.is_24hr,
    specialties: Array.isArray(r.specialties) ? r.specialties : [],
    hoursSummary: r.hours_summary ?? null,
    distanceMiles:
      r.distance_miles != null
        ? Math.round(Number(r.distance_miles) * 10) / 10
        : null,
  }))
}

/**
 * §2.1 handoff — the Pawzsly tele-triage intake a consult grew out of.
 * Triage hands off, it doesn't diagnose: Pawzsly collects the symptoms
 * and they reach the vet ON the consult record, through the family's
 * own link (triage_sessions.consultation_id → consultation_sessions).
 * Present only when a triage session is linked to the consult.
 */
export interface TriageIntake {
  sessionId: string
  symptomsText: string
  aiUrgency: string | null
  aiRecommendation: string | null
  redFlags: string[]
}

export interface ConsultRecord {
  id: string
  vetId: string | null
  vetName: string | null
  petId: string
  petName: string | null
  patientState: string
  scheduledAt: string | null
  status: string
  urgencyLevel: string | null
  chiefComplaint: string | null
  grossConsultFeeCents: number
  currency: string
  /** §19.3 — the recorded charge's status (clinical.consultation_payments);
   *  null when no charge has been recorded yet. The unified checkout
   *  records + succeeds it on payment. */
  chargeStatus: string | null
  soapFinalizedAt: string | null
  createdAt: string
  /** §2.4.1's owner-side video door. Host URL is never selected here. */
  video: SessionVideoDoor
  triageIntake: TriageIntake | null
}

const CONSULT_SELECT = `
  SELECT s.id, s.vet_id, s.pet_id, s.patient_state, s.scheduled_at, s.status,
         s.urgency_level, s.chief_complaint, s.gross_consult_fee_cents,
         s.currency, s.soap_finalized_at, s.created_at,
         s.video_provider, s.video_meeting_id, s.video_join_url,
         s.video_recorded_at, s.consent_recording, s.consent_at,
         COALESCE(v.display_name, NULLIF(TRIM(COALESCE(v.first_name,'') || ' ' || COALESCE(v.last_name,'')), '')) AS vet_name,
         p.name AS pet_name,
         cp.status AS charge_status,
         ti.id AS triage_session_id, ti.symptoms_text AS triage_symptoms_text,
         ti.ai_urgency AS triage_ai_urgency,
         ti.ai_recommendation AS triage_ai_recommendation,
         ti.red_flags AS triage_red_flags
    FROM clinical.consultation_sessions s
    LEFT JOIN clinical.veterinarians v ON v.id = s.vet_id
    LEFT JOIN public.crm_pets p ON p.id = s.pet_id
    LEFT JOIN clinical.consultation_payments cp ON cp.session_id = s.id AND cp.tenant_id = s.tenant_id
    LEFT JOIN LATERAL (
      SELECT t.id, t.symptoms_text, t.ai_urgency, t.ai_recommendation,
             t.red_flags
        FROM clinical.triage_sessions t
       WHERE t.consultation_id = s.id AND t.tenant_id = s.tenant_id
       ORDER BY t.created_at ASC
       LIMIT 1
    ) ti ON true`

function shapeConsult(
  r: any,
  configuredVideoProvider: "zoom" | "google_meet" | null = null,
): ConsultRecord {
  return {
    id: r.id,
    vetId: r.vet_id ?? null,
    vetName: r.vet_name ?? null,
    petId: r.pet_id,
    petName: r.pet_name ?? null,
    patientState: String(r.patient_state || "").trim(),
    scheduledAt: r.scheduled_at ?? null,
    status: r.status,
    urgencyLevel: r.urgency_level ?? null,
    chiefComplaint: r.chief_complaint ?? null,
    grossConsultFeeCents: r.gross_consult_fee_cents,
    currency: String(r.currency || "USD").trim(),
    chargeStatus: r.charge_status ?? null,
    soapFinalizedAt: r.soap_finalized_at ?? null,
    createdAt: r.created_at,
    video: shapeVideoDoor(
      {
        status: r.status,
        video_provider: r.video_provider ?? null,
        video_meeting_id: r.video_meeting_id ?? null,
        video_join_url: r.video_join_url ?? null,
        video_host_url: null,
        video_recorded_at: r.video_recorded_at ?? null,
        consent_recording: r.consent_recording ?? null,
        consent_at: r.consent_at ?? null,
      },
      configuredVideoProvider,
      "pet_owner",
    ),
    triageIntake: r.triage_session_id
      ? {
          sessionId: r.triage_session_id,
          symptomsText: r.triage_symptoms_text,
          aiUrgency: r.triage_ai_urgency ?? null,
          aiRecommendation: r.triage_ai_recommendation ?? null,
          redFlags: Array.isArray(r.triage_red_flags)
            ? r.triage_red_flags.map(String)
            : [],
        }
      : null,
  }
}

async function configuredVideoProvider(
  client: pg.Client,
): Promise<"zoom" | "google_meet" | null> {
  const state = await getVideoSettingsState(client, MASTER_TENANT())
  return state.configured ? state.provider : null
}

/** The customer's own consults (tenant + client predicates in SQL). */
export async function listMyConsults(
  client: pg.Client,
  identity: TelemedIdentity,
): Promise<ConsultRecord[]> {
  if (!identity.crmCustomerId) return []
  const res = await client.query(
    `${CONSULT_SELECT}
      WHERE s.tenant_id = $1 AND s.client_id = $2
      ORDER BY s.created_at DESC`,
    [MASTER_TENANT(), identity.crmCustomerId],
  )
  if (res.rows.length === 0) return []
  const provider = await configuredVideoProvider(client)
  return res.rows.map((r: any) => shapeConsult(r, provider))
}

/** One of the customer's consults by id (ownership enforced in SQL). */
export async function getMyConsult(
  client: pg.Client,
  identity: TelemedIdentity,
  sessionId: string,
): Promise<ConsultRecord | null> {
  if (!identity.crmCustomerId) return null
  const res = await client.query(
    `${CONSULT_SELECT}
      WHERE s.tenant_id = $1 AND s.client_id = $2 AND s.id = $3 LIMIT 1`,
    [MASTER_TENANT(), identity.crmCustomerId, sessionId],
  )
  if (!res.rows[0]) return null
  const provider = await configuredVideoProvider(client)
  return shapeConsult(res.rows[0], provider)
}

export interface BookConsultInput {
  vetId: string | null // null = REQUEST path (unassigned)
  petId: string // crm_pets.id
  patientState: string // 2-letter
  chiefComplaint: string
  urgencyLevel: "ROUTINE" | "URGENT" | "EMERGENCY" | "INFO"
  scheduledAt: string | null
  vcprId: string | null
}

/**
 * Write the consult record. The fee is STAMPED here from the admin-set
 * consult fee in force for the tenant (telemedicine/pricing.ts — owner
 * ruling 2026-10-16: pricing is the admin's setting, not a schema
 * default); until the admin sets it, the $75 default applies. From
 * this write on, the fee lives on the RECORD and every reader reads
 * the record — a later price change never reprices a booked consult.
 */
export async function bookConsult(
  client: pg.Client,
  identity: TelemedIdentity,
  input: BookConsultInput,
): Promise<ConsultRecord | null> {
  if (!identity.crmCustomerId) return null
  const feeCents = await getConsultFeeCents(client, MASTER_TENANT())
  const ins = await client.query(
    `INSERT INTO clinical.consultation_sessions
       (tenant_id, client_id, vet_id, pet_id, patient_state, assigned_mode,
        vcpr_id, scheduled_at, chief_complaint, urgency_level, status,
        consent_telemedicine, consent_at, gross_consult_fee_cents)
     VALUES ($1, $2, $3, $4, $5, 'TELEMEDICINE', $6, $7, $8, $9, 'booked',
             true, now(), $10)
     RETURNING id`,
    [
      MASTER_TENANT(),
      identity.crmCustomerId,
      input.vetId,
      input.petId,
      input.patientState.toUpperCase(),
      input.vcprId,
      input.scheduledAt,
      input.chiefComplaint,
      input.urgencyLevel,
      feeCents,
    ],
  )
  const id = ins.rows[0]?.id
  if (!id) return null
  return getMyConsult(client, identity, id)
}

/**
 * §2.1 handoff — link the Pawzsly tele-triage session a consult
 * originates from onto the consult record (triage_sessions
 * .consultation_id → consultation_sessions.id, the family's own FK).
 * Once linked, the intake — symptoms, AI urgency, triage note, red
 * flags — reads through the consult (ConsultRecord.triageIntake), so
 * the vet sees it at intake and it rides the §19.6 record packet.
 *
 * Trust basis: the triage session id is an unguessable uuid held only
 * in the visitor's Pawzsly session storage — the session-token model
 * the triage store already runs on (the Pawzsly chat route's own
 * session UPDATE writes under the same id + tenant predicates). Live
 * rows carry no client_id or pet_id to cross-check (verified
 * 2026-10-14: 32 rows, all NULL) — the id itself is the credential.
 * First link wins: a session already linked to a consult is never
 * re-pointed. Returns whether the link landed.
 */
export async function linkTriageSessionToConsult(
  client: pg.Client,
  triageSessionId: string,
  consultId: string,
): Promise<boolean> {
  const res = await client.query(
    `UPDATE clinical.triage_sessions
        SET consultation_id = $2
      WHERE id = $1 AND tenant_id = $3 AND consultation_id IS NULL
      RETURNING id`,
    [triageSessionId, consultId, MASTER_TENANT()],
  )
  return Boolean(res.rows[0]?.id)
}

export interface PrescriptionRecord {
  id: string
  sessionId: string
  medicationName: string
  strength: string | null
  quantity: number
  refillsAllowed: number
  daysSupply: number
  sigInstructions: string
  isControlledSubstance: boolean
  status: string
  pharmacyPartner: string | null
  pharmacyStatus: string | null
  pharmacyOrderId: string | null
  trackingNumber: string | null
  prescribedUnderState: string
  createdAt: string
  vetName: string | null
  petName: string | null
  consultStatus: string
}

const RX_SELECT = `
  SELECT rx.id, rx.session_id, rx.medication_name, rx.strength, rx.quantity,
         rx.refills_allowed, rx.days_supply, rx.sig_instructions,
         rx.is_controlled_substance, rx.status, rx.pharmacy_partner,
         rx.pharmacy_status, rx.pharmacy_order_id, rx.tracking_number,
         rx.prescribed_under_state, rx.created_at,
         COALESCE(v.display_name, NULLIF(TRIM(COALESCE(v.first_name,'') || ' ' || COALESCE(v.last_name,'')), '')) AS vet_name,
         p.name AS pet_name, s.status AS consult_status
    FROM clinical.prescriptions rx
    JOIN clinical.consultation_sessions s ON s.id = rx.session_id
    LEFT JOIN clinical.veterinarians v ON v.id = s.vet_id
    LEFT JOIN public.crm_pets p ON p.id = s.pet_id`

function shapeRx(r: any): PrescriptionRecord {
  return {
    id: r.id,
    sessionId: r.session_id,
    medicationName: r.medication_name,
    strength: r.strength ?? null,
    quantity: r.quantity,
    refillsAllowed: r.refills_allowed,
    daysSupply: r.days_supply,
    sigInstructions: r.sig_instructions,
    isControlledSubstance: r.is_controlled_substance,
    status: r.status,
    pharmacyPartner: r.pharmacy_partner ?? null,
    pharmacyStatus: r.pharmacy_status ?? null,
    pharmacyOrderId: r.pharmacy_order_id ?? null,
    trackingNumber: r.tracking_number ?? null,
    prescribedUnderState: String(r.prescribed_under_state || "").trim(),
    createdAt: r.created_at,
    vetName: r.vet_name ?? null,
    petName: r.pet_name ?? null,
    consultStatus: r.consult_status,
  }
}

/** The customer's prescriptions — only ever via THEIR consult sessions. */
export async function listMyPrescriptions(
  client: pg.Client,
  identity: TelemedIdentity,
): Promise<PrescriptionRecord[]> {
  if (!identity.crmCustomerId) return []
  const res = await client.query(
    `${RX_SELECT}
      WHERE rx.tenant_id = $1 AND s.tenant_id = $1 AND s.client_id = $2
      ORDER BY rx.created_at DESC`,
    [MASTER_TENANT(), identity.crmCustomerId],
  )
  return res.rows.map(shapeRx)
}

export async function listPrescriptionsForConsult(
  client: pg.Client,
  identity: TelemedIdentity,
  sessionId: string,
): Promise<PrescriptionRecord[]> {
  if (!identity.crmCustomerId) return []
  const res = await client.query(
    `${RX_SELECT}
      WHERE rx.tenant_id = $1 AND s.tenant_id = $1 AND s.client_id = $2
        AND rx.session_id = $3
      ORDER BY rx.created_at ASC`,
    [MASTER_TENANT(), identity.crmCustomerId, sessionId],
  )
  return res.rows.map(shapeRx)
}

/**
 * Record a pharmacy-routing request (transfer / refill) on the customer's
 * OWN prescription — the request lives on the Rx's routing fields, the only
 * designed store for it. Ownership is enforced by the session join.
 */
export async function requestRxRouting(
  client: pg.Client,
  identity: TelemedIdentity,
  rxId: string,
  kind: "transfer_requested" | "refill_requested",
  targetPharmacy: string | null,
): Promise<PrescriptionRecord | null> {
  if (!identity.crmCustomerId) return null
  const upd = await client.query(
    `UPDATE clinical.prescriptions rx
        SET pharmacy_status = $3,
            pharmacy_partner = COALESCE($4, rx.pharmacy_partner),
            updated_at = now()
       FROM clinical.consultation_sessions s
      WHERE rx.session_id = s.id
        AND rx.id = $5
        AND rx.tenant_id = $1 AND s.tenant_id = $1 AND s.client_id = $2
      RETURNING rx.id`,
    [MASTER_TENANT(), identity.crmCustomerId, kind, targetPharmacy, rxId],
  )
  if (!upd.rows[0]?.id) return null
  const res = await client.query(
    `${RX_SELECT}
      WHERE rx.tenant_id = $1 AND s.client_id = $2 AND rx.id = $3 LIMIT 1`,
    [MASTER_TENANT(), identity.crmCustomerId, rxId],
  )
  return res.rows[0] ? shapeRx(res.rows[0]) : null
}

export interface PharmacyPartner {
  id: string
  pharmacyName: string | null
  licenseState: string | null
  status: string
}

/** Pharmacy partners on the platform (pharmacy_profiles) — names/states only. */
export async function listPharmacyPartners(
  client: pg.Client,
): Promise<PharmacyPartner[]> {
  const res = await client.query(
    `SELECT id, pharmacy_name, license_state, status
       FROM clinical.pharmacy_profiles
      WHERE tenant_id = $1
      ORDER BY pharmacy_name ASC NULLS LAST`,
    [MASTER_TENANT()],
  )
  return res.rows.map((r: any) => ({
    id: r.id,
    pharmacyName: r.pharmacy_name ?? null,
    licenseState: r.license_state ?? null,
    status: r.status,
  }))
}

/** Full consult record incl. SOAP (for the §19.6 record packet). */
export async function getConsultPacket(
  client: pg.Client,
  identity: TelemedIdentity,
  sessionId: string,
): Promise<ConsultPacket | null> {
  const consult = await getMyConsult(client, identity, sessionId)
  if (!consult) return null
  const res = await client.query(
    `SELECT soap_note_subjective, soap_note_objective, soap_note_assessment,
            soap_note_plan, soap_finalized_at
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND client_id = $2 AND id = $3 LIMIT 1`,
    [MASTER_TENANT(), identity.crmCustomerId, sessionId],
  )
  const s = res.rows[0] || {}
  const prescriptions = await listPrescriptionsForConsult(client, identity, sessionId)
  return {
    consult,
    soap: {
      subjective: s.soap_note_subjective ?? null,
      objective: s.soap_note_objective ?? null,
      assessment: s.soap_note_assessment ?? null,
      plan: s.soap_note_plan ?? null,
      finalizedAt: s.soap_finalized_at ?? null,
    },
    prescriptions,
  }
}
