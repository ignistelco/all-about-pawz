#!/usr/bin/env node
// ============================================================================
// prove-ads-v2.mjs — executable proof for the Ads v2 serving contract.
//
// What it does, in order:
//   1. Gets a scratch Postgres: boots `embedded-postgres` when available
//      (PROVE_DEPS dir, default /tmp/ads-proof-deps, or ./node_modules),
//      or uses SCRATCH_DATABASE_URL when set.
//   2. Creates minimal stubs of the legacy tables the migration renames
//      (ad_campaigns / ad_creatives / ad_placements /
//      ad_campaign_placements / ad_rate_card) + taxonomy_nodes, seeded
//      with the known house campaign, then applies the REAL files:
//      supabase/migrations/20261165_ads_v2_subsystem.sql and
//      supabase/ads-v2/house-port.sql. (--skip-apply skips this step for
//      a database the coordinator already applied them to.)
//   3. Compiles the REAL src/lib/ads/serve-core.ts (+ src/lib/pg.ts)
//      with the repo TypeScript and runs serveAds() against the
//      scratch database. Nothing is re-implemented: the cases exercise
//      the shipped serving code.
//   4. Runs the 8 contract cases and prints PASS/FAIL per case.
//
// Run:  node scripts/prove-ads-v2.mjs
// Env:  SCRATCH_DATABASE_URL  use this Postgres instead of booting one
//       PROVE_DEPS            dir whose node_modules holds embedded-postgres
//       TSC_NODE_MODULES      node_modules dir holding typescript + pg
//                               (default: ../aapawz-wt-portal/node_modules,
//                               then ./node_modules)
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

// --- respawn once with NODE_PATH pointing at the modules we need -----------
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

// --- scratch database -------------------------------------------------------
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

