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
//   14.2 — BUILT 2026-10-24 (owner build order superseding the
//   earlier schema-call gate). clinical.vet_service_listings
//   (migration 20261177): the vet's own consult types with their
//   durations — name, description, duration_minutes, active flag,
//   sort order — written and read below, managed on the vet's
//   Listings & packages page, and presented on the §14.1 storefront.
//   A listing is descriptive: the consult fee itself stays the
//   admin-set setting (§14.4 note) stamped at booking.
//
//   14.3 — MISSING, BUILT HERE. vet_shifts exists (firsthand): id,
//   vet_id (FK → veterinarians(id) ON DELETE CASCADE), state_code,
//   start_time, end_time (CHECK end_time > start_time), is_booked,
//   consultation_id, created_at, tenant_id — a vet's bookable windows
//   per state. Before this lib it had ZERO readers and ZERO writers
//   anywhere in the codebase. Built below: the vet's own availability
//   writer/reader (declare / list / remove an unbooked window).
//
//   14.4 — BUILT 2026-10-24 (owner build order). The consult fee
//   itself stays as settled by the owner's 2026-10-16 ruling: an
//   ADMIN-SET setting (telemedicine/pricing.ts), stamped onto the
//   session at booking. Packages & follow-up plans — the part that
//   had no store — now live in clinical.vet_care_packages
//   (migration 20261177): name, description, what's included, price,
//   follow-up count, validity window, active flag. A package is a
//   vet-authored offer presented on the storefront; selling one
//   still runs through the consult money spine (no second charge
//   path is invented here).
//
//   14.5 — BUILT 2026-10-24 (owner build order). clinical.vet_reviews
//   (migration 20261177): one review per COMPLETED consultation
//   session (UNIQUE per session), written only by that session's own
//   client, rating 1–5 plus free text. The public face is the
//   storefront's summary + recent reviews — reviewer identity never
//   rides the public shape. Distinct from the shop's product-keyed
//   reviews store, which cannot carry a vet rating.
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
  /** §14.2's public face: the vet's active consult types + durations. */
  listings: VetServiceListing[]
  /** §14.4's public face: the vet's active packages & follow-up plans. */
  packages: VetCarePackage[]
  /** §14.5's public face: the rating summary + recent published reviews. */
  rating: VetRatingSummary
  reviews: PublicVetReview[]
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
  const [listings, packages, rating, reviews] = await Promise.all([
    listPublicListings(client, vetId),
    listPublicPackages(client, vetId),
    getVetRatingSummary(client, vetId),
    listPublicVetReviews(client, vetId),
  ])
  return {
    ...presentation,
    upcomingWindows: windows.rows.map((w: any) => ({
      id: w.id,
      stateCode: String(w.state_code || "").trim(),
      startTime: new Date(w.start_time).toISOString(),
      endTime: new Date(w.end_time).toISOString(),
    })),
    listings,
    packages,
    rating,
    reviews,
  }
}

// ---------------------------------------------------------------------------
// §14.2 — service listings (clinical.vet_service_listings, migration
// 20261177): the consult types a vet offers, with their durations.
// ---------------------------------------------------------------------------

export interface VetServiceListing {
  id: string
  name: string
  description: string | null
  durationMinutes: number
  isActive: boolean
  sortOrder: number
}

function shapeListing(r: any): VetServiceListing {
  return {
    id: r.id,
    name: r.name,
    description: r.description ?? null,
    durationMinutes: Number(r.duration_minutes),
    isActive: r.is_active === true,
    sortOrder: Number(r.sort_order ?? 0),
  }
}

const LISTING_COLS = `id, name, description, duration_minutes, is_active, sort_order`

