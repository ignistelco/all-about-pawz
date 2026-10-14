-- 20261057_conversations_fk_delete_actions.sql
-- Fix: crm_conversations' composite FKs were stamped ON DELETE SET NULL, but a
-- composite SET NULL nulls EVERY key column -- including tenant_id, which is
-- NOT NULL. Result (proven live, 2026-10-14): deleting ANY customer, staff
-- member, or pet that has a conversation fails with 23502. The detach the
-- schema intended could never execute.
--
-- The corrected delete actions express the actual intent per reference:
--   customer -> RESTRICT. Communications are under legal retention hold
--     (Sunny, 2026-10-14): a customer with conversation history cannot be
--     hard-deleted. Erasure/copy requests run through the support privacy
--     workflow (DSAR), which reconciles erasure against the hold with an
--     audit trail -- raw row deletion is not the erasure path.
--   assigned_staff -> SET NULL (assigned_staff_id). Staff leave; the
--     conversation detaches from the person, record + tenant preserved.
--   pet -> SET NULL (pet_id). Same: detach the pet, keep the record.
-- PostgreSQL 15+ column-list SET NULL nulls only the named column, leaving
-- tenant_id (and the composite tenant guarantee) intact.
-- The same SET NULL-into-NOT-NULL pattern exists on ~150 composite FKs
-- platform-wide (counted 2026-10-14); those are cleanup-program work,
-- family by family -- this migration fixes only the conversations table
-- Sunny approved.

ALTER TABLE public.crm_conversations
  DROP CONSTRAINT crm_conversations_tenant_id_customer_id_fkey;
ALTER TABLE public.crm_conversations
  ADD CONSTRAINT crm_conversations_tenant_id_customer_id_fkey
  FOREIGN KEY (tenant_id, customer_id)
  REFERENCES public.crm_customers (tenant_id, id)
  ON DELETE RESTRICT;

ALTER TABLE public.crm_conversations
  DROP CONSTRAINT crm_conversations_tenant_id_assigned_staff_id_fkey;
ALTER TABLE public.crm_conversations
  ADD CONSTRAINT crm_conversations_tenant_id_assigned_staff_id_fkey
  FOREIGN KEY (tenant_id, assigned_staff_id)
  REFERENCES public.crm_staff (tenant_id, id)
  ON DELETE SET NULL (assigned_staff_id);

ALTER TABLE public.crm_conversations
  DROP CONSTRAINT crm_conversations_tenant_id_pet_id_fkey;
ALTER TABLE public.crm_conversations
  ADD CONSTRAINT crm_conversations_tenant_id_pet_id_fkey
  FOREIGN KEY (tenant_id, pet_id)
  REFERENCES public.crm_pets (tenant_id, id)
  ON DELETE SET NULL (pet_id);