// Postgres refuses to run as root, and the embedded-postgres package
// cannot cross root-owned paths with its spawned user. When this
// harness itself runs as root, boot the same bundled binaries
// manually as a throwaway unprivileged user.
let manualPg = null;
async function bootManual(binDir, depsRoot) {
  const { execSync } = await import("node:child_process");
  execSync("id pgproof >/dev/null 2>&1 || useradd -m pgproof", { stdio: "pipe" });
  // npm may extract the deps tree group-only; the unprivileged
  // server user needs read+traverse on every level of it.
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

// --- compile the real serve-core --------------------------------------------
function buildServeCore() {
  const buildDir = fs.mkdtempSync(path.join(os.tmpdir(), "ads-proof-build-"));
  const tsc = path.join(NODE_MODULES, "typescript", "bin", "tsc");
  // tsc exits nonzero on the unresolved "@/..." alias (TS2307) but
  // still emits; the alias is rewritten below, so only the emitted
  // files matter.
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

// --- seed helpers -------------------------------------------------------------
let client;
let advertiserId;
const tierIds = {};

async function makeCampaign(opts) {
  const {
    name,
    tier,
    placements,
    cpm = 1000,
    dailyBudgetCents = 0,
    lifetimeBudgetCents = 0,
    categories = [],
    matchMode = "descendants",
    status = "active",
  } = opts;
  const ins = await client.query(
    `INSERT INTO public.ad_campaigns
       (advertiser_id, tier_id, name, status, category_match_mode,
        starts_at, ends_at, daily_budget_cents, lifetime_budget_cents)
     VALUES ($1, $2, $3, $4, $5, now() - interval '1 hour', now() + interval '30 days', $6, $7)
     RETURNING id::text AS id`,
    [advertiserId, tierIds[tier], name, status, matchMode, dailyBudgetCents, lifetimeBudgetCents],
  );
  const id = ins.rows[0].id;
  const g = await client.query(
    `INSERT INTO public.ad_campaign_groups (campaign_id, name, status)
     VALUES ($1, 'Group 1', 'active') RETURNING id`,
    [id],
  );
  await client.query(
    `INSERT INTO public.ad_creatives
       (campaign_id, group_id, name, status, asset_url, click_url, headline, cta, width, height)
     VALUES ($1, $2, $3, 'active', 'https://example.com/ad.png', '/shop', $4, 'Shop Now', 1200, 628)`,
    [id, g.rows[0].id, name, name],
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
  for (const cat of categories) {
    await client.query(
      `INSERT INTO public.ad_campaign_categories (campaign_id, category_id) VALUES ($1, $2::uuid)`,
      [id, cat],
    );
  }
  return id;
}

// --- the run ------------------------------------------------------------------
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
    console.log("applied: stubs + 20261165_ads_v2_subsystem.sql + house-port.sql");
  }

  const tiers = await client.query(`SELECT id, code FROM public.ad_tiers`);
  for (const r of tiers.rows) tierIds[r.code] = r.id;
  const adv = await client.query(
    `INSERT INTO public.ad_advertisers (user_id, display_name)
     VALUES ($1::uuid, 'Proof Co') RETURNING id`,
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
  const serve = (placement, extra = {}) =>
    serveAds({ placement, ad_uid: uid(), device: "desktop", language: "en", ...extra });

  // Case 1 — two same-tier campaigns rotate least-delivered.
  {
    const a = await makeCampaign({ name: "Rot A", tier: "silver", placements: ["pdp_sidebar"] });
    const b = await makeCampaign({ name: "Rot B", tier: "silver", placements: ["pdp_sidebar"] });
    const counts = { [a]: 0, [b]: 0 };
    for (let i = 0; i < 10; i++) {
      const r = await serve("pdp_sidebar");
      const ad = r.ads[0];
      if (ad && counts[ad.campaign_id] !== undefined) counts[ad.campaign_id]++;
    }
    check(
      "1 rotation: two same-tier campaigns alternate least-delivered",
      counts[a] + counts[b] === 10 && Math.abs(counts[a] - counts[b]) <= 1,
      `A=${counts[a]} B=${counts[b]} of 10`,
    );
  }

  // Case 2 — platinum fills before gold (and silver) within the page cap.
  {
    const p = await makeCampaign({ name: "Tier P", tier: "platinum", placements: ["plp_in_grid"] });
    const g = await makeCampaign({ name: "Tier G", tier: "gold", placements: ["plp_in_grid"] });
    const s = await makeCampaign({ name: "Tier S", tier: "silver", placements: ["plp_in_grid"] });
    const r = await serve("plp_in_grid");
    const order = r.ads.map((x) => x.campaign_id);
    check(
      "2 tier fill: platinum, then gold, then silver",
      order[0] === p && order[1] === g && order[2] === s,
      `order=${order.map((x) => (x === p ? "P" : x === g ? "G" : x === s ? "S" : "?")).join(",")}`,
    );
  }

  // Case 3 — gold fills the remainder when no platinum is eligible.
  {
    const g = await makeCampaign({ name: "Rem G", tier: "gold", placements: ["plp_below_grid"] });
    const s = await makeCampaign({ name: "Rem S", tier: "silver", placements: ["plp_below_grid"] });
    const r = await serve("plp_below_grid");
    check(
      "3 remainder: gold first, silver next, house tops up the page",
      r.ads[0]?.campaign_id === g && r.ads[1]?.campaign_id === s && r.ads[2]?.campaign_id === houseId,
      `slots=${r.ads.map((x) => x.tier).join(",")}`,
    );
  }

  // Case 4 — house fills when no paid campaign is eligible.
  {
    const r = await serve("cart_cross_sell");
    check(
      "4 house fill: no paid eligible -> house serves",
      r.ads.length === 1 && r.ads[0].campaign_id === houseId,
      `ads=${r.ads.length}`,
    );
  }

  // Case 5 — daily budget cap drops a campaign mid-day.
  {
    const c = await makeCampaign({
      name: "Capped",
      tier: "silver",
      placements: ["pdp_below_gallery"],
      cpm: 1000, // 1 cent per impression
      dailyBudgetCents: 2,
    });
    const seen = [];
    for (let i = 0; i < 3; i++) {
      const r = await serve("pdp_below_gallery");
      seen.push(r.ads[0]?.campaign_id === c ? "capped" : r.ads[0]?.tier ?? "none");
    }
    check(
      "5 daily cap: campaign serves until the cap, then drops",
      seen[0] === "capped" && seen[1] === "capped" && seen[2] === "house",
      `sequence=${seen.join(",")}`,
    );
  }

  // Case 6 — frequency cap drops a campaign per viewer.
  {
    const f = await makeCampaign({ name: "Freq", tier: "silver", placements: ["shop_sidebar"] });
    const viewer = uid();
    const r1 = await serveAds({ placement: "shop_sidebar", ad_uid: viewer });
    const r2 = await serveAds({ placement: "shop_sidebar", ad_uid: viewer });
    const r3 = await serveAds({ placement: "shop_sidebar", ad_uid: uid() });
    check(
      "6 frequency: same viewer capped at the tier cap, fresh viewer serves again",
      r1.ads[0]?.campaign_id === f && r2.ads[0]?.campaign_id === houseId && r3.ads[0]?.campaign_id === f,
      `silver cap=1/day`,
    );
  }

  // Case 7 — descendants targeting matches a leaf; exact does not.
  {
    const GROOMING = "22222222-2222-2222-2222-222222222222";
    const LEAF = "33333333-3333-3333-3333-333333333333";
    const d = await makeCampaign({
      name: "Desc",
      tier: "silver",
      placements: ["home_hero_secondary"],
      categories: [GROOMING],
      matchMode: "descendants",
    });
    const r1 = await serve("home_hero_secondary", { category_id: LEAF });
    const e = await makeCampaign({
      name: "Exact",
      tier: "silver",
      placements: ["home_hero_secondary"],
      categories: [GROOMING],
      matchMode: "exact",
    });
    const r2 = await serve("home_hero_secondary", { category_id: LEAF });
    check(
      "7 descendants: leaf page matches the ancestor's campaign; exact-mode twin does not take it",
      r1.ads[0]?.campaign_id === d && r2.ads[0]?.campaign_id === d,
      `exact campaign ${e ? "present" : "missing"}`,
    );
  }

  // Case 8 — a paused campaign never serves.
  {
    const z = await makeCampaign({ name: "Pausable", tier: "silver", placements: ["plp_right_rail"] });
    const r1 = await serve("plp_right_rail");
    await client.query(`UPDATE public.ad_campaigns SET status = 'paused' WHERE id = $1`, [z]);
    const r2 = await serve("plp_right_rail");
    check(
      "8 paused: active serves, paused never does",
      r1.ads[0]?.campaign_id === z && r2.ads[0]?.campaign_id === houseId,
      "",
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
