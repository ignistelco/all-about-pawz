import "server-only"

import { createHash, randomBytes } from "node:crypto"
import type pg from "pg"

import { sendEmail } from "@/lib/email"
import { esc, frame, h1, p } from "@/lib/email/design"
import { SITE_URL } from "@/lib/site-url"
import { getTwilioConfig, sendSms } from "@/lib/support/twilio"
import { writeTelemedAudit } from "./audit"
import { MASTER_TENANT } from "./customer"

// ===========================================================================
// telemedicine/vet-authorization.ts — the vet-of-record engine
// (Sunny, 2026-10-28; tables in migration 20261202).
//
// The logic, end to end:
//
//   CAPTURE — whenever a customer surfaces who their own vet is (they
//   upload a prescription that vet wrote, they upload the pet's document
//   history, or the vet's details arrive with either), the vet is
//   notated: find-or-create in clinical.external_vets, matched against
//   the platform roster (clinical.veterinarians via the partner
//   application's email/phone — the same contact source
//   notifications.loadVetContact reads), and stamped onto the pet
//   (crm_pets veterinarian_name/phone/email + external_vet_id).
//
//   WELCOME — a vet who is captured and is NOT on the platform starts
//   the warm welcome: one personal email (and an SMS when all we have
//   is a phone) that names the client and the pet — "your client X
//   asked us to reach out" — with the join link. Every send is logged
//   in clinical.vet_welcome_sends; external_vets.welcome_status moves
//   none → welcomed. A matched vet is never welcomed: they are already
//   here.
//
//   AUTHORIZE — an uploaded prescription fires ONE authorization
//   request to the vet of record (an open request is never duplicated):
//     · platform vet → a public.vet_notifications row (their portal
//       inbox) — a notification, nothing more, per the owner's rule;
//       they approve in the portal and the chain records it.
//     · off-platform vet → email and/or SMS carrying a tokenized
//       response link (/vet-authorize/<token>); the token is stored
//       hashed, the response lands on the request row.
//     · no contact on file → the request is recorded 'no_contact' and
//       the prescription waits in 'needs_vet_contact' — an honest
//       state, never a fake send.
//
//   FILL — the customer clicks Fill on the inbox prescription. Fill is
//   refused until the authorization chain says 'approved' (a platform
//   prescription never passes through here — it was authorized by its
//   authoring vet under its VCPR at write time). An approved fill sets
//   pharmacy_status 'fill_requested' on the chosen partner, which IS
//   the partner's notification: their queue (listPartnerQueue) reads
//   exactly that state, and the audit log records the hand-off.
//
//   CHAIN — getAuthorizationChain composes the provenance the pharmacy
//   partner reads before dispensing: the upload, the vet of record,
//   the request (channel, when, to whom), the response, the fill.
//   Every entry is a real row; nothing is synthesized for display.
// ===========================================================================

const VET_PORTAL_LINK = "/vet/prescriptions"
const TOKEN_TTL_DAYS = 14

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function clean(v: unknown, max = 200): string | null {
  const s = String(v ?? "").trim().slice(0, max)
  return s ? s : null
}

function cleanEmail(v: unknown): string | null {
  const s = clean(v, 200)?.toLowerCase() ?? null
  return s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null
}

/** Digits-only phone, keeping a leading +; matching uses the last 10. */
function cleanPhone(v: unknown): string | null {
  const raw = String(v ?? "").trim()
  if (!raw) return null
  const digits = raw.replace(/[^\d]/g, "")
  if (digits.length < 7) return null
  return raw.startsWith("+") ? `+${digits}` : digits
}

