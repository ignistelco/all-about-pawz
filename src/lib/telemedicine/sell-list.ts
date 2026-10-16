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

export { resolveTelemedVet, rxSessionUser }
export type { TelemedVetActor }

// ============================================================================
// telemedicine/sell-list.ts — Telemedicine §14: SELL & LIST (vets)
// (tree §14 ★ [6] — "14.1 Public vet profile / storefront ⚡ M11,M14 P1 ·
//  14.2 Service listings (consult types, durations) ⚡ M11,M14 P1 ·
//  14.3 Availability & scheduling ⚡ M11,M14 P1 · 14.4 Pricing, packages
//  & follow-up plans ⚡ M3,M14 P1 · 14.5 Ratings & reviews ⚡ M14 P2 ·
//  14.6 Earnings dashboard ⚡ M3,M14 P1").
//
// CENSUS (live schema read FIRSTHAND via information_schema +
// pg_constraint, 2026-10-14 — never inferred from names):
//
//   WHAT A "LISTING" IS IN THIS PORTAL, IN THE TREE'S OWN WORDS:
//   §14.2's parenthetical — "(consult types, durations)". A listing is
//   a consult type a vet offers, with its duration. It is NOT the
//   seller portal's seller_listings (a different domain; §14's module
//   tags are M11/M14 — no contract points §14 at commerce stores).
//   §14.1's "storefront" is the vet's PUBLIC PROFILE — the roster
//   record's presentation, the same record §19's booking roster reads.
//
//   14.1 — PARTIAL, BUILT HERE. The presentation fields exist on the
//   roster record itself (veterinarians, firsthand): display_name
//   (GENERATED ALWAYS as first_name || ' ' || last_name — a name is
//   credentialing identity, never self-edited here), bio, photo_url,
//   specialties (text[]), timezone. The §19 customer roster read
//   (customer.ts listTelemedVets) surfaces name + specialties only and
//   carries credential state as data. No vet-side face existed to
//   manage the presentation, and no public shape carried bio/photo.
//   Built below: the vet's own presentation read + write, and the
//   public storefront read (§14.1's face) over the same record.
//
//   14.2 — GATED (NO STORE). consultation_sessions (firsthand, 41
//   columns) carries NO consult-type column; durations exist only as
//   realized duration_minutes on held sessions. A platform-wide name
//   search finds no telemed services/offerings store (the services
//   tables belong to the CRM/grooming and seller domains). Consult
//   types + their durations have no home — Sunny's schema call. NOT
//   built; nothing is invented to stand in for the store.
//
//   14.3 — MISSING, BUILT HERE. vet_shifts exists (firsthand): id,
//   vet_id (FK → veterinarians(id) ON DELETE CASCADE), state_code,
//   start_time, end_time (CHECK end_time > start_time), is_booked,
//   consultation_id, created_at, tenant_id — a vet's bookable windows
//   per state. Before this lib it had ZERO readers and ZERO writers
//   anywhere in the codebase. Built below: the vet's own availability
//   writer/reader (declare / list / remove an unbooked window).
//
//   14.4 — MONEY-GATED BY ITS TAG (⚡ M3). Pricing, packages &
//   follow-up plans wait on the money-model ruling (vets keep the fee
//   + platform commission vs platform sets the fee — the addendum's
//   early-decision flag, gates §17.1/§1.8). The consult fee itself was
//   settled by the owner's 2026-10-16 ruling: it is an ADMIN-SET
//   setting (telemedicine/pricing.ts), stamped onto the session at
//   booking and read back by §19. Packages and follow-up plans have
//   no store at all and remain the owner's call. Named, NOT built.
//
//   14.5 — GATED (NO STORE). Ratings & reviews is M14-only (not a
//   money leaf), but the platform's only reviews store is the shop's
//   (reviews, firsthand: product_id NOT NULL — product-keyed), and
//   consultation_sessions carries no rating column. No vet-rating
//   store exists — Sunny's schema call. NOT built.
//
//   14.6 — MONEY-GATED BY ITS TAG (⚡ M3). The earnings dashboard
//   reads the money spine (consultation_sessions.vet_payout_cents /
//   platform_fee_cents, veterinarians.payout_rate_multiplier) whose
//   model is the same unruled question as 14.4. Named, NOT built.
//
//   THE CREDENTIALING GATE. A vet PRESENTS — publicly, as bookable —
//   only at the module-1 lifecycle's terminal state: credential_status
//   = 'VERIFIED' AND status = 'active' (both CHECKs firsthand:
//   credential_status ∈ PENDING | VERIFIED | REJECTED; status ∈
//   pending | active | suspended | inactive). A pending vet may
//   prepare their profile and declare availability ahead of activation
//   (onboarding work, inert until then); neither presents. The gate is
//   enforced at the presentation read below — getPublicVetPresentation
//   returns null for anyone else — and every own-face read carries the
//   derived state so it is never hidden from the vet.
//
//   IDENTITY / MONEY FIELDS ARE NOT SELF-SERVED HERE. first_name,
//   last_name (and the generated display_name), credential_status,
//   status, the Stripe fields, payout_rate_multiplier and the
//   malpractice fields belong to credentialing (§1.3/§1.4, §12.2) and
//   the money modules — the profile route refuses them outright.
//
//   AUDIT. Every mutation writes one telemed_audit_log row via
//   writeTelemedAudit (HIPAA standard, actor ID-tagged):
//   profile.updated / availability.declared / availability.removed.
//   Audit details carry field NAMES and scheduling facts, never bio
//   text. Refusals are not mutations and write no row. Reads are not
//   audited (the family's line — scoped self-reads and presentation
//   reads of this shape are not disclosures).
// ============================================================================

