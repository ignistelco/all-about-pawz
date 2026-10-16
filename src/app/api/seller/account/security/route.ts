import { NextRequest, NextResponse } from "next/server";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { createServerSupabase } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

// POST /api/seller/account/security (§12.6) — in-portal security writer.
//
// The codebase's auth pattern supports this honestly: sign-in
// (/api/auth/login) runs supabase.auth.signInWithPassword through the
// @supabase/ssr server client, so a live Supabase session exists
// alongside the portal session cookie every seller API checks. This
// route therefore works against Supabase Auth directly:
//
//   action "change_password" { current_password, new_password }
//     — re-authenticates with the current password (signInWithPassword
//       for the session's own email), then auth.updateUser({ password }).
//   action "mfa_status"   — listFactors + assurance level.
//   action "mfa_enroll"   — auth.mfa.enroll (TOTP); returns the factor
//       id + QR/secret for the page to confirm with a code.
//   action "mfa_verify"   { factor_id, code } — challenge + verify.
//   action "mfa_unenroll" { factor_id } — removes the factor.
//
// If the request carries a portal session but NO Supabase session
// (e.g. the Supabase cookies expired), the route answers 401
// { code: "supabase_session_missing" } — the page sends the seller to
// sign in again rather than pretending the change landed.

type SupabaseServer = Awaited<ReturnType<typeof createServerSupabase>>;

async function requireSellerAndSupabase(): Promise<
  | { ok: true; supabase: SupabaseServer; email: string }
  | { ok: false; res: NextResponse }
> {
  const sc = await sellerContext();
  if (!sc.ok) {
    const err = sellerContextError(sc.reason);
    return { ok: false, res: NextResponse.json({ error: err.error }, { status: err.status }) };
  }
  const supabase = await createServerSupabase();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return {
      ok: false,
      res: NextResponse.json(
        {
          error:
            "Your Supabase sign-in session has expired. Sign out and sign in again at the seller door, then return here.",
          code: "supabase_session_missing",
        },
        { status: 401 },
      ),
    };
  }
  if ((user.email || "").toLowerCase() !== sc.ctx.email.toLowerCase()) {
    return {
      ok: false,
      res: NextResponse.json(
        {
          error: "The signed-in Supabase session does not match this seller account. Sign in again at the seller door.",
          code: "supabase_session_mismatch",
        },
        { status: 403 },
      ),
    };
  }
  return { ok: true, supabase, email: sc.ctx.email };
}

export async function POST(req: NextRequest) {
  try {
    const gate = await requireSellerAndSupabase();
    if (!gate.ok) return gate.res;
    const { supabase, email } = gate;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "change_password") {
      const current = typeof body.current_password === "string" ? body.current_password : "";
      const next = typeof body.new_password === "string" ? body.new_password : "";
      if (!current) {
        return NextResponse.json({ error: "current_password is required" }, { status: 400 });
      }
      if (next.length < 8) {
        return NextResponse.json(
          { error: "New password must be at least 8 characters" },
          { status: 400 },
        );
      }
      if (next === current) {
        return NextResponse.json(
          { error: "New password must differ from the current password" },
          { status: 400 },
        );
      }
      // Re-auth: prove the caller knows the current password before the
      // change. This refreshes the same user's Supabase session.
      const reauth = await supabase.auth.signInWithPassword({ email, password: current });
      if (reauth.error || !reauth.data.user) {
        return NextResponse.json(
          { error: "Current password is incorrect" },
          { status: 401 },
        );
      }
      const updated = await supabase.auth.updateUser({ password: next });
      if (updated.error) {
        return NextResponse.json({ error: updated.error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true, action });
    }

    if (action === "mfa_status") {
      const [factors, aal] = await Promise.all([
        supabase.auth.mfa.listFactors(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);
      if (factors.error) {
        return NextResponse.json({ error: factors.error.message }, { status: 400 });
      }
      const totp = (factors.data?.totp ?? []).map((f) => ({
        id: f.id,
        friendly_name: f.friendly_name ?? null,
        status: f.status,
        created_at: f.created_at,
      }));
      return NextResponse.json({
        ok: true,
        action,
        factors: totp,
        currentLevel: aal.data?.currentLevel ?? null,
        nextLevel: aal.data?.nextLevel ?? null,
      });
    }

    if (action === "mfa_enroll") {
      const enrolled = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Seller account authenticator",
      });
      if (enrolled.error) {
        return NextResponse.json({ error: enrolled.error.message }, { status: 400 });
      }
      return NextResponse.json({
        ok: true,
        action,
        factor: {
          id: enrolled.data.id,
          qr_code: enrolled.data.totp.qr_code,
          secret: enrolled.data.totp.secret,
          uri: enrolled.data.totp.uri,
        },
      });
    }

    if (action === "mfa_verify") {
      const factorId = typeof body.factor_id === "string" ? body.factor_id : "";
      const code = typeof body.code === "string" ? body.code.trim() : "";
      if (!factorId || !/^\d{6}$/.test(code)) {
        return NextResponse.json(
          { error: "factor_id and a 6-digit code are required" },
          { status: 400 },
        );
      }
      const challenge = await supabase.auth.mfa.challenge({ factorId });
      if (challenge.error) {
        return NextResponse.json({ error: challenge.error.message }, { status: 400 });
      }
      const verified = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.data.id,
        code,
      });
      if (verified.error) {
        return NextResponse.json({ error: verified.error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true, action });
    }

    if (action === "mfa_unenroll") {
      const factorId = typeof body.factor_id === "string" ? body.factor_id : "";
      if (!factorId) {
        return NextResponse.json({ error: "factor_id is required" }, { status: 400 });
      }
      const removed = await supabase.auth.mfa.unenroll({ factorId });
      if (removed.error) {
        return NextResponse.json({ error: removed.error.message }, { status: 400 });
      }
      return NextResponse.json({ ok: true, action });
    }

    return NextResponse.json({ error: `Unknown action: ${action || "(none)"}` }, { status: 400 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Security action failed" },
      { status: 500 },
    );
  }
}
