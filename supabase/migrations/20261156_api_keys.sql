-- SUPERSEDED (coordinator audit 2026-10-23): this design was never the
-- live one. The live public.api_keys table carries the developer-portal
-- shape (organization_id, user_id, name, prefix, last_four, scopes,
-- last_used, expires_at, revoked) and src/lib/api-keys.ts reads exactly
-- that shape. Do NOT apply this file; it is kept as history only.
--
-- RECORD ONLY — schema is applied directly in Supabase on approval
-- (Sunny ruling 2026-10-14); this file is the bookkeeping copy.
--
-- 20261156: public.api_keys — bearer keys for the public Partner API
-- documented at /developers. Only the SHA-256 hash is stored; the
-- plaintext is shown once at issuance. tenant_id scopes every read;
-- seller_id (nullable) further restricts a key to one seller's
-- attributed orders (seller_orders). Applied live 2026-10-21 together
-- with the seeded house platform key (tenant-wide, tier 'partner').

CREATE TABLE IF NOT EXISTS public.api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid,
  label text NOT NULL DEFAULT '',
  key_prefix text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  tier text NOT NULL DEFAULT 'partner',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS api_keys_tenant_idx ON public.api_keys (tenant_id);

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