function phoneKey(v: string | null): string | null {
  if (!v) return null
  const d = v.replace(/[^\d]/g, "")
  return d.length >= 10 ? d.slice(-10) : d || null
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ExternalVet = {
  id: string
  name: string
  clinicName: string | null
  email: string | null
  phone: string | null
  source: string
  matchedVeterinarianId: string | null
  welcomeStatus: string
}

export type CaptureVetInput = {
  petId?: string | null
  customerName?: string | null
  petName?: string | null
  vetName: string
  clinicName?: string | null
  email?: string | null
  phone?: string | null
  source: "prescription_upload" | "document_upload" | "pet_profile" | "manual"
}

export type UploadedPrescription = {
  id: string
  clientId: string
  petId: string | null
  petName: string | null
  medicationName: string
  notes: string | null
  storagePath: string | null
  externalVetId: string | null
  authorizationStatus: string
  pharmacyStatus: string
  pharmacyPartnerId: string | null
  pharmacyPartnerName: string | null
  createdAt: string
}

// ---------------------------------------------------------------------------
// Platform matching — is this vet already here?
// ---------------------------------------------------------------------------

async function matchPlatformVet(
  client: pg.Client,
  email: string | null,
  phone: string | null,
): Promise<string | null> {
  // The roster's contact truth is the partner application's email/phone
  // (the same join loadVetContact uses). Email wins; phone is the
  // fallback; a name alone never matches a licensed roster row.
  if (email) {
    const r = await client.query(
      `SELECT v.id FROM clinical.veterinarians v
         JOIN clinical.vet_partner_applications app
           ON app.id = v.source_application_id AND app.tenant_id = $1
        WHERE v.tenant_id = $1 AND lower(app.email) = lower($2)
        LIMIT 1`,
      [MASTER_TENANT(), email],
    )
    if (r.rows[0]?.id) return String(r.rows[0].id)
  }
  const key = phoneKey(phone)
  if (key) {
    const r = await client.query(
      `SELECT v.id FROM clinical.veterinarians v
         JOIN clinical.vet_partner_applications app
           ON app.id = v.source_application_id AND app.tenant_id = $1
        WHERE v.tenant_id = $1
          AND right(regexp_replace(coalesce(app.phone, ''), '[^0-9]', '', 'g'), 10) = $2
        LIMIT 1`,
      [MASTER_TENANT(), key],
    )
    if (r.rows[0]?.id) return String(r.rows[0].id)
  }
  return null
}

// ---------------------------------------------------------------------------
// Outreach sends (each returns what really happened; failures are data,
// never thrown — an upload must not fail because Twilio is unconfigured)
// ---------------------------------------------------------------------------

async function sendWelcomeEmail(
  vet: ExternalVet,
  input: CaptureVetInput,
): Promise<boolean> {
  if (!vet.email) return false
  const clientName = input.customerName || "One of your clients"
  const petName = input.petName || "their pet"
  const joinUrl = `${SITE_URL}/become-a-veterinary-partner`
  const html = frame({
    body:
      h1(`Welcome to All About Pawz, ${esc(vet.name.split(" ")[0] || "Doctor")}`) +
      p(
        `${esc(clientName)} — a client of yours — is using All About Pawz for ${esc(petName)}'s care, ` +
          `and asked us to coordinate with you directly. When one of your prescriptions lands with us, ` +
          `we send you the authorization request and keep the whole chain in one place, so nothing ` +
          `about your patient's care happens without your sign-off.`,
      ) +
      p(
        `Join the veterinary network and those requests arrive in your portal — no faxes, no phone tag: ` +
          `<a href="${joinUrl}">${joinUrl}</a>`,
      ) +
      p(`— All About Pawz, Memphis`),
  })
  try {
    await sendEmail({
      to: vet.email,
      template: "telemed_vet_welcome",
      subject: `${clientName} asked us to coordinate ${petName}'s care with you`,
      html,
    })
    return true
  } catch {
    return false
  }
}

async function trySendSms(
  client: pg.Client,
  phone: string | null,
  body: string,
): Promise<{ sent: boolean; providerId: string | null }> {
  const to = phone && /^\+?[\d\s().-]{7,}$/.test(phone) ? phone : null
  if (!to) return { sent: false, providerId: null }
  try {
    const cfg = await getTwilioConfig(client, MASTER_TENANT())
    if (!cfg.configured) return { sent: false, providerId: null }
    const r = await sendSms(cfg, to, body.slice(0, 1500))
    return r.ok ? { sent: true, providerId: r.sid ?? null } : { sent: false, providerId: null }
  } catch {
    return { sent: false, providerId: null }
  }
}

async function logWelcomeSend(
  client: pg.Client,
  vetId: string,
  kind: "welcome" | "authorization",
  channel: "email" | "sms",
  providerId: string | null,
): Promise<void> {
  await client
    .query(
      `INSERT INTO clinical.vet_welcome_sends (tenant_id, external_vet_id, kind, channel, provider_message_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [MASTER_TENANT(), vetId, kind, channel, providerId],
    )
    .catch(() => {})
}

// ---------------------------------------------------------------------------
// CAPTURE + WELCOME
// ---------------------------------------------------------------------------

export async function captureVetOfRecord(
  client: pg.Client,
  input: CaptureVetInput,
): Promise<{ vet: ExternalVet; created: boolean; welcomed: boolean }> {
  const tenant = MASTER_TENANT()
  const name = clean(input.vetName, 160) || "Veterinarian"
  const clinicName = clean(input.clinicName, 200)
  const email = cleanEmail(input.email)
  const phone = cleanPhone(input.phone)

  // Find the existing registry row: email → phone → name+clinic.
  let existing: any = null
  if (email) {
    const r = await client.query(
      `SELECT * FROM clinical.external_vets WHERE tenant_id = $1 AND lower(email) = lower($2) LIMIT 1`,
      [tenant, email],
    )
    existing = r.rows[0] ?? null
  }
  if (!existing && phoneKey(phone)) {
    const r = await client.query(
      `SELECT * FROM clinical.external_vets
        WHERE tenant_id = $1 AND right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 10) = $2
        LIMIT 1`,
      [tenant, phoneKey(phone)],
    )
    existing = r.rows[0] ?? null
  }
  if (!existing) {
    const r = await client.query(
      `SELECT * FROM clinical.external_vets
        WHERE tenant_id = $1 AND lower(name) = lower($2) AND lower(coalesce(clinic_name, '')) = lower(coalesce($3, ''))
        LIMIT 1`,
      [tenant, name, clinicName],
    )
    existing = r.rows[0] ?? null
  }

  const matchedId =
    existing?.matched_veterinarian_id ?? (await matchPlatformVet(client, email, phone))

  let vet: ExternalVet
  let created = false
  if (existing) {
    const r = await client.query(
      `UPDATE clinical.external_vets
          SET name = $2, clinic_name = COALESCE($3, clinic_name),
              email = COALESCE($4, email), phone = COALESCE($5, phone),
              matched_veterinarian_id = COALESCE(matched_veterinarian_id, $6),
              updated_at = now()
        WHERE id = $1 RETURNING *`,
      [existing.id, name, clinicName, email, phone, matchedId],
    )
    vet = shapeVet(r.rows[0])
  } else {
    const r = await client.query(
      `INSERT INTO clinical.external_vets
         (tenant_id, name, clinic_name, email, phone, source, matched_veterinarian_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [tenant, name, clinicName, email, phone, input.source, matchedId],
    )
    vet = shapeVet(r.rows[0])
    created = true
  }
  if (matchedId && vet.welcomeStatus !== "joined") {
    await client
      .query(`UPDATE clinical.external_vets SET welcome_status = 'joined', updated_at = now() WHERE id = $1`, [vet.id])
      .catch(() => {})
    vet.welcomeStatus = "joined"
  }

  // Notate the pet: fill what the pet record is missing, always link.
  if (input.petId) {
    await client
      .query(
        `UPDATE public.crm_pets
            SET veterinarian_name = COALESCE(NULLIF(veterinarian_name, ''), $2),
                veterinarian_phone = COALESCE(NULLIF(veterinarian_phone, ''), $3),
                veterinarian_email = COALESCE(NULLIF(veterinarian_email, ''), $4),
                external_vet_id = $5,
                updated_at = now()
          WHERE id = $1 AND tenant_id = $6`,
        [input.petId, name, phone, email, vet.id, tenant],
      )
      .catch(() => {})
  }

  // Warm welcome — only for a vet who is new to us AND not on the
  // platform. One welcome, ever: the status is the guard.
  let welcomed = false
  if (created && !matchedId && vet.welcomeStatus === "none" && (vet.email || vet.phone)) {
    if (vet.email && (await sendWelcomeEmail(vet, input))) {
      await logWelcomeSend(client, vet.id, "welcome", "email", null)
      welcomed = true
    }
    if (!welcomed && vet.phone) {
      const sms = await trySendSms(
        client,
        vet.phone,
        `All About Pawz: ${input.customerName || "Your client"} is coordinating ${input.petName || "their pet"}'s care with us and named you as their vet. Join the network to receive authorization requests in one place: ${SITE_URL}/become-a-veterinary-partner`,
      )
      if (sms.sent) {
        await logWelcomeSend(client, vet.id, "welcome", "sms", sms.providerId)
        welcomed = true
      }
    }
    if (welcomed) {
      await client
        .query(
          `UPDATE clinical.external_vets SET welcome_status = 'welcomed', welcomed_at = now(), updated_at = now() WHERE id = $1`,
          [vet.id],
        )
        .catch(() => {})
      vet.welcomeStatus = "welcomed"
    }
  }

  return { vet, created, welcomed }
}

