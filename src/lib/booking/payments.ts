import Stripe from "stripe"
import { repo } from "@/lib/repo"
import { deferWork } from "@/lib/defer"
import { sendBookingConfirmation } from "@/lib/email"
import { syncCrmAppointment, TENANT_ID } from "@/lib/crm/enterprise"
import { setCustomerSignal, bookingSignal, totalCentsOf } from "@/lib/booking/status"
import { centsToDollars } from "@/lib/booking/pricing"
import { bookingDepositCents } from "@/lib/crm/booking-fees"

// ---------------------------------------------------------------------------
// applyBookingPayment — the ONE place a booking's payment state changes.
//
// Called by the Stripe webhook (checkout.session.completed) and by the
// /api/bookings/status verifier (authoritative Stripe re-read). Idempotent:
// a booking already paid at/above the session amount is left untouched, so
// webhook + verifier racing each other is safe.
//
// The confirmation email rides the enterprise sender — sendBookingConfirmation
// (branded design-system frame + the .ics calendar attachment + the salon's
// internal notification) — with the payment facts rendered as a card.
// ---------------------------------------------------------------------------

type PaymentResult =
  | { ok: true; booking: any; changed: boolean }
  | { ok: false; reason: string }

export async function applyBookingPayment(opts: {
  bookingId?: string | null
  stripeSessionId?: string | null
  amountCents: number
  paymentIntentId?: string | null
  sessionId: string
}): Promise<PaymentResult> {
  // Find the booking by session id first (authoritative link), then metadata id.
  let booking: any = null
  try {
    if (opts.stripeSessionId) {
      // Scoped read (perf root-cause fix, 2026-10-24): this used to pull
      // the ENTIRE bookings table through repo.list and find the row in
      // memory — on the webhook + status-poll path, per payment. The
      // session id is the authoritative link; ask the database for just
      // that row (listWhere pushes the predicate into the query).
      const rows = (await repo.listWhere(
        "bookings",
        `stripeCheckoutSessionId=eq.${encodeURIComponent(opts.stripeSessionId)}`,
      )) as any[]
      booking = rows[0] || null
    }
    if (!booking && opts.bookingId) {
      booking = await repo.get("bookings", opts.bookingId)
    }
  } catch { /* read failure below */ }
  if (!booking?.id) return { ok: false, reason: "booking_not_found" }

  const totalCents = totalCentsOf(booking)
  const alreadyPaid = Number(booking.paidCents || 0)
  // The confirmation threshold is the BOOKING'S TENANT'S booking-rule
  // deposit (0 when the tenant charges none — any real payment then
  // confirms). Bookings stamped by tenant-site checkout carry their
  // tenant; legacy unstamped bookings are the home tenant's.
  // NO catch: a failed deposit-rule read throws out of this function
  // on purpose. Swallowing it into 0 would drop the confirmation
  // threshold to $0 and confirm the booking on any payment — a
  // silent money error. The caller (webhook / confirm route) fails
  // loudly and the payment is retried instead.
  const bookingTenantId = String(booking.tenant_id || "") || TENANT_ID()
  const depositCents = await bookingDepositCents(bookingTenantId, totalCents)

  // Idempotency — a session that was already applied must not double-count.
  if (booking.stripePaymentIntentId && opts.paymentIntentId && booking.stripePaymentIntentId === opts.paymentIntentId) {
    return { ok: true, booking, changed: false }
  }

  const newPaid = Math.min(totalCents > 0 ? totalCents : opts.amountCents, alreadyPaid + Math.max(0, opts.amountCents))
  if (newPaid <= alreadyPaid && String(booking.status || "").toUpperCase() === "CONFIRMED") {
    return { ok: true, booking, changed: false }
  }

  // Payments equal to or above the deposit confirm the slot.
  const confirms = opts.amountCents >= depositCents || newPaid >= depositCents
  const paymentStatus = totalCents > 0 && newPaid >= totalCents ? "PAID_IN_FULL" : "DEPOSIT_PAID"

  const patch: Record<string, any> = {
    paidCents: newPaid,
    paymentStatus,
    stripePaymentIntentId: opts.paymentIntentId || booking.stripePaymentIntentId || null,
    balanceDue: centsToDollars(Math.max(0, totalCents - newPaid)),
  }
  if (confirms && bookingSignal(booking) !== "cancelled") {
    patch.status = "CONFIRMED"
  }

  const updated = await repo.update("bookings", booking.id, patch)

  // Escrow registry — a paid booking deposit must land in commerce_deposits
  // so it shows in /admin/deposits. Idempotent per Stripe payment intent.
  // Best-effort: never breaks the booking flow.
  try {
    const { pgQuery, pgExec } = await import("@/lib/pg")
    const tid = bookingTenantId
    const pi = opts.paymentIntentId || null
    const dup = pi ? await pgQuery<{ id: string }>(
      `SELECT id FROM public.commerce_deposits WHERE tenant_id = $1
         AND notes IS NOT NULL AND notes LIKE '{%'
         AND (notes::jsonb ->> 'stripePaymentIntentId') = $2 LIMIT 1`,
      [tid, pi],
    ) : []
    if (!dup || dup.length === 0) {
      // Resolve the CRM customer so the deposits list can join it.
      let crmCustomerId: string | null = null
      try {
        const cm = await pgQuery<{ id: string }>(
          `SELECT id FROM public.crm_customers WHERE tenant_id = $1 AND email = $2 LIMIT 1`,
          [tid, booking.email || ""],
        )
        crmCustomerId = cm?.[0]?.id ?? null
      } catch { /* leave null */ }
      const depNum = `DEP-${Date.now().toString(36).toUpperCase()}`
      const notes = JSON.stringify({
        bookingId: booking.id,
        stripePaymentIntentId: pi,
        stripeSessionId: opts.stripeSessionId || null,
        service: booking.service || "Grooming",
        dogName: booking.dogName || null,
        source: "booking_webhook",
      })
      await pgExec(
        `INSERT INTO public.commerce_deposits
           (id, tenant_id, deposit_number, customer_id, amount, currency,
            collected_at, method, status, deposit_type, notes)
         VALUES (gen_random_uuid(), $1, $2, $3::uuid, $4, 'USD', now(), 'card', 'held', 'booking', $5)`,
        [tid, depNum, crmCustomerId, (opts.amountCents / 100).toFixed(2), notes],
      )
    }
    // M4: the same Stripe payment is a money fact in commerce_payments
    // too (DOCX §3.1: money = the payment). Tenant-correct (the booking's
    // tenant, never the home tenant) and idempotent on the payment
    // intent — a webhook + verifier race writes one row, not two. The
    // payment_number never collides with the manual PAY-<booking8>
    // convention the resume route rewrites.
    if (pi && opts.amountCents > 0) {
      const existing = await pgQuery<{ id: string }>(
        `SELECT id FROM public.commerce_payments WHERE tenant_id = $1
           AND (processor_transaction_id = $2 OR external_reference = $2) LIMIT 1`,
        [tid, pi],
      ).catch(() => [])
      if (!existing || existing.length === 0) {
        let methodId: string | null = null
        try {
          const m = await pgQuery<{ id: string }>(
            `SELECT id FROM public.commerce_payment_methods WHERE tenant_id = $1 AND active = true
              ORDER BY (code = 'stripe_card') DESC, id LIMIT 1`,
            [tid],
          )
          methodId = m?.[0]?.id ?? null
        } catch { /* leave null */ }
        if (methodId) {
          let payCustomerId: string | null = null
          try {
            const cm = await pgQuery<{ id: string }>(
              `SELECT id FROM public.crm_customers WHERE tenant_id = $1 AND email = $2 LIMIT 1`,
              [tid, booking.email || ""],
            )
            payCustomerId = cm?.[0]?.id ?? null
          } catch { /* leave null */ }
          const payNum = `PAY-S${Date.now().toString(36).toUpperCase()}`
          await pgExec(
            `INSERT INTO public.commerce_payments
               (id, tenant_id, payment_number, customer_id, payment_method_id, amount, currency, status,
                processor_transaction_id, external_reference, created_at)
             VALUES (gen_random_uuid(), $1, $2, $3::uuid, $4::uuid, $5, 'USD', 'succeeded', $6, $6, now())`,
            [tid, payNum, payCustomerId, methodId, (opts.amountCents / 100).toFixed(2), pi],
          ).catch(() => {})
        }
      }
    }
  } catch { /* non-fatal */ }

  // ------------------------------------------------------------------
  // Non-durable tail — OFF the response path (owner's offload ruling,
  // 2026-10-24). The durable core above stays synchronous: the
  // booking update and the commerce_deposits registry row are the
  // record. Everything below — the customer signal, the funnel event,
  // the confirmation email (the enterprise sender's serial round
  // trips), the CRM sync — is fire-and-improve work that used to
  // block the Stripe webhook AND the customer's status poll for its
  // full duration. It now runs deferred via lib/defer's deferWork
  // (after(), the framework's waitUntil surface): the response
  // returns when the payment is recorded, and the tail completes
  // behind it. Order inside the tail is preserved from the old
  // inline sequence, and every step keeps its own best-effort guard.
  // Outside a request scope, deferWork awaits the tail inline —
  // it is never dropped.
  // ------------------------------------------------------------------
  const tail = async () => {
  // The customer's real signal — they booked.
  await setCustomerSignal(booking.email, "ACTIVE").catch(() => {})

  // Bookings funnel (B.9.2) — this CONFIRMED transition is the funnel's
  // terminal event. It fires exactly once per booking: this function is
  // idempotent and the branch below only runs when the booking was not
  // already CONFIRMED. Best-effort — never blocks a payment.
  if (confirms && String(booking.status || "").toUpperCase() !== "CONFIRMED") {
    try {
      const { recordFunnelEvent } = await import("@/lib/crm/funnel")
      await recordFunnelEvent({
        eventType: "booking_completed",
        customerEmail: booking.email || null,
        source: "booking_payment",
        metadata: { bookingId: booking.id, paymentStatus },
      })
    } catch { /* non-fatal */ }
  }

  // The confirmation email — fires once, on the transition to confirmed.
  //  Branded design-system frame + .ics calendar attachment + the salon's
  //  internal notification, all from the one enterprise sender.
  if (confirms && String(booking.status || "").toUpperCase() !== "CONFIRMED") {
    try {
      const items = Array.isArray(parseItems(booking.itemsJson)) ? parseItems(booking.itemsJson) : []
      const itemLines = items.length
        ? items.map((l: any) => `${l.name}${l.qty > 1 ? ` ×${l.qty}` : ""} — ${centsToDollars(Number(l.lineCents) || 0)}`)
        : [`${booking.service || "Grooming"} — ${booking.servicePrice || ""}`]
      if (booking.email) {
        // The send itself is unchanged — same function, same arguments.
        // It runs inside the deferred tail (below), so sendEmail's ~6
        // serial round trips (provider settings, template resolve,
        // audit create, Resend send, status update, communications
        // row) no longer sit on the webhook's 200 or the status poll's
        // response; a failure here was already only logged, never fatal.
        await sendBookingConfirmation({
          customerId: booking.customerId || undefined,
          ownerName: booking.ownerName || "there",
          dogName: booking.dogName,
          service: booking.service || "Grooming",
          size: booking.size,
          date: booking.date,
          time: booking.time,
          email: booking.email,
          phone: booking.phone || "",
          notes: booking.notes || "",
          bookingId: booking.id,
          // Full intake on the salon's copy (owner direction).
          breed: booking.breed || null,
          weightLbs: booking.weightLbs ?? null,
          birthDate: booking.birthDate || null,
          itemLines,
          promoCode: booking.promoCode || null,
          pointsRedeemed: Number(booking.pointsRedeemed || 0) > 0 ? Number(booking.pointsRedeemed) : null,
          total: totalCents > 0 ? centsToDollars(totalCents) : booking.servicePrice || "",
          payment: {
            items: itemLines,
            total: totalCents > 0 ? centsToDollars(totalCents) : booking.servicePrice || "",
            paid: centsToDollars(opts.amountCents),
            balance: centsToDollars(Math.max(0, totalCents - newPaid)),
            // Deposit acknowledgment: when this payment IS the booking
            // deposit (the commerce_deposits row written above carries
            // exactly this amount), the confirmation names it as the
            // deposit and what it applies to — never a placeholder.
            ...(paymentStatus === "DEPOSIT_PAID" && opts.amountCents > 0
              ? { deposit: centsToDollars(opts.amountCents) }
              : {}),
          },
        })
      }
    } catch (e: any) { console.error("[applyBookingPayment] confirmation email failed:", e.message) }
  }

  // CRM registry — best-effort.
  try { if (updated) await syncCrmAppointment(updated) } catch { /* non-fatal */ }
  }
  // One deferral layer for the whole tail, through the shared helper
  // (lib/defer): after() when a request scope exists, inline await
  // when it doesn't — the tail is never dropped either way.
  await deferWork(tail)

  return { ok: true, booking: updated || booking, changed: true }
}

