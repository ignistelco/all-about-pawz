-- 20261165 — Ads v2: the dedicated ad-serving subsystem (RECORD ONLY).
--
-- Implements Sunny's Production Ad Architecture (2026-10-23): a small,
-- indexed, deterministic, direct-sold ad subsystem beside the
-- marketplace catalog. NO auction, no bid fields, no pacing, no
-- optimizer — the schema makes them impossible.
--
-- Per house discipline this file is the record; the coordinator applies
-- it directly to the live database. Apply order:
--   1. this file
--   2. supabase/ads-v2/house-port.sql      (recreates the house campaign)
--   3. deploy the agent/ads-v2 branch
--   4. scripts/prove-ads-v2.mjs            (proof against the new schema)
--   5. supabase/ads-v2/retire-old-ad-tables.sql — ONLY on a separate
--      coordinator/Sunny order, after the port is proven.
--
-- What this file does:
--   * Renames the 4 name-colliding sprawl tables to ad_legacy_*
--     (data preserved for audit and for the house port; their indexes
--     are renamed with them so the new tables can take the canonical
--     auto-names). Every other old ad_* table is left in place until
--     the retirement script runs.
--   * Creates the 18 subsystem tables (spec sections 2-15 + the
--     per-placement rate snapshot table, adaptation A4, + steering
--     refinements 2026-10-23: ad_campaign_groups organizing creatives,
--     ad_experiments/ad_experiment_variants for Y4 split testing,
--     ad_creative_assets for Z7 companion sync).
--   * Seeds ad_tiers (Platinum/Gold/Silver/House) and ad_placements
--     (from the legacy rows, EXCLUDING shop_grid_top — Sunny's ruling:
--     no ad above content; that row is retired, not carried).
--   * Migrates the legacy ad_rate_card pricing into
--     ad_rate_card_items. NAMED GAP: the old card prices placements
--     only, so items carry the placement CPM flat across the three
--     paid tiers until the owner prices tiers. House is never billed.
--
-- Adaptations to this codebase (see supabase/ads-v2/INVENTORY-MAP.md):
--   A1 user_id / taxonomy category_id are uuid (the platform's real
--      identity types); ad-internal ids stay BIGSERIAL per spec.
--   A2 the house advertiser is the platform itself: user_id NULL +
--      is_system, exactly one allowed (partial unique index).
--   A3 ad_creatives keeps headline/body/cta (the storefront card
--      renders them).
--   A4 launch snapshots live in ad_campaign_rates (per placement).
--   A5 spend accumulates in milli-cents exactly; the spec's
--      spend_cents columns are GENERATED (millicents / 1000, floor).
--   A8 ad_advertisers.display_name (the portal renames the business)
--      and ad_events.tracking_id (joins a click to its impression).

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Retire-by-rename: the 4 colliding tables become ad_legacy_*.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  pair text[];
  idx record;
BEGIN
  FOREACH pair SLICE 1 IN ARRAY ARRAY[
    ['ad_campaigns','ad_legacy_campaigns'],
    ['ad_creatives','ad_legacy_creatives'],
    ['ad_placements','ad_legacy_placements'],
    ['ad_campaign_placements','ad_legacy_campaign_placements']
  ] LOOP
    IF to_regclass('public.' || pair[1]) IS NOT NULL
       AND to_regclass('public.' || pair[2]) IS NULL THEN
      EXECUTE format('ALTER TABLE public.%I RENAME TO %I', pair[1], pair[2]);
      -- Free the canonical index names for the new tables.
      FOR idx IN
        SELECT indexname FROM pg_indexes
         WHERE schemaname = 'public' AND tablename = pair[2]
           AND indexname LIKE pair[1] || '%'
      LOOP
        EXECUTE format('ALTER INDEX public.%I RENAME TO %I',
          idx.indexname, replace(idx.indexname, pair[1], pair[2]));
      END LOOP;
    END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Tiers (spec section 3). Priority + frequency cap + max slots per
--    response. House never competes; it fills unused inventory.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_tiers (
    id                    SMALLSERIAL PRIMARY KEY,
    code                  VARCHAR(20) NOT NULL UNIQUE,
    name                  VARCHAR(50) NOT NULL,
    priority              SMALLINT NOT NULL,
    max_ads_per_page      SMALLINT NOT NULL,
    frequency_cap_daily   SMALLINT NOT NULL,
    active                BOOLEAN NOT NULL DEFAULT true
);
ALTER TABLE public.ad_tiers ENABLE ROW LEVEL SECURITY;

