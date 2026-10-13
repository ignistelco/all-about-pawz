-- 20261024_support_ticket_categories.sql
-- Ticket categories = the desk's departments (Sunny, 2026-10-13 scope
-- expansion: "the support queue, DMCA, the whole nine yards goes there").
-- Presets: general, billing, technical, seller_support, dmca.
-- DMCA also needs an EXTERNAL requester type: a rights holder filing a
-- takedown notice usually has no platform account.

ALTER TABLE public.support_tickets
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'general';

ALTER TABLE public.support_tickets
  DROP CONSTRAINT IF EXISTS support_tickets_category_check;
ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_category_check
  CHECK (category IN ('general','billing','technical','seller_support','dmca'));

ALTER TABLE public.support_tickets
  DROP CONSTRAINT IF EXISTS support_tickets_requester_type_check;
ALTER TABLE public.support_tickets
  ADD CONSTRAINT support_tickets_requester_type_check
  CHECK (requester_type IN ('customer','employee','seller','vet','pharmacy','franchise','external'));

CREATE INDEX IF NOT EXISTS support_tickets_tenant_category_idx
  ON public.support_tickets (tenant_id, category);
