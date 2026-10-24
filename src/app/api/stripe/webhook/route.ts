import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import Stripe from "stripe"
import { revalidatePath } from "next/cache"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { syncTenantStripeAccountByStripeId } from "@/lib/stripe-connect"
import { fileDisputeTicket, noteDisputeClosed } from "@/lib/support/webhook-intake"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY

function getSupabase() {
  if (!supabaseUrl || !supabaseKey) return null
  return createClient(supabaseUrl, supabaseKey, { auth: { autoRefreshToken: false, persistSession: false } })
}

let _stripe: Stripe | null = null
function getStripe(): Stripe | null {
  if (!process.env.STRIPE_SECRET_KEY) return null
  if (!_stripe) _stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
  return _stripe
}

let _stripeCardMethodId: string | null | undefined = undefined
async function getStripeCardMethodId(supabase: any): Promise<string | null> {
  if (_stripeCardMethodId !== undefined) return _stripeCardMethodId
  try {
    const { data } = await supabase
      .from("commerce_payment_methods")
      .select("id")
      .eq("code", "stripe_card")
      .limit(1)
    _stripeCardMethodId = data?.[0]?.id || null
  } catch {
    _stripeCardMethodId = null
  }
  return _stripeCardMethodId ?? null
}

// ============================================================================
// mirrorToCommercePayments — keeps the admin Payments UI in sync.
//
// The Stripe webhook writes to payment_transactions (the unified ledger), but
// /admin/payments reads from commerce_payments. Without this mirror, ecommerce
// revenue is invisible in the admin panel. This writes a matching
// commerce_payments row for every Stripe payment.
//
// Idempotent on processor_transaction_id (= Stripe payment_intent id): if a
// row already exists for this payment intent, the mirror is a no-op.
// Best-effort: a mirror failure never blocks the webhook.
// ============================================================================
async function mirrorToCommercePayments(supabase: any, opts: {
  paymentIntentId: string | null | undefined,
  amount: number,
  currency?: string | null,
  customerId?: string | null,
  externalReference?: string | null,
  stripeSessionId?: string | null,
}) {
  const piId = opts.paymentIntentId
  if (!piId || !opts.amount || opts.amount <= 0) return
  try {
    // 1. Idempotency: already mirrored this payment intent?
    const { data: existing } = await supabase
      .from("commerce_payments")
      .select("id")
      .eq("processor_transaction_id", piId)
      .limit(1)
    if (existing && existing.length > 0) return

    // 2. The booking/shop flow pre-creates a PENDING row keyed by Stripe
    //    session id (external_reference). Promote it instead of duplicating.
    if (opts.stripeSessionId) {
      const { data: pending } = await supabase
        .from("commerce_payments")
        .select("id")
        .eq("external_reference", opts.stripeSessionId)
        .eq("status", "pending")
        .limit(1)
      if (pending && pending.length > 0) {
        await supabase
          .from("commerce_payments")
          .update({
            status: "succeeded",
            processor_transaction_id: piId,
            customer_id: opts.customerId || undefined,
          })
          .eq("id", pending[0].id)
        console.log(`[stripe/webhook] promoted pending commerce_payments ${pending[0].id} to succeeded: pi=${piId}`)
        return
      }
    }

    // 3. No pending row — insert a fresh one (ecommerce orders, subscriptions).
    const methodId = await getStripeCardMethodId(supabase)
    if (!methodId) {
      console.error("[stripe/webhook] mirror skipped: no stripe_card payment method found")
      return
    }

    const payNumber = `PAY-${Date.now().toString().slice(-10)}-${Math.random().toString(36).slice(2, 5)}`
    const { error } = await supabase.from("commerce_payments").insert({
      tenant_id: TENANT_ID(),
      payment_number: payNumber,
      sale_id: null, // no POS sale — this is an online Stripe payment
      customer_id: opts.customerId || null,
      payment_method_id: methodId,
      amount: opts.amount,
      tip_amount: 0,
      currency: (opts.currency || "USD").toUpperCase().slice(0, 3),
      status: "succeeded",
      processor_transaction_id: piId,
      external_reference: opts.externalReference || null,
    })
    if (error) throw error
    console.log(`[stripe/webhook] mirrored to commerce_payments: pi=${piId} amount=${opts.amount}`)
  } catch (e: any) {
    console.error("[stripe/webhook] commerce_payments mirror failed:", e?.message)
  }
}

// ============================================================================
// POST /api/stripe/webhook — the REAL-TIME HUB.
//
// The register is the center of the business. Every Stripe event flows through
// here and updates:
//   • payment_transactions (the unified ledger)
//   • commerce_orders (the shop fulfillment surface)
//   • commerce_sales (the POS sales record)
//   • acct_journal_entries (the accounting GL)
//   • crm_customers (the CRM profile — customer 360)
//   • erp_inventory_movements (stock decrement)
//   • commerce_fulfillment_events (order lifecycle)
//   • email_messages (receipt delivery via Resend)
//   • customer portal (revalidate /customer/orders + /customer/dashboard)
//   • admin panel (revalidate /admin/orders + /admin/dashboard)
//
// Events handled:
//   checkout.session.completed → shop order paid → ledger + inventory + CRM + receipt
//   payment_intent.succeeded → POS sale paid → ledger + CRM + receipt
//   charge.refunded → refund processed → reversal ledger entry + CRM note
//   invoice.paid → subscription invoice paid → ledger + CRM + subscription status
//   invoice.upcoming → subscription renewal reminder (backstop for the cron)
//   customer.updated → Stripe customer profile sync → CRM profile update
//
// Owner direction: every customer-facing money event ALSO notifies the
// salon inbox — shop orders, Bath Club signups, renewals, plan changes.
// ============================================================================

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text()
    const stripe = getStripe()
    const supabase = getSupabase()

    if (!supabase) {
      return NextResponse.json({ processed: false, error: "Supabase not configured" })
    }

    // ---- Stripe signature verification ----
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

    // ---- Route the event ----
    switch (event.type) {
      case "checkout.session.completed":
        await handleCheckoutCompleted(supabase, event)
        break
      case "payment_intent.succeeded":
        await handlePaymentIntentSucceeded(supabase, event)
        break
      case "charge.refunded":
        await handleChargeRefunded(supabase, event)
        break
      case "invoice.paid":
        await handleInvoicePaid(supabase, event)
        break
      case "invoice.upcoming":
        await handleInvoiceUpcoming(supabase, event)
        break
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await handleShippingClubSubscription(event)
        await handleLeashedTenantSubscription(event)
        break
      case "invoice.payment_failed":
        await handleLeashedTenantInvoiceFailed(event)
        break
      case "customer.updated":
        await handleCustomerUpdated(supabase, event)
        break
      case "account.updated":
        await handleAccountUpdated(supabase, event)
        break
      case "charge.dispute.created": {
        // Support Desk intake: a chargeback files a 'payments' ticket
        // into the same queue every user type lands in (best-effort,
        // deduped — see src/lib/support/webhook-intake.ts).
        await fileDisputeTicket(event.data.object as any, stripe)
        // Freeze the order's affiliate commission while the dispute is
        // open — it leaves payout eligibility until the dispute resolves.
        try {
          const dispute = event.data.object as Stripe.Dispute
          const piId =
            typeof dispute.payment_intent === "string"
              ? dispute.payment_intent
              : ((dispute.payment_intent as any)?.id ?? null)
          if (piId) {
            const { disputeAffiliateCommissionForPaymentIntent } = await import("@/lib/affiliate")
            const outcome = await disputeAffiliateCommissionForPaymentIntent(piId)
            console.log(`[stripe/webhook] affiliate dispute freeze: pi=${piId} applied=${outcome.applied}${outcome.applied ? ` action=${outcome.action}` : ` reason=${outcome.reason}`}`)
          }
        } catch (e: any) {
          console.error("[stripe/webhook] affiliate dispute freeze failed:", e?.message)
        }
        break
      }
      case "charge.dispute.closed": {
        await noteDisputeClosed(event.data.object as any)
        // A LOST dispute takes the order's affiliate commission with it;
        // a WON dispute returns a frozen commission to the approval queue.
        try {
          const dispute = event.data.object as Stripe.Dispute
          const piId =
            typeof dispute.payment_intent === "string"
              ? dispute.payment_intent
              : ((dispute.payment_intent as any)?.id ?? null)
          if (piId && (dispute.status === "lost" || dispute.status === "won")) {
            const { reverseAffiliateCommissionForPaymentIntent, restoreAffiliateCommissionForPaymentIntent } = await import("@/lib/affiliate")
            const outcome =
              dispute.status === "lost"
                ? await reverseAffiliateCommissionForPaymentIntent(piId)
                : await restoreAffiliateCommissionForPaymentIntent(piId)
            console.log(`[stripe/webhook] affiliate dispute outcome: pi=${piId} dispute=${dispute.status} applied=${outcome.applied}${outcome.applied ? ` action=${outcome.action}` : ` reason=${outcome.reason}`}`)
          }
        } catch (e: any) {
          console.error("[stripe/webhook] affiliate dispute outcome failed:", e?.message)
        }
        break
      }
      default:
        // Unhandled event — log but don't fail
        console.log(`[stripe/webhook] unhandled event type: ${event.type}`)
    }

    // ---- Revalidate all the surfaces that changed ----
    // The register touches everything — revalidate the customer portal,
    // the admin panel, and the storefront so the new state shows immediately.
    try {
      revalidatePath("/admin/orders")
      revalidatePath("/admin/dashboard")
      revalidatePath("/customer/orders")
      revalidatePath("/customer/appointments")
      revalidatePath("/customer/dashboard")
      revalidatePath("/shop")
    } catch {}

    return NextResponse.json({ processed: true, type: event.type })
  } catch (err: any) {
    console.error("[stripe/webhook] error:", err?.message)
    return NextResponse.json({ error: err?.message || "Webhook failed" }, { status: 500 })
  }
}

