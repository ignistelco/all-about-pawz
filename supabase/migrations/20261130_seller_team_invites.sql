-- 20261130_seller_team_invites.sql
-- Seller team invitations (Seller Center §12.4 extension): seller_users
-- already carries the team record (role/status); this adds the invite
-- delivery + acceptance state — a hashed single-use token with expiry,
-- who sent it, and when it was last sent. The raw token only ever exists
-- in the invitation email; the database stores its SHA-256 hash.
-- seller_users is empty live (verified 2026-10-16), so the partial unique
-- index on (seller_id, lower(email)) for live rows is safe to add.
-- Applied live via Management API 2026-10-16 (record file).

ALTER TABLE public.seller_users
  ADD COLUMN IF NOT EXISTS invite_token_hash text,
  ADD COLUMN IF NOT EXISTS invite_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS invited_by uuid,
  ADD COLUMN IF NOT EXISTS last_invite_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS accepted_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS seller_users_live_email_uq
  ON public.seller_users (seller_id, (LOWER(email)))
  WHERE COALESCE(status, '') <> 'removed';
