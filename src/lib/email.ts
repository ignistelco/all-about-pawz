import "server-only"
import { Resend } from "resend"
import { repo } from "./repo"
import { SITE_URL } from "./site-url"
import { BRAND, detailsCard, eyebrow, frame, h1, p, pawDivider, taglineFlourish, esc } from "./email/design"
import {
  bookingConfirmedHtml,
  bookingRequestHtml,
  appointmentReminderHtml,
  appointmentCanceledHtml,
  appointmentRescheduledHtml,
  abandonedBookingHtml,
  consultationRequestHtml,
  preCheckInReceivedHtml,
  type AppointmentData,
  type BookingRequestData,
  type CanceledData,
  type RescheduledData,
  type AbandonedData,
  type ConsultationData,
} from "./email/templates/appointments"
import {
  paymentConfirmationHtml,
  abandonedCartHtml,
  orderConfirmationHtml,
  subscriptionBillingHtml,
  membershipActiveHtml,
  subscriptionPlanChangedHtml,
  subscriptionRenewalReminderHtml,
  type PaymentData,
  type OrderData,
  type SubscriptionBillingData,
  type MembershipData,
  type PlanChangedData,
  type SubscriptionRenewalReminderData,
} from "./email/templates/commerce"
import {
  customerWelcomeHtml,
  newAccountCreatedHtml,
  teamMemberInviteHtml,
  welcomeBackHtml,
  newDeviceLoginHtml,
  type NewDeviceData,
} from "./email/templates/accounts"
import { enrollmentWelcomeHtml, classReminderHtml, completionCongratulationsHtml } from "./email/templates/learning"
import {
  bookingNotificationHtml,
  consultationNotificationHtml,
  enrollmentNotificationHtml,
  preCheckInNotificationHtml,
  orderNotificationHtml,
  subscriptionNotificationHtml,
  ageLabel,
} from "./email/templates/internal"
import { getTemplateDef } from "./email/templates"
import { isCustomerFacingTemplate, recordCustomerNotification } from "./customer-notifications"
import { getEmailProviderSettings } from "./email/provider-settings"
import { resolveResendTemplate, toResendVariables } from "./email/resend-templates"

// ---------------------------------------------------------------------------
// Email via Resend npm package, called from Next.js server routes.
// Sender resolution: getEmailProviderSettings() reads the per-tenant
// franchise_email_settings row (a franchisee's own Resend key + from address),
// falling back to RESEND_API_KEY in the server environment for the master
// tenant. No Edge Function. No secrets panel.
//
// Every template renders through src/lib/email/design.ts — the All About Pawz
// branded frame — so nothing plain-text or "single box" ever leaves the salon.
//
// RESEND TEMPLATES (owner rule): when the app's template key is mapped in
// src/lib/email/resend-templates.ts to a template that lives in the
// platform's Resend account, the send goes out through that template
// (template id/alias + variables) and the hand-built HTML below is NOT
// sent. Unmapped keys keep the HTML path until their template exists —
// they are the owner's gap list. A mapped send that Resend rejects fails
// loudly (audit FAILED); it never falls back to hand-built HTML.
// ---------------------------------------------------------------------------

// Per-key Resend client cache: one client per configured Resend key, so the
// master env key and each franchise key each reuse their own instance.
const resendClients = new Map<string, Resend>()
function resendForKey(apiKey: string): Resend {
  let c = resendClients.get(apiKey)
  if (!c) {
    c = new Resend(apiKey)
    resendClients.set(apiKey, c)
  }
  return c
}

const DEFAULT_FROM = "All About Pawz <notifications@confirmation.aapawz.com>"

// Where every salon alert lands (booking requests with the exact services,
// subscription events, shop orders — the owner's inbox ruling). The
// destination is a SETTING (cms_global_content `alert_email`, default
// booking@aapawz.com) so the owner can re-route the inbox from the admin
// Analytics screen without a deploy; the master toggle `alerts_enabled`
// (default on) silences every salon alert at once. Customer-facing
// recipients are NEVER routed through this helper — only the salon copies.
const DEFAULT_SALON_ALERT_TO = "booking@aapawz.com"
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

type SalonAlertSettings = { email: string; enabled: boolean }
let salonAlertSettingsCache: { at: number; value: SalonAlertSettings } | null = null
const SALON_ALERT_SETTINGS_TTL_MS = 60_000

async function readSalonAlertSettings(): Promise<SalonAlertSettings> {
  if (salonAlertSettingsCache && Date.now() - salonAlertSettingsCache.at < SALON_ALERT_SETTINGS_TTL_MS) {
    return salonAlertSettingsCache.value
  }
  let email = DEFAULT_SALON_ALERT_TO
  let enabled = true
  try {
    const s = await repo.getSettings()
    const candidate = String(s.alert_email || "").trim().toLowerCase()
    if (EMAIL_RE.test(candidate)) email = candidate
    enabled = String(s.alerts_enabled ?? "true").trim().toLowerCase() !== "false"
  } catch {
    // Settings read failed — fall back to the defaults above.
  }
  salonAlertSettingsCache = { at: Date.now(), value: { email, enabled } }
  return salonAlertSettingsCache.value
}

/** The salon alert destination, read from settings at send time. Returns ""
 *  when the master toggle is off — callers treat that as "no salon copy this
 *  time" (the customer email is never affected by the toggle). */
async function salonAlertTo(): Promise<string> {
  const { email, enabled } = await readSalonAlertSettings()
  return enabled ? email : ""
}

/** Called after the admin Notifications box writes `alert_email` /
 *  `alerts_enabled` so the next send picks up the new routing immediately
 *  (the 60s cache exists for read load, not for hiding owner changes). */
export function clearSalonAlertSettingsCache() {
  salonAlertSettingsCache = null
}

/** The salon/operator alert destination for the alerts pattern
 *  (src/lib/notify.ts): the settings-driven inbox every operator alert
 *  routes to, or "" when the master `alerts_enabled` toggle is off —
 *  callers treat "" as "operator leg skipped by owner setting". */
