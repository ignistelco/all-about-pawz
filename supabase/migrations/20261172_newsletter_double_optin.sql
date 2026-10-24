-- 20261172 — Newsletter double opt-in (owner directive 2026-10-24:
-- every email banner fires a "confirm your newsletter subscription"
-- email when a visitor signs up).
--
-- newsletter_subscribers already carried `confirmed boolean default
-- false` — and nothing in the app could ever set it: the signup email
-- was a welcome notice with no confirmation link, no token, and no
-- confirm endpoint, so every subscriber sat unconfirmed forever.
-- This migration adds the two columns the confirmation flow needs:
-- the unguessable token the emailed link carries, and the timestamp
-- of the confirmation itself.
--
-- Posture per the standing schema rule: the table already has RLS
-- enabled (house zero-policy pattern, unchanged); the token lookup
-- is backed by a partial unique index so a token resolves to at most
-- one subscriber and the endpoint's read is an index probe.

alter table public.newsletter_subscribers
  add column if not exists confirm_token text,
  add column if not exists confirmed_at timestamptz;

create unique index if not exists newsletter_subscribers_confirm_token_key
  on public.newsletter_subscribers (confirm_token)
  where confirm_token is not null;
