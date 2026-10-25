import { NextRequest, NextResponse } from "next/server"
import Stripe from "stripe"
import { repo, ilikeLiteral } from "@/lib/repo"
import { resolveTenantId } from "@/lib/admin-api"
import { sendEmail, sendAppointmentRescheduled, sendAppointmentCanceled, sendPreCheckIn } from "@/lib/email"
import { esc, simpleEmail } from "@/lib/email/design"
import { sessionForPortal } from "@/lib/portal-session-scope"
import {
  bookingSignal,
  signalLabel,
  amountDueCents,
  abandonStaleBookings,
  recomputeCustomerSignal,
  setCustomerSignal,
  totalCentsOf,
} from "@/lib/booking/status"
import { centsToDollars } from "@/lib/booking/pricing"
import { checkSlotAvailable } from "@/lib/booking/availability"
import { getBookingDepositRule, depositCentsForRule, type BookingDepositRule } from "@/lib/crm/booking-fees"
import { ensureStripeCustomerForEmail } from "@/lib/stripe-customer"
import { reconcilePastDueBookingDeposits } from "@/lib/booking/deposit-reconcile"
import { TENANT_ID } from "@/lib/crm/enterprise"
import {
  loadCommitmentLensRows,
  projectCommitment,
  type LensRows,
} from "@/lib/booking/lenses"
import {
  checkCommitmentTransition,
  normalizeTransitionState,
} from "@/lib/capabilities/transitions"

// "No rule" as a VALUE (a tenant whose stored rule is off/absent) —
// the pure helpers below take it as their default. It is never a
// fallback for a FAILED read: tenantDepositRule() has no catch, so a
// read failure throws and fails the request loudly instead of
// quoting the customer $0 terms the tenant never set.
const NO_DEPOSIT_RULE: BookingDepositRule = { required: false, flatAmount: 0, percent: 0 }
async function tenantDepositRule(): Promise<BookingDepositRule> {
  return getBookingDepositRule(TENANT_ID())
}

// ============================================================================
// /api/customer/appointments — the customer's own appointment registry.
//
//   GET   → their bookings with REAL signals (pending / booked / paid /
//           abandoned / cancelled / completed), upcoming & past, amounts.
//   POST  → the self-service actions — the customer controls their own
//           destiny: reschedule, cancel, pay (deposit / balance / full),
//           and save the post-booking questionnaire.
//
// Session-scoped to the customer portal. Every write re-validates server-side
// (slot availability on reschedule; ownership on every action).
// ============================================================================

const salonNotifyTo = "notifications@confirmation.aapawz.com"

let _stripe: Stripe | null = null
function getStripe(): Stripe | null {
  if (!process.env.STRIPE_SECRET_KEY) return null
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
  return _stripe
}