export async function salonAlertDestination(): Promise<string> {
  return salonAlertTo()
}

// The live single-tenant id — the same default every app write uses
// (customers, bookings, memberships). email_messages/communications have
// tenant_id NOT NULL; without this the audit row silently never lands.
const TENANT_ID = process.env.SUPABASE_TENANT_ID || "b2a3b20c-9816-5518-92db-f9395c063acd"

export async function sendEmail(opts: {
  customerId?: string
  to: string
  template: string
  subject: string
  html: string
  relatedBookingId?: string
  relatedInvoiceId?: string
  relatedOrderId?: string
  /** Tenant whose Resend key + from address should send this. Defaults to the
   *  master tenant (env key). Franchise sends pass the franchise tenant_id. */
  tenantId?: string
  /** Attachments (Resend: base64 content). The booking-confirmed email
   *  carries the .ics so Google/Apple/Outlook recognize the appointment
   *  as a calendar event. */
  attachments?: { filename: string; content: string }[]
  /** Reply-To override (support threading: replies route back to the
   *  ticket's ingest address). Passed through to Resend. */
  replyTo?: string
  /** Extra MIME headers (support threading: In-Reply-To / References).
   *  Passed through to Resend. */
  headers?: Record<string, string>
  /** Variables for the Resend-template path (see resend-templates.ts for
   *  the naming contract — build them with toResendVariables). Used only
   *  when this send's template key is mapped to a Resend template; the
   *  HTML path ignores them. */
  variables?: Record<string, string | number>
  /** Send category (§6.17.1.4): 'marketing' sends are refused before
   *  any provider call when the recipient sits in
   *  public.marketing_suppressions. Everything else (receipts,
   *  reminders, security, service mail) is transactional and is
   *  never suppression-checked. */
  category?: "transactional" | "marketing"
}): Promise<{ ok: boolean; messageId?: string; error?: string; suppressed?: boolean }> {
  if (!opts.to) return { ok: false, error: "No recipient" }

  if (opts.category === "marketing") {
    const { isMarketingSuppressed } = await import("@/lib/marketing-suppression")
    if (await isMarketingSuppressed(opts.to, "email")) {
      return { ok: false, suppressed: true, error: "Recipient has opted out of marketing email." }
    }
  }

  const tid = opts.tenantId || TENANT_ID

  // 0. Resolve the tenant's email provider + any Resend-template mapping
  // BEFORE the audit row, so the row records what will actually be sent.
  // Templates are shared/brand-controlled: franchise key (their domain)
  // or the master env key.
  const provider = await getEmailProviderSettings(tid)
  // The templates live in the PLATFORM's Resend account, so a mapping only
  // applies when this send goes out on the platform (env) key. A franchise
  // tenant sending on its own key keeps the HTML path.
  const onPlatformKey =
    !!process.env.RESEND_API_KEY && provider.resendApiKey === process.env.RESEND_API_KEY
  const resendTpl = onPlatformKey
    ? await resolveResendTemplate(opts.template).catch(() => null)
    : null
  const variables = opts.variables ?? {}
  // For a template send there is no local HTML: the audit body becomes a
  // snapshot of exactly what Resend was asked to render (template ref +
  // variables), so the trail records the template used.
  const auditBody = resendTpl
    ? JSON.stringify({
        via: "resend_template",
        resend_template: resendTpl.ref,
        source: resendTpl.source,
        variables,
      })
    : opts.html

  // 1. Audit trail
  let emailRecord: any = null
  try {
    emailRecord = await repo.create("email_messages", {
      customerId: opts.customerId || null,
      toEmail: opts.to,
      template: opts.template,
      subject: opts.subject,
      body: auditBody,
      status: "QUEUED",
      relatedBookingId: opts.relatedBookingId || null,
      relatedInvoiceId: opts.relatedInvoiceId || null,
      relatedOrderId: opts.relatedOrderId || null,
      tenant_id: tid,
    })
  } catch (e: any) {
    console.error("[email] outbox failed:", e.message)
  }

  // 1b. In-app copy — the customer portal's notification bell. Every
  // customer-facing email ALSO lands in customer_notifications (fire-and-
  // forget, never blocks or breaks the send; written even when the email
  // itself later fails — that is when the in-app copy matters most).
  // Internal salon alerts carry no customerId, so they never appear here.
  if (opts.customerId && isCustomerFacingTemplate(opts.template)) {
    recordCustomerNotification({
      customerId: opts.customerId,
      template: opts.template,
      subject: opts.subject,
      relatedBookingId: opts.relatedBookingId,
      relatedInvoiceId: opts.relatedInvoiceId,
      relatedOrderId: opts.relatedOrderId,
    }).catch(() => {})
  }

  // 2. Provider gate — no key, no send (the audit row records why).
  if (!provider.resendApiKey) {
    const errMsg = provider.tableExists
      ? "No Resend API key configured for this tenant — set one at Admin → Settings → Email"
      : "RESEND_API_KEY not set in environment"
    if (emailRecord?.id) {
      await repo.update("email_messages", emailRecord.id, { status: "FAILED", errorMessage: errMsg })
    }
    return { ok: false, error: errMsg }
  }

  // 3. Send via this tenant's Resend client
  const resend = resendForKey(provider.resendApiKey)
  try {
    if (emailRecord?.id) {
      await repo.update("email_messages", emailRecord.id, { status: "SENDING" })
    }

    // Template path: Resend renders the mapped template with the caller's
    // variables — no local HTML, and no local subject (the template's own
    // subject rules; the audit row above keeps ours as the record of
    // intent). Attachments / reply-to / headers ride the same base
    // options in both paths. A Resend rejection here lands FAILED below —
    // never a silent fallback to the HTML that the template replaces.
    const { data, error } = resendTpl
      ? await resend.emails.send({
          from: provider.from,
          to: opts.to,
          template: { id: resendTpl.ref, variables },
          ...(opts.attachments && opts.attachments.length > 0 ? { attachments: opts.attachments } : {}),
          ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
          ...(opts.headers && Object.keys(opts.headers).length > 0 ? { headers: opts.headers } : {}),
        })
      : await resend.emails.send({
          from: provider.from,
          to: opts.to,
          subject: opts.subject,
          html: opts.html,
          ...(opts.attachments && opts.attachments.length > 0 ? { attachments: opts.attachments } : {}),
          ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
          ...(opts.headers && Object.keys(opts.headers).length > 0 ? { headers: opts.headers } : {}),
        })

    if (error) {
      if (emailRecord?.id) {
        await repo.update("email_messages", emailRecord.id, {
          status: "FAILED",
          failedAt: new Date().toISOString(),
          errorMessage: error.message,
        })
      }
      return { ok: false, error: error.message }
    }

    if (emailRecord?.id) {
      await repo.update("email_messages", emailRecord.id, {
        status: "SENT",
        providerMessageId: data?.id || null,
        sentAt: new Date().toISOString(),
      })
    }

    if (opts.customerId) {
      try {
        await repo.create("communications", {
          customerId: opts.customerId,
          channel: "EMAIL",
          direction: "OUTBOUND",
          subject: opts.subject,
          body: auditBody,
          status: "SENT",
          relatedBookingId: opts.relatedBookingId || null,
          sentAt: new Date().toISOString(),
          tenant_id: tid,
        })
      } catch { /* ignore */ }
    }

    return { ok: true, messageId: data?.id }
  } catch (e: any) {
    if (emailRecord?.id) {
      try {
        await repo.update("email_messages", emailRecord.id, {
          status: "FAILED",
          failedAt: new Date().toISOString(),
          errorMessage: e.message,
        })
      } catch { /* ignore */ }
    }
    return { ok: false, error: e.message }
  }
}

