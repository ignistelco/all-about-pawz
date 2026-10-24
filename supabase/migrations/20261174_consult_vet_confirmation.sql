-- 20261174 — vet confirmation timestamp on consultation_sessions.
-- Status vocabulary has no "confirmed" state (booked/in_progress/completed/
-- cancelled/no_show/failed), so a vet's confirm is a timestamped act on the
-- record, not a new status: the vet accepts a booked consult. No FK (no
-- relationship), no trigger change, no touch_updated_at overwrite.
ALTER TABLE clinical.consultation_sessions
  ADD COLUMN IF NOT EXISTS confirmed_by_vet_at timestamptz;
