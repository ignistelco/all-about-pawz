import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"

// ============================================================================
// Telemedicine §9.3 + §4.2 — medication reminders
// (clinical.med_reminders, migration 20261082) and lab results
// (clinical.lab_results, migration 20261083); and §3.3.3 + §3.3.4 —
// the patient record's medication list (clinical.pet_medications)
// and allergy record (clinical.pet_allergies), migration 20261176.
//
// POSTURE (corrected 2026-10-23): this access layer was written
// fail-soft for the tables' absence — every query wrapped so a 42P01
// surfaced as a "not provisioned yet" answer. That posture is why
// the census marked §4.2 PARTIAL ("the store is treated by its own
// code as may-be-missing"), and it is no longer true: both tables
// are applied and verified present in the live clinical schema.
// The wrappers are gone. These functions run their queries like
// every other wired store in the portal; a database failure is a
// database failure and propagates to the API layer's ordinary error
// answer — the code no longer maintains a fictional provisioning
// state for stores that exist.
// ============================================================================

// ---------------------------------------------------------------------------
// §9.3 — medication reminders (owner-owned)
// ---------------------------------------------------------------------------

export interface MedReminder {
  id: string
  petId: string
  petName: string | null
  medicationName: string
  dosage: string | null
  frequency: string | null
  timesOfDay: string[]
  startsOn: string
  endsOn: string | null
  isActive: boolean
  notes: string | null
  createdAt: string
}

function reminderRow(r: any): MedReminder {
  return {
    id: r.id,
    petId: r.pet_id,
    petName: r.pet_name ?? null,
    medicationName: r.medication_name,
    dosage: r.dosage ?? null,
    frequency: r.frequency ?? null,
    timesOfDay: Array.isArray(r.times_of_day)
      ? r.times_of_day.filter((t: unknown) => typeof t === "string")
      : [],
    startsOn: r.starts_on instanceof Date ? r.starts_on.toISOString().slice(0, 10) : String(r.starts_on),
    endsOn: r.ends_on == null ? null : r.ends_on instanceof Date ? r.ends_on.toISOString().slice(0, 10) : String(r.ends_on),
    isActive: r.is_active === true,
    notes: r.notes ?? null,
    createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }
}

const REMINDER_COLS = `mr.id, mr.pet_id, p.name AS pet_name, mr.medication_name,
  mr.dosage, mr.frequency, mr.times_of_day, mr.starts_on, mr.ends_on,
  mr.is_active, mr.notes, mr.created_at`

export async function listRemindersForOwner(
  client: pg.Client,
  crmCustomerId: string,
): Promise<MedReminder[]> {
  const res = await client.query(
    `SELECT ${REMINDER_COLS}
       FROM clinical.med_reminders mr
       LEFT JOIN public.crm_pets p ON p.id = mr.pet_id AND p.tenant_id = $1
      WHERE mr.tenant_id = $1 AND mr.client_id = $2
      ORDER BY mr.is_active DESC, mr.created_at DESC
      LIMIT 200`,
    [MASTER_TENANT(), crmCustomerId],
  )
  return res.rows.map(reminderRow)
}

export interface ReminderInput {
  medicationName: string
  dosage?: string | null
  frequency?: string | null
  timesOfDay?: string[]
  startsOn?: string | null
  endsOn?: string | null
  notes?: string | null
}

export async function createReminder(
  client: pg.Client,
  crmCustomerId: string,
  petId: string,
  input: ReminderInput,
): Promise<MedReminder> {
  const res = await client.query(
    `INSERT INTO clinical.med_reminders
       (tenant_id, pet_id, client_id, medication_name, dosage, frequency,
        times_of_day, starts_on, ends_on, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb,
             COALESCE($8::date, CURRENT_DATE), $9::date, $10)
     RETURNING id`,
    [
      MASTER_TENANT(),
      petId,
      crmCustomerId,
      input.medicationName,
      input.dosage ?? null,
      input.frequency ?? null,
      JSON.stringify(input.timesOfDay ?? []),
      input.startsOn ?? null,
      input.endsOn ?? null,
      input.notes ?? null,
    ],
  )
  const list = await listRemindersForOwner(client, crmCustomerId)
  const created = list.find((r) => r.id === res.rows[0].id)
  if (!created) throw new Error("reminder insert returned no row")
  return created
}

