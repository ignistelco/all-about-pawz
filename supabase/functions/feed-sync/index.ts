// feed-sync — ENTERPRISE VERSION
// Writes directly to enterprise tables: erp_products, erp_product_variants,
// erp_product_skus, commerce_catalog_items, commerce_product_media
// Pipeline: pull products.json -> upsert stg_feed -> STRICT mapping ->
// upsert enterprise tables -> refresh sources.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

const TENANT_ID = "b2a3b20c-9816-5518-92db-f9395c063acd";

async function getSetting(sb: any, key: string, fallback: string): Promise<string> {
  const { data } = await sb.from("app_settings").select("value").eq("key", key).single();
  return data ? JSON.parse(data.value) : fallback;
}

const SOURCES = [
  { name: "petdropshipper", base: "https://petdropshipper.com/products.json?limit=250&page=" },
  { name: "earthbath", base: "https://earthbath.com/products.json?limit=250&page=" },
  { name: "iconicpet", base: "https://iconicpet.com/products.json?limit=250&page=" },
  { name: "kittymansions", base: "https://kittymansions.com/products.json?limit=250&page=" },
  { name: "warrenlondon", base: "https://warrenlondon.com/products.json?limit=250&page=" },
  { name: "bestfriendsbysheri", base: "https://bestfriendsbysheri.com/products.json?limit=250&page=" },
];

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) || "product";
}
function norm(s: string): string {
  // Identical to normKey in the app feed pipeline (kole-feed.ts): the
  // supplier_category_mapping.lookup_key values are keyed by this shape.
  return s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}
function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }
async function fetchWithRetry(url: string, tries = 5): Promise<Response> {
  let res: Response | null = null;
  for (let i = 0; i < tries; i++) {
    res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (supplier-feed-sync)" } });
    if (res.status !== 429) return res;
    await sleep(2000 * (i + 1));
  }
  return res!;
}