function firstNameOf(fullName?: string | null): string {
  return String(fullName || "").trim().split(/\s+/)[0] || ""
}

function refOf(id?: string): string | undefined {
  return id ? `BK-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}` : undefined
}

// ---------------------------------------------------------------------------
// Senders — one per business email. Every one renders the branded templates.
// ---------------------------------------------------------------------------

export async function sendCustomerWelcome(customer: { id: string; firstName: string; lastName: string; email: string }) {
  const firstName = customer.firstName || firstNameOf(customer.lastName) || "there"
  return sendEmail({
    customerId: customer.id,
    to: customer.email,
    template: "customer_welcome",
    subject: "Welcome to All About Pawz",
    html: customerWelcomeHtml({ firstName }),
    variables: toResendVariables({ firstName }),
  })
}

// ---- Booking request received — the "We got it" lane ----------------------------
// Fires at checkout submission (before payment): the customer gets the
// request-received design; the salon gets the internal notification with
// the FULL intake — dog details, priced service lines, promo, notes — so
// the salon can run the day from the inbox (owner direction).

export async function sendBookingRequest(b: {
  customerId?: string; ownerName: string; dogName?: string | null; service: string
  size?: string | null; date?: string | null; time?: string | null; email?: string | null
  phone?: string | null; notes?: string | null; bookingId?: string
  itemLines?: string[]; total?: string
  /** Full intake — dog facts captured during booking. */
  breed?: string | null; weightLbs?: string | number | null; birthDate?: string | null
  promoCode?: string | null; pointsRedeemed?: number | null
  /** The deposit as the tenant's booking rule charges it ("$25.00
   *  deposit") — the request email names the real amount, or none. */
  depositLabel?: string | null
}) {
  const customerEmail = b.email
  const age = ageLabel(b.birthDate || undefined)
  const data: BookingRequestData = {
    firstName: firstNameOf(b.ownerName) || "there",
    dogName: b.dogName || undefined,
    service: b.service,
    date: b.date || "Date to be confirmed",
    time: b.time || undefined,
    bookingRef: refOf(b.bookingId),
    breed: b.breed || undefined,
    weight: b.weightLbs != null ? String(b.weightLbs) : undefined,
    age,
    size: b.size || undefined,
    itemLines: b.itemLines,
    total: b.total,
    depositLabel: b.depositLabel ?? null,
  }

  if (customerEmail) {
    await sendEmail({
      customerId: b.customerId,
      to: customerEmail,
      template: "booking_request",
      subject: b.dogName
        ? `We got it — ${b.dogName}'s appointment request is in`
        : "We got it — your appointment request is in",
      html: bookingRequestHtml(data),
      variables: toResendVariables({ ...data }),
      relatedBookingId: b.bookingId,
    })
  }

  const salonTo = await salonAlertTo()
  if (salonTo) {
    const notifyData = {
      ownerName: b.ownerName,
      dogName: b.dogName || undefined,
      service: b.service,
      size: b.size || undefined,
      date: b.date || undefined,
      time: b.time || undefined,
      email: customerEmail || "",
      phone: b.phone || "",
      notes: b.notes || undefined,
      bookingRef: refOf(b.bookingId),
      breed: b.breed || undefined,
      weight: b.weightLbs != null ? String(b.weightLbs) : undefined,
      age,
      itemLines: b.itemLines,
      promoCode: b.promoCode || undefined,
      pointsRedeemed: b.pointsRedeemed || undefined,
      total: b.total,
    }
    await sendEmail({
      customerId: b.customerId,
      to: salonTo,
      template: "booking_notification",
      subject: `New appointment request — ${b.ownerName}${b.dogName ? ` (${b.dogName})` : ""}${b.date ? ` · ${b.date}${b.time ? ` ${b.time}` : ""}` : ""}`,
      html: bookingNotificationHtml(notifyData),
      variables: toResendVariables(notifyData),
      relatedBookingId: b.bookingId,
    })
  }
}

