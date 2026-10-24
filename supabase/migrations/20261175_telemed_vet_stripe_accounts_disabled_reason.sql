-- 20261175 — telemed_vet_stripe_accounts.disabled_reason (RECORD ONLY;
-- schema changes execute directly against live Supabase per owner ruling.
-- Applied live 2026-10-24 during the telemedicine journey walk.)
--
-- Found by walking the journey as a user: after a vet claimed a
-- consult, the owner's checkout (POST /api/customer/telemedicine/
-- billing/checkout) and the vet's payout setup (GET/POST
-- /api/telemed/payout-setup) answered 503 db_unavailable for every
-- call. Root cause: src/lib/telemedicine/connect.ts
-- resolveVetConnectState SELECTs disabled_reason from
-- public.telemed_vet_stripe_accounts, and persistConnectState writes
-- it — but the column was never in the applied DDL, so every read of
-- the Connect store threw and the routes' catch mapped it to
-- db_unavailable. The designed refusal for a vet without a Connect
-- account is 409 vet_not_connected; the missing column masked it.
ALTER TABLE public.telemed_vet_stripe_accounts
  ADD COLUMN IF NOT EXISTS disabled_reason text;