export async function updateReminder(
  client: pg.Client,
  crmCustomerId: string,
  reminderId: string,
  patch: Partial<ReminderInput> & { isActive?: boolean },
): Promise<MedReminder | null> {
  const sets: string[] = []
  const values: unknown[] = [MASTER_TENANT(), crmCustomerId, reminderId]
  const add = (col: string, val: unknown, cast = "") => {
    values.push(val)
    sets.push(`${col} = $${values.length}${cast}`)
  }
  if (patch.medicationName !== undefined) add("medication_name", patch.medicationName)
  if (patch.dosage !== undefined) add("dosage", patch.dosage)
  if (patch.frequency !== undefined) add("frequency", patch.frequency)
  if (patch.timesOfDay !== undefined) add("times_of_day", JSON.stringify(patch.timesOfDay), "::jsonb")
  if (patch.startsOn !== undefined) add("starts_on", patch.startsOn, "::date")
  if (patch.endsOn !== undefined) add("ends_on", patch.endsOn, "::date")
  if (patch.notes !== undefined) add("notes", patch.notes)
  if (patch.isActive !== undefined) add("is_active", patch.isActive)
  if (sets.length === 0) return null
  const res = await client.query(
    `UPDATE clinical.med_reminders SET ${sets.join(", ")}, updated_at = now()
      WHERE tenant_id = $1 AND client_id = $2 AND id = $3::uuid
      RETURNING id`,
    values,
  )
  if (res.rowCount === 0) return null
  const list = await listRemindersForOwner(client, crmCustomerId)
  return list.find((r) => r.id === reminderId) ?? null
}

export async function deleteReminder(
  client: pg.Client,
  crmCustomerId: string,
  reminderId: string,
): Promise<boolean> {
  const res = await client.query(
    `DELETE FROM clinical.med_reminders
      WHERE tenant_id = $1 AND client_id = $2 AND id = $3::uuid`,
    [MASTER_TENANT(), crmCustomerId, reminderId],
  )
  return (res.rowCount ?? 0) > 0
}

/** Reminders due to fire today for the notification pass: active,
 *  inside their date window, not already sent today, with the owner's
 *  contact details and the pet's name attached. */
export interface DueReminder extends MedReminder {
  ownerEmail: string | null
  ownerPhone: string | null
  ownerName: string | null
}

export async function listDueReminders(client: pg.Client): Promise<DueReminder[]> {
  const res = await client.query(
    `SELECT ${REMINDER_COLS},
            c.email AS owner_email, c.phone AS owner_phone,
            COALESCE(c.preferred_name, c.first_name) AS owner_name
       FROM clinical.med_reminders mr
       LEFT JOIN public.crm_pets p ON p.id = mr.pet_id AND p.tenant_id = $1
       LEFT JOIN public.crm_customers c ON c.id = mr.client_id AND c.tenant_id = $1
      WHERE mr.tenant_id = $1 AND mr.is_active = true
        AND mr.starts_on <= CURRENT_DATE
        AND (mr.ends_on IS NULL OR mr.ends_on >= CURRENT_DATE)
        AND (mr.last_sent_on IS NULL OR mr.last_sent_on < CURRENT_DATE)
      ORDER BY mr.created_at ASC
      LIMIT 500`,
    [MASTER_TENANT()],
  )
  return res.rows.map((r: any) => ({
    ...reminderRow(r),
    ownerEmail: r.owner_email ?? null,
    ownerPhone: r.owner_phone ?? null,
    ownerName: r.owner_name ?? null,
  }))
}

export async function markReminderSent(
  client: pg.Client,
  reminderId: string,
): Promise<void> {
  await client.query(
    `UPDATE clinical.med_reminders
        SET last_sent_on = CURRENT_DATE, updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid`,
    [MASTER_TENANT(), reminderId],
  )
}

// ---------------------------------------------------------------------------
// §4.2 — lab results
// ---------------------------------------------------------------------------

export type LabStatus = "pending" | "resulted" | "reviewed"

export interface LabResult {
  id: string
  petId: string
  petName: string | null
  clientId: string
  sessionId: string | null
  orderedByVetId: string | null
  testName: string
  status: LabStatus
  resultSummary: string | null
  results: Record<string, unknown>
  orderedAt: string
  resultedAt: string | null
  reviewedAt: string | null
}

