import type { Metadata } from "next"
import Stripe from "stripe"
import { pgQuery } from "@/lib/pg"
import { stateFromPaymentIntentStatus, attemptExpired, type CheckoutState } from "@/lib/shop/checkout-state"
import { PaidEffects, ReturnScrubber, StatusRecheck, ReturnIcon } from "@/components/site/shop/checkout-return-client"

// ---------------------------------------------------------------------------
// /shop/checkout/return — the canonical payment return route
// (Marketplace Closed-Loop Contract step 3; CALLBACK-RESEARCH §7).
//
// Stripe appends payment_intent + payment_intent_client_secret +
// redirect_status when a method returns the shopper here. THIS PAGE
// NEVER TREATS THE BROWSER RETURN AS PROOF OF PAYMENT:
//   • it reads ONLY the payment_intent ID (an identifier) — the
//     client_secret param is never read, never logged, and is
//     scrubbed from the visible URL by ReturnScrubber;
//   • the order is resolved by the PERSISTED provider mapping
//     (commerce_orders.stripe_payment_intent_id — the canonical
//     payment-attempt↔order association, not metadata);
//   • the PaymentIntent is re-retrieved from Stripe SERVER-SIDE and
//     the rendered state is derived from that read through the
//     8-state machine. redirect_status is ignored entirely.
// A gift-card-only completion lands here with ?order_id= instead
// (no PaymentIntent exists); its state reads from the order's own
// payment_status, which only the server finalize path sets.
// ---------------------------------------------------------------------------

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Order status — All About Pawz",
  robots: { index: false, follow: false },
}

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> }

type OrderRow = {
  id: string
  payment_status: string | null
  stripe_payment_intent_id: string | null
  metadata: Record<string, unknown> | null
  customer_email: string | null
  total_amount: string | null
}

const COLS = "id::text AS id, payment_status, stripe_payment_intent_id, metadata, customer_email, total_amount"

async function orderByPaymentIntent(piId: string): Promise<OrderRow | null> {
  const rows = await pgQuery<OrderRow>(
    `SELECT ${COLS} FROM public.commerce_orders WHERE stripe_payment_intent_id = $1 LIMIT 1`,
    [piId],
  ).catch(() => [])
  return rows[0] ?? null
}

async function orderById(orderId: string): Promise<OrderRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return null
  const rows = await pgQuery<OrderRow>(
    `SELECT ${COLS} FROM public.commerce_orders WHERE id = $1 LIMIT 1`,
    [orderId],
  ).catch(() => [])
  return rows[0] ?? null
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <article className="bg-white">
      <div className="mx-auto max-w-[720px] px-6 py-16">
        <ReturnScrubber />
        {children}
      </div>
    </article>
  )
}

