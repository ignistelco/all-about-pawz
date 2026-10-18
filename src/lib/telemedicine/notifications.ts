import "server-only"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import { sendEmail, salonAlertDestination } from "@/lib/email"
import { detailsCard, esc, eyebrow, frame, h1, p } from "@/lib/email/design"
import { getTwilioConfig, sendSms } from "@/lib/support/twilio"

// ============================================================================
// Telemedicine §20.1 NOTIFICATIONS CENTER — the telemed parties' read
// face over the notification stores that EXIST, and the named gap where
// no store exists.
//
// The tree (§20, verbatim): "20.1 Notifications center (email / SMS /
// push) ⚡ M14 P1". The data graph's K3 contract names a `notifications`
// store — "All portals · Each sees own" (admin-data-graph.md, K3 row).
//
// CENSUS (firsthand, 2026-10-14 — foreground catalog reads + code reads
// on this lineage; every claim below was read, not delivered):
//
// * NO table named `notifications` exists in any schema (all-schema
//   information_schema sweep). The K3 contract is carried by
//   per-audience stores: customer_notifications (pet owners),
//   employee_notifications, seller_notifications, support_notifications.
//   NONE of them is a telemedicine store.
// * customer_notifications (the pet owner's inbox): its ONLY constraint
//   is the primary key (pg_constraint, read firsthand) — no CHECK, no
//   FK. Columns: id (text), tenant_id, "customerId", type, title, body,
//   link, "relatedId", "readAt", "createdAt" (camelCase legacy shape).
//   "customerId" is the SHOP customers.id — proven against the store's
//   one live row, whose customerId resolves in public.customers and
//   NOT in public.crm_customers. Writer: recordCustomerNotification in
//   src/lib/customer-notifications.ts, hooked centrally inside
//   sendEmail() for the templates in its TEMPLATE_META map. Reader: the
//   customer portal bell, GET /api/customer/notifications.
//   TEMPLATE_META holds NO telemed template — its families serve the
//   salon + shop (appointment / invoice / order / subscription /
//   account / learning / message) — so NO telemed event (booking, Rx
//   transmitted/fulfilled, referral update, claim decision,
//   credentialing decision) writes an owner notification today. The
//   store's one live row is a grooming appointment notice (2026-10-09).
// * Vets and the partner pharmacy have NO notification store, reader,
//   or writer anywhere: no table (the all-schema notification sweep
//   returns only the stores above plus the LMS's own stack), and no
//   code references one. employee_notifications exists with ZERO code
//   references and is a staff store, not a telemed one. That gap is
//   SUNNY'S SCHEMA CALL — this module does not invent a store; the
//   route answers vet/pharmacy callers with storeExists: false.
// * Channels beyond the in-app inbox: email runs through sendEmail
//   (Resend) — the one telemed email today is the §19 record-packet
//   share (src/app/api/customer/telemedicine/records/share). SMS is
//   the support desk's Twilio leg (code-complete, never provisioned).
//   Push has NO infrastructure anywhere (no web-push dependency, no
//   subscription store, no code references). A telemed "center"
//   spanning email / SMS / push does not exist to wire.
//
// WHAT THIS MODULE IS: the owner's telemed-scoped READ face over
// customer_notifications — the rows tied to the owner's own
// consultation sessions ("relatedId" = a consultation_sessions.id,
// the store's own deep-link convention), newest first, tenant +
// identity predicates in SQL. It returns [] today, honestly: no
// telemed writer exists yet. The day a writer lands (seams below),
// its rows surface here and in the customer's bell alike.
//
// UPDATE (2026-10-16, routing build): the first writers HAVE landed —
// see "THE WRITER LEGS" at the bottom of this module. Consult
// assigned/routed, consult unassigned, and consult claimed now write
// the owner's in-app rows ("relatedId" = session id, so the read
// above surfaces them) and send the real email/SMS legs. The vet
// read face also exists now (listVetTelemedNotifications, over
// email_messages — the send record, keyed by the vet's recorded
// contact email). The census above stands for the remaining seams
// (Rx, referrals, claims, credentialing, payouts), which still have
// no writers.
//
// THE WRITER SEAMS (named, deliberately NOT retrofitted into the
// producing modules by this census build — each lands as its own
// module's follow-on, writing through the store's own writer idiom
// with "relatedId" = the consultation session id):
//   consult booked / confirmed (§19 + §2 faces)      → owner
//   prescription transmitted / fulfilled (§16)       → owner
//   referral sent / accepted / completed (§5)        → owner
//   insurance claim decided (§7.1)                   → owner
//   credentialing decided (§1)                       → vet (BLOCKED: no store)
//   payout issued (§17, money)                       → vet/pharmacy (no store)
//
// AUDIT: none. This is the owner's own lightweight self-index — the
// class audit.ts's THE LINE expressly does not log.
// ============================================================================