// ============================================================================
// Cart items for a paid shop order. Stripe metadata caps values at 500
// chars, so checkout metadata now carries the full cart JSON only when
// it fits (lib/checkout/cart-metadata) and a compact id+quantity form
// otherwise. Every consumer below needs the FULL lines (names +
// prices), and the full lines are always on the order itself
// (commerce_order_items, written before the Stripe object exists):
// parse metadata first, and when it doesn't carry full lines, load
// them from the order. A metadata parse failure must never take down
// fulfillment — it falls through to the order rows.
// ============================================================================
async function resolveCartItems(supabase: any, session: any, commerceOrderId: unknown): Promise<any[]> {
  const raw = session?.metadata?.cart_items
  let items: any[] = []
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) items = parsed
    } catch {
      items = []
    }
  } else if (Array.isArray(raw)) {
    items = raw
  }
  const carriesFullLines =
    items.length > 0 &&
    items.every((i) => i && typeof i.name === "string" && i.name.length > 0 && i.unitPrice != null)
  if (carriesFullLines) return items
  if (commerceOrderId) {
    try {
      const { data } = await supabase
        .from("commerce_order_items")
        .select("product_id, name, quantity, unit_price")
        .eq("order_id", String(commerceOrderId))
      if (Array.isArray(data) && data.length > 0) {
        return data.map((r: any) => ({
          productId: r.product_id,
          name: r.name,
          quantity: r.quantity,
          unitPrice: r.unit_price,
        }))
      }
    } catch {}
  }
  return items
}

