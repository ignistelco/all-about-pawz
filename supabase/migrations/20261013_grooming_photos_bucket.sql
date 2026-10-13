-- Grooming photos bucket — SA-129 (employee Upload Images) / SA-152 (customer
-- Pet Gallery). Private bucket; objects are served only through signed URLs
-- minted server-side (service role), exactly like `customer-documents`.
-- Rows live in public.crm_grooming_photos (storage_path points here);
-- customer visibility is governed by crm_grooming_photos.customer_visible.
INSERT INTO storage.buckets (id, name, public)
VALUES ('grooming-photos', 'grooming-photos', false)
ON CONFLICT (id) DO NOTHING;