export interface TelemedNotification {
  id: string
  type: string
  title: string
  body: string | null
  link: string | null
  relatedId: string | null
  readAt: string | null
  createdAt: string | null
  /** Delivery state of a send-leg read from email_messages — present on
   *  vet notifications (the vet's sends are recorded there by sendEmail). */
  deliveryStatus?: string | null
  /** Which channel the row arrived on: an email send recorded in
   *  email_messages, or an in-app row in the vet's own notification
   *  store (public.vet_notifications). */
  channel?: "email" | "in-app"
}

/**
 * The owner's telemedicine notifications: their customer_notifications
 * rows whose "relatedId" is one of THEIR OWN consultation sessions.
 * shopCustomerId keys the store (its "customerId" is the shop
 * customers.id); crmCustomerId keys the sessions
 * (consultation_sessions.client_id). Either id missing → no rows can
 * be the caller's → [].
 */
export async function listOwnerTelemedNotifications(
  client: pg.Client,
  tenantId: string,
  shopCustomerId: string | null,
  crmCustomerId: string | null,
): Promise<TelemedNotification[]> {
  if (!shopCustomerId || !crmCustomerId) return []
  const res = await client.query(
    `SELECT id, type, title, body, link, "relatedId", "readAt", "createdAt"
       FROM public.customer_notifications
      WHERE tenant_id = $1 AND "customerId" = $2
        AND "relatedId" IN (
          SELECT id::text FROM clinical.consultation_sessions
           WHERE tenant_id = $1 AND client_id = $3::uuid
        )
      ORDER BY "createdAt" DESC
      LIMIT 50`,
    [tenantId, shopCustomerId, crmCustomerId],
  )
  return res.rows.map((r: any) => ({
    id: String(r.id),
    type: String(r.type || ""),
    title: String(r.title || ""),
    body: r.body ? String(r.body) : null,
    link: r.link ? String(r.link) : null,
    relatedId: r.relatedId ? String(r.relatedId) : null,
    readAt: r.readAt ? new Date(r.readAt).toISOString() : null,
    createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : null,
  }))
}

// ============================================================================
// THE WRITER LEGS — real sends for the §2.3 routing lifecycle (built
// 2026-10-16; the "writer seams" above are now live for these three
// events). Every sender is FAIL-SOFT: it catches everything, never
// throws, and returns what it did or why it skipped — a failed send
// never un-books a consult or blocks a claim.
//
// Channels:
//   · email — sendEmail (Resend, per-tenant keys; every leg recorded in
//     email_messages as QUEUED → SENT/FAILED — the send's own audit).
//   · SMS   — the support desk's Twilio leg (src/lib/support/twilio.ts),
//     only when the recipient has a phone AND tenant Twilio creds
//     exist; missing creds or a missing phone logs and skips.
//   · in-app (pet owners only) — a customer_notifications row with
//     "relatedId" = the session id, so listOwnerTelemedNotifications
//     above (and the customer's bell) picks it up. A shop customers.id
//     is required to key the store; without one the in-app copy is
//     skipped — honestly, not faked.
//
// Vet contact resolution: the veterinarians roster record carries NO
// email/phone columns (firsthand); the contact lives on the vet's
// partner application (vet_partner_applications via
// veterinarians.source_application_id). No linked application → no
// direct notify address; the send is skipped and reported, and the
// consult is still visible in the vet's /vet workbench.
// ============================================================================

const TELEM_NOTIFICATIONS_LINK = "/customer/health/telemedicine"
const VET_PORTAL_LINK = "/vet/queue"

export interface TelemedSendOutcome {
  channel: "email" | "sms"
  sent: boolean
  /** Why it didn't send: no_recipient, send_error, twilio_not_configured, no_phone, etc. */
  reason?: string
  messageId?: string
}

export interface TelemedEventOutcome {
  email: TelemedSendOutcome | null
  sms: TelemedSendOutcome | null
  /** Whether the in-app owner copy landed (pet owners only). */
  inApp: { sent: boolean; reason?: string }
}

