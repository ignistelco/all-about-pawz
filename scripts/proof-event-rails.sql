-- PROOF BODY — event rails I-1, Tier 1 (real database).
-- The driver (proof-event-rails-sql.py) runs, in ONE transaction:
--   BEGIN; <migration 20261078> <this file> ROLLBACK;
-- Everything below therefore leaves zero residue on the live database.
-- Asserts accumulate in _assert; the final SELECTs are the proof output.

CREATE TEMP TABLE _assert (name text, ok boolean, detail text);
CREATE TEMP TABLE _probe (k text PRIMARY KEY, v text);

-- ---------------------------------------------------------------------------
-- Probe domain writes (the producers' real write points)
-- ---------------------------------------------------------------------------
WITH ins AS (
  INSERT INTO public.dogs (id, "customerId", name)
  SELECT gen_random_uuid()::text, id, 'ProofPup'
    FROM public.customers WHERE tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd' LIMIT 1
  RETURNING id
)
INSERT INTO _probe SELECT 'dog_id', id FROM ins;

INSERT INTO public.commerce_orders (id, tenant_id, status, payment_status, total_amount, customer_id)
VALUES (gen_random_uuid()::text, 'b2a3b20c-9816-5518-92db-f9395c063acd', 'pending', 'pending', '$10.00', 'proof-customer');
INSERT INTO public.commerce_orders (id, tenant_id, status, payment_status, total_amount, customer_id)
VALUES ('proof-slug-order-1', 'b2a3b20c-9816-5518-92db-f9395c063acd', 'pending', 'pending', '$12.00', 'proof-customer');

WITH ins AS (
  INSERT INTO public.commerce_payments (tenant_id, payment_number, payment_method_id, amount, currency, status)
  SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd', 'PAY-PROOF-1', id, 25.00, 'USD', 'pending'
  FROM public.commerce_payment_methods LIMIT 1
  RETURNING id
)
INSERT INTO _probe SELECT 'pay_id', id::text FROM ins;
UPDATE public.commerce_payments SET status = 'succeeded'
 WHERE id = (SELECT v::uuid FROM _probe WHERE k = 'pay_id');
INSERT INTO public.commerce_payments (tenant_id, payment_number, payment_method_id, amount, currency, status)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd', 'PAY-PROOF-2', id, 40.00, 'USD', 'succeeded'
  FROM public.commerce_payment_methods LIMIT 1;

WITH ins AS (
  INSERT INTO public.crm_appointments (tenant_id, customer_id, starts_at, status)
  SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd', id, now(), 'scheduled'
    FROM public.crm_customers WHERE tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd' LIMIT 1
  RETURNING id
)
INSERT INTO _probe SELECT 'appt1', id::text FROM ins;
UPDATE public.crm_appointments SET status = 'completed'
 WHERE id = (SELECT v::uuid FROM _probe WHERE k = 'appt1');
WITH ins AS (
  INSERT INTO public.crm_appointments (tenant_id, customer_id, starts_at, status)
  SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd', id, now(), 'scheduled'
    FROM public.crm_customers WHERE tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd' LIMIT 1
  RETURNING id
)
INSERT INTO _probe SELECT 'appt2', id::text FROM ins;
UPDATE public.crm_appointments SET status = 'cancelled'
 WHERE id = (SELECT v::uuid FROM _probe WHERE k = 'appt2');

-- ---------------------------------------------------------------------------
-- Producer asserts
-- ---------------------------------------------------------------------------
INSERT INTO _assert
SELECT 'producers emitted all 9 events in-transaction',
       string_agg(event_type, ',' ORDER BY event_type) =
       'm1.appointment.cancelled,m1.appointment.completed,m1.appointment.created,m1.appointment.created,m1.pet.created,m2.order.placed,m2.order.placed,m3.payment.captured,m3.payment.captured',
       string_agg(event_type, ',' ORDER BY event_type)
  FROM public.commerce_outbox_events;

INSERT INTO _assert
SELECT 'all events pending', bool_and(status = 'pending'), count(*)::text
  FROM public.commerce_outbox_events;

INSERT INTO _assert
SELECT 'pet event tenant resolved to master (dog tenant was NULL)',
       tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd', tenant_id::text
  FROM public.commerce_outbox_events WHERE event_type = 'm1.pet.created';

INSERT INTO _assert
SELECT 'pet envelope carries the §1.1 fields',
       payload->>'type' = 'm1.pet.created'
         AND payload->>'version' = '1'
         AND payload->>'produced_by' = 'M1'
         AND payload->>'actor_role' = 'system'
         AND payload->>'subject_type' = 'pet'
         AND payload->>'subject_id' = (SELECT v FROM _probe WHERE k = 'dog_id')
         AND payload->>'correlation_id' = id::text
         AND payload->>'schema_url' = '/events/m1.pet.created.v1.json',
       payload->>'subject_id'
  FROM public.commerce_outbox_events WHERE event_type = 'm1.pet.created';

INSERT INTO _assert
SELECT 'slug-id order aggregate_id = md5-derived uuid',
       aggregate_id = (
         substr(md5('order:proof-slug-order-1'), 1, 8) || '-' ||
         substr(md5('order:proof-slug-order-1'), 9, 4) || '-' ||
         substr(md5('order:proof-slug-order-1'), 13, 4) || '-' ||
         substr(md5('order:proof-slug-order-1'), 17, 4) || '-' ||
         substr(md5('order:proof-slug-order-1'), 21, 12))::uuid,
       aggregate_id::text
  FROM public.commerce_outbox_events WHERE payload->>'subject_id' = 'proof-slug-order-1';

-- ---------------------------------------------------------------------------
-- Drain statement shapes, verbatim from src/lib/events/drain.ts + consumers.ts
-- ---------------------------------------------------------------------------
-- Claim (drain step 2): one atomic UPDATE over a SKIP LOCKED subselect.
WITH claimed AS (
  UPDATE public.commerce_outbox_events
     SET status = 'publishing', available_at = now() + interval '5 minutes'
   WHERE id IN (
     SELECT id FROM public.commerce_outbox_events
      WHERE status IN ('pending', 'failed') AND available_at <= now()
      ORDER BY created_at
      LIMIT 25
      FOR UPDATE SKIP LOCKED
   )
   RETURNING id
)
INSERT INTO _probe SELECT 'claimed', count(*)::text FROM claimed;
INSERT INTO _assert
SELECT 'drain claim shape claims all 9', v = '9', v FROM _probe WHERE k = 'claimed';

-- Consumption upsert (consumers.ts recordConsumption), run TWICE for the
-- same (event, consumer): idempotency = one row, attempts 2.
INSERT INTO public.commerce_event_consumptions
  (tenant_id, event_id, consumer, status, attempts, last_error, detail, consumed_at)
SELECT tenant_id, id, 'm7.audit-metrics', 'consumed', 1, NULL,
       '{"type":"m3.payment.captured"}'::jsonb, now()
  FROM public.commerce_outbox_events WHERE event_type = 'm3.payment.captured' LIMIT 1
ON CONFLICT (event_id, consumer) DO UPDATE SET
  status = EXCLUDED.status, attempts = public.commerce_event_consumptions.attempts + 1,
  last_error = EXCLUDED.last_error, detail = EXCLUDED.detail,
  consumed_at = now(), updated_at = now();
INSERT INTO public.commerce_event_consumptions
  (tenant_id, event_id, consumer, status, attempts, last_error, detail, consumed_at)
SELECT tenant_id, id, 'm7.audit-metrics', 'consumed', 1, NULL,
       '{"type":"m3.payment.captured"}'::jsonb, now()
  FROM public.commerce_outbox_events WHERE event_type = 'm3.payment.captured' LIMIT 1
ON CONFLICT (event_id, consumer) DO UPDATE SET
  status = EXCLUDED.status, attempts = public.commerce_event_consumptions.attempts + 1,
  last_error = EXCLUDED.last_error, detail = EXCLUDED.detail,
  consumed_at = now(), updated_at = now();
INSERT INTO _assert
SELECT 'consumption upsert idempotent (1 row, attempts 2)',
       count(*) = 1 AND max(attempts) = 2,
       count(*)::text || ' rows, attempts ' || max(attempts)::text
  FROM public.commerce_event_consumptions;

-- Settle published (drain step 4, success arm).
UPDATE public.commerce_outbox_events
   SET status = 'published', processed_at = now(), last_error = NULL
 WHERE event_type = 'm1.pet.created';
INSERT INTO _assert
SELECT 'settle-published shape works', status = 'published', status
  FROM public.commerce_outbox_events WHERE event_type = 'm1.pet.created';

-- Settle failure (drain step 4, failure arm): attempts+1, backoff stamped.
UPDATE public.commerce_outbox_events
   SET status = 'failed', attempts = attempts + 1, last_error = 'consumer proof.failing: proof consumer failure',
       available_at = now() + interval '1 second'
 WHERE payload->>'subject_id' = 'proof-slug-order-1';
INSERT INTO _assert
SELECT 'settle-failure shape works (failed, attempts 1, backed off)',
       status = 'failed' AND attempts = 1 AND available_at > now(), status
  FROM public.commerce_outbox_events WHERE payload->>'subject_id' = 'proof-slug-order-1';

-- Proof output — ONE result set (the Management API returns the last
-- statement's rows only): asserts + the outbox snapshot + the slug
-- order's derived aggregate id.
SELECT kind, a, b, c FROM (
  SELECT 'assert' AS kind, name AS a, ok::text AS b, detail AS c, 1 AS ord FROM _assert
  UNION ALL
  SELECT 'event', event_type, status, attempts::text, 2 FROM public.commerce_outbox_events
  UNION ALL
  SELECT 'aggregate', 'slug-order-aggregate-id', aggregate_id::text, '', 3
    FROM public.commerce_outbox_events WHERE payload->>'subject_id' = 'proof-slug-order-1'
) s ORDER BY ord, a, b;