// Upsert a single product to enterprise tables
async function upsertEnterpriseProduct(sb: any, feed: any, supplierId: string, nodeIds: string[]) {
  const sourceProductId = `${feed.supplier}:${feed.source_product_id}`;
  const slug = slugify(feed.title || "product");

  // Preserve corrections made outside this sync. The category mapping
  // contributes its ONE node — it does not get to erase nodes a product
  // already carries (taxonomy repairs assign additional nodes by product
  // name, e.g. cat nodes on dual-species products CJ files under dog).
  // A wholesale metadata replace silently reverted those repairs on
  // every run, so metadata is MERGED and taxonomy is UNIONED, here and
  // in the catalog item below.
  const { data: prevErp } = await sb.from("erp_products")
    .select("metadata")
    .eq("tenant_id", TENANT_ID)
    .eq("source_product_id", sourceProductId)
    .maybeSingle();
  const prevErpMeta: Record<string, any> = (prevErp as any)?.metadata || {};
  const mergedNodeIds = Array.from(new Set([
    ...(Array.isArray(prevErpMeta.taxonomy_node_ids) ? prevErpMeta.taxonomy_node_ids : []),
    ...nodeIds,
  ]));

  // 1. Upsert erp_products
  const { data: erpProd, error: epErr } = await sb.from("erp_products").upsert({
    tenant_id: TENANT_ID,
    source_product_id: sourceProductId,
    product_type: "supplier_dropship",
    name: feed.title,
    description: feed.description || feed.title,
    brand: feed.vendor || "",
    is_inventory_item: false, // dropship
    is_sellable: true,
    is_purchasable: true,
    base_uom: "EA",
    is_active: true,
    metadata: {
      ...prevErpMeta,
      fulfillment_type: "supplier_dropship",
      supplier_id: supplierId,
      slug,
      handle: feed.handle,
      taxonomy_node_ids: mergedNodeIds,
      is_professional: prevErpMeta.is_professional ?? false,
    },
    updated_at: new Date().toISOString(),
  }, { onConflict: "tenant_id,source_product_id" }).select("id").single();
  if (epErr) throw new Error(`erp_products: ${epErr.message}`);
  const erpProductId = (erpProd as any).id;

  // 2. Upsert erp_product_variants (one per feed variant)
  for (const v of feed.variants || []) {
    const { data: variant, error: vErr } = await sb.from("erp_product_variants").upsert({
      tenant_id: TENANT_ID,
      product_id: erpProductId,
      name: v.title || "Default",
      attributes: {
        sku: v.sku,
        price: v.price,
        compare_at_price: v.compare_at_price,
        in_stock: v.in_stock,
        stock_quantity: v.stock_quantity,
        option_size: v.option_size,
        option_color: v.option_color,
        weight_lb: v.weight,
      },
      is_active: true,
      updated_at: new Date().toISOString(),
    }, { onConflict: "tenant_id,product_id,name" }).select("id").single();
    if (vErr) throw new Error(`erp_product_variants: ${vErr.message}`);
    const variantId = (variant as any).id;

    // 3. Upsert erp_product_skus
    const { data: sku, error: sErr } = await sb.from("erp_product_skus").upsert({
      tenant_id: TENANT_ID,
      product_id: erpProductId,
      variant_id: variantId,
      sku: v.sku || `${sourceProductId}-${variantId.slice(0, 8)}`,
      uom: "EA",
      unit_price: v.price || 0,
      is_active: (v.price || 0) > 0,
      updated_at: new Date().toISOString(),
    }, { onConflict: "tenant_id,variant_id" }).select("id").single();
    if (sErr) throw new Error(`erp_product_skus: ${sErr.message}`);
    const skuId = (sku as any).id;

    // 4. Upsert commerce_catalog_items (metadata merged + taxonomy
    // unioned exactly as on the ERP product above — never replaced).
    const { data: prevCi } = await sb.from("commerce_catalog_items")
      .select("metadata")
      .eq("sku_id", skuId)
      .maybeSingle();
    const prevCiMeta: Record<string, any> = (prevCi as any)?.metadata || {};
    const ciNodeIds = Array.from(new Set([
      ...(Array.isArray(prevCiMeta.taxonomy_node_ids) ? prevCiMeta.taxonomy_node_ids : []),
      ...mergedNodeIds,
    ]));
    const { error: cErr } = await sb.from("commerce_catalog_items").upsert({
      tenant_id: TENANT_ID,
      sku_id: skuId,
      item_type: "dropship",
      sku: v.sku,
      name: feed.title,
      description: feed.description,
      short_description: (feed.description || "").substring(0, 150),
      brand: feed.vendor,
      unit_of_measure: "EA",
      taxable: true,
      active: (v.price || 0) > 0,
      ecommerce_enabled: true,
      purchasable: true,
      sellable: (v.price || 0) > 0,
      metadata: {
        ...prevCiMeta,
        erp_product_id: erpProductId,
        fulfillment_type: "supplier_dropship",
        supplier_id: supplierId,
        source_product_id: sourceProductId,
        slug,
        taxonomy_node_ids: ciNodeIds,
      },
      updated_at: new Date().toISOString(),
    }, { onConflict: "sku_id" });
    if (cErr) throw new Error(`commerce_catalog_items: ${cErr.message}`);

    // 4b. Enqueue sync job for Stripe/Algolia (the triangle)
    // Get the catalog item ID we just upserted
    const { data: catItem } = await sb.from("commerce_catalog_items").select("id").eq("sku_id", skuId).single();
    if (catItem?.id) {
      // Enqueue for both Stripe and Algolia sync
      // The sync-worker will process this within 5 minutes
      await sb.rpc('enqueue_sync_job', {
        p_tenant_id: TENANT_ID,
        p_catalog_item_id: catItem.id,
        p_target: 'both',
        p_operation: 'upsert'
      }).then(
        () => {},
        (err) => console.error(`Failed to enqueue sync job for ${catItem.id}:`, err.message)
      );
    }

    // 5. Upsert commerce_product_media
    for (let i = 0; i < (feed.images || []).length; i++) {
      await sb.from("commerce_product_media").upsert({
        tenant_id: TENANT_ID,
        catalog_item_id: (await sb.from("commerce_catalog_items").select("id").eq("sku_id", skuId).single()).data?.id,
        media_type: "image",
        url: feed.images[i],
        sort_order: i,
        is_primary: i === 0,
      }, { onConflict: "catalog_item_id,url" });
    }
  }
}