const SKIP_EMAIL: TelemedSendOutcome = { channel: "email", sent: false, reason: "no_recipient" }

interface ConsultFacts {
  id: string
  patientState: string
  chiefComplaint: string | null
  urgencyLevel: string
  scheduledAt: string | null
  clientId: string | null
  petName: string | null
  customerEmail: string | null
  customerPhone: string | null
  customerFirstName: string | null
  shopCustomerId: string | null
  vetId: string | null
  vetName: string | null
}

/** Everything the notification legs need about one consult — one query. */
export async function loadConsultFacts(
  client: pg.Client,
  sessionId: string,
): Promise<ConsultFacts | null> {
  const res = await client.query(
    `SELECT s.id, s.patient_state, s.chief_complaint, s.urgency_level,
            s.scheduled_at, s.client_id, s.vet_id,
            p.name AS pet_name,
            cc.email AS customer_email, cc.phone AS customer_phone,
            cc.first_name AS customer_first_name,
            sh.id AS shop_customer_id,
            COALESCE(v.display_name, TRIM(COALESCE(v.first_name,'') || ' ' || COALESCE(v.last_name,''))) AS vet_name
       FROM clinical.consultation_sessions s
       LEFT JOIN public.crm_pets p ON p.id = s.pet_id
       LEFT JOIN public.crm_customers cc ON cc.id = s.client_id
       LEFT JOIN public.customers sh
              ON sh.tenant_id = s.tenant_id AND lower(sh.email) = lower(cc.email)
       LEFT JOIN clinical.veterinarians v ON v.id = s.vet_id
      WHERE s.tenant_id = $1 AND s.id = $2 LIMIT 1`,
    [MASTER_TENANT(), sessionId],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    id: String(r.id),
    patientState: String(r.patient_state || ""),
    chiefComplaint: r.chief_complaint ? String(r.chief_complaint) : null,
    urgencyLevel: String(r.urgency_level || "ROUTINE"),
    scheduledAt: r.scheduled_at ? new Date(r.scheduled_at).toISOString() : null,
    clientId: r.client_id ? String(r.client_id) : null,
    petName: r.pet_name ? String(r.pet_name) : null,
    customerEmail: r.customer_email ? String(r.customer_email) : null,
    customerPhone: r.customer_phone ? String(r.customer_phone) : null,
    customerFirstName: r.customer_first_name ? String(r.customer_first_name) : null,
    shopCustomerId: r.shop_customer_id ? String(r.shop_customer_id) : null,
    vetId: r.vet_id ? String(r.vet_id) : null,
    vetName: r.vet_name ? String(r.vet_name) : null,
  }
}

export interface VetContact {
  displayName: string
  email: string | null
  phone: string | null
}

/** The vet's recorded contact (roster → linked partner application). */
export async function loadVetContact(
  client: pg.Client,
  vetId: string,
): Promise<VetContact | null> {
  const res = await client.query(
    `SELECT v.id, v.display_name, v.first_name, v.last_name,
            app.email AS contact_email, app.phone AS contact_phone
       FROM clinical.veterinarians v
       LEFT JOIN clinical.vet_partner_applications app
              ON app.id = v.source_application_id AND app.tenant_id = $1
      WHERE v.tenant_id = $1 AND v.id = $2 LIMIT 1`,
    [MASTER_TENANT(), vetId],
  )
  const r = res.rows[0]
  if (!r) return null
  return {
    displayName:
      r.display_name ||
      `${r.first_name || ""} ${r.last_name || ""}`.trim() ||
      "Veterinarian",
    email: r.contact_email ?? null,
    phone: r.contact_phone ?? null,
  }
}

/** SMS leg — skipped (reported, never thrown) without phone or creds. */
async function trySms(
  client: pg.Client,
  phone: string | null,
  body: string,
): Promise<TelemedSendOutcome> {
  const to = phone && /^\+?[\d\s().-]{7,}$/.test(phone) ? phone : null
  if (!to) return { channel: "sms", sent: false, reason: "no_phone" }
  try {
    const cfg = await getTwilioConfig(client, MASTER_TENANT())
    if (!cfg.configured) {
      return { channel: "sms", sent: false, reason: "twilio_not_configured" }
    }
    const r = await sendSms(cfg, to, body.slice(0, 1500))
    return r.ok
      ? { channel: "sms", sent: true, messageId: r.sid }
      : { channel: "sms", sent: false, reason: r.error || "sms_failed" }
  } catch (e: any) {
    return { channel: "sms", sent: false, reason: e?.message || "sms_failed" }
  }
}