export async function sendBookingConfirmation(b: {
  customerId?: string; ownerName: string; dogName?: string | null; service: string
  size?: string | null; date?: string | null; time?: string | null; email?: string | null
  phone?: string | null; notes?: string | null; bookingId?: string
  breed?: string | null; weightLbs?: string | number | null; birthDate?: string | null
  itemLines?: string[]; promoCode?: string | null; pointsRedeemed?: number | null; total?: string
  /** Payment facts when the confirmation follows a payment (deposit or
   *  paid-in-full) — rendered as a “Your payment” card. `deposit` is the
   *  deposit amount actually collected, when this payment was the deposit. */
  payment?: { items: string[]; total: string; paid: string; balance: string; deposit?: string }
}) {
  const customerEmail = b.email
  const age = ageLabel(b.birthDate || undefined)
  // The pre check-in invitation rides the confirmation only when the
  // questionnaire isn't already done — read the booking's own record
  // rather than guessing (a customer who finished the steps in the
  // post-booking dialog is never asked twice).
  let preCheckInComplete = false
  if (b.bookingId) {
    const bk: any = await repo.get("bookings", b.bookingId)
    preCheckInComplete = !!bk?.questionnaireJson
  }
  const data: AppointmentData = {
    firstName: firstNameOf(b.ownerName) || "there",
    dogName: b.dogName || undefined,
    service: b.service,
    size: b.size || undefined,
    date: b.date || "Date to be confirmed",
    time: b.time || undefined,
    notes: b.notes || undefined,
    bookingRef: refOf(b.bookingId),
    preCheckInComplete,
    payment: b.payment,
  }

  if (customerEmail) {
    // The .ics attachment — Google/Apple/Outlook recognize the email as a
    // calendar event and offer to save the appointment.
    const { buildBookingIcs } = await import("@/lib/booking/ics")
    const icsContent = buildBookingIcs({
      bookingId: b.bookingId || `booking-${Date.now()}`,
      dogName: b.dogName,
      serviceNames: [b.service],
      date: b.date || "",
      time: b.time || "",
      durationMinutes: 120,
      totalDisplay: b.payment?.total,
      balanceDisplay: b.payment?.balance,
    })
    await sendEmail({
      customerId: b.customerId,
      to: customerEmail,
      template: "booking_confirmed",
      subject: b.dogName ? `${b.dogName}'s appointment is confirmed` : "Your appointment is confirmed",
      html: bookingConfirmedHtml(data),
      variables: toResendVariables({ ...data }),
      relatedBookingId: b.bookingId,
      attachments: [
        {
          filename: "all-about-pawz-appointment.ics",
          content: Buffer.from(icsContent, "utf8").toString("base64"),
        },
      ],
    })
  }

  const salonTo = await salonAlertTo()
  if (salonTo) {
    const notifyData = {
      ownerName: b.ownerName,
      dogName: b.dogName || undefined,
      service: b.service,
      size: b.size || undefined,
      date: b.date || undefined,
      time: b.time || undefined,
      email: customerEmail || "",
      phone: b.phone || "",
      notes: b.notes || undefined,
      bookingRef: refOf(b.bookingId),
      breed: b.breed || undefined,
      weight: b.weightLbs != null ? String(b.weightLbs) : undefined,
      age,
      itemLines: b.itemLines,
      promoCode: b.promoCode || undefined,
      pointsRedeemed: b.pointsRedeemed || undefined,
      total: b.total,
    }
    await sendEmail({
      customerId: b.customerId,
      to: salonTo,
      template: "booking_notification",
      subject: `New booking — ${b.ownerName}${b.dogName ? ` (${b.dogName})` : ""}${b.date ? ` · ${b.date}${b.time ? ` ${b.time}` : ""}` : ""}`,
      html: bookingNotificationHtml(notifyData),
      variables: toResendVariables(notifyData),
      relatedBookingId: b.bookingId,
    })
  }
}

// ---- Pre check-in received (questionnaire completed) ------------------------------
// Owner direction: EVERYTHING captured flows to the salon inbox. The salon
// gets every answer (the stylist's pre-visit sheet); the customer gets a
// short confirmation that identifies the service and date.

export async function sendPreCheckIn(b: {
  customerId?: string; email?: string | null; ownerName?: string | null
  dogName?: string | null; service: string; date?: string | null; time?: string | null
  bookingId?: string
  answers: {
    vaccinationsCurrent?: string; sameDayShots?: string; muzzle?: string; sedation?: string
    healthNotes?: string; groomingGoals?: string; behaviorNotes?: string
    emergencyName?: string; emergencyPhone?: string; vetName?: string; vetPhone?: string
    authorize?: boolean
  }
}) {
  // Matting rides inside healthNotes on the wizard flow — surface it as its
  // own row when it's there.
  const healthNotes = String(b.answers?.healthNotes || "")
  const matting = /matted/i.test(healthNotes)
    ? /will be matted/i.test(healthNotes) ? "yes" : /not matted/i.test(healthNotes) ? "no" : undefined
    : undefined

  const salonTo = await salonAlertTo()
  if (salonTo) {
    const notifyData = {
      ownerName: b.ownerName || "Customer",
      email: b.email || "",
      dogName: b.dogName || undefined,
      service: b.service,
      date: b.date || undefined,
      time: b.time || undefined,
      bookingRef: refOf(b.bookingId),
      answers: { ...b.answers, matting },
    }
    await sendEmail({
      customerId: b.customerId,
      to: salonTo,
      template: "precheckin_notification",
      subject: `Pre check-in complete — ${b.ownerName || "Customer"}${b.dogName ? ` (${b.dogName})` : ""}${b.date ? ` · ${b.date}` : ""}`,
      html: preCheckInNotificationHtml(notifyData),
      variables: toResendVariables(notifyData),
      relatedBookingId: b.bookingId,
    })
  }

  if (b.email) {
    const receivedData = {
      firstName: firstNameOf(b.ownerName) || "there",
      dogName: b.dogName || undefined,
      service: b.service,
      date: b.date || "your appointment",
      time: b.time || undefined,
      bookingRef: refOf(b.bookingId),
    }
    await sendEmail({
      customerId: b.customerId,
      to: b.email,
      template: "precheckin_received",
      subject: b.dogName
        ? `Pre check-in complete — ${b.dogName}'s ${b.service} on ${b.date || "your day"}`
        : `Pre check-in complete — your ${b.service}`,
      html: preCheckInReceivedHtml(receivedData),
      variables: toResendVariables(receivedData),
      relatedBookingId: b.bookingId,
    })
  }
}

