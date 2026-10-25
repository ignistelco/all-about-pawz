# Track 2 — Seller Portal VISUAL Pass — Report

**Branch:** track2/seller-portal (base: DPA commits 0436d25e + 214331f9 — not redone)
**Seller walked:** seller.journey2@test.aapawz.com — "Journey Test Shop", seller 8cf320cd-d750-4612-9505-65135f441a94, approved
**Date:** 2026-10-25

## Method — read this before the verdicts

- **Production API walks (curl session, POST /api/auth/login):** every
  /api/seller/* endpoint the seller pages read was called as the journey
  seller (92 paths smoke pass + targeted retries). Production still runs
  pre-merge code, so API verdicts describe production; branch fixes are
  marked as such and were verified in code + parameterized SQL, not on
  production.
- **Code audit:** shell, sidebar, section layouts, nav model, shared
  seller kit read line by line for the four screenshot defects.
- **Rendered screenshots: NOT obtained.** A subagent has no live browser,
  and this worktree has no .env.local, so a local server cannot read the
  live database. No verdict below claims a screenshot. The local gate is
  the real `next build` (see Build) + per-file parse checks.
- Production data APIs were **intermittently stalling** all session:
  bursts of 503 "Database unavailable" and false 404 "Seller not found"
  for a real, approved seller, alternating with clean 200s minutes
  apart. This is the defect commit 214331f9 (already on this branch)
  addresses at the shared helper: failed lookups now THROW instead of
  stating "no seller". The stalls themselves are a platform/pooler
  matter — still open, not a visual-track fix.

## Fixes committed on this branch

1. **ee00b667 — Sidebar starts closed; mobile backdrop repaired.**
   Sidebar category groups defaulted to ALL EXPANDED on this base
   (Sunny's standing rule: sidebars start collapsed — Track 4 applied it
   on its branch; this base never got it), so the seller rail opened as
   a full-height dump of every section and child. Groups now initialize
   collapsed from the variant config. Also: the mobile backdrop class
   `bg-foreground/[0-9]0` was a corrupted arbitrary value that generated
   no color at all — the backdrop rendered transparent → `bg-foreground/50`.

2. **b250036d — One children navigation; the stacked-header collision
   removed.** Every one of the 16 seller section layouts rendered a
   SellerSectionShell band carrying a SECOND tab row of the section's
   children — stacked under the shell's SellerSectionNav bar and over
   the page's own header (three header layers; the duplicate row's
   active pill carried the portal's old teal, the "wrong color" in the
   header stack). The layouts' hand-maintained TABS arrays had also
   drifted from the nav model (e.g. Communication's Inbox tab pointed
   at a different route than the nav's Inbox). SellerSectionShell is now
   the section title band + content only; children live solely in the
   shell nav bar driven by the single SELLER_NAV_CHILDREN model.
   17 files, −279 lines.

3. **670fd745 — Children-nav gaps closed.** Tax was the one section
   whose bar omitted its own landing page — "Tax identity" now leads
   the tax children. /seller/shop-page (the storefront editor) existed
   only as a route + two Profile links, in no section's children, and
   its pages fell back to whatever stale section the shell last held:
   it now sits in Account's children beside Profile, and the shell maps
   the shop-page segment → account.

4. **7f44c9f2 — Error system: failed reads throw to a real boundary.**
   (a) SellerLoadError, the shared component behind **148** seller call
   sites, painted a red "Couldn't load this page" wall in place of the
   page — it now THROWS, so every site inherits the correction from one
   definition. (b) NEW `src/app/(portals)/seller/error.tsx`: the seller
   tree had **no error boundary**, so any thrown read fell through to
   global-error.tsx and Next's bare default page — the red, truncated
   full-screen error pages in the owner's screenshots, shell and nav
   gone. The new boundary renders inside the seller layout (sidebar,
   header, section nav intact), one clean card in portal tokens, Try
   again via reset(). (c) Social Push page: any failure of its
   social/accounts/platforms/posts reads was restated as "the
   publishing module store is not available yet" or swallowed into
   empty lists reading as "nothing connected" — reads now throw to the
   boundary; `storeAvailable` comes only from a successful social read,
   and the page's own error wall is a throw.

5. **5735b5da — Shop grid empty for EVERY non-house seller (root cause
   proven; found by journey leg (a) below).** The non-house shop grid
   is one UNION statement whose $2 appears both as `$2::uuid`
   (seller_listings leg) and as a bare text compare
   (`metadata->>'seller_id' = $2`, metadata leg). node-pg sends params
   untyped; Postgres deduced uuid from the cast and the statement died
   **42883 "operator does not exist: text = uuid"** on every read;
   withPg folded the error into an empty grid and the shared cache
   served the empty shop for 5 minutes at a time. Verified through a
   real pg driver against the live DB in parameterized form (literal
   SQL returns the rows and can never see this): original → 42883;
   pinned → the seller's products. Fix: `$2::text` pin on the metadata
   compare (house CARD_SQL leg pinned too — same mix, masked only by
   the materialized house table); the non-house metadata leg also
   excludes `pending_review` so a brand-held item cannot leak onto the
   public shop once the grid reads again; the grid loader now reads
   STRICT (withPgStrict) so a failed read throws instead of caching an
   empty shop; cache key shop-grid-v2 → v3 per the standing rule.

## Per-section audit (production API as journey seller + code audit)

Verdict key: **Clean** = API answered real data / honest empties and no
chrome defect found. **Stall class** = the section's API was caught in
the false-404/503 bursts on production (data verified fine on retry or
in the walks); the verdict-conversion fix is 214331f9 on this branch.

| Section | Evidence | Verdict |
|---|---|---|
| Dashboard | /api/seller/dashboard 200 — 4 products, 7 orders, $126.93 revenue, real wallet fields | Clean |
| Onboarding | /api/seller/onboarding 200 — flow, state, verification tasks, documents | Clean |
| Catalog — Products/Listings | /api/seller/products 200 (5 products incl. walk-created); /api/seller/catalog 200 | Clean |
| Catalog — Media | /api/seller/catalog/media 503 once ("Database unavailable") | Stall class |
| Catalog — Bundles/Variants/Categories/Imports | bundles 200, variants 200, categories 200, imports 200 (+template CSV 200) | Clean |
| Inventory | /api/seller/inventory 200 — stock, movements, recommendations, inbound | Clean |
| Orders | list caught at 503 and in a false-404 burst; detail + all actions 200 during the walk below | Stall class; journey PASS |
| Customers | list 200; detail 404 only for a nonexistent key (correct) | Clean |
| Returns | /api/seller/returns caught in a false-404 burst | Stall class |
| Shipping | /api/seller/shipping 200 (templates/carriers/labels/promises); return-address 200 | Clean |
| Payments | /api/seller/payments caught in a false-404 burst | Stall class |
| Tax | /api/seller/tax 200 — identity (last4 4321), documents, exemptions, rules, filings. Nav root missing → fixed (670fd745) | Clean + nav fix |
| Pricing | caught in a false-404 burst | Stall class |
| Promotions | caught in a false-404 burst | Stall class |
| Advertising | overview/campaigns/destinations all 200; can_advertise true | Clean |
| Live | /api/seller/live 200; live/settings 200 | Clean |
| Social Push | social/platforms/accounts/posts/series/slots all 200 on retry (404 in the first burst). Page failure-disguise fixed (7f44c9f2) | Clean on retry + page fix |
| Analytics | /api/seller/analytics 200 — facts, insights, definitions, runs, search | Clean |
| Performance | caught in a false-404 burst | Stall class |
| Reports | reads ride the analytics/report endpoints (200) | Clean |
| Governance | /api/seller/governance 200 — violations, appeals, audit | Clean |
| Brands | /api/seller/brands 200 — owned, authorizations, gated, held listings | Clean |
| AI Ops | /api/seller/ai 200 — models, invocations, disclosures | Clean |
| Communication | messages, templates, notifications, forum, support all 200 | Clean |
| Success Hub | rides products/settings reads (200) | Clean |
| Account / Settings | /api/seller/account caught in a false-404 burst; notification-preferences + onboarding-settings 200 | Stall class |
| Docs (Seller U) | /api/seller/policies caught in a false-404 burst | Stall class |
| Shop page | /api/seller/shop-page 200 — seller, publish state, videos, lives. Was nav-homeless → fixed (670fd745) | Clean + nav fix |
| API access / Integrations | 403 on production for this seller type (individual_seller) — by design at the type gate; the DPA route is ungated on this branch (0436d25e, pre-existing) | By design / branch-fixed |
| Public shop page /seller/journey-test-shop | 200, correct title — **grid EMPTY** (see fix 5; every non-house seller) | **Defect — fixed on branch (5735b5da), verified in parameterized SQL; production changes at merge** |

### The four screenshot defects, disposition

- **(a) Header collision, wrong color** — real and structural: shell
  children bar + section-layout tab row (active pill in the old teal) +
  page header, three stacked layers on all 16 layout sections. Fixed
  at the source (b250036d): one children nav, section band is title
  only. The per-user portal theme system (gray default for this
  seller; /api/account/theme = null) was NOT recolored — the color
  consolidation is paused by the owner.
- **(b) Missing on-page children nav** — SellerSectionNav exists and
  covers most sections; two real gaps found and fixed (670fd745):
  Tax identity missing from its own bar; Shop page in no bar at all
  and mis-sectioned in the shell.
- **(c) Blank Pinterest promote control** — code-verified NOT blank:
  SellerSocialShare renders in every connection state (board picker +
  Pinterest button, disabled with a plain-language reason when the
  platform connection is expired/unreachable/absent; the API's error
  text in place when the read fails). Its production blankness traces
  to the feeds behind it: the Listings table's Promote column and the
  Social Push page ride /api/seller/products + /api/seller/social,
  both caught handing this seller false 404s during stalls — no rows,
  no controls. The verdict fix is the shared helper (214331f9,
  pre-existing on this branch); the Social Push page's own disguises
  are fixed in 7f44c9f2. Not screenshot-verified (see Method).
- **(d) Red truncated error pages** — two sources, both fixed
  (7f44c9f2): the red SellerLoadError wall at 148 call sites (now
  throws), and the missing seller error boundary that dropped thrown
  reads onto Next's bare global error page (boundary added, inside the
  shell, portal tokens).

## Rendered journey walks (production APIs — the UI's own endpoints)

### (a) Create a product → storefront + PDP

- **Create:** POST /api/seller/products → **201**
  `{ id: 2f78e7da-b98a-444a-b1ce-5893fa0dec25, slug:
  "track2-visual-walk-tug-rope", listing_id: bf1eab0c-…, shop_linked:
  true }` — "Track2 Visual Walk Tug Rope", $16.99, SKU T2-VISUAL-001,
  brand "Journey Test Brand" (labelled test data). Born `approved`
  (approved seller), appears in GET /api/seller/products. **PASS**
- **PDP:** GET https://www.aapawz.com/products/track2-visual-walk-tug-rope
  → 200, `<title>Track2 Visual Walk Tug Rope — All About Pawz Shop`,
  name in body, $16.99 rendered. **PASS**
- **Storefront seller page:** GET /seller/journey-test-shop → 200 with
  the shop's title, but the product grid was **EMPTY** — as it is for
  every non-house seller (house grid returns 24). Root cause proven in
  parameterized form (42883 text = uuid) and fixed on this branch
  (5735b5da); the fixed statement returns exactly the seller's 4
  approved products with the brand-held kibble held out. **FAIL on
  production code / FIXED on branch** — production shows it at merge.

### (b) Order: acknowledge → pack → ship

Order **9961665f-85a5-4299-b1e3-0a756b808479** (journey seller's newest
pending order, $12.99, unpaid test order — states verified by GET
read-back after every action):

- Before: fulfillment_status = pending.
- POST {action:"acknowledge"} → 200 `{ok:true, fulfillment_status:
  "acknowledged"}`; read-back: acknowledged. **PASS**
- POST {action:"pack"} → 200 `{ok:true, fulfillment_status:"packed",
  emailed:true}`; read-back: packed. **PASS**
- POST {action:"ship", carrier:"UPS", tracking_number:
  "TRACK2TEST123456"} → 200 `{ok:true, fulfillment_status:"shipped",
  carrier:"UPS", tracking_number:"TRACK2TEST123456", emailed:true}`;
  read-back: shipped with carrier + tracking recorded. **PASS**

## Build

**NOT RUN TO COMPLETION — environment-blocked, stated plainly.** The
real Turbopack `next build` was attempted in this worktree and never
produced a verdict:

- `npm ci` left an incomplete install: `node_modules/next/package.json`
  was missing on the first attempt and `node_modules/.bin` is empty
  (0 entries), so `next` is not on the bin path.
- A repair attempt hit `NOSPC` when `/tmp` filled to 100%; the npm
  cache was cleared and space recovered.
- Next 16.4.3 was restored into `node_modules/next` from the registry
  tarball (version verified in its package.json — note the other
  worktrees carry next 16.1.3, the wrong version for this tree, so no
  cross-worktree symlink was used).
- Final attempt, invoked directly (`node
  node_modules/next/dist/bin/next build`): Next.js 16.4.3 (Turbopack)
  started, then the process died with a **bus error** under memory
  pressure (1.5 GB available of 7.9 GB on this VM).

So no build pass is claimed for any commit in this track. What did run:
per-file parse checks (`node ~/workspace/tools/pc.js`) on every changed
file, the shop-grid SQL verified in parameterized form through a real
pg driver against the live database, and the production API walks
above. The coordinator's merge gate must run the real `next build` on
a machine with a complete install and adequate memory before this
branch merges.

## Honestly open

- **Production DB stalls** (the false-404/503 bursts): the branch
  converts the false verdicts into throws; the stalls themselves are a
  platform capacity item for the coordinator — not fixed here.
- **Rendered screenshots** of the fixed chrome: not obtainable by this
  agent (no live browser; no local DB env). The coordinator's merge
  verification should eyeball one layout section (e.g. /seller/tax/
  identity) for the single children bar + title band, and one thrown
  read for the new boundary.
- **SellerSocialCalendar/Composer/Posts** keep their own fetch
  patterns; the calendar still reads a failed posts fetch as an empty
  month ("Nothing scheduled"). Only the Social Push page's primary
  load was converted in this pass.
- **Legacy /seller/account/* tree** duplicates the canonical
  /seller/settings/* surfaces (nav points at settings/*). Both render;
  the duplication is pre-existing structure, flagged, not consolidated
  in a visual pass.
- `node_modules.skeleton/` sits untracked in this worktree from a
  previous run — left untouched.
- Test data created by these walks (labelled): product
  2f78e7da "Track2 Visual Walk Tug Rope" (live on the shop once the
  grid fix merges); order 9961665f walked to shipped with tracking
  TRACK2TEST123456.
