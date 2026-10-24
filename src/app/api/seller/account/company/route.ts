import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// GET/PATCH /api/seller/account/company (§12.2 Company Info) — the
// seller's legal-entity record WITHOUT onboarding side effects.
//
// Why this route exists: Company Info used to save through
// POST /api/seller/onboarding with the legacy step keys
// "business-verification" / "tax-identity". That was wrong three ways:
//   · every save filed a brand-new business_verification task and
//     rewrote the partner application — a record edit is not a KYC
//     filing;
//   · the legacy keys canonicalize onto wizard steps 4 and 9, so a
//     company-info save silently marked those onboarding steps
//     completed without their packets ever being filed;
//   · the page read address keys (address/city/state/zip) from the
//     legacy row while the wizard writes the canonical step-4 row
//     (business_address), so the address never round-tripped.
//
// This route is the honest split:
//   · legal name and tax ID last-four live on the sellers row (the
//     same PATCH /api/seller/account whitelist fields);
//   · the business address lives in the canonical step-4 onboarding
//     state's data (sellers has no address column — verified against
//     the live schema), merged in place WITHOUT touching the step's
//     status and WITHOUT filing any verification task;
//   · a tax ID CHANGE additionally files one tax_verification task so
//     the review desk re-checks the new identity — the one real
//     re-verification signal a company edit should produce.

interface AddressParts {
  address: string;
  city: string;
  state: string;
  zip: string;
  business_address: string;
}

