-- 20261173 — Contact form files into the Support Desk (owner
-- directive 2026-10-24: every contact form submission fires a
-- "received and in queue" email and opens the chat in the admin
-- support module).
--
-- Mirrors the feedback pattern (20261079): the store of record
-- (contact_messages) gains the support ticket link so a submission
-- and the desk conversation it opened stay joined. The column is a
-- plain reference (the store predates the desk's FK conventions;
-- tickets are never deleted, and the desk leg is fail-soft — a null
-- here means the filing failed, never that the message was lost).

alter table public.contact_messages
  add column if not exists support_ticket_id uuid;