async function tryEmail(opts: {
  to: string | null
  template: string
  subject: string
  html: string
  customerId?: string | null
}): Promise<TelemedSendOutcome> {
  if (!opts.to) return SKIP_EMAIL
  try {
    const r = await sendEmail({
      to: opts.to,
      template: opts.template,
      subject: opts.subject,
      html: opts.html,
      customerId: opts.customerId ?? undefined,
      tenantId: MASTER_TENANT(),
    })
    return r.ok
      ? { channel: "email", sent: true, messageId: r.messageId }
      : { channel: "email", sent: false, reason: r.error || "send_failed" }
  } catch (e: any) {
    return { channel: "email", sent: false, reason: e?.message || "send_failed" }
  }
}

/**
 * The owner's in-app copy — writes the telemed-scoped row that
 * listOwnerTelemedNotifications reads (relatedId = session id), using
 * the store's own writer idiom. Templates here are NOT in
 * customer-notifications TEMPLATE_META (that map is salon+shop), so
 * sendEmail does not write a second copy — this is the single one.
 */
async function tryInApp(
  client: pg.Client,
  facts: ConsultFacts,
  title: string,
  body: string,
): Promise<{ sent: boolean; reason?: string }> {
  if (!facts.shopCustomerId) {
    return { sent: false, reason: "no_shop_customer_record" }
  }
  try {
    await client.query(
      `INSERT INTO public.customer_notifications
         (id, tenant_id, "customerId", type, title, body, link,
          "relatedId", "createdAt")
       VALUES (gen_random_uuid()::text, $1, $2, 'appointment', $3, $4,
               $5, $6::text, now())`,
      [
        MASTER_TENANT(),
        facts.shopCustomerId,
        title.slice(0, 300),
        body,
        TELEM_NOTIFICATIONS_LINK,
        facts.id,
      ],
    )
    return { sent: true }
  } catch (e: any) {
    return { sent: false, reason: e?.message || "write_failed" }
  }
}

function consultCard(facts: ConsultFacts): { label: string; value: string }[] {
  return [
    { label: "Pet", value: facts.petName || "—" },
    { label: "State", value: facts.patientState },
    { label: "Urgency", value: facts.urgencyLevel },
    {
      label: "Scheduled",
      value: facts.scheduledAt
        ? new Date(facts.scheduledAt).toLocaleString("en-US", { timeZone: "America/Chicago" }) + " CT"
        : "To be scheduled",
    },
    { label: "Ref", value: facts.id.slice(0, 8).toUpperCase() },
  ]
}

function consultFrame(opts: {
  preheader: string
  headline: string
  intro: string
  facts: ConsultFacts
  reason: string
}): string {
  return frame({
    preheader: opts.preheader,
    nav: false,
    body: [
      eyebrow("All About Pawz · Telemedicine"),
      h1(opts.headline),
      p(opts.intro),
      detailsCard("Your consult", consultCard(opts.facts)),
      ...(opts.facts.chiefComplaint
        ? [p(`What you told us: “${esc(opts.facts.chiefComplaint.slice(0, 500))}”`, { muted: true, small: true })]
        : []),
    ].join(""),
    reason: opts.reason,
  })
}

/**
 * (a) Consult ROUTED / ASSIGNED → notify the vet (email + SMS when a
 * phone exists), and tell the owner it found a doctor (in-app copy —
 * the email leg's customerId path stays the vet's, so the owner's
 * copy is the in-app row the bell already reads).
 */
