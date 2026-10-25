-- ============================================================================
-- M2 — The seven commitment lenses, wired (DOCX §7.3 / §3.3).
--
-- M1 seeded the 7 commitment lens rows + 4 ready labels and left
-- platform_lens_fields empty (0 rows live). This migration completes the
-- seed so the two wired surfaces (customer appointment detail, admin
-- appointments) can actually READ THROUGH the lenses:
--   * state words for every machine state, per audience (§3.3 table +
--     M2 extensions for the states the table does not list);
--   * the full §3.3 field matrix as platform_lens_fields rows.
--
-- NOTHING is deleted. The two M1 ready labels that normalised the DOCX
-- em dash to a colon ("Done: note + photo", "Ready: call owner") are
-- UPDATED to the §7.3 acceptance words ("Done — note + photo",
-- "Ready — call owner") — the acceptance is the test, and the standing
-- rules in force for M2 carry no dash rule that would override it.
-- The three archived status maps stay archived (M4 markers untouched).
--
-- Label templates: a label may carry {time}, {pet}, {count} placeholders,
-- substituted by the lens renderer (lib/booking/lenses.ts) from the row:
--   provider/scheduled  "{time} {pet}"   — the DOCX's "10:00 Luna";
--   owner/checked_in    "We've got {pet}";
--   operator/checked_in "Checked in {time}";
--   manager/no_show     "No-show ({count} this month)".
-- Missing substitution values fall back to the plain word (see lenses.ts).
--
-- State words the §3.3 table does not list are M2 extensions, derived by
-- analogy and marked as such in the notes column of the row comment below:
--   draft / precheck(= DOCX requested) / held / completed / cancelled /
--   expired. Platform labels are the raw state itself (M1's ready rule,
--   extended); partner labels are "—" (the partner lens hides the
--   commitment itself: every field hidden, so no state word is shown);
--   agent labels fall back to the owner's words — the agent lens inherits
--   its principal's lens when the principal is known, and the seeded row
--   is only that fallback.
--
-- There is deliberately NO 'confirmed' label row: the machine has no
-- confirmed state (DOCX §3.2: confirmed is a flag). A vet confirm stamps
-- confirmed_by_vet_at while the status stays booked; the lens renderer
-- normalises legacy 'confirmed' to the scheduled word and never invents
-- a "Confirmed" state (see lenses.ts normalizeLensState).
--
-- FIELD MATRIX (§3.3: ● shown, ◐ masked-or-summarised, ○ hidden).
-- ONE documented deviation, forced by the §7.3 acceptance itself:
--   provider price_balance = hidden, although the §3.3 matrix shows ●.
--   The acceptance requires the groomer ready payload to carry NO price
--   field ("Done — note + photo", no price field). The acceptance is the
--   test for the matrix's application, so it wins for this cell; the
--   provider's money view is provider_pay (own), which stays shown.
--   If the owner rules the other way, this single cell flips to shown
--   and the acceptance sentence must change with it.
-- Idempotent: every INSERT is ON CONFLICT DO NOTHING.
-- ============================================================================

-- ---- 1. Ready labels: DOCX §7.3 acceptance words (M1 colon forms updated).
UPDATE public.platform_lens_labels
   SET label = 'Done — note + photo'
 WHERE lens_code = 'commitment.provider' AND state = 'ready';
UPDATE public.platform_lens_labels
   SET label = 'Ready — call owner'
 WHERE lens_code = 'commitment.operator' AND state = 'ready';