// ---- Salon alerts: shop orders & subscription events (owner direction) ------------

export async function sendOrderPlacedAlert(o: {
  customerId?: string; customerName: string; email?: string | null; phone?: string | null
  orderNumber: string
  items: { name: string; qty: string | number; price: string }[]
  subtotal?: string; shipping?: string; tax?: string; total?: string; shipTo?: string
  orderId?: string
}) {
  const salonTo = await salonAlertTo()
  if (!salonTo) return { ok: false, skipped: true, error: "No salon alert recipient configured (alerts disabled or no alert email set) — alert not sent" }
  const notifyData = {
    customerName: o.customerName,
    email: o.email || "",
    phone: o.phone || "",
    orderNumber: o.orderNumber,
    items: o.items,
    subtotal: o.subtotal,
    shipping: o.shipping,
    tax: o.tax,
    total: o.total,
    shipTo: o.shipTo,
  }
  return sendEmail({
    customerId: o.customerId,
    to: salonTo,
    template: "order_notification",
    subject: `New shop order — ${o.orderNumber}${o.total ? ` · ${o.total}` : ""}${o.customerName ? ` · ${o.customerName}` : ""}`,
    html: orderNotificationHtml(notifyData),
    variables: toResendVariables(notifyData),
    relatedOrderId: o.orderId,
  })
}

export async function sendSubscriptionAlert(s: {
  event: "signup" | "renewal" | "plan_change" | "cancelled" | "reminder"
  memberName: string; email?: string | null; dogName?: string | null
  planName: string; billingInterval?: string; price?: string
  periodEnd?: string; oldPlanName?: string; promoCode?: string; chargedOn?: string
}) {
  const salonTo = await salonAlertTo()
  if (!salonTo) return { ok: false, skipped: true, error: "No salon alert recipient configured (alerts disabled or no alert email set) — alert not sent" }
  const notifyData = {
    event: s.event,
    memberName: s.memberName,
    email: s.email || "",
    dogName: s.dogName || undefined,
    planName: s.planName,
    billingInterval: s.billingInterval,
    price: s.price,
    periodEnd: s.periodEnd,
    oldPlanName: s.oldPlanName,
    promoCode: s.promoCode,
    chargedOn: s.chargedOn,
  }
  return sendEmail({
    to: salonTo,
    template: `subscription_${s.event}`,
    subject: `${s.event === "signup" ? "New Bath Club member" : s.event === "renewal" ? "Bath Club renewal" : s.event === "plan_change" ? "Bath Club plan change" : s.event === "cancelled" ? "Bath Club cancellation" : "Bath Club renewal reminder"} — ${s.memberName} · ${s.planName}`,
    html: subscriptionNotificationHtml(notifyData),
    variables: toResendVariables(notifyData),
  })
}

// ---- Subscription plan changed (customer) -------------------------------------------

export async function sendSubscriptionPlanChanged(c: {
  to: string; customerId?: string; firstName?: string | null
  oldPlanName: string; newPlanName: string; newPrice: string
  billingInterval: string; effective: string; renews?: string
  /** salon-side alert facts */
  email?: string | null; dogName?: string | null; periodEnd?: string
}) {
  const data: PlanChangedData = {
    firstName: firstNameOf(c.firstName) || "there",
    oldPlanName: c.oldPlanName,
    newPlanName: c.newPlanName,
    newPrice: c.newPrice,
    billingInterval: c.billingInterval,
    effective: c.effective,
    renews: c.renews,
  }
  await sendEmail({
    customerId: c.customerId,
    to: c.to,
    template: "subscription_plan_changed",
    subject: `Your Bath Club plan is now ${c.newPlanName}`,
    html: subscriptionPlanChangedHtml(data),
    variables: toResendVariables({ ...data }),
  })
  // The salon's copy — the owner wants every subscription event in the inbox.
  await sendSubscriptionAlert({
    event: "plan_change",
    memberName: c.firstName || c.to,
    email: c.email || c.to,
    dogName: c.dogName,
    planName: c.newPlanName,
    oldPlanName: c.oldPlanName,
    billingInterval: c.billingInterval,
    price: c.newPrice,
    periodEnd: c.periodEnd,
  })
}

export async function sendConsultationRequest(c: {
  customerId?: string; name: string; dogName?: string | null; breed?: string | null
  concerns?: string | null; preferredTime?: string | null
  email?: string | null; phone?: string | null; consultationId?: string
}) {
  const customerEmail = c.email
  const data: ConsultationData = {
    firstName: firstNameOf(c.name) || "there",
    dogName: c.dogName || undefined,
    breed: c.breed || undefined,
    concerns: c.concerns || undefined,
    preferredTime: c.preferredTime || undefined,
  }

  if (customerEmail) {
    await sendEmail({
      customerId: c.customerId,
      to: customerEmail,
      template: "consultation_request",
      subject: "We got your consultation request",
      html: consultationRequestHtml(data),
      variables: toResendVariables({ ...data }),
      relatedBookingId: c.consultationId,
    })
  }
  const salonTo = await salonAlertTo()
  if (salonTo) {
    const notifyData = {
      name: c.name,
      dogName: c.dogName || undefined,
      breed: c.breed || undefined,
      concerns: c.concerns || undefined,
      preferredTime: c.preferredTime || undefined,
      email: customerEmail || "",
      phone: c.phone || "",
    }
    await sendEmail({
      customerId: c.customerId,
      to: salonTo,
      template: "consultation_notification",
      subject: `New consultation request — ${c.name}`,
      html: consultationNotificationHtml(notifyData),
      variables: toResendVariables(notifyData),
      relatedBookingId: c.consultationId,
    })
  }
}

