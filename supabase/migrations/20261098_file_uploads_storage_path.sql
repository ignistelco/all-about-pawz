-- §6.16.10 Files — lms.file_uploads shipped with metadata only
-- (name / type / mime / size) and no pointer to the stored bytes, so
-- uploads and downloads had nowhere real to land. storage_path holds
-- the Supabase Storage object path (customer-documents bucket, the
-- same bucket the customer documents surface uses) or a full URL for
-- externally hosted files. The portal code probes for the column and
-- enables uploads/downloads only when it exists.
-- Apply through the normal migration path; never applied live by hand.

ALTER TABLE lms.file_uploads
  ADD COLUMN IF NOT EXISTS storage_path text;