-- ---- 2. State words: all 7 lenses x 11 machine states.
-- States: draft, precheck (= DOCX requested), held, scheduled, checked_in,
-- in_service, ready, completed, cancelled, no_show, expired.
INSERT INTO public.platform_lens_labels (tenant_id, lens_code, state, label, tone) VALUES
  -- owner (the booker)
  (NULL, 'commitment.owner', 'draft', 'Draft', 'neutral'),
  (NULL, 'commitment.owner', 'precheck', 'Requested', 'neutral'),
  (NULL, 'commitment.owner', 'held', 'Booked', 'neutral'),
  (NULL, 'commitment.owner', 'scheduled', 'Booked', 'neutral'),
  (NULL, 'commitment.owner', 'checked_in', 'We''ve got {pet}', 'positive'),
  (NULL, 'commitment.owner', 'in_service', 'In progress', 'neutral'),
  (NULL, 'commitment.owner', 'completed', 'Completed', 'neutral'),
  (NULL, 'commitment.owner', 'cancelled', 'Cancelled', 'neutral'),
  (NULL, 'commitment.owner', 'no_show', 'Missed', 'attention'),
  (NULL, 'commitment.owner', 'expired', 'Expired', 'neutral'),
  -- provider (the groomer doing the work)
  (NULL, 'commitment.provider', 'draft', '—', 'neutral'),
  (NULL, 'commitment.provider', 'precheck', '—', 'neutral'),
  (NULL, 'commitment.provider', 'held', '—', 'neutral'),
  (NULL, 'commitment.provider', 'scheduled', '{time} {pet}', 'neutral'),
  (NULL, 'commitment.provider', 'checked_in', 'Here — start', 'attention'),
  (NULL, 'commitment.provider', 'in_service', 'Bath / Dry / Trim / Nails', 'neutral'),
  (NULL, 'commitment.provider', 'completed', 'Done', 'neutral'),
  (NULL, 'commitment.provider', 'cancelled', 'Cancelled', 'neutral'),
  (NULL, 'commitment.provider', 'no_show', '—', 'neutral'),
  (NULL, 'commitment.provider', 'expired', '—', 'neutral'),
  -- operator (salon operator hat: runs today)
  (NULL, 'commitment.operator', 'draft', 'Draft', 'neutral'),
  (NULL, 'commitment.operator', 'precheck', 'Requested', 'neutral'),
  (NULL, 'commitment.operator', 'held', 'Booked', 'neutral'),
  (NULL, 'commitment.operator', 'scheduled', 'Booked', 'neutral'),
  (NULL, 'commitment.operator', 'checked_in', 'Checked in {time}', 'neutral'),
  (NULL, 'commitment.operator', 'in_service', 'In service', 'neutral'),
  (NULL, 'commitment.operator', 'completed', 'Completed', 'neutral'),
  (NULL, 'commitment.operator', 'cancelled', 'Cancelled', 'neutral'),
  (NULL, 'commitment.operator', 'no_show', 'No-show', 'attention'),
  (NULL, 'commitment.operator', 'expired', 'Expired', 'neutral'),
  -- manager (salon admin hat: runs the whole salon; same people, other hat)
  (NULL, 'commitment.manager', 'draft', 'Draft', 'neutral'),
  (NULL, 'commitment.manager', 'precheck', 'Requested', 'neutral'),
  (NULL, 'commitment.manager', 'held', 'Booked', 'neutral'),
  (NULL, 'commitment.manager', 'scheduled', 'Booked', 'neutral'),
  (NULL, 'commitment.manager', 'checked_in', 'Checked in', 'neutral'),
  (NULL, 'commitment.manager', 'in_service', 'In service', 'neutral'),
  (NULL, 'commitment.manager', 'ready', 'Ready', 'neutral'),
  (NULL, 'commitment.manager', 'completed', 'Completed', 'neutral'),
  (NULL, 'commitment.manager', 'cancelled', 'Cancelled', 'neutral'),
  (NULL, 'commitment.manager', 'no_show', 'No-show ({count} this month)', 'attention'),
  (NULL, 'commitment.manager', 'expired', 'Expired', 'neutral'),
  -- platform (raw state itself, M1's ready rule extended to every state)
  (NULL, 'commitment.platform', 'draft', 'draft', 'neutral'),
  (NULL, 'commitment.platform', 'precheck', 'precheck', 'neutral'),
  (NULL, 'commitment.platform', 'held', 'held', 'neutral'),
  (NULL, 'commitment.platform', 'scheduled', 'scheduled', 'neutral'),
  (NULL, 'commitment.platform', 'checked_in', 'checked_in', 'neutral'),
  (NULL, 'commitment.platform', 'in_service', 'in_service', 'neutral'),
  (NULL, 'commitment.platform', 'completed', 'completed', 'neutral'),
  (NULL, 'commitment.platform', 'cancelled', 'cancelled', 'neutral'),
  (NULL, 'commitment.platform', 'no_show', 'no_show', 'neutral'),
  (NULL, 'commitment.platform', 'expired', 'expired', 'neutral'),
  -- partner (no state word: the commitment itself is hidden from partners)
  (NULL, 'commitment.partner', 'draft', '—', 'neutral'),
  (NULL, 'commitment.partner', 'precheck', '—', 'neutral'),
  (NULL, 'commitment.partner', 'held', '—', 'neutral'),
  (NULL, 'commitment.partner', 'scheduled', '—', 'neutral'),
  (NULL, 'commitment.partner', 'checked_in', '—', 'neutral'),
  (NULL, 'commitment.partner', 'in_service', '—', 'neutral'),
  (NULL, 'commitment.partner', 'ready', '—', 'neutral'),
  (NULL, 'commitment.partner', 'completed', '—', 'neutral'),
  (NULL, 'commitment.partner', 'cancelled', '—', 'neutral'),
  (NULL, 'commitment.partner', 'no_show', '—', 'neutral'),
  (NULL, 'commitment.partner', 'expired', '—', 'neutral'),
  -- agent (fallback = owner's words; principal's lens wins when known)
  (NULL, 'commitment.agent', 'draft', 'Draft', 'neutral'),
  (NULL, 'commitment.agent', 'precheck', 'Requested', 'neutral'),
  (NULL, 'commitment.agent', 'held', 'Booked', 'neutral'),
  (NULL, 'commitment.agent', 'scheduled', 'Booked', 'neutral'),
  (NULL, 'commitment.agent', 'checked_in', 'We''ve got {pet}', 'positive'),
  (NULL, 'commitment.agent', 'in_service', 'In progress', 'neutral'),
  (NULL, 'commitment.agent', 'ready', 'Ready for pickup', 'positive'),
  (NULL, 'commitment.agent', 'completed', 'Completed', 'neutral'),
  (NULL, 'commitment.agent', 'cancelled', 'Cancelled', 'neutral'),
  (NULL, 'commitment.agent', 'no_show', 'Missed', 'attention'),
  (NULL, 'commitment.agent', 'expired', 'Expired', 'neutral')
ON CONFLICT (lens_code, state) DO NOTHING;

-- ---- 3. Field matrix: §3.3, all 7 lenses x 10 fields = 70 rows.
-- visibility: 'shown' = ●, 'masked' = ◐ (masked or summarised), 'hidden' = ○.
INSERT INTO public.platform_lens_fields (tenant_id, lens_code, field_path, visibility, label) VALUES
  -- when, where
  (NULL, 'commitment.owner', 'when_where', 'shown', 'When and where'),
  (NULL, 'commitment.provider', 'when_where', 'shown', 'When and where'),
  (NULL, 'commitment.operator', 'when_where', 'shown', 'When and where'),
  (NULL, 'commitment.manager', 'when_where', 'shown', 'When and where'),
  (NULL, 'commitment.platform', 'when_where', 'shown', 'When and where'),
  (NULL, 'commitment.partner', 'when_where', 'hidden', 'When and where'),
  (NULL, 'commitment.agent', 'when_where', 'shown', 'When and where'),
  -- pet, breed, coat
  (NULL, 'commitment.owner', 'pet_breed_coat', 'shown', 'Pet, breed, coat'),
  (NULL, 'commitment.provider', 'pet_breed_coat', 'shown', 'Pet, breed, coat'),
  (NULL, 'commitment.operator', 'pet_breed_coat', 'shown', 'Pet, breed, coat'),
  (NULL, 'commitment.manager', 'pet_breed_coat', 'masked', 'Pet, breed, coat'),
  (NULL, 'commitment.platform', 'pet_breed_coat', 'shown', 'Pet, breed, coat'),
  (NULL, 'commitment.partner', 'pet_breed_coat', 'hidden', 'Pet, breed, coat'),
  (NULL, 'commitment.agent', 'pet_breed_coat', 'shown', 'Pet, breed, coat'),
  -- handling alert
  (NULL, 'commitment.owner', 'handling_alert', 'masked', 'Handling alert'),
  (NULL, 'commitment.provider', 'handling_alert', 'shown', 'Handling alert'),
  (NULL, 'commitment.operator', 'handling_alert', 'shown', 'Handling alert'),
  (NULL, 'commitment.manager', 'handling_alert', 'shown', 'Handling alert'),
  (NULL, 'commitment.platform', 'handling_alert', 'shown', 'Handling alert'),
  (NULL, 'commitment.partner', 'handling_alert', 'hidden', 'Handling alert'),
  (NULL, 'commitment.agent', 'handling_alert', 'masked', 'Handling alert'),
  -- price, balance
  (NULL, 'commitment.owner', 'price_balance', 'shown', 'Price, balance'),
  (NULL, 'commitment.provider', 'price_balance', 'hidden', 'Price, balance'),
  (NULL, 'commitment.operator', 'price_balance', 'shown', 'Price, balance'),
  (NULL, 'commitment.manager', 'price_balance', 'shown', 'Price, balance'),
  (NULL, 'commitment.platform', 'price_balance', 'shown', 'Price, balance'),
  (NULL, 'commitment.partner', 'price_balance', 'hidden', 'Price, balance'),
  (NULL, 'commitment.agent', 'price_balance', 'shown', 'Price, balance'),
  -- margin, cost
  (NULL, 'commitment.owner', 'margin_cost', 'hidden', 'Margin, cost'),
  (NULL, 'commitment.provider', 'margin_cost', 'hidden', 'Margin, cost'),
  (NULL, 'commitment.operator', 'margin_cost', 'hidden', 'Margin, cost'),
  (NULL, 'commitment.manager', 'margin_cost', 'masked', 'Margin, cost'),
  (NULL, 'commitment.platform', 'margin_cost', 'shown', 'Margin, cost'),
  (NULL, 'commitment.partner', 'margin_cost', 'hidden', 'Margin, cost'),
  (NULL, 'commitment.agent', 'margin_cost', 'hidden', 'Margin, cost'),
  -- provider pay
  (NULL, 'commitment.owner', 'provider_pay', 'hidden', 'Provider pay'),
  (NULL, 'commitment.provider', 'provider_pay', 'shown', 'Provider pay'),
  (NULL, 'commitment.operator', 'provider_pay', 'hidden', 'Provider pay'),
  (NULL, 'commitment.manager', 'provider_pay', 'shown', 'Provider pay'),
  (NULL, 'commitment.platform', 'provider_pay', 'shown', 'Provider pay'),
  (NULL, 'commitment.partner', 'provider_pay', 'hidden', 'Provider pay'),
  (NULL, 'commitment.agent', 'provider_pay', 'hidden', 'Provider pay'),
  -- card last-4
  (NULL, 'commitment.owner', 'card_last4', 'hidden', 'Card last-4'),
  (NULL, 'commitment.provider', 'card_last4', 'hidden', 'Card last-4'),
  (NULL, 'commitment.operator', 'card_last4', 'shown', 'Card last-4'),
  (NULL, 'commitment.manager', 'card_last4', 'hidden', 'Card last-4'),
  (NULL, 'commitment.platform', 'card_last4', 'shown', 'Card last-4'),
  (NULL, 'commitment.partner', 'card_last4', 'hidden', 'Card last-4'),
  (NULL, 'commitment.agent', 'card_last4', 'masked', 'Card last-4'),
  -- internal notes
  (NULL, 'commitment.owner', 'internal_notes', 'hidden', 'Internal notes'),
  (NULL, 'commitment.provider', 'internal_notes', 'masked', 'Internal notes'),
  (NULL, 'commitment.operator', 'internal_notes', 'shown', 'Internal notes'),
  (NULL, 'commitment.manager', 'internal_notes', 'shown', 'Internal notes'),
  (NULL, 'commitment.platform', 'internal_notes', 'shown', 'Internal notes'),
  (NULL, 'commitment.partner', 'internal_notes', 'hidden', 'Internal notes'),
  (NULL, 'commitment.agent', 'internal_notes', 'hidden', 'Internal notes'),
  -- audit trail
  (NULL, 'commitment.owner', 'audit_trail', 'hidden', 'Audit trail'),
  (NULL, 'commitment.provider', 'audit_trail', 'hidden', 'Audit trail'),
  (NULL, 'commitment.operator', 'audit_trail', 'masked', 'Audit trail'),
  (NULL, 'commitment.manager', 'audit_trail', 'shown', 'Audit trail'),
  (NULL, 'commitment.platform', 'audit_trail', 'shown', 'Audit trail'),
  (NULL, 'commitment.partner', 'audit_trail', 'hidden', 'Audit trail'),
  (NULL, 'commitment.agent', 'audit_trail', 'hidden', 'Audit trail'),
  -- customer's other visits
  (NULL, 'commitment.owner', 'customer_other_visits', 'hidden', 'Customer''s other visits'),
  (NULL, 'commitment.provider', 'customer_other_visits', 'hidden', 'Customer''s other visits'),
  (NULL, 'commitment.operator', 'customer_other_visits', 'shown', 'Customer''s other visits'),
  (NULL, 'commitment.manager', 'customer_other_visits', 'shown', 'Customer''s other visits'),
  (NULL, 'commitment.platform', 'customer_other_visits', 'shown', 'Customer''s other visits'),
  (NULL, 'commitment.partner', 'customer_other_visits', 'hidden', 'Customer''s other visits'),
  (NULL, 'commitment.agent', 'customer_other_visits', 'hidden', 'Customer''s other visits')
ON CONFLICT (lens_code, field_path) DO NOTHING;