export async function sendPaymentReceipt(p: {
  customerId?: string; amount: string; type: string; email?: string; bookingId?: string
  firstName?: string
}) {
  if (!p.email) return
  const data: PaymentData = {
    firstName: p.firstName || "there",
    amount: p.amount,
    whatFor: p.type,
    ref: p.bookingId ? `PAY-${p.bookingId.replace(/-/g, "").slice(0, 6).toUpperCase()}` : undefined,
    depositCredit: /deposit/i.test(p.type || ""),
  }
  await sendEmail({
    customerId: p.customerId,
    to: p.email,
    template: "payment_confirmation",
    subject: `Receipt — your ${p.amount} payment`,
    html: paymentConfirmationHtml(data),
    variables: toResendVariables({ ...data }),
    relatedBookingId: p.bookingId,
  })
}

// ---- Shop order confirmation (Stripe webhook) -------------------------------

export async function sendOrderReceipt(o: {
  customerId?: string; email: string; firstName?: string; orderNumber: string
  items: { name: string; qty: string | number; price: string }[]
  subtotal: string; shipping: string; tax: string; total: string
  shipTo?: string; orderId?: string
}) {
  const data: OrderData = {
    firstName: o.firstName || "there",
    orderNumber: o.orderNumber,
    items: o.items,
    subtotal: o.subtotal,
    shipping: o.shipping,
    tax: o.tax,
    total: o.total,
    shipTo: o.shipTo,
  }
  return sendEmail({
    customerId: o.customerId,
    to: o.email,
    template: "order_confirmation",
    subject: `Order ${o.orderNumber} confirmed — thank you!`,
    html: orderConfirmationHtml(data),
    variables: toResendVariables({ ...data }),
    relatedOrderId: o.orderId,
  })
}

// ---- Abandoned booking recovery (daily sweep) ---------------------------------

export async function sendAbandonedBooking(b: {
  customerId?: string; email: string; ownerName?: string; dogName?: string | null
  service?: string | null; date?: string | null; time?: string | null
  resumeUrl: string; bookingId?: string
  /** The deposit as the tenant's booking rule charges it ("$25.00
   *  deposit") — the recovery email names the real amount, or none. */
  depositLabel?: string | null
  /** True when this booking's pre-visit questionnaire is already done —
   *  the recovery email then invites only the checkout, never both. */
  preCheckInComplete?: boolean
}) {
  const data: AbandonedData = {
    firstName: firstNameOf(b.ownerName) || "there",
    dogName: b.dogName || undefined,
    service: b.service || "grooming appointment",
    date: b.date || "",
    time: b.time || undefined,
    resumeUrl: b.resumeUrl,
    depositLabel: b.depositLabel ?? null,
    preCheckInComplete: b.preCheckInComplete ?? false,
  }
  return sendEmail({
    customerId: b.customerId,
    to: b.email,
    category: "marketing",
    template: "abandoned_booking",
    subject: `Finish your booking${b.dogName ? ` — ${b.dogName}'s appointment is saved` : " — your appointment is saved"}`,
    html: abandonedBookingHtml(data),
    variables: toResendVariables({ ...data }),
    relatedBookingId: b.bookingId,
  })
}

// ---- Abandoned cart recovery (daily sweep) --------------------------------------

export async function sendAbandonedCart(b: {
  customerId?: string; email: string; firstName?: string
  items: { name: string; qty: string | number; price: string }[]
  subtotal: string; bagUrl: string
}) {
  const data = {
    firstName: b.firstName || "there",
    items: b.items,
    subtotal: b.subtotal,
    bagUrl: b.bagUrl,
  }
  return sendEmail({
    customerId: b.customerId,
    to: b.email,
    category: "marketing",
    template: "abandoned_cart",
    subject: "You left something in your bag — it's saved",
    html: abandonedCartHtml(data),
    variables: toResendVariables(data),
  })
}

// ---- Appointment lifecycle ------------------------------------------------------

export async function sendAppointmentReminder(b: {
  customerId?: string; email: string; ownerName?: string; dogName?: string | null
  service: string; size?: string | null; date: string; time?: string | null
  bookingId?: string
}) {
  const data = {
    firstName: firstNameOf(b.ownerName) || "there",
    dogName: b.dogName || undefined,
    service: b.service,
    size: b.size || undefined,
    date: b.date,
    time: b.time || undefined,
    bookingRef: refOf(b.bookingId),
  }
  return sendEmail({
    customerId: b.customerId,
    to: b.email,
    template: "appointment_reminder",
    subject: `${b.time ? `${b.time} — ` : ""}${b.dogName ? `${b.dogName}'s groom` : "Your groom"} is almost here`,
    html: appointmentReminderHtml(data),
    variables: toResendVariables(data),
    relatedBookingId: b.bookingId,
  })
}

export async function sendAppointmentCanceled(b: {
  customerId?: string; email: string; ownerName?: string; dogName?: string | null
  service: string; size?: string | null; date: string; time?: string | null
  reason?: string | null; canceledBy?: "salon" | "customer"; bookingId?: string
}) {
  const data: CanceledData = {
    firstName: firstNameOf(b.ownerName) || "there",
    dogName: b.dogName || undefined,
    service: b.service,
    size: b.size || undefined,
    date: b.date,
    time: b.time || undefined,
    reason: b.reason || undefined,
    canceledBy: b.canceledBy,
    bookingRef: refOf(b.bookingId),
  }
  return sendEmail({
    customerId: b.customerId,
    to: b.email,
    template: "appointment_canceled",
    subject: `Your ${b.date} appointment was canceled`,
    html: appointmentCanceledHtml(data),
    variables: toResendVariables({ ...data }),
    relatedBookingId: b.bookingId,
  })
}

