import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  PORTALS,
  PortalId,
  autoDestination,
  requestHost,
  resolvePortalUser,
  sessionCookieOptions,
  SESSION_COOKIE_NAME,
  signSession,
  supabaseConfigured,
  validatePortalAccess,
} from "@/lib/pawz-auth";
import { createServerSupabase } from "@/lib/auth/server";
import { recordSellerLogin } from "@/lib/sellers/login-security";
import { requestIp } from "@/lib/sellers/audit";
import { enrollCustomer } from "@/lib/auth/enroll-customer";
import { getCustomerByEmail } from "@/lib/enterprise/customer";

// ============================================================================
// POST /api/auth/login
// Email + password sign-in. TWO contracts:
//   1. THE REPO'S (Serviceportals — the imported LandingLoginView sends ONLY
//      { email, password }): no portal, no door validation — the server
//      resolves the role from the salon records and routes by it.
//   2. The door contract (bifurcated pages): { email, password, portal } —
//      same resolution, then the door is validated server-side.
// The client NEVER decides its own role in either contract.
// ============================================================================

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body?.email || "").trim().toLowerCase();
    const password = String(body?.password || "");
    const portal = String(body?.portal || "") as PortalId;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }
    if (!password) {
      return NextResponse.json({ error: "Enter your password." }, { status: 400 });
    }
    if (portal && !PORTALS[portal]) {
      return NextResponse.json({ error: "Unknown sign-in portal." }, { status: 400 });
    }
    if (!supabaseConfigured()) {
      return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
    }

    // 1. Real password grant. Signing in through the @supabase/ssr server
    //    client also persists the Supabase session cookies on this response,
    //    which keeps the site's /account page and admin API gating working.
    const cookieStore = await cookies();
    const supabase = await createServerSupabase();
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password });

    let authUserId: string | null = authData?.user?.id || null;
    if (authError || !authUserId) {
      return NextResponse.json(
        { error: authError?.message || "Invalid email or password." },
        { status: 401 },
      );
    }

    // 2. Resolve who this is (server-side only — never trusted from client).
    const resolved = await resolvePortalUser(authUserId);
    if (!resolved) {
      return NextResponse.json(
        { error: "Your account has no profile records. Contact your admin." },
        { status: 403 },
      );
    }

    // 3. Validate the door — ONLY when a portal was sent (the repo's
    //    contract sends none: the database alone decides). The gate may
    //    admit through a non-primary grant; the session is then minted
    //    AS that portal (the gate's re-primaried user), so the identity
    //    the door admitted is the identity the cookie carries.
    let effective = resolved;
    if (portal) {
      const validation = validatePortalAccess(portal, resolved);
      if (!validation.ok) {
        return NextResponse.json({ error: validation.error }, { status: 403 });
      }
      effective = validation.user ?? resolved;
    }

    // 4. Issue the portal session cookie + destination. No portal → the
    //    repo's rule: route by the resolved salon record. Door flow → the
    //    door's destination, with the same-site ?redirect= override.
    cookieStore.set(SESSION_COOKIE_NAME, signSession(effective), sessionCookieOptions(requestHost(req)));

    // 4b. Seller new-login security notice (comms layer): record this
    //     login's context and alert the seller if the IP/device changed
    //     from their previous login. Seller-scoped, failure-isolated
    //     inside recordSellerLogin, and strictly after the session is
    //     issued — it never alters session behavior.
    if (effective.scope === "seller") {
      await recordSellerLogin({
        email: effective.email,
        ipAddress: requestIp(req),
        userAgent: req.headers.get("user-agent"),
      });
    }

    // 4c. Customer-record heal (census fix 2026-10-23): email sign-ups
    //     created before registration learned to enroll — and any whose
    //     enrollment failed — hold a login with NO crm_customers row,
    //     so their Profile / Settings / Preferences APIs 404. When a
    //     customer-scope sign-in has no CRM person record, run the
    //     single identity entry point now (find-or-create, idempotent;
    //     the Google door already enrolls at sign-in the same way).
    //     One indexed lookup when the record exists; a failure is
    //     logged and never blocks the sign-in.
    if (effective.scope === "customer") {
      const crm = await getCustomerByEmail(email).catch(() => null);
      if (!crm) {
        const healed = await enrollCustomer({ email, source: "signup" }).catch(
          (e: any) => ({ ok: false, error: e?.message || "enroll threw" }) as const,
        );
        if (!healed.ok) {
          console.error(
            `[POST /api/auth/login] customer-record heal failed for ${email} — ${(healed as any).error || "unknown"}`,
          );
        }
      }
    }

    let redirectTo = autoDestination(effective);
    if (portal) {
      redirectTo = PORTALS[portal].destination;
    }
    const requested = typeof body?.redirect === "string" ? body.redirect : "";
    if (requested && requested.startsWith("/") && !requested.startsWith("//")) {
      redirectTo = requested;
    }

    return NextResponse.json({
      success: true,
      user: {
        id: effective.authUserId,
        name: effective.name,
        email: effective.email,
        role: effective.role,
        stationName: effective.stationName,
        avatarUrl: effective.avatarUrl,
        membershipRole: effective.membershipRole,
        scope: effective.scope,
      },
      redirectTo,
    });
  } catch (err: any) {
    console.error("[POST /api/auth/login]", err);
    return NextResponse.json({ error: err?.message || "Sign-in failed." }, { status: 500 });
  }
}
