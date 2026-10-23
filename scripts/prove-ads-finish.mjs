#!/usr/bin/env node
// ============================================================================
// prove-ads-finish.mjs — executable proof for the Ads finish work (the
// remainders the v2 rebuild named), exercised against the REAL shipped
// code paths on a scratch Postgres, the same way prove-ads-v2.mjs works:
//
//   1. Boots a scratch Postgres (embedded-postgres from PROVE_DEPS dir,
//      default /tmp/ads-proof-deps, or SCRATCH_DATABASE_URL).
//   2. Creates the legacy stubs, then applies the REAL files:
//      supabase/migrations/20261165_ads_v2_subsystem.sql,
//      supabase/ads-v2/house-port.sql, and the finish migration
//      supabase/migrations/20261167_ads_creative_review.sql.
//   3. Compiles the REAL src/lib/ads/serve-core.ts (+ src/lib/pg.ts)
//      with the repo TypeScript and runs serveAds() against the
//      scratch database. The admin acts are performed with the exact
//      UPDATE the admin routes issue (advertiser status, creative
//      status, rate-card item cpm) — the routes are thin wrappers
//      over those writes plus auth, and serve is the reader whose
//      behavior is the contract.
//   4. Cases:
//      A. admin suspends an advertiser -> their campaigns stop serving
//      B. creative pending review -> does not serve until approved
//      C. rate-card edit -> a launched campaign's snapshot is unchanged
//      D. the 4 newly mounted placements each return house inventory
//
// Run:  node scripts/prove-ads-finish.mjs
// Env:  SCRATCH_DATABASE_URL / PROVE_DEPS / TSC_NODE_MODULES (as v2).
// ============================================================================

import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import crypto from "node:crypto";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

function findNodeModules() {
  const candidates = [
    process.env.TSC_NODE_MODULES,
    path.join(REPO, "node_modules"),
    path.join(REPO, "..", "aapawz-wt-portal", "node_modules"),
    path.join(os.homedir(), "workspace", "aapawz-wt-portal", "node_modules"),
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, "typescript", "bin", "tsc")) && fs.existsSync(path.join(c, "pg"))) {
      return c;
    }
  }
  return null;
}
const NODE_MODULES = findNodeModules();
if (!process.env.PROVE_READY) {
  if (!NODE_MODULES) {
    console.error("FAIL: could not find a node_modules with typescript + pg (set TSC_NODE_MODULES).");
    process.exit(2);
  }
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...process.env, PROVE_READY: "1", NODE_PATH: NODE_MODULES },
  });
  process.exit(r.status ?? 1);
}
const { Client } = require("pg");

const SKIP_APPLY = process.argv.includes("--skip-apply");
let embedded = null;
let dbUrl = process.env.SCRATCH_DATABASE_URL || null;

function embeddedPkgDir() {
  const depsDir = process.env.PROVE_DEPS || "/tmp/ads-proof-deps";
  const cands = [
    path.join(depsDir, "node_modules", "embedded-postgres"),
    path.join(REPO, "node_modules", "embedded-postgres"),
  ];
  return cands.find((c) => fs.existsSync(path.join(c, "dist", "index.js"))) ?? null;
}

let manualPg = null;
async function bootManual(binDir, depsRoot) {
  const { execSync } = await import("node:child_process");
  execSync("id pgproof >/dev/null 2>&1 || useradd -m pgproof", { stdio: "pipe" });
  execSync(`chmod -R a+rX ${JSON.stringify(depsRoot)}`, { stdio: "pipe" });
  const dir = "/tmp/ads-proof-pgdata";
  execSync(`rm -rf ${dir} && mkdir -p ${dir} && chown pgproof:pgproof ${dir}`, { stdio: "pipe" });
  const asPg = (cmd) => execSync(`su pgproof -c ${JSON.stringify(cmd)}`, { stdio: "pipe" });
  asPg(`${binDir}/initdb -D ${dir} -U postgres --auth=trust --lc-messages=C`);
  asPg(`${binDir}/pg_ctl -D ${dir} -o "-p 55439 -k /tmp" -l /tmp/ads-proof-pg.log start`);
  manualPg = { binDir, dir };
  const admin = new Client({ connectionString: "postgres://postgres@127.0.0.1:55439/postgres" });
  await admin.connect();
  await admin.query(`CREATE DATABASE adsproof`);
  await admin.end();
  return "postgres://postgres@127.0.0.1:55439/adsproof";
}

