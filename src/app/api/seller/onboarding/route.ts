import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// GET /api/seller/onboarding — the seller's onboarding record: the active
// flow definition for the tenant, the seller's own per-step state
// (seller_onboarding_state), their verification tasks (verification_tasks
// — the platform's verification workflow; entity_type 'seller'), and their
// application record (seller_partner_applications, linked by seller_id).
//
// POST saves one step's data (Tree A steps: step-1…step-10; legacy slugs
// map onto the same effects). This is the write the admin onboarding queue
// reads (data graph A1/A2: seller submits → admin reviews → admin
// activates). Step side effects, all on the seller's OWN rows:
//  - Business verification (step-4): the bank-grade KYC filing — a
//    verification_tasks row (task_type 'business_verification', the packet
//    the admin verification review works), sellers.seller_type stamped
//    with the seller's classification, and the application record upserted
//    (primary products, brand names, capacity, platforms, social,
//    purchase orders in its metadata).
//  - Tax (step-9): sellers.tax_id_last4 stamped (last four ONLY — full
//    numbers are stripped client-side and scrubbed again here), plus a
//    'tax_verification' task when documents are filed.
//  - Bank details (step-3): a seller_payment_methods row from the last
//    four digits only.
// NOTE: there is no seller_verification_requests table in the live
// schema (verified 2026-10-14) — verification_tasks is the real store.
const SELLER_TYPES = ["manufacturer_brand", "supplier", "reseller", "drop_shipper"] as const;

const KYC_STEPS = new Set(["step-4", "business-verification"]);
const TAX_STEPS = new Set(["step-9", "tax-identity"]);
const BANK_STEPS = new Set(["step-3", "bank-info"]);