function parseItems(json: any): any[] {
  if (!json) return []
  try { const v = JSON.parse(json); return Array.isArray(v) ? v : [] } catch { return [] }
}

// Retrieve a live Stripe session and apply its payment status to a booking —
// the authoritative re-read used by /api/bookings/status (real-time truth
// even when the webhook is late or missing).
export async function verifyAndApplyStripePayment(booking: any): Promise<{ booking: any; stripeSession: Stripe.Checkout.Session | null }> {
  if (!process.env.STRIPE_SECRET_KEY || !booking?.stripeCheckoutSessionId) return { booking, stripeSession: null }
  let session: Stripe.Checkout.Session | null = null
  try {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
    session = await stripe.checkout.sessions.retrieve(booking.stripeCheckoutSessionId)
  } catch (e: any) {
    console.error("[verifyStripePayment] retrieve failed:", e?.message)
    return { booking, stripeSession: null }
  }
  if (session?.payment_status === "paid") {
    const res = await applyBookingPayment({
      bookingId: booking.id,
      stripeSessionId: session.id,
      amountCents: Number(session.amount_total || 0),
      paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null),
      sessionId: session.id,
    })
    return { booking: res.ok ? res.booking : booking, stripeSession: session }
  }
  return { booking, stripeSession: session }
}
