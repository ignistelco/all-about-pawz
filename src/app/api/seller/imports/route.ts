import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";
import { brandGate } from "@/lib/sellers/brand-gate";
import {
  ensureSellerListingRow,
  ensureSellerInventoryRow,
} from "@/lib/sellers/inventory-entrance";
import {
  translateImportRows,
  productSlug,
  variantSlugSuffix,
  gtinType,
  MAX_IMPORT_ROWS,
  type ImportLookups,
  type ImportProduct,
  type ImportRowError,
} from "@/lib/sellers/catalog-import-spec";
import {
  createCatalogProductFamily,
  appendCatalogProductVariants,
  type CatalogVariantInput,
} from "@/lib/enterprise/catalog";
import type { SellerQueryFn } from "@/lib/sellers/attribution";

export const dynamic = "force-dynamic";

// GET /api/seller/imports — the seller's catalog import history
// (seller_catalog_imports) WITH the per-row errors of each run
// (seller_catalog_import_errors) — the loop the old import left open:
// failures used to exist only in the POST response and were gone the
// moment the seller navigated away.
export async function GET() {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const out = await withPg(async (c) => {
      const imports = await scopedRows(c, "seller_catalog_imports", sellerId);
      const errRes = await c.query(
        `SELECT e.id, e.import_id, e.row_number, e.sku, e.error_message,
                e.raw_row, e.created_at
           FROM public.seller_catalog_import_errors e
           JOIN public.seller_catalog_imports i ON i.id = e.import_id
          WHERE i.tenant_id = $1 AND i.seller_id = $2::uuid
          ORDER BY e.created_at DESC
          LIMIT 500`,
        [tenant, sellerId],
      );
      return { imports, errors: errRes.rows };
    });
    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load imports" },
      { status: 500 },
    );
  }
}

// ---------------------------------------------------------------------------
// Lookups for the translator (live dictionaries, loaded per run — the
// volumes are tiny: ~440 taxonomy nodes, 49 attributes, ~500 values).
// ---------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */
type PgClient = any;

