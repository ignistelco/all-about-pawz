import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { getActorIdFromRequest } from "@/lib/quick-actions/audit";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// J6 · AI Disclosures — public.ai_disclosures (created live, migration
// record 20261061; the data graph's J6 store: Seller + Customer + Telemed,
// each sees own). Registry rows are PLATFORM records (tenant_id NULL): a
// disclosure is authored once, per audience — tag is the feature tag the
// surfaces key on (e.g. pawzsly-ai-tele-triage), body is the disclosure
// copy, version bumps on edit (the ai_prompts idiom), status
// active/archived.
//
// ACCEPTANCE LOG: seller acknowledgments are recorded in
// public.seller_ai_disclosures (feature-keyed, wired on the seller track)
// and read back here. There is NO customer or telemedicine acknowledgment
// store — the Pawzsly disclosure ships as interface copy with no recorded
// acceptance act — and this route says so on its face rather than serving
// an empty table as if it were the whole log.

const AUDIENCES = ["seller", "customer", "telemedicine"];
const COLS = `id, tenant_id, tag, audience, title, body, version, status, created_at, updated_at`;

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("ai_ops", "read");
  if (denied) return denied;
  const tenant = resolveTenantId(req);
  try {
    const out = await withPg(async (c) => {
      const { rows: disclosures } = await c.query(
        `SELECT ${COLS} FROM public.ai_disclosures
          WHERE tenant_id IS NULL OR tenant_id = $1
          ORDER BY audience, tag, version DESC LIMIT 300`,
        [tenant],
      );
      const { rows: acceptanceLog } = await c.query(
        `SELECT d.id, d.feature, d.acknowledged_at, d.seller_id, s.business_name AS seller_name
           FROM public.seller_ai_disclosures d
           LEFT JOIN public.sellers s ON s.id = d.seller_id
          WHERE d.tenant_id = $1
          ORDER BY d.acknowledged_at DESC LIMIT 300`,
        [tenant],
      );
      return {
        disclosures,
        acceptanceLog,
        acceptanceNote:
          "Seller acknowledgments are recorded in seller_ai_disclosures (feature-keyed). No customer or telemedicine acknowledgment store exists — the Pawzsly disclosure renders as interface copy (tag pawzsly-ai-tele-triage) with no recorded acceptance act.",
      };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "ai disclosures list failed" }, { status: 500 });
  }
}

// POST /api/admin/ai-ops/disclosures -> author a disclosure (platform record)
export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("ai_ops", "write");
  if (denied) return denied;
  const b = await req.json().catch(() => ({}));
  const tenant = resolveTenantId(req);
  const tag = String(b.tag || "").trim();
  const audience = String(b.audience || "").trim();
  if (!tag) return NextResponse.json({ error: "tag is required (the feature tag the surfaces key on)" }, { status: 400 });
  if (!AUDIENCES.includes(audience)) {
    return NextResponse.json({ error: `audience must be one of: ${AUDIENCES.join(", ")}` }, { status: 400 });
  }
  const title = b.title ? String(b.title) : null;
  const body = b.body ? String(b.body) : null;
  const actorId = await getActorIdFromRequest(req).catch(() => null);
  try {
    const out = await withPg(async (c) => {
      const { rows } = await c.query(
        `INSERT INTO public.ai_disclosures (tenant_id, tag, audience, title, body, version, status)
         VALUES (NULL, $1, $2, $3, $4, 1, 'active') RETURNING ${COLS}`,
        [tag, audience, title, body],
      );
      await writeSellerAudit(c, {
        tenantId: tenant,
        actorId,
        action: "ai_disclosure.created",
        entityType: "ai_disclosure",
        entityId: rows[0].id,
        afterState: { tag, audience },
        ipAddress: requestIp(req),
      });
      return { disclosure: rows[0] };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out, { status: 201 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "ai disclosure create failed" }, { status: 500 });
  }
}
