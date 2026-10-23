# ADS TREE — NODE MAP (preservation record)

Every named node of the ADS TREE, classified for the Production Ad
Architecture (Sunny, 2026-10-23). **No tree node is deleted.** This map
is the preservation record: each node names the class it lives in and
the tables, service, or surface that carries it.

## The serving contract every classification answers to

> The advertising system shall use direct-sold rate-card campaigns
> with deterministic eligibility and tier-based priority. There shall
> be no auction, bid, bid floor, real-time bidding, pacing algorithm,
> delivery optimization model, or campaign budget optimizer in the
> initial implementation. Campaign eligibility is determined by
> campaign status, flight dates, placement, marketplace taxonomy
> targeting, optional device/language/state targeting, frequency
> limits, and daily/lifetime budget limits. Eligible campaigns are
> ordered by tier priority and delivery count, with deterministic
> tie-breaking. Unfilled inventory is served by House inventory. All
> impression and click activity is recorded in an append-only
> partitioned event ledger.

Buyer-facing surfaces never explain or mention the absence of an
auction. Internal architecture is not copy.

## Classes

- **(a) Serving primitive** — carried by the engine's tables/service.
- **(b) UI/workflow** — a surface over the primitives or an existing
  platform system; names what it reads/writes.
- **(c) Admin/compliance** — carried by the admin/operations subsystem.
- **(d) Redefined** — the node survives with the new behavior stated.
- **(e) Not part of this engine** — AC5 and U17-as-programmatic only.

Engine shorthand: **serve core** = `POST /api/ads/serve`
(eligibility → tier fill Platinum→Gold→Silver→House → least-delivered
rotation → atomic budget/frequency reservation → `ad_events` ledger).

---

## ENTRY / BRIDGE

| Node | Class | Carried by |
|---|---|---|
| **K1. Account Upgrade to Business** (78) | (b) | The upgrade **is** the `ad_advertisers` row: `POST /api/ads/account` activates it for the signed-in user, idempotently, one per user. Onboarding (`/ads/onboarding`) is a business-profile experience over that row — never an eligibility gate: an active advertiser can launch as soon as the lifecycle's review step (P3/W9) approves. |

## O. BUSINESS DASHBOARD (branch, 99–103) — class (b)

The ad-facing dashboard section, rooted at `/ads/dashboard`; every
widget is a read over the engine's aggregates.

| Node | Class | Carried by |
|---|---|---|
| **O1. Business Command Center** (99) | (b) | Dashboard home; aggregates `ad_campaigns` + `ad_campaign_daily` + `ad_events` via the campaign/report APIs. |
| **O2. Revenue Snapshot Widget** (100) | (b) | Spend snapshot from `ad_campaign_daily` (exact milli-cent ledger, cent view generated); business revenue itself stays in the business/billing system. |
| **O3. Release Pipeline Widget** (101) | (b) | Counts by `ad_campaigns.status` across the P3 lifecycle (draft → scheduled → preflight → approved → active → paused/ended). |
| **O4. Campaign Performance Widget** (102) | (b) | `ad_campaign_daily` + `ad_events` aggregates (impressions, clicks, spend) per campaign. |
| **O5. Roster Activity Widget** (103) | (b) | Roster from the generic-membership dependency named at AB5; activity from account + `ad_events` records. |

## Y. ADVERTISE — CAMPAIGNS (branch, 215–228) — class (b)

The Ads Manager section (`/ads/ads-manager`, `/ads/campaigns`) over
the campaigns API.