function labRow(r: any): LabResult {
  const iso = (v: unknown) =>
    v == null ? null : v instanceof Date ? v.toISOString() : String(v)
  return {
    id: r.id,
    petId: r.pet_id,
    petName: r.pet_name ?? null,
    clientId: r.client_id,
    sessionId: r.session_id ?? null,
    orderedByVetId: r.ordered_by_vet_id ?? null,
    testName: r.test_name,
    status: r.status as LabStatus,
    resultSummary: r.result_summary ?? null,
    results: r.results && typeof r.results === "object" ? r.results : {},
    orderedAt: iso(r.ordered_at) ?? "",
    resultedAt: iso(r.resulted_at),
    reviewedAt: iso(r.reviewed_at),
  }
}

const LAB_COLS = `lr.id, lr.pet_id, p.name AS pet_name, lr.client_id,
  lr.session_id, lr.ordered_by_vet_id, lr.test_name, lr.status,
  lr.result_summary, lr.results, lr.ordered_at, lr.resulted_at, lr.reviewed_at`

const LAB_FROM = `FROM clinical.lab_results lr
  LEFT JOIN public.crm_pets p ON p.id = lr.pet_id AND p.tenant_id = $1`

export async function listLabsForOwner(
  client: pg.Client,
  crmCustomerId: string,
): Promise<LabResult[]> {
  const res = await client.query(
    `SELECT ${LAB_COLS} ${LAB_FROM}
      WHERE lr.tenant_id = $1 AND lr.client_id = $2
      ORDER BY lr.ordered_at DESC
      LIMIT 200`,
    [MASTER_TENANT(), crmCustomerId],
  )
  return res.rows.map(labRow)
}

/** The vet's lab queue: everything pending first, then recent results
 *  across the practice (clinical-team visibility, same posture as the
 *  consultation queue). */
export async function listLabsForPractice(client: pg.Client): Promise<LabResult[]> {
  const res = await client.query(
    `SELECT ${LAB_COLS} ${LAB_FROM}
      WHERE lr.tenant_id = $1
      ORDER BY (lr.status = 'pending') DESC, lr.ordered_at DESC
      LIMIT 200`,
    [MASTER_TENANT()],
  )
  return res.rows.map(labRow)
}

