import { repo, ilikeLiteral } from "@/lib/repo"

// ---------------------------------------------------------------------------
// Booking status model — the REAL SIGNALS.
//
// A booking's lifecycle, as the business actually experiences it:
//
//   PENDING_PAYMENT  customer reached checkout, Stripe session pending
//   CONFIRMED        paid (deposit or full) → the slot is booked
//     └ paymentStatus DEPOSIT_PAID → balance remains
//     └ paymentStatus PAID_IN_FULL → nothing owed
//   ABANDONED        started checkout and never paid (lazily flipped after
//                    the Stripe session's useful life — a real marketing
//                    signal, not a guess: we KNOW they wanted the slot)
//   CANCELLED        cancelled by the customer or the salon
//   COMPLETED        the appointment happened (salon marks it)
//
// The customer record carries a parallel signal (customers.customerStatus):
//   PENDING  → started a booking, hasn't paid
//   ACTIVE   → has a booked (confirmed) appointment
//   ABANDONED→ only ever abandoned (never converted)
// Every transition below keeps the two in lockstep, lazily and idempotently.
// ---------------------------------------------------------------------------

export type BookingSignal =
  | "pending"
  | "booked"
  | "paid"
  | "abandoned"
  | "cancelled"
  | "completed"

export type CustomerSignal = "PENDING" | "ACTIVE" | "ABANDONED"

// Stripe Checkout Sessions live 24 hours by default — a PENDING_PAYMENT
// booking whose session can no longer complete is a true abandon.
const ABANDON_AFTER_MS = 24 * 60 * 60 * 1000

export function bookingSignal(b: any): BookingSignal {
  const status = String(b.status || "").toUpperCase()
  if (status === "CANCELLED" || status === "CANCELED") return "cancelled"
  if (status === "COMPLETED") return "completed"
  if (status === "ABANDONED" || status === "EXPIRED") return "abandoned"
  // M4: the bookings view now also emits the commitment vocabulary for
  // rows the salon moved (checked_in / in_service / ready / no_show).
  // A no-show reads as cancelled with a "No-show" label (see signalLabel);
  // every live (non-terminal) commitment state reads as booked, and a
  // fully-paid one as paid, exactly as CONFIRMED did before.
  const pay = String(b.paymentStatus || "").toUpperCase()
  if (pay === "PAID_IN_FULL") return "paid"
  if (status === "CONFIRMED" || status === "SCHEDULED" || status === "HELD"
    || status === "ASSIGNED" || status === "CHECKED_IN" || status === "IN_SERVICE"
    || status === "READY" || status === "READY_FOR_PICKUP") {
    return "booked"
  }
  if (status === "NO_SHOW") return "cancelled"
  // PENDING_PAYMENT / PAYMENT_PENDING / precheck / draft and anything
  // unknown reads as pending
  return "pending"
}

// M1 display-path only (DOCX §7.8): a booking the salon has marked ready
// for pickup renders as ready for the booker. The signal itself is
// untouched — no stored status changes and no CHECK changes (adding ready
// to a CHECK is M4, §7.5). The raw value is checked here so every surface
// rendering signalLabel shows ready together, in the same change.
export function signalLabel(s: BookingSignal, rawStatus?: any): string {
  const raw = String(rawStatus || "").toUpperCase()
  if (raw === "READY_FOR_PICKUP" || raw === "READY") return "Ready for pickup"
  // M4: commitment states the view now emits get their own label even
  // though their signal stays "booked" (checked in / in service) or
  // "cancelled" (no-show), so every audience labels the same row alike.
  if (raw === "NO_SHOW") return "No-show"
  if (raw === "CHECKED_IN") return "Checked in"
  if (raw === "IN_SERVICE") return "In progress"
  switch (s) {
    case "pending": return "Pending payment"
    case "booked": return "Booked"
    case "paid": return "Paid in full"
    case "abandoned": return "Abandoned"
    case "cancelled": return "Cancelled"
    case "completed": return "Completed"
  }
}

// Does this booking still owe money? (pending → everything; booked/deposit →
// the balance; paid/cancelled → nothing). Legacy rows without totalCents
// fall back to their servicePrice + deposit facts.
export function amountDueCents(b: any): number {
  const signal = bookingSignal(b)
  const total = totalCentsOf(b)
  const paid = Number(b.paidCents || 0)
  if (total <= 0) return 0
  if (signal === "pending") return total
  if (signal === "booked") return Math.max(0, total - paid)
  return 0
}

// The booking's real total in cents — the new flow's totalCents, or the
// legacy servicePrice (+ never more than the deposit paid on it).
export function totalCentsOf(b: any): number {
  const total = Number(b.totalCents || 0)
  if (total > 0) return total
  // Legacy row: parse "$95" and treat the old $25 deposit world honestly.
  const legacy = parseFloat(String(b.servicePrice || "").replace(/[^0-9.]/g, ""))
  if (Number.isFinite(legacy) && legacy > 0) return Math.round(legacy * 100)
  return 0
}

