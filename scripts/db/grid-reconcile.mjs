#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Grid scope-gap reconciliation — shop_grid_cards vs the live catalog rule.
//
// Measures the SAME fill rule the refresh path applies (migration 20261181 +
// src/lib/shop/grid-refresh.ts): active + sellable + ecommerce_enabled +
// priced > 0 + approved seller, slug-deduped with the cheapest listing
// winning, scoped to the site tenant. The GAP = live count − table count.
// A non-zero gap means the materialized grid is serving fewer (or more)
// cards than the live grid would — drift the hourly grid-refresh cron is
// supposed to heal; this script is the auditor that proves whether it is.
//
// Per department root: recursive subtree over taxonomy_nodes, the same rule
// on both sides, so a per-department shortfall (e.g. a seller approved
// after the last refresh, or a taxonomy re-parenting) shows up by name.
//
// Usage:
//   node scripts/db/grid-reconcile.mjs [--json] [--node <taxonomy-id>]...
//
// Connection: SUPABASE_TX_POOLER → SUPABASE_SESSION_POOLER →
// SUPABASE_DIRECT_CONNECTION → DATABASE_URL (same order as lib/pg).
// .env.local is parsed inline (no dotenv dependency).
// Exit code 1 when the total gap is non-zero (CI-able).
// ---------------------------------------------------------------------------

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Client } = require("pg");

