-- 20261142_seller_customer_management.sql
-- RECORD ONLY — applied live via the Supabase Management API
-- (2026-10-17) and verified against the catalog after applying.
--
-- Seller customer management: a seller manages their OWN customers in
-- the seller portal. The customer READ model needs no new table — it is
-- an aggregate over public.seller_orders (the per-seller order bridge
-- the attribution writer stamps from checkout / express / Stripe
-- webhook / admin paths; customer key = COALESCE(customer_id::text,
-- lower(customer_email))). What the portal lacked is the seller-PRIVATE
-- layer on top of that read model, which is what this migration adds:
--
--   public.seller_customer_notes — one row per (tenant, seller,
--     customer_key): the seller's private notes + tags about that
--     customer. Visible only to the owning seller and their team (role
--     gating at the route); never shared across sellers, never shown
--     to the customer or the platform CRM — two sellers who both sold
--     to the same buyer keep separate, private records.
--
--   public.seller_customer_messages — the append-only log of messages
--     the seller sent a customer from the customer detail surface
--     (email via the house sendEmail + a row on the seller's
--     seller_message_threads conversation). The customer's timeline of
--     outbound contact.
--
-- House style, matching the seller stores:
--   * tenant_id + seller_id scoping in every statement; seller_id is
--     an FK to public.sellers(id) (seller-owned stores).
--   * RLS ENABLED with ZERO policies — the house pattern; NOT forced.
--   * B-Tree indexes on the read paths (standing platform mandate).
--   * touch_updated_at is NEVER created or replaced here; the trigger
--     is attached to the notes table only if the host function exists
--     (the messages log is append-only — no updated_at).
--   * Idempotent: IF NOT EXISTS throughout — safe to re-run.

create table if not exists public.seller_customer_notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  seller_id uuid not null references public.sellers(id),
  customer_key text not null,
  notes text not null default '',
  tags jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, seller_id, customer_key)
);
create index if not exists seller_customer_notes_tenant_seller_idx
  on public.seller_customer_notes (tenant_id, seller_id);
alter table public.seller_customer_notes enable row level security;

create table if not exists public.seller_customer_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  seller_id uuid not null references public.sellers(id),
  customer_key text not null,
  thread_id uuid,
  channel text not null default 'email',
  subject text,
  body text not null,
  status text not null default 'sent',
  created_at timestamptz not null default now()
);
create index if not exists seller_customer_messages_tenant_seller_customer_idx
  on public.seller_customer_messages (tenant_id, seller_id, customer_key, created_at desc);
alter table public.seller_customer_messages enable row level security;

-- updated_at trigger (host touch_updated_at, only if it exists) --------
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'touch_updated_at') then
    execute 'drop trigger if exists seller_customer_notes_touch on public.seller_customer_notes';
    execute 'create trigger seller_customer_notes_touch before update on public.seller_customer_notes for each row execute function public.touch_updated_at()';
  end if;
end $$;
