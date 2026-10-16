-- RECORD ONLY (schema applied live via Management API 2026-10-16, verified by catalog recount: 14 social_ tables, 3 enums, 19 capability rows).
-- Ported from the allaboutpawzsocial donor as a translation (20261127_social_module.sql).
-- ===========================================================================
-- 20261127 · SOCIAL MODULE (translated from the allaboutpawzsocial donor)
--
-- Translation rules applied (integration review, 2026-10-16):
--   * Host numbering (20261127+), social_ prefix on every object.
--   * Tenancy is the HOST's: tenant_id + seller_id (→ public.sellers(id)).
--     The donor's organisations/workspaces/members/platform_admins/AI-config
--     tables are NOT created — identity, tenancy, admin and AI belong to
--     the host (portals, AI Ops).
--   * Idempotent: safe to re-run (IF NOT EXISTS / DO-guards throughout) —
--     only 2 of the 12 donor files guarded their statements.
--   * touch_updated_at is NEVER created or replaced here (151 live
--     triggers use the host's function); updated_at triggers attach only
--     if that function already exists.
--   * House access pattern (matches seller_social_posts 20261096 and
--     seller_integrations 20261105): RLS enabled, ZERO policies; all access
--     is server-side (service role / owner pool) with tenant_id+seller_id
--     scoping enforced in code on every query.
--   * API keys + seller webhooks are NOT recreated — they live in the
--     host's §16 Integrations (20261105). The optional webhook tables at
--     the end exist only if the port keeps module-level post webhooks.
-- ===========================================================================

-- Types ---------------------------------------------------------------------
do $$ begin create type public.social_platform as enum
  ('facebook','instagram','threads','whatsapp','tiktok','youtube','google_business','x','linkedin','reddit','pinterest','wordpress','bluesky','telegram','discord','slack','shopify','snapchat','messages');
exception when duplicate_object then null; end $$;
do $$ begin create type public.social_post_status as enum
  ('draft','pending_approval','approved','scheduled','publishing','published','partially_published','failed','needs_attention','cancelled');
exception when duplicate_object then null; end $$;
do $$ begin create type public.social_target_status as enum
  ('queued','uploading','publishing','published','failed','skipped','unknown','handoff_pending');
exception when duplicate_object then null; end $$;

-- Connected accounts ----------------------------------------------------------
create table if not exists public.social_accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  seller_id uuid not null references public.sellers(id),
  platform public.social_platform not null,
  platform_account_id text not null,
  display_name text, handle text, avatar_url text,
  status text not null default 'connected',
  access_status text not null default 'approved',
  review_state text not null default 'not_required'
    check (review_state in ('not_required','dev_mode','pending_review','approved','private_only_until_approved')),
  auth_type text not null default 'oauth2_user'
    check (auth_type in ('oauth2_user','oauth2_system_user','bot_token','app_password','atproto_oauth')),
  capability text not null default 'server_publish'
    check (capability in ('server_publish','messaging','user_handoff','store_content')),
  scopes text[] not null default '{}',
  metadata jsonb not null default '{}'::jsonb,   -- non-secret routing data only (fb_user_id, defaultChannel, …)
  expires_at timestamptz,
  last_health_check_at timestamptz,
  last_refresh_error text,
  connected_by uuid,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, seller_id, platform, platform_account_id)
);
create index if not exists social_accounts_seller_idx on public.social_accounts (tenant_id, seller_id, platform) where deleted_at is null;
alter table public.social_accounts enable row level security;