| Node | Class | Carried by |
|---|---|---|
| **Y1. Campaign Objective Selection** (215) | (b) | Create-flow starting choice: picks a template preset (name/budget/placement starting points) and then creates through `POST /api/ads/campaigns`. Objective is a workflow choice, not a serving dimension; delivery never reads it. |
| **Y2. Campaign Details Configuration** (216) | (b) | The details form over `POST`/`PATCH /api/ads/campaigns` (name, tier, schedule, budgets, match mode). |
| **Y3. Special Ad Category Declaration** (217) | (c) | Declaration stored on `ad_campaigns.special_category` at create/update; **reviewed at preflight → approved in the admin operations console (W9)**, ↔ ADMIN 3.37 (HEC audit). |
| **Y4. Split Testing** (218) | (a) | `ad_experiments` + `ad_experiment_variants` (creative + weight). Serve assigns each viewer one variant deterministically — hash of the ad identity + experiment — and records impressions per creative in `ad_events`, which is how the test is measured. |
| **Y5. Campaign Budget Optimization** (219) | **(d) REDEFINED → "Budget Controls"** | Daily and lifetime maximums only. The system never moves money between placements or campaigns, never reallocates, never optimizes. The surface is renamed **Budget Controls** where the page exists. |
| **Y6. Budget Strategy Configuration** (220) | (b) | The Budget Controls form (Y5): the advertiser's strategy is expressed entirely as their own daily/lifetime caps + tier choice, written by `POST`/`PATCH /api/ads/campaigns`. No strategy engine sits behind it. |
| **Y7. Budget Configuration** (221) | (a) | `ad_campaigns.daily_budget_cents` / `lifetime_budget_cents`, enforced inside the serve transaction against `ad_campaign_daily` + lifetime counters (milli-cent exact). A capped-out campaign is ineligible until the window resets. |
| **Y8. Budget Delivery Likelihood** (222) | **(d) REDEFINED → "Eligibility & Delivery" status panel** | A status panel, not a prediction: **Eligible / Flight / Targeting / Placement / Budget / Frequency / Tier**, computed live from the same primitives serve uses (`GET /api/ads/campaigns/:id/delivery-status`). Panel copy, from the architecture (§18): eligibility never guarantees an advertiser impressions; it guarantees every page has something to render. |
| **Y9. Estimated Results Calculator** (223) | **(d) REDEFINED → forecast service** | Estimates computed from `ad_events` history + site traffic. A forecast informs the advertiser; it **never allocates, reserves, or prioritizes** inventory. |
| **Y10. Budget Tier Recommendations** (224) | **(d) REDEFINED → commercial recommendation** | A commercial recommendation surface reading the retained `ad_budget_tiers` reference data + the rate card. It recommends a budget band; it has no path into serving. |
| **Y11. Rebate Offer System** (225) | (c) | Rebates are administered in admin/compliance against billing records (retained `ad_rebates` store), ↔ ADMIN 3.37. The engine only accrues the spend rebates are calculated from (`ad_campaign_daily`). |
| **Y12. Ad Group Setup** (226) | (b) | Group management workflow over `ad_campaign_groups`: create/rename/pause groups, assign creatives. Groups organize creatives; placements/categories/targeting stay at campaign level. |
| **Y13. Placements & Inventory** (227) | (a) | `ad_placements` (the inventory itself, `max_per_page` per slot) + `ad_campaign_placements` (what a campaign bought). Delivered-inventory counts derive from `ad_events`. |
| **Y14. Delivery Type & Frequency Capping** (228) | (b) | The capping surface in the create flow: it displays the campaign's tier cap — frequency is a tier property (`ad_tiers.frequency_cap_daily`, enforced via `ad_frequency` in serve). There is no delivery-type dimension; delivery is the deterministic tier/rotation order. |

## Z. ADVERTISE — AUDIENCE & CREATIVE (branch, 229–235) — class (b)

The assets/audiences section (`/ads/assets`, `/ads/audiences`,
`/ads/creatives`) over the targeting and creative primitives.