export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [flowsRes, stateRes, tasksRes, appRes] = await Promise.all([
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
        c.query(
          `SELECT id, task_type, status, metadata, notes, created_at, updated_at
             FROM public.verification_tasks
            WHERE tenant_id = $1 AND entity_type = 'seller' AND entity_id = $2::uuid
            ORDER BY created_at DESC
            LIMIT 50`,
          [tenant, sellerId],
        ),
        c.query(
          `SELECT id, business_name, contact_name, email, phone, website,
                  product_categories, production_capacity, brand_names,
                  partner_type, status, metadata, created_at, updated_at
             FROM public.seller_partner_applications
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY created_at DESC
            LIMIT 1`,
          [tenant, sellerId],
        ),
      ]);
      return {
        flow: flowsRes.rows[0] || null,
        state: stateRes.rows,
        verificationTasks: tasksRes.rows,
        application: appRes.rows[0] || null,
      };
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
    const { tenant, sellerId, seller } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const step = typeof body.step === "string" ? body.step.trim() : "";
    const status = typeof body.status === "string" ? body.status : "completed";
    const rawData =
      body.data && typeof body.data === "object" && !Array.isArray(body.data)
        ? (body.data as Record<string, unknown>)
        : {};
    // Defense in depth: the client strips full tax/bank identifiers to
    // last-four before sending, but nothing full-length is ever STORED —
    // scrub here too so a non-browser caller can't land a full number in
    // the step record, a verification task, or the application.
    const data: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(rawData)) {
      const lower = key.toLowerCase();
      if (typeof value === "string" && (lower.includes("taxid") || lower === "tax_id")) {
        data.tax_id_last4 = value.replace(/\D/g, "").slice(-4);
      } else if (typeof value === "string" && lower.includes("accountnumber")) {
        data.account_last4 = value.replace(/\D/g, "").slice(-4);
      } else if (typeof value === "string" && lower.includes("routing")) {
        data.routing_last4 = value.replace(/\D/g, "").slice(-4);
      } else {
        data[key] = value;
      }
    }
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

      const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
      const documents = Array.isArray(data.documents) ? data.documents : [];

      if (KYC_STEPS.has(step)) {
        // The verification packet the admin review works from.
        await c.query(
          `INSERT INTO public.verification_tasks
             (tenant_id, entity_type, entity_id, task_type, status, metadata)
           VALUES ($1, 'seller', $2::uuid, 'business_verification', 'pending', $3::jsonb)`,
          [
            tenant,
            sellerId,
            JSON.stringify({
              documents,
              seller_type: str(data.seller_type),
              legal_name: str(data.legalName) || str(data.legal_name),
              submitted_via: "seller_onboarding_step_4",
            }),
          ],
        );

        // Seller type is a persisted classification on the seller record —
        // the admin sellers queue segments and reviews by it.
        const sellerType = str(data.seller_type);
        if (sellerType && (SELLER_TYPES as readonly string[]).includes(sellerType)) {
          await c.query(
            `UPDATE public.sellers SET seller_type = $1, updated_at = now()
              WHERE id = $2::uuid AND tenant_id = $3`,
            [sellerType, sellerId, tenant],
          );
        }

        // The tax ID filed with the packet stamps the record's last four.
        const kycLast4 =
          typeof data.tax_id_last4 === "string" ? data.tax_id_last4.replace(/\D/g, "").slice(-4) : "";
        if (kycLast4) {
          await c.query(
            `UPDATE public.sellers SET tax_id_last4 = $1, updated_at = now()
              WHERE id = $2::uuid AND tenant_id = $3`,
            [kycLast4, sellerId, tenant],
          );
        }

        // The application record: upsert by seller_id, merging the
        // business facts (platforms / social / purchase orders ride in
        // metadata; primary products / brands / capacity are columns).
        const appMeta: Record<string, unknown> = {};
        if (Array.isArray(data.platforms)) appMeta.platforms = data.platforms;
        if (data.social && typeof data.social === "object") appMeta.social = data.social;
        if (Array.isArray(data.purchase_orders)) appMeta.purchase_orders = data.purchase_orders;
        if (str(data.entity_type)) appMeta.entity_type = str(data.entity_type);

        const appExisting = await c.query(
          `SELECT id, metadata FROM public.seller_partner_applications
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY created_at DESC LIMIT 1`,
          [tenant, sellerId],
        );
        if (appExisting.rows[0]) {
          const prevMeta =
            (appExisting.rows[0] as { metadata?: Record<string, unknown> }).metadata || {};
          await c.query(
            `UPDATE public.seller_partner_applications
                SET business_name = COALESCE($1, business_name),
                    product_categories = COALESCE($2, product_categories),
                    production_capacity = COALESCE($3, production_capacity),
                    brand_names = COALESCE($4, brand_names),
                    metadata = $5::jsonb, updated_at = now()
              WHERE id = $6::uuid`,
            [
              str(data.legalName) || str(data.legal_name),
              str(data.primary_products),
              str(data.production_capacity),
              str(data.brand_names),
              JSON.stringify({ ...prevMeta, ...appMeta }),
              (appExisting.rows[0] as { id: string }).id,
            ],
          );
        } else {
          await c.query(
            `INSERT INTO public.seller_partner_applications
               (tenant_id, seller_id, business_name, contact_name, email, phone, website,
                product_categories, production_capacity, brand_names, partner_type, status, metadata)
             VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, 'seller', 'submitted', $11::jsonb)`,
            [
              tenant,
              sellerId,
              str(data.legalName) || str(data.legal_name) || seller.display_name || seller.legal_name,
              str(data.contact_name),
              seller.email,
              str(data.phone) || seller.phone,
              str(data.website) || seller.website,
              str(data.primary_products),
              str(data.production_capacity),
              str(data.brand_names),
              JSON.stringify(appMeta),
            ],
          );
        }
      }

      if (TAX_STEPS.has(step)) {
        const last4 =
          typeof data.tax_id_last4 === "string" ? data.tax_id_last4.replace(/\D/g, "").slice(-4) : "";
        if (last4) {
          await c.query(
            `UPDATE public.sellers SET tax_id_last4 = $1, updated_at = now()
              WHERE id = $2::uuid AND tenant_id = $3`,
            [last4, sellerId, tenant],
          );
        }
        if (documents.length > 0) {
          await c.query(
            `INSERT INTO public.verification_tasks
               (tenant_id, entity_type, entity_id, task_type, status, metadata)
             VALUES ($1, 'seller', $2::uuid, 'tax_verification', 'pending', $3::jsonb)`,
            [tenant, sellerId, JSON.stringify({ documents, submitted_via: "seller_onboarding_step_9" })],
          );
        }
      }

      if (BANK_STEPS.has(step)) {
        const last4 =
          typeof data.account_last4 === "string" ? data.account_last4.replace(/\D/g, "").slice(-4) : "";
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
              typeof data.bank_label === "string" && data.bank_label ? data.bank_label : "Bank account",
              last4,
            ],
          );
        }
      }

      if (step === "step-10" && str(data.entity_type)) {
        // Business entity type rides on the application record.
        const appExisting = await c.query(
          `SELECT id, metadata FROM public.seller_partner_applications
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY created_at DESC LIMIT 1`,
          [tenant, sellerId],
        );
        if (appExisting.rows[0]) {
          const prevMeta =
            (appExisting.rows[0] as { metadata?: Record<string, unknown> }).metadata || {};
          await c.query(
            `UPDATE public.seller_partner_applications
                SET metadata = $1::jsonb, updated_at = now()
              WHERE id = $2::uuid`,
            [JSON.stringify({ ...prevMeta, entity_type: str(data.entity_type) }), (appExisting.rows[0] as { id: string }).id],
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