/** The presentation predicate: the module-1 terminal state. */
export function presentsPublicly(vet: {
  credentialStatus: string
  status: string
}): boolean {
  return vet.credentialStatus === "VERIFIED" && vet.status === "active"
}

export interface VetPresentation {
  id: string
  displayName: string
  bio: string | null
  photoUrl: string | null
  specialties: string[]
  timezone: string
  credentialStatus: string
  status: string
  /** Derived: VERIFIED + active — the vet presents as bookable. */
  presentsPublicly: boolean
}

function shapePresentation(r: any): VetPresentation {
  const base = {
    credentialStatus: r.credential_status,
    status: r.status,
  }
  return {
    id: r.id,
    displayName:
      r.display_name ||
      `${r.first_name || ""} ${r.last_name || ""}`.trim() ||
      "Veterinarian",
    bio: r.bio ?? null,
    photoUrl: r.photo_url ?? null,
    specialties: Array.isArray(r.specialties) ? r.specialties : [],
    timezone: r.timezone,
    ...base,
    presentsPublicly: presentsPublicly(base),
  }
}

const PRESENTATION_COLS = `id, first_name, last_name, display_name, bio,
  photo_url, specialties, timezone, credential_status, status`

/** §14.1 — the vet's own presentation, read from their roster record. */
export async function getOwnPresentation(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<VetPresentation | null> {
  const res = await client.query(
    `SELECT ${PRESENTATION_COLS} FROM clinical.veterinarians
      WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
    [MASTER_TENANT(), vet.id],
  )
  return res.rows[0] ? shapePresentation(res.rows[0]) : null
}

export interface PresentationPatch {
  bio?: string | null
  photoUrl?: string | null
  specialties?: string[]
  timezone?: string
}

/** The patch fields this face owns — anything else is refused upstream. */
export const PRESENTATION_FIELDS = [
  "bio",
  "photoUrl",
  "specialties",
  "timezone",
] as const

/** Identity / credentialing / money fields — never self-served here. */
export const REFUSED_PRESENTATION_FIELDS = [
  "firstName",
  "lastName",
  "displayName",
  "credentialStatus",
  "status",
  "stripeConnectedAccountId",
  "stripeOnboardingComplete",
  "payoutRateMultiplier",
  "malpracticePolicyNumber",
  "malpracticeExpiresAt",
] as const

export type UpdatePresentationResult =
  | { ok: true; presentation: VetPresentation }
  | { ok: false; error: "nothing_to_update" | "not_found" }

/**
 * §14.1 — the vet edits their own presentation (bio, photo, specialties,
 * timezone). The UPDATE is scoped to the vet's own roster row in the
 * resolved tenant; the changed field NAMES (never values) ride the
 * audit row.
 */
export async function updateOwnPresentation(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  patch: PresentationPatch,
): Promise<UpdatePresentationResult> {
  const sets: string[] = []
  const params: unknown[] = [MASTER_TENANT(), vet.id]
  const changed: string[] = []
  if (patch.bio !== undefined) {
    params.push(patch.bio)
    sets.push(`bio = $${params.length}`)
    changed.push("bio")
  }
  if (patch.photoUrl !== undefined) {
    params.push(patch.photoUrl)
    sets.push(`photo_url = $${params.length}`)
    changed.push("photoUrl")
  }
  if (patch.specialties !== undefined) {
    params.push(patch.specialties)
    sets.push(`specialties = $${params.length}::text[]`)
    changed.push("specialties")
  }
  if (patch.timezone !== undefined) {
    params.push(patch.timezone)
    sets.push(`timezone = $${params.length}`)
    changed.push("timezone")
  }
  if (!sets.length) return { ok: false, error: "nothing_to_update" }
  const res = await client.query(
    `UPDATE clinical.veterinarians
        SET ${sets.join(", ")}, updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid
      RETURNING ${PRESENTATION_COLS}`,
    params,
  )
  const row = res.rows[0]
  if (!row) return { ok: false, error: "not_found" }
  const presentation = shapePresentation(row)
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action: "profile.updated",
    details: { vetId: vet.id, fields: changed },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true, presentation }
}

export interface VetShift {
  id: string
  stateCode: string
  startTime: string
  endTime: string
  isBooked: boolean
  consultationId: string | null
  /** Derived for the vet's own face: the window presents as bookable. */
  bookable: boolean
}

function shapeShift(r: any, vetPresents: boolean): VetShift {
  const start = new Date(r.start_time)
  const end = new Date(r.end_time)
  return {
    id: r.id,
    stateCode: String(r.state_code || "").trim(),
    startTime: start.toISOString(),
    endTime: end.toISOString(),
    isBooked: r.is_booked === true,
    consultationId: r.consultation_id ?? null,
    bookable:
      vetPresents && r.is_booked !== true && end.getTime() > Date.now(),
  }
}

const SHIFT_COLS = `id, state_code, start_time, end_time, is_booked,
  consultation_id`

/** §14.3 — the vet's own declared windows, soonest first. */
export async function listOwnShifts(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<VetShift[]> {
  const res = await client.query(
    `SELECT ${SHIFT_COLS} FROM clinical.vet_shifts
      WHERE vet_id = $1::uuid
      ORDER BY start_time ASC`,
    [vet.id],
  )
  const vetPresents = presentsPublicly(vet)
  return res.rows.map((r: any) => shapeShift(r, vetPresents))
}

export type DeclareShiftResult =
  | { ok: true; shift: VetShift }
  | { ok: false; error: "invalid_window" | "not_found" }

/**
 * §14.3 — declare one availability window. The store's own CHECK
 * (end_time > start_time) is the schema's word; the route validates
 * first so the vet gets a clean refusal, and the guard is repeated
 * here so no caller can land an inverted window. The row carries the
 * roster record's own tenant.
 */
export async function declareShift(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  input: { stateCode: string; startTime: Date; endTime: Date },
): Promise<DeclareShiftResult> {
  if (input.endTime.getTime() <= input.startTime.getTime()) {
    return { ok: false, error: "invalid_window" }
  }
  const tenant = await client.query(
    `SELECT tenant_id FROM clinical.veterinarians WHERE id = $1::uuid LIMIT 1`,
    [vet.id],
  )
  if (!tenant.rows[0]) return { ok: false, error: "not_found" }
  const res = await client.query(
    `INSERT INTO clinical.vet_shifts
       (vet_id, tenant_id, state_code, start_time, end_time, is_booked)
     VALUES ($1::uuid, $2::uuid, $3, $4::timestamptz, $5::timestamptz, false)
     RETURNING ${SHIFT_COLS}`,
    [
      vet.id,
      tenant.rows[0].tenant_id,
      input.stateCode,
      input.startTime.toISOString(),
      input.endTime.toISOString(),
    ],
  )
  const shift = shapeShift(res.rows[0], presentsPublicly(vet))
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action: "availability.declared",
    details: {
      vetId: vet.id,
      shiftId: shift.id,
      stateCode: shift.stateCode,
      startTime: shift.startTime,
      endTime: shift.endTime,
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true, shift }
}

export type RemoveShiftResult =
  | { ok: true }
  | { ok: false; error: "not_found" | "booked" }

/**
 * §14.3 — remove one of the vet's own windows. A BOOKED window (or one
 * carrying a consultation_id) is refused: it is a held consult's
 * record, and unwinding a booking is §2's domain, not this face's.
 */
export async function removeShift(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  shiftId: string,
): Promise<RemoveShiftResult> {
  const existing = await client.query(
    `SELECT ${SHIFT_COLS} FROM clinical.vet_shifts
      WHERE id = $1::uuid AND vet_id = $2::uuid LIMIT 1`,
    [shiftId, vet.id],
  )
  const row = existing.rows[0]
  if (!row) return { ok: false, error: "not_found" }
  if (row.is_booked === true || row.consultation_id) {
    return { ok: false, error: "booked" }
  }
  await client.query(
    `DELETE FROM clinical.vet_shifts WHERE id = $1::uuid AND vet_id = $2::uuid`,
    [shiftId, vet.id],
  )
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action: "availability.removed",
    details: {
      vetId: vet.id,
      shiftId,
      stateCode: String(row.state_code || "").trim(),
      startTime: new Date(row.start_time).toISOString(),
      endTime: new Date(row.end_time).toISOString(),
    },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true }
}

export interface PublicVetPresentation extends VetPresentation {
  /** §14.3's bookable face: unbooked windows that have not yet ended. */
  upcomingWindows: Array<{
    id: string
    stateCode: string
    startTime: string
    endTime: string
  }>
}

/**
 * §14.1 — THE PUBLIC STOREFRONT READ, and the credentialing gate's
 * enforcement point: the presentation exists here ONLY for a vet at
 * the module-1 terminal state (credential VERIFIED + roster status
 * active). A pending / rejected / suspended vet returns null —
 * indistinguishable from a vet who doesn't exist — so nothing about
 * an uncredentialed vet presents as bookable through this face.
 */
export async function getPublicVetPresentation(
  client: pg.Client,
  vetId: string,
): Promise<PublicVetPresentation | null> {
  const res = await client.query(
    `SELECT ${PRESENTATION_COLS} FROM clinical.veterinarians
      WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
    [MASTER_TENANT(), vetId],
  )
  const row = res.rows[0]
  if (!row) return null
  const presentation = shapePresentation(row)
  if (!presentation.presentsPublicly) return null
  const windows = await client.query(
    `SELECT id, state_code, start_time, end_time FROM clinical.vet_shifts
      WHERE vet_id = $1::uuid AND is_booked = false AND end_time > now()
      ORDER BY start_time ASC LIMIT 50`,
    [vetId],
  )
  return {
    ...presentation,
    upcomingWindows: windows.rows.map((w: any) => ({
      id: w.id,
      stateCode: String(w.state_code || "").trim(),
      startTime: new Date(w.start_time).toISOString(),
      endTime: new Date(w.end_time).toISOString(),
    })),
  }
}