// ---------------------------------------------------------------------------
// Lazy abandonment — flip stale PENDING_PAYMENT bookings to ABANDONED.
// Called on read (portal lists, status checks). Idempotent, best-effort,
// never throws into the caller's response.
// ---------------------------------------------------------------------------
export async function abandonStaleBookings(): Promise<number> {
  try {
    // Scoped read (perf root-cause fix, 2026-10-24): only PENDING_PAYMENT
    // rows can be stale — the full-table list this replaced ran on every
    // status poll and portal list read. The createdAt cutoff below still
    // applies in memory; the candidate set is now the pending rows only.
    const bookings = (await repo.listWhere("bookings", "status=eq.PENDING_PAYMENT")) as any[]
    const cutoff = Date.now() - ABANDON_AFTER_MS
    const stale = bookings.filter((b) => {
      if (String(b.status || "").toUpperCase() !== "PENDING_PAYMENT") return false
      const created = Date.parse(b.createdAt || "") || 0
      return created > 0 && created < cutoff
    })
    let flipped = 0
    for (const b of stale) {
      // The deposit lifecycle fork (Sunny ruling, 2026-10-13) starts
      // here — an abandoned booking must never fall between the two:
      //
      // PAID fork: a stale PENDING_PAYMENT booking may already be PAID
      // at Stripe (webhook lost, customer never returned to the status
      // page). Ask Stripe BEFORE calling it abandoned — the applier
      // confirms the booking and writes its commerce_deposits row, so
      // the deposit exists and resolves through the deposit machinery.
      let current: any = b
      if (b.stripeCheckoutSessionId) {
        try {
          const { verifyAndApplyStripePayment } = await import("@/lib/booking/payments")
          const verified = await verifyAndApplyStripePayment(b)
          if (verified?.booking) current = verified.booking
        } catch { /* keep the local row — abandonment proceeds as before */ }
      }
      if (String(current?.status || "").toUpperCase() !== "PENDING_PAYMENT") continue

      await repo
        .update("bookings", b.id, { status: "ABANDONED", abandonedAt: new Date().toISOString() })
        .catch(() => {})
      await setCustomerSignal(b.email, "ABANDONED").catch(() => {})
      flipped++

      // UNPAID fork: no money to resolve — capture the person. The
      // details move into the CRM as a lead (deduped on email) on the
      // soft follow-up track.
      try {
        const { captureAbandonedBookingLead } = await import("@/lib/crm/abandoned-leads")
        await captureAbandonedBookingLead({ booking: current })
      } catch { /* best-effort, like everything in this sweep */ }
    }
    return flipped
  } catch {
    return 0
  }
}

// ---------------------------------------------------------------------------
// Customer signal sync — the customer's row reflects their booking reality.
// ACTIVE (booked) beats PENDING beats ABANDONED; the salon may also set
// statuses manually, so we never downgrade an ACTIVE customer back to
// PENDING (they're a client — they've booked before).
// ---------------------------------------------------------------------------
export async function setCustomerSignal(email: string | null | undefined, signal: CustomerSignal): Promise<void> {
  if (!email) return
  try {
    // Scoped read (perf root-cause fix, 2026-10-24): one customer's row by
    // email, not the whole customers table — this runs inside the payment
    // confirmation chain. The in-memory find stays as the final arbiter.
    const rows = (await repo.listWhere("customers", `email=ilike.${ilikeLiteral(email)}`)) as any[]
    const customer = rows.find((c) => String(c.email || "").toLowerCase() === String(email).toLowerCase())
    if (!customer) return
    const current = String(customer.customerStatus || "").toUpperCase()
    if (signal === "PENDING" && (current === "ACTIVE" || current === "PENDING")) return
    if (signal === "ABANDONED" && current === "ACTIVE") return
    await repo.update("customers", customer.id, { customerStatus: signal }).catch(() => {})
  } catch { /* best-effort by design */ }
}

// The signal a customer's ROW should show given their whole booking history —
// used after cancellations/completions to recompute the honest state.
export async function recomputeCustomerSignal(email: string | null | undefined): Promise<void> {
  if (!email) return
  try {
    // Scoped read (perf root-cause fix, 2026-10-24): this customer's
    // bookings by email, not the whole table.
    const bookings = (await repo.listWhere("bookings", `email=ilike.${ilikeLiteral(email)}`)) as any[]
    const mine = bookings.filter(
      (b) => String(b.email || "").toLowerCase() === String(email).toLowerCase(),
    )
    const now = Date.now()
    const upcomingConfirmed = mine.find((b) => {
      const s = bookingSignal(b)
      return (s === "booked" || s === "paid") && Date.parse(`${b.date}T23:59:59`) >= now
    })
    if (upcomingConfirmed) return setCustomerSignal(email, "ACTIVE")
    const everBooked = mine.find((b) => ["booked", "paid", "completed", "cancelled"].includes(bookingSignal(b)))
    if (everBooked) return setCustomerSignal(email, "ACTIVE")
    const anyPending = mine.find((b) => bookingSignal(b) === "pending")
    if (anyPending) return setCustomerSignal(email, "PENDING")
    const anyAbandoned = mine.find((b) => bookingSignal(b) === "abandoned")
    if (anyAbandoned) return setCustomerSignal(email, "ABANDONED")
  } catch { /* best-effort */ }
}