| Node | Class | Carried by |
|---|---|---|
| **Z1. Audience Targeting** (229) | (a) | `ad_campaign_categories` — nodes of the existing `taxonomy_nodes` tree by reference, `exact` or `descendants` (resolved through the taxonomy's own `parent_id` hierarchy at serve time; descendant rows are never materialized) — plus `ad_campaign_targeting` (device mask, languages, states, logged-in/anonymous inclusion). |
| **Z2. Default Targeting Controls** (230) | (b) | Account defaults surface (`/ads/account/targeting`, `/ads/settings/targeting-defaults`); its values prefill `ad_campaign_targeting` + categories at campaign creation. Storage remains the portal settings store. |
| **Z3. Audience Insights** (231) | **(d) REDEFINED → aggregates only** | Audience numbers are aggregates computed from `ad_events` (device/language/state of delivered impressions). No audience modeling, no lookalikes, no inferred segments. |
| **Z4. Ad Creative Studio** (232) | (b) | Studio workflow writing `ad_creatives` + `ad_creative_assets` under a campaign group. |
| **Z5. AI-Powered Creative Generation** (233) | (b) | Generation workflow whose output lands as ordinary `ad_creatives` rows in the studio/library; generated creatives serve identically to uploaded ones. |
| **Z6. Creative Library** (234) | (b) | Library reads `ad_creatives` + `ad_creative_assets` by campaign/group, with delivery counts from `ad_events`. |
| **Z7. Audio-Visual Companion Sync** (235) | (a) | `ad_creative_assets`: companion rows under a creative (audio / video / companion_image / captions / logo, sync payload in `meta`). An extension table — never columns on campaigns. |

## AA. ADVERTISE — ANALYTICS & LEADS (branch, 236–239) — class (b)

The analytics section (`/ads/analytics`) over the event ledger, plus
the lead subsystem.

| Node | Class | Carried by |
|---|---|---|
| **AA1. Campaign Analytics Dashboard** (236) | (b) | Dashboard over `ad_events` aggregates + `GET /api/ads/campaigns/:id/report`. |
| **AA2. Performance Metrics** (237) | (b) | Metrics derived from `ad_events` + `ad_campaign_daily` (impressions, clicks, CTR, spend). Derived at read time — no denormalized counters to drift. |
| **AA3. Lead Management Dashboard** (238) | (b) | The **lead subsystem** on the retained `ad_leads` store (source = 'advertising', campaign + creative references). Lead storage deliberately lives outside the serving schema. Named follow-up: `ad_leads`' campaign/creative references are legacy uuids; their repoint to v2 ids is a separate migration, not part of this engine. |
| **AA4. Lead Generation Methods** (239) | (b) | Capture surfaces (the storefront lead form in the ad slot → `POST /api/ads/leads`) writing the same lead subsystem. |

## AB. ADVERTISE — ACCOUNT (branch, 240–248) — class (b)

The account section (`/ads/account`) over the advertiser row, the
existing billing system, and the membership dependency.

| Node | Class | Carried by |
|---|---|---|
| **AB1. Account Settings & Verification** (240) | (b) | Settings over `ad_advertisers` (display name, status); the verification state shown here is produced by AB4's review. |
| **AB2. Account Setup & Onboarding** (241) | (b) | The onboarding wizard (K1): activates `ad_advertisers`, then collects the business profile. A profile experience, not an eligibility gate. |
| **AB3. Business Center & Ad Account Setup** (242) | (b) | The same activation + business-profile completion in the account section (`GET`/`POST`/`PATCH /api/ads/account`). |
| **AB4. Business Verification** (243) | (c) | Verification review in admin/compliance; retained `ad_account_verifications` is the record store, ↔ ADMIN 3.33/3.37. A suspended advertiser (`ad_advertisers.status`) cannot launch. |
| **AB5. Team Member Management** (244) | (b) | **Dependency: generic business membership.** No shared business-membership system exists in the codebase yet (`organizations` is the nearest platform object; retained `ad_team_members` is the current ad-scoped stand-in). Team management belongs to that system when it lands — this build invents **no** ad-specific membership tables. |
| **AB6. Role-Based Permissions** (245) | (b) | Same dependency as AB5: roles and permissions are membership-system concepts (the legacy surface's role rows live in retained `ad_account_roles` until the generic system absorbs them). No RBAC tables are added to the ad engine. |
| **AB7. Account Tier System** (246) | (b) | **Two tier concepts, kept separate, never one:** the *business account tier* (existing system — retained `ad_account_tiers`, spend thresholds; used by the account/tiers surfaces) and the *ad delivery tier* (`ad_tiers` — Platinum/Gold/Silver/House; used by campaign creation and serve). Each surface states which it uses by using only its own system's rows. |
| **AB8. Payment Configuration** (247) | (b) | Existing payments/billing (Stripe payment methods on the retained billing tables). The engine's side of the contract is a charge reference: accrued spend in `ad_campaign_daily`, priced from the launch snapshots in `ad_campaign_rates`. |
| **AB9. Transaction Management** (248) | (b) | Transactions live in the existing billing system ↔ ADMIN 3.34; the engine-side record a transaction settles against is the daily spend ledger + `ad_events`. |

## AC. ADVERTISE — CATALOG/COMMERCE (branch, 249–253) — class (b)

The catalog section (`/ads/catalog`) over the retained catalog-feed
store and the creative primitives.

| Node | Class | Carried by |
|---|---|---|
| **AC1. Catalog Manager Onboarding** (249) | (b) | Catalog onboarding workflow over the retained `ad_catalog_feeds` store. |
| **AC2. Catalog Setup Methods** (250) | (b) | Setup methods (feed / manual / storefront) over the same store; catalog products resolve against the marketplace catalog, which stays authoritative. |
| **AC3. Commerce Ad Formats** (251) | (b) | A format is a creative shape: `ad_creatives` dimensions + `ad_creative_assets` companions, chosen in the studio (Z4). No separate format engine. |
| **AC4. Notification System** (252) | (b) | Notifications surface over the retained `ad_notifications` store, fed by lifecycle events (approvals, caps reached, flight ending) from the same tables. |
| **AC5. Programmatic SSP & Exchange Integration** (253) | **(e) NOT PART OF THIS ENGINE** | An external SSP/exchange handshake is outside the direct-sold serving contract (§26). Its legacy tables (`ad_exchange_partners`, `ad_programmatic_deals`) retire with the sprawl. The node is preserved here as the record of that boundary, ↔ ADMIN 3.37. |

## FILE-2 RE-HOMED SETTINGS

| Node | Class | Carried by |
|---|---|---|
| **2.6 Marketing Settings** (282) | (b) | Settings surface (`/ads/settings/marketing`) over the portal settings store; values feed create-flow defaults (Z2 family). |
| **2.7 Branding Settings** (279) | (b) | Settings surface (`/ads/settings/branding`); brand assets are managed as creative assets/defaults for the studio (Z4/Z7). |

## ADS-ADJACENT CREATOR/MARKETING SURFACES

| Node | Class | Carried by |
|---|---|---|
| **W9. Advertising Operations Manager** (185) | (c) | The admin operations console (`(portals)/admin/sellers/advertising` + review actions) over the same ad tables: lifecycle approvals (P3 preflight → approved), Y3 declaration review, advertiser suspension. |
| **W10. Paid Media Engine** (186) | (a) | **The engine itself**: the serve core — eligibility, tier fill, least-delivered rotation, atomic reservation, event ledger (`POST /api/ads/serve`, `POST /api/ads/events`). |
| **P3. Pre-Release Campaign Engine** (106) | (b) | The pre-release lifecycle as a workflow over `ad_campaigns.status`: draft → scheduled → preflight → **approved** (admin review, W9) → active (→ paused/ended). Creative approval and Y3 review happen inside the preflight → approved step. |
| **W5. Campaign Launch Templates** (181) | (b) | Templates surface over the retained `ad_campaign_templates` store; a template instantiates a draft via `POST /api/ads/campaigns`. |
| **W6. Fan Marketing Automation** (182) | (b) | Automation surface over the retained `ad_automations` store, acting through the campaign/lead APIs. Automation can create and schedule; it never allocates serving. |
| **W7. Automated Promotional Suite** (183) | (b) | Promotional workflows (same retained store family) creating campaigns/creatives through the same APIs as a human would. |
| **W8. Smart Links & Pre-Save Engine** (184) | (b) | Links surface over the retained `ad_smart_links` store; a smart link's clicks record through `POST /api/ads/events` like any other click. |

## AD OPS (creator-operated, ad surfaces)

| Node | Class | Carried by |
|---|---|---|
| **U15. Geo/Device/Demographic Ad Targeting** (146) | (a) | `ad_campaign_targeting`: geography = `state_codes`, device = `device_mask`, language = `language_codes`, plus audience inclusion flags — evaluated from what the request itself proves. Demographic age/gender are **not** servable dimensions (no truthful viewer signal exists on the storefront); audience definitions may carry them in the portal's audience system, but serve never gates on them. |
| **U16. Ad Frequency Capping** (147) | (a) | `ad_tiers.frequency_cap_daily` (Platinum 3 / Gold 2 / Silver 1 / House unlimited) enforced per `ad_uid` via `ad_frequency` inside the serve transaction. |
| **U17. Programmatic Ad Marketplace** (148) | **(e) NOT PART OF THIS ENGINE** (as programmatic) | There is no programmatic marketplace in a direct-sold engine. What advertisers experience as "the marketplace" is the direct-sold campaigns surface itself (Y branch). The node is preserved here as the record of that boundary. |
| **U18. Direct Sponsor Campaign Manager** (149) | (b) | Sponsor campaigns are direct-sold campaigns (any tier) created and managed in the campaigns workflow; the retained `ad_sponsor_campaigns` surface is its current portal stand-in. |
| **U19. Inventory Forecasting Engine** (150) | **(d) REDEFINED → forecast service** | Forecasts computed from `ad_events` + site traffic (retained `ad_inventory_forecasts` as its cache). A forecast **never allocates** — it is the same rule as Y9. |

---

## Verification

- Nodes classified: **65 of 65** (59 named nodes + the 6 branch
  headers O, Y, Z, AA, AB, AC they hang from).
- Deleted: **0**. Every node names a table, a service, a surface, or
  the explicit engine boundary.
- Class (e) contains exactly AC5 and U17-as-programmatic.
- Class (d) contains exactly the steered redefinitions: Y5, Y8, Y9,
  Y10, Z3, U19.
