import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"

// ============================================================================
// Telemedicine §9.3 + §4.2 — the two clinical stores the census found
// missing entirely: medication reminders (clinical.med_reminders,
// migration 20261082) and lab results (clinical.lab_results, migration
// 20261083). Every function here is fail-soft about the tables not
// existing yet: a 42P01 surfaces as CareStoreMissingError and the API
// layer answers an honest "not provisioned yet" instead of a 500 or a
// fabricated empty list presented as real.
// ============================================================================

export class CareStoreMissingError extends Error {
  readonly code = "42P01"
  constructor(table: string) {
    super(`clinical store not provisioned: ${table}`)
    this.name = "CareStoreMissingError"
  }
}

function rethrow(err: unknown, table: string): never {
  if ((err as { code?: string } | null)?.code === "42P01") {
    throw new CareStoreMissingError(table)
  }
  throw err
}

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
  try {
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
  } catch (err) {
    rethrow(err, "med_reminders")
  }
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
  try {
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
  } catch (err) {
    rethrow(err, "med_reminders")
  }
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
  try {
    const res = await client.query(
      `UPDATE clinical.med_reminders SET ${sets.join(", ")}, updated_at = now()
        WHERE tenant_id = $1 AND client_id = $2 AND id = $3::uuid
        RETURNING id`,
      values,
    )
    if (res.rowCount === 0) return null
    const list = await listRemindersForOwner(client, crmCustomerId)
    return list.find((r) => r.id === reminderId) ?? null
  } catch (err) {
    rethrow(err, "med_reminders")
  }
}

export async function deleteReminder(
  client: pg.Client,
  crmCustomerId: string,
  reminderId: string,
): Promise<boolean> {
  try {
    const res = await client.query(
      `DELETE FROM clinical.med_reminders
        WHERE tenant_id = $1 AND client_id = $2 AND id = $3::uuid`,
      [MASTER_TENANT(), crmCustomerId, reminderId],
    )
    return (res.rowCount ?? 0) > 0
  } catch (err) {
    rethrow(err, "med_reminders")
  }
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
  try {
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
  } catch (err) {
    rethrow(err, "med_reminders")
  }
}

export async function markReminderSent(
  client: pg.Client,
  reminderId: string,
): Promise<void> {
  try {
    await client.query(
      `UPDATE clinical.med_reminders
          SET last_sent_on = CURRENT_DATE, updated_at = now()
        WHERE tenant_id = $1 AND id = $2::uuid`,
      [MASTER_TENANT(), reminderId],
    )
  } catch (err) {
    rethrow(err, "med_reminders")
  }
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
  try {
    const res = await client.query(
      `SELECT ${LAB_COLS} ${LAB_FROM}
        WHERE lr.tenant_id = $1 AND lr.client_id = $2
        ORDER BY lr.ordered_at DESC
        LIMIT 200`,
      [MASTER_TENANT(), crmCustomerId],
    )
    return res.rows.map(labRow)
  } catch (err) {
    rethrow(err, "lab_results")
  }
}

/** The vet's lab queue: everything pending first, then recent results
 *  across the practice (clinical-team visibility, same posture as the
 *  consultation queue). */
export async function listLabsForPractice(client: pg.Client): Promise<LabResult[]> {
  try {
    const res = await client.query(
      `SELECT ${LAB_COLS} ${LAB_FROM}
        WHERE lr.tenant_id = $1
        ORDER BY (lr.status = 'pending') DESC, lr.ordered_at DESC
        LIMIT 200`,
      [MASTER_TENANT()],
    )
    return res.rows.map(labRow)
  } catch (err) {
    rethrow(err, "lab_results")
  }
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
  try {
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
  } catch (err) {
    rethrow(err, "lab_results")
  }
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
  try {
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
  } catch (err) {
    rethrow(err, "lab_results")
  }
}