async function bootEmbedded() {
  const pkgDir = embeddedPkgDir();
  if (!pkgDir) {
    console.error(
      "FAIL: no SCRATCH_DATABASE_URL and embedded-postgres not found " +
        `(looked in ${process.env.PROVE_DEPS || "/tmp/ads-proof-deps"} and the repo). ` +
        "Install it there or set SCRATCH_DATABASE_URL.",
    );
    process.exit(2);
  }
  const binDir = path.join(
    path.dirname(pkgDir),
    "@embedded-postgres",
    "linux-x64",
    "native",
    "bin",
  );
  if (typeof process.getuid === "function" && process.getuid() === 0 && fs.existsSync(binDir)) {
    return bootManual(binDir, path.resolve(pkgDir, "..", ".."));
  }
  const EmbeddedPostgres = (await import(pathToFileURL(path.join(pkgDir, "dist", "index.js")).href)).default;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ads-proof-pg-"));
  embedded = new EmbeddedPostgres({
    databaseDir: dir,
    user: "postgres",
    password: "postgres",
    port: 55439,
    persistent: false,
  });
  await embedded.initialise();
  await embedded.start();
  await embedded.createDatabase("adsproof");
  return "postgres://postgres:postgres@127.0.0.1:55439/adsproof";
}

async function stopEmbedded() {
  if (embedded) await embedded.stop();
  if (manualPg) {
    const { execSync } = await import("node:child_process");
    try {
      execSync(
        `su pgproof -c ${JSON.stringify(`${manualPg.binDir}/pg_ctl -D ${manualPg.dir} stop -m fast`)}`,
        { stdio: "pipe" },
      );
    } catch {}
    manualPg = null;
  }
}

const STUB_SQL = `
CREATE TABLE public.ad_placements (id uuid PRIMARY KEY, key text, name text, active boolean);
INSERT INTO public.ad_placements (id, key, name, active) VALUES
  ('10000000-0000-0000-0000-000000000001','plp_in_grid','Shop — In Grid',true),
  ('10000000-0000-0000-0000-000000000002','plp_below_grid','Shop — Below Grid',true),
  ('10000000-0000-0000-0000-000000000003','plp_right_rail','Shop — Right Rail',true),
  ('10000000-0000-0000-0000-000000000004','pdp_below_gallery','Product — Below Gallery',true),
  ('10000000-0000-0000-0000-000000000005','pdp_sidebar','Product — Sidebar',true),
  ('10000000-0000-0000-0000-000000000006','shop_sidebar','Shop — Sidebar',true),
  ('10000000-0000-0000-0000-000000000007','home_hero_secondary','Home — Hero Secondary',true),
  ('10000000-0000-0000-0000-000000000008','cart_cross_sell','Cart — Cross Sell',true),
  ('10000000-0000-0000-0000-000000000009','shop_grid_top','Shop — Grid Top',true);
CREATE TABLE public.ad_campaigns (id uuid PRIMARY KEY, name text, start_date timestamptz, end_date timestamptz);
INSERT INTO public.ad_campaigns (id, name) VALUES
  ('a6cdaf30-f6dc-4b41-a258-da9fd225f2ee','House — Creator & Affiliate Program');
CREATE TABLE public.ad_creatives (id uuid PRIMARY KEY, campaign_id uuid, headline text, body text,
  cta text, image_url text, companion_image text, link_url text, destination_url text);
INSERT INTO public.ad_creatives (id, campaign_id, headline, cta, image_url, link_url) VALUES
  ('20000000-0000-0000-0000-000000000001','a6cdaf30-f6dc-4b41-a258-da9fd225f2ee',
   'House creative','Learn more','https://example.com/house.png','/shop');
CREATE TABLE public.ad_campaign_placements (campaign_id uuid, placement_id uuid);
INSERT INTO public.ad_campaign_placements (campaign_id, placement_id)
  SELECT 'a6cdaf30-f6dc-4b41-a258-da9fd225f2ee', id FROM public.ad_placements;
CREATE TABLE public.ad_rate_card (placement_key text, cpm_cents int, active boolean);
INSERT INTO public.ad_rate_card VALUES ('plp_in_grid', 1500, true), ('default', 1000, true);
CREATE TABLE public.taxonomy_nodes (id uuid PRIMARY KEY, parent_id uuid, slug text, name text);
INSERT INTO public.taxonomy_nodes (id, parent_id, slug, name) VALUES
  ('11111111-1111-1111-1111-111111111111', NULL, 'dog', 'Dog'),
  ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111', 'grooming', 'Grooming'),
  ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', 'shampoo', 'Shampoo');
`;