// ============================================================================
// checkout.session.completed — shop order paid
// Updates: payment_transactions + commerce_orders + inventory + CRM + receipt
// ============================================================================
async function handleCheckoutCompleted(supabase: any, event: Stripe.Event) {
  const session = event.data?.object as Stripe.Checkout.Session
  const sourceFlow = session?.metadata?.flow_type
  const stripeMetaType = session?.metadata?.type
  const commerceOrderId = session?.metadata?.commerceOrderId
  const customerEmail = session?.customer_details?.email
  const amountTotal = session?.amount_total ? session.amount_total / 100 : 0

  console.log(`[stripe/webhook] checkout.session.completed: flow=${sourceFlow} type=${stripeMetaType} email=${customerEmail} amount=$${amountTotal}`)

  // ---- GIFT CARD PURCHASES ----
  // Failures throw so Stripe retries; issuance is idempotent per session id.
  if (stripeMetaType === "gift_card") {
    const { issueGiftCardFromSession } = await import("@/lib/gift-cards")
    const issued = await issueGiftCardFromSession(session as any)
    console.log(`[stripe/webhook] gift card ${issued ? (issued.created ? "issued" : "already issued") : "rejected"}: ${session?.id}`)
    return
  }

  // ---- TELEMEDICINE CONSULT CHECKOUT (BL-2, §8.1) ----
  // metadata.type telemedicine_consult_checkout: the live destination
  // charge for a consult settled. Apply the succeeded outcome to the
  // consultation_payments record through billing.ts's transition
  // machine (actor "system") — this is the report that makes §14.6
  // earnings, §17.1's split, and §17.3's payout scheduling real.
  // Best-effort like the other non-shop legs: a failure logs and the
  // desk can record the same state; the money fact is Stripe's.
  if (stripeMetaType === "telemedicine_consult_checkout") {
    try {
      const { applyConsultCheckoutCompleted } = await import(
        "@/lib/telemedicine/charge-execution"
      )
      const outcome = await withPg((client) =>
        applyConsultCheckoutCompleted(client, getStripe(), session),
      )
      console.log(
        `[stripe/webhook] telemed consult checkout: session=${session?.id} applied=${outcome.applied}${outcome.reason ? ` reason=${outcome.reason}` : ""}`,
      )
    } catch (e: any) {
      console.error("[stripe/webhook] telemed consult checkout failed:", e?.message)
    }
    return
  }

  // ---- FREE SHIPPING CLUB (subscription mode) ----
  if (stripeMetaType === "shipping_club") {
    try {
      const { pgQuery } = await import("@/lib/pg")
      const subId = typeof session?.subscription === "string" ? session.subscription : (session?.subscription as any)?.id ?? null
      const custId = typeof session?.customer === "string" ? session.customer : (session?.customer as any)?.id ?? null
      await pgQuery(
        `UPDATE shipping_memberships SET stripe_subscription_id = $2, stripe_customer_id = $3, status = 'active', updated_at = now()
          WHERE stripe_checkout_session_id = $1`,
        [session?.id, subId, custId],
      )
      console.log(`[stripe/webhook] shipping club activated: ${session?.id}`)
    } catch (e: any) {
      console.error("[stripe/webhook] shipping club activation failed:", e?.message)
    }
    return
  }

  // ---- BATH CLUB SIGNUPS (subscription mode) ----
  // metadata.type bath_club_signup: activate the PENDING membership and
  // post the subscription_purchased perk points (idempotent — the status
  // verifier may race us; both paths are safe). The member gets the
  // "Membership active" email; the salon gets its signup alert (owner
  // direction: every subscription event lands in the inbox).
  if (stripeMetaType === "bath_club_signup") {
    try {
      const { membershipByStripeIds, activateMembership } = await import("@/lib/subscriptions")
      const { earnForEmail } = await import("@/lib/perks")
      const membership = await membershipByStripeIds({ sessionId: session?.id })
      if (membership) {
        const stripeSubscriptionId =
          typeof session?.subscription === "string" ? session.subscription : (session?.subscription as any)?.id ?? undefined
        await activateMembership(membership.id, { stripeSubscriptionId })
        if (customerEmail) {
          await earnForEmail({
            email: customerEmail,
            event: "subscription_purchased",
            amountCents: Number(session?.amount_total || 0),
            sourceId: `membership-${membership.id}`,
            note: `${membership.planName} — ${membership.billingInterval}`,
          })
        }
        console.log(`[stripe/webhook] bath club activated: ${membership.id}`)

        // ---- Emails: member welcome + salon signup alert ----
        try {
          const { sendMembershipActive, sendSubscriptionAlert } = await import("@/lib/email")
          const memberName = await customerNameFor(supabase, customerEmail)
          const priceStr = session?.amount_total != null ? `$${(session.amount_total / 100).toFixed(2)}` : undefined
          const periodEnd = membership.currentPeriodEnd
            ? new Date(membership.currentPeriodEnd).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
            : undefined
          if (customerEmail) {
            await sendMembershipActive({
              to: customerEmail,
              customerId: (membership as any).customerId || undefined,
              firstName: memberName || "there",
              planName: membership.planName,
              perks: [
                { title: "Member pricing on every groom", body: "Reduced Bath Club rates apply automatically at checkout — nothing to remember, nothing to mention." },
                { title: `Up to ${membership.visitsIncluded} baths a month`, body: "Appointments required — book your slots from the portal any time." },
                { title: "Perks points on every renewal", body: "Your membership earns Perks points automatically, redeemable toward future grooms." },
              ],
              renewal: periodEnd,
            })
          }
          await sendSubscriptionAlert({
            event: "signup",
            memberName: memberName || customerEmail || "New member",
            email: customerEmail || "",
            dogName: membership.dogName || undefined,
            planName: membership.planName,
            billingInterval: membership.billingInterval,
            price: priceStr,
            periodEnd,
            promoCode: session?.metadata?.promoCode || undefined,
          })
        } catch (e: any) {
          console.error("[stripe/webhook] bath club emails failed:", e?.message)
        }
      }
    } catch (e: any) {
      console.error("[stripe/webhook] bath club activation failed:", e?.message)
    }
    return // subscription signups have no shop/booked branches below
  }

  // ---- BOOKING PAYMENTS (deposit or full) ----
  // The grooming booking flows: metadata.type booking_payment (new 5-step
  // flow, FULL or DEPOSIT) and booking_deposit (legacy $25 flow). The single
  // idempotent applier flips the booking to CONFIRMED, sets paid/balance,
  // syncs the customer signal, and sends the confirmation email.
  if (stripeMetaType === "booking_payment" || stripeMetaType === "booking_deposit") {
    try {
      const { applyBookingPayment } = await import("@/lib/booking/payments")
      const res = await applyBookingPayment({
        bookingId: session?.metadata?.bookingId || null,
        stripeSessionId: session?.id,
        amountCents: Number(session?.amount_total || 0),
        paymentIntentId: typeof session?.payment_intent === "string" ? session.payment_intent : (session.payment_intent as any)?.id ?? null,
        sessionId: session?.id || "",
      })
      console.log(`[stripe/webhook] booking payment applied: ok=${res.ok} changed=${res.ok && res.changed}`)
    } catch (e: any) {
      console.error("[stripe/webhook] booking payment apply failed:", e?.message)
    }
    // Booking payments continue into the shared ledger below (the unified
    // payment_transactions row), then skip the shop-only branches.
  }

  // ---- COUNTER CARD PAYMENTS (POS register / Process Payment modal) ----
  // Checkout sessions created by src/lib/card-payments.ts carry
  // metadata.type='card_payment' + pending_charge_id. The pending charge
  // finalizes through the SAME code as a counter-paid sale (completePosSale
  // for register sales; the take_payment-shaped insert for manual payments)
  // — then we return BEFORE the shop branches and the generic GL posting,
  // which would double-post the revenue completePosSale already booked.
  // A 'skipped' finalize (staff cancelled the pending charge) falls through
  // to the generic handling below so the money stays visible for refund /
  // reconcile. A finalize ERROR throws → 500 → Stripe retries (claim-safe).
  if (stripeMetaType === "card_payment" && session?.metadata?.pending_charge_id) {
    const pendingChargeId = String(session.metadata.pending_charge_id)
    const piId = typeof session?.payment_intent === "string"
      ? session.payment_intent
      : (session?.payment_intent as any)?.id ?? null
    let handled = false
    if (piId && session?.amount_total) {
      const { finalizePendingCharge } = await import("@/lib/card-payments")
      const fin = await finalizePendingCharge(pendingChargeId, {
        paymentIntentId: piId,
        amountCents: Number(session.amount_total),
      })
      handled = fin.status !== "skipped"
      console.log(`[stripe/webhook] counter card payment (link): pending=${pendingChargeId} finalize=${fin.status} sale=${fin.saleId || ""} payment=${fin.paymentId || ""}`)
    }
    if (handled) {
      try {
        await supabase.from("payment_transactions").upsert({
          provider: "stripe",
          provider_transaction_id: piId,
          transaction_type: "payment",
          status: "completed",
          amount: amountTotal,
          currency: (session?.currency || "usd").toUpperCase(),
          customer_id: session?.metadata?.customer_id || null,
          order_id: null,
          metadata: {
            stripe_session_id: session?.id,
            type: "card_payment",
            pending_charge_id: pendingChargeId,
            customer_email: customerEmail,
          },
          processed_at: new Date().toISOString(),
          tenant_id: TENANT_ID(),
        }, { onConflict: "provider_transaction_id" })
      } catch (e: any) {
        console.error("[stripe/webhook] counter card payment ledger write failed:", e?.message)
      }
      return
    }
  }

  // 1. Write to the unified payment ledger
  try {
    await supabase.from("payment_transactions").upsert({
      provider: "stripe",
      provider_transaction_id: session?.payment_intent,
      transaction_type: "payment",
      status: "completed",
      amount: amountTotal,
      currency: (session?.currency || "usd").toUpperCase(),
      customer_id: session?.metadata?.customer_id || null,
      order_id: commerceOrderId || session?.metadata?.order_id || null,
      metadata: {
        stripe_session_id: session?.id,
        flow_type: sourceFlow,
        type: stripeMetaType,
        booking_id: session?.metadata?.bookingId || null,
        cart_items: session?.metadata?.cart_items,
        customer_email: customerEmail,
      },
      processed_at: new Date().toISOString(),
      tenant_id: TENANT_ID(),
    }, { onConflict: "provider_transaction_id" })
  } catch (e: any) {
    console.error("[stripe/webhook] ledger write failed:", e?.message)
  }

  // Mirror into commerce_payments so the admin Payments UI sees this revenue.
  // Pass the Stripe session id so a pre-created PENDING row gets promoted
  // instead of duplicated.
  await mirrorToCommercePayments(supabase, {
    paymentIntentId: session?.payment_intent as string | null,
    amount: amountTotal,
    currency: session?.currency,
    customerId: (session?.metadata?.customer_id as string) || null,
    stripeSessionId: (session?.id as string) || null,
    externalReference:
      (commerceOrderId as string) ||
      (session?.metadata?.bookingId as string) ||
      (session?.id as string) ||
      null,
  })

  // Shop-only flows from here down — booking payments are done.
  const isShop = sourceFlow === "shop" && !!commerceOrderId
  if (isShop) {
    try {
      await supabase.from("commerce_orders").update({
        status: "confirmed",
        payment_status: "paid",
        stripe_payment_intent_id: session?.payment_intent,
        updated_at: new Date().toISOString(),
      }).eq("id", commerceOrderId)

      // 2a0. WALLET DETAILS — the buyer never re-types what a wallet
      //      already knows: when an express wallet (Apple Pay / Google
      //      Pay / PayPal / Link via Stripe) supplied the shipping
      //      details on the PaymentIntent and checkout never collected
      //      an address (PDP / quick-checkout orders carry none), write
      //      what the wallet returned onto the order BEFORE the
      //      supplier-order queue and the receipt read shipping_address
      //      below. An address checkout itself collected always wins —
      //      this fills only an empty one.
      try {
        const ship = (session as any)?.shipping_details
        if (ship?.address) {
          const { data: ordShip } = await supabase
            .from("commerce_orders")
            .select("shipping_address")
            .eq("id", commerceOrderId)
            .maybeSingle()
          if (!(ordShip as any)?.shipping_address) {
            await supabase
              .from("commerce_orders")
              .update({
                shipping_address: {
                  name: ship.name || null,
                  phone: ship.phone || null,
                  address: ship.address,
                },
                updated_at: new Date().toISOString(),
              })
              .eq("id", commerceOrderId)
          }
        }
      } catch (e: any) {
        console.error("[stripe/webhook] wallet shipping write failed:", e?.message)
      }

      // 2a. GIFT CARD TENDER — if the order recorded a gift card
      //     application at checkout, debit the card now that the order
      //     is paid. Idempotent (the lib flips the order's debited flag
      //     in the same transaction as the balance write), so webhook
      //     retries never debit twice. Failure-isolated like the other
      //     steps, but logged loudly — an undebited card is money.
      try {
        const { redeemGiftCardForOrder } = await import("@/lib/gift-cards")
        const gc = await redeemGiftCardForOrder(String(commerceOrderId))
        if (gc.debitedCents > 0) {
          console.log(`[stripe/webhook] gift card debited $${(gc.debitedCents / 100).toFixed(2)}: order=${commerceOrderId}`)
        }
      } catch (e: any) {
        console.error("[stripe/webhook] gift card debit failed:", e?.message)
      }

      // 2a2. AFFILIATE ATTRIBUTION (BL-4) — if checkout carried an
      //      affiliate code (the /r/[code] cookie, stamped into Stripe
      //      metadata by every shop checkout path), the paid order now
      //      writes its conversion + commission through the affiliate
      //      money spine. Idempotent per order (webhook retries can
      //      never double-write); failure-isolated like the other
      //      steps, but logged loudly — an unrecorded conversion is
      //      money an affiliate earned and cannot see.
      try {
        const affCode = session?.metadata?.affiliate_code
        if (affCode) {
          const { recordAffiliateConversionForOrder } = await import("@/lib/affiliate")
          const rec = await recordAffiliateConversionForOrder({
            orderId: String(commerceOrderId),
            amountCents: Math.round(amountTotal * 100),
            affiliateCode: affCode,
          })
          console.log(`[stripe/webhook] affiliate conversion: order=${commerceOrderId} recorded=${rec.recorded} reason=${rec.reason ?? "ok"} commission_cents=${rec.commissionCents ?? 0}`)
          // Self-repair: a conversion that predates the commission
          // writer (or whose commission insert ever failed) carries no
          // commission row, and the writer above treats the conversion
          // as a duplicate and returns. The backfill owes the affiliate
          // that commission at the current program rate — see
          // lib/affiliate.ts backfillAffiliateCommissionsForOrder.
          const { backfillAffiliateCommissionsForOrder } = await import("@/lib/affiliate")
          const bf = await backfillAffiliateCommissionsForOrder({ orderId: String(commerceOrderId) })
          if (bf.backfilled > 0) {
            console.log(`[stripe/webhook] affiliate commission backfilled: order=${commerceOrderId} count=${bf.backfilled}`)
          }
        }
      } catch (e: any) {
        console.error("[stripe/webhook] affiliate conversion failed:", e?.message)
      }

      // 2a-bis. UNIFIED LINES (§19.3) — an order that carried consult /
      //     prescription lines settles them now that it is paid: the
      //     consult charge is recorded (if the admin leg has not
      //     already) and transitioned to succeeded with this payment's
      //     intent through telemedicine/billing's own writers; the
      //     prescription is marked paid and routed to the pharmacy
      //     whose published quote was charged. Failure-isolated and
      //     idempotent (record is ON CONFLICT DO NOTHING; the
      //     transition only fires from 'pending').
      try {
        const { data: ordRow } = await supabase
          .from("commerce_orders")
          .select("metadata")
          .eq("id", commerceOrderId)
          .single()
        const unified = (ordRow?.metadata as any)?.unified_lines
        if (Array.isArray(unified) && unified.length) {
          const piId = typeof session?.payment_intent === "string" ? session.payment_intent : null
          await withPg(async (client) => {
            const { recordSessionCharge, getSessionCharge, transitionSessionCharge } = await import(
              "@/lib/telemedicine/billing"
            )
            const auditReq = new Request("https://allaboutpawz.com/api/stripe/webhook")
            for (const line of unified as any[]) {
              if (line?.kind === "consult" && typeof line.refId === "string") {
                await recordSessionCharge(client, TENANT_ID(), null, auditReq, line.refId).catch(() => null)
                const charge = await getSessionCharge(client, TENANT_ID(), line.refId).catch(() => null)
                if (charge && charge.status === "pending") {
                  await transitionSessionCharge(client, TENANT_ID(), null, auditReq, charge.id, "succeed", {
                    stripePaymentIntentId: piId,
                  }).catch((e: any) => console.error("[stripe/webhook] unified consult transition failed:", e?.message))
                }
              } else if (line?.kind === "prescription" && typeof line.refId === "string") {
                await client.query(
                  `UPDATE clinical.prescriptions
                      SET pharmacy_status = 'paid', pharmacy_order_id = $2,
                          pharmacy_partner = COALESCE($3, pharmacy_partner), updated_at = now()
                    WHERE id = $1::uuid`,
                  [line.refId, String(commerceOrderId), line.pharmacyName || null],
                )
              }
            }
          })
          console.log(`[stripe/webhook] unified lines settled: order=${commerceOrderId} lines=${unified.length}`)
        }
      } catch (e: any) {
        console.error("[stripe/webhook] unified line settlement failed:", e?.message)
      }

      // 2b. Seller attribution backfill (tree §5): converge any shop
      // order that reached payment without its seller stamp — created
      // before the writer existed, or by a path that missed it — in the
      // readers' exact shape (metadata.seller_id + seller_orders row).
      // Idempotent and failure-isolated: never blocks the webhook.
      //
      // Split orders first: children created at checkout flip to paid
      // WITH their parent (their fulfillment stays seller-managed),
      // and a mixed order the checkout-time split missed (or that
      // predates it) is split HERE, at paid time — its children are
      // born with the parent's just-set confirmed/paid state.
      try {
        const { attributeCommerceOrder } = await import("@/lib/sellers/attribution")
        const { splitCommerceOrderBySeller, markSplitChildrenPaid } = await import(
          "@/lib/sellers/order-split"
        )
        const cartItemsAttr = await resolveCartItems(supabase, session, commerceOrderId)
        await withPg(async (c) => {
          const q = async (sql: string, params: unknown[]) =>
            (await c.query(sql, params as any[])).rows as Record<string, unknown>[]
          await markSplitChildrenPaid(q, String(commerceOrderId))
          const splitOut = await splitCommerceOrderBySeller(q, {
            tenantId: TENANT_ID(),
            orderId: String(commerceOrderId),
            customerName: (session?.metadata?.customer_name as string) || null,
          })
          if (splitOut.split) return
          const attrOut = await attributeCommerceOrder(q, {
            tenantId: TENANT_ID(),
            orderId: String(commerceOrderId),
            productIds: (cartItemsAttr as any[]).map((ci) => String(ci?.productId || "")),
            customerName: (session?.metadata?.customer_name as string) || null,
          })
          if (!attrOut.attributed && attrOut.reason === "mixed") {
            console.error(
              "[stripe/webhook] order spans multiple sellers but could not be split (a line resolves to more than one seller); left unattributed:",
              commerceOrderId,
            )
          }
        })
      } catch (e: any) {
        console.error("[stripe/webhook] seller attribution failed:", e?.message)
      }

      // 2c. Destination-charge stamp backfill (BL-1): when the charge
      // that paid this order was a marketplace destination charge, the
      // order carries metadata.destination_charge — the stamp the
      // accrual engine reads to keep the order out of the
      // collect-then-transfer leg (its net already moved to the
      // seller's connected account at charge time). Checkout stamps it
      // when the session/intent is created; this is the repair path
      // for a stamp that didn't land, read back off the PaymentIntent
      // itself (payload-library metadata + transfer_data). Idempotent
      // and failure-isolated, like the attribution backfill above.
      try {
        const piId =
          typeof session?.payment_intent === "string"
            ? session.payment_intent
            : null
        const stripe = getStripe()
        if (piId && stripe) {
          const pi = await stripe.paymentIntents
            .retrieve(piId)
            .catch(() => null)
          if (pi && pi.metadata?.type === "marketplace_destination_charge") {
            const { stampDestinationChargeFromPaymentIntent } = await import(
              "@/lib/sellers/connect"
            )
            await withPg(async (c) => {
              await stampDestinationChargeFromPaymentIntent(
                c as any,
                TENANT_ID(),
                String(commerceOrderId),
                pi as any,
              )
            })
          }
        }
      } catch (e: any) {
        console.error("[stripe/webhook] destination charge stamp failed:", e?.message)
      }

      // 3. Decrement inventory + log fulfillment event
      const cartItems = await resolveCartItems(supabase, session, commerceOrderId)
      if (cartItems.length > 0) {
        const { decrementInventoryForCartItems } = await import("@/lib/enterprise/catalog")
        await decrementInventoryForCartItems(cartItems, commerceOrderId)
      }

      // 3b. Queue dropship items for the supplier-orders desk.
      try {
        const { createSupplierOrders } = await import("@/lib/supplier-orders")
        const { data: ord } = await supabase.from("commerce_orders").select("shipping_address,email").eq("id", commerceOrderId).maybeSingle()
        await createSupplierOrders(String(commerceOrderId), cartItems, {
          shipTo: (ord as any)?.shipping_address,
          email: (ord as any)?.email || customerEmail,
        })
      } catch (e: any) {
        console.error("[stripe/webhook] supplier order queue failed:", e?.message)
      }

      // 4. Log fulfillment event
      await supabase.from("commerce_fulfillment_events").insert({
        id: crypto.randomUUID(),
        tenant_id: TENANT_ID(),
        order_id: null, // FK is to erp_orders, not commerce_orders
        event_type: "payment_confirmed",
        old_status: "pending",
        new_status: "confirmed",
        payload: { commerce_order_id: commerceOrderId, stripe_session_id: session?.id },
      })

      // 4b. Perks — points post on the order being paid-complete
      // (idempotent on source=order + source_id).
      try {
        const { earnForEmail } = await import("@/lib/perks")
        if (customerEmail) {
          await earnForEmail({
            email: customerEmail,
            event: "order_completed",
            amountCents: Number(session?.amount_total || 0),
            sourceId: String(commerceOrderId),
            note: "shop order",
          })
        }
      } catch (e: any) {
        console.error("[stripe/webhook] perks earn failed:", e?.message)
      }
    } catch (e: any) {
      console.error("[stripe/webhook] commerce_orders update failed:", e?.message)
    }
  }

  // 5. Update CRM profile (ensure the customer exists in crm_customers)
  if (customerEmail) {
    try {
      const { enrollCustomer } = await import("@/lib/auth/enroll-customer")
      await enrollCustomer({ email: customerEmail, source: "purchase" })
    } catch (e: any) {
      console.error("[stripe/webhook] CRM enrollment failed:", e?.message)
    }

    // 6. Send receipt email (shop orders only — booking confirmations are
    // sent by applyBookingPayment with the appointment's own details).
    // Branded order receipt through the design system — item lines, totals,
    // ship-to — never a plain-text box (owner direction).
    if (isShop) {
      try {
        const { sendOrderReceipt } = await import("@/lib/email")
        const cartItemsRcpt = await resolveCartItems(supabase, session, commerceOrderId)
        const items = (cartItemsRcpt as any[]).map((ci) => ({
          name: String(ci?.name || "Item"),
          qty: Number(ci?.quantity || 1),
          price: String(ci?.unitPrice || "$0.00"),
        }))
        const subtotalCentsRcpt = (cartItemsRcpt as any[]).reduce(
          (sum, ci) => sum + Math.round(parseFloat(String(ci?.unitPrice || "0").replace(/[^0-9.]/g, "")) * 100) * Number(ci?.quantity || 1),
          0,
        )
        const fmtRcpt = (cents: number) => `$${(cents / 100).toFixed(2)}`
        // The receipt total is the ORDER total: what Stripe collected
        // (amountTotal) plus any gift card tender applied at checkout.
        const giftAppliedRcpt = Number(session?.metadata?.gift_card_applied_cents || 0) / 100
        await sendOrderReceipt({
          email: customerEmail,
          firstName: String(session?.metadata?.customer_name || "").split(" ")[0] || undefined,
          orderNumber: `ORD-${String(commerceOrderId).replace(/-/g, "").slice(0, 8).toUpperCase()}`,
          items,
          subtotal: fmtRcpt(subtotalCentsRcpt),
          shipping: session?.metadata?.deliveryMethod === "pickup" ? "Pickup at the salon" : "Complimentary standard shipping",
          tax: "Included",
          total: `$${(amountTotal + (Number.isFinite(giftAppliedRcpt) ? giftAppliedRcpt : 0)).toFixed(2)}`,
          orderId: commerceOrderId || undefined,
        })
      } catch (e: any) {
        console.error("[stripe/webhook] receipt email failed:", e?.message)
      }
    }
  }

  // 7. Post to the accounting GL (revenue + cash for shop; deposit liability for bookings)
  try {
    const taxCents = Number((session as any)?.total_details?.amount_tax || 0);
    await postStripePaymentToGl(session, amountTotal, {
      isShop,
      taxAmount: taxCents / 100,
    });
  } catch (e: any) {
    console.error("[stripe/webhook] GL posting failed:", e?.message);
  }
}