INSERT INTO public.ad_tiers (code, name, priority, max_ads_per_page, frequency_cap_daily) VALUES
    ('platinum', 'Platinum', 1,  2, 3),
    ('gold',     'Gold',     2,  1, 2),
    ('silver',   'Silver',   3,  1, 1),
    ('house',    'House',    99, 99, 32767);  -- 32767 = SMALLINT max: house is effectively uncapped

-- ---------------------------------------------------------------------------
-- 2. Placements (spec section 4). Codes only; the frontend decides where
--    slots physically exist. Seeded from the legacy inventory minus
--    shop_grid_top (retired by ruling). max_per_page seeds: the grid
--    placements historically returned up to 3, rails/sidebar/hero 1.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_placements (
    id            SMALLSERIAL PRIMARY KEY,
    code          VARCHAR(50) NOT NULL UNIQUE,
    name          VARCHAR(100) NOT NULL,
    max_per_page  SMALLINT NOT NULL,
    active        BOOLEAN NOT NULL DEFAULT true
);
ALTER TABLE public.ad_placements ENABLE ROW LEVEL SECURITY;

INSERT INTO public.ad_placements (code, name, max_per_page, active)
SELECT p.key,
       p.name,
       CASE p.key
         WHEN 'plp_in_grid'       THEN 3
         WHEN 'plp_below_grid'    THEN 3
         WHEN 'plp_right_rail'    THEN 1
         WHEN 'pdp_below_gallery' THEN 1
         WHEN 'pdp_sidebar'       THEN 1
         WHEN 'shop_sidebar'      THEN 1
         WHEN 'home_hero_secondary' THEN 1
         WHEN 'cart_cross_sell'   THEN 1
         ELSE 1
       END,
       COALESCE(p.active, true)
  FROM public.ad_legacy_placements p
 WHERE p.key <> 'shop_grid_top'
ON CONFLICT (code) DO NOTHING;

-- Fallback if the legacy table carried none of the known keys: the 8
-- canonical placements still exist (frontend mounts depend on them).
INSERT INTO public.ad_placements (code, name, max_per_page) VALUES
    ('plp_in_grid',         'Shop — In Grid',          3),
    ('plp_below_grid',      'Shop — Below Grid',       3),
    ('plp_right_rail',      'Shop — Right Rail',       1),
    ('pdp_below_gallery',   'Product Page — Below Gallery', 1),
    ('pdp_sidebar',         'Product Page — Sidebar',  1),
    ('shop_sidebar',        'Shop — Sidebar',          1),
    ('home_hero_secondary', 'Home — Secondary Hero',   1),
    ('cart_cross_sell',     'Bag — Cross-sell',        1)
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Advertisers (spec section 2 + A1/A2/A8). One advertising account
--    per marketplace user.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_advertisers (
    id            BIGSERIAL PRIMARY KEY,
    user_id       UUID UNIQUE,
    display_name  TEXT,
    is_system     BOOLEAN NOT NULL DEFAULT false,
    status        VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ad_advertisers_status_chk
        CHECK (status IN ('active','suspended','closed')),
    CONSTRAINT ad_advertisers_identity_chk
        CHECK (is_system OR user_id IS NOT NULL)
);
-- Exactly one system (house) advertiser may exist.
CREATE UNIQUE INDEX ad_advertisers_one_system
    ON public.ad_advertisers (is_system) WHERE is_system;
