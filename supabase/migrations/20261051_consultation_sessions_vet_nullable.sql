-- 20261051 — Customer Portal §19 (Pet Owner Experience): the REQUEST path.
--
-- Sunny's §19 spec (2026-10-14): "Book a doctor. Or request a doc." Two
-- entry paths into the same consultation record:
--   BOOK    — the customer picks a vet   → consultation_sessions.vet_id set
--   REQUEST — no vet chosen; the platform takes the request and matches a
--             vet → the SAME record, unassigned (vet_id NULL) until matched.
--
-- consultation_sessions shipped in the original import with vet_id NOT NULL
-- (FK → veterinarians), which makes an unassigned request record impossible
-- to write. This migration relaxes exactly that one constraint. Nothing else
-- changes: the FK stays, every other column keeps its nullability, and the
-- status / assigned_mode / urgency CHECK vocabularies are untouched.
--
-- Read of the row afterwards:
--   vet_id NOT NULL, status 'booked'  → a booked consult with a chosen vet
--   vet_id NULL,     status 'booked'  → an open request awaiting assignment
-- (telemed_session_assignments — the designed reassignment log, from_vet →
-- to_vet — records the match when the platform assigns one; §19 does not
-- write it from the customer side.)
--
-- Applied live 2026-10-14 via the Supabase Management API; verified:
-- information_schema shows vet_id is_nullable = YES, table still 0 rows.
ALTER TABLE public.consultation_sessions
  ALTER COLUMN vet_id DROP NOT NULL;

COMMENT ON COLUMN public.consultation_sessions.vet_id IS
  'The consult''s veterinarian (FK → veterinarians). NULL = an open §19 "request a doc" submission awaiting platform assignment; set at booking when the customer picks a vet, or when the platform matches a request.';