async function loadLookups(c: PgClient, tenant: string): Promise<ImportLookups> {
  const [taxRes, attrRes, valRes, taxCodeRes] = await Promise.all([
    c.query(
      `SELECT id, slug, parent_id, path FROM public.taxonomy_nodes
        WHERE status = 'published'`,
    ),
    c.query(`SELECT id, slug, tenant_id FROM public.attributes`),
    c.query(`SELECT id, attribute_id, value FROM public.attribute_values`),
    c.query(
      `SELECT id, code, name FROM public.acct_tax_codes
        WHERE tenant_id = $1 AND is_active = true`,
      [tenant],
    ),
  ]);

  // Taxonomy: walk slug chains from the roots; fall back to the stored
  // path column. A path that resolves neither way is unresolvable.
  const nodes = taxRes.rows as { id: string; slug: string; parent_id: string | null; path: string }[];
  const childrenOf = new Map<string | null, { id: string; slug: string }[]>();
  for (const n of nodes) {
    const key = n.parent_id ?? null;
    const arr = childrenOf.get(key) ?? [];
    arr.push({ id: n.id, slug: String(n.slug).toLowerCase() });
    childrenOf.set(key, arr);
  }
  const byPath = new Map<string, string>();
  for (const n of nodes) byPath.set(String(n.path).toLowerCase(), n.id);
  const resolveCategory = (rawPath: string): string | null => {
    const norm = rawPath.trim().toLowerCase().replace(/^\/+|\/+$/g, "");
    if (!norm) return null;
    const segs = norm.replace(/^shop\//, "").split("/").filter(Boolean);
    let level: { id: string; slug: string }[] | undefined = childrenOf.get(null);
    let found: string | null = null;
    for (const seg of segs) {
      const hit = level?.find((n) => n.slug === seg);
      if (!hit) { found = null; break; }
      found = hit.id;
      level = childrenOf.get(hit.id);
    }
    if (found) return found;
    return byPath.get(`/shop/${norm}`) ?? byPath.get(`/${norm}`) ?? byPath.get(norm) ?? null;
  };

  const valuesByAttr = new Map<string, Map<string, { id: string; value: string }>>();
  for (const v of valRes.rows as { id: string; attribute_id: string; value: string }[]) {
    const m = valuesByAttr.get(v.attribute_id) ?? new Map();
    m.set(String(v.value).toLowerCase(), { id: v.id, value: v.value });
    valuesByAttr.set(v.attribute_id, m);
  }
  const attributes = new Map<string, { attributeId: string; values: Map<string, { id: string; value: string }> }>();
  for (const a of attrRes.rows as { id: string; slug: string; tenant_id: string }[]) {
    const slug = String(a.slug).toLowerCase();
    // Prefer the caller's tenant dictionary when a slug exists twice.
    if (attributes.has(slug) && a.tenant_id !== tenant) continue;
    attributes.set(slug, {
      attributeId: a.id,
      values: valuesByAttr.get(a.id) ?? new Map(),
    });
  }

  const taxCodes = new Map<string, string>();
  for (const t of taxCodeRes.rows as { id: string; code: string; name: string }[]) {
    if (t.code) taxCodes.set(String(t.code).toLowerCase(), t.id);
    if (t.name) taxCodes.set(String(t.name).toLowerCase(), t.id);
  }

  return { resolveCategory, attributes, taxCodes };
}

// ---------------------------------------------------------------------------
// POST /api/seller/imports — canonical catalog import (§2.8).
//
// Contract: src/lib/sellers/catalog-import-spec.ts — the spec defines
// the FILE (columns, validation, grouping). The WRITES are the
// system's enterprise catalog pipeline (src/lib/enterprise/catalog.ts),
// the marketplace standard: the system assigns SKU codes and product
// ids; the seller's own SKU is their store-scoped key on
// seller_listings.sku (matching/re-import); GTIN lands on
// erp_product_skus.barcode + catalog_gtins; rows sharing parent_key
// become ONE system product with one system SKU per variant row.
//
// The client sends the FULL parsed row set ({ headers, rows } — rows
// keyed by the file's own headers; legacy callers that send only rows
// get headers derived from the first row's keys). Nothing is discarded
// client-side anymore.
//
// Modes:
//   { dryRun: true }  → validate + group + match-check only. The report
//                       (products/variants that WOULD be written, every
//                       row error) comes back with ZERO writes — not
//                       even an imports record.
//   otherwise         → the real run. Per product: the pipeline writes
//                       the catalog chain in its own transaction, then
//                       this route writes the seller-governance rows
//                       (seller_listings / seller_inventory /
//                       seller_product_attributes /
//                       product_attribute_values) in one transaction.
//
// Publish rule (owner, 2026-10-16): seller approval is the ONLY gate —
// an APPROVED seller's imported products are shop-live the moment the
// import writes them (catalog flags on, listing active); there is no
// per-product review state. A seller still onboarding (status
// 'applied') imports into pending_review, and a row may always choose
// status=draft to stay unpublished.
//
// Every rejected row — validation, brand gate, match or write failure —
// is persisted to seller_catalog_import_errors with row number, sku,
// message and the raw row, and the run's totals land on
// seller_catalog_imports.
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;
    const sellerApproved =
      String((seller as Record<string, unknown>).status || "").toLowerCase() === "approved";

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const filename = typeof body.filename === "string" ? body.filename : "spreadsheet.csv";
    const source = body.source === "onboarding" ? "onboarding" : "spreadsheet";
    const dryRun = body.dryRun === true;
    const rawRows = Array.isArray(body.rows) ? (body.rows as Record<string, unknown>[]) : [];
    if (rawRows.length === 0) {
      return NextResponse.json({ error: "No rows supplied" }, { status: 400 });
    }
    if (rawRows.length > MAX_IMPORT_ROWS) {
      return NextResponse.json(
        { error: `Import is limited to ${MAX_IMPORT_ROWS} rows per request` },
        { status: 400 },
      );
    }
    const headers =
      Array.isArray(body.headers) && body.headers.length > 0
        ? (body.headers as unknown[]).map((h) => String(h))
        : Object.keys(rawRows[0] ?? {});
    // Rows travel as raw string records keyed by the file's headers —
    // the translator resolves aliases and rejects unknown columns.
    const rows: Record<string, string>[] = rawRows.map((r) => {
      const rec: Record<string, string> = {};
      for (const h of headers) {
        const v = r[h];
        rec[h] = v === null || v === undefined ? "" : String(v);
      }
      return rec;
    });

    const out = await withPg(async (c) => {
      // Capability gate (unchanged): the bulk-import grant, or an
      // onboarding run by a seller still applying.
      const capRes = await c.query(
        `SELECT can_bulk_import FROM public.seller_capabilities
          WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
        [tenant, sellerId],
      );
      const capable = (capRes.rows[0] as { can_bulk_import?: boolean } | undefined)?.can_bulk_import;
      const onboardingRun =
        source === "onboarding" &&
        String((seller as Record<string, unknown>).status || "").toLowerCase() === "applied";
      if (!capable && !onboardingRun) return { forbidden: true as const };

      const lookups = await loadLookups(c, tenant);
      const t = translateImportRows(headers, rows, lookups);
      if (t.fileError) return { fileError: t.fileError };

      const q: SellerQueryFn = async (sql, params) =>
        (await c.query(sql, params as unknown[])).rows as Record<string, unknown>[];

      // ---- Match analysis (read-only; shared by dry-run and run) ----
      // Identity follows the marketplace standard: the SYSTEM assigns
      // SKU codes and product ids (the enterprise catalog pipeline);
      // the seller's own SKU is their store-scoped key and lives on
      // seller_listings.sku. Matching is therefore BY THE SELLER'S
      // LISTINGS: a variant row whose SKU the seller already lists
      // attaches to that listing's product instead of duplicating it.
      interface MatchInfo {
        listingId: string;
        productId: string | null;
        productName: string | null;
        ownerSellerId: string | null;
        erpProductId: string | null;
        /** How the variant resolved: its governed listing ("seller_sku"),
         * or an orphaned catalog item adopted on re-import
         * ("orphan_adopted" — see orphanOf). */
        matchedBy: "seller_sku" | "orphan_adopted";
      }
      const matchOf = async (sku: string): Promise<MatchInfo | null> => {
        const m = await c.query(
          `SELECT sl.id AS listing_id, sl.product_id, ci.name AS product_name,
                  ci.metadata->>'seller_id' AS owner,
                  COALESCE(ci.metadata->>'erp_product_id', ci.metadata->>'product_id') AS erp_id
             FROM public.seller_listings sl
             LEFT JOIN public.commerce_catalog_items ci ON ci.id = sl.product_id
            WHERE sl.tenant_id = $1 AND sl.seller_id = $2::uuid AND LOWER(sl.sku) = LOWER($3)
            ORDER BY sl.created_at ASC LIMIT 1`,
          [tenant, sellerId, sku],
        );
        const r = m.rows[0] as {
          listing_id: string; product_id: string | null; product_name: string | null;
          owner: string | null; erp_id: string | null;
        } | undefined;
        return r
          ? { listingId: r.listing_id, productId: r.product_id, productName: r.product_name, ownerSellerId: r.owner ?? null, erpProductId: r.erp_id ?? null, matchedBy: "seller_sku" as const }
          : null;
      };

      // ---- Orphan adoption (self-healing re-import) ----
      // The catalog pipeline commits in its own transaction; the
      // seller-governance rows are a SECOND transaction (see the real
      // run below). If governance failed on an earlier run, the catalog
      // product stays committed — for an approved seller it is
      // shop-shaped — but it has NO seller_listings row, so matchOf can
      // never see it and a naive re-import would create the product a
      // second time. The pipeline stamps every item it creates with
      // this seller's id, the family_key (the file's parent_key), the
      // import id, and source 'seller_import', and lands the GTIN on
      // catalog_gtins — so the orphan is identifiable. Before treating
      // a variant as new, look for its orphan and adopt it: governance
      // then attaches to the EXISTING catalog item instead of the
      // pipeline creating a second product/SKU set.
      //
      // An item is adoptable only when this seller has NO governed
      // listing on it (a governed item is not an orphan), and never
      // when governance has frozen it (rejected/suppressed).
      const claimedOrphans = new Set<string>();
      const orphanOf = async (
        gtin: string | null,
        parentKey: string,
        allowFamilyLeg: boolean,
      ): Promise<MatchInfo | null> => {
        const base = `
          SELECT ci.id, ci.name AS product_name,
                 COALESCE(ci.metadata->>'erp_product_id', ci.metadata->>'product_id') AS erp_id
            FROM public.commerce_catalog_items ci
           WHERE ci.tenant_id = $1
             AND ci.metadata->>'seller_id' = $2
             AND ci.metadata->>'source' = 'seller_import'
             AND COALESCE(ci.metadata->>'status', '') NOT IN ('rejected', 'suppressed')
             AND ci.id <> ALL($3::uuid[])
             AND NOT EXISTS (
                   SELECT 1 FROM public.seller_listings sl
                    WHERE sl.tenant_id = ci.tenant_id AND sl.seller_id = $2::uuid
                      AND sl.product_id = ci.id)`;
        type OrphanRow = { id: string; product_name: string | null; erp_id: string | null };
        let row: OrphanRow | undefined;
        if (gtin) {
          // GTIN leg: exact per variant — the registry row the
          // pipeline wrote for this variant's barcode.
          const g = await c.query(
            `${base}
             AND EXISTS (
                   SELECT 1 FROM public.catalog_gtins gt
                    WHERE gt.tenant_id = ci.tenant_id AND gt.catalog_item_id = ci.id
                      AND gt.gtin = $4)
             ORDER BY ci.created_at ASC LIMIT 1`,
            [tenant, sellerId, [...claimedOrphans], gtin],
          );
          row = g.rows[0] as OrphanRow | undefined;
        }
        if (!row && allowFamilyLeg) {
          // Family leg: the item carries the file's parent_key. Only
          // unambiguous when it is the family's SOLE ungoverned item —
          // the caller enables this leg only for a product's sole
          // still-unmatched variant, so the pairing cannot be wrong.
          const f = await c.query(
            `${base}
             AND ci.metadata->>'family_key' = $4
             ORDER BY ci.created_at ASC LIMIT 2`,
            [tenant, sellerId, [...claimedOrphans], parentKey],
          );
          if (f.rows.length === 1) row = f.rows[0] as OrphanRow;
        }
        if (!row) return null;
        claimedOrphans.add(row.id);
        return {
          // No governed listing exists yet by definition — the
          // governance pass creates it against productId.
          listingId: "",
          productId: row.id,
          productName: row.product_name,
          ownerSellerId: sellerId,
          erpProductId: row.erp_id ?? null,
          matchedBy: "orphan_adopted",
        };
      };

      const rowErrors: ImportRowError[] = [...t.rowErrors];
      const errRows = new Set(rowErrors.map((e) => e.row));
      const pushErr = (e: ImportRowError) => {
        rowErrors.push(e);
        errRows.add(e.row);
      };

      interface Plan {
        product: ImportProduct;
        matches: (MatchInfo | null)[];
        /** The system product (erp_products) the matched variants hang off, when they agree on one. */
        existingErpId: string | null;
      }
      const plans: Plan[] = [];
      for (const product of t.products) {
        // Brand gate per product (reads only at this stage).
        const gate = await brandGate(c, tenant, sellerId, product.brand);
        if ((gate.optOut && !gate.allowed) || (gate.governed && !gate.allowed)) {
          const msg = gate.optOut && !gate.allowed
            ? gate.optOut.strength === "ever"
              ? `Brand opt-out: "${gate.brand?.name}" has opted out of being sold on this platform. A brand's opt-out overrides seller authorizations, so listings under this brand are not permitted. This product was not imported.`
              : `Brand opt-out: "${gate.brand?.name}" may only be sold with the brand's own approval, and your authorization is ${gate.authorizationStatus || "not on file"}. This product was not imported.`
            : `Brand authorization required: "${gate.brand?.name}" is a registered brand, and your authorization is ${gate.authorizationStatus || "not on file"}. This product was not imported.`;
          for (const v of product.variants) {
            pushErr({ row: v.rowNumber, sku: v.sku, message: msg, raw: v.raw });
          }
          continue;
        }
        const matches: (MatchInfo | null)[] = [];
        for (const v of product.variants) {
          const m = await matchOf(v.sku);
          // No governed listing for this SKU: before planning it as
          // new, try to adopt the orphan an earlier failed import of
          // this seller left behind (GTIN leg — exact per variant).
          matches.push(m ?? (await orphanOf(v.gtin || null, product.parentKey, false)));
        }
        // Family leg, deliberately narrow: when exactly ONE variant of
        // the product is still unmatched, a sole ungoverned item
        // carrying the product's family_key can only be that variant's
        // orphan (e.g. its GTIN row never landed) — adopt it.
        const stillUnmatched = product.variants
          .map((v, i) => (matches[i] ? -1 : i))
          .filter((i) => i >= 0);
        if (stillUnmatched.length === 1) {
          const i = stillUnmatched[0];
          matches[i] = await orphanOf(null, product.parentKey, true);
        }
        const erpIds = new Set(
          matches.filter((m): m is MatchInfo => !!m?.erpProductId).map((m) => m.erpProductId as string),
        );
        if (erpIds.size > 1) {
          for (const v of product.variants) {
            pushErr({
              row: v.rowNumber,
              sku: v.sku,
              message: "these SKUs already belong to different products in your catalog, so this file's parent_key grouping can't be applied — split the file so each product's SKUs come from one existing product",
              raw: v.raw,
            });
          }
          continue;
        }
        plans.push({ product, matches, existingErpId: erpIds.size === 1 ? [...erpIds][0] : null });
      }

      const report = {
        products: plans.length,
        variants: plans.reduce((s, p) => s + p.product.variants.length, 0),
        newProducts: plans.filter((p) => !p.existingErpId && p.matches.every((m) => !m)).length,
        matchedProducts: plans.filter((p) => p.matches.some((m) => !!m)).length,
      };

      if (dryRun) {
        return {
          dryRun: true as const,
          total: rows.length,
          validProducts: report.products,
          validVariants: report.variants,
          newProducts: report.newProducts,
          matchedProducts: report.matchedProducts,
          errors: rowErrors.map((e) => ({ row: e.row, sku: e.sku, error: e.message })),
        };
      }

      // ---- The real run ----------------------------------------------
      // Catalog writes go through the enterprise pipeline
      // (lib/enterprise/catalog.ts): createCatalogProductFamily for a
      // new product, appendCatalogProductVariants when the seller's
      // SKUs already resolve to a system product. The pipeline assigns
      // the system SKU code + ids and writes erp_products → variants →
      // SKUs (barcode = GTIN) → catalog items → RETAIL prices →
      // catalog_gtins → media → opening movements in its own
      // transaction. This route then writes the seller-governance rows
      // (seller_listings keyed by the SELLER's SKU, seller_inventory,
      // dictionary links) in one transaction per product.
      const retailRes = await c.query(
        `SELECT id FROM public.commerce_price_lists
          WHERE tenant_id = $1 AND code = 'RETAIL' AND active = true LIMIT 1`,
        [tenant],
      );
      const retailListId = (retailRes.rows[0] as { id: string } | undefined)?.id ?? null;

      const impIns = await c.query(
        `INSERT INTO public.seller_catalog_imports
           (tenant_id, seller_id, filename, source, status, total_rows)
         VALUES ($1, $2::uuid, $3, $4, 'processing', $5)
         RETURNING id`,
        [tenant, sellerId, filename, source, rows.length],
      );
      const importId = (impIns.rows[0] as { id: string }).id;

      const listingStatusFor = (p: ImportProduct): "draft" | "active" | "pending_review" =>
        p.status === "draft" ? "draft" : sellerApproved ? "active" : "pending_review";

      let createdProducts = 0;
      let createdVariants = 0;
      const matchedOut: { row: number; product_id: string; product_name: string; matched_by: string }[] = [];
      const createdOut: { row: number; sku: string; system_sku: string; product_id: string }[] = [];
      let successRows = 0;

      const usedSlugs = new Map<string, number>();
      const slugFor = (title: string): string => {
        const base = productSlug(title);
        const n = (usedSlugs.get(base) ?? 0) + 1;
        usedSlugs.set(base, n);
        return n === 1 ? base : `${base}-${n}`;
      };

      for (const plan of plans) {
        const { product } = plan;
        const listingStatus = listingStatusFor(product);
        const publishLive = listingStatus === "active";
        const baseSlug = slugFor(product.title);
        const itemMetadata: Record<string, unknown> = {
          seller_id: sellerId,
          // X7: the family stamp is family_key ONLY. This route used to
          // also stamp cj_pid with the same value, which made seller
          // families pollute every CJ census and the admin dropship
          // source filter. Family readers (PDP variant lookup, checkout
          // family bridge) accept family_key as the same family key.
          family_key: product.parentKey,
          taxonomy_node_ids: [product.categoryNodeId],
          brand: product.brand || null,
          status: listingStatus,
          import_id: importId,
          condition: product.condition,
          fulfillment_type: product.fulfillmentType,
          source: "seller_import",
        };

        // Variants the seller doesn't list yet go through the pipeline.
        const newIdx: number[] = [];
        product.variants.forEach((v, i) => {
          if (!plan.matches[i]) newIdx.push(i);
        });
        const createdItems = new Map<number, { catalogItemId: string; skuId: string; sku: string; variantId: string | null }>();
        if (newIdx.length > 0) {
          const variantInputs: CatalogVariantInput[] = newIdx.map((vi, k) => {
            const v = product.variants[vi];
            // Canonical = the product's first row, and only when this
            // run creates the product (an append never re-crowns one).
            const isCanonical = !plan.existingErpId && vi === 0;
            const axes: Record<string, string> = {};
            for (const a of v.axes) axes[a.name] = a.value;
            const media: { url: string; altText?: string; isPrimary?: boolean }[] = [];
            if (v.variantImageUrl) media.push({ url: v.variantImageUrl, altText: v.variantLabel });
            for (const img of product.images) media.push({ url: img.url, altText: img.alt ?? undefined });
            return {
              slug: isCanonical ? baseSlug : `${baseSlug}-${variantSlugSuffix(v)}`,
              axes,
              axisSignature: v.axisSignature,
              variantName: v.axes.length > 0 ? `${product.title} — ${v.variantLabel}` : product.title,
              gtin: v.gtin || null,
              gtinType: v.gtin ? gtinType(v.gtin) : null,
              price: v.price,
              compareAtPrice: v.compareAtPrice,
              costPrice: v.costPrice,
              saleFrom: v.saleStart,
              saleTo: v.saleEnd,
              openingStock: v.trackInventory ? v.quantity : 0,
              weight: v.weight,
              weightUnit: v.weightUnit,
              length: v.length,
              width: v.width,
              height: v.height,
              dimensionUnit: v.dimensionUnit,
              media,
              active: publishLive && isCanonical,
              ecommerceEnabled: publishLive,
            };
          });
          try {
            if (plan.existingErpId) {
              const items = await appendCatalogProductVariants({
                productId: plan.existingErpId,
                variants: variantInputs,
                itemMetadata,
                taxable: product.taxable,
                taxCodeId: product.taxCodeId,
                syncSource: "seller_catalog_import",
              });
              if (!items) throw new Error("catalog write failed");
              items.forEach((item, k) => createdItems.set(newIdx[k], item));
            } else {
              const fam = await createCatalogProductFamily({
                name: product.title,
                slug: baseSlug,
                description: product.description || undefined,
                shortDescription: product.shortDescription || undefined,
                brand: product.brand || undefined,
                price: product.variants[0].price,
                specs: product.keyFeatures || undefined,
                ingredients: product.ingredients || undefined,
                directions: product.directions || undefined,
                warranty: undefined,
                category: product.categoryPath,
                productMetadata: product.warnings ? { warnings: product.warnings } : {},
                variants: variantInputs,
                taxonomyNodeId: product.categoryNodeId,
                itemMetadata,
                taxable: product.taxable,
                taxCodeId: product.taxCodeId,
                syncSource: "seller_catalog_import",
              });
              if (!fam) throw new Error("catalog write failed");
              fam.items.forEach((item, k) => createdItems.set(newIdx[k], item));
              createdProducts++;
            }
            createdVariants += createdItems.size;
          } catch {
            for (const vi of newIdx) {
              const v = product.variants[vi];
              pushErr({
                row: v.rowNumber,
                sku: v.sku,
                message: "the catalog write failed for this product — no catalog rows were created for it; the platform team can see the failure in the catalog sync log",
                raw: v.raw,
              });
            }
          }
        }

        // Seller-governance rows: one transaction per product covering
        // every variant that now has a catalog item (matched or new).
        const governIdx: number[] = [];
        product.variants.forEach((v, i) => {
          if (plan.matches[i] || createdItems.has(i)) governIdx.push(i);
        });
        if (governIdx.length === 0) continue;
        const planMatched: typeof matchedOut = [];
        const planCreated: typeof createdOut = [];
        try {
          await c.query("BEGIN");
          for (const i of governIdx) {
            const v = product.variants[i];
            const match = plan.matches[i];
            const catalogItemId = match?.productId ?? createdItems.get(i)!.catalogItemId;
            const listing = await ensureSellerListingRow(q, {
              tenantId: tenant,
              sellerId,
              productId: catalogItemId,
              sku: v.sku,
              title: product.title,
              description: product.description,
              brand: product.brand || null,
              gtin: v.gtin || null,
              priceDollars: v.price,
              stock: v.quantity,
              status: listingStatus,
            });
            await c.query(
              `UPDATE public.seller_listings
                  SET price = $1, compare_at_price = $2, stock = $3,
                      gtin = COALESCE($4, gtin), category_id = $5::uuid,
                      status = CASE WHEN status = 'active' THEN 'active' ELSE $6 END,
                      updated_at = now()
                WHERE id = $7::uuid`,
              [v.price, v.compareAtPrice, v.quantity, v.gtin || null, product.categoryNodeId, listingStatus, listing.listingId],
            );
            const inv = await ensureSellerInventoryRow(q, {
              tenantId: tenant,
              sellerId,
              listingId: listing.listingId,
              sku: v.sku,
              initialAvailable: v.quantity,
            });
            if (!inv.created || v.binLocation) {
              await c.query(
                `UPDATE public.seller_inventory
                    SET available = $1, bin_location = COALESCE($2, bin_location), updated_at = now()
                  WHERE tenant_id = $3 AND seller_id = $4::uuid AND listing_id = $5::uuid`,
                [v.quantity, v.binLocation, tenant, sellerId, listing.listingId],
              );
            }
            await c.query(
              `DELETE FROM public.seller_product_attributes WHERE tenant_id = $1 AND listing_id = $2::uuid`,
              [tenant, listing.listingId],
            );
            for (const at of product.attributes) {
              await c.query(
                `INSERT INTO public.seller_product_attributes
                   (tenant_id, listing_id, attribute_name, attribute_value)
                 VALUES ($1, $2::uuid, $3, $4)`,
                [tenant, listing.listingId, at.column, at.value],
              );
            }
            // The seller's OWN previously-imported product: its price
            // book row updates with the file. A house/canonical
            // product's price book is never a seller write.
            if (match && match.ownerSellerId === sellerId && match.productId && retailListId) {
              await c.query(
                `INSERT INTO public.commerce_prices
                   (tenant_id, price_list_id, catalog_item_id, price, compare_at_price, cost_price, valid_from, valid_to, shipping_cost)
                 VALUES ($1, $2::uuid, $3::uuid, $4, $5, $6, COALESCE($7::timestamptz, now()), $8::timestamptz, 0)
                 ON CONFLICT (catalog_item_id, price_list_id) DO UPDATE
                   SET price = EXCLUDED.price,
                       compare_at_price = EXCLUDED.compare_at_price,
                       cost_price = EXCLUDED.cost_price,
                       valid_from = EXCLUDED.valid_from,
                       valid_to = EXCLUDED.valid_to`,
                [tenant, retailListId, match.productId, v.price, v.compareAtPrice, v.costPrice, v.saleStart, v.saleEnd],
              );
            }
            if (match) {
              planMatched.push({ row: v.rowNumber, product_id: match.productId ?? "", product_name: match.productName ?? product.title, matched_by: match.matchedBy });
            } else {
              const item = createdItems.get(i)!;
              planCreated.push({ row: v.rowNumber, sku: v.sku, system_sku: item.sku, product_id: item.catalogItemId });
            }
          }
          // NOTE: product_attribute_values is deliberately NOT written
          // here. A live trigger on that table (trg_register_attributes
          // → register_product_attributes) references a relation
          // `product_nodes` that does not exist, so EVERY insert into
          // product_attribute_values fails at the database today
          // (verified live 2026-10-16 — this is why the designed
          // dictionary sits at 0 rows). The seller-facing dictionary
          // projection above (seller_product_attributes) carries the
          // validated values; PAV writes resume once the platform
          // fixes that trigger.
          await c.query("COMMIT");
          matchedOut.push(...planMatched);
          createdOut.push(...planCreated);
          successRows += governIdx.length;
        } catch (e) {
          await c.query("ROLLBACK").catch(() => {});
          const msg = e instanceof Error ? e.message : "Import failed for this product";
          for (const i of governIdx) {
            const v = product.variants[i];
            if (!errRows.has(v.rowNumber)) {
              pushErr({ row: v.rowNumber, sku: v.sku, message: msg, raw: v.raw });
            }
          }
        }
      }

      // Persist EVERY rejected row — the errors table is the seller's
      // durable record of what failed and why.
      for (const e of rowErrors) {
        await c.query(
          `INSERT INTO public.seller_catalog_import_errors
             (tenant_id, import_id, row_number, sku, error_message, raw_row)
           VALUES ($1, $2::uuid, $3, $4, $5, $6)`,
          [tenant, importId, e.row, e.sku, e.message, JSON.stringify(e.raw)],
        );
      }

      const errorRowCount = new Set(rowErrors.map((e) => e.row)).size;
      await c.query(
        `UPDATE public.seller_catalog_imports
            SET status = $1, success_rows = $2, error_count = $3, updated_at = now()
          WHERE id = $4::uuid`,
        [errorRowCount === 0 ? "completed" : "completed_with_errors", successRows, errorRowCount, importId],
      );

      return {
        importId,
        total: rows.length,
        success: successRows,
        created: createdProducts,
        createdVariants,
        createdItems: createdOut,
        matched: matchedOut,
        errors: rowErrors.map((e) => ({ row: e.row, sku: e.sku, error: e.message })),
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("forbidden" in out) {
      return NextResponse.json(
        { error: "Bulk import isn't enabled for this seller account." },
        { status: 403 },
      );
    }
    if ("fileError" in out) {
      return NextResponse.json({ error: out.fileError }, { status: 400 });
    }
    if ("dryRun" in out) {
      return NextResponse.json({ ok: true, ...out }, { status: 200 });
    }
    return NextResponse.json({ ok: true, ...out }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to run import" },
      { status: 500 },
    );
  }
}
