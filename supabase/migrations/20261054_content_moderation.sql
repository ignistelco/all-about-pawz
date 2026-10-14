-- 20261054 — Content moderation decision columns (Admin Module 5, F5).
-- RENUMBERED 2026-10-14 (parent): applied LIVE as 20261052; that number belongs to employee_notifications (employee-portal-completion). This renumber is a filename-uniqueness correction only — content unchanged.
--
-- EVIDENCE (live information_schema read, 2026-10-14): the two stores the
-- admin content-moderation queues run on carry NO moderation/decision
-- column of any kind:
--   seller_listing_media: id, tenant_id, listing_id, url, alt_text,
--     sort_order, is_primary, created_at.
--   seller_forum_replies: id, tenant_id, thread_id, seller_id, author_id,
--     body, created_at.
-- Without a decision column, an admin approve/reject on a listing photo or
-- a hide/remove on a forum reply cannot persist anywhere — the queue would
-- be theatre. This migration adds the minimum decision shape, mirroring
-- what reviews already carries natively (status + is_published):
--   * seller_listing_media.moderation_status DEFAULT 'pending'
--     (no code at main reads this table, so the default changes no live
--     behavior; the admin photo queue treats unreviewed media as pending)
--   * seller_forum_replies.moderation_status DEFAULT 'visible'
--     (preserves today's display behavior for replies)
--   * moderated_by / moderated_at on both, stamped by the admin action.
-- reviews needs NO change: status CHECK (pending|published|rejected) +
-- is_published (exposed as "visible" by the product_reviews view) already
-- carry the full decision. seller_forum_threads needs NO change: its
-- free-text status column (default 'open') carries thread moderation.
-- Applied LIVE 2026-10-14 via the Supabase Management API.

ALTER TABLE public.seller_listing_media
  ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS moderated_by uuid,
  ADD COLUMN IF NOT EXISTS moderated_at timestamp with time zone;

ALTER TABLE public.seller_listing_media
  DROP CONSTRAINT IF EXISTS seller_listing_media_moderation_status_check;

ALTER TABLE public.seller_listing_media
  ADD CONSTRAINT seller_listing_media_moderation_status_check
  CHECK (moderation_status IN ('pending', 'approved', 'rejected'));

ALTER TABLE public.seller_forum_replies
  ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'visible',
  ADD COLUMN IF NOT EXISTS moderated_by uuid,
  ADD COLUMN IF NOT EXISTS moderated_at timestamp with time zone;

ALTER TABLE public.seller_forum_replies
  DROP CONSTRAINT IF EXISTS seller_forum_replies_moderation_status_check;

ALTER TABLE public.seller_forum_replies
  ADD CONSTRAINT seller_forum_replies_moderation_status_check
  CHECK (moderation_status IN ('visible', 'hidden', 'removed'));