/** §14.2 — the vet's own listings, active first, in their sort order. */
export async function listOwnListings(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<VetServiceListing[]> {
  const res = await client.query(
    `SELECT ${LISTING_COLS} FROM clinical.vet_service_listings
      WHERE tenant_id = $1 AND vet_id = $2::uuid
      ORDER BY is_active DESC, sort_order ASC, name ASC LIMIT 100`,
    [MASTER_TENANT(), vet.id],
  )
  return res.rows.map(shapeListing)
}

/** §14.2 — the ACTIVE listings a storefront presents for a vet. */
export async function listPublicListings(
  client: pg.Client,
  vetId: string,
): Promise<VetServiceListing[]> {
  const res = await client.query(
    `SELECT ${LISTING_COLS} FROM clinical.vet_service_listings
      WHERE tenant_id = $1 AND vet_id = $2::uuid AND is_active = true
      ORDER BY sort_order ASC, name ASC LIMIT 50`,
    [MASTER_TENANT(), vetId],
  )
  return res.rows.map(shapeListing)
}

export interface ListingInput {
  name: string
  description?: string | null
  durationMinutes: number
  sortOrder?: number
}

export type ListingWriteResult =
  | { ok: true; listing: VetServiceListing }
  | { ok: false; error: "duplicate" | "not_found" }

export async function createListing(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  input: ListingInput,
): Promise<ListingWriteResult> {
  try {
    const res = await client.query(
      `INSERT INTO clinical.vet_service_listings
         (tenant_id, vet_id, name, description, duration_minutes, sort_order)
       VALUES ($1, $2::uuid, $3, $4, $5, $6)
       RETURNING ${LISTING_COLS}`,
      [
        MASTER_TENANT(),
        vet.id,
        input.name,
        input.description ?? null,
        input.durationMinutes,
        input.sortOrder ?? 0,
      ],
    )
    const listing = shapeListing(res.rows[0])
    await writeTelemedAudit(client, {
      tenantId: MASTER_TENANT(),
      actorId: actorAuthUserId,
      actorType: "vet",
      action: "listing.created",
      details: { vetId: vet.id, listingId: listing.id, name: listing.name, durationMinutes: listing.durationMinutes },
      ipAddress: requestIp(req),
      userAgent: requestUserAgent(req),
    })
    return { ok: true, listing }
  } catch (e: any) {
    if (e?.code === "23505") return { ok: false, error: "duplicate" }
    throw e
  }
}

export async function updateListing(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  listingId: string,
  patch: Partial<ListingInput> & { isActive?: boolean },
): Promise<ListingWriteResult> {
  const sets: string[] = []
  const params: unknown[] = [MASTER_TENANT(), vet.id, listingId]
  const changed: string[] = []
  const add = (col: string, val: unknown, field: string, cast = "") => {
    params.push(val)
    sets.push(`${col} = $${params.length}${cast}`)
    changed.push(field)
  }
  if (patch.name !== undefined) add("name", patch.name, "name")
  if (patch.description !== undefined) add("description", patch.description, "description")
  if (patch.durationMinutes !== undefined) add("duration_minutes", patch.durationMinutes, "durationMinutes")
  if (patch.sortOrder !== undefined) add("sort_order", patch.sortOrder, "sortOrder")
  if (patch.isActive !== undefined) add("is_active", patch.isActive, "isActive")
  if (!sets.length) return { ok: false, error: "not_found" }
  try {
    const res = await client.query(
      `UPDATE clinical.vet_service_listings SET ${sets.join(", ")}, updated_at = now()
        WHERE tenant_id = $1 AND vet_id = $2::uuid AND id = $3::uuid
        RETURNING ${LISTING_COLS}`,
      params,
    )
    if (!res.rows[0]) return { ok: false, error: "not_found" }
    const listing = shapeListing(res.rows[0])
    await writeTelemedAudit(client, {
      tenantId: MASTER_TENANT(),
      actorId: actorAuthUserId,
      actorType: "vet",
      action: "listing.updated",
      details: { vetId: vet.id, listingId, fields: changed },
      ipAddress: requestIp(req),
      userAgent: requestUserAgent(req),
    })
    return { ok: true, listing }
  } catch (e: any) {
    if (e?.code === "23505") return { ok: false, error: "duplicate" }
    throw e
  }
}

export async function deleteListing(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  listingId: string,
): Promise<{ ok: boolean }> {
  const res = await client.query(
    `DELETE FROM clinical.vet_service_listings
      WHERE tenant_id = $1 AND vet_id = $2::uuid AND id = $3::uuid
      RETURNING id`,
    [MASTER_TENANT(), vet.id, listingId],
  )
  if (!res.rows[0]) return { ok: false }
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action: "listing.removed",
    details: { vetId: vet.id, listingId },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true }
}