function buildServeCore() {
  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "ads-proof-build-"));
  const tsc = path.join(NODE_MODULES, "typescript", "bin", "tsc");
  spawnSync(
    process.execPath,
    [
      tsc,
      path.join(REPO, "src/lib/ads/serve-core.ts"),
      path.join(REPO, "src/lib/pg.ts"),
      "--outDir", buildDir,
      "--module", "commonjs",
      "--target", "es2022",
      "--moduleResolution", "node",
      "--esModuleInterop",
      "--skipLibCheck",
    ],
    { stdio: "pipe" },
  );
  const servePath = path.join(buildDir, "ads", "serve-core.js");
  if (!fs.existsSync(servePath) || !fs.existsSync(path.join(buildDir, "pg.js"))) {
    throw new Error(`tsc did not emit serve-core/pg into ${buildDir}`);
  }
  let src = fs.readFileSync(servePath, "utf8");
  src = src
    .replace(/require\("server-only"\);?/g, "")
    .replace(/require\("@\/lib\/pg"\)/g, 'require("../pg")');
  fs.writeFileSync(servePath, src);
  return servePath;
}

let client;
let advertiserId;
const tierIds = {};

async function makeCampaign(opts) {
  const {
    name,
    tier,
    placements,
    cpm = 1000,
    creativeStatus = "active",
    status = "active",
  } = opts;
  const ins = await client.query(
    `INSERT INTO public.ad_campaigns
       (advertiser_id, tier_id, name, status, category_match_mode,
        starts_at, ends_at, daily_budget_cents, lifetime_budget_cents)
     VALUES ($1, $2, $3, $4, 'descendants', now() - interval '1 hour', now() + interval '30 days', 0, 0)
     RETURNING id::text AS id`,
    [advertiserId, tierIds[tier], name, status],
  );
  const id = ins.rows[0].id;
  const g = await client.query(
    `INSERT INTO public.ad_campaign_groups (campaign_id, name, status)
     VALUES ($1, 'Group 1', 'active') RETURNING id`,
    [id],
  );
  const cr = await client.query(
    `INSERT INTO public.ad_creatives
       (campaign_id, group_id, name, status, asset_url, click_url, headline, cta, width, height)
     VALUES ($1, $2, $3, $4, 'https://example.com/ad.png', '/shop', $5, 'Shop Now', 1200, 628)
     RETURNING id::text AS id`,
    [id, g.rows[0].id, name, creativeStatus, name],
  );
  for (const code of placements) {
    const p = await client.query(`SELECT id FROM public.ad_placements WHERE code = $1`, [code]);
    await client.query(
      `INSERT INTO public.ad_campaign_placements (campaign_id, placement_id) VALUES ($1, $2)`,
      [id, p.rows[0].id],
    );
    await client.query(
      `INSERT INTO public.ad_campaign_rates (campaign_id, placement_id, cpm_cents)
       VALUES ($1, $2, $3)`,
      [id, p.rows[0].id, cpm],
    );
  }
  return { id, creativeId: cr.rows[0].id };
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function main() {
  if (!dbUrl) dbUrl = await bootEmbedded();
  client = new Client({ connectionString: dbUrl });
  await client.connect();

  if (!SKIP_APPLY) {
    await client.query(STUB_SQL);
    const migration = fs.readFileSync(
      path.join(REPO, "supabase/migrations/20261165_ads_v2_subsystem.sql"),
      "utf8",
    );
    await client.query(migration);
    const housePort = fs.readFileSync(path.join(REPO, "supabase/ads-v2/house-port.sql"), "utf8");
    await client.query(housePort);
    const review = fs.readFileSync(
      path.join(REPO, "supabase/migrations/20261167_ads_creative_review.sql"),
      "utf8",
    );
    await client.query(review);
    console.log(
      "applied: stubs + 20261165_ads_v2_subsystem.sql + house-port.sql + 20261167_ads_creative_review.sql",
    );
  }

  const tiers = await client.query(`SELECT id, code FROM public.ad_tiers`);
  for (const r of tiers.rows) tierIds[r.code] = r.id;
  const adv = await client.query(
    `INSERT INTO public.ad_advertisers (user_id, display_name)
     VALUES ($1::uuid, 'Finish Proof Co') RETURNING id`,
    [crypto.randomUUID()],
  );
  advertiserId = adv.rows[0].id;
  const house = await client.query(
    `SELECT c.id::text AS id FROM public.ad_campaigns c
       JOIN public.ad_advertisers a ON a.id = c.advertiser_id AND a.is_system
      LIMIT 1`,
  );
  const houseId = house.rows[0]?.id;

  process.env.SUPABASE_DIRECT_CONNECTION = dbUrl;
  const servePath = buildServeCore();
  const { serveAds } = require(servePath);
  const uid = () => crypto.randomUUID();
  const serve = (placement) =>
    serveAds({ placement, ad_uid: uid(), device: "desktop", language: "en" });

  // Case A — admin suspends the advertiser (the exact UPDATE the
  // /api/admin/ads/advertisers/[id] PATCH issues): the campaign was
  // serving; after suspension none of the advertiser's ads serve.
  {
    const c = await makeCampaign({ name: "Suspendable", tier: "silver", placements: ["plp_in_grid"] });
    const before = await serve("plp_in_grid");
    const wasServing = before.ads.some((a) => a.campaign_id === c.id);
    await client.query(
      `UPDATE public.ad_advertisers SET status = 'suspended' WHERE id = $1`,
      [advertiserId],
    );
    const after = await serve("plp_in_grid");
    const stillServing = after.ads.some((a) => a.campaign_id === c.id);
    await client.query(
      `UPDATE public.ad_advertisers SET status = 'active' WHERE id = $1`,
      [advertiserId],
    );
    check(
      "A suspension: advertiser suspended -> their campaigns stop serving",
      wasServing && !stillServing && after.ads.every((a) => a.campaign_id === houseId),
      `before=${wasServing ? "serving" : "NOT SERVING"} after slots=${after.ads.map((a) => a.tier).join(",")}`,
    );
  }

  // Case B — creative approval gate (20261167): a campaign whose only
  // creative is pending_review does not serve; the admin approval
  // UPDATE (the /api/admin/ads/creatives/[id] PATCH write) flips it
  // to active and it serves.
  {
    const c = await makeCampaign({
      name: "Gated",
      tier: "silver",
      placements: ["plp_right_rail"],
      creativeStatus: "pending_review",
    });
    const pending = await serve("plp_right_rail");
    const blockedWhilePending = !pending.ads.some((a) => a.campaign_id === c.id);
    await client.query(
      `UPDATE public.ad_creatives SET status = 'active' WHERE id = $1`,
      [c.creativeId],
    );
    const approved = await serve("plp_right_rail");
    const servesAfterApproval = approved.ads.some((a) => a.campaign_id === c.id);
    check(
      "B creative gate: pending_review does not serve; approved serves",
      blockedWhilePending && servesAfterApproval,
      `pending blocked=${blockedWhilePending} after approval serves=${servesAfterApproval}`,
    );
  }

  // Case C — snapshot integrity: the campaign launched with a 1000c
  // CPM snapshot (what the launch route copies from the card). The
  // admin rate-card edit (the /api/admin/ads/rate-cards item upsert)
  // raises the card to 2000c; one serve must still charge exactly
  // the snapshot: 1000 millicents for one impression.
  {
    const c = await makeCampaign({
      name: "Snapshot",
      tier: "silver",
      placements: ["plp_below_grid"],
      cpm: 1000,
    });
    const placement = await client.query(
      `SELECT id FROM public.ad_placements WHERE code = 'plp_below_grid'`,
    );
    await client.query(
      `UPDATE public.ad_rate_card_items SET cpm_cents = 2000
        WHERE tier_id = $1 AND placement_id = $2`,
      [tierIds.silver, placement.rows[0].id],
    );
    const spendBefore = await client.query(
      `SELECT COALESCE(SUM(spend_millicents), 0)::bigint AS s
         FROM public.ad_campaign_daily WHERE campaign_id = $1`,
      [c.id],
    );
    const r = await serve("plp_below_grid");
    const served = r.ads.some((a) => a.campaign_id === c.id);
    const spendAfter = await client.query(
      `SELECT COALESCE(SUM(spend_millicents), 0)::bigint AS s
         FROM public.ad_campaign_daily WHERE campaign_id = $1`,
      [c.id],
    );
    const delta = Number(spendAfter.rows[0].s) - Number(spendBefore.rows[0].s);
    check(
      "C snapshot: rate-card edit to 2000c does not re-price a launched campaign (charges 1000 millicents)",
      served && delta === 1000,
      `served=${served} spend delta=${delta} millicents`,
    );
  }

  // Case D — the 4 placements mounted by the finish step
  // (home_hero_secondary on the landing page below the hero,
  // cart_cross_sell on the bag page, pdp_sidebar in the PDP info
  // column, shop_sidebar in the shop right rail) each return house
  // inventory from serve with no paid campaigns attached to them.
  {
    const mounted = ["home_hero_secondary", "cart_cross_sell", "pdp_sidebar", "shop_sidebar"];
    const outcomes = [];
    for (const code of mounted) {
      const r = await serve(code);
      outcomes.push(
        `${code}=${r.ads.length > 0 && r.ads.every((a) => a.campaign_id === houseId) ? "house" : "FAIL"}`,
      );
    }
    check(
      "D mounted placements: each of the 4 returns house inventory",
      outcomes.every((o) => o.endsWith("=house")),
      outcomes.join(" "),
    );
  }

  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} cases passed`);
  await client.end();
  await stopEmbedded();
  process.exit(passed === results.length ? 0 : 1);
}

main().catch(async (e) => {
  console.error("PROOF ERROR:", e);
  try { await client?.end(); } catch {}
  try { await stopEmbedded(); } catch {}
  process.exit(1);
});