serve(async (req: Request) => {
  try {
    const sb = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );
    const q = new URL(req.url).searchParams;
    const sourceFilter = q.get("source");

    const syncEnabled = await getSetting(sb, "sync.enabled", "true");
    if (syncEnabled !== "true") {
      return new Response(JSON.stringify({ skipped: "sync disabled" }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    const results = [];
    for (const src of SOURCES) {
      if (sourceFilter && src.name !== sourceFilter) continue;

      try {
        let page = 1;
        let hasMore = true;
        let synced = 0;

        while (hasMore) {
          const res = await fetchWithRetry(`${src.base}${page}`);
          if (!res.ok) {
            if (res.status === 429) {
              results.push({ source: src.name, status: "rate_limited" });
              break;
            }
            throw new Error(`HTTP ${res.status}`);
          }

          const data = await res.json();
          const products = data.products || [];
          if (!products.length) { hasMore = false; break; }

          for (const p of products) {
            // Map category via supplier_category_mapping — the table's live
            // shape is (supplier, lookup_key) -> primary_category/categories,
            // and those values are taxonomy_nodes NAMES the sync resolves
            // to node ids for this tenant (the same two-step the app-side
            // supplier syncs use, cf. kole-sync.ts). There are no
            // taxonomy_node_id / normalized_type columns on the table.
            const { data: mapping } = await sb.from("supplier_category_mapping")
              .select("primary_category, categories")
              .eq("supplier", src.name)
              .eq("lookup_key", norm(p.product_type || ""))
              .maybeSingle();

            if (!mapping) {
              // Quarantine unmapped
              await sb.from("quarantine").insert({
                tenant_id: TENANT_ID,
                supplier: src.name,
                source_product_id: String(p.id),
                title: p.title,
                reason: "no_category_mapping",
                raw_data: p,
              });
              continue;
            }

            const categoryNames = [
              String((mapping as any).primary_category || ""),
              ...(((mapping as any).categories as string[] | null) ?? []),
            ].map((n) => String(n || "").trim()).filter(Boolean);
            const { data: nodeRows } = categoryNames.length
              ? await sb.from("taxonomy_nodes")
                  .select("id")
                  .eq("tenant_id", TENANT_ID)
                  .in("name", [...new Set(categoryNames)])
              : { data: [] as { id: string }[] };
            const nodeIds = (nodeRows ?? []).map((n: any) => n.id);

            if (!nodeIds.length) {
              // Mapping exists but names no live taxonomy node — the
              // product cannot land in the catalog tree, so quarantine
              // it under its own reason instead of importing it bare.
              await sb.from("quarantine").insert({
                tenant_id: TENANT_ID,
                supplier: src.name,
                source_product_id: String(p.id),
                title: p.title,
                reason: "no_taxonomy_node",
                raw_data: p,
              });
              continue;
            }
            await upsertEnterpriseProduct(sb, {
              supplier: src.name,
              source_product_id: String(p.id),
              title: p.title,
              handle: p.handle,
              description: p.body_html,
              vendor: p.vendor,
              images: (p.images || []).map((img: any) => img.src),
              variants: (p.variants || []).map((v: any) => ({
                sku: v.sku,
                title: v.title,
                price: parseFloat(v.price) || 0,
                compare_at_price: parseFloat(v.compare_at_price) || null,
                in_stock: v.inventory_quantity > 0,
                stock_quantity: v.inventory_quantity,
                option_size: v.option1,
                option_color: v.option2,
                weight: v.weight,
              })),
            }, src.name, nodeIds);
            synced++;
          }

          page++;
          if (page > 20) hasMore = false; // safety
          await sleep(250);
        }

        results.push({ source: src.name, status: "ok", synced });
      } catch (e) {
        results.push({ source: src.name, status: "error", error: String(e) });
      }
    }

    return new Response(JSON.stringify({ results }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500, headers: { "Content-Type": "application/json" },
    });
  }
});