function shapeVet(r: any): ExternalVet {
  return {
    id: String(r.id),
    name: String(r.name),
    clinicName: r.clinic_name ?? null,
    email: r.email ?? null,
    phone: r.phone ?? null,
    source: String(r.source),
    matchedVeterinarianId: r.matched_veterinarian_id ?? null,
    welcomeStatus: String(r.welcome_status),
  }
}

// ---------------------------------------------------------------------------
// AUTHORIZE
// ---------------------------------------------------------------------------

export type AuthorizationResult = {
  requestId: string | null
  channel: "platform" | "email" | "sms" | null
  status: string
}

export async function requestPrescriptionAuthorization(
  client: pg.Client,
  input: {
    uploadedRx: UploadedPrescription
    customerName?: string | null
  },
): Promise<AuthorizationResult> {
  const tenant = MASTER_TENANT()
  const rx = input.uploadedRx
  if (!rx.externalVetId) {
    return { requestId: null, channel: null, status: "needs_vet_contact" }
  }

  // Idempotent: an open request already out → report it, never re-ask.
  const open = await client.query(
    `SELECT id, channel, status FROM clinical.vet_authorization_requests
      WHERE uploaded_prescription_id = $1 AND status IN ('sent', 'viewed') LIMIT 1`,
    [rx.id],
  )
  if (open.rows[0]) {
    return {
      requestId: String(open.rows[0].id),
      channel: open.rows[0].channel,
      status: String(open.rows[0].status),
    }
  }

  const vetRes = await client.query(`SELECT * FROM clinical.external_vets WHERE id = $1`, [rx.externalVetId])
  const vetRow = vetRes.rows[0]
  if (!vetRow) return { requestId: null, channel: null, status: "needs_vet_contact" }
  const vet = shapeVet(vetRow)
  const petLabel = rx.petName || "your patient"

  // --- Platform vet: an in-app notification, nothing more. -------------
  if (vet.matchedVeterinarianId) {
    const ins = await client.query(
      `INSERT INTO clinical.vet_authorization_requests
         (tenant_id, uploaded_prescription_id, external_vet_id, veterinarian_id, channel, status)
       VALUES ($1, $2, $3, $4, 'platform', 'sent') RETURNING id`,
      [tenant, rx.id, vet.id, vet.matchedVeterinarianId],
    )
    await client
      .query(
        `INSERT INTO public.vet_notifications
           (tenant_id, vet_id, notification_type, title, body, link)
         VALUES ($1, $2, 'prescription_authorization', $3, $4, $5)`,
        [
          tenant,
          vet.matchedVeterinarianId,
          `Prescription authorization requested`,
          `${input.customerName || "A client"} uploaded a prescription for ${petLabel} (${rx.medicationName}) and named you as the prescribing vet. Review and authorize it so the pharmacy can fill it.`,
          VET_PORTAL_LINK,
        ],
      )
      .catch(() => {})
    await setRxAuthorizationStatus(client, rx.id, "pending")
    return { requestId: String(ins.rows[0].id), channel: "platform", status: "sent" }
  }

  // --- Off-platform vet: tokenized request by email and/or SMS. -------
  if (!vet.email && !vet.phone) {
    await client.query(
      `INSERT INTO clinical.vet_authorization_requests
         (tenant_id, uploaded_prescription_id, external_vet_id, channel, status)
       VALUES ($1, $2, $3, 'email', 'no_contact')`,
      [tenant, rx.id, vet.id],
    )
    await setRxAuthorizationStatus(client, rx.id, "needs_vet_contact")
    return { requestId: null, channel: null, status: "no_contact" }
  }

  const token = randomBytes(32).toString("hex")
  const channel: "email" | "sms" = vet.email ? "email" : "sms"
  const ins = await client.query(
    `INSERT INTO clinical.vet_authorization_requests
       (tenant_id, uploaded_prescription_id, external_vet_id, channel, status, token_hash)
     VALUES ($1, $2, $3, $4, 'sent', $5) RETURNING id`,
    [tenant, rx.id, vet.id, channel, hashToken(token)],
  )
  const link = `${SITE_URL}/vet-authorize/${token}`
  let delivered = false
  if (vet.email) {
    const html = frame({
      body:
        h1(`Prescription authorization — ${esc(petLabel)}`) +
        p(
          `${esc(input.customerName || "Your client")} uploaded a prescription for ${esc(petLabel)} ` +
            `(${esc(rx.medicationName)}) to All About Pawz and named you as the prescribing veterinarian. ` +
            `Before a pharmacy partner can fill it, we need your authorization on record.`,
        ) +
        p(`Review and respond here — no account needed: <a href="${link}">${link}</a>`) +
        p(`This link stays live for ${TOKEN_TTL_DAYS} days. — All About Pawz, Memphis`),
    })
    delivered = await sendEmail({
      to: vet.email,
      template: "telemed_vet_authorization",
      subject: `Authorization requested: ${rx.medicationName} for ${petLabel}`,
      html,
    })
      .then(() => true)
      .catch(() => false)
    if (delivered) await logWelcomeSend(client, vet.id, "authorization", "email", null)
  }
  if (!delivered && vet.phone) {
    const sms = await trySendSms(
      client,
      vet.phone,
      `All About Pawz: ${input.customerName || "Your client"} uploaded a prescription for ${petLabel} (${rx.medicationName}). Your authorization is needed before it can be filled: ${link}`,
    )
    delivered = sms.sent
    if (delivered) {
      await logWelcomeSend(client, vet.id, "authorization", "sms", sms.providerId)
      await client
        .query(`UPDATE clinical.vet_authorization_requests SET channel = 'sms' WHERE id = $1`, [ins.rows[0].id])
        .catch(() => {})
    }
  }
  await setRxAuthorizationStatus(client, rx.id, delivered ? "pending" : "needs_vet_contact")
  return { requestId: String(ins.rows[0].id), channel, status: delivered ? "sent" : "no_contact" }
}