export async function notifyConsultAssigned(
  client: pg.Client,
  sessionId: string,
): Promise<TelemedEventOutcome> {
  try {
    const facts = await loadConsultFacts(client, sessionId)
    if (!facts || !facts.vetId) {
      return {
        email: { channel: "email", sent: false, reason: "no_assigned_vet" },
        sms: null,
        inApp: { sent: false, reason: "no_assigned_vet" },
      }
    }
    const contact = await loadVetContact(client, facts.vetId)
    const to = contact?.email ?? null
    const vetFirst = contact ? contact.displayName : facts.vetName || "Veterinarian"
    const html = frame({
      preheader: "A telemedicine consult was routed to you.",
      nav: false,
      body: [
        eyebrow("All About Pawz · Telemedicine"),
        h1("A consult was routed to you"),
        p(
          `Dr. ${esc(vetFirst)}, a telemedicine consult was assigned to you by the platform routing. Please review it in the ${esc(VET_PORTAL_LINK)} workbench — the queue shows the client's complaint, urgency, and any linked triage intake.`,
        ),
        detailsCard("The consult", consultCard(facts)),
      ].join(""),
      reason:
        "You're receiving this because you're an onboarded veterinarian on the All About Pawz telemedicine platform.",
    })
    const email = await tryEmail({
      to,
      template: "telemed_consult_assigned_vet",
      subject: `New telemedicine consult routed to you — ${facts.patientState} · ${facts.urgencyLevel}`,
      html,
    })
    const sms = await trySms(
      client,
      contact?.phone ?? null,
      `All About Pawz: a telemedicine consult (${facts.patientState} · ${facts.urgencyLevel}) was routed to you. Review it in the vet workbench queue.`,
    )
    const inApp = await tryInApp(
      client,
      facts,
      `A veterinarian was assigned to your consult${facts.petName ? ` for ${facts.petName}` : ""}`,
      `Dr. ${vetFirst} has your consult and will reach out through the telemedicine portal. No action is needed from you right now.`,
    )
    return { email, sms, inApp }
  } catch (e: any) {
    return {
      email: { channel: "email", sent: false, reason: e?.message || "notify_failed" },
      sms: null,
      inApp: { sent: false, reason: "notify_failed" },
    }
  }
}

/**
 * (b) Consult lands UNASSIGNED → notify platform ops via the
 * salonAlertDestination pattern (the same inbox every salon alert
 * uses). Alerts toggle off in settings ⇒ the leg is skipped, not sent.
 * There is no ops phone number on file, so this event has no SMS leg.
 */
export async function notifyConsultUnassigned(
  client: pg.Client,
  sessionId: string,
): Promise<TelemedEventOutcome> {
  try {
    const facts = await loadConsultFacts(client, sessionId)
    if (!facts) {
      return {
        email: { channel: "email", sent: false, reason: "consult_not_found" },
        sms: null,
        inApp: { sent: false, reason: "consult_not_found" },
      }
    }
    const to = await salonAlertDestination()
    const email = to
      ? await tryEmail({
          to,
          template: "telemed_consult_unassigned_ops",
          subject: `Unassigned telemedicine consult — ${facts.patientState} · ${facts.urgencyLevel} — needs a vet`,
          html: frame({
            preheader: "A consult booked but no vet was eligible.",
            nav: false,
            body: [
              eyebrow("All About Pawz · Telemedicine"),
              h1("A consult needs a vet"),
              p(
                `A telemedicine consult was just booked and no eligible onboarded vet could be routed (0 active + verified + licensed for the state). It is sitting in the /vet claim queue. Either onboard a vet licensed for ${esc(facts.patientState)} or assign it manually.`,
              ),
              detailsCard("The consult", consultCard(facts)),
              ...(facts.chiefComplaint
                ? [p(`Chief complaint: “${esc(facts.chiefComplaint.slice(0, 500))}”`, { muted: true, small: true })]
                : []),
            ].join(""),
            reason:
              "You're receiving this because you're the platform's alert inbox for telemedicine operations.",
          }),
        })
      : { channel: "email" as const, sent: false, reason: "alerts_disabled" }
    const inApp = await tryInApp(
      client,
      facts,
      `Your consult${facts.petName ? ` for ${facts.petName}` : ""} was received`,
      "No vet was available to auto-assign, so your consult is in the veterinarian queue. You'll be notified the moment a veterinarian picks it up.",
    )
    return { email, sms: null, inApp }
  } catch (e: any) {
    return {
      email: { channel: "email", sent: false, reason: e?.message || "notify_failed" },
      sms: null,
      inApp: { sent: false, reason: "notify_failed" },
    }
  }
}

/**
 * (c) Consult CLAIMED → notify the customer (email to their crm
 * record, SMS when they have a phone, in-app row for the bell).
 */
