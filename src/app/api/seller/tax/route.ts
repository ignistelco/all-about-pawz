import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError, scopedRows, sellerSectionGuard } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// GET /api/seller/tax — the seller's tax position from the real
// stores: their tax identity tail (sellers.tax_id_last4), their tax
// documents (seller_tax_documents — 1099s and filings the platform
// issues), their exemption certificates (seller_tax_exemptions), the
// tenant's active tax rules (acct_tax_rules — carried rates are
// PERCENTS: the live Tennessee state rule reads 7.000 = 7%), and the
// tenant's sales-tax remittance filings (seller_tax_remittance_filings
// — filed by the platform per jurisdiction; the table carries no
// seller_id, so filings are tenant-level record, labeled as such).
export async function GET() {
  const denied = await sellerSectionGuard("tax");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;
    // Tax identity is the owner's setting, not a Money surface: team
    // members (an AP employee opens this section for classifications,
    // filings, and documents) never receive the identity tail. Only
    // the store owner — direct access, or the team role 'owner' —
    // sees it. Everything else in this payload is section business.
    const ownerView =
      sc.ctx.access.kind === "owner" || sc.ctx.access.role === "owner";

    const out = await withPg(async (c) => {
      const [documents, exemptions, rulesRes, filingsRes] = await Promise.all([
        scopedRows(c, "seller_tax_documents", sellerId),
        scopedRows(c, "seller_tax_exemptions", sellerId),
        c.query(
          `SELECT id, jurisdiction, tax_type, state_code, rate, tax_code,
                  classification, auto_calc, is_active
             FROM public.acct_tax_rules
            WHERE tenant_id = $1
            ORDER BY jurisdiction, tax_type`,
          [tenant],
        ),
        c.query(
          `SELECT id, jurisdiction, period_start, period_end, tax_collected,
                  amount_remitted, filed_at, confirmation_number, status
             FROM public.seller_tax_remittance_filings
            WHERE tenant_id = $1
            ORDER BY period_start DESC
            LIMIT 100`,
          [tenant],
        ),
      ]);
      return {
        taxIdLast4: ownerView
          ? ((seller as Record<string, unknown>).tax_id_last4 ?? null)
          : null,
        identityOwnerOnly: !ownerView,
        documents,
        exemptions,
        rules: rulesRes.rows as Record<string, unknown>[],
        filings: filingsRes.rows as Record<string, unknown>[],
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load tax data" },
      { status: 500 },
    );
  }
}

const EXEMPTION_TYPES = ["resale", "nonprofit", "government", "tribal", "other"] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function optDate(v: unknown): string | null | "bad" {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v);
  return DATE_RE.test(s) && !Number.isNaN(Date.parse(s)) ? s : "bad";
}

// POST /api/seller/tax — { action: "file_exemption", ... } files a
// tax-exemption certificate for THIS seller into seller_tax_exemptions
// with status 'pending_review' (the register's vocabulary — the admin
// tax desk reviews and activates it; a seller filing never activates
// itself). The filing is audit-logged like every seller money/tax
// write. Tax identity (tax_id_last4) is NOT written here: its writer is
// the account Company Info surface, which stores last-four only.
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("tax");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    if (body.action !== "file_exemption") {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
    const exemptionType = String(body.exemption_type || "");
    if (!EXEMPTION_TYPES.includes(exemptionType as (typeof EXEMPTION_TYPES)[number])) {
      return NextResponse.json(
        { error: `exemption_type must be one of: ${EXEMPTION_TYPES.join(", ")}` },
        { status: 400 },
      );
    }
    const certificateRef = String(body.certificate_ref || "").trim().slice(0, 200);
    if (!certificateRef) {
      return NextResponse.json({ error: "certificate_ref is required" }, { status: 400 });
    }
    const jurisdiction = String(body.jurisdiction || "").trim().slice(0, 200) || null;
    const notes = String(body.notes || "").trim().slice(0, 1000) || null;
    const validFrom = optDate(body.valid_from);
    const validTo = optDate(body.valid_to);
    if (validFrom === "bad" || validTo === "bad") {
      return NextResponse.json({ error: "valid_from / valid_to must be YYYY-MM-DD dates" }, { status: 400 });
    }
    if (validFrom && validTo && validTo < validFrom) {
      return NextResponse.json({ error: "valid_to must be on or after valid_from" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      const ins = await c.query(
        `INSERT INTO public.seller_tax_exemptions
           (tenant_id, seller_id, exemption_type, certificate_ref, jurisdiction,
            valid_from, valid_to, status, notes, updated_at)
         VALUES ($1, $2::uuid, $3, $4, $5, $6::date, $7::date, 'pending_review', $8, now())
         RETURNING id, exemption_type, certificate_ref, jurisdiction,
                   valid_from, valid_to, status, created_at`,
        [tenant, sellerId, exemptionType, certificateRef, jurisdiction, validFrom, validTo, notes],
      );
      const row = ins.rows[0] as Record<string, unknown>;
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorId: null,
        actorType: "seller",
        action: "tax.exemption_filed",
        entityType: "seller_tax_exemption",
        entityId: String(row.id),
        afterState: {
          exemption_type: exemptionType,
          certificate_ref: certificateRef,
          jurisdiction,
          valid_from: validFrom,
          valid_to: validTo,
          status: "pending_review",
        },
        ipAddress: requestIp(req),
      });
      return row;
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json({ ok: true, exemption: out }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to file exemption" },
      { status: 500 },
    );
  }
}