async function setRxAuthorizationStatus(client: pg.Client, rxId: string, status: string): Promise<void> {
  await client
    .query(`UPDATE clinical.uploaded_prescriptions SET authorization_status = $2, updated_at = now() WHERE id = $1`, [rxId, status])
    .catch(() => {})
}

/** What the tokenized response page may show the vet before they
 *  answer: the medication, the pet, and whether the link is still
 *  live. Nothing else about the customer is exposed. */
export async function getAuthorizationRequestByToken(
  client: pg.Client,
  token: string,
): Promise<{ medicationName: string; petName: string | null; status: string; open: boolean } | null> {
  const r = await client.query(
    `SELECT q.status, q.sent_at, rx.medication_name, rx.pet_name
       FROM clinical.vet_authorization_requests q
       JOIN clinical.uploaded_prescriptions rx ON rx.id = q.uploaded_prescription_id
      WHERE q.token_hash = $1 LIMIT 1`,
    [hashToken(token)],
  )
  const row = r.rows[0]
  if (!row) return null
  const open =
    (row.status === "sent" || row.status === "viewed") &&
    row.sent_at > new Date(Date.now() - TOKEN_TTL_DAYS * 24 * 3600 * 1000)
  return {
    medicationName: String(row.medication_name),
    petName: row.pet_name ?? null,
    status: String(row.status),
    open,
  }
}

