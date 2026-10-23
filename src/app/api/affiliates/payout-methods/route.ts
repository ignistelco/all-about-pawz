import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { getCurrentUser } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

/**
 * Payout methods — the writer for public.affiliate_payout_methods,
 * which before BL-4 was referenced by zero lines of code: an affiliate
 * could not state where their money goes, so no payout could ever be
 * executed. Two method types:
 *   • stripe — the affiliate's Stripe Connect account id (acct_…); the
 *     execution leg transfers to it (see lib/affiliate.ts).
 *   • manual — an off-Stripe destination note (PayPal email, bank
 *     note); execution is an admin-confirmed settlement.
 * GET returns the affiliate's own methods with the Stripe account id
 * masked to its last 4. One method is default; the newest explicit
 * default wins.
 */

async function ownProfile(email: string) {
  const rows = await pgQueryStrict<{ id: string; status: string }>(
    `SELECT id, status FROM public.affiliate_profiles WHERE email = $1 LIMIT 1`,
    [email.toLowerCase()],
  );
  return rows[0] ?? null;
}

function present(row: Record<string, unknown>) {
  const details = (row.details ?? {}) as Record<string, unknown>;
  const safeDetails =
    row.method_type === "stripe"
      ? {
          stripe_account_last4: String(details.stripe_account_id ?? "").slice(-4),
        }
      : details;
  return { ...row, details: safeDetails };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    const rows = await pgQueryStrict<Record<string, unknown>>(
      `SELECT id, method_type, details, is_default, created_at
         FROM public.affiliate_payout_methods
        WHERE affiliate_id = $1 ORDER BY is_default DESC, created_at DESC`,
      [profile.id],
    );
    return NextResponse.json({ methods: rows.map(present) });
  } catch {
    return NextResponse.json({ error: "payout_methods_unavailable" }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const methodType = String(body.method_type ?? "").trim();
  if (methodType !== "stripe" && methodType !== "manual") {
    return NextResponse.json({ error: "method_type_required" }, { status: 400 });
  }
  let details: Record<string, unknown>;
  if (methodType === "stripe") {
    const accountId = String(body.stripe_account_id ?? "").trim();
    if (!/^acct_[A-Za-z0-9]+$/.test(accountId)) {
      return NextResponse.json(
        { error: "valid_stripe_account_id_required" },
        { status: 400 },
      );
    }
    details = { stripe_account_id: accountId };
  } else {
    const note = String(body.note ?? "").trim();
    if (!note) {
      return NextResponse.json({ error: "destination_note_required" }, { status: 400 });
    }
    details = { note: note.slice(0, 300) };
  }
  const makeDefault = body.is_default !== false;
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    if (makeDefault) {
      await pgQueryStrict(
        `UPDATE public.affiliate_payout_methods SET is_default = false WHERE affiliate_id = $1`,
        [profile.id],
      );
    }
    const rows = await pgQueryStrict<Record<string, unknown>>(
      `INSERT INTO public.affiliate_payout_methods (affiliate_id, method_type, details, is_default)
       VALUES ($1, $2, $3::jsonb, $4)
       RETURNING id, method_type, details, is_default, created_at`,
      [profile.id, methodType, JSON.stringify(details), makeDefault],
    );
    return NextResponse.json({ method: present(rows[0]) });
  } catch {
    return NextResponse.json({ error: "payout_methods_unavailable" }, { status: 503 });
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user?.email) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id_required" }, { status: 400 });
  try {
    const profile = await ownProfile(user.email);
    if (!profile) return NextResponse.json({ error: "no_application" }, { status: 403 });
    const removed = await pgQueryStrict<{ is_default: boolean }>(
      `DELETE FROM public.affiliate_payout_methods
        WHERE id = $1 AND affiliate_id = $2 RETURNING is_default`,
      [id, profile.id],
    );
    // Keep a default in place: promote the newest remaining method.
    if (removed[0]?.is_default) {
      await pgQueryStrict(
        `UPDATE public.affiliate_payout_methods SET is_default = true
          WHERE id = (SELECT id FROM public.affiliate_payout_methods
                       WHERE affiliate_id = $1 ORDER BY created_at DESC LIMIT 1)`,
        [profile.id],
      );
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "payout_methods_unavailable" }, { status: 503 });
  }
}
