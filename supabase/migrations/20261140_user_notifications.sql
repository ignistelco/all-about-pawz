-- 20261140_user_notifications.sql
-- RECORD ONLY — applied live via the Supabase Management API
-- (2026-10-17) and verified against the catalog after applying.
--
-- public.user_notifications — the table src/lib/notifications.ts
-- (sendUserNotification / listUserNotifications) has always assumed:
-- the customer portal Messages page renders these rows as the chat
-- timeline, and /api/bookings calls sendUserNotification on
-- cancellation. The table DID NOT EXIST live, so every one of those
-- writes failed into the void (the lib catches and logs, the booking
-- still cancels — the customer just never sees the message). This
-- migration creates the store exactly in the shape the lib writes and
-- reads:
--   INSERT (tenant_id, user_id, notification_type, title, body,
--           action_url, metadata jsonb)
--   SELECT id, notification_type, title, body, is_read, action_url,
--          metadata, created_at  WHERE tenant_id AND user_id
-- plus `priority` (named in the lib's header contract) with a default
-- so no writer has to supply it.
--
-- House style, matching the seller/social tables:
--   * tenant_id scoping in every statement (the lib predicates on it);
--     all access is server-side via the pg data layer.
--   * RLS ENABLED with ZERO policies — the house pattern; NOT forced.
--   * B-Tree indexes on the foreign keys / read path (standing
--     platform mandate: reads must never seq-scan).
--   * No updated_at column in the lib's row shape, so no
--     touch_updated_at trigger is attached (the function is never
--     created or replaced here regardless).
--   * Idempotent: IF NOT EXISTS throughout — safe to re-run.

create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  user_id uuid not null,
  notification_type text not null,
  title text not null,
  body text,
  priority text not null default 'normal',
  is_read boolean not null default false,
  action_url text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists user_notifications_tenant_user_created_idx
  on public.user_notifications (tenant_id, user_id, created_at desc);
create index if not exists user_notifications_user_idx
  on public.user_notifications (user_id);
alter table public.user_notifications enable row level security;