export async function sendAppointmentRescheduled(b: {
  customerId?: string; email: string; ownerName?: string; dogName?: string | null
  service: string; size?: string | null; oldDate: string; oldTime?: string | null
  date: string; time?: string | null; bookingId?: string
}) {
  const data: RescheduledData = {
    firstName: firstNameOf(b.ownerName) || "there",
    dogName: b.dogName || undefined,
    service: b.service,
    size: b.size || undefined,
    oldDate: b.oldDate,
    oldTime: b.oldTime || undefined,
    date: b.date,
    time: b.time || undefined,
    bookingRef: refOf(b.bookingId),
  }
  return sendEmail({
    customerId: b.customerId,
    to: b.email,
    template: "appointment_rescheduled",
    subject: `New time confirmed — ${b.date}${b.time ? ` at ${b.time}` : ""}`,
    html: appointmentRescheduledHtml(data),
    variables: toResendVariables({ ...data }),
    relatedBookingId: b.bookingId,
  })
}

// ---- Accounts & security ---------------------------------------------------------

// The right door for the person's role — the same doors the portals use.
function signinDoorFor(role: string): string {
  if (["owner", "admin", "manager"].includes(role)) return `${SITE_URL}/admin-login`
  if (role === "customer") return `${SITE_URL}/access-customer`
  if (role === "groomer") return `${SITE_URL}/employee`
  return `${SITE_URL}/access-seller`
}

// Kept for backward compatibility with earlier call sites.
export function inviteHtml(opts: { actionLink: string; role: string; firstName?: string | null; lastName?: string | null }): string {
  return teamMemberInviteHtml({
    fullName: [opts.firstName, opts.lastName].filter(Boolean).join(" ").trim() || undefined,
    role: opts.role,
    actionLink: opts.actionLink,
  })
}

// Portal invite (Resend) — delivers the Supabase magic-link invitation via the
// audit-trailed pipeline. Falls back to Supabase's own mailer when Resend
// isn't configured (caller decides).
export async function sendPortalInvite(opts: {
  to: string
  actionLink: string
  role: string
  firstName?: string | null
  lastName?: string | null
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const fullName = [opts.firstName, opts.lastName].filter(Boolean).join(" ").trim()
  const inviteData = {
    fullName: fullName || undefined,
    role: opts.role,
    actionLink: opts.actionLink,
  }
  return sendEmail({
    to: opts.to,
    template: "team_member_invite",
    subject: `You're invited — ${opts.role ? opts.role.charAt(0).toUpperCase() + opts.role.slice(1) : "team member"} at All About Pawz`,
    html: teamMemberInviteHtml(inviteData),
    variables: toResendVariables(inviteData),
  })
}

// Kept for backward compatibility with earlier call sites.
export function provisionedWelcomeHtml(opts: { signinUrl: string; role: string; firstName?: string | null; lastName?: string | null }): string {
  return newAccountCreatedHtml({
    firstName: [opts.firstName, opts.lastName].filter(Boolean).join(" ").trim() || "there",
    role: opts.role,
    signinUrl: opts.signinUrl,
    hasTempPassword: true,
  })
}

export async function sendPortalWelcome(opts: {
  to: string
  role: string
  firstName?: string | null
  lastName?: string | null
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const firstName = firstNameOf(opts.firstName) || "there"
  const rolePretty = opts.role ? opts.role.charAt(0).toUpperCase() + opts.role.slice(1) : "Team"
  const accountData = {
    firstName,
    role: opts.role,
    signinUrl: signinDoorFor(opts.role),
    hasTempPassword: true,
  }
  return sendEmail({
    to: opts.to,
    template: "new_account_created",
    subject: `Your All About Pawz ${rolePretty} account is ready`,
    html: newAccountCreatedHtml(accountData),
    variables: toResendVariables(accountData),
  })
}

export async function sendWelcomeBack(opts: { to: string; firstName?: string | null; customerId?: string }) {
  const firstName = firstNameOf(opts.firstName) || "there"
  return sendEmail({
    customerId: opts.customerId,
    to: opts.to,
    category: "marketing",
    template: "welcome_back",
    subject: "Welcome back — your profile's ready when you are",
    html: welcomeBackHtml({ firstName }),
    variables: toResendVariables({ firstName }),
  })
}

export async function sendNewDeviceLogin(opts: { to: string; firstName?: string | null; device?: string; when?: string; location?: string }) {
  const d: NewDeviceData = {
    firstName: firstNameOf(opts.firstName) || "there",
    when: opts.when || new Date().toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "long", timeStyle: "short" }) + " (CST)",
    device: opts.device || "A new device or browser",
    location: opts.location,
  }
  return sendEmail({
    to: opts.to,
    template: "login_new_device",
    subject: "New device signed in to your account",
    html: newDeviceLoginHtml(d),
    variables: toResendVariables({ ...d }),
  })
}

// ---- Learning Center ----------------------------------------------------------------

export async function sendEnrollmentWelcome(e: { to: string; firstName?: string | null; programName?: string; instructor?: string }) {
  const data = {
    firstName: firstNameOf(e.firstName) || "there",
    programName: e.programName,
    instructor: e.instructor,
  }
  return sendEmail({
    to: e.to,
    template: "enrollment_welcome",
    subject: `You're enrolled in ${e.programName || "the Learning Center"}`,
    html: enrollmentWelcomeHtml(data),
    variables: toResendVariables(data),
  })
}

export async function sendClassReminder(c: { to: string; firstName?: string | null; moduleName: string; percentComplete: number; programName?: string; minutesLeft?: number }) {
  const data = {
    firstName: firstNameOf(c.firstName) || "there",
    moduleName: c.moduleName,
    percentComplete: c.percentComplete,
    programName: c.programName,
    minutesLeft: c.minutesLeft,
  }
  return sendEmail({
    to: c.to,
    template: "class_reminder",
    subject: `${firstNameOf(c.firstName) || "Good news"}, '${c.moduleName}' is ${c.percentComplete}% done`,
    html: classReminderHtml(data),
    variables: toResendVariables(data),
  })
}

export async function sendCompletionCongratulations(c: { to: string; firstName?: string | null; completedWhat: string; completedOn?: string; nextStep?: string }) {
  const data = {
    firstName: firstNameOf(c.firstName) || "there",
    completedWhat: c.completedWhat,
    completedOn: c.completedOn || new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }),
    nextStep: c.nextStep,
  }
  return sendEmail({
    to: c.to,
    template: "completion_congratulations",
    subject: `Congratulations — you completed ${c.completedWhat}!`,
    html: completionCongratulationsHtml(data),
    variables: toResendVariables(data),
  })
}

