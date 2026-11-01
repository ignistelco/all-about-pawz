import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import {
  AUTHORIZATION_TYPES,
  declareBrandAuthorization,
  resolveRegistryBrand,
} from "@/lib/sellers/brand-gate";
import { listGatedBrands, heldBrandListings } from "@/lib/sellers/brand-registry";
import { fileDeskTicket } from "@/lib/onboarding/desk-ticket";

export const dynamic = "force-dynamic";

// GET /api/seller/brands — the seller's brand position from the real
// stores: brands they own (brands.owner_seller_id), their brand
// authorizations (seller_brand_authorizations joined to brand names),
// and the brand names carried on their own listings.
export async function GET() {
  const denied = await sellerSectionGuard("brands");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [owned, auths, listingBrands] = await Promise.all([
        c.query(
          `SELECT id, name, slug, status, product_count, wholesale_confirmed, pricing_tier
             FROM public.brands
            WHERE tenant_id = $1 AND owner_seller_id = $2::uuid
            ORDER BY name`,
          [tenant, sellerId],
        ),
        c.query(
          `SELECT a.id, a.brand_id, a.authorization_type, a.evidence_url, a.status,
                  a.proof_type, a.ticket_ref,
                  a.valid_from, a.valid_until, a.reviewed_at, a.created_at,
                  b.name AS brand_name
             FROM public.seller_brand_authorizations a
             LEFT JOIN public.brands b ON b.id = a.brand_id
            WHERE a.seller_id = $1::uuid
            ORDER BY a.created_at DESC
            LIMIT 100`,
          [sellerId],
        ),
        c.query(
          `SELECT DISTINCT brand
             FROM public.commerce_catalog_items
            WHERE tenant_id = $1 AND metadata->>'seller_id' = $2 AND brand IS NOT NULL AND brand <> ''
            ORDER BY brand`,
          [tenant, sellerId],
        ),
      ]);
      const [gatedBrands, held] = await Promise.all([
        listGatedBrands(c).catch(() => []),
        heldBrandListings(c, tenant, sellerId).catch(() => []),
      ]);
      return {
        ownedBrands: owned.rows as Record<string, unknown>[],
        authorizations: auths.rows as Record<string, unknown>[],
        listingBrands: (listingBrands.rows as { brand: string }[]).map((r) => r.brand),
        gatedBrands,
        heldListings: held,
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load brands" },
      { status: 500 },
    );
  }
}

