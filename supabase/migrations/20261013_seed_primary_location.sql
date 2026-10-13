-- Seed the primary live location for the master tenant.
-- Idempotent: only inserts when the tenant has no active locations yet.
-- The customer portal's location switcher (/api/locations) reads this table;
-- with zero rows it hides the switcher, with rows it shows real locations.

INSERT INTO tenant_locations (tenant_id, name, address, timezone, is_primary, is_active)
SELECT
  'b2a3b20c-9816-5518-92db-f9395c063acd',
  'All About Pawz — Main Location',
  '699 Waring Rd, Memphis, TN',
  'America/Chicago',
  true,
  true
WHERE NOT EXISTS (
  SELECT 1 FROM tenant_locations
  WHERE tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'
    AND is_active = true
);