// ============================================================================
// payment_intent.succeeded — POS sale or manual payment
// ============================================================================
async function handlePaymentIntentSucceeded(supabase: any, event: Stripe.Event) {
  const pi = event.data?.object as Stripe.PaymentIntent
  const amount = pi?.amount_received ? pi.amount_received / 100 : 0
  const customerEmail = pi?.metadata?.customer_email || pi?.receipt_email

  console.log(`[stripe/webhook] payment_intent.succeeded: id=${pi?.id} amount=$${amount} email=${customerEmail}`)

  // ---- COUNTER CARD PAYMENTS (keyed entry / card on file) ----
  // PaymentIntents created by src/lib/card-payments.ts carry
  // metadata.type='card_payment' + pending_charge_id. Finalize through the
  // same path as a counter-paid sale, then return before the generic ledger
  // mirror — completePosSale already wrote the commerce_payments row (the
  // mirror would duplicate it). Keyed/on-file charges usually finalize
  // synchronously in the API route first; this is the backstop (browser
  // closed, route failure) and the claim in finalizePendingCharge makes the
  // race safe. 'skipped' (cancelled pending) falls through to generic
  // handling so the money stays visible. Errors throw → Stripe retries.
  if (pi?.metadata?.type === "card_payment" && pi?.metadata?.pending_charge_id) {
    const { finalizePendingCharge } = await import("@/lib/card-payments")
    const fin = await finalizePendingCharge(String(pi.metadata.pending_charge_id), {
      paymentIntentId: pi.id,
      amountCents: pi.amount_received || pi.amount,
    })
    console.log(`[stripe/webhook] counter card payment (intent): pending=${pi.metadata.pending_charge_id} finalize=${fin.status} sale=${fin.saleId || ""} payment=${fin.paymentId || ""}`)
    if (fin.status !== "skipped") {
      try {
        await supabase.from("payment_transactions").upsert({
          provider: "stripe",
          provider_transaction_id: pi?.id,
          transaction_type: "payment",
          status: "completed",
          amount,
          currency: (pi?.currency || "usd").toUpperCase(),
          metadata: {
            payment_intent_id: pi?.id,
            customer_email: customerEmail,
            metadata: pi?.metadata,
          },
          processed_at: new Date().toISOString(),
          tenant_id: TENANT_ID(),
        }, { onConflict: "provider_transaction_id" })
      } catch (e: any) {
        console.error("[stripe/webhook] ledger write failed:", e?.message)
      }
      return
    }
  }

  // ---- EXPRESS CHECKOUT (PDP wallet buttons) ----
  // Express checkout creates a PaymentIntent (not a Checkout Session) with
  // metadata.flow_type='shop'. Route it through the SAME mark-paid path as
  // checkout.session.completed so ledger, inventory, receipt, and GL all
  // behave identically. The PaymentIntent is adapted to the session shape
  // handleCheckoutCompleted expects.
  if (pi?.metadata?.flow_type === "shop" && pi?.metadata?.commerceOrderId) {
    const adapted = {
      id: `pi_${pi.id}`,
      object: "checkout.session",
      amount_total: pi.amount_received ?? pi.amount,
      currency: pi.currency,
      payment_intent: pi.id,
      customer_details: { email: customerEmail || null },
      // The wallet's shipping details ride the PaymentIntent (the
      // Express Checkout Element confirm passes what the wallet
      // returned into confirmPayment) — carried through so the shop
      // branch can write them onto the order (see 2a0 below).
      shipping_details: (pi as any)?.shipping ?? null,
      metadata: pi.metadata,
    }
    console.log(`[stripe/webhook] express checkout payment confirmed, routing to shop-paid path: order=${pi.metadata.commerceOrderId}`)
    await handleCheckoutCompleted(supabase, { data: { object: adapted } } as unknown as Stripe.Event)
    return
  }

  // Write to the unified ledger
  try {
    await supabase.from("payment_transactions").upsert({
      provider: "stripe",
      provider_transaction_id: pi?.id,
      transaction_type: "payment",
      status: "completed",
      amount,
      currency: (pi?.currency || "usd").toUpperCase(),
      metadata: {
        payment_intent_id: pi?.id,
        customer_email: customerEmail,
        metadata: pi?.metadata,
      },
      processed_at: new Date().toISOString(),
      tenant_id: TENANT_ID(),
    }, { onConflict: "provider_transaction_id" })
  } catch (e: any) {
    console.error("[stripe/webhook] ledger write failed:", e?.message)
  }

  // Mirror into commerce_payments so the admin Payments UI sees this revenue.
  await mirrorToCommercePayments(supabase, {
    paymentIntentId: pi?.id,
    amount,
    currency: pi?.currency,
    customerId: (pi?.metadata?.customer_id as string) || null,
    externalReference:
      (pi?.metadata?.bookingId as string) ||
      (pi?.id as string) ||
      null,
  })

  // Update CRM if we have an email
  if (customerEmail) {
    try {
      const { enrollCustomer } = await import("@/lib/auth/enroll-customer")
      await enrollCustomer({ email: customerEmail, source: "purchase" })
    } catch (e: any) {
      console.error("[stripe/webhook] CRM enrollment failed:", e?.message)
    }
  }
}