function requestOrigin(req: NextRequest): string {
  const referer = req.headers.get("referer")
  if (referer) {
    try {
      const u = new URL(referer)
      const host = u.hostname.toLowerCase()
      if (u.protocol === "https:" && host !== "localhost" && !host.startsWith("127.")) return u.origin
    } catch { /* fall through */ }
  }
  const xfh = (req.headers.get("x-forwarded-host") || "").split(",")[0].trim().toLowerCase()
  if (xfh) {
    const proto = (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim().toLowerCase()
    return `${proto === "http" ? "http" : "https"}://${xfh}`
  }
  return (req.nextUrl.origin || process.env.NEXT_PUBLIC_SITE_URL || "https://www.aapawz.com").replace(/\/$/, "")
}

function parseItems(json: any): any[] {
  if (!json) return []
  try { const v = JSON.parse(json); return Array.isArray(v) ? v : [] } catch { return [] }
}

// The vet the customer named in this booking's pre-visit questionnaire
// (answers shape: vetName / vetPhone, stored trimmed). Surfaced so the
// My Vet page can show the vet actually on file instead of only
// explaining where vet details are collected. Absent fields stay
// absent — nothing is derived or invented here.
function parseQuestionnaireVet(json: any): { name: string; phone: string } | null {
  if (!json) return null
  try {
    const a = typeof json === "string" ? JSON.parse(json) : json
    const name = String(a?.vetName || "").trim()
    const phone = String(a?.vetPhone || "").trim()
    if (!name && !phone) return null
    return { name, phone }
  } catch { return null }
}

function publicBooking(b: any, dog: any, rule: BookingDepositRule = NO_DEPOSIT_RULE, lensRows: LensRows | null = null) {
  const signal = bookingSignal(b)
  const totalC = totalCentsOf(b)
  const paidC = Number(b.paidCents || 0)
  // M2: the customer's own appointment detail reads through the OWNER
  // lens — the state word and the visible fields come from the lens
  // rows, not from a per-page map. Every pre-existing key below is
  // untouched (no reader breaks); lens + lensLabel are additive. The
  // owner lens hides margin, card last-4, internal notes, audit and
  // other visits by absence, and masks the handling alert to the DOCX
  // summary ("We'll take care of it") whenever notes are on file.
  const lens = projectCommitment(
    {
      id: b.id,
      rawState: b.status,
      date: b.date,
      time: b.time,
      petNames: b.dogName || null,
      petBreed: b.breed || dog?.breedName || null,
      handlingAlert: b.notes || null,
      priceTotal: totalC > 0 ? totalC / 100 : null,
      pricePaid: paidC > 0 ? paidC / 100 : null,
      priceBalance: totalC > 0 ? Math.max(0, totalC - paidC) / 100 : null,
    },
    "owner",
    lensRows,
  )
  return {
    id: b.id,
    status: String(b.status || ""),
    signal,
    signalLabel: signalLabel(signal, b.status),
    lensLabel: lens.stateLabel,
    lens,
    paymentStatus: String(b.paymentStatus || ""),
    payMode: b.payMode || null,
    date: b.date,
    time: b.time,
    dogName: b.dogName,
    dogId: b.dogId || null,
    breed: b.breed || dog?.breedName || null,
    photoUrl: dog?.photoUrl || null,
    service: b.service,
    items: parseItems(b.itemsJson),
    subtotal: b.subtotalCents ? centsToDollars(Number(b.subtotalCents)) : null,
    tax: b.taxCents ? centsToDollars(Number(b.taxCents)) : null,
    total: totalC > 0 ? centsToDollars(totalC) : b.servicePrice || null,
    paidCents: paidC,
    paid: paidC > 0 ? centsToDollars(paidC) : null,
    balanceDue: totalC > 0 ? centsToDollars(Math.max(0, totalC - paidC)) : null,
    amountDueCents: amountDueCents(b),
    // The deposit shown is the TENANT'S booking rule for this total —
    // never a global constant. No rule → 0 (no deposit is charged).
    depositCents: depositCentsForRule(rule, totalC),
    notes: b.notes || "",
    questionnaireComplete: !!b.questionnaireJson,
    vet: parseQuestionnaireVet(b.questionnaireJson),
    createdAt: b.createdAt,
  }
}

// The payments a booking still needs from the customer right now.
function payableCents(b: any, rule: BookingDepositRule = NO_DEPOSIT_RULE): number {
  const signal = bookingSignal(b)
  const total = totalCentsOf(b)
  const paid = Number(b.paidCents || 0)
  if (total <= 0) return 0
  if (signal === "pending") {
    // Unpaid: honor the pay mode they chose — deposit bookings pay the
    // tenant's rule deposit now (0 when the tenant charges no deposit:
    // nothing is due online, the balance settles at the salon).
    return b.payMode === "FULL" ? total : depositCentsForRule(rule, total)
  }
  if (signal === "booked") return Math.max(0, total - paid)
  return 0
}

// Reschedule + cancellation customer emails ride the ENTERPRISE senders
// (sendAppointmentRescheduled / sendAppointmentCanceled → branded
// design-system frames). The inline Georgia HTML below is retired.

// ---------------------------------------------------------------------------
// GET — the registry
// ---------------------------------------------------------------------------
export async function GET(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer")
    if (!user) {
      return NextResponse.json({ error: "not_signed_in", code: "NO_SESSION" }, { status: 401 })
    }
    const email = String(user.email || "").toLowerCase()
    const tenant = resolveTenantId(req)

    // Real signals stay honest — sweep stale unpaid checkouts on read.
    await abandonStaleBookings().catch(() => {})

    // Past-due held deposits resolve on read too (applied / fee /
    // customer credit — never limbo). Best-effort, never blocks the list.
    await reconcilePastDueBookingDeposits(TENANT_ID()).catch(() => {})

    // Scoped at the QUERY (2026-10-14 security fix): identity + tenant are
    // WHERE predicates on every fetch — the whole bookings/dogs/customers
    // tables never leave the data layer. Tenant arm is (active tenant OR
    // unstamped): most live bookings/dogs/customers rows predate tenant
    // stamping (tenant_id NULL), so a strict eq would hide the customer's
    // own records; a row stamped to a DIFFERENT tenant can never match.
    const tenantArm = `or(tenant_id.eq.${tenant},tenant_id.is.null)`
    const customers = (await repo
      .listWhere(
        "customers",
        `and=(or(email.ilike.${ilikeLiteral(email)},userId.eq.${encodeURIComponent(String(user.authUserId || ""))}),${tenantArm})&limit=5`,
      )
      ) as any[]
    const customer = customers.find(
      (c) => String(c.email || "").toLowerCase() === email || c.userId === user.authUserId,
    )

    const customerPart = customer ? `,customerId.eq.${encodeURIComponent(String(customer.id))}` : ""
    const bookings = (await repo
      .listWhere(
        "bookings",
        `and=(or(email.ilike.${ilikeLiteral(email)}${customerPart}),${tenantArm})`,
      )
      ) as any[]

    const dogIds = [...new Set(bookings.map((b) => b.dogId).filter(Boolean).map(String))]
    const dogs = dogIds.length
      ? ((await repo
          .listWhere(
            "dogs",
            `id=in.(${dogIds.map((id) => encodeURIComponent(id)).join(",")})&or=(tenant_id.eq.${tenant},tenant_id.is.null)`,
          )
          ) as any[])
      : []

    const mine = (bookings as any[]).filter((b) => {
      const byEmail = String(b.email || "").toLowerCase() === email
      const byCustomer = customer && b.customerId === customer.id
      return byEmail || byCustomer
    })

    const today = new Date().toISOString().slice(0, 10)
    const now = Date.now()
    const depositRule = await tenantDepositRule()
    const lensRows = await loadCommitmentLensRows()
    const enriched = mine.map((b) => publicBooking(b, (dogs as any[]).find((d) => d.id === b.dogId), depositRule, lensRows))

    const upcoming = enriched
      .filter((b) => b.date >= today && !["cancelled", "abandoned"].includes(b.signal))
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
    const past = enriched
      .filter((b) => b.date < today || ["cancelled", "abandoned"].includes(b.signal))
      .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))

    const res = NextResponse.json({
      customer: customer
        ? {
            id: customer.id,
            name: `${customer.firstName || ""} ${customer.lastName || ""}`.trim() || user.name,
            email: customer.email,
            phone: customer.phone || "",
            status: customer.customerStatus || null,
          }
        : { name: user.name, email, phone: "" },
      upcoming,
      past,
      counts: {
        pending: enriched.filter((b) => b.signal === "pending").length,
        booked: enriched.filter((b) => b.signal === "booked").length,
        paid: enriched.filter((b) => b.signal === "paid").length,
        abandoned: enriched.filter((b) => b.signal === "abandoned").length,
        cancelled: enriched.filter((b) => b.signal === "cancelled").length,
        completed: enriched.filter((b) => b.signal === "completed").length,
      },
      generatedAt: now,
    })
    res.headers.set("Cache-Control", "no-store, max-age=0")
    return res
  } catch (err: any) {
    console.error("[GET /api/customer/appointments]", err)
    return NextResponse.json({ error: err.message || "Failed to load appointments" }, { status: 500 })
  }
}