export default async function CheckoutReturnPage({ searchParams }: PageProps) {
  const sp = await searchParams
  const piId = typeof sp.payment_intent === "string" ? sp.payment_intent : ""
  const orderIdParam = typeof sp.order_id === "string" ? sp.order_id : ""

  let order: OrderRow | null = null
  if (piId) order = await orderByPaymentIntent(piId)
  if (!order && orderIdParam) order = await orderById(orderIdParam)

  if (!order) {
    return (
      <Shell>
        <div className="text-center">
          <ReturnIcon name="clock" tone="gray" />
          <h1 className="mt-4 text-[26px] font-bold text-[#17191c]">We&apos;re confirming your payment</h1>
          <p className="mx-auto mt-3 max-w-md text-[14px] leading-relaxed text-[#6b7280]">
            We couldn&apos;t match this return to an order yet. If you completed a payment, your receipt email
            follows as soon as your payment provider confirms it with us — nothing more is needed from you.
          </p>
          <a href="/shop" className="mt-6 inline-block rounded-lg border border-border bg-white px-6 py-3 text-[13px] font-bold tracking-[0.06em] text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">
            CONTINUE SHOPPING
          </a>
        </div>
      </Shell>
    )
  }

  const orderNumber = `ORD-${order.id.replace(/-/g, "").slice(0, 8).toUpperCase()}`
  let state: CheckoutState

  if (order.payment_status === "paid") {
    state = "paid"
  } else if (String((order.metadata as any)?.paypal_order_id || "")) {
    // PayPal custom method: the state comes from the PayPal
    // pipeline's reconcile — a server read of the PayPal order
    // verified against the persisted mapping (a verified capture
    // our finalize hasn't applied yet is applied there). The
    // browser's arrival here proves nothing, exactly as with
    // Stripe returns.
    const { reconcilePaypalOrder } = await import("@/lib/shop/checkout-paypal")
    const rec = await reconcilePaypalOrder(order.id).catch(() => null)
    state = rec?.state ?? "pending_resolution"
  } else if (order.stripe_payment_intent_id && process.env.STRIPE_SECRET_KEY) {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
    const pi = await stripe.paymentIntents.retrieve(order.stripe_payment_intent_id).catch(() => null)
    const createdAt = String((order.metadata as any)?.checkout?.created_at || "")
    state = pi
      ? stateFromPaymentIntentStatus(pi.status, { attempted: true, expired: createdAt ? attemptExpired(createdAt) : false })
      : "pending_resolution"
  } else {
    // Gift-card-only (or PI-less) and not paid: mid-finalize or
    // abandoned — the persisted clock decides, never a guess.
    const createdAt = String((order.metadata as any)?.checkout?.created_at || "")
    state = createdAt && attemptExpired(createdAt) ? "abandoned_expired" : "pending_resolution"
  }

  if (state === "paid") {
    return (
      <Shell>
        <PaidEffects orderId={order.id} />
        <div className="text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#126e68]">
            <ReturnIcon name="check" />
          </div>
          <h1 className="mt-4 text-[28px] font-bold text-[#17191c]">Order confirmed</h1>
          <p className="mt-2 text-[15px] text-[#17191c]">
            Thank you — order <b>{orderNumber}</b> is paid{order.total_amount ? <> ({order.total_amount})</> : null} and confirmed.
          </p>
          <p className="mx-auto mt-3 max-w-md text-[13.5px] leading-relaxed text-[#6b7280]">
            A receipt is on its way to {order.customer_email || "your email"}. Tracking updates follow there as
            each part of your order ships.
          </p>
          <div className="mt-7 flex justify-center gap-3">
            <a href="/shop" className="rounded-lg border border-border bg-white px-6 py-3 text-[13px] font-bold tracking-[0.06em] text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">
              CONTINUE SHOPPING
            </a>
            <a href="/book" className="rounded-lg border-[1.5px] border-[#17191c] px-6 py-3 text-[13px] font-bold tracking-[0.06em] text-[#17191c]">
              BOOK A GROOM
            </a>
          </div>
        </div>
      </Shell>
    )
  }

  if (state === "pending_resolution") {
    return (
      <Shell>
        <StatusRecheck checkoutId={order.id} />
        <div className="text-center">
          <ReturnIcon name="clock" tone="teal" />
          <h1 className="mt-4 text-[26px] font-bold text-[#17191c]">Confirming your payment…</h1>
          <p className="mx-auto mt-3 max-w-md text-[14px] leading-relaxed text-[#6b7280]">
            Your payment provider is still finalizing order <b className="text-[#17191c]">{orderNumber}</b>. This page re-checks
            with our server — and your receipt email follows the moment the payment lands. You don&apos;t need to
            pay again.
          </p>
        </div>
      </Shell>
    )
  }

  if (state === "awaiting_authentication") {
    return (
      <Shell>
        <div className="text-center">
          <ReturnIcon name="lock" />
          <h1 className="mt-4 text-[26px] font-bold text-[#17191c]">One more step with your bank</h1>
          <p className="mx-auto mt-3 max-w-md text-[14px] leading-relaxed text-[#6b7280]">
            Order <b className="text-[#17191c]">{orderNumber}</b> is waiting on authentication. Return to checkout
            to finish it — your bag and totals are saved exactly as they were.
          </p>
          <a href="/shop/checkout" className="mt-6 inline-block rounded-lg border border-border bg-white px-6 py-3 text-[13px] font-bold tracking-[0.06em] text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">
            BACK TO CHECKOUT
          </a>
        </div>
      </Shell>
    )
  }

  if (state === "abandoned_expired") {
    return (
      <Shell>
        <div className="text-center">
          <ReturnIcon name="clock" tone="gray" />
          <h1 className="mt-4 text-[26px] font-bold text-[#17191c]">This checkout expired</h1>
          <p className="mx-auto mt-3 max-w-md text-[14px] leading-relaxed text-[#6b7280]">
            Order <b className="text-[#17191c]">{orderNumber}</b> was never paid, and its payment window closed —
            you have not been charged. Your bag is still saved; start checkout again whenever you&apos;re ready.
          </p>
          <a href="/shop/checkout" className="mt-6 inline-block rounded-lg border border-border bg-white px-6 py-3 text-[13px] font-bold tracking-[0.06em] text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">
            START CHECKOUT AGAIN
          </a>
        </div>
      </Shell>
    )
  }

  // sync_failed / failed / collecting / confirming — the payment did
  // not complete; retry happens on the SAME attempt from checkout.
  return (
    <Shell>
      <div className="text-center">
        <ReturnIcon name="warning" />
        <h1 className="mt-4 text-[26px] font-bold text-[#17191c]">Your payment didn&apos;t complete</h1>
        <p className="mx-auto mt-3 max-w-md text-[14px] leading-relaxed text-[#6b7280]">
          Order <b className="text-[#17191c]">{orderNumber}</b> hasn&apos;t been paid and you have not been charged.
          Head back to checkout to try a different payment method — everything is saved.
        </p>
        <a href="/shop/checkout" className="mt-6 inline-block rounded-lg border border-border bg-white px-6 py-3 text-[13px] font-bold tracking-[0.06em] text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">
          BACK TO CHECKOUT
        </a>
      </div>
    </Shell>
  )
}