// ============================================================================
// charge.refunded — refund processed
// Updates: reversal ledger entry + CRM note + order status
// ============================================================================
async function handleChargeRefunded(supabase: any, event: Stripe.Event) {
  const charge = event.data?.object as Stripe.Charge
  const refundAmount = charge?.amount_refunded ? charge.amount_refunded / 100 : 0

  console.log(`[stripe/webhook] charge.refunded: id=${charge?.id} amount=$${refundAmount}`)

  // ---- TELEMEDICINE CONSULT REFUND (BL-2, §17.5) ----
  // A FULL refund of a consult charge (executed wherever it was
  // executed — platform desk or Stripe dashboard) lands on the
  // consultation_payments record through the same transition machine,
  // which also cancels the charge's unreleased payout. Partial
  // refunds are not applied (the record carries the full-refund
  // state only). Best-effort: the platform ledger write below stands
  // regardless.
  try {
    const piId =
      typeof charge?.payment_intent === "string"
        ? charge.payment_intent
        : ((charge?.payment_intent as any)?.id ?? null)
    if (piId) {
      const { applyConsultRefundByPaymentIntent } = await import(
        "@/lib/telemedicine/charge-execution"
      )
      const fullRefund =
        Number(charge?.amount || 0) > 0 &&
        Number(charge?.amount_refunded || 0) >= Number(charge?.amount || 0)
      const outcome = await withPg((client) =>
        applyConsultRefundByPaymentIntent(client, piId, fullRefund),
      )
      if (outcome.applied) {
        console.log(`[stripe/webhook] telemed consult refund applied: pi=${piId}`)
      }
    }
  } catch (e: any) {
    console.error("[stripe/webhook] telemed consult refund failed:", e?.message)
  }

  // Write the refund to the ledger
  try {
    await supabase.from("payment_transactions").insert({
      id: crypto.randomUUID(),
      provider: "stripe",
      provider_transaction_id: charge?.payment_intent,
      transaction_type: "refund",
      status: "completed",
      amount: -refundAmount, // negative for refunds
      currency: (charge?.currency || "usd").toUpperCase(),
      metadata: {
        charge_id: charge?.id,
        refund: true,
        original_amount: charge?.amount ? charge.amount / 100 : 0,
      },
      processed_at: new Date().toISOString(),
      tenant_id: TENANT_ID(),
    })
  } catch (e: any) {
    console.error("[stripe/webhook] refund ledger write failed:", e?.message)
  }

  // ---- AFFILIATE COMMISSION REVERSAL ----
  // A FULL refund takes the order's affiliate commission with it —
  // otherwise the affiliate is paid on revenue the platform returned.
  // Partial refunds do not reverse (the same full-only rule the telemed
  // consult leg above applies). Best-effort: the refund stands regardless.
  try {
    const piId =
      typeof charge?.payment_intent === "string"
        ? charge.payment_intent
        : ((charge?.payment_intent as any)?.id ?? null)
    const fullRefund =
      Number(charge?.amount || 0) > 0 &&
      Number(charge?.amount_refunded || 0) >= Number(charge?.amount || 0)
    if (piId && fullRefund) {
      const { reverseAffiliateCommissionForPaymentIntent } = await import("@/lib/affiliate")
      const outcome = await reverseAffiliateCommissionForPaymentIntent(piId)
      console.log(`[stripe/webhook] affiliate refund reversal: pi=${piId} applied=${outcome.applied}${outcome.applied ? ` action=${outcome.action}` : ` reason=${outcome.reason}`}`)
    }
  } catch (e: any) {
    console.error("[stripe/webhook] affiliate refund reversal failed:", e?.message)
  }
}

