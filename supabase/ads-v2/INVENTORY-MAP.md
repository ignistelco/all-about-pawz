# Ads v2 — Inventory, Map, and Build Plan

Branch `agent/ads-v2` off `marketplace-sprint-2026-10-23 @ 55c20f41`.
Implements Sunny's Production Ad Architecture (2026-10-23): a small,
deterministic, direct-sold ad subsystem. **No auction, no bids, no pacing,
no optimizer — the schema makes them impossible.**

Nothing in this branch writes to the live database. All SQL is files for
the coordinator to apply, in the order listed at the bottom.

---

## 1. What exists today (inventory)

Three disconnected ad systems exist in the codebase right now:

### A. The Ad Center sprawl — `public.ad_*` (32 tables)
- **API**: 43 route files under `src/app/api/ads/*` (account, campaigns,
  creatives, groups, audiences, serve, click, billing/*, leads, splits,
  rebates, sponsors, programmatic, exchange-adjacent, team, tiers, …).
- **Lib**: `src/lib/ads-server.ts` (org bridge, ad-account writer,
  targeting normalize/evaluate, viewer key, frequency caps, unbilled
  ledger math), `src/lib/adportal-pg.ts`.
- **Portal**: ~340 pages under `src/app/(adportal)/ads/*`; the one real
  create wizard is `/ads/campaigns/create` (515 lines);
  `/ads/ads-manager/campaigns/create` is a 6-line redirect to it.
- **Identity model**: campaigns belong to an **organization** (developer
  portal's `organizations` row via `developer_profiles.user_id`), plus
  `tenant_id` = master tenant `b2a3b20c-9816-5518-92db-f9395c063acd`.
  An individual user has no advertiser row of their own.
- **Serving** (`GET /api/ads/serve`): admission by tenant + status +
  group placements/targeting jsonb; **`ORDER BY random()`** — no tiers,
  no rotation fairness, no reservation; spend accrues per impression as
  a **float dollar** amount (`cpm_cents/100000`) onto `ad_analytics.spend`
  and `ad_campaigns.spent`, best-effort, non-atomic; price read live from
  `ad_rate_card` at serve time, so editing the card re-prices running
  campaigns. Frequency counted by summing `ad_analytics` rows.
- **Client contract**: `src/components/ads/ad-slot.tsx` fetches
  `GET /api/ads/serve?placement=<key>`, renders `ads[0]` (headline, body,
  cta, image_url, click_url), CTA goes through
  `GET /api/ads/click/[creativeId]` (records into `ad_analytics`, 307s).
  Mounted slots: `plp_in_grid`, `plp_below_grid`, `plp_right_rail`
  (Marketplace), `pdp_below_gallery` (PDP).
- **Live data**: exactly 1 ad account / 1 house campaign
  (`a6cdaf30-f6dc-4b41-a258-da9fd225f2ee`, "House — Creator & Affiliate
  Program") / 1 house creative. Seed data, recreatable.

### B. The seller door — a separate mini-system
- `public.seller_ad_campaigns` + `public.seller_advertising_enrollments`,
  gated by `seller_capabilities.can_advertise`.
- API: `src/app/api/seller/advertising/{route,campaigns,destinations}.ts`;
  admin queue: `src/app/api/admin/seller-advertising/route.ts`.
- Pages: `src/app/(portals)/seller/advertising/*` (9 pages).
- These campaigns **never serve** — serve reads only system A.

### C. Reference data
- `public.ad_rate_card`: 10 rows live, `placement_key → cpm_cents`
  (7 seeded by record 20261160 incl. a `default` row at 1000; PLP keys
  added live). **No tier dimension exists anywhere in pricing.**
- `public.ad_budget_tiers` / `public.ad_account_tiers`: 4+4 reference
  rows (record 20261164) — marketing labels (Bronze/Silver/Gold/
  Platinum spend thresholds), **not** serving tiers. Not the spec's
  `ad_tiers`; left alone by this build, retired with the sprawl.

### Foundations the new system reuses (verified in code)
- **User identity**: Supabase auth user id (uuid string) —
  `getCurrentUser()` / `getSession()` in `src/lib/auth/server.ts`;
  `developer_profiles.user_id` is that id.
- **Taxonomy identity**: `public.taxonomy_nodes` — `id` **uuid**,
  `parent_id` uuid, `depth`, `slug`, `status`; items link via
  `public.commerce_catalog_item_taxonomy.node_id`. Subtrees are resolved
  by walking `parent_id` (see `subtreeIds` in
  `src/lib/shop/taxonomy-db.ts`). There is no ltree/path column.
- **Transactions**: `getPg()` in `src/lib/pg.ts` returns a pooled client;
  `BEGIN/COMMIT` + row locks are an established pattern
  (`src/lib/admin/manual-overrides.ts`).
- **Anonymous ad identity**: the `aapw_avid` cookie (uuid, 1y, httpOnly),
  set by serve (`src/lib/ads-server.ts` `resolveViewerKey`).

---

## 2. Old table → new design map (the 32 live `ad_*` tables)

New subsystem tables (18, per spec §§2–15 + named adaptations +
the 2026-10-23 steering refinements):
`ad_advertisers`, `ad_tiers`, `ad_placements`, `ad_campaigns`,
`ad_campaign_placements`, `ad_campaign_categories`, `ad_campaign_targeting`,
`ad_campaign_groups` (steering: Campaign → Ad Groups → Creatives),
`ad_creatives`, `ad_creative_assets` (steering: Z7),
`ad_experiments` + `ad_experiment_variants` (steering: Y4),
`ad_rate_cards`, `ad_rate_card_items`, `ad_campaign_rates`
(adaptation A4), `ad_campaign_daily`, `ad_frequency`, `ad_events`.
Plus `ad_campaigns.category_match_mode` (spec §8),
`ad_campaigns.special_category` (Y3 declaration, reviewed in W9), and
the P3 lifecycle status set on `ad_campaigns.status`:
draft → scheduled → preflight → approved → active (→ paused/ended).

| Old table | Disposition |
|---|---|
| `ad_campaigns` (uuid, org-keyed) | **COLLIDES** → renamed `ad_legacy_campaigns` in 20261165; new spec table takes the name |
| `ad_creatives` (uuid) | **COLLIDES** → `ad_legacy_creatives`; new spec table |
| `ad_placements` (uuid, key/name/surface) | **COLLIDES** → `ad_legacy_placements`; new table seeded from it (8 keys, §4 below) |
| `ad_campaign_placements` (uuid) | **COLLIDES** → `ad_legacy_campaign_placements`; new spec table |
| `ad_rate_card` (placement_key → cpm) | Pricing migrated into `ad_rate_card_items` by 20261165 (INSERT…SELECT at apply time); table itself retired later |
| `ad_accounts` (org-keyed) | Identity replaced by `ad_advertisers` (user-keyed). **Retained** for now: the existing billing surfaces (AB8/AB9) still read it; retires on a separate order once they are repointed |
| `ad_analytics` | Replaced by `ad_events` + `ad_campaign_daily`. **Dropped** by the retirement script |
| `ad_frequency_caps` | Replaced by tier caps + `ad_frequency`. **Dropped** by the retirement script |
| `ad_groups` | Replaced by `ad_campaign_groups` (creative organization) + campaign-level placements/categories/targeting. **Dropped** by the retirement script |
| `ad_campaign_splits` | Replaced by `ad_experiments` + `ad_experiment_variants` (steering). **Dropped** by the retirement script |
| `ad_exchange_partners`, `ad_programmatic_deals` | The forbidden system itself (spec §26; tree AC5/U17 are NOT PART OF THIS ENGINE). **Dropped** by the retirement script |
| `ad_account_tiers` | **Retained** — AB7 business account tier, an existing system and a SEPARATE concept from `ad_tiers` delivery tiers (never merged) |
| `ad_budget_tiers` | **Retained** — Y10 commercial recommendation data |
| `ad_rebates` | **Retained** — Y11 rebate offers (admin/compliance) |
| `ad_account_verifications` | **Retained** — AB4 business verification records |
| `ad_team_members` | **Retained** — AB5/AB6 current stand-in. No generic business-membership system exists in the codebase yet (organizations is the nearest platform object); the node map names it as a dependency. No ad-specific RBAC is invented |
| `ad_audiences`, `ad_account_settings`, `ad_account_roles`, `ad_campaign_templates`, `ad_automations`, `ad_catalog_feeds`, `ad_inventory_forecasts`, `ad_marketplace_listings`, `ad_smart_links`, `ad_sponsor_campaigns` | **Retained** — portal/workflow surfaces (Z1, 2.6/2.7, W5, W6/W7, AC1/AC2, Y9/U19, W8, U18). Their repointing onto the new APIs is follow-up work, named in the final report |
| `ad_leads`, `ad_markers`, `ad_notifications` | **Retained** — the lead subsystem (AA3/AA4) and AC4 notifications. Not part of the serving schema. Caveat: `ad_leads.campaign_id`/`creative_id` are uuid references to the legacy tables; the v2 repoint of those references is a named follow-up (the FK constraint drops with the legacy tables; the lead rows remain) |
| `ad_payment_methods`, `ad_transactions` | **Retained** — AB8/AB9 existing payments/billing. The engine's charge reference is `ad_campaign_daily` spend; billing itself is outside the serving contract |

Non-`ad_*` tables: `seller_ad_campaigns`, `seller_advertising_enrollments`,
`seller_capabilities` — untouched by the schema; the seller door's
campaigns API is repointed at the new advertiser APIs in step 5.

### Column map for the replaced core (what deliberately dies)
- `ad_campaigns.objective` (enum), `delivery_goal`, `budget_strategy`,
  `cbo`, `split_test`, `special_category`, `organization_id`, `tenant_id`,
  float-dollar `daily_budget`/`lifetime_budget`/`spent` → **die**.
  Replaced by: `advertiser_id`, `tier_id`, `category_match_mode`,
  integer-cent budgets, milli-cent spend accumulation (A5).
- `ad_creatives.companion_image`, `audio_url`, `logo`, `destination_url`,
  denormalized `impressions`/`clicks`/`ctr` counters → **die** (counters
  live in `ad_events`/`ad_campaign_daily` now). `headline`/`body`/`cta`
  survive as adaptation A3.
- `ad_placements.surface`/`slot`/`dimensions` → die; `key`/`name` carry
  over; `max_per_page` is new.

## 3. Placement seeds (spec §4, from the 9 existing keys)
Seeded from `ad_legacy_placements` at apply time, **excluding
`shop_grid_top`** (Sunny's standing ruling: no ad above content — the row
is retired, not carried). `max_per_page` seeds: `plp_in_grid` 3,
`plp_below_grid` 3, `plp_right_rail` 1, `pdp_below_gallery` 1,
`pdp_sidebar` 1, `shop_sidebar` 1, `home_hero_secondary` 1,
`cart_cross_sell` 1. (The old serve returned up to 3 per placement;
AdSlot renders the first.) These are data, adjustable without code.

Mounted today: `plp_in_grid`, `plp_below_grid`, `plp_right_rail`,
`pdp_below_gallery`. **Unmounted** (frontend work for the coordinator,
listed in the final report): `home_hero_secondary`, `cart_cross_sell`,
`pdp_sidebar`, `shop_sidebar`.

## 4. Rate-card migration (spec §§10–11) and the named gap
The old card prices **placements only**. The new items are
tier × placement. At apply time 20261165 inserts, for every legacy
`ad_rate_card` row, one item per paid tier (platinum/gold/silver) at
**the placement's existing CPM** (`COALESCE(placement row, 'default'
row)`), under one rate card "Standard (migrated 2026-10-23)".
**Gap, named:** tier price differentiation has never existed; items
carry the placement price flat across tiers until the owner prices
tiers. House tier gets no items (house is never billed; its snapshot
CPM is 0).

## 5. Named adaptations (spec followed; these points adapted to this codebase)
- **A1 — identity types.** Spec writes `user_id BIGINT` and
  `category_id BIGINT`; this platform's user ids and taxonomy node ids
  are **uuid**. `ad_advertisers.user_id` is `uuid UNIQUE`, and
  `ad_campaign_categories.category_id` is `uuid REFERENCES
  taxonomy_nodes(id)`. All ad-internal ids stay `BIGSERIAL` per spec.
- **A2 — house advertiser.** The house advertiser is the platform
  itself, not a marketplace user: `ad_advertisers.user_id` is nullable,
  with `is_system boolean` + a partial unique index guaranteeing
  exactly one system advertiser. Its campaigns sit at the house tier.
- **A3 — creative render fields.** `ad_creatives` keeps `headline`,
  `body`, `cta` (nullable) beside the spec's `asset_url`/`click_url` —
  the storefront card renders them today.
- **A4 — per-placement rate snapshots.** A campaign can carry several
  placements at different CPMs, so one `cpm_cents` column on the
  campaign cannot be truthful. Snapshots live in
  `ad_campaign_rates (campaign_id, placement_id, cpm_cents,
  rate_card_item_id)` written at launch; serve prices from the
  snapshot for the placement being served.
- **A5 — exact spend.** CPM is cents per 1000 impressions, so one
  impression costs fractional cents. `ad_campaign_daily` and
  `ad_campaigns` accumulate **milli-cents** (`spend_millicents`,
  exact: +`cpm_cents` per impression) and expose the spec's integer
  `spend_cents` as a **generated column** (`millicents / 1000`, floor).
  Budget checks compare in milli-cents against `cap_cents * 1000`.
  No impression is ever free or double-charged by rounding.
- **A6 — category semantics.** A campaign with **no**
  `ad_campaign_categories` rows is sitewide (matches any context,
  including no context) — this is also how the house campaign fills
  everywhere. With rows: `exact` = request node is a targeted node;
  `descendants` = a targeted node is the request node or one of its
  ancestors (resolved at serve time by walking `taxonomy_nodes.parent_id`
  up from the request node — the taxonomy's own hierarchy; **no
  descendant rows are ever written**, per spec §21). A request with no
  category context matches only sitewide campaigns.
- **A8 — two small fields.** `ad_advertisers.display_name` (the Ad
  Center account surface renames the business; the spec's minimal
  advertiser table has nowhere to put it) and `ad_events.tracking_id`
  (the id returned per served ad, so a click joins the impression that
  produced it — spec §24 returns a tracking_id with nowhere to land).
- **A7 — frequency identity.** Per spec §13, frequency keys on the
  anonymous `ad_uid` only, never on the person's identity. Serve
  resolves `ad_uid` from the `aapw_avid` cookie (GET) or the request
  body (POST); when absent it issues one. (The old system keyed
  signed-in viewers by user id; that stops.)

## 6. Build order (Sunny's: schema + serving contract before dashboard)
1. This inventory + map. ✅
2. `supabase/migrations/20261165_ads_v2_subsystem.sql` — renames the 4
   colliding tables to `ad_legacy_*`, creates the 14 new tables,
   seeds tiers + placements, migrates the rate card.
   `supabase/ads-v2/house-port.sql` — recreates the house
   advertiser/campaign/creative from the legacy rows (run after
   20261165). `supabase/ads-v2/retire-old-ad-tables.sql` — drops ONLY
   the tables the subsystem replaces outright plus the forbidden
   auction/programmatic pair (**run only on coordinator/Sunny order**,
   after the port is proven; everything backing a (b)/(c) tree surface
   is retained — see the map table above).
3. Serving: `src/lib/ads/serve-core.ts` + rewritten
   `POST /api/ads/serve` (GET kept as a thin adapter for AdSlot),
   `POST /api/ads/events`, click route rewritten onto `ad_events`.
4. Advertiser APIs: account activation (`/api/ads/account`),
   campaigns CRUD + launch/pause/report (`/api/ads/campaigns*`).
5. Dashboard: `/ads/campaigns/create` rewired to the 9-step spec flow;
   seller campaigns API repointed at the new system; `can_advertise`
   left as the enrollment/verification lever (see step 5 notes in the
   final report).
6. `scripts/prove-ads-v2.mjs` — the 8 spec cases against a scratch
   Postgres loaded with 20261165 + house-port.

**Coordinator apply order:** 20261165 → house-port.sql → deploy branch
→ run proof against production-shaped data → (separately, on order)
retire-old-ad-tables.sql.