// ---------------------------------------------------------------------------
// POST — self-service actions
// ---------------------------------------------------------------------------
export async function POST(req: NextRequest) {
  try {
    const { user } = await sessionForPortal("customer")
    if (!user) {
      return NextResponse.json({ error: "not_signed_in", code: "NO_SESSION" }, { status: 401 })
    }
    const email = String(user.email || "").toLowerCase()
    const body = await req.json()
    const action = String(body.action || "")
    const bookingId = String(body.bookingId || "")

    if (!bookingId) return NextResponse.json({ error: "bookingId required" }, { status: 400 })

    const booking = await repo.get("bookings", bookingId)
    if (!booking) return NextResponse.json({ error: "not_found" }, { status: 404 })
    if (String(booking.email || "").toLowerCase() !== email) {
      return NextResponse.json({ error: "not_found" }, { status: 404 })
    }
    const depositRule = await tenantDepositRule()
    const lensRows = await loadCommitmentLensRows()

    // ---- RESCHEDULE ----
    // M3: reschedule is commitment.amend for the owner lens (the
    // customer set holds it; ownership was already proven above, and
    // the session is customer-portal-scoped). An amend may not move a
    // visit that has started or finished: the state rule below refuses
    // checked_in / in_service / ready / terminal rows with the same
    // 409 family the slot check uses. The slot check keeps precedence
    // (it ran first before M3, and still does).
    if (action === "reschedule") {
      const date = String(body.date || "")
      const time = String(body.time || "")
      const slot = await checkSlotAvailable(date, time, booking.id)
      if (!slot.ok) return NextResponse.json({ error: slot.reason }, { status: 409 })
      const rescheduleFrom = normalizeTransitionState(booking.status)
      if (["checked_in", "in_service", "ready", "cancelled", "no_show", "completed", "expired"].includes(rescheduleFrom)) {
        return NextResponse.json({ error: `This appointment cannot be rescheduled once it is ${rescheduleFrom}.` }, { status: 409 })
      }

      const oldDate = booking.date
      const oldTime = booking.time
      const updated = await repo.update("bookings", booking.id, { date, time })

      sendAppointmentRescheduled({
        customerId: booking.customerId || undefined,
        email,
        ownerName: booking.ownerName || user.name,
        dogName: booking.dogName,
        service: booking.service || "Grooming",
        size: booking.size,
        oldDate,
        oldTime,
        date,
        time,
        bookingId: booking.id,
      }).catch(() => {})
      sendEmail({
        to: salonNotifyTo,
        template: "booking_notification",
        subject: `Rescheduled — ${booking.ownerName} (${booking.dogName}) → ${date} ${time}`,
        html: simpleEmail({
          preheader: `${booking.ownerName} rescheduled to ${date} ${time}.`,
          eyebrowText: "Appointment rescheduled",
          heading: `${booking.ownerName} (${booking.dogName})`,
          paragraphs: [
            `<strong>${esc(booking.ownerName)}</strong> moved their appointment for <strong>${esc(booking.dogName)}</strong> from ${esc(oldDate)} ${esc(oldTime)} to <strong>${esc(date)} ${esc(time)}</strong>.`,
          ],
          reason: "You're receiving this because you're an All About Pawz admin.",
        }),
        relatedBookingId: booking.id,
      }).catch(() => {})

      return NextResponse.json({ ok: true, booking: publicBooking(updated, null, depositRule, lensRows) })
    }

    // ---- CANCEL ----
    // M3: the DOCX §3.3 owner row — cancel is ◐ policy (before
    // check-in only). The shared matrix verdict runs here, so the
    // owner column is enforced by the same code as the admin route's.
    // Terminal rows keep the pre-existing 409; a started visit now
    // refuses with the policy reason instead of silently cancelling
    // mid-service (the salon cancels those — operator column).
    if (action === "cancel") {
      if (["cancelled", "completed"].includes(bookingSignal(booking))) {
        return NextResponse.json({ error: "This appointment is already cancelled." }, { status: 409 })
      }
      const cancelVerdict = checkCommitmentTransition(booking.status, "cancelled", "owner", {})
      if (!cancelVerdict.allowed) {
        return NextResponse.json({ error: cancelVerdict.reason }, { status: 409 })
      }
      const updated = await repo.update("bookings", booking.id, { status: "CANCELLED" })

      // The honest customer signal after losing their booking.
      await recomputeCustomerSignal(email).catch(() => {})

      sendAppointmentCanceled({
        customerId: booking.customerId || undefined,
        email,
        ownerName: booking.ownerName || user.name,
        dogName: booking.dogName,
        service: booking.service || "Grooming",
        size: booking.size,
        date: booking.date || "",
        time: booking.time,
        canceledBy: "customer",
        bookingId: booking.id,
      }).catch(() => {})
      sendEmail({
        to: salonNotifyTo,
        template: "booking_notification",
        subject: `Cancelled — ${booking.ownerName} (${booking.dogName}) ${booking.date} ${booking.time}`,
        html: simpleEmail({
          preheader: `${booking.ownerName} cancelled their appointment.`,
          eyebrowText: "Appointment cancelled",
          heading: `${booking.ownerName} (${booking.dogName})`,
          paragraphs: [
            `<strong>${esc(booking.ownerName)}</strong> cancelled the appointment for <strong>${esc(booking.dogName)}</strong> on ${esc(booking.date)} at ${esc(booking.time)}.`,
            "Deposit handling: check whether a refund applies.",
          ],
          reason: "You're receiving this because you're an All About Pawz admin.",
        }),
        relatedBookingId: booking.id,
      }).catch(() => {})

      return NextResponse.json({ ok: true, booking: publicBooking(updated, null, depositRule, lensRows) })
    }

    // ---- PAY (deposit / balance / full) ----
    if (action === "pay") {
      const signal = bookingSignal(booking)
      if (!["pending", "booked"].includes(signal)) {
        return NextResponse.json({ error: "Nothing is owed on this appointment." }, { status: 409 })
      }
      const amount = payableCents(booking, depositRule)
      if (amount <= 0) {
        return NextResponse.json({ error: "Nothing is owed on this appointment." }, { status: 409 })
      }
      const stripe = getStripe()
      if (!stripe) {
        return NextResponse.json({ error: "Payments are not configured. Please call the salon." }, { status: 503 })
      }
      const origin = requestOrigin(req)
      const isBalance = signal === "booked"
      const label = isBalance
        ? "Grooming Appointment — Remaining Balance"
        : booking.payMode === "FULL"
          ? "Grooming Appointment — Paid in Full"
          : "Grooming Appointment — Deposit"
      // Attach-or-create the customer's Stripe customer (the booking was
      // already verified to belong to this session's email) so the card
      // is saved on file via setup_future_usage — before this, the
      // session carried only customer_email and Stripe minted an
      // unlinked duplicate customer per payment. Best-effort: any
      // failure keeps the customer_email behavior.
      const stripeCustomerId = await ensureStripeCustomerForEmail(email, {
        name: booking.ownerName || user.name || null,
      })
      try {
        const session = await stripe.checkout.sessions.create({
          mode: "payment",
          line_items: [{
            price_data: {
              currency: "usd",
              product_data: {
                name: label,
                description: `${booking.service || "Grooming"} for ${booking.dogName} · ${booking.date} at ${booking.time}`,
              },
              unit_amount: amount,
            },
            quantity: 1,
          }],
          ...(stripeCustomerId
            ? {
                customer: stripeCustomerId,
                payment_intent_data: { setup_future_usage: "off_session" as const },
              }
            : { customer_email: email }),
          success_url: `${origin}/customer/appointments?paid=1&booking_id=${booking.id}`,
          cancel_url: `${origin}/customer/appointments`,
          metadata: {
            bookingId: booking.id,
            type: "booking_payment",
            payMode: isBalance ? "BALANCE" : String(booking.payMode || "FULL"),
            totalCents: String(booking.totalCents || ""),
            customerEmail: email,
            ownerName: booking.ownerName || "",
            dogName: booking.dogName || "",
          },
        })
        await repo.update("bookings", booking.id, { stripeCheckoutSessionId: session.id })
        return NextResponse.json({ ok: true, url: session.url })
      } catch (e: any) {
        console.error("[customer/appointments pay]", e)
        return NextResponse.json({ error: e.message || "Checkout failed" }, { status: 500 })
      }
    }

    // ---- QUESTIONNAIRE (post-booking — saves time at the visit) ----
    if (action === "questionnaire") {
      const answers = body.answers
      if (!answers || typeof answers !== "object") {
        return NextResponse.json({ error: "Answers required" }, { status: 400 })
      }
      const updated = await repo.update("bookings", booking.id, {
        questionnaireJson: JSON.stringify(answers),
        notes: [
          booking.notes || "",
          answers.healthNotes ? `Health: ${answers.healthNotes}` : "",
          answers.behaviorNotes ? `Behavior: ${answers.behaviorNotes}` : "",
          answers.groomingGoals ? `Grooming goals: ${answers.groomingGoals}` : "",
        ].filter(Boolean).join(" · "),
      })

      // Owner direction: everything captured goes to the salon inbox. The
      // stylist gets the full answer sheet; the customer gets a confirmation
      // that identifies the service and the date.
      sendPreCheckIn({
        customerId: booking.customerId || undefined,
        email,
        ownerName: booking.ownerName || user.name,
        dogName: booking.dogName,
        service: booking.service || "Grooming",
        date: booking.date,
        time: booking.time,
        bookingId: booking.id,
        answers: {
          vaccinationsCurrent: answers.vaccinationsCurrent,
          sameDayShots: answers.sameDayShots,
          muzzle: answers.muzzle,
          sedation: answers.sedation,
          healthNotes: answers.healthNotes,
          groomingGoals: answers.groomingGoals,
          behaviorNotes: answers.behaviorNotes,
          emergencyName: answers.emergencyName,
          emergencyPhone: answers.emergencyPhone,
          vetName: answers.vetName,
          vetPhone: answers.vetPhone,
          authorize: answers.authorize === true || answers.authorize === "true",
        },
      }).catch(() => {})

      return NextResponse.json({ ok: true, booking: publicBooking(updated, null, depositRule, lensRows) })
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 })
  } catch (err: any) {
    console.error("[POST /api/customer/appointments]", err)
    return NextResponse.json({ error: err.message || "Action failed" }, { status: 500 })
  }
}