ALTER TABLE public.ad_advertisers ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 4. Campaigns (spec sections 5, 8, 11 + A5). Deliberately NO bid,
--    auction score, pacing score, or optimization field of any kind.
--    Pricing is snapshotted per placement at launch (ad_campaign_rates).
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_campaigns (
    id                        BIGSERIAL PRIMARY KEY,

    advertiser_id             BIGINT NOT NULL
        REFERENCES public.ad_advertisers(id),

    tier_id                   SMALLINT NOT NULL
        REFERENCES public.ad_tiers(id),

    name                      VARCHAR(200) NOT NULL,

    status                    VARCHAR(20) NOT NULL DEFAULT 'draft',

    -- Y3 special ad category declaration (free-text category name or
    -- NULL for none); the declaration is reviewed at preflight ->
    -- approved in the admin operations console (W9).
    special_category          TEXT,

    category_match_mode       VARCHAR(20) NOT NULL DEFAULT 'exact',

    starts_at                 TIMESTAMPTZ NOT NULL,
    ends_at                   TIMESTAMPTZ NOT NULL,

    daily_budget_cents        BIGINT NOT NULL DEFAULT 0,
    lifetime_budget_cents     BIGINT NOT NULL DEFAULT 0,

    lifetime_spend_millicents BIGINT NOT NULL DEFAULT 0,
    lifetime_spend_cents      BIGINT GENERATED ALWAYS AS
        (lifetime_spend_millicents / 1000) STORED,

    created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ad_campaigns_status_chk
        -- P3 lifecycle: draft -> scheduled -> preflight -> approved
        -- -> active, with paused / ended as the terminal branches.
        CHECK (status IN ('draft','scheduled','preflight','approved',
                          'active','paused','ended')),
    CONSTRAINT ad_campaigns_match_mode_chk
        CHECK (category_match_mode IN ('exact','descendants')),
    CHECK (ends_at > starts_at),
    CHECK (daily_budget_cents >= 0),
    CHECK (lifetime_budget_cents >= 0),
    CHECK (lifetime_spend_millicents >= 0)
);
ALTER TABLE public.ad_campaigns ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 5. Campaign placements (spec section 6).
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_campaign_placements (
    campaign_id   BIGINT NOT NULL
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
    placement_id  SMALLINT NOT NULL
        REFERENCES public.ad_placements(id),
    PRIMARY KEY (campaign_id, placement_id)
);
ALTER TABLE public.ad_campaign_placements ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 6. Campaign category targeting (spec sections 7, 8, 21 + A1/A6).
--    category_id references the EXISTING marketplace taxonomy
--    (public.taxonomy_nodes). One row per targeted node; descendants
--    are resolved at serve time through the taxonomy's own parent_id
--    hierarchy. Descendant rows are NEVER materialized here.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_campaign_categories (
    campaign_id   BIGINT NOT NULL
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
    category_id   UUID NOT NULL
        REFERENCES public.taxonomy_nodes(id) ON DELETE CASCADE,
    PRIMARY KEY (campaign_id, category_id)
);
ALTER TABLE public.ad_campaign_categories ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 7. Compact targeting row (spec section 14).
--    device_mask bits: 1 = desktop, 2 = tablet, 4 = mobile; 7 = all.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_campaign_targeting (
    campaign_id        BIGINT PRIMARY KEY
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
    device_mask        INTEGER NOT NULL DEFAULT 7,
    language_codes     TEXT[],
    state_codes        CHAR(2)[],
    include_logged_in  BOOLEAN NOT NULL DEFAULT true,
    include_anonymous  BOOLEAN NOT NULL DEFAULT true,
    CHECK (device_mask >= 0 AND device_mask <= 7)
);
ALTER TABLE public.ad_campaign_targeting ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 8. Campaign groups (steering refinement). Campaign -> Ad Groups ->
--    Creatives: groups organize creatives inside a campaign.
--    Placements, categories and targeting stay at CAMPAIGN level;
--    groups carry no serving dimensions of their own.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_campaign_groups (
    id           BIGSERIAL PRIMARY KEY,
    campaign_id  BIGINT NOT NULL
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
    name         VARCHAR(200) NOT NULL,
    status       VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ad_campaign_groups_status_chk
        CHECK (status IN ('active','paused','archived'))
);
ALTER TABLE public.ad_campaign_groups ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 9. Creatives (spec section 9 + A3). A campaign can have several; the
--    server rotates them. Counters live in ad_events/ad_campaign_daily,
--    never denormalized onto the creative.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_creatives (
    id           BIGSERIAL PRIMARY KEY,

    campaign_id  BIGINT NOT NULL
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,

    group_id     BIGINT NOT NULL
        REFERENCES public.ad_campaign_groups(id) ON DELETE CASCADE,

    name         VARCHAR(200) NOT NULL,
    status       VARCHAR(20) NOT NULL DEFAULT 'active',

    asset_url    TEXT NOT NULL,
    click_url    TEXT NOT NULL,

    headline     TEXT,
    body         TEXT,
    cta          TEXT,

    width        INTEGER NOT NULL,
    height       INTEGER NOT NULL,

    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ad_creatives_status_chk
        CHECK (status IN ('active','paused','archived')),
    CHECK (width > 0),
    CHECK (height > 0)
);
ALTER TABLE public.ad_creatives ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 10. Split testing (Y4, steering refinement): experiments + variants,
--     NOT a splits table. A variant row carries a creative and a
--     weight; serve assigns each viewer one variant deterministically
--     (hash of the ad identity + experiment), as the old system did.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_experiments (
    id           BIGSERIAL PRIMARY KEY,
    campaign_id  BIGINT NOT NULL
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
    name         VARCHAR(200) NOT NULL,
    status       VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ad_experiments_status_chk
        CHECK (status IN ('active','paused','completed'))
);
ALTER TABLE public.ad_experiments ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.ad_experiment_variants (
    id            BIGSERIAL PRIMARY KEY,
    experiment_id BIGINT NOT NULL
        REFERENCES public.ad_experiments(id) ON DELETE CASCADE,
    creative_id   BIGINT NOT NULL
        REFERENCES public.ad_creatives(id) ON DELETE CASCADE,
    weight        INTEGER NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (weight > 0),
    UNIQUE (experiment_id, creative_id)
);
ALTER TABLE public.ad_experiment_variants ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 11. Creative assets (Z7, steering refinement): audio-visual
--     companion sync lives here as asset rows under a creative —
--     never as columns forced onto campaigns. meta carries the sync
--     payload (offset/duration) for companion assets.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_creative_assets (
    id          BIGSERIAL PRIMARY KEY,
    creative_id BIGINT NOT NULL
        REFERENCES public.ad_creatives(id) ON DELETE CASCADE,
    kind        VARCHAR(30) NOT NULL,
    asset_url   TEXT NOT NULL,
    meta        JSONB,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ad_creative_assets_kind_chk
        CHECK (kind IN ('audio','video','companion_image','captions','logo'))
);
ALTER TABLE public.ad_creative_assets ENABLE ROW LEVEL SECURITY;