/** The vet's response from the tokenized link (off-platform) — approve
 *  or deny. The token is the credential; it is single-request and the
 *  request must still be open. */
export async function respondToAuthorizationByToken(
  client: pg.Client,
  input: { token: string; decision: "approved" | "denied"; note?: string | null },
): Promise<{ ok: boolean; status: string }> {
  const r = await client.query(
    `SELECT * FROM clinical.vet_authorization_requests
      WHERE token_hash = $1 AND status IN ('sent', 'viewed')
        AND sent_at > now() - interval '${TOKEN_TTL_DAYS} days'
      LIMIT 1`,
    [hashToken(input.token)],
  )
  const req = r.rows[0]
  if (!req) return { ok: false, status: "not_found_or_closed" }
  await client.query(
    `UPDATE clinical.vet_authorization_requests
        SET status = $2, responded_at = now(), response_note = $3, updated_at = now()
      WHERE id = $1`,
    [req.id, input.decision, clean(input.note, 500)],
  )
  if (req.uploaded_prescription_id) {
    await setRxAuthorizationStatus(client, String(req.uploaded_prescription_id), input.decision)
  }
  await writeTelemedAudit(client, {
    tenantId: MASTER_TENANT(),
    actorId: req.external_vet_id ?? null,
    actorType: "vet",
    action: `vet_authorization.${input.decision}`,
    patientRef: null,
    reason: input.note ?? null,
    details: { requestId: String(req.id), channel: req.channel, via: "token_link", externalVet: true },
  }).catch(() => {})
  return { ok: true, status: input.decision }
}

