import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import {
  declareBrandAuthorization,
  parseBrandNames,
  resolveRegistryBrand,
} from "@/lib/sellers/brand-gate";
import { listPartnerDocuments } from "@/lib/partner-wizard/seller-documents-server";
import {
  LEGACY_STEP_ALIASES,
  SELLER_ONBOARDING_STEPS,
} from "@/lib/sellers/onboarding-steps";
import {
  taxIdValidationSummary,
  validateTaxId,
  type TaxIdValidation,
} from "@/lib/sellers/tax-id";

export const dynamic = "force-dynamic";

// GET /api/seller/onboarding — the seller's onboarding record: the active
// flow definition for the tenant, the seller's own per-step state
// (seller_onboarding_state), their verification tasks (verification_tasks
// — seller-keyed: seller_id, task_type, status, evidence_url, notes), and
// their application record (seller_partner_applications — matched by the
// seller's email of record; the table has no seller_id column).
//
// POST saves one step's data (Tree A steps: step-1…step-10; legacy slugs
// map onto the same effects). This is the write the admin onboarding queue
// reads (data graph A1/A2: seller submits → admin reviews → admin
// activates). Step side effects, all on the seller's OWN rows:
//  - Business verification (step-4): the bank-grade KYC filing — a
//    verification_tasks row (task_type 'business_verification'; the
//    packet summary rides in its notes), sellers.seller_type stamped
//    with the seller's classification, and the application record
//    upserted by email with the same summary in its notes. The full
//    structured filing (documents, primary products, platforms,
//    social, purchase orders) lives in the step's own
//    seller_onboarding_state.data — the application table's columns
//    (business_name/contact/email/phone/partner_type/status/notes)
//    cannot carry them, verified against the live schema.
//  - Tax (step-9): sellers.tax_id_last4 stamped (last four ONLY — the
//    full number is structurally validated in the scan above via
//    lib/sellers/tax-id.ts, recorded as gate evidence, and never
//    stored), plus a 'tax_verification' task when documents are filed.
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
    const { tenant, sellerId, seller } = sc.ctx;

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
          `SELECT id, task_type, status, evidence_url, notes, reviewed_by, reviewed_at, created_at, updated_at
             FROM public.verification_tasks
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY created_at DESC
            LIMIT 50`,
          [tenant, sellerId],
        ),
        c.query(
          `SELECT id, business_name, contact_name, email, phone,
                  partner_type, status, notes, created_at
             FROM public.seller_partner_applications
            WHERE tenant_id = $1 AND email = $2
            ORDER BY created_at DESC
            LIMIT 1`,
          [tenant, seller.email],
        ),
      ]);
      // The seller's real uploaded documents (partner_application_documents,
      // Crew A pipeline contract). Fail-soft: until migration 20261123 is
      // applied this reads as an empty list, never an error.
      const partnerDocuments = await listPartnerDocuments(c, tenant, sellerId);
      return {
        flow: flowsRes.rows[0] || null,
        state: stateRes.rows,
        verificationTasks: tasksRes.rows,
        application: appRes.rows[0] || null,
        partnerDocuments,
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
    // Defense in depth: nothing full-length is ever STORED — the scan
    // below reduces identifiers to last-four before the write. The tax
    // ID additionally runs through structural validation
    // (lib/sellers/tax-id.ts) while the full number is still in hand:
    // a malformed TIN is rejected outright rather than filed as if it
    // were a real tax identity, and a passing check is recorded on the
    // step record (and the verification task) as gate evidence.
    const data: Record<string, unknown> = {};
    let taxIdError: string | null = null;
    let taxValidation: TaxIdValidation | null = null;
    for (const [key, value] of Object.entries(rawData)) {
      const lower = key.toLowerCase();
      if (typeof value === "string" && (lower.includes("taxid") || lower === "tax_id")) {
        const digits = value.replace(/\D/g, "");
        data.tax_id_last4 = digits.slice(-4);
        if (digits.length === 9) {
          taxValidation = validateTaxId(digits);
          if (!taxValidation.valid) {
            taxIdError = `That tax ID doesn't pass the IRS structural checks: ${taxValidation.errors.join("; ")}. Nothing was saved — correct the number and save again.`;
          } else {
            data.tax_id_validation = taxValidation;
          }
        } else if (digits.length > 0 && digits.length !== 4) {
          taxIdError = `A tax ID is 9 digits — or just its last four, to confirm the one on file. This filing carried ${digits.length} digits. Nothing was saved.`;
        }
      } else if (typeof value === "string" && lower.includes("accountnumber")) {
        data.account_last4 = value.replace(/\D/g, "").slice(-4);
      } else if (typeof value === "string" && lower.includes("routing")) {
        data.routing_last4 = value.replace(/\D/g, "").slice(-4);
      } else {
        data[key] = value;
      }
    }
    if (taxIdError) {
      return NextResponse.json({ error: taxIdError }, { status: 400 });
    }
    if (!step) {
      return NextResponse.json({ error: "step is required" }, { status: 400 });
    }
    // Only the wizard's own vocabulary may write onboarding state: the
    // canonical step-1…step-10 slugs plus the legacy named slugs older
    // saves used. Anything else would create a state row no surface
    // reads — and a "completed" row under an unknown key must never be
    // able to masquerade as progress.
    const KNOWN_STEPS = new Set([
      ...SELLER_ONBOARDING_STEPS.map((s) => s.slug),
      ...Object.keys(LEGACY_STEP_ALIASES),
    ]);
    if (!KNOWN_STEPS.has(step)) {
      return NextResponse.json({ error: `Unknown onboarding step: ${step}` }, { status: 400 });
    }
    if (status !== "completed" && status !== "in_progress") {
      return NextResponse.json(
        { error: 'status must be "completed" or "in_progress"' },
        { status: 400 },
      );
    }

    const out = await withPg(async (c) => {
      const existing = await c.query(
        `SELECT id, data FROM public.seller_onboarding_state
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND step = $3
          LIMIT 1`,
        [tenant, sellerId, step],
      );
      if (existing.rows[0]) {
        // A re-save that didn't re-file the full tax number must not
        // wipe the structural-check record an earlier filing earned.
        const prev = (existing.rows[0] as { data?: unknown }).data;
        if (
          !("tax_id_validation" in data) &&
          prev &&
          typeof prev === "object" &&
          (prev as Record<string, unknown>).tax_id_validation
        ) {
          data.tax_id_validation = (prev as Record<string, unknown>).tax_id_validation;
        }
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
        // verification_tasks carries seller_id + a notes packet (there is
        // no metadata column — verified against the live schema); the
        // full structured record lives in the step's own
        // seller_onboarding_state.data.
        const docSummary = documents
          .map((d) => {
            const doc = d as Record<string, unknown>;
            return `${String(doc.id || "document")}: ${String(doc.fileName || "file")} (${String(doc.type || "file")}, ${Number(doc.size || 0)} bytes)`;
          })
          .join("; ");
        const packetNotes = [
          `Business verification filed from seller onboarding Step 4.`,
          str(data.seller_type) ? `Seller type: ${str(data.seller_type)}` : null,
          str(data.legalName) || str(data.legal_name)
            ? `Legal name: ${str(data.legalName) || str(data.legal_name)}`
            : null,
          docSummary ? `Documents: ${docSummary}` : "Documents: none attached",
          str(data.primary_products)
            ? `Primary products: ${str(data.primary_products)?.slice(0, 400)}`
            : null,
        ]
          .filter(Boolean)
          .join("\n");
        await c.query(
          `INSERT INTO public.verification_tasks
             (tenant_id, seller_id, task_type, status, notes)
           VALUES ($1, $2::uuid, 'business_verification', 'pending', $3)`,
          [tenant, sellerId, packetNotes],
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

        // The application record: seller_partner_applications has no
        // seller_id column (verified against the live schema) — the
        // seller's application is matched by their email of record,
        // the same key the public intake writes. Columns are only
        // business_name / contact_name / email / phone / partner_type /
        // status / notes; the structured business facts (primary
        // products, platforms, social, purchase orders) live in the
        // step's seller_onboarding_state.data, and the application
        // notes carry the filing summary that points to it.
        const appExisting = await c.query(
          `SELECT id FROM public.seller_partner_applications
            WHERE tenant_id = $1 AND email = $2
            ORDER BY created_at DESC LIMIT 1`,
          [tenant, seller.email],
        );
        if (appExisting.rows[0]) {
          await c.query(
            `UPDATE public.seller_partner_applications
                SET business_name = COALESCE($1, business_name),
                    contact_name = COALESCE($2, contact_name),
                    phone = COALESCE($3, phone),
                    notes = $4
              WHERE id = $5::uuid`,
            [
              str(data.legalName) || str(data.legal_name),
              str(data.contact_name),
              str(data.phone) || seller.phone,
              packetNotes,
              (appExisting.rows[0] as { id: string }).id,
            ],
          );
        } else {
          await c.query(
            `INSERT INTO public.seller_partner_applications
               (tenant_id, business_name, contact_name, email, phone, partner_type, status, notes)
             VALUES ($1, $2, $3, $4, $5, 'seller', 'submitted', $6)`,
            [
              tenant,
              str(data.legalName) || str(data.legal_name) || seller.display_name || seller.legal_name,
              str(data.contact_name),
              seller.email,
              str(data.phone) || seller.phone,
              packetNotes,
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
        // A task is filed when the filing actually changes: documents
        // (re)filed, or a tax ID different from the one on record. A
        // wizard re-save that merely carries previously filed
        // documents forward sends documents_refiling: false and must
        // not spawn a duplicate review task for an unchanged packet.
        const taxChanged = !!last4 && last4 !== String(seller.tax_id_last4 ?? "");
        if ((documents.length > 0 && data.documents_refiling !== false) || taxChanged) {
          const taxDocSummary = documents
            .map((d) => {
              const doc = d as Record<string, unknown>;
              return `${String(doc.id || "document")}: ${String(doc.fileName || "file")} (${String(doc.type || "file")}, ${Number(doc.size || 0)} bytes)`;
            })
            .join("; ");
          await c.query(
            `INSERT INTO public.verification_tasks
               (tenant_id, seller_id, task_type, status, notes)
             VALUES ($1, $2::uuid, 'tax_verification', 'pending', $3)`,
            [
              tenant,
              sellerId,
              [
                `Tax verification filed from seller onboarding Step 9.`,
                taxChanged ? `Tax ID changed — new last four on file: ${last4}.` : null,
                taxValidation
                  ? taxIdValidationSummary(taxValidation)
                  : "Tax ID structure check: not run — this filing carried only the last four digits.",
                documents.length > 0 ? `Documents: ${taxDocSummary}` : "Documents: none attached",
              ]
                .filter(Boolean)
                .join("\n"),
            ],
          );
        }
      }

      if (BANK_STEPS.has(step)) {
        const last4 =
          typeof data.account_last4 === "string" ? data.account_last4.replace(/\D/g, "").slice(-4) : "";
        if (last4) {
          const label =
            typeof data.bank_label === "string" && data.bank_label ? data.bank_label : "Bank account";
          // Re-saving the account already on file (a wizard revisit
          // carries its last four forward) must not stack duplicate
          // payment-method rows: the identical default is kept as-is.
          const existingDefault = await c.query(
            `SELECT id FROM public.seller_payment_methods
              WHERE tenant_id = $1 AND seller_id = $2::uuid AND is_default = true
                AND method_type = 'bank' AND last4 = $3 AND brand = $4
              LIMIT 1`,
            [tenant, sellerId, last4, label],
          );
          if (!existingDefault.rows[0]) {
            await c.query(
              `UPDATE public.seller_payment_methods SET is_default = false
                WHERE tenant_id = $1 AND seller_id = $2::uuid AND is_default = true`,
              [tenant, sellerId],
            );
            // seller_payment_methods live columns are method_type + brand
            // (verified against the live catalog) — there are no type /
            // label columns; the bank's name (the step's bank_label)
            // is the brand value the Payments → Methods surface reads.
            await c.query(
              `INSERT INTO public.seller_payment_methods
                 (tenant_id, seller_id, method_type, brand, last4, is_default)
               VALUES ($1, $2::uuid, 'bank', $3, $4, true)`,
              [tenant, sellerId, label, last4],
            );
          }
        }
      }

      // Step 10's business entity type needs no side effect: it is
      // recorded in the step's own seller_onboarding_state.data (the
      // application table has no metadata/entity column to carry it).

      // Brand verification (Step 4): the packet declares the brands
      // the seller wants to sell (brand_names). Each name that resolves
      // to the platform's brand registry becomes a PENDING
      // authorization (seller_brand_authorizations) — the platform's
      // decision on those rows is what may open listing under the
      // brand (Sunny's no-Amazon control: the platform decides who may
      // sell a brand). Names that don't resolve stay in the packet
      // (this step's data, above) for the platform team to register —
      // registering brands is the admin brand-registry module's side.
      let brandDeclarations: {
        requested: string[];
        registered: string[];
        unregistered: string[];
      } | null = null;
      if (KYC_STEPS.has(step)) {
        const names = parseBrandNames(data.brand_names);
        if (names.length) {
          const registered: string[] = [];
          const unregistered: string[] = [];
          for (const name of names) {
            const brand = await resolveRegistryBrand(c, tenant, name);
            if (!brand) {
              unregistered.push(name);
              continue;
            }
            const result = await declareBrandAuthorization(c, {
              sellerId,
              sellerType: (seller as Record<string, unknown>).seller_type as string,
              brand,
            });
            registered.push(brand.name);
            if (result.outcome === "created") {
              await writeSellerAudit(c, {
                tenantId: tenant,
                sellerId,
                actorType: "seller",
                action: "brand.authorization_requested",
                entityType: "seller_brand_authorization",
                entityId: String(result.authorization.id),
                afterState: { brand_id: brand.id, brand_name: brand.name, via: "onboarding_step_4" },
                ipAddress: requestIp(req),
              });
            }
          }
          brandDeclarations = { requested: names, registered, unregistered };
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

      return { saved: true as const, brandDeclarations };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json({
      ok: true,
      step,
      status,
      ...(out.brandDeclarations ? { brandDeclarations: out.brandDeclarations } : {}),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save onboarding step" },
      { status: 500 },
    );
  }
}
