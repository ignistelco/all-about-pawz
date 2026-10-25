import { NextRequest, NextResponse } from "next/server"
import Stripe from "stripe"
import { withPgStrict } from "@/lib/crm/enterprise"
import { deferWork } from "@/lib/defer"
import { intakeAckFor, intakeModeFor } from "@/lib/stripe-webhook/core"
import { persistWebhookEvent, probeWebhookStore } from "@/lib/stripe-webhook/store"
import { processStripeWebhookQueue } from "@/lib/stripe-webhook/worker"
import {
  SYNC_DISPATCH,
  dispatchStripeEvent,
  getStripe,
  getSupabase,
} from "@/lib/stripe-webhook/handlers"
import type { PgExecutor } from "@/lib/events/envelope"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// POST /api/stripe/webhook — THIN INTAKE (contract step 7).
//
// Intake does exactly four things: read the raw body, verify the
// signature (unchanged from the audited handler — production rejects
// a missing signature/secret with 400), persist the event durably
// with provider-event-id dedup, and acknowledge. ALL business work
// moved to the background worker (src/lib/stripe-webhook/worker.ts),
// which finalizes through the same handlers this route used to run
// inline (src/lib/stripe-webhook/handlers.ts).
//
// Acknowledgement rules (addendum §4):
//   • duplicate delivery → 200 (deduped at persist; never re-processed)
//   • persisted          → 200, worker kicked via deferWork
//   • persistence FAILED → 500 — no success ack without durable
//     persistence; Stripe's retry is the recovery path.
//
// CUTOVER SWITCH: STRIPE_WEBHOOK_INTAKE=async|sync (see core.ts
// intakeModeFor). Unset = AUTO: async when the stripe_webhook_events
// table (migration record 20261194) is installed, the legacy
// synchronous dispatch otherwise — the sync path is the honest
// degradation until cutover, and the guarded transitions in the
// handlers make any overlap between the two paths safe.
// ============================================================================

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text()
    const stripe = getStripe()
    const supabase = getSupabase()

    if (!supabase) {
      return NextResponse.json({ processed: false, error: "Supabase not configured" })
    }

    // ---- Stripe signature verification (unchanged) ----
    let event: Stripe.Event
    const sig = request.headers.get("stripe-signature")
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET

    if (sig && webhookSecret && stripe) {
      try {
        event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret)
      } catch (err: any) {
        console.error("[stripe/webhook] signature verification failed:", err?.message)
        return NextResponse.json({ error: "Invalid signature" }, { status: 400 })
      }
    } else if (process.env.NODE_ENV === "production") {
      console.error("[stripe/webhook] missing signature or STRIPE_WEBHOOK_SECRET — rejecting")
      return NextResponse.json({ error: "Signature required" }, { status: 400 })
    } else {
      // Dev fallback — no secret configured, parse directly
      console.warn("[stripe/webhook] STRIPE_WEBHOOK_SECRET not set — skipping signature verification (dev only)")
      event = JSON.parse(rawBody)
    }

    // ---- Decide intake mode (the cutover switch) ----
    let storeAvailable = false
    try {
      storeAvailable = await withPgStrict((c) => probeWebhookStore(c as unknown as PgExecutor))
    } catch {
      storeAvailable = false
    }
    const mode = intakeModeFor({
      envOverride: process.env.STRIPE_WEBHOOK_INTAKE || null,
      storeAvailable,
    })

    if (mode === "async") {
      // ---- Durable persist with event-id dedup, then ack ----
      let persistFailed = false
      let inserted = false
      try {
        const res = await withPgStrict((c) =>
          persistWebhookEvent(c as unknown as PgExecutor, event, event),
        )
        inserted = res.inserted
      } catch (e: any) {
        persistFailed = true
        console.error("[stripe/webhook] event persistence failed — refusing ack:", e?.message)
      }
      const ack = intakeAckFor({ persistFailed, inserted })
      if (ack.status === 500) {
        // No durable persistence → NO success acknowledgement.
        return NextResponse.json({ error: "Event persistence failed" }, { status: 500 })
      }
      if (ack.duplicate) {
        return NextResponse.json({ received: true, duplicate: true, type: event.type })
      }
      // Kick the worker after the response; the every-minute cron is
      // the backstop if this invocation is cut short.
      await deferWork(async () => {
        const summary = await processStripeWebhookQueue()
        console.log("[stripe/webhook] intake worker pass:", JSON.stringify(summary))
      })
      return NextResponse.json({ received: true, type: event.type })
    }

    // ---- Synchronous fallback (pre-cutover / store unavailable) ----
    await dispatchStripeEvent(supabase, event, SYNC_DISPATCH)
    return NextResponse.json({ processed: true, type: event.type })
  } catch (err: any) {
    console.error("[stripe/webhook] error:", err?.message)
    return NextResponse.json({ error: err?.message || "Webhook failed" }, { status: 500 })
  }
}