function partsFromData(data: Record<string, unknown> | null | undefined): AddressParts | null {
  if (!data || typeof data !== "object") return null;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const address = s(data.address);
  const city = s(data.city);
  const state = s(data.state);
  const zip = s(data.zip);
  const composed = s(data.business_address);
  if (!address && !city && !state && !zip && !composed) return null;
  return {
    address,
    city,
    state,
    zip,
    business_address:
      composed ||
      [address, city, [state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", "),
  };
}

function compose(parts: Omit<AddressParts, "business_address">): string {
  return [parts.address, parts.city, [parts.state, parts.zip].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
}

export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;

    const out = await withPg(async (c) => {
      const res = await c.query(
        `SELECT step, data FROM public.seller_onboarding_state
          WHERE tenant_id = $1 AND seller_id = $2::uuid
            AND step IN ('step-4', 'business-verification', 'step-2')
          ORDER BY updated_at DESC`,
        [tenant, sellerId],
      );
      const byStep = new Map<string, Record<string, unknown>>();
      for (const row of res.rows as { step: string; data: unknown }[]) {
        if (!byStep.has(row.step) && row.data && typeof row.data === "object") {
          byStep.set(row.step, row.data as Record<string, unknown>);
        }
      }
      // Canonical step-4 first, then the legacy row older saves wrote,
      // then step-2's single-string business address.
      const parts =
        partsFromData(byStep.get("step-4")) ||
        partsFromData(byStep.get("business-verification")) ||
        partsFromData(byStep.get("step-2")) ||
        { address: "", city: "", state: "", zip: "", business_address: "" };
      return parts;
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({
      legal_name: (seller.legal_name as string | null) ?? null,
      tax_id_last4: (seller.tax_id_last4 as string | null) ?? null,
      ...out,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load company info" },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : null);
    const legalName = str(body.legal_name);
    const taxRaw = str(body.tax_id);
    const taxLast4 = taxRaw ? taxRaw.replace(/\D/g, "").slice(-4) : null;
    if (taxRaw && !taxLast4) {
      return NextResponse.json({ error: "tax_id must contain at least one digit" }, { status: 400 });
    }
    const hasAddress =
      body.address !== undefined || body.city !== undefined || body.state !== undefined || body.zip !== undefined;
    const parts = {
      address: str(body.address) ?? "",
      city: str(body.city) ?? "",
      state: str(body.state) ?? "",
      zip: str(body.zip) ?? "",
    };
    if (legalName === null && !taxLast4 && !hasAddress) {
      return NextResponse.json({ error: "No updatable fields supplied" }, { status: 400 });
    }
    const taxChanged = !!taxLast4 && taxLast4 !== String(seller.tax_id_last4 ?? "");

    // Tax identity changes are the store owner's alone. A team member
    // with Account access (an employee keeping company details current)
    // can edit the rest of this surface, but the taxpayer identity the
    // store reports under changes only from the owner's own session.
    if (
      taxChanged &&
      !(sc.ctx.access.kind === "owner" || sc.ctx.access.role === "owner")
    ) {
      return NextResponse.json(
        { error: "Only the store owner can change the tax identity." },
        { status: 403 },
      );
    }

    const out = await withPg(async (c) => {
      if (legalName !== null || taxLast4) {
        const sets: string[] = [];
        const params: unknown[] = [];
        if (legalName !== null) {
          params.push(legalName);
          sets.push(`legal_name = $${params.length}`);
        }
        if (taxLast4) {
          params.push(taxLast4);
          sets.push(`tax_id_last4 = $${params.length}`);
        }
        params.push(sellerId, tenant);
        await c.query(
          `UPDATE public.sellers SET ${sets.join(", ")}, updated_at = now()
            WHERE id = $${params.length - 1}::uuid AND tenant_id = $${params.length}`,
          params,
        );
      }

      if (hasAddress) {
        // Merge into the canonical step-4 state row in place. The
        // step's status is never touched: editing an address neither
        // completes nor un-completes business verification.
        const existing = await c.query(
          `SELECT id, data FROM public.seller_onboarding_state
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND step = 'step-4'
            LIMIT 1`,
          [tenant, sellerId],
        );
        const current =
          existing.rows[0]?.data && typeof existing.rows[0].data === "object"
            ? (existing.rows[0].data as Record<string, unknown>)
            : {};
        const merged: Record<string, unknown> = {
          ...current,
          ...parts,
          business_address: compose(parts),
        };
        if (legalName !== null) merged.legalName = legalName;
        if (existing.rows[0]) {
          await c.query(
            `UPDATE public.seller_onboarding_state
                SET data = $1::jsonb, updated_at = now()
              WHERE id = $2::uuid`,
            [JSON.stringify(merged), String(existing.rows[0].id)],
          );
        } else {
          await c.query(
            `INSERT INTO public.seller_onboarding_state (tenant_id, seller_id, step, status, data)
             VALUES ($1, $2::uuid, 'step-4', 'in_progress', $3::jsonb)`,
            [tenant, sellerId, JSON.stringify(merged)],
          );
        }
      } else if (legalName !== null) {
        // Keep the step-4 packet's legal name in sync when it exists.
        const existing = await c.query(
          `SELECT id, data FROM public.seller_onboarding_state
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND step = 'step-4'
            LIMIT 1`,
          [tenant, sellerId],
        );
        if (existing.rows[0]?.data && typeof existing.rows[0].data === "object") {
          const merged = {
            ...(existing.rows[0].data as Record<string, unknown>),
            legalName,
          };
          await c.query(
            `UPDATE public.seller_onboarding_state
                SET data = $1::jsonb, updated_at = now()
              WHERE id = $2::uuid`,
            [JSON.stringify(merged), String(existing.rows[0].id)],
          );
        }
      }

      let taxTaskFiled = false;
      if (taxChanged) {
        await c.query(
          `INSERT INTO public.verification_tasks
             (tenant_id, seller_id, task_type, status, notes)
           VALUES ($1, $2::uuid, 'tax_verification', 'pending', $3)`,
          [
            tenant,
            sellerId,
            `Tax identity changed from Company Info. New tax ID on file ends in ${taxLast4} (last four only). Filed for re-verification.`,
          ],
        );
        taxTaskFiled = true;
      }

      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "account.company_info_saved",
        entityType: "sellers",
        entityId: sellerId,
        afterState: {
          legal_name: legalName,
          tax_id_changed: taxChanged,
          address_updated: hasAddress,
        },
        ipAddress: requestIp(req),
      });
      return { taxTaskFiled };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({ ok: true, tax_reverification_filed: out.taxTaskFiled });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save company info" },
      { status: 500 },
    );
  }
}