export async function notifyConsultClaimed(
  client: pg.Client,
  sessionId: string,
): Promise<TelemedEventOutcome> {
  try {
    const facts = await loadConsultFacts(client, sessionId)
    if (!facts || !facts.vetId) {
      return {
        email: { channel: "email", sent: false, reason: "no_assigned_vet" },
        sms: null,
        inApp: { sent: false, reason: "no_assigned_vet" },
      }
    }
    const vetName = facts.vetName || "A veterinarian"
    const html = consultFrame({
      preheader: `${vetName} picked up your consult.`,
      headline: `${vetName} picked up your consult`,
      intro: `${facts.petName ? `${esc(facts.petName)}'s` : "Your"} telemedicine consult has been claimed by ${esc(vetName)}. They'll conduct the visit through the telemedicine portal — keep an eye on your email for the video link when your time is near.`,
      facts,
      reason:
        "You're receiving this because you booked a telemedicine consult with All About Pawz.",
    })
    const email = await tryEmail({
      to: facts.customerEmail,
      template: "telemed_consult_claimed_customer",
      subject: `${vetName} picked up your consult${facts.petName ? ` for ${facts.petName}` : ""}`,
      html,
      customerId: facts.shopCustomerId,
    })
    const sms = await trySms(
      client,
      facts.customerPhone,
      `All About Pawz: ${vetName} picked up your telemedicine consult${facts.petName ? ` for ${facts.petName}` : ""}. Watch your email for the video link.`,
    )
    const inApp = await tryInApp(
      client,
      facts,
      `${vetName} picked up your consult${facts.petName ? ` for ${facts.petName}` : ""}`,
      "Your telemedicine consult was claimed by a veterinarian. You'll get the video link by email as your time approaches.",
    )
    return { email, sms, inApp }
  } catch (e: any) {
    return {
      email: { channel: "email", sent: false, reason: e?.message || "notify_failed" },
      sms: null,
      inApp: { sent: false, reason: "notify_failed" },
    }
  }
}

/**
 * The VET's telemed notification face: their sends, as recorded by
 * sendEmail in email_messages (template telemed_%, addressed to their
 * recorded contact email) — newest first. Real rows or []: 0 vets
 * onboarded and 0 consults today means [] is the honest state.
 *
 * UPDATE (2026-10-17, referral delivery): the face now ALSO reads the
 * vet's own in-app store, public.vet_notifications — the store the K3
 * broadcast writer has written since 20261064 with, in its own words,
 * "no vet-side reader yet … rows wait for the reader." Referral-lead
 * deliveries (referral-delivery.ts) write there; this is that reader.
 * In-app rows merge with the email sends by time, channel-tagged so
 * the page never mistakes one for the other. A vet with in-app rows
 * but no recorded contact email now gets their rows (the route's
 * no-address state applies only when there is nothing at all).
 */
export async function listVetTelemedNotifications(
  client: pg.Client,
  vetId: string,
): Promise<{ email: string | null; notifications: TelemedNotification[] }> {
  const contact = await loadVetContact(client, vetId)
  const email = contact?.email ?? null
  const notifications: TelemedNotification[] = []
  if (email) {
    const res = await client.query(
      `SELECT id, template, subject, status, "createdAt", "sentAt"
         FROM public.email_messages
        WHERE tenant_id = $1 AND "toEmail" = $2 AND template LIKE 'telemed_%'
        ORDER BY "createdAt" DESC
        LIMIT 50`,
      [MASTER_TENANT(), email],
    )
    notifications.push(
      ...res.rows.map((r: any) => ({
        id: String(r.id),
        type: String(r.template || ""),
        title: String(r.subject || ""),
        body: null,
        link: VET_PORTAL_LINK,
        relatedId: null,
        readAt: null,
        createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : null,
        deliveryStatus: r.status ? String(r.status) : null,
        channel: "email" as const,
      })),
    )
  }
  const inApp = await client
    .query(
      `SELECT id, notification_type, title, body, link, is_read, created_at
         FROM public.vet_notifications
        WHERE tenant_id = $1 AND vet_id = $2::uuid
        ORDER BY created_at DESC
        LIMIT 50`,
      [MASTER_TENANT(), vetId],
    )
    .catch(() => ({ rows: [] as any[] }))
  notifications.push(
    ...inApp.rows.map((r: any) => ({
      id: String(r.id),
      type: String(r.notification_type || ""),
      title: String(r.title || ""),
      body: r.body ? String(r.body) : null,
      link: r.link ? String(r.link) : null,
      relatedId: null,
      readAt: r.is_read && r.created_at ? new Date(r.created_at).toISOString() : null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
      deliveryStatus: null,
      channel: "in-app" as const,
    })),
  )
  notifications.sort((a, b) =>
    String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
  )
  return { email, notifications: notifications.slice(0, 50) }
}
