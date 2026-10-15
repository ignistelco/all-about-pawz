-- 20261048 — Per-user portal theme (top band + sidebar color).
--
-- Sunny's directive (2026-10-14): a signed-in user can change the color of
-- the portal top band and the sidebar — White, Black, Blue, Orange,
-- Turquoise — from their portal/profile settings. "We shouldn't force
-- people into a Gray." The preference is keyed to the AUTH USER and follows
-- the person across every portal shell that renders under the one shared
-- (portals) layout; it is applied once, at that shared shell, through the
-- --sidebar* / --topbar* custom properties (src/app/globals.css).
--
-- Why a new table (schema read first, per the house rule): no existing
-- per-user store can hold this. crm_customer_preferences and
-- crm_communication_preferences key on the CRM customer record (customers
-- only); portal_users is the Settings→Users assignment store (only
-- admin-assigned seller/vet/pharmacy/franchise users have rows, and it is
-- 0 rows); tenant_memberships forks the value per tenant; crm_staff covers
-- staff only. One person can be a customer AND staff AND a member — the
-- theme belongs to the person, so it keys on the auth user id.
--
-- portal_theme NULL (or no row) = no preference saved = the shell's
-- current default gray, byte-for-byte. tenant_id records the tenant the
-- preference was last set under (audit/context); reads key on user_id
-- only, so the choice follows the user across tenants and portals.
--
-- Writes happen only through the session-scoped /api/account/theme route
-- (user_id always from the server session, never from the request). The
-- RLS policies below are the PostgREST-layer guard for the same rule.

create table if not exists public.portal_user_preferences (
  user_id uuid primary key,
  tenant_id uuid,
  portal_theme text
    check (portal_theme in ('white', 'black', 'blue', 'orange', 'turquoise')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.portal_user_preferences is
  'Per-auth-user portal preferences. portal_theme colors the shared (portals) shell top band + sidebar (white/black/blue/orange/turquoise); NULL or no row = default gray. Written only by the session-scoped /api/account/theme route.';

alter table public.portal_user_preferences enable row level security;

drop policy if exists portal_user_preferences_self_select on public.portal_user_preferences;
create policy portal_user_preferences_self_select
  on public.portal_user_preferences
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists portal_user_preferences_self_insert on public.portal_user_preferences;
create policy portal_user_preferences_self_insert
  on public.portal_user_preferences
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists portal_user_preferences_self_update on public.portal_user_preferences;
create policy portal_user_preferences_self_update
  on public.portal_user_preferences
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists portal_user_preferences_self_delete on public.portal_user_preferences;
create policy portal_user_preferences_self_delete
  on public.portal_user_preferences
  for delete to authenticated
  using (user_id = auth.uid());