export async function createLabOrder(
  client: pg.Client,
  input: {
    petId: string
    clientId: string
    sessionId?: string | null
    orderedByVetId: string
    testName: string
  },
): Promise<LabResult> {
  const res = await client.query(
    `INSERT INTO clinical.lab_results
       (tenant_id, pet_id, client_id, session_id, ordered_by_vet_id, test_name)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [
      MASTER_TENANT(),
      input.petId,
      input.clientId,
      input.sessionId ?? null,
      input.orderedByVetId,
      input.testName,
    ],
  )
  const list = await listLabsForPractice(client)
  const created = list.find((l) => l.id === res.rows[0].id)
  if (!created) throw new Error("lab insert returned no row")
  return created
}

export async function enterLabResult(
  client: pg.Client,
  labId: string,
  input: {
    resultSummary: string
    results?: Record<string, unknown>
    markReviewed?: boolean
  },
): Promise<LabResult | null> {
  const res = await client.query(
    `UPDATE clinical.lab_results
        SET result_summary = $3,
            results = COALESCE($4::jsonb, results),
            status = CASE WHEN $5 THEN 'reviewed' ELSE 'resulted' END,
            resulted_at = COALESCE(resulted_at, now()),
            reviewed_at = CASE WHEN $5 THEN now() ELSE reviewed_at END,
            updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid
      RETURNING id`,
    [
      MASTER_TENANT(),
      labId,
      input.resultSummary,
      input.results ? JSON.stringify(input.results) : null,
      input.markReviewed === true,
    ],
  )
  if (res.rowCount === 0) return null
  const list = await listLabsForPractice(client)
  return list.find((l) => l.id === labId) ?? null
}

// ---------------------------------------------------------------------------
// §3.3.3 — pet medications: the chart's CURRENT medication list
// (clinical.pet_medications, migration 20261176)
//
// Distinct from clinical.prescriptions (documents this platform
// issued — the §3.3 face in patients.ts keeps showing those under
// their own name) and from med_reminders (the owner's dose alarms).
// Written by the attending vet for a patient in their care (the
// route enforces the §3.3 relationship predicate before calling)
// and by the owner for their own pet (owner calls are scoped by
// client_id in SQL, the reminders discipline). recorded_by_* on
// each row carries which side wrote it.
// ---------------------------------------------------------------------------

export interface PetMedication {
  id: string
  petId: string
  petName: string | null
  clientId: string
  medicationName: string
  dose: string | null
  frequency: string | null
  startedOn: string | null
  endedOn: string | null
  prescriberNote: string | null
  isActive: boolean
  recordedByType: "vet" | "owner"
  recordedById: string | null
  createdAt: string
}

function medDateStr(v: unknown): string | null {
  if (v == null) return null
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v)
}

function medIsoStr(v: unknown): string {
  if (v == null) return ""
  return v instanceof Date ? v.toISOString() : String(v)
}

function petMedicationRow(r: any): PetMedication {
  return {
    id: r.id,
    petId: r.pet_id,
    petName: r.pet_name ?? null,
    clientId: r.client_id,
    medicationName: r.medication_name,
    dose: r.dose ?? null,
    frequency: r.frequency ?? null,
    startedOn: medDateStr(r.started_on),
    endedOn: medDateStr(r.ended_on),
    prescriberNote: r.prescriber_note ?? null,
    isActive: r.is_active === true,
    recordedByType: r.recorded_by_type === "vet" ? "vet" : "owner",
    recordedById: r.recorded_by_id ?? null,
    createdAt: medIsoStr(r.created_at),
  }
}

const PET_MED_COLS = `pm.id, pm.pet_id, p.name AS pet_name, pm.client_id,
  pm.medication_name, pm.dose, pm.frequency, pm.started_on, pm.ended_on,
  pm.prescriber_note, pm.is_active, pm.recorded_by_type, pm.recorded_by_id,
  pm.created_at`

const PET_MED_FROM = `FROM clinical.pet_medications pm
  LEFT JOIN public.crm_pets p ON p.id = pm.pet_id AND p.tenant_id = $1`

async function petMedicationById(
  client: pg.Client,
  id: string,
): Promise<PetMedication | null> {
  const res = await client.query(
    `SELECT ${PET_MED_COLS} ${PET_MED_FROM}
      WHERE pm.tenant_id = $1 AND pm.id = $2::uuid LIMIT 1`,
    [MASTER_TENANT(), id],
  )
  return res.rows[0] ? petMedicationRow(res.rows[0]) : null
}

/** Every medication recorded for one pet — active first. The vet
 *  face (patients.ts) and the owner's pet-scoped calls share it; the
 *  CALLER enforces who may see the pet (relationship / ownership). */
export async function listMedicationsForPet(
  client: pg.Client,
  petId: string,
): Promise<PetMedication[]> {
  const res = await client.query(
    `SELECT ${PET_MED_COLS} ${PET_MED_FROM}
      WHERE pm.tenant_id = $1 AND pm.pet_id = $2::uuid
      ORDER BY pm.is_active DESC, pm.created_at DESC
      LIMIT 200`,
    [MASTER_TENANT(), petId],
  )
  return res.rows.map(petMedicationRow)
}

/** The owner's medication entries across all their pets. */
export async function listMedicationsForOwner(
  client: pg.Client,
  crmCustomerId: string,
): Promise<PetMedication[]> {
  const res = await client.query(
    `SELECT ${PET_MED_COLS} ${PET_MED_FROM}
      WHERE pm.tenant_id = $1 AND pm.client_id = $2
      ORDER BY pm.is_active DESC, pm.created_at DESC
      LIMIT 200`,
    [MASTER_TENANT(), crmCustomerId],
  )
  return res.rows.map(petMedicationRow)
}

export interface PetMedicationInput {
  medicationName: string
  dose?: string | null
  frequency?: string | null
  startedOn?: string | null
  endedOn?: string | null
  prescriberNote?: string | null
}

export async function createPetMedication(
  client: pg.Client,
  input: PetMedicationInput & {
    petId: string
    clientId: string
    recordedByType: "vet" | "owner"
    recordedById: string | null
  },
): Promise<PetMedication> {
  const res = await client.query(
    `INSERT INTO clinical.pet_medications
       (tenant_id, pet_id, client_id, medication_name, dose, frequency,
        started_on, ended_on, prescriber_note, recorded_by_type,
        recorded_by_id)
     VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, $7::date, $8::date, $9,
             $10, $11::uuid)
     RETURNING id`,
    [
      MASTER_TENANT(),
      input.petId,
      input.clientId,
      input.medicationName,
      input.dose ?? null,
      input.frequency ?? null,
      input.startedOn ?? null,
      input.endedOn ?? null,
      input.prescriberNote ?? null,
      input.recordedByType,
      input.recordedById,
    ],
  )
  const created = await petMedicationById(client, res.rows[0].id)
  if (!created) throw new Error("pet medication insert returned no row")
  return created
}

/** Who a medication write is scoped to: the owner (their CRM id) or
 *  the pet (the vet face — its route has already enforced the §3.3
 *  relationship predicate for that pet). */
export type PetRecordScope = { clientId: string } | { petId: string }

function scopeSql(scope: PetRecordScope): { column: string; value: string } {
  return "clientId" in scope
    ? { column: "client_id", value: scope.clientId }
    : { column: "pet_id", value: scope.petId }
}

export async function updatePetMedication(
  client: pg.Client,
  scope: PetRecordScope,
  medicationId: string,
  patch: Partial<PetMedicationInput> & { isActive?: boolean },
): Promise<PetMedication | null> {
  const sc = scopeSql(scope)
  const sets: string[] = []
  const values: unknown[] = [MASTER_TENANT(), sc.value, medicationId]
  const add = (col: string, val: unknown, cast = "") => {
    values.push(val)
    sets.push(`${col} = $${values.length}${cast}`)
  }
  if (patch.medicationName !== undefined) add("medication_name", patch.medicationName)
  if (patch.dose !== undefined) add("dose", patch.dose)
  if (patch.frequency !== undefined) add("frequency", patch.frequency)
  if (patch.startedOn !== undefined) add("started_on", patch.startedOn, "::date")
  if (patch.endedOn !== undefined) add("ended_on", patch.endedOn, "::date")
  if (patch.prescriberNote !== undefined) add("prescriber_note", patch.prescriberNote)
  if (patch.isActive !== undefined) add("is_active", patch.isActive)
  if (sets.length === 0) return null
  const res = await client.query(
    `UPDATE clinical.pet_medications SET ${sets.join(", ")}, updated_at = now()
      WHERE tenant_id = $1 AND ${sc.column} = $2 AND id = $3::uuid
      RETURNING id`,
    values,
  )
  if (res.rowCount === 0) return null
  return petMedicationById(client, medicationId)
}

export async function deletePetMedication(
  client: pg.Client,
  scope: PetRecordScope,
  medicationId: string,
): Promise<boolean> {
  const sc = scopeSql(scope)
  const res = await client.query(
    `DELETE FROM clinical.pet_medications
      WHERE tenant_id = $1 AND ${sc.column} = $2 AND id = $3::uuid`,
    [MASTER_TENANT(), sc.value, medicationId],
  )
  return (res.rowCount ?? 0) > 0
}

// ---------------------------------------------------------------------------
// §3.3.4 — pet allergies (clinical.pet_allergies, migration 20261176)
// ---------------------------------------------------------------------------

export type PetAllergySeverity = "mild" | "moderate" | "severe" | "life_threatening"

export const PET_ALLERGY_SEVERITIES: PetAllergySeverity[] = [
  "mild",
  "moderate",
  "severe",
  "life_threatening",
]

export interface PetAllergy {
  id: string
  petId: string
  petName: string | null
  clientId: string
  allergen: string
  reaction: string | null
  severity: PetAllergySeverity | null
  notedAt: string
  recordedByType: "vet" | "owner"
  recordedById: string | null
  createdAt: string
}

function petAllergyRow(r: any): PetAllergy {
  return {
    id: r.id,
    petId: r.pet_id,
    petName: r.pet_name ?? null,
    clientId: r.client_id,
    allergen: r.allergen,
    reaction: r.reaction ?? null,
    severity: (PET_ALLERGY_SEVERITIES as string[]).includes(r.severity)
      ? (r.severity as PetAllergySeverity)
      : null,
    notedAt: medIsoStr(r.noted_at),
    recordedByType: r.recorded_by_type === "vet" ? "vet" : "owner",
    recordedById: r.recorded_by_id ?? null,
    createdAt: medIsoStr(r.created_at),
  }
}

const PET_ALLERGY_COLS = `pa.id, pa.pet_id, p.name AS pet_name, pa.client_id,
  pa.allergen, pa.reaction, pa.severity, pa.noted_at,
  pa.recorded_by_type, pa.recorded_by_id, pa.created_at`

const PET_ALLERGY_FROM = `FROM clinical.pet_allergies pa
  LEFT JOIN public.crm_pets p ON p.id = pa.pet_id AND p.tenant_id = $1`

async function petAllergyById(
  client: pg.Client,
  id: string,
): Promise<PetAllergy | null> {
  const res = await client.query(
    `SELECT ${PET_ALLERGY_COLS} ${PET_ALLERGY_FROM}
      WHERE pa.tenant_id = $1 AND pa.id = $2::uuid LIMIT 1`,
    [MASTER_TENANT(), id],
  )
  return res.rows[0] ? petAllergyRow(res.rows[0]) : null
}

/** Every allergy recorded for one pet, most recently noted first.
 *  The caller enforces who may see the pet (see the medications
 *  note above). */
export async function listAllergiesForPet(
  client: pg.Client,
  petId: string,
): Promise<PetAllergy[]> {
  const res = await client.query(
    `SELECT ${PET_ALLERGY_COLS} ${PET_ALLERGY_FROM}
      WHERE pa.tenant_id = $1 AND pa.pet_id = $2::uuid
      ORDER BY pa.noted_at DESC, pa.created_at DESC
      LIMIT 200`,
    [MASTER_TENANT(), petId],
  )
  return res.rows.map(petAllergyRow)
}

/** The owner's allergy entries across all their pets. */
export async function listAllergiesForOwner(
  client: pg.Client,
  crmCustomerId: string,
): Promise<PetAllergy[]> {
  const res = await client.query(
    `SELECT ${PET_ALLERGY_COLS} ${PET_ALLERGY_FROM}
      WHERE pa.tenant_id = $1 AND pa.client_id = $2
      ORDER BY pa.noted_at DESC, pa.created_at DESC
      LIMIT 200`,
    [MASTER_TENANT(), crmCustomerId],
  )
  return res.rows.map(petAllergyRow)
}

export interface PetAllergyInput {
  allergen: string
  reaction?: string | null
  severity?: PetAllergySeverity | null
  notedAt?: string | null
}

export async function createPetAllergy(
  client: pg.Client,
  input: PetAllergyInput & {
    petId: string
    clientId: string
    recordedByType: "vet" | "owner"
    recordedById: string | null
  },
): Promise<PetAllergy> {
  const res = await client.query(
    `INSERT INTO clinical.pet_allergies
       (tenant_id, pet_id, client_id, allergen, reaction, severity,
        noted_at, recorded_by_type, recorded_by_id)
     VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6,
             COALESCE($7::timestamptz, now()), $8, $9::uuid)
     RETURNING id`,
    [
      MASTER_TENANT(),
      input.petId,
      input.clientId,
      input.allergen,
      input.reaction ?? null,
      input.severity ?? null,
      input.notedAt ?? null,
      input.recordedByType,
      input.recordedById,
    ],
  )
  const created = await petAllergyById(client, res.rows[0].id)
  if (!created) throw new Error("pet allergy insert returned no row")
  return created
}

export async function updatePetAllergy(
  client: pg.Client,
  scope: PetRecordScope,
  allergyId: string,
  patch: Partial<PetAllergyInput>,
): Promise<PetAllergy | null> {
  const sc = scopeSql(scope)
  const sets: string[] = []
  const values: unknown[] = [MASTER_TENANT(), sc.value, allergyId]
  const add = (col: string, val: unknown, cast = "") => {
    values.push(val)
    sets.push(`${col} = $${values.length}${cast}`)
  }
  if (patch.allergen !== undefined) add("allergen", patch.allergen)
  if (patch.reaction !== undefined) add("reaction", patch.reaction)
  if (patch.severity !== undefined) add("severity", patch.severity)
  if (patch.notedAt !== undefined) add("noted_at", patch.notedAt, "::timestamptz")
  if (sets.length === 0) return null
  const res = await client.query(
    `UPDATE clinical.pet_allergies SET ${sets.join(", ")}, updated_at = now()
      WHERE tenant_id = $1 AND ${sc.column} = $2 AND id = $3::uuid
      RETURNING id`,
    values,
  )
  if (res.rowCount === 0) return null
  return petAllergyById(client, allergyId)
}

export async function deletePetAllergy(
  client: pg.Client,
  scope: PetRecordScope,
  allergyId: string,
): Promise<boolean> {
  const sc = scopeSql(scope)
  const res = await client.query(
    `DELETE FROM clinical.pet_allergies
      WHERE tenant_id = $1 AND ${sc.column} = $2 AND id = $3::uuid`,
    [MASTER_TENANT(), sc.value, allergyId],
  )
  return (res.rowCount ?? 0) > 0
}
