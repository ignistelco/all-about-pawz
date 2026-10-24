-- 20261175 — instructor accreditation credentials on instructor_profiles.
-- Verified 2026-10-24: the table carried display_name/title/bio/
-- expertise_areas/certifications(jsonb) but no dedicated credentials or
-- license field for learner-facing author cards. This adds one plain-text
-- credentials field (e.g. "DVM, DACVIM — TN license #1234") rendered
-- verbatim on author cards; certifications jsonb is left untouched.
-- No FK (no relationship), no trigger change.
ALTER TABLE lms.instructor_profiles
  ADD COLUMN IF NOT EXISTS credentials text;
