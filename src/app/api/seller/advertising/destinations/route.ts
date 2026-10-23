import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import { getCurrentUser } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// /api/seller/advertising/destinations — the SEM leg (§15.5): where a
// campaign's ads point. Rows live in public.seller_ad_destinations
// (migration 20261081), each tied to one of the seller's OWN campaigns.
// GET ?format=csv returns the same rows as a downloadable export
// artifact — the handoff a seller takes to whatever ad channel they
// run. There is NO third-party ads-platform integration here and none
// is implied: this is the seller's real stored record, nothing more.
//
// Ads v2 finish (20261166): seller campaigns are v2 ad_campaigns rows
// (bigint) since the v2 rebuild, so destinations split by engine:
// legacy rows carry campaign_id (uuid -> seller_ad_campaigns, the
// seller-door mini-system's store, still live for those campaigns)
// and v2 rows carry campaign_v2_id (bigint -> ad_campaigns, owned by
// the seller's ad_advertisers row). GET merges both legs and flags
// each row `engine`; POST accepts either reference (v2 preferred —
// the campaigns list the picker reads is all v2 now). Until 20261166
// applies, the v2 leg detects its missing column and steps aside,
// exactly like the not-provisioned path below.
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
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function columnExists(c: any, table: string, column: string): Promise<boolean> {
  const t = await c.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2 LIMIT 1`,
    [table, column],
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
    const user = await getCurrentUser().catch(() => null);
    const out = await withPg(async (c) => {
      if (!(await tableExists(c, "seller_ad_destinations"))) {
        return { provisioned: false as const, destinations: [] as Record<string, unknown>[] };
      }
      const res = await c.query(
        `SELECT d.id, d.campaign_id, NULL::bigint AS campaign_v2_id,
                'legacy' AS engine,
                cmp.name AS campaign_name, cmp.campaign_type AS campaign_type,
                cmp.status AS campaign_status, d.destination_url, d.headline,
                d.description, d.created_at, d.updated_at
           FROM public.seller_ad_destinations d
           JOIN public.seller_ad_campaigns cmp
             ON cmp.id = d.campaign_id AND cmp.tenant_id = d.tenant_id AND cmp.seller_id = d.seller_id
          WHERE d.tenant_id = $1 AND d.seller_id = $2::uuid
            AND d.campaign_id IS NOT NULL
          ORDER BY d.created_at DESC
          LIMIT 200`,
        [tenant, sellerId],
      );
      const destinations = res.rows as Record<string, unknown>[];
      // V2 leg (20261166): rows whose campaign is a v2 ad_campaigns
      // row owned by the seller's advertiser account.
      if (user && (await columnExists(c, "seller_ad_destinations", "campaign_v2_id"))) {
        const v2 = await c.query(
          `SELECT d.id, NULL::uuid AS campaign_id, d.campaign_v2_id,
                  'v2' AS engine,
                  cmp.name AS campaign_name, t.code AS campaign_type,
                  cmp.status AS campaign_status, d.destination_url, d.headline,
                  d.description, d.created_at, d.updated_at
             FROM public.seller_ad_destinations d
             JOIN public.ad_campaigns cmp ON cmp.id = d.campaign_v2_id
             JOIN public.ad_tiers t ON t.id = cmp.tier_id
             JOIN public.ad_advertisers a ON a.id = cmp.advertiser_id
            WHERE d.tenant_id = $1 AND d.seller_id = $2::uuid
              AND d.campaign_v2_id IS NOT NULL
              AND a.user_id = $3::uuid
            ORDER BY d.created_at DESC
            LIMIT 200`,
          [tenant, sellerId, user.id],
        );
        destinations.push(...(v2.rows as Record<string, unknown>[]));
        destinations.sort((a, b) =>
          String(b.created_at).localeCompare(String(a.created_at)),
        );
      }
      return { provisioned: true as const, destinations: destinations.slice(0, 200) };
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

    // V2 reference: campaign_v2_id, or an all-digits campaign_id (the
    // campaigns list the picker reads returns v2 bigint ids as
    // strings). Anything else is a legacy uuid reference.
    const v2Raw = body.campaign_v2_id ?? body.campaign_id;
    const campaignV2Id =
      v2Raw != null && /^\d+$/.test(String(v2Raw)) ? String(v2Raw) : "";
    const campaignId = campaignV2Id
      ? ""
      : typeof body.campaign_id === "string"
        ? body.campaign_id
        : "";
    if (!campaignId && !campaignV2Id) return NextResponse.json({ error: "A campaign is required" }, { status: 400 });
    const user = campaignV2Id ? await getCurrentUser().catch(() => null) : null;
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
      if (campaignV2Id) {
        if (!(await columnExists(c, "seller_ad_destinations", "campaign_v2_id"))) {
          return {
            error: "Destinations for Ad Center campaigns aren't provisioned yet — the platform migration (20261166) hasn't been applied. Nothing was saved.",
            status: 503 as const,
          };
        }
        if (!user) return { error: "unauthorized", status: 401 as const };
        const cmp = await c.query(
          `SELECT cmp.id FROM public.ad_campaigns cmp
             JOIN public.ad_advertisers a ON a.id = cmp.advertiser_id
            WHERE cmp.id = $1::bigint AND a.user_id = $2::uuid LIMIT 1`,
          [campaignV2Id, user.id],
        );
        if (!cmp.rows[0]) return { error: "Campaign not found", status: 404 as const };
        const ins = await c.query(
          `INSERT INTO public.seller_ad_destinations
             (tenant_id, seller_id, campaign_v2_id, destination_url, headline, description)
           VALUES ($1, $2::uuid, $3::bigint, $4, $5, $6)
           RETURNING id, campaign_id, campaign_v2_id, destination_url, headline, description, created_at, updated_at`,
          [tenant, sellerId, campaignV2Id, url, headline, description],
        );
        const row = ins.rows[0];
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorType: "seller",
          action: "ad_destination.created",
          entityType: "seller_ad_destination",
          entityId: row?.id ? String(row.id) : null,
          afterState: { campaign_v2_id: campaignV2Id, destination_url: url },
          ipAddress: requestIp(req),
        });
        return { destination: row };
      }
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
