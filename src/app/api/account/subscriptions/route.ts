import { NextRequest, NextResponse } from "next/server"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import {
  listAccountSubscriptions,
  listOffersForAccount,
  subscribeToOffer,
  cancelAccountSubscription,
  type SubscriptionUserType,
} from "@/lib/subscriptions/platform-subscriptions"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/account/subscriptions — MY SUBSCRIPTIONS for EVERY user type
// (Sunny, 2026-10-14): one platform subscription system in the My
// Account of customers, sellers, healthcare practices, and employees.
//
// Identity: the door-free site session (sessionForSiteFlow — the same
// resolver the classroom canvas uses). The account is the ONE
// accretion identity (the auth user); the enrollment records the user
// type it was taken under, resolved here from the session's role.
// Tenant: the platform's account-side resolution (TENANT_ID, the env
// pattern every account API on main uses); offers are per-tenant
// records and only the resolved tenant's catalog is ever read.
//
//   GET  → { userType, mine: [...], offers: [...] }
//          mine   = the account's OWN enrollments (ownership in SQL)
//          offers = active offers applicable to the account's type
//   POST { action: "subscribe", offerId }      → recorded act: a
//          'pending' enrollment carrying the exact Stripe Checkout
//          payload. NO charge is made; no Stripe call happens here.
//   POST { action: "cancel", subscriptionId, atPeriodEnd? }
//          → recorded act on the account's OWN enrollment only.
// ============================================================================

interface AccountIdentity {
  userId: string
  email: string
  userType: SubscriptionUserType
}

/** Session role → the subscription user type the act is taken under. */
function userTypeFor(user: any): SubscriptionUserType {
  switch (user?.role) {
    case "seller":
      return "seller"
    case "vet":
    case "pharmacy":
      return "healthcare"
    case "groomer":
      return "employee"
    case "admin":
      // Platform people subscribe under their membership's seat: a
      // seller membership subscribes as a seller; owners and platform
      // admins are the platform's own staff.
      return user?.membershipRole === "seller" ? "seller" : "employee"
    default:
      return "customer"
  }
}

async function identity(): Promise<AccountIdentity | null> {
  const { user } = await sessionForSiteFlow()
  if (!user) return null
  const userId = (user as any).sub ?? (user as any).authUserId
  const email = (user as any).email
  if (!userId || !email) return null
  return { userId, email, userType: userTypeFor(user) }
}

/** The My Account path a Checkout return lands on, per audience. */
function accountPath(userType: SubscriptionUserType): string {
  return userType === "seller"
    ? "/seller/account/subscriptions"
    : "/customer/subscriptions"
}

export async function GET() {
  const me = await identity()
  if (!me) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const tenantId = TENANT_ID()
  const out = await withPg(async (c) => {
    const [mine, offers] = await Promise.all([
      listAccountSubscriptions(c, tenantId, me.userId),
      listOffersForAccount(c, tenantId, me.userType),
    ])
    return { mine, offers }
  })
  if (!out) {
    return NextResponse.json(
      { error: "Subscriptions are unavailable right now." },
      { status: 500 },
    )
  }
  return NextResponse.json({ userType: me.userType, ...out })
}

export async function POST(req: NextRequest) {
  const me = await identity()
  if (!me) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 })
  }
  const body = await req.json().catch(() => null)
  const tenantId = TENANT_ID()
  const origin = new URL(req.url).origin
  const path = accountPath(me.userType)

  if (body?.action === "subscribe") {
    if (!body.offerId) {
      return NextResponse.json({ error: "offerId is required" }, { status: 400 })
    }
    const result = await withPg((c) =>
      subscribeToOffer(c, {
        tenantId,
        offerId: body.offerId,
        accountUserId: me.userId,
        accountEmail: me.email,
        userType: me.userType,
        successUrl: `${origin}${path}?subscribe=recorded`,
        cancelUrl: `${origin}${path}?subscribe=cancelled`,
      }),
    )
    if (!result) {
      return NextResponse.json(
        { error: "Subscriptions are unavailable right now." },
        { status: 500 },
      )
    }
    if (!result.ok) {
      const status =
        result.error === "offer_not_found"
          ? 404
          : result.error === "already_subscribed"
            ? 409
            : 422
      return NextResponse.json({ error: result.error }, { status })
    }
    return NextResponse.json({
      subscription: result.subscription,
      checkout: result.checkoutPayload,
      recorded: true,
    })
  }

  if (body?.action === "cancel") {
    if (!body.subscriptionId) {
      return NextResponse.json(
        { error: "subscriptionId is required" },
        { status: 400 },
      )
    }
    const result = await withPg((c) =>
      cancelAccountSubscription(c, {
        tenantId,
        accountUserId: me.userId,
        subscriptionId: body.subscriptionId,
        atPeriodEnd: body.atPeriodEnd === true,
      }),
    )
    if (!result) {
      return NextResponse.json(
        { error: "Subscriptions are unavailable right now." },
        { status: 500 },
      )
    }
    if (!result.ok) {
      const status = result.error === "not_found" ? 404 : 422
      return NextResponse.json({ error: result.error }, { status })
    }
    return NextResponse.json({
      subscription: result.subscription,
      cancel: result.cancelPayload,
      recorded: true,
    })
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 })
}
