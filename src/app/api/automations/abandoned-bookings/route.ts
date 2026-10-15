import { NextRequest, NextResponse } from "next/server"
import { repo } from "@/lib/repo"
import { pgQuery } from "@/lib/pg"
import { sendAbandonedBooking } from "@/lib/email"
import { SITE_URL } from "@/lib/site-url"
import { bookingDepositCents } from "@/lib/crm/booking-fees"
import { TENANT_ID } from "@/lib/crm/enterprise"

// ---------------------------------------------------------------------------
// GET /api/automations/abandoned-bookings
//
// ABANDONED-BOOKING RECOVERY: for every PENDING_PAYMENT booking older than 4
// hours that has NOT already received a recovery email, send exactly ONE
// branded "Finish your booking" email (src/lib/email/templates) with a
// resume link. The wizard's ?resume=<id> support reopens the SAME booking
// row with a fresh Stripe session — the customer never re-types anything.
//
// TRIGGERS:
//   - Vercel Cron (vercel.json) — daily 13:00 UTC (8:00 AM CST), sends
//     Authorization: Bearer $CRON_SECRET when that env var is set in Vercel.
//   - Manual: /api/automations/abandoned-bookings?secret=$CRON_SECRET
//
// Idempotent by construction: email_messages (template=abandoned_booking,
// relatedBookingId) is the ledger — one recovery email per booking, ever.
// ---------------------------------------------------------------------------

const MIN_AGE_HOURS = 4
const MAX_AGE_DAYS = 7

export async function GET(req: NextRequest) {
  // ---- Auth: Vercel Cron bearer or ?secret= (when CRON_SECRET is set) ----
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const auth = req.headers.get("authorization") || ""
    const querySecret = new URL(req.url).searchParams.get("secret") || ""
    const authorized = auth === `Bearer ${cronSecret}` || querySecret === cronSecret
    if (!authorized) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  }

  try {
    const [bookings, emailMessages] = await Promise.all([
      repo.list("bookings").catch(() => [] as any[]),
      repo.list("email_messages").catch(() => [] as any[]),
    ])

    const sentAlready = new Set(
      (emailMessages as any[])
        .filter((em) => em?.template === "abandoned_booking" && em?.relatedBookingId)
        .map((em) => String(em.relatedBookingId)),
    )

    const now = Date.now()
    const candidates = (bookings as any[])
      .filter((b) => {
        // The live booking status string is "PENDING_PAYMENT" — this
        // filter previously read "PAYMENT_PENDING" (transposed), so
        // the recovery email matched nothing and never sent.
        if (String(b?.status || "").toUpperCase() !== "PENDING_PAYMENT") return false
        if (String(b?.paymentStatus || "") === "PAID") return false
        const email = String(b?.email || "").trim()
        if (!email) return false
        const created = new Date(b?.createdAt || 0).getTime()
        if (!created) return false
        if (now - created < MIN_AGE_HOURS * 3600_000) return false // too fresh
        if (now - created > MAX_AGE_DAYS * 86_400_000) return false // too old
        if (sentAlready.has(String(b.id))) return false
        return true
      })
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
      .slice(0, 50)

    let sent = 0
    let optedOut = 0
    const failures: string[] = []

    for (const b of candidates) {
      // The soft-track gate (Sunny ruling): occasional, gentle touches
      // — and a customer who opted out receives NOTHING, full stop.
      // This email concerns the customer's own started booking (a
      // service email), so it reads the CRM record's transactional
      // flag: explicitly false = opted out = skip. (The abandoned-
      // booking lead itself is captured by captureAbandonedBookingLead
      // when the booking flips to ABANDONED; preferences live on that
      // record and are honored here and by every campaign send path.)
      const crm = await pgQuery<{ transactional_email_opt_in: boolean | null }>(
        `SELECT transactional_email_opt_in FROM public.crm_customers
          WHERE tenant_id = $1 AND lower(email) = $2
          ORDER BY created_at ASC LIMIT 1`,
        [TENANT_ID(), String(b.email || "").trim().toLowerCase()],
      ).catch(() => [] as { transactional_email_opt_in: boolean | null }[])
      if (crm.length > 0 && crm[0].transactional_email_opt_in === false) { optedOut++; continue }

      // Name the deposit the TENANT'S rule actually charges — the
      // template never invents an amount.
      const totalCents = Number(b.totalCents ?? b.total ?? 0) || 0
      const depCents = await bookingDepositCents(TENANT_ID(), totalCents).catch(() => 0)
      const depositLabel = depCents > 0 ? `$${(depCents / 100).toFixed(2)} deposit` : null

      const resumeUrl = `${SITE_URL}/book/appointment?resume=${b.id}`
      const result = await sendAbandonedBooking({
        email: String(b.email),
        ownerName: String(b.ownerName || ""),
        dogName: b.dogName ? String(b.dogName) : null,
        service: String(b.service || ""),
        date: String(b.date || ""),
        time: String(b.time || ""),
        resumeUrl,
        bookingId: String(b.id),
        depositLabel,
        // The recovery email invites the pre check-in alongside the
        // checkout — unless this booking's questionnaire is already
        // done, in which case only the checkout is invited.
        preCheckInComplete: !!b.questionnaireJson,
      })
      if (result.ok) sent++
      else failures.push(`${b.id}: ${result.error || "send failed"}`)
    }

    return NextResponse.json({
      checked: candidates.length,
      sent,
      optedOut,
      skipped: (bookings as any[]).length ? undefined : 0,
      ...(failures.length ? { failures } : {}),
    })
  } catch (e: any) {
    console.error("[automations/abandoned-bookings]", e)
    return NextResponse.json({ error: e?.message || "Automation failed" }, { status: 500 })
  }
}
