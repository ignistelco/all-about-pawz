import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import { requireSellerSession, isMissingTable, missingStore, DATA_CATEGORIES } from "@/lib/sellers/integrations";

export const dynamic = "force-dynamic";

// §16.5 Data Processing — the seller's own data-processing declaration
// (one row per seller) plus acceptance of the platform's published Data
// Processing Addendum. The addendum is a published row in
// public.seller_policies (the same store /api/seller/policies reads:
// id, title, status, current_version). seller_policies has no dedicated
// DPA type column. The platform's published addendum document is the
// corpus's "Data Protection Policy for Sellers" (slug
// data-protection-policy-for-sellers — the seller-facing statement of
// the data processing terms a seller accepts), so the match is by that
// slug, falling back to any published row titled '%data processing%'.
// Signing is refused (409) when no addendum is published: there is
// nothing real to sign.
//
// Gate: seller session only (requireSellerSession). The api-access
// seller-type entitlement does NOT apply here — see the named exception
// in @/lib/sellers/integrations. Before 2026-10-25 this route used
// requireApiAccess, which 403'd every seller type except
// manufacturer_brand/supplier (the house seller is first_party, a
// typical marketplace seller is individual_seller/reseller), and the
// title-only match never found the published corpus document — so no
// seller could ever complete the DPA journey.
const MIGRATION = "20261106";

async function loadAll(tenant: string, sellerId: string) {
  return withPg(async (c) => {
    const [decl, acc, addendum] = await Promise.all([
      c.query(
        `SELECT id, data_categories, purposes, subprocessors, retention, created_at, updated_at
           FROM public.seller_data_processing WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
        [tenant, sellerId],
      ),
      c.query(
        `SELECT id, policy_id, version, signer_name, signed_at FROM public.seller_dpa_acceptances
          WHERE tenant_id = $1 AND seller_id = $2::uuid ORDER BY signed_at DESC`,
        [tenant, sellerId],
      ),
      c.query(
        `SELECT id, title, current_version, updated_at FROM public.seller_policies
          WHERE status = 'published' AND (tenant_id = $1 OR tenant_id IS NULL)
            AND (slug = 'data-protection-policy-for-sellers' OR title ILIKE '%data processing%')
          ORDER BY (slug = 'data-protection-policy-for-sellers') DESC, updated_at DESC LIMIT 1`,
        [tenant],
      ),
    ]);
    const a = addendum.rows[0] as Record<string, unknown> | undefined;
    return {
      declaration: (decl.rows[0] as Record<string, unknown>) || null,
      acceptances: acc.rows,
      publishedAddendum: a
        ? { id: a.id, title: a.title, version: a.current_version != null ? String(a.current_version) : null, updated_at: a.updated_at }
        : null,
    };
  });
}

export async function GET() {
  try {
    const gate = await requireSellerSession();
    if (!gate.ok) return gate.res;
    const { tenant, sellerId } = gate.ctx;
    const out = await loadAll(tenant, sellerId);
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out);
  } catch (e) {
    if (isMissingTable(e)) return missingStore(MIGRATION);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to load data processing" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const gate = await requireSellerSession();
    if (!gate.ok) return gate.res;
    const { tenant, sellerId } = gate.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "save_declaration") {
      const rawCats = Array.isArray(body.data_categories) ? body.data_categories.filter((x): x is string => typeof x === "string") : [];
      const cats = rawCats.filter((x) => (DATA_CATEGORIES as readonly string[]).includes(x));
      if (cats.length !== rawCats.length) {
        return NextResponse.json({ error: `data_categories must be drawn from: ${DATA_CATEGORIES.join(", ")}` }, { status: 400 });
      }
      const text = (v: unknown) => (typeof v === "string" ? v.trim() || null : null);
      const out = await withPg(async (c) => {
        const res = await c.query(
          `INSERT INTO public.seller_data_processing (tenant_id, seller_id, data_categories, purposes, subprocessors, retention)
           VALUES ($1, $2::uuid, $3, $4, $5, $6)
           ON CONFLICT (tenant_id, seller_id)
           DO UPDATE SET data_categories = EXCLUDED.data_categories, purposes = EXCLUDED.purposes,
                         subprocessors = EXCLUDED.subprocessors, retention = EXCLUDED.retention, updated_at = now()
           RETURNING id, data_categories, purposes, subprocessors, retention, created_at, updated_at`,
          [tenant, sellerId, cats, text(body.purposes), text(body.subprocessors), text(body.retention)],
        );
        const declaration = res.rows[0] as Record<string, unknown>;
        await writeSellerAudit(c, {
          tenantId: tenant, sellerId, actorType: "seller",
          action: "integration.data_declaration_saved", entityType: "seller_data_processing",
          entityId: typeof declaration.id === "string" ? declaration.id : null,
          afterState: { data_categories: cats }, ipAddress: requestIp(req),
        });
        return { declaration };
      });
      if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      return NextResponse.json({ ok: true, declaration: out.declaration });
    }

    if (action === "sign") {
      const signerName = typeof body.signer_name === "string" ? body.signer_name.trim() : "";
      if (!signerName) return NextResponse.json({ error: "signer_name is required" }, { status: 400 });
      const current = await loadAll(tenant, sellerId);
      if (!current) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      if (!current.publishedAddendum) {
        return NextResponse.json(
          { error: "No data processing addendum has been published yet, so there is nothing to sign. Your declaration stays on file." },
          { status: 409 },
        );
      }
      const addendum = current.publishedAddendum;
      const out = await withPg(async (c) => {
        const res = await c.query(
          `INSERT INTO public.seller_dpa_acceptances (tenant_id, seller_id, policy_id, version, signer_name)
           VALUES ($1, $2::uuid, $3::uuid, $4, $5)
           RETURNING id, policy_id, version, signer_name, signed_at`,
          [tenant, sellerId, addendum.id, addendum.version, signerName],
        );
        const acceptance = res.rows[0] as Record<string, unknown>;
        await writeSellerAudit(c, {
          tenantId: tenant, sellerId, actorType: "seller",
          action: "integration.dpa_signed", entityType: "seller_policy",
          entityId: typeof addendum.id === "string" ? addendum.id : null,
          afterState: { version: addendum.version, signer_name: signerName }, ipAddress: requestIp(req),
        });
        return { acceptance };
      });
      if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      return NextResponse.json({ ok: true, acceptance: out.acceptance }, { status: 201 });
    }

    return NextResponse.json({ error: 'action must be "save_declaration" or "sign"' }, { status: 400 });
  } catch (e) {
    if (isMissingTable(e)) return missingStore(MIGRATION);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to save data processing" }, { status: 500 });
  }
}
