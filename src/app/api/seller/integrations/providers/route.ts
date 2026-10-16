import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import { requireApiAccess, isMissingTable, missingStore, PROVIDER_TYPES } from "@/lib/sellers/integrations";

export const dynamic = "force-dynamic";

// §16.3 Solution Providers — the seller's own connections to external
// providers (shipping / accounting / ERP / marketing). Connect upserts on
// the (tenant, seller, provider_name) unique key; disconnect flips status
// and KEEPS the record — the connection history is an audit trail.
const MIGRATION = "20261100";

export async function GET() {
  try {
    const gate = await requireApiAccess();
    if (!gate.ok) return gate.res;
    const { tenant, sellerId } = gate.ctx;
    const out = await withPg(async (c) => {
      const res = await c.query(
        `SELECT id, provider_name, provider_type, account_ref, status, created_at, updated_at
           FROM public.seller_solution_providers
          WHERE tenant_id = $1 AND seller_id = $2::uuid
          ORDER BY status ASC, provider_name ASC`,
        [tenant, sellerId],
      );
      return { providers: res.rows };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out);
  } catch (e) {
    if (isMissingTable(e)) return missingStore(MIGRATION);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to load providers" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const gate = await requireApiAccess();
    if (!gate.ok) return gate.res;
    const { tenant, sellerId } = gate.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const providerName = typeof body.provider_name === "string" ? body.provider_name.trim() : "";
    const providerType = typeof body.provider_type === "string" ? body.provider_type : "other";
    const accountRef = typeof body.account_ref === "string" ? body.account_ref.trim() || null : null;
    if (!providerName) return NextResponse.json({ error: "provider_name is required" }, { status: 400 });
    if (!(PROVIDER_TYPES as readonly string[]).includes(providerType)) {
      return NextResponse.json({ error: `provider_type must be one of: ${PROVIDER_TYPES.join(", ")}` }, { status: 400 });
    }
    const out = await withPg(async (c) => {
      const res = await c.query(
        `INSERT INTO public.seller_solution_providers (tenant_id, seller_id, provider_name, provider_type, account_ref, status)
         VALUES ($1, $2::uuid, $3, $4, $5, 'connected')
         ON CONFLICT (tenant_id, seller_id, provider_name)
         DO UPDATE SET provider_type = EXCLUDED.provider_type, account_ref = EXCLUDED.account_ref,
                       status = 'connected', updated_at = now()
         RETURNING id, provider_name, provider_type, account_ref, status, created_at, updated_at`,
        [tenant, sellerId, providerName, providerType, accountRef],
      );
      const provider = res.rows[0] as Record<string, unknown>;
      await writeSellerAudit(c, {
        tenantId: tenant, sellerId, actorType: "seller",
        action: "integration.provider_connected", entityType: "seller_solution_provider",
        entityId: typeof provider.id === "string" ? provider.id : null,
        afterState: { provider_name: providerName, provider_type: providerType },
        ipAddress: requestIp(req),
      });
      return { provider };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({ ok: true, provider: out.provider }, { status: 201 });
  } catch (e) {
    if (isMissingTable(e)) return missingStore(MIGRATION);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to connect provider" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const gate = await requireApiAccess();
    if (!gate.ok) return gate.res;
    const { tenant, sellerId } = gate.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
    const out = await withPg(async (c) => {
      const res = await c.query(
        `UPDATE public.seller_solution_providers
            SET status = 'disconnected', updated_at = now()
          WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
          RETURNING id, provider_name, status`,
        [id, tenant, sellerId],
      );
      const provider = res.rows[0] as Record<string, unknown> | undefined;
      if (!provider) return { notFound: true as const };
      await writeSellerAudit(c, {
        tenantId: tenant, sellerId, actorType: "seller",
        action: "integration.provider_disconnected", entityType: "seller_solution_provider",
        entityId: id, afterState: { provider_name: provider.provider_name },
        ipAddress: requestIp(req),
      });
      return { provider };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("notFound" in out) return NextResponse.json({ error: "Provider connection not found" }, { status: 404 });
    return NextResponse.json({ ok: true, provider: out.provider });
  } catch (e) {
    if (isMissingTable(e)) return missingStore(MIGRATION);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to disconnect provider" }, { status: 500 });
  }
}
