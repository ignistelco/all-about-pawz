-- 20261144_tenant_wordpress.sql
-- RECORD ONLY — applied live via the Supabase Management API
-- (2026-10-17) and verified against the catalog after applying.
--
-- WordPress connection for tenant websites (Franchise Management
-- Portal, owner spec 2026-10-17). A franchise owner's website comes
-- one of two ways: apply a platform template, or connect their
-- WordPress. Until now the ONLY trace of WordPress for tenant sites
-- was a free-text wordpress_url captured on franchise_locations at
-- provisioning — no credentials, no connection state, no client. (The
-- WordPress code elsewhere in the app is the social module's seller
-- publishing credentials — a different thing entirely.)
--
--   public.tenant_wordpress_connections — ONE row per tenant: the WP
--     site URL, the WP username, and the application password stored
--     ONLY as a token-vault envelope (src/lib/social/crypto/vault.ts,
--     TOKEN_ENCRYPTION_KEY) — never plaintext, never returned by any
--     API. status records the last handshake result against the WP
--     REST API (GET /wp-json/ + authenticated GET
--     /wp-json/wp/v2/users/me): 'connected' | 'error' | 'disconnected',
--     with the WP identity (name/slug/roles) and site title captured
--     at verification time.
--
-- House style: RLS ENABLED with ZERO policies; tenant_id UNIQUE (one
-- connection per tenant) with ON DELETE CASCADE from tenants.

CREATE TABLE IF NOT EXISTS public.tenant_wordpress_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL UNIQUE REFERENCES public.tenants(id) ON DELETE CASCADE,
  site_url text NOT NULL,
  username text NOT NULL,
  password_ciphertext text NOT NULL,
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'error', 'disconnected')),
  site_name text,
  wp_user_name text,
  wp_user_slug text,
  wp_roles jsonb,
  last_verified_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.tenant_wordpress_connections ENABLE ROW LEVEL SECURITY;
