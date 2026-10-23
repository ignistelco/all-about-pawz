import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { sellerTypeAllowsModule } from "@/lib/sellers/nav";
import { generateApiKey } from "@/lib/api-keys";
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/pawz-auth";

export const dynamic = "force-dynamic";

// /api/seller/api-access — the seller's API access (§16.1).
// API access is a seller-TYPE entitlement (Sunny's ruling, 2026-10-14):
// manufacturer_brand and supplier sellers integrate through the API;
// reseller and drop_shipper sellers manage their catalog by CSV upload
// instead. Enforcement is HERE, at the route — a seller whose type
// doesn't carry API access is refused, whatever the nav shows.
//
// Keys are self-serve for entitled types, per the canonical tree's
// API quick actions (O.1 Generate API key, O.2 Rotate API key → §16.1):
// POST issues a key into public.api_keys (the platform key store —
// hash/prefix/last_four only; the raw secret is returned ONCE),
// DELETE revokes one of the caller's own keys. A key binds to the
// session's auth user (api_keys.user_id); rotation is generate-new +
// revoke-old from the page. Supersedes the earlier platform-issued-only
// position recorded here before the tree census (2026-10-23).

const DEFAULT_SCOPES = ["catalog_read", "catalog_write", "analytics_read"];

async function sessionUserId(): Promise<string | null> {
  const store = await cookies();
  const payload = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value);
  return payload?.sub ? String(payload.sub) : null;
}

async function entitledSeller() {
  const sc = await sellerContext();
  if (!sc.ok) {
    const err = sellerContextError(sc.reason);
    return { error: NextResponse.json({ error: err.error }, { status: err.status }) };
  }
  const sellerType = String(
    (sc.ctx.seller as Record<string, unknown>).seller_type || "",
  );
  if (!sellerTypeAllowsModule(sellerType, "api_access")) {
    return {
      error: NextResponse.json(
        {
          error:
            "API access isn't available for your account type. Manufacturer and supplier accounts integrate through the API; reseller and drop shipper accounts manage their catalog with CSV upload (Catalog → Imports).",
          allowed: false,
          sellerType,
        },
        { status: 403 },
      ),
    };
  }
  return { sellerType };
}

export async function GET() {
  try {
    const gate = await entitledSeller();
    if (gate.error) return gate.error;
    const userId = await sessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    const out = await withPg(async (c) => {
      const res = await c.query(
        `SELECT id, name, label, prefix, last_four, scopes, revoked,
                last_used, expires_at, created_at
           FROM public.api_keys
          WHERE user_id = $1::uuid
          ORDER BY created_at DESC`,
        [userId],
      );
      return res.rows;
    });
    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json({
      allowed: true,
      sellerType: gate.sellerType,
      provisioning: "self_serve",
      keys: out,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load API access" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  try {
    const gate = await entitledSeller();
    if (gate.error) return gate.error;
    const userId = await sessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    const body = (await req.json().catch(() => ({}))) as {
      label?: string;
      name?: string;
    };
    const label =
      (typeof body.label === "string" && body.label.trim()) ||
      (typeof body.name === "string" && body.name.trim()) ||
      "Seller API key";
    const { rawSecret, hashedKey, prefix, lastFour } = generateApiKey();
    const out = await withPg(async (c) => {
      const res = await c.query(
        `INSERT INTO public.api_keys
           (user_id, name, label, key_hash, prefix, last_four, scopes, revoked)
         VALUES ($1::uuid, $2, $2, $3, $4, $5, $6::text[], false)
         RETURNING id, name, label, prefix, last_four, scopes, created_at`,
        [userId, label, hashedKey, prefix, lastFour, DEFAULT_SCOPES],
      );
      return res.rows[0];
    });
    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    // rawSecret is returned ONCE — only its hash is stored.
    return NextResponse.json({ key: out, rawSecret });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to generate API key" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const gate = await entitledSeller();
    if (gate.error) return gate.error;
    const userId = await sessionUserId();
    if (!userId) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }
    const body = (await req.json().catch(() => ({}))) as { id?: string };
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) {
      return NextResponse.json({ error: "Key id is required" }, { status: 400 });
    }
    const out = await withPg(async (c) => {
      const res = await c.query(
        `UPDATE public.api_keys
            SET revoked = true, revoked_at = now(), updated_at = now()
          WHERE id = $1::uuid AND user_id = $2::uuid AND revoked = false
          RETURNING id`,
        [id, userId],
      );
      return res.rows[0] ?? null;
    });
    if (!out) {
      return NextResponse.json(
        { error: "Key not found or already revoked" },
        { status: 404 },
      );
    }
    return NextResponse.json({ ok: true, id: out.id });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to revoke API key" },
      { status: 500 },
    );
  }
}