// ---------------------------------------------------------------------------
// §14.4 — pricing, packages & follow-up plans (clinical.vet_care_packages,
// migration 20261177). The consult fee stays admin-set (pricing.ts);
// these are the vet's own authored offers presented beside it.
// ---------------------------------------------------------------------------

export interface VetCarePackage {
  id: string
  name: string
  description: string | null
  includes: string | null
  priceCents: number
  followUpCount: number
  validityDays: number | null
  isActive: boolean
}

function shapePackage(r: any): VetCarePackage {
  return {
    id: r.id,
    name: r.name,
    description: r.description ?? null,
    includes: r.includes ?? null,
    priceCents: Number(r.price_cents),
    followUpCount: Number(r.follow_up_count ?? 0),
    validityDays: r.validity_days == null ? null : Number(r.validity_days),
    isActive: r.is_active === true,
  }
}

const PACKAGE_COLS = `id, name, description, includes, price_cents,
  follow_up_count, validity_days, is_active`

export async function listOwnPackages(
  client: pg.Client,
  vet: TelemedVetActor,
): Promise<VetCarePackage[]> {
  const res = await client.query(
    `SELECT ${PACKAGE_COLS} FROM clinical.vet_care_packages
      WHERE tenant_id = $1 AND vet_id = $2::uuid
      ORDER BY is_active DESC, name ASC LIMIT 100`,
    [MASTER_TENANT(), vet.id],
  )
  return res.rows.map(shapePackage)
}

export async function listPublicPackages(
  client: pg.Client,
  vetId: string,
): Promise<VetCarePackage[]> {
  const res = await client.query(
    `SELECT ${PACKAGE_COLS} FROM clinical.vet_care_packages
      WHERE tenant_id = $1 AND vet_id = $2::uuid AND is_active = true
      ORDER BY name ASC LIMIT 50`,
    [MASTER_TENANT(), vetId],
  )
  return res.rows.map(shapePackage)
}

export interface PackageInput {
  name: string
  description?: string | null
  includes?: string | null
  priceCents: number
  followUpCount?: number
  validityDays?: number | null
}

export type PackageWriteResult =
  | { ok: true; pkg: VetCarePackage }
  | { ok: false; error: "duplicate" | "not_found" }

export async function createPackage(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  input: PackageInput,
): Promise<PackageWriteResult> {
  try {
    const res = await client.query(
      `INSERT INTO clinical.vet_care_packages
         (tenant_id, vet_id, name, description, includes, price_cents,
          follow_up_count, validity_days)
       VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8)
       RETURNING ${PACKAGE_COLS}`,
      [
        MASTER_TENANT(),
        vet.id,
        input.name,
        input.description ?? null,
        input.includes ?? null,
        input.priceCents,
        input.followUpCount ?? 0,
        input.validityDays ?? null,
      ],
    )
    const pkg = shapePackage(res.rows[0])
    await writeTelemedAudit(client, {
      tenantId: MASTER_TENANT(),
      actorId: actorAuthUserId,
      actorType: "vet",
      action: "package.created",
      details: { vetId: vet.id, packageId: pkg.id, name: pkg.name, priceCents: pkg.priceCents },
      ipAddress: requestIp(req),
      userAgent: requestUserAgent(req),
    })
    return { ok: true, pkg }
  } catch (e: any) {
    if (e?.code === "23505") return { ok: false, error: "duplicate" }
    throw e
  }
}