/** The platform vet's response from their portal (approve/deny on an
 *  open 'platform' request addressed to them). */
export async function respondToAuthorizationAsVet(
  client: pg.Client,
  input: { vetId: string; requestId: string; decision: "approved" | "denied"; note?: string | null },
): Promise<{ ok: boolean; status: string }> {
  const r = await client.query(
    `SELECT * FROM clinical.vet_authorization_requests
      WHERE id = $1 AND veterinarian_id = $2 AND channel = 'platform' AND status IN ('sent', 'viewed') LIMIT 1`,
    [input.requestId, input.vetId],
  )
  const req = r.rows[0]
  if (!req) return { ok: false, status: "not_found_or_closed" }
  await client.query(
    `UPDATE clinical.vet_authorization_requests
        SET status = $2, responded_at = now(), response_note = $3, updated_at = now()
      WHERE id = $1`,
    [req.id, input.decision, clean(input.note, 500)],
  )
  if (req.uploaded_prescription_id) {
    await setRxAuthorizationStatus(client, String(req.uploaded_prescription_id), input.decision)
  }
  return { ok: true, status: input.decision }
}

// ---------------------------------------------------------------------------
// INBOX + FILL + CHAIN
// ---------------------------------------------------------------------------

export async function listMyUploadedPrescriptions(
  client: pg.Client,
  clientId: string,
): Promise<UploadedPrescription[]> {
  const r = await client.query(
    `SELECT * FROM clinical.uploaded_prescriptions
      WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC LIMIT 100`,
    [MASTER_TENANT(), clientId],
  )
  return r.rows.map(shapeRx)
}

export async function getUploadedPrescription(
  client: pg.Client,
  rxId: string,
): Promise<UploadedPrescription | null> {
  const r = await client.query(`SELECT * FROM clinical.uploaded_prescriptions WHERE id = $1 AND tenant_id = $2`, [
    rxId,
    MASTER_TENANT(),
  ])
  return r.rows[0] ? shapeRx(r.rows[0]) : null
}

function shapeRx(r: any): UploadedPrescription {
  return {
    id: String(r.id),
    clientId: String(r.client_id),
    petId: r.pet_id ?? null,
    petName: r.pet_name ?? null,
    medicationName: String(r.medication_name),
    notes: r.notes ?? null,
    storagePath: r.storage_path ?? null,
    externalVetId: r.external_vet_id ?? null,
    authorizationStatus: String(r.authorization_status),
    pharmacyStatus: String(r.pharmacy_status),
    pharmacyPartnerId: r.pharmacy_partner_id ?? null,
    pharmacyPartnerName: r.pharmacy_partner_name ?? null,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : "",
  }
}

export type FillResult =
  | { ok: true; rx: UploadedPrescription }
  | { ok: false; status: number; error: string }

/** The customer's Fill click. Refused until the authorization chain
 *  says approved — the pharmacy never receives an unauthorized fill.
 *  On success the partner is notified through its queue: the
 *  'fill_requested' state is exactly what listPartnerQueue reads, and
 *  the hand-off is written to the pharmacy audit log by the caller. */