// ============================================================================
// invoice.paid — subscription invoice paid
// Updates: ledger + subscription status + CRM
// ============================================================================
async function handleInvoicePaid(supabase: any, event: Stripe.Event) {
  const invoice = event.data?.object as Stripe.Invoice & { payment_intent?: string | null; subscription?: string | { id: string } | null }
  const amount = invoice?.amount_paid ? invoice.amount_paid / 100 : 0
  const customerEmail = invoice?.customer_email

  console.log(`[stripe/webhook] invoice.paid: id=${invoice?.id} amount=$${amount} email=${customerEmail}`)

  // Write to ledger
  try {
    await supabase.from("payment_transactions").upsert({
      provider: "stripe",
      provider_transaction_id: invoice?.payment_intent,
      transaction_type: "subscription_payment",
      status: "completed",
      amount,
      currency: (invoice?.currency || "usd").toUpperCase(),
      metadata: {
        invoice_id: invoice?.id,
        subscription_id: invoice?.subscription,
        customer_email: customerEmail,
      },
      processed_at: new Date().toISOString(),
      tenant_id: TENANT_ID(),
    }, { onConflict: "provider_transaction_id" })
  } catch (e: any) {
    console.error("[stripe/webhook] subscription ledger write failed:", e?.message)
  }

  // Mirror into commerce_payments so the admin Payments UI sees this revenue.
  await mirrorToCommercePayments(supabase, {
    paymentIntentId: invoice?.payment_intent,
    amount,
    currency: invoice?.currency,
    customerId: null,
    externalReference: (invoice?.id as string) || null,
  })

  // Update CRM
  if (customerEmail) {
    try {
      const { enrollCustomer } = await import("@/lib/auth/enroll-customer")
      await enrollCustomer({ email: customerEmail, source: "purchase" })
    } catch {}
  }

  // ---- PAWFECTION BATH CLUB RENEWALS ----
  // Each renewal payment earns perk points. The FIRST invoice posts at
  // signup (checkout.session.completed above); renewals arrive here.
  try {
    const { membershipByStripeIds } = await import("@/lib/subscriptions")
    const { earnForEmail } = await import("@/lib/perks")
    const subscriptionId =
      typeof invoice?.subscription === "string" ? invoice.subscription : (invoice?.subscription as any)?.id ?? null
    const membership = subscriptionId ? await membershipByStripeIds({ subscriptionId }) : null
    if (membership) {
      const membershipEmail = (membership as any).email || customerEmail
      if (membershipEmail) {
        await earnForEmail({
          email: String(membershipEmail),
          event: "subscription_renewed",
          amountCents: Number(invoice?.amount_paid || 0),
          sourceId: `renewal-${invoice?.id}`,
          note: `${membership.planName} renewal`,
        })
      }
      // Keep the period window current on the membership row. (No tenant_id
      // filter — the subscriptions table has no such column; ownership is
      // already pinned by the stripe_subscription_id lookup above.)
      const { pgExec } = await import("@/lib/pg")
      await pgExec(
        `update public.subscriptions
         set current_period_start = $1, current_period_end = $2, visits_used = 0, updated_at = now()
         where id = $3 and status = 'ACTIVE'`,
        [new Date((invoice?.period_start ?? Date.now() / 1000) * 1000), new Date((invoice?.period_end ?? Date.now() / 1000 + 30 * 86400) * 1000), membership.id],
      )
    }
  } catch (e: any) {
    console.error("[stripe/webhook] bath club renewal failed:", e?.message)
  }
}