export async function updatePackage(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  packageId: string,
  patch: Partial<PackageInput> & { isActive?: boolean },
): Promise<PackageWriteResult> {
  const sets: string[] = []
  const params: unknown[] = [MASTER_TENANT(), vet.id, packageId]
  const changed: string[] = []
  const add = (col: string, val: unknown, field: string) => {
    params.push(val)
    sets.push(`${col} = $${params.length}`)
    changed.push(field)
  }
  if (patch.name !== undefined) add("name", patch.name, "name")
  if (patch.description !== undefined) add("description", patch.description, "description")
  if (patch.includes !== undefined) add("includes", patch.includes, "includes")
  if (patch.priceCents !== undefined) add("price_cents", patch.priceCents, "priceCents")
  if (patch.followUpCount !== undefined) add("follow_up_count", patch.followUpCount, "followUpCount")
  if (patch.validityDays !== undefined) add("validity_days", patch.validityDays, "validityDays")
  if (patch.isActive !== undefined) add("is_active", patch.isActive, "isActive")
  if (!sets.length) return { ok: false, error: "not_found" }
  try {
    const res = await client.query(
      `UPDATE clinical.vet_care_packages SET ${sets.join(", ")}, updated_at = now()
        WHERE tenant_id = $1 AND vet_id = $2::uuid AND id = $3::uuid
        RETURNING ${PACKAGE_COLS}`,
      params,
    )
    if (!res.rows[0]) return { ok: false, error: "not_found" }
    const pkg = shapePackage(res.rows[0])
    await writeTelemedAudit(client, {
      tenantId: MASTER_TENANT(),
      actorId: actorAuthUserId,
      actorType: "vet",
      action: "package.updated",
      details: { vetId: vet.id, packageId, fields: changed },
      ipAddress: requestIp(req),
      userAgent: requestUserAgent(req),
    })
    return { ok: true, pkg }
  } catch (e: any) {
    if (e?.code === "23505") return { ok: false, error: "duplicate" }
    throw e
  }
}

export async function deletePackage(
  client: pg.Client,
  vet: TelemedVetActor,
  actorAuthUserId: string | null,
  req: Request,
  packageId: string,
): Promise<{ ok: boolean }> {
  const res = await client.query(
    `DELETE FROM clinical.vet_care_packages
      WHERE tenant_id = $1 AND vet_id = $2::uuid AND id = $3::uuid
      RETURNING id`,
    [MASTER_TENANT(), vet.id, packageId],
  )
  if (!res.rows[0]) return { ok: false }
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: actorAuthUserId,
    actorType: "vet",
    action: "package.removed",
    details: { vetId: vet.id, packageId },
    ipAddress: requestIp(req),
    userAgent: requestUserAgent(req),
  })
  return { ok: true }
}

// ---------------------------------------------------------------------------
// §14.5 — ratings & reviews (clinical.vet_reviews, migration 20261177).
// One review per completed consultation session, written by that
// session's own client. The public shape carries no reviewer identity.
// ---------------------------------------------------------------------------

export interface VetRatingSummary {
  average: number | null
  count: number
}

export interface PublicVetReview {
  id: string
  rating: number
  reviewText: string | null
  createdAt: string
}

export async function getVetRatingSummary(
  client: pg.Client,
  vetId: string,
): Promise<VetRatingSummary> {
  const res = await client.query(
    `SELECT COUNT(*)::int AS n, AVG(rating)::numeric(3,2) AS avg
       FROM clinical.vet_reviews
      WHERE tenant_id = $1 AND vet_id = $2::uuid AND is_published = true`,
    [MASTER_TENANT(), vetId],
  )
  const n = Number(res.rows[0]?.n ?? 0)
  return {
    average: n > 0 && res.rows[0]?.avg != null ? Number(res.rows[0].avg) : null,
    count: n,
  }
}

export async function listPublicVetReviews(
  client: pg.Client,
  vetId: string,
  limit = 10,
): Promise<PublicVetReview[]> {
  const res = await client.query(
    `SELECT id, rating, review_text, created_at FROM clinical.vet_reviews
      WHERE tenant_id = $1 AND vet_id = $2::uuid AND is_published = true
      ORDER BY created_at DESC LIMIT $3`,
    [MASTER_TENANT(), vetId, limit],
  )
  return res.rows.map((r: any) => ({
    id: r.id,
    rating: Number(r.rating),
    reviewText: r.review_text ?? null,
    createdAt:
      r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }))
}

