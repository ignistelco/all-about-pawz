-- USPS peak-season surcharge baked into shipping. Window and amount are owner-editable.
-- A daily cron re-applies tiers so prices flip on the start and end dates with no manual step.
INSERT INTO app_settings (key, value, description) VALUES
  ('shipping.holiday_surcharge', '{"cents":75,"from":"10-04","to":"01-31"}',
   'Peak-season surcharge added to every shipping tier between from and to (MM-DD, wraps year end).')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION shipping_surcharge_now() RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT COALESCE((
    SELECT CASE WHEN in_window AND cents > 0 THEN cents / 100.0 ELSE 0 END
      FROM (
        SELECT (s.value->>'cents')::numeric AS cents,
               CASE WHEN (s.value->>'from') <= (s.value->>'to')
                    THEN d BETWEEN (s.value->>'from') AND (s.value->>'to')
                    ELSE d >= (s.value->>'from') OR d <= (s.value->>'to') END AS in_window
          FROM app_settings s,
               LATERAL (SELECT to_char(now() AT TIME ZONE 'America/Chicago', 'MM-DD') AS d) x
         WHERE s.key = 'shipping.holiday_surcharge'
      ) q
  ), 0)
$$;

CREATE OR REPLACE FUNCTION shipping_cost_for_lb(lb numeric) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT ((t.cents / 100.0) + shipping_surcharge_now())::numeric(10,2)
    FROM app_settings s,
         LATERAL jsonb_to_recordset(s.value::jsonb) AS t("maxLb" numeric, cents int)
   WHERE s.key = 'shipping.tiers'
     AND (t."maxLb" IS NULL OR coalesce(lb, 0) <= t."maxLb")
   ORDER BY t."maxLb" ASC NULLS LAST
   LIMIT 1
$$;

SELECT cron.schedule('shipping-apply-tiers', '5 5 * * *', 'SELECT shipping_apply_tiers()');
SELECT shipping_apply_tiers();

-- Heavy-parcel tiers from live Shippo quotes (avg of 6 US zips): 30lb~$31, 40lb~$39, 50lb~$45, 70lb~$117.
UPDATE app_settings SET value = '[{"maxLb":2,"cents":849},{"maxLb":5,"cents":1099},{"maxLb":10,"cents":1399},{"maxLb":20,"cents":1849},{"maxLb":30,"cents":3099},{"maxLb":40,"cents":3849},{"maxLb":50,"cents":4499},{"maxLb":70,"cents":11699},{"maxLb":null,"cents":19999}]'::jsonb
 WHERE key = 'shipping.tiers';
SELECT shipping_apply_tiers();
