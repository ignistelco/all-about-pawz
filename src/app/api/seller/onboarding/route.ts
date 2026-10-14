import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// GET /api/seller/onboarding — the seller's onboarding record: the active
// flow definition for the tenant and the seller's own per-step state
// (seller_onboarding_state). POST saves one step's data — this is the
// write the admin onboarding queue reads (data graph A1/A2: seller submits
// → admin reviews → admin activates).
//
// Step side effects, all on the seller's OWN rows:
//  - business-verification / tax-identity: a seller_verification_requests
//    row is filed (status 'submitted', documents as submitted metadata) so
//    the admin verification queue sees real evidence, and the tax step
//    stamps sellers.tax_id_last4. Only the LAST FOUR of a tax id are ever
//    stored — the client strips the rest before sending, and this route
//    only reads `tax_id_last4`.
//  - bank-info: a seller_payment_methods row is created from the account's
//    last four digits only (full account/routing numbers are never
//    accepted or stored by this route).
const VERIFICATION_STEPS: Record<string, string> = {
  "business-verification": "business",
  "tax-identity": "tax",
};

export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [flowsRes, stateRes] = await Promise.all([
        c.query(
          `SELECT id, name, steps FROM public.seller_onboarding_flows
            WHERE tenant_id = $1 AND is_active = true
            ORDER BY created_at DESC LIMIT 1`,
          [tenant],
        ),
        c.query(
          `SELECT step, status, data, updated_at
             FROM public.seller_onboarding_state
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY updated_at ASC`,
          [tenant, sellerId],
        ),
      ]);
      return { flow: flowsRes.rows[0] || null, state: stateRes.rows };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load onboarding" },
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
    const step = typeof body.step === "string" ? body.step.trim() : "";
    const status = typeof body.status === "string" ? body.status : "completed";
    const data =
      body.data && typeof body.data === "object" && !Array.isArray(body.data)
        ? (body.data as Record<string, unknown>)
        : {};
    if (!step) {
      return NextResponse.json({ error: "step is required" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      const existing = await c.query(
        `SELECT id FROM public.seller_onboarding_state
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND step = $3
          LIMIT 1`,
        [tenant, sellerId, step],
      );
      if (existing.rows[0]) {
        await c.query(
          `UPDATE public.seller_onboarding_state
              SET status = $1, data = $2::jsonb, updated_at = now()
            WHERE id = $3::uuid`,
          [status, JSON.stringify(data), (existing.rows[0] as { id: string }).id],
        );
      } else {
        await c.query(
          `INSERT INTO public.seller_onboarding_state
             (tenant_id, seller_id, step, status, data)
           VALUES ($1, $2::uuid, $3, $4, $5::jsonb)`,
          [tenant, sellerId, step, status, JSON.stringify(data)],
        );
      }

      const requestType = VERIFICATION_STEPS[step];
      if (requestType) {
        const documents = Array.isArray(data.documents) ? data.documents : [];
        await c.query(
          `INSERT INTO public.seller_verification_requests
             (tenant_id, seller_id, request_type, status, documents, notes)
           VALUES ($1, $2::uuid, $3, 'submitted', $4::jsonb, $5)`,
          [
            tenant,
            sellerId,
            requestType,
            JSON.stringify(documents),
            typeof data.legalName === "string" ? data.legalName : null,
          ],
        );
        if (step === "tax-identity") {
          const last4 =
            typeof data.tax_id_last4 === "string" ? data.tax_id_last4.replace(/\D/g, "").slice(-4) : "";
          if (last4) {
            await c.query(
              `UPDATE public.sellers SET tax_id_last4 = $1, updated_at = now()
                WHERE id = $2::uuid AND tenant_id = $3`,
              [last4, sellerId, tenant],
            );
          }
        }
      }

      if (step === "bank-info") {
        const last4 =
          typeof data.account_last4 === "string"
            ? data.account_last4.replace(/\D/g, "").slice(-4)
            : "";
        if (last4) {
          await c.query(
            `UPDATE public.seller_payment_methods SET is_default = false
              WHERE tenant_id = $1 AND seller_id = $2::uuid AND is_default = true`,
            [tenant, sellerId],
          );
          await c.query(
            `INSERT INTO public.seller_payment_methods
               (tenant_id, seller_id, type, label, last4, is_default)
             VALUES ($1, $2::uuid, 'bank', $3, $4, true)`,
            [
              tenant,
              sellerId,
              typeof data.bank_label === "string" && data.bank_label
                ? data.bank_label
                : "Bank account",
              last4,
            ],
          );
        }
      }

      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "onboarding.step_saved",
        entityType: "seller_onboarding_state",
        afterState: { step, status },
        ipAddress: requestIp(req),
      });

      return { saved: true as const };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json({ ok: true, step, status });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save onboarding step" },
      { status: 500 },
    );
  }
}