/** The owner's own latest review of a vet, if they have written one. */
export async function getOwnVetReview(
  client: pg.Client,
  crmCustomerId: string,
  vetId: string,
): Promise<PublicVetReview | null> {
  const res = await client.query(
    `SELECT id, rating, review_text, created_at FROM clinical.vet_reviews
      WHERE tenant_id = $1 AND vet_id = $2::uuid AND client_id = $3::uuid
      ORDER BY created_at DESC LIMIT 1`,
    [MASTER_TENANT(), vetId, crmCustomerId],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    id: r.id,
    rating: Number(r.rating),
    reviewText: r.review_text ?? null,
    createdAt:
      r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  }
}

/**
 * The newest COMPLETED session this client holds with this vet that
 * carries no review yet — the one a new review attaches to. Null when
 * the client has nothing reviewable (no completed consult, or every
 * completed consult already reviewed).
 */
export async function findReviewableSession(
  client: pg.Client,
  crmCustomerId: string,
  vetId: string,
): Promise<{ sessionId: string } | null> {
  const res = await client.query(
    `SELECT s.id FROM clinical.consultation_sessions s
      WHERE s.tenant_id = $1 AND s.client_id = $2::uuid AND s.vet_id = $3::uuid
        AND s.status = 'completed'
        AND NOT EXISTS (
          SELECT 1 FROM clinical.vet_reviews r
           WHERE r.tenant_id = $1 AND r.session_id = s.id
        )
      ORDER BY s.ended_at DESC NULLS LAST, s.created_at DESC
      LIMIT 1`,
    [MASTER_TENANT(), crmCustomerId, vetId],
  )
  return res.rows[0] ? { sessionId: res.rows[0].id } : null
}

export type SubmitReviewResult =
  | { ok: true; review: PublicVetReview }
  | { ok: false; error: "no_reviewable_session" | "already_reviewed" }

/**
 * §14.5 — record one client's review of a vet. The session is
 * re-verified inside the write (this client, this vet, completed),
 * and the store's UNIQUE (tenant, session) is the duplicate guard.
 */
export async function submitVetReview(
  client: pg.Client,
  input: {
    vetId: string
    crmCustomerId: string
    sessionId: string
    rating: number
    reviewText: string | null
    actorAuthUserId: string | null
  },
  req: Request,
): Promise<SubmitReviewResult> {
  const gate = await client.query(
    `SELECT id FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND id = $2::uuid AND client_id = $3::uuid
        AND vet_id = $4::uuid AND status = 'completed' LIMIT 1`,
    [MASTER_TENANT(), input.sessionId, input.crmCustomerId, input.vetId],
  )
  if (!gate.rows[0]) return { ok: false, error: "no_reviewable_session" }
  try {
    const res = await client.query(
      `INSERT INTO clinical.vet_reviews
         (tenant_id, vet_id, client_id, session_id, rating, review_text)
       VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5, $6)
       RETURNING id, rating, review_text, created_at`,
      [
        MASTER_TENANT(),
        input.vetId,
        input.crmCustomerId,
        input.sessionId,
        input.rating,
        input.reviewText,
      ],
    )
    const r = res.rows[0]
    const review: PublicVetReview = {
      id: r.id,
      rating: Number(r.rating),
      reviewText: r.review_text ?? null,
      createdAt:
        r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    }
    await writeTelemedAudit(client, {
      tenantId: MASTER_TENANT(),
      actorId: input.actorAuthUserId,
      actorType: "pet_owner",
      action: "review.submitted",
      details: { vetId: input.vetId, reviewId: review.id, rating: review.rating },
      ipAddress: requestIp(req),
      userAgent: requestUserAgent(req),
    })
    return { ok: true, review }
  } catch (e: any) {
    if (e?.code === "23505") return { ok: false, error: "already_reviewed" }
    throw e
  }
}