// POST /api/seller/brands — declare a brand for verification. The brand
// must exist in the platform registry (brands) — an authorization row
// keys to a registry brand; a brand that isn't registered yet is
// declared in the onboarding packet, and registering it is the admin
// brand-registry module's side of the contract. The declaration lands
// in seller_brand_authorizations as 'pending'; the platform's decision
// (approve/reject, stamped back on the row by the admin side) is what
// the seller reads on their brands surfaces, and only an approved,
// in-window authorization opens listing under that brand (the gate
// the listing writers enforce).
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("brands");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const brandName = typeof body.brand_name === "string" ? body.brand_name.trim() : "";
    const brandId = typeof body.brand_id === "string" ? body.brand_id.trim() : "";
    const authorizationType =
      typeof body.authorization_type === "string" ? body.authorization_type.trim() : "";
    const evidenceUrl = typeof body.evidence_url === "string" ? body.evidence_url.trim() : "";
    // Proof of authorized sourcing (2026-10-22 gate standard): a
    // commercial invoice from the brand or an authorized distributor
    // dated within 180 days, or a letter of authorization from the
    // brand/rights owner. Purchase orders are not accepted proof.
    const documentUrl = typeof body.document_url === "string" ? body.document_url.trim() : "";
    const proofType = typeof body.proof_type === "string" ? body.proof_type.trim() : "";
    const invoiceDate = typeof body.invoice_date === "string" ? body.invoice_date.trim() : "";
    if (!brandName && !brandId) {
      return NextResponse.json({ error: "brand_name or brand_id is required" }, { status: 400 });
    }
    if (authorizationType && !(AUTHORIZATION_TYPES as readonly string[]).includes(authorizationType)) {
      return NextResponse.json({ error: "Unknown authorization_type" }, { status: 400 });
    }
    if (proofType && proofType !== "invoice" && proofType !== "loa") {
      return NextResponse.json(
        { error: "Proof must be an invoice from the brand or an authorized distributor, or a letter of authorization from the brand." },
        { status: 400 },
      );
    }
    if (proofType === "invoice") {
      const when = invoiceDate ? new Date(`${invoiceDate}T00:00:00Z`) : null;
      if (!when || Number.isNaN(when.getTime())) {
        return NextResponse.json({ error: "Enter the invoice date." }, { status: 400 });
      }
      const ageDays = (Date.now() - when.getTime()) / 86_400_000;
      if (ageDays < 0) {
        return NextResponse.json({ error: "The invoice date can't be in the future." }, { status: 400 });
      }
      if (ageDays > 180) {
        return NextResponse.json(
          { error: "That invoice is older than 180 days. Authorization proof must be an invoice dated within the last 180 days." },
          { status: 400 },
        );
      }
    }

    const out = await withPg(async (c) => {
      let brand = brandId
        ? await c
            .query(
              `SELECT id, name, slug, owner_seller_id, status FROM public.brands
                WHERE tenant_id = $1 AND id = $2::uuid LIMIT 1`,
              [tenant, brandId],
            )
            .then((r) => r.rows[0] ?? null)
        : await resolveRegistryBrand(c, tenant, brandName);
      if (!brand) return { notRegistered: true as const };

      const result = await declareBrandAuthorization(c, {
        sellerId,
        sellerType: (seller as Record<string, unknown>).seller_type as string,
        brand,
        authorizationType: authorizationType || null,
        evidenceUrl: documentUrl || evidenceUrl || null,
      });

      if (result.outcome === "created") {
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorType: "seller",
          action: "brand.authorization_requested",
          entityType: "seller_brand_authorization",
          entityId: String(result.authorization.id),
          afterState: { brand_id: brand.id, brand_name: brand.name, via: "portal" },
          ipAddress: requestIp(req),
        });
      }

      // Proof submission (the gated-brand path): stamp the proof on
      // the authorization row and file the desk ticket the admin
      // verifies at — the ticket carries the proof, and its reference
      // is recorded on the row so the desk decision threads back.
      let ticketRef: string | null = null;
      if (proofType && result.outcome !== "already_approved") {
        const authId = String(result.authorization.id);
        await c.query(
          `UPDATE public.seller_brand_authorizations
              SET proof_type = $2, evidence_url = COALESCE($3, evidence_url), updated_at = now()
            WHERE id = $1::uuid`,
          [authId, proofType, documentUrl || evidenceUrl || null],
        );
        const existing = await c.query(
          `SELECT ticket_ref FROM public.seller_brand_authorizations WHERE id = $1::uuid`,
          [authId],
        );
        ticketRef = (existing.rows[0]?.ticket_ref as string) || null;
        if (!ticketRef) {
          const docRef = documentUrl || evidenceUrl || null;
          const t = await fileDeskTicket(c, tenant, {
            requesterType: "seller",
            requesterSellerId: sellerId,
            requesterName: (seller as Record<string, unknown>).display_name as string,
            requesterEmail: (seller as Record<string, unknown>).email as string,
            subject: `Brand authorization proof: ${brand.name} — ${(seller as Record<string, unknown>).display_name ?? "seller"}`,
            category: "seller_support",
            body: [
              `A seller submitted authorization proof for a gated brand. Verify it here; the decision releases the seller's held listings for this brand.`,
              ``,
              `Brand: ${brand.name}`,
              `Proof type: ${proofType === "invoice" ? "Commercial invoice (brand or authorized distributor)" : "Letter of authorization (brand / rights owner)"}`,
              ...(proofType === "invoice" ? [`Invoice date: ${invoiceDate}`] : []),
              `Document: ${docRef ?? "(no document link provided)"}`,
              `Authorization record: ${authId}`,
            ].join("\n"),
            metadata: {
              source: "brand_gate",
              event: "brand_proof_submitted",
              authorization_id: authId,
              brand_id: brand.id,
              brand_name: brand.name,
              proof_type: proofType,
            },
          });
          if (!t) throw new Error("Support ticket could not be filed for the brand proof.");
          ticketRef = t.ticketRef;
          await c.query(
            `UPDATE public.seller_brand_authorizations SET ticket_ref = $2, updated_at = now()
              WHERE id = $1::uuid`,
            [authId, ticketRef],
          );
          await writeSellerAudit(c, {
            tenantId: tenant,
            sellerId,
            actorType: "seller",
            action: "brand.proof_submitted",
            entityType: "seller_brand_authorization",
            entityId: authId,
            afterState: { brand_id: brand.id, brand_name: brand.name, proof_type: proofType, ticket_ref: ticketRef },
            ipAddress: requestIp(req),
          });
        }
      }
      return { brand, ...result, ticketRef };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("notRegistered" in out) {
      return NextResponse.json(
        {
          error:
            "That brand isn't in the platform registry yet. Brands are registered by the platform team — declare it in your onboarding packet and it will be registered and verified from there.",
        },
        { status: 422 },
      );
    }
    return NextResponse.json(
      {
        ok: true,
        outcome: out.outcome,
        authorization: out.authorization,
        brand: out.brand,
        ticketRef: out.ticketRef ?? null,
      },
      { status: out.outcome === "created" ? 201 : 200 },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to declare brand" },
      { status: 500 },
    );
  }
}
