-- 20261176 — the product featured during a seller live (TikTok Shop
-- style switcher): the seller picks one promoted listing to feature
-- while live; buyers see it first on the watch page. FK to
-- seller_listings, SET NULL on delete (a deleted listing un-features
-- itself, it never blocks the live); B-Tree index on the FK column.
-- No trigger change.
ALTER TABLE public.seller_live_streams
  ADD COLUMN IF NOT EXISTS featured_listing_id uuid
    REFERENCES public.seller_listings(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS seller_live_streams_featured_listing_id_idx
  ON public.seller_live_streams (featured_listing_id);