// ── env (repo-root .env.local + process env) ──────────────────────────────
function loadDotEnv() {
  try {
    const raw = readFileSync(new URL("../../.env.local", import.meta.url), "utf8");
    for (const line of raw.split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const val = m[2].replace(/^["']|["']$/g, "");
      if (!(m[1] in process.env)) process.env[m[1]] = val;
    }
  } catch {
    /* no .env.local — rely on process env */
  }
}
loadDotEnv();

function connectionUrl() {
  for (const key of ["SUPABASE_TX_POOLER", "SUPABASE_SESSION_POOLER", "SUPABASE_DIRECT_CONNECTION", "DATABASE_URL"]) {
    const raw = (process.env[key] || "").trim().replace(/^["']|["']$/g, "");
    if (raw.startsWith("postgres")) return raw;
  }
  console.error("[grid-reconcile] no connection string configured");
  process.exit(2);
}

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const nodeArgs = [];
for (let i = 0; i < args.length; i++) if (args[i] === "--node") nodeArgs.push(args[++i]);

const tenant = process.env.SUPABASE_TENANT_ID;
if (!tenant) {
  console.error("[grid-reconcile] SUPABASE_TENANT_ID is not set — the live rule is tenant-scoped");
  process.exit(2);
}

// The fill rule, verbatim in spirit: the same WHERE the refresh INSERT and
// the grid core both apply. One query shape serves total and per-root.
const itemsWhere = `
  FROM commerce_catalog_items ci
  JOIN erp_product_skus es ON es.id = ci.sku_id
  JOIN erp_products ep ON ep.id = es.product_id
  LEFT JOIN erp_product_variants ev ON ev.id = es.variant_id
  LEFT JOIN commerce_prices cp ON cp.catalog_item_id = ci.id
    AND cp.price_list_id = (SELECT id FROM commerce_price_lists
      WHERE tenant_id = ci.tenant_id AND code = 'RETAIL' AND active LIMIT 1)
    AND (cp.valid_to IS NULL OR cp.valid_to >= now())
  WHERE ci.active = true AND ci.sellable = true AND ci.ecommerce_enabled = true
    AND COALESCE(ci.metadata->>'slug', '') <> ''
    AND COALESCE(cp.price, es.unit_price) > 0
    AND ci.tenant_id = $1::uuid
    AND (ci.metadata->>'seller_id' IS NULL OR EXISTS (
      SELECT 1 FROM public.sellers ps
       WHERE ps.id::text = ci.metadata->>'seller_id' AND ps.status = 'approved'))
`;

const liveTotalSql = `
  WITH items AS (
    SELECT ci.metadata->>'slug' AS slug,
           COALESCE(cp.price, es.unit_price) AS price,
           ci.created_at
    ${itemsWhere}
  )
  SELECT COUNT(*)::int AS n FROM (
    SELECT slug, ROW_NUMBER() OVER (PARTITION BY slug
      ORDER BY price ASC NULLS LAST, created_at DESC) AS rn
    FROM items
  ) d WHERE rn = 1`;

const liveRootSql = `
  WITH RECURSIVE subtree AS (
    SELECT id FROM public.taxonomy_nodes WHERE id::text = $2::text
    UNION ALL
    SELECT n.id FROM public.taxonomy_nodes n JOIN subtree s ON n.parent_id = s.id
  ),
  items AS (
    SELECT ci.metadata->>'slug' AS slug,
           COALESCE(cp.price, es.unit_price) AS price,
           ci.created_at
    ${itemsWhere}
      AND ci.metadata->'taxonomy_node_ids' ?| (SELECT ARRAY(SELECT id::text FROM subtree))
  )
  SELECT COUNT(*)::int AS n FROM (
    SELECT slug, ROW_NUMBER() OVER (PARTITION BY slug
      ORDER BY price ASC NULLS LAST, created_at DESC) AS rn
    FROM items
  ) d WHERE rn = 1`;

const tableRootSql = `
  WITH RECURSIVE subtree AS (
    SELECT id FROM public.taxonomy_nodes WHERE id::text = $1::text
    UNION ALL
    SELECT n.id FROM public.taxonomy_nodes n JOIN subtree s ON n.parent_id = s.id
  )
  SELECT COUNT(*)::int AS n FROM public.shop_grid_cards
   WHERE taxonomy_node_ids && (SELECT ARRAY(SELECT id::text FROM subtree))`;

const client = new Client({
  connectionString: connectionUrl(),
  connectionTimeoutMillis: 15000,
  statement_timeout: 120000,
});

async function main() {
  await client.connect();

  const table = await client.query(
    `SELECT COUNT(*)::int AS n, MAX(refreshed_at) AS refreshed FROM public.shop_grid_cards`,
  );
  const live = await client.query(liveTotalSql, [tenant]);

  const tableN = table.rows[0].n;
  const liveN = live.rows[0].n;
  const refreshedAt = table.rows[0].refreshed;
  const ageHours = refreshedAt ? (Date.now() - new Date(refreshedAt).getTime()) / 3600000 : null;

  const roots = [];
  if (nodeArgs.length > 0) {
    for (const id of nodeArgs) {
      const nameRow = await client.query(`SELECT name::text AS name FROM public.taxonomy_nodes WHERE id::text = $1`, [id]);
      const [liveR, tableR] = await Promise.all([
        client.query(liveRootSql, [tenant, id]),
        client.query(tableRootSql, [id]),
      ]);
      roots.push({
        node: id,
        name: nameRow.rows[0]?.name ?? "(unknown)",
        live: liveR.rows[0].n,
        table: tableR.rows[0].n,
        gap: liveR.rows[0].n - tableR.rows[0].n,
      });
    }
  } else {
    const rootRows = await client.query(
      `SELECT id::text AS id, name::text AS name FROM public.taxonomy_nodes WHERE parent_id IS NULL ORDER BY name`,
    );
    for (const r of rootRows.rows) {
      const [liveR, tableR] = await Promise.all([
        client.query(liveRootSql, [tenant, r.id]),
        client.query(tableRootSql, [r.id]),
      ]);
      roots.push({ node: r.id, name: r.name, live: liveR.rows[0].n, table: tableR.rows[0].n, gap: liveR.rows[0].n - tableR.rows[0].n });
    }
  }

  const result = {
    table_rows: tableN,
    live_scope_rows: liveN,
    total_gap: liveN - tableN,
    last_refreshed_at: refreshedAt,
    refresh_age_hours: ageHours == null ? null : Math.round(ageHours * 10) / 10,
    per_root: roots,
  };

  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log("shop_grid_cards reconciliation — table vs live fill rule");
    console.log(`  table rows      : ${tableN}`);
    console.log(`  live scope rows : ${liveN}`);
    console.log(`  TOTAL GAP       : ${liveN - tableN}`);
    console.log(`  last refresh    : ${refreshedAt ? `${refreshedAt.toISOString()} (${result.refresh_age_hours}h ago)` : "never"}`);
    console.log("  per department root:");
    for (const r of roots) {
      const flag = r.gap === 0 ? "ok" : r.gap > 0 ? "MISSING" : "EXTRA";
      console.log(`    ${r.name.padEnd(28)} live=${String(r.live).padStart(5)} table=${String(r.table).padStart(5)} gap=${String(r.gap).padStart(4)}  ${flag}`);
    }
  }

  await client.end();
  process.exit(liveN - tableN === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("[grid-reconcile] failed:", e?.message || e);
  process.exit(2);
});
