import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// /api/seller/advertising/destinations — the SEM leg (§15.5): where a
// campaign's ads point. Rows live in public.seller_ad_destinations
// (migration 20261081), each tied to one of the seller's OWN campaigns.
// GET ?format=csv returns the same rows as a downloadable export
// artifact — the handoff a seller takes to whatever ad channel they
// run. There is NO third-party ads-platform integration here and none
// is implied: this is the seller's real stored record, nothing more.
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function tableExists(c: any, name: string): Promise<boolean> {
  const t = await c.query(
    `SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = $1 LIMIT 1`,
    [name],
  );
  return t.rows.length > 0;
}

const NOT_PROVISIONED = {
  error:
    "Ad destination storage isn't provisioned yet — the platform migration for SEM destinations hasn't been applied. Nothing was saved.",
  provisioned: false,
};

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      if (!(await tableExists(c, "seller_ad_destinations"))) {
        return { provisioned: false as const, destinations: [] as Record<string, unknown>[] };
      }
      const res = await c.query(
        `SELECT d.id, d.campaign_id, cmp.name AS campaign_name, cmp.campaign_type AS campaign_type,
                cmp.status AS campaign_status, d.destination_url, d.headline,
                d.description, d.created_at, d.updated_at
           FROM public.seller_ad_destinations d
           JOIN public.seller_ad_campaigns cmp
             ON cmp.id = d.campaign_id AND cmp.tenant_id = d.tenant_id AND cmp.seller_id = d.seller_id
          WHERE d.tenant_id = $1 AND d.seller_id = $2::uuid
          ORDER BY d.created_at DESC
          LIMIT 200`,
        [tenant, sellerId],
      );
      return { provisioned: true as const, destinations: res.rows as Record<string, unknown>[] };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });

    if (req.nextUrl.searchParams.get("format") === "csv") {
      if (!out.provisioned) return NextResponse.json(NOT_PROVISIONED, { status: 503 });
      const header = "campaign,campaign_type,campaign_status,destination_url,headline,description,created_at";
      const lines = out.destinations.map((d) =>
        [d.campaign_name, d.campaign_type, d.campaign_status, d.destination_url, d.headline, d.description, d.created_at]
          .map(csvCell)
          .join(","),
      );
      return new NextResponse([header, ...lines].join("\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="sem-destinations.csv"',
        },
      });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load destinations" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const campaignId = typeof body.campaign_id === "string" ? body.campaign_id : "";
    if (!campaignId) return NextResponse.json({ error: "A campaign is required" }, { status: 400 });
    const url = typeof body.destination_url === "string" ? body.destination_url.trim() : "";
    if (!url) return NextResponse.json({ error: "A destination URL is required" }, { status: 400 });
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return NextResponse.json({ error: "Destination must be a valid URL" }, { status: 400 });
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return NextResponse.json({ error: "Destination URL must start with http:// or https://" }, { status: 400 });
    }
    const headline = typeof body.headline === "string" ? body.headline.trim() || null : null;
    const description = typeof body.description === "string" ? body.description.trim() || null : null;

    const out = await withPg(async (c) => {
      if (!(await tableExists(c, "seller_ad_destinations"))) return { notProvisioned: true as const };
      const cmp = await c.query(
        `SELECT id, campaign_type FROM public.seller_ad_campaigns
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid LIMIT 1`,
        [tenant, sellerId, campaignId],
      );
      if (!cmp.rows[0]) return { error: "Campaign not found", status: 404 as const };
      const ins = await c.query(
        `INSERT INTO public.seller_ad_destinations
           (tenant_id, seller_id, campaign_id, destination_url, headline, description)
         VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6)
         RETURNING id, campaign_id, destination_url, headline, description, created_at, updated_at`,
        [tenant, sellerId, campaignId, url, headline, description],
      );
      const row = ins.rows[0];
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "ad_destination.created",
        entityType: "seller_ad_destination",
        entityId: row?.id ? String(row.id) : null,
        afterState: { campaign_id: campaignId, destination_url: url },
        ipAddress: requestIp(req),
      });
      return { destination: row };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("notProvisioned" in out) return NextResponse.json(NOT_PROVISIONED, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true, destination: out.destination });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to create destination" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const id = req.nextUrl.searchParams.get("id") || "";
    if (!id) return NextResponse.json({ error: "A destination id is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      if (!(await tableExists(c, "seller_ad_destinations"))) return { notProvisioned: true as const };
      const del = await c.query(
        `DELETE FROM public.seller_ad_destinations
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid
          RETURNING id`,
        [tenant, sellerId, id],
      );
      if (!del.rows[0]) return { error: "Destination not found", status: 404 as const };
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "ad_destination.deleted",
        entityType: "seller_ad_destination",
        entityId: id,
        ipAddress: requestIp(req),
      });
      return { deleted: true as const };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("notProvisioned" in out) return NextResponse.json(NOT_PROVISIONED, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true, deleted: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to delete destination" },
      { status: 500 },
    );
  }
}