-- ---------------------------------------------------------------------------
-- 12. Rate cards (spec section 10) + the pricing migration.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_rate_cards (
    id          SMALLSERIAL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    active      BOOLEAN NOT NULL DEFAULT true,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.ad_rate_cards ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.ad_rate_card_items (
    id            BIGSERIAL PRIMARY KEY,

    rate_card_id  SMALLINT NOT NULL
        REFERENCES public.ad_rate_cards(id),

    tier_id       SMALLINT NOT NULL
        REFERENCES public.ad_tiers(id),

    placement_id  SMALLINT NOT NULL
        REFERENCES public.ad_placements(id),

    cpm_cents     INTEGER NOT NULL,

    active        BOOLEAN NOT NULL DEFAULT true,

    CHECK (cpm_cents >= 0),
    UNIQUE (rate_card_id, tier_id, placement_id)
);
ALTER TABLE public.ad_rate_card_items ENABLE ROW LEVEL SECURITY;

INSERT INTO public.ad_rate_cards (name, active)
VALUES ('Standard (migrated 2026-10-23)', true);

-- One item per (paid tier x placement). The CPM is the legacy card's
-- price for that placement, falling back to its 'default' row, falling
-- back to 1000 (the legacy table's own default). Flat across tiers:
-- the legacy card has no tier dimension (named gap, see header).
INSERT INTO public.ad_rate_card_items (rate_card_id, tier_id, placement_id, cpm_cents)
SELECT rc.id, t.id, p.id,
       COALESCE(
         (SELECT r.cpm_cents FROM public.ad_rate_card r
           WHERE r.placement_key = p.code AND r.active = true),
         (SELECT r.cpm_cents FROM public.ad_rate_card r
           WHERE r.placement_key = 'default' AND r.active = true),
         1000)
  FROM public.ad_rate_cards rc
 CROSS JOIN public.ad_tiers t
 CROSS JOIN public.ad_placements p
 WHERE rc.name = 'Standard (migrated 2026-10-23)'
   AND t.code IN ('platinum','gold','silver')
ON CONFLICT (rate_card_id, tier_id, placement_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 13. Launch rate snapshots (adaptation A4). Written by
--     POST /api/ads/campaigns/:id/launch from the active rate card;
--     serve prices ONLY from here, so later rate-card edits never
--     re-price a running campaign (spec section 11).
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_campaign_rates (
    campaign_id       BIGINT NOT NULL
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
    placement_id      SMALLINT NOT NULL
        REFERENCES public.ad_placements(id),
    cpm_cents         INTEGER NOT NULL,
    rate_card_item_id BIGINT
        REFERENCES public.ad_rate_card_items(id),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (campaign_id, placement_id),
    CHECK (cpm_cents >= 0)
);
ALTER TABLE public.ad_campaign_rates ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 14. Daily delivery counter (spec section 12 + A5). Hot table: this is
--     what keeps rotation and budget checks cheap. spend_millicents is
--     exact (one impression adds exactly cpm_cents milli-cents);
--     spend_cents is the spec's integer-cent view of it.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_campaign_daily (
    campaign_id       BIGINT NOT NULL
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
    delivery_date     DATE NOT NULL,
    impressions       BIGINT NOT NULL DEFAULT 0,
    clicks            BIGINT NOT NULL DEFAULT 0,
    spend_millicents  BIGINT NOT NULL DEFAULT 0,
    spend_cents       BIGINT GENERATED ALWAYS AS
        (spend_millicents / 1000) STORED,
    PRIMARY KEY (campaign_id, delivery_date),
    CHECK (impressions >= 0),
    CHECK (clicks >= 0),
    CHECK (spend_millicents >= 0)
);
ALTER TABLE public.ad_campaign_daily ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 15. Frequency control (spec section 13). Keys on the anonymous ad_uid
--     only — the system never needs the person's identity.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_frequency (
    ad_uid          UUID NOT NULL,
    campaign_id     BIGINT NOT NULL
        REFERENCES public.ad_campaigns(id) ON DELETE CASCADE,
    frequency_date  DATE NOT NULL,
    impressions     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (ad_uid, campaign_id, frequency_date),
    CHECK (impressions >= 0)
);
ALTER TABLE public.ad_frequency ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 16. Delivery event ledger (spec section 15 + A8). Append-only,
--     partitioned monthly. MVP writes impression + click; the other
--     event types are admitted by the check for later use.
-- ---------------------------------------------------------------------------
CREATE TABLE public.ad_events (
    id            BIGSERIAL,
    event_time    TIMESTAMPTZ NOT NULL DEFAULT now(),
    event_type    VARCHAR(20) NOT NULL,
    request_id    UUID NOT NULL,
    tracking_id   UUID,
    campaign_id   BIGINT,
    creative_id   BIGINT,
    placement_id  SMALLINT,
    page_id       BIGINT,
    category_id   UUID,
    ad_uid        UUID,
    device_type   VARCHAR(20),
    language_code VARCHAR(20),
    state_code    CHAR(2),
    cpm_cents     INTEGER,
    PRIMARY KEY (id, event_time),
    CONSTRAINT ad_events_type_chk
        CHECK (event_type IN ('request','eligible','served','impression','click'))
) PARTITION BY RANGE (event_time);
ALTER TABLE public.ad_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.ad_events_2026_10 PARTITION OF public.ad_events
    FOR VALUES FROM ('2026-10-01') TO ('2026-11-01');
CREATE TABLE public.ad_events_2026_11 PARTITION OF public.ad_events
    FOR VALUES FROM ('2026-11-01') TO ('2026-12-01');
CREATE TABLE public.ad_events_2026_12 PARTITION OF public.ad_events
    FOR VALUES FROM ('2026-12-01') TO ('2027-01-01');
-- Safety net so an event is never lost to a missing partition; the
-- coordinator adds monthly partitions ahead of need.
CREATE TABLE public.ad_events_default PARTITION OF public.ad_events DEFAULT;

-- ---------------------------------------------------------------------------
-- 17. Indexes (spec section 20).
-- ---------------------------------------------------------------------------
CREATE INDEX idx_ads2_campaign_active
    ON public.ad_campaigns (status, starts_at, ends_at, tier_id);
CREATE INDEX idx_ads2_campaign_advertiser
    ON public.ad_campaigns (advertiser_id, created_at DESC);
CREATE INDEX idx_ads2_campaign_categories
    ON public.ad_campaign_categories (category_id, campaign_id);
CREATE INDEX idx_ads2_campaign_placements
    ON public.ad_campaign_placements (placement_id, campaign_id);
CREATE INDEX idx_ads2_campaign_daily_rotation
    ON public.ad_campaign_daily (delivery_date, campaign_id, impressions);
CREATE INDEX idx_ads2_frequency_lookup
    ON public.ad_frequency (ad_uid, frequency_date, campaign_id);
CREATE INDEX idx_ads2_creatives_campaign
    ON public.ad_creatives (campaign_id, status);
CREATE INDEX idx_ads2_events_campaign_time
    ON public.ad_events (campaign_id, event_time);
CREATE INDEX idx_ads2_events_time
    ON public.ad_events (event_time);
CREATE INDEX idx_ads2_events_tracking
    ON public.ad_events (tracking_id) WHERE tracking_id IS NOT NULL;
CREATE INDEX idx_ads2_groups_campaign
    ON public.ad_campaign_groups (campaign_id, status);
CREATE INDEX idx_ads2_experiments_campaign
    ON public.ad_experiments (campaign_id, status);
CREATE INDEX idx_ads2_variants_experiment
    ON public.ad_experiment_variants (experiment_id);
CREATE INDEX idx_ads2_assets_creative
    ON public.ad_creative_assets (creative_id, kind);
-- Serve walks taxonomy ancestors from the request node.
CREATE INDEX idx_ads2_taxonomy_parent
    ON public.taxonomy_nodes (parent_id);

COMMIT;