// ============================================================================
// customer.updated — Stripe customer profile sync
// Updates: CRM profile (name, address, etc.)
// ============================================================================
// ============================================================================
// Helpers: customer display name lookup + invoice.upcoming (log-only)
// ============================================================================
async function customerNameFor(_supabase: any, email: string | null | undefined): Promise<string | null> {
  if (!email) return null
  try {
    return await withPg(async (client) => {
      const r = await client.query(
        `SELECT first_name FROM public.crm_customers WHERE lower(email) = lower($1) LIMIT 1`,
        [email],
      )
      return (r.rows[0]?.first_name as string | undefined) || null
    })
  } catch {
    return null
  }
}

async function handleInvoiceUpcoming(_supabase: any, event: Stripe.Event) {
  const invoice = event.data?.object as Stripe.Invoice
  console.log(`[stripe/webhook] invoice.upcoming: id=${invoice?.id} email=${invoice?.customer_email}`)
}

async function handleCustomerUpdated(supabase: any, event: Stripe.Event) {
  const customer = event.data?.object as Stripe.Customer
  const email = customer?.email

  console.log(`[stripe/webhook] customer.updated: id=${customer?.id} email=${email}`)

  if (!email) return

  // Update the CRM customer record with Stripe data
  try {
    await withPg(async (client) => {
      await client.query(`
        UPDATE public.crm_customers SET
          first_name = COALESCE($2, first_name),
          last_name = COALESCE($3, last_name),
          phone = COALESCE($4, phone),
          updated_at = now()
        WHERE lower(email) = lower($1)
      `, [
        email,
        customer?.name?.split(" ")[0] || null,
        customer?.name?.split(" ").slice(1).join(" ") || null,
        customer?.phone || null,
      ])
    })
  } catch (e: any) {
    console.error("[stripe/webhook] CRM profile sync failed:", e?.message)
  }
}