-- OAuth tokens: ciphertext only, physically separate from the account row ----
create table if not exists public.social_oauth_tokens (
  social_account_id uuid primary key references public.social_accounts(id) on delete cascade,
  tenant_id uuid not null,
  access_token_ciphertext bytea not null,
  refresh_token_ciphertext bytea,
  key_id text not null default 'prod-1',
  expires_at timestamptz,
  scopes text[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.social_oauth_tokens enable row level security;

-- Operator platform apps (marketplace-level keys; master-admin managed) -------
create table if not exists public.social_platform_apps (
  platform public.social_platform primary key,
  client_id text,
  client_secret_ciphertext text,
  access_token_ciphertext text,       -- operator channels (e.g. WhatsApp)
  extra_ciphertext text,              -- JSON envelope map for extra fields
  enabled boolean not null default true,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
alter table public.social_platform_apps enable row level security;

-- OAuth handshake state (CSRF + PKCE), 10-minute TTL ---------------------------
create table if not exists public.social_oauth_states (
  state text primary key,
  tenant_id uuid not null, seller_id uuid not null, user_id uuid not null,
  platform public.social_platform not null,
  pkce_verifier text, shop text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.social_oauth_states enable row level security;

-- Posts -----------------------------------------------------------------------
create table if not exists public.social_posts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  seller_id uuid not null references public.sellers(id),
  author_id uuid,
  body text, title text, link_url text,
  listing_id uuid,                    -- commerce_catalog_items.id when promoted from a listing (not an FK: a post must survive listing edits, same rule as seller_social_posts)
  status public.social_post_status not null default 'draft',
  scheduled_at timestamptz,
  idempotency_key text not null,
  queued_slot_id uuid, series_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, idempotency_key),
  check (status <> 'scheduled' or scheduled_at is not null)
);
create index if not exists social_posts_seller_idx on public.social_posts (tenant_id, seller_id, status, scheduled_at);
alter table public.social_posts enable row level security;

create table if not exists public.social_post_targets (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.social_posts(id) on delete restrict,
  tenant_id uuid not null,
  seller_id uuid not null references public.sellers(id),
  social_account_id uuid not null references public.social_accounts(id) on delete restrict,
  platform public.social_platform not null,
  platform_post_id text, platform_url text,
  body_override text check (char_length(body_override) <= 25000),
  status public.social_target_status not null default 'queued',
  idempotency_key text,               -- stable per target, set once at creation (double-post fix)
  handoff_completed_at timestamptz,   -- set ONLY by explicit user confirmation
  metadata jsonb not null default '{}'::jsonb,
  error_code text, error_message text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (post_id, social_account_id),
  check (not (platform = 'snapchat' and status = 'published'))  -- handoff != published, enforced
);
create unique index if not exists social_post_targets_idem_idx on public.social_post_targets (idempotency_key) where idempotency_key is not null;
alter table public.social_post_targets enable row level security;

create table if not exists public.social_publish_attempts (
  id uuid primary key default gen_random_uuid(),
  post_target_id uuid not null references public.social_post_targets(id) on delete restrict,
  tenant_id uuid not null, seller_id uuid not null,
  attempt_no int not null,
  idempotency_key text not null unique,  -- "<target key>#<attempt_no>": stable anchor, unique per attempt row
  result text, error_code text, error_message text,
  http_status int, provider_request_id text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
alter table public.social_publish_attempts enable row level security;

-- Transactional outbox ----------------------------------------------------------
create table if not exists public.social_outbox_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null, seller_id uuid,
  aggregate_type text not null, aggregate_id uuid not null,
  event_type text not null, payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','processing','done','dead')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists social_outbox_pending_idx on public.social_outbox_events (status, next_attempt_at) where status in ('pending','processing');
alter table public.social_outbox_events enable row level security;

-- Media -------------------------------------------------------------------------
create table if not exists public.social_media_assets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  seller_id uuid not null references public.sellers(id),
  storage_bucket text not null default 'media',
  storage_path text not null,
  mime_type text not null, size_bytes bigint, sha256 text,
  created_by uuid,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
alter table public.social_media_assets enable row level security;

create table if not exists public.social_post_media (
  post_id uuid not null references public.social_posts(id) on delete cascade,
  media_asset_id uuid not null references public.social_media_assets(id) on delete restrict,
  tenant_id uuid not null, position int not null default 0,
  primary key (post_id, media_asset_id)
);
alter table public.social_post_media enable row level security;

-- Scheduler: weekly posting slots + evergreen series ------------------------------
create table if not exists public.social_schedule_slots (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  seller_id uuid not null references public.sellers(id),
  weekday int not null check (weekday between 0 and 6),
  time_local time not null,
  timezone text not null default 'America/Chicago',
  label text, is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.social_schedule_slots enable row level security;

create table if not exists public.social_post_series (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  seller_id uuid not null references public.sellers(id),
  author_id uuid,
  name text not null, body text, title text, link_url text, listing_id uuid,
  target_account_ids uuid[] not null default '{}',
  media_asset_ids uuid[] not null default '{}',
  platform_specific jsonb not null default '{}'::jsonb,
  frequency text not null check (frequency in ('daily','weekly','monthly')),
  interval int not null default 1 check (interval >= 1),
  time_local time not null default '09:00',
  timezone text not null default 'America/Chicago',
  weekday int, monthday int,
  status text not null default 'active' check (status in ('active','paused','ended')),
  next_run_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
alter table public.social_post_series enable row level security;

-- Capability matrix (seeded; runtime-read; canonical copy in
-- src/lib/social/platforms/capabilities-data.ts, kept in sync by test) -----------
create table if not exists public.social_platform_capabilities (
  platform public.social_platform primary key,
  can_publish_text boolean not null default false,
  can_publish_image boolean not null default false,
  can_publish_video boolean not null default false,
  can_publish_carousel boolean not null default false,
  max_chars int check (max_chars > 0),
  max_video_seconds int check (max_video_seconds > 0),
  requires_public_media_url boolean not null default false,
  requires_app_review boolean not null default false,
  notes text,
  updated_at timestamptz not null default now()
);
alter table public.social_platform_capabilities enable row level security;
insert into public.social_platform_capabilities (platform, can_publish_text, can_publish_image, can_publish_video, can_publish_carousel, max_chars, max_video_seconds, requires_public_media_url, requires_app_review, notes) values
('facebook', true, true, true, true, 63206, null, false, true, 'Pages via the Meta app; per-Page accounts.'),
('instagram', false, true, true, true, 2200, null, true, true, 'Media required; container flow with public media URLs. Business/Creator only.'),
('threads', true, true, true, true, 500, null, true, true, 'Container flow via the Meta app.'),
('whatsapp', true, true, true, false, 4096, null, false, true, 'Messaging only: approved templates or the 24h service window. Never a feed.'),
('tiktok', false, false, true, false, 2200, 600, false, true, 'Video only; private (SELF_ONLY) until the Content Posting audit passes.'),
('youtube', true, false, true, false, 5000, null, false, true, 'Video uploads; private until scope verification + compliance audit pass.'),
('google_business', true, true, false, false, 1500, null, false, true, 'Local posts; requires GBP API access approval for the project.'),
('x', true, true, false, false, 280, null, false, false, 'Video uses the chunked protocol — not in v1 (validation error, never silent).'),
('linkedin', true, true, false, false, 3000, null, false, true, 'Personal posts self-serve; Pages need Community Management approval.'),
('reddit', true, true, false, false, 40000, null, false, true, 'Subreddit required per target.'),
('pinterest', false, true, false, false, 500, null, false, true, 'Pins require an image and a board. Trial pins are not public.'),
('wordpress', true, true, false, false, null, null, false, false, 'WordPress.com OAuth or self-hosted app password (same platform row).'),
('bluesky', true, true, false, false, 300, null, false, false, 'AT Protocol; app password or OAuth.'),
('telegram', true, true, true, false, 4096, null, false, false, 'Bot token + chat ID; not user OAuth.'),
('discord', true, true, false, false, 2000, null, false, false, 'Bot posts to a chosen channel.'),
('slack', true, false, false, false, 40000, null, false, false, 'Bot posts to a chosen channel ID — never the team ID.'),
('shopify', true, false, false, false, null, null, false, false, 'Store content (blog articles) via GraphQL Admin — not a social feed.'),
('snapchat', false, false, false, false, null, null, false, false, 'No server publishing API exists. Creative Kit user handoff only; never mark published.'),
('messages', false, false, false, false, null, null, false, false, 'No public API. User handoff only.')
on conflict (platform) do update set
  can_publish_text = excluded.can_publish_text, can_publish_image = excluded.can_publish_image,
  can_publish_video = excluded.can_publish_video, can_publish_carousel = excluded.can_publish_carousel,
  max_chars = excluded.max_chars, max_video_seconds = excluded.max_video_seconds,
  requires_public_media_url = excluded.requires_public_media_url,
  requires_app_review = excluded.requires_app_review, notes = excluded.notes, updated_at = now();

-- Data-deletion evidence (live catalog check: the host has no deletion
-- table in any schema, so the module carries its own; statuses are the
-- valid set the C1-fixed handler writes) --------------------------------------
create table if not exists public.social_data_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid, seller_id uuid,
  source text not null default 'meta_callback',
  platform public.social_platform,
  platform_user_ref_hash text,          -- sha-256 hex of the platform user id, never raw
  confirmation_code text not null unique,
  status text not null default 'received' check (status in ('received','in_progress','completed','rejected')),
  requested_at timestamptz not null default now(),
  completed_at timestamptz
);
alter table public.social_data_deletion_requests enable row level security;

-- Media storage bucket (the one donor file that was safe as-is) -------------------
insert into storage.buckets (id, name, public) values ('media', 'media', false)
on conflict (id) do nothing;

-- updated_at triggers: attach ONLY to the host's existing function, if present ---
do $$
declare t text;
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'touch_updated_at') then
    foreach t in array array['social_accounts','social_posts','social_post_targets','social_post_series'] loop
      execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
      execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch', t);
    end loop;
  end if;
end $$;

-- ===========================================================================
-- OPTIONAL (owner pick: retire seller_social_posts) — backfill its history
-- into the new ledger, then retire the table in a later migration once the
-- seller social page reads from social_post_targets. DO NOT RUN until the
-- pick is made; listing pushes that were share-intents (no API publish) map
-- to status 'published' only where the old row says so.
-- insert into public.social_posts (tenant_id, seller_id, listing_id, body, status, idempotency_key, created_at)
--   select tenant_id, seller_id, listing_id, coalesce(payload->>'text',''), 'published',
--          'legacy:' || id::text, created_at from public.seller_social_posts;
-- (Per-network targets backfill alongside, keyed by network → platform.)
-- ===========================================================================
