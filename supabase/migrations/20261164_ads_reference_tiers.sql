-- 20261164 — Advertising reference tiers (ADS TREE Y10 / AB7).
--
-- ad_budget_tiers and ad_account_tiers existed live with full shape but
-- ZERO rows and zero code references: the budget-tier recommendation
-- surface (Y10) and the account tier system (AB7) had no data to read.
-- Platform reference data, seeded live 2026-10-23 (same precedent as
-- ad_rate_card's 10 seeded rows). Record only — schema/data were applied
-- directly to the live database per the standing ruling.
--
-- A duplicate-insert during seeding was detected by count check
-- (8 rows) and deduped back to the 4 rows below.

INSERT INTO public.ad_budget_tiers (name, min_daily_budget, max_daily_budget, recommendation, features, sort_order) VALUES
  ('Starter',    5,   24.99, 'For a first campaign: one or two placements, broad local targeting, standard delivery.', '["Daily budget $5 to $25","Core placements","Standard delivery","Basic reporting"]'::jsonb, 1),
  ('Growth',     25,  99.99, 'For proven offers: more placements, saved audiences, and frequency headroom.', '["Daily budget $25 to $100","All placements","Saved audiences","Split testing"]'::jsonb, 2),
  ('Scale',      100, 499.99, 'For sustained demand: full inventory, automation rules, and priority pacing.', '["Daily budget $100 to $500","Full inventory access","Automation rules","Advanced analytics"]'::jsonb, 3),
  ('Enterprise', 500, NULL,   'For always-on programs: sponsor placements, programmatic deals, and dedicated support.', '["Daily budget $500 and up","Sponsor campaigns","Programmatic deals","Dedicated support"]'::jsonb, 4);

INSERT INTO public.ad_account_tiers (name, spend_threshold, benefits, sort_order) VALUES
  ('Bronze',   0,     '["Standard placements","Email support"]'::jsonb, 1),
  ('Silver',   1000,  '["All placements","Split testing","Priority review"]'::jsonb, 2),
  ('Gold',     5000,  '["Automation rules","Smart links","Audience insights"]'::jsonb, 3),
  ('Platinum', 25000, '["Sponsor campaigns","Programmatic deals","Dedicated support"]'::jsonb, 4);