// ============================================================================
// Post a Stripe payment to the accounting GL
// ============================================================================
async function postStripePaymentToGl(
  session: Stripe.Checkout.Session,
  amount: number,
  opts?: { isShop?: boolean; taxAmount?: number },
) {
  const { postBalancedJournalEntry, clientQuery } = await import("@/lib/accounting/journal");
  const { getPg } = await import("@/lib/pg");
  const isShop = opts?.isShop !== false;
  const tax = Math.max(0, Number(opts?.taxAmount || 0));
  const net = Math.max(0, Math.round((amount - tax) * 100) / 100);
  try {
    const client = await getPg();
    try {
      if (isShop) {
        // Shop sale: debit checking (1010); credit revenue (4000) net of tax, credit sales tax payable (2200).
        const lines: { accountCode: string; debit: number; credit: number; memo?: string }[] = [
          { accountCode: "1010", debit: amount, credit: 0, memo: "Stripe payment received" },
          { accountCode: "4000", debit: 0, credit: net, memo: "Online sale revenue" },
        ];
        if (tax > 0) {
          lines.push({ accountCode: "2200", debit: 0, credit: tax, memo: "Sales tax payable" });
        }
        const jeId = await postBalancedJournalEntry(clientQuery(client), TENANT_ID(), {
          source: "stripe_payment",
          sourceId: session.id,
          reference: `Stripe ${session.id}`,
          memo: `Stripe payment ${session.id} — $${amount.toFixed(2)}${tax > 0 ? ` (tax $${tax.toFixed(2)})` : ""}`,
          lines,
        });
        console.log(`[stripe/webhook] GL posted: je=${jeId} debit=checking($${amount}) credit=revenue($${net})${tax > 0 ? ` credit=tax($${tax})` : ""}`);
      } else {
        // Non-shop payment (e.g. booking deposit): debit checking (1010), credit
        // customer deposits LIABILITY (2300) — not revenue until earned.
        const jeId = await postBalancedJournalEntry(clientQuery(client), TENANT_ID(), {
          source: "stripe_payment",
          sourceId: session.id,
          reference: `Stripe ${session.id}`,
          memo: `Stripe booking/deposit payment ${session.id} — $${amount.toFixed(2)}`,
          lines: [
            { accountCode: "1010", debit: amount, credit: 0, memo: "Stripe payment received" },
            { accountCode: "2300", debit: 0, credit: amount, memo: "Customer deposit liability" },
          ],
        });
        console.log(`[stripe/webhook] GL posted: je=${jeId} debit=checking($${amount}) credit=deposits($${amount})`);
      }
    } finally {
      client.release();
    }
  } catch (e) {
    console.error("[stripe/webhook] GL posting failed:", (e as any)?.message || e);
  }
}

// ============================================================================
// customer.subscription.updated / deleted — keep the Free Shipping Club cache
// in step with Stripe (cancellations, failed renewals, resumes).
// ============================================================================
// Stripe Connect (Express) account changed — onboarding progress, charges /
// payouts enablement. Sync the flags into tenant_stripe_accounts for
// whichever tenant owns the account so the admin Stripe page stays truthful
// between visits. Telemedicine VET Express accounts (owner ruling
// 2026-10-16: the same Connect rail as sellers) sync the same way into
// their own seats — best-effort: an account that belongs to no vet is a
// no-op, and a telemed sync failure never fails the tenant sync.
// Marketplace SELLER Express accounts sync into seller_stripe_accounts
// the same way (BL-1: lib/sellers/connect.ts is the store's writer, and
// payout preflight reads these flags) — best-effort, same terms.
async function handleAccountUpdated(supabase: any, event: Stripe.Event) {
  const account = event.data?.object as Stripe.Account
  if (!account?.id) return
  console.log(
    `[stripe/webhook] account.updated: id=${account.id} charges=${account.charges_enabled} payouts=${account.payouts_enabled} details_submitted=${account.details_submitted}`,
  )
  await syncTenantStripeAccountByStripeId(supabase, account)
  try {
    const { syncTelemedVetConnectByStripeId } = await import(
      "@/lib/telemedicine/connect"
    )
    await withPg((client) =>
      syncTelemedVetConnectByStripeId(client, account),
    )
  } catch (e) {
    console.error("[stripe/webhook] telemed vet connect sync failed:", e)
  }
  try {
    const { syncSellerConnectByStripeId } = await import(
      "@/lib/sellers/connect"
    )
    await withPg((client) =>
      syncSellerConnectByStripeId(client as any, account),
    )
  } catch (e) {
    console.error("[stripe/webhook] seller connect sync failed:", e)
  }
}

async function handleShippingClubSubscription(event: Stripe.Event) {
  const sub = event.data?.object as Stripe.Subscription
  if (sub?.metadata?.type !== "shipping_club") return
  try {
    const { pgQuery } = await import("@/lib/pg")
    const end = (sub as any).current_period_end ?? sub.items?.data?.[0]?.current_period_end
    await pgQuery(
      `UPDATE shipping_memberships SET status = $2, current_period_end = $3, updated_at = now()
        WHERE stripe_subscription_id = $1`,
      [sub.id, event.type === "customer.subscription.deleted" ? "canceled" : sub.status, end ? new Date(end * 1000).toISOString() : null],
    )
  } catch (e: any) {
    console.error("[stripe/webhook] shipping club status sync failed:", e?.message)
  }
}

// ============================================================================
// Leashed tenant subscriptions (design: tenant-provisioning — a business
// tenant's whole lifecycle rides its $79/mo subscription). The tenant leg
// is keyed on metadata.type === "leashed_tenant", stamped at creation by
// src/lib/tenants/provision.ts, and writes tenants.subscription_status —
// the column the enforcement read (tenantSubscriptionState) and the
// catalog's PUBLIC_SELLER_GATE consume. Failure-isolated like every other
// leg: a tenant sync error never fails the webhook.
// ============================================================================

async function syncLeashedTenantStatus(subscriptionId: string, status: string) {
  const { pgQuery } = await import("@/lib/pg")
  await pgQuery(
    `UPDATE public.tenants SET subscription_status = $2 WHERE stripe_subscription_id = $1`,
    [subscriptionId, status],
  )
}

async function handleLeashedTenantSubscription(event: Stripe.Event) {
  const sub = event.data?.object as Stripe.Subscription
  if (sub?.metadata?.type !== "leashed_tenant") return
  try {
    await syncLeashedTenantStatus(
      sub.id,
      event.type === "customer.subscription.deleted" ? "canceled" : sub.status,
    )
  } catch (e: any) {
    console.error("[stripe/webhook] leashed tenant status sync failed:", e?.message)
  }
}

async function handleLeashedTenantInvoiceFailed(event: Stripe.Event) {
  const inv = event.data?.object as Stripe.Invoice
  const subscriptionId =
    (inv as any)?.subscription ??
    (inv as any)?.parent?.subscription_details?.subscription ??
    null
  if (!subscriptionId) return
  try {
    // Only a Leashed tenant's failed invoice moves the tenant: match on
    // the tenant row itself (its stamped subscription id), so a failed
    // shipping-club or shop invoice can never lock a tenant out.
    const { pgQuery } = await import("@/lib/pg")
    await pgQuery(
      `UPDATE public.tenants SET subscription_status = 'past_due'
        WHERE stripe_subscription_id = $1`,
      [subscriptionId],
    )
  } catch (e: any) {
    console.error("[stripe/webhook] leashed tenant past_due sync failed:", e?.message)
  }
}