export async function fillUploadedPrescription(
  client: pg.Client,
  input: { clientId: string; rxId: string; pharmacyPartnerId: string },
): Promise<FillResult> {
  const rx = await getUploadedPrescription(client, input.rxId)
  if (!rx || rx.clientId !== input.clientId) {
    return { ok: false, status: 404, error: "That prescription isn’t on your account." }
  }
  if (rx.authorizationStatus !== "approved") {
    const why =
      rx.authorizationStatus === "pending"
        ? "Your vet hasn’t authorized this prescription yet — the fill goes out the moment they approve it."
        : rx.authorizationStatus === "denied"
          ? "Your vet declined to authorize this prescription, so it can’t be filled."
          : "We don’t have your vet’s contact on file yet — add it and the authorization request goes straight out."
    return { ok: false, status: 409, error: why }
  }
  if (rx.pharmacyStatus !== "not_routed") {
    return { ok: false, status: 409, error: "This prescription is already with a pharmacy." }
  }
  const partner = await client.query(
    `SELECT id, pharmacy_name FROM clinical.pharmacy_profiles WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
    [MASTER_TENANT(), input.pharmacyPartnerId],
  )
  if (!partner.rows[0]) return { ok: false, status: 404, error: "That pharmacy partner isn’t available." }
  const upd = await client.query(
    `UPDATE clinical.uploaded_prescriptions
        SET pharmacy_status = 'fill_requested', pharmacy_partner_id = $2,
            pharmacy_partner_name = $3, fill_requested_at = now(), updated_at = now()
      WHERE id = $1 RETURNING *`,
    [rx.id, input.pharmacyPartnerId, partner.rows[0].pharmacy_name],
  )
  return { ok: true, rx: shapeRx(upd.rows[0]) }
}

export type AuthorizationChainEntry = {
  kind: string
  label: string
  detail: string | null
  at: string | null
}

/** The chain the pharmacy partner reads before dispensing — composed
 *  only from real rows: the upload, the vet of record, the request,
 *  the response, the fill. */
export async function getAuthorizationChain(
  client: pg.Client,
  rxId: string,
): Promise<{ rx: UploadedPrescription; chain: AuthorizationChainEntry[] } | null> {
  const rx = await getUploadedPrescription(client, rxId)
  if (!rx) return null
  const chain: AuthorizationChainEntry[] = [
    {
      kind: "uploaded",
      label: "Prescription uploaded by the pet owner",
      detail: rx.medicationName,
      at: rx.createdAt,
    },
  ]
  if (rx.externalVetId) {
    const v = await client.query(`SELECT * FROM clinical.external_vets WHERE id = $1`, [rx.externalVetId])
    if (v.rows[0]) {
      const vet = shapeVet(v.rows[0])
      chain.push({
        kind: "vet_of_record",
        label: `Vet of record: ${vet.name}${vet.clinicName ? ` · ${vet.clinicName}` : ""}`,
        detail: vet.matchedVeterinarianId
          ? "Verified platform veterinarian"
          : "Off-platform vet (captured from the owner's upload)",
        at: null,
      })
    }
    const reqs = await client.query(
      `SELECT * FROM clinical.vet_authorization_requests
        WHERE uploaded_prescription_id = $1 ORDER BY created_at ASC`,
      [rx.id],
    )
    for (const q of reqs.rows) {
      chain.push({
        kind: "authorization_requested",
        label: `Authorization requested via ${q.channel}`,
        detail: q.status === "no_contact" ? "No contact on file — request could not be delivered" : null,
        at: q.sent_at ? new Date(q.sent_at).toISOString() : null,
      })
      if (q.responded_at) {
        chain.push({
          kind: "authorization_response",
          label: `Vet ${q.status}`,
          detail: q.response_note ?? null,
          at: new Date(q.responded_at).toISOString(),
        })
      }
    }
  }
  if (rx.pharmacyStatus !== "not_routed") {
    chain.push({
      kind: "fill_requested",
      label: `Fill requested at ${rx.pharmacyPartnerName || "pharmacy partner"}`,
      detail: `Status: ${rx.pharmacyStatus}`,
      at: null,
    })
  }
  return { rx, chain }
}
