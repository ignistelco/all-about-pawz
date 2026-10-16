-- 20261099 — §6.1 staff documents bucket.
-- WRITTEN, NOT APPLIED (DB degraded at build time; apply via Management API).
-- Provisions the private `staff-documents` storage bucket the employee HR
-- document writer (POST /api/employee/hr, kind=document) uploads to.
-- Private: files are only ever served through short-lived signed URLs
-- minted server-side at read. Idempotent, additive, zero DROP TABLE.

INSERT INTO storage.buckets (id, name, public)
VALUES ('staff-documents', 'staff-documents', false)
ON CONFLICT (id) DO NOTHING;