export async function sendEnrollmentNotification(e: { name?: string; email: string; program?: string; enrolledAt?: string }) {
  const data = {
    name: e.name || "New member",
    email: e.email,
    program: e.program,
    enrolledAt: e.enrolledAt || new Date().toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "long", timeStyle: "short" }),
  }
  return sendEmail({
    to: process.env.MANAGEMENT_NOTIFY_EMAIL || "booking@aapawz.com",
    template: "enrollment_notification",
    subject: `New enrollment — ${e.name || e.email}`,
    html: enrollmentNotificationHtml(data),
    variables: toResendVariables(data),
  })
}

// ---- Commerce extras -------------------------------------------------------------------

export async function sendSubscriptionBillingNotice(s: SubscriptionBillingData & {
  to: string; customerId?: string
  /** Ledger key for idempotent reminder sweeps — e.g. "subrem-<id>@<periodEnd>". */
  ledgerKey?: string
}) {
  return sendEmail({
    customerId: s.customerId,
    to: s.to,
    template: "subscription_billing_notice",
    subject: `Heads up: ${s.amount} renews on ${s.billingDate}`,
    html: subscriptionBillingHtml(s),
    variables: toResendVariables({ ...s, to: undefined, customerId: undefined, ledgerKey: undefined }),
    ...(s.ledgerKey ? { relatedBookingId: s.ledgerKey } : {}),
  })
}

export async function sendMembershipActive(m: MembershipData & { to: string; customerId?: string }) {
  return sendEmail({
    customerId: m.customerId,
    to: m.to,
    template: "membership_active",
    subject: `Your ${m.planName} membership is active`,
    html: membershipActiveHtml(m),
    variables: toResendVariables({ ...m, to: undefined, customerId: undefined }),
  })
}

// ---- Bath Club renewal reminder (pre-charge, cron) -----------------------------------

/** Sent by /api/cron/subscription-reminders a few days before each Bath Club
 *  charge — the owner's "月扣款前发提醒邮件". Same shape as the billing
 *  notice: customer email + audit trail through sendEmail. */
export async function sendSubscriptionRenewalReminder(
  s: SubscriptionRenewalReminderData & { to: string; customerId?: string },
) {
  return sendEmail({
    customerId: s.customerId,
    to: s.to,
    template: "subscription_renewal_reminder",
    subject: `Heads up: ${s.amount} renews on ${s.renewsOn}`,
    html: subscriptionRenewalReminderHtml(s),
    variables: toResendVariables({ ...s, to: undefined, customerId: undefined }),
  })
}

// ---- Template Studio test sends -----------------------------------------------------------

/** Sends any catalog template (rendered with its sample data) to a recipient. */
export async function sendTemplateTest(templateId: string, to: string): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const def = getTemplateDef(templateId)
  if (!def) return { ok: false, error: `Unknown template: ${templateId}` }
  if (def.channel !== "resend") {
    return { ok: false, error: "Supabase templates are pasted into the Supabase dashboard — they can't be test-sent from here." }
  }
  return sendEmail({
    to,
    template: `studio_test_${def.id}`,
    subject: `[TEST] ${def.subject}`,
    html: def.html,
  })
}

// ---- Manual salon messages (Customer 360 → Send Email) --------------------------------------

/** Freeform admin-typed message, wrapped in the branded frame. */
export async function sendSalonMessage(opts: {
  to: string
  customerId?: string
  subject: string
  message: string
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const paragraphs = String(opts.message || "")
    .split(/\n{2,}/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => t.replace(/\n/g, "<br>"))
  if (paragraphs.length === 0) paragraphs.push("&nbsp;")
  const plain = String(opts.message || "").replace(/<[^>]+>/g, "").slice(0, 90)
  const html = frame({
    preheader: plain ? `${plain}…` : "A note from All About Pawz.",
    body: [
      eyebrow("A note from All About Pawz"),
      h1("Hello from the salon"),
      taglineFlourish(),
      ...paragraphs.map((t) => p(t)),
      pawDivider(),
      p(`— The All About Pawz family`, { small: true, muted: true, center: true }),
    ].join(""),
    reason: `You're receiving this message because you're an All About Pawz customer.`,
  })
  return sendEmail({
    customerId: opts.customerId,
    to: opts.to,
    template: "salon_message",
    subject: opts.subject || "A note from All About Pawz",
    html,
    variables: toResendVariables({ subject: opts.subject, message: opts.message }),
  })
}

// ---- Order status updates (fulfillment queue) ------------------------------------------------

export async function sendOrderStatusUpdate(opts: {
  to: string
  customerId?: string
  orderNumber: string
  statusNote: string
  firstName?: string
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const html = frame({
    preheader: `Update on order ${opts.orderNumber}.`,
    body: [
      eyebrow("Order update"),
      h1(`Update on your order${opts.firstName ? `, ${esc(opts.firstName)}` : ""}`),
      taglineFlourish(),
      p(esc(opts.statusNote)),
      detailsCard("Your order", [
        { label: "Order number", value: esc(opts.orderNumber) },
        { label: "Questions", value: `Reply to this email or ${BRAND.email}` },
      ]),
      p(`Thank you for shopping small — it genuinely means the world to a salon like ours.`, { muted: true, small: true }),
    ].join(""),
    reason: `You're receiving this because you placed an order at aapawz.com.`,
  })
  return sendEmail({
    customerId: opts.customerId,
    to: opts.to,
    template: "order_alert",
    subject: `Your order ${opts.orderNumber} — All About Pawz`,
    html,
    variables: toResendVariables({
      orderNumber: opts.orderNumber,
      statusNote: opts.statusNote,
      firstName: opts.firstName,
    }),
  })
}

export { BRAND as EMAIL_BRAND, esc as escapeEmailHtml }
