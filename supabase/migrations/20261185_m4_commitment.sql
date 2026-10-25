-- M4 — One commitment, one machine (DOCX §7.5 / §3.2), translated to the
-- LIVE schema. Read against live introspection 2026-10-25, never schema.sql:
--   * commitment store = public.crm_appointments (uuid id, text status,
--     starts_at, assigned_groomer_id, source_appointment_id -> bookings id).
--   * bookings (text id, camelCase columns) becomes a VIEW over the
--     commitment; the old table is RENAMED to bookings_archive_m4 (archived,
--     never dropped, never deleted) and stays frozen as the pre-M4 snapshot.
--   * post-M4 legacy-field writes land in commitment_booking_fields
--     (sidecar keyed by commitment), never in the archive.
--   * money facts live in commerce_payments / commerce_deposits; the
--     deposit_paid status value is a money fact, not a state (see the
--     normalize trigger below, which maps it to held on write).
--   * waiting_checkin is derived (now() vs starts_at) in the view and in
--     lib/booking/commitment.ts; it is never stored again (normalize
--     trigger maps it to scheduled on write).
--   * the three status maps are NOT deleted (standing no-deletion rule):
--     they stay in the tree marked @deprecated in enterprise.ts,
--     appointments-map.ts and the admin actions route, superseded by
--     lib/booking/commitment.ts + these SQL maps.
--   * home tenant fallback 'b2a3b20c-...' is All About Pawz (the tenant
--     that owns 3/3 tenant-stamped bookings and the Zoe Ztest CRM row);
--     19/22 legacy bookings carry NULL tenant_id, so a fallback is
--     required for view INSERTs that arrive without one (the admin
--     manual-create path passes none, exactly as before).
-- Every statement is idempotent (IF NOT EXISTS / NOT EXISTS guards /
-- CREATE OR REPLACE) so re-application is safe.

-- ---------------------------------------------------------------------------
-- 0. Status maps + helpers (SQL mirrors of lib/booking/commitment.ts)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.m4_commitment_status_to_booking(p_status text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE upper(coalesce(p_status, ''))
    WHEN 'DRAFT' THEN 'PAYMENT_PENDING'
    WHEN 'PRECHECK' THEN 'PAYMENT_PENDING'
    WHEN 'HELD' THEN 'CONFIRMED'
    WHEN 'SCHEDULED' THEN 'CONFIRMED'
    WHEN 'ASSIGNED' THEN 'CONFIRMED'
    WHEN 'WAITING_CHECKIN' THEN 'CONFIRMED'
    WHEN 'CONFIRMED' THEN 'CONFIRMED'
    WHEN 'CHECKED_IN' THEN 'CHECKED_IN'
    WHEN 'IN_SERVICE' THEN 'IN_SERVICE'
    WHEN 'READY' THEN 'READY_FOR_PICKUP'
    WHEN 'READY_FOR_PICKUP' THEN 'READY_FOR_PICKUP'
    WHEN 'COMPLETED' THEN 'Completed'
    WHEN 'CANCELLED' THEN 'CANCELLED'
    WHEN 'CANCELED' THEN 'CANCELLED'
    WHEN 'NO_SHOW' THEN 'NO_SHOW'
    WHEN 'RESCHEDULED' THEN 'CONFIRMED'
    WHEN 'HOLD' THEN 'CONFIRMED'
    WHEN 'DEPOSIT_PAID' THEN 'CONFIRMED'
    WHEN 'EXPIRED' THEN 'ABANDONED'
    WHEN 'ABANDONED' THEN 'ABANDONED'
    ELSE 'PAYMENT_PENDING'
  END
$$;

CREATE OR REPLACE FUNCTION public.m4_booking_status_to_commitment(p_status text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE upper(regexp_replace(coalesce(p_status, ''), '[\s-]+', '_', 'g'))
    WHEN '' THEN 'precheck'
    WHEN 'PENDING_PAYMENT' THEN 'precheck'
    WHEN 'PAYMENT_PENDING' THEN 'precheck'
    WHEN 'PENDING' THEN 'precheck'
    WHEN 'DRAFT' THEN 'draft'
    WHEN 'PRECHECK' THEN 'precheck'
    WHEN 'REQUESTED' THEN 'precheck'
    WHEN 'HELD' THEN 'held'
    WHEN 'HOLD' THEN 'held'
    WHEN 'DEPOSIT_PAID' THEN 'held'
    WHEN 'SCHEDULED' THEN 'scheduled'
    WHEN 'ASSIGNED' THEN 'assigned'
    WHEN 'WAITING_CHECKIN' THEN 'scheduled'
    WHEN 'CONFIRMED' THEN 'confirmed'
    WHEN 'CHECKED_IN' THEN 'checked_in'
    WHEN 'CHECKEDIN' THEN 'checked_in'
    WHEN 'IN_SERVICE' THEN 'in_service'
    WHEN 'IN_PROGRESS' THEN 'in_service'
    WHEN 'READY' THEN 'ready'
    WHEN 'READY_FOR_PICKUP' THEN 'ready'
    WHEN 'COMPLETED' THEN 'completed'
    WHEN 'COMPLETED_CHECKOUT' THEN 'completed'
    WHEN 'CHECKOUT' THEN 'completed'
    WHEN 'CANCELLED' THEN 'cancelled'
    WHEN 'CANCELED' THEN 'cancelled'
    WHEN 'CANCEL' THEN 'cancelled'
    WHEN 'NO_SHOW' THEN 'no_show'
    WHEN 'MISSING' THEN 'no_show'
    WHEN 'ABANDONED' THEN 'expired'
    WHEN 'EXPIRED' THEN 'expired'
    WHEN 'RESCHEDULED' THEN 'rescheduled'
    ELSE 'scheduled'
  END
$$;

-- "2026-10-31" + "2:30 PM" -> the salon wall-clock instant (America/Chicago,
-- the same zone salonStartsAt in lib/crm/enterprise.ts uses). NULL on bad input.
CREATE OR REPLACE FUNCTION public.m4_parse_starts_at(p_date text, p_time text)
RETURNS timestamptz LANGUAGE plpgsql STABLE AS $$
DECLARE
  m text[];
  hh int;
  mm int;
BEGIN
  IF p_date IS NULL OR btrim(p_date) = '' THEN RETURN NULL; END IF;
  m := regexp_match(coalesce(p_time, ''), '(\d{1,2}):(\d{2})\s*([AP]M)?', 'i');
  hh := 10; mm := 0;
  IF m IS NOT NULL THEN
    hh := m[1]::int; mm := m[2]::int;
    IF upper(coalesce(m[3], '')) = 'PM' AND hh <> 12 THEN hh := hh + 12; END IF;
    IF upper(coalesce(m[3], '')) = 'AM' AND hh = 12 THEN hh := 0; END IF;
  END IF;
  RETURN (btrim(p_date)::date + make_interval(hours => hh, mins => mm)) AT TIME ZONE 'America/Chicago';
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION public.m4_parse_money(p_text text)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE v text;
BEGIN
  IF p_text IS NULL THEN RETURN NULL; END IF;
  v := nullif(regexp_replace(p_text, '[^0-9.\-]', '', 'g'), '');
  IF v IS NULL THEN RETURN NULL; END IF;
  RETURN v::numeric;
EXCEPTION WHEN OTHERS THEN RETURN NULL;
END
$$;

-- ---------------------------------------------------------------------------
-- 1. commitment_relations — assignment is a relation, not a status value.
--    One active assigned_groomer per commitment (partner -> employee).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.commitment_relations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  commitment_id uuid NOT NULL,
  relation text NOT NULL CHECK (relation IN ('assigned_groomer', 'groomer_partner', 'booker')),
  staff_id uuid,
  user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  created_by uuid,
  CONSTRAINT commitment_relations_tenant_commitment_fk
    FOREIGN KEY (tenant_id, commitment_id) REFERENCES public.crm_appointments (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT commitment_relations_tenant_staff_fk
    FOREIGN KEY (tenant_id, staff_id) REFERENCES public.crm_staff (tenant_id, id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS commitment_relations_tenant_id_idx
  ON public.commitment_relations USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS commitment_relations_commitment_id_idx
  ON public.commitment_relations USING btree (commitment_id);
CREATE INDEX IF NOT EXISTS commitment_relations_staff_id_idx
  ON public.commitment_relations USING btree (staff_id);
CREATE UNIQUE INDEX IF NOT EXISTS commitment_relations_active_assigned_idx
  ON public.commitment_relations (tenant_id, commitment_id)
  WHERE relation = 'assigned_groomer' AND ended_at IS NULL;
ALTER TABLE public.commitment_relations ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 2. CHECK: add ready, held, draft (+ expired, the DOCX terminal that the
--    legacy ABANDONED vocabulary round-trips through). Nothing removed:
--    every pre-M4 value stays valid for old rows and old readers.
-- ---------------------------------------------------------------------------
ALTER TABLE public.crm_appointments DROP CONSTRAINT IF EXISTS crm_appointments_status_check;
ALTER TABLE public.crm_appointments ADD CONSTRAINT crm_appointments_status_check
  CHECK (status = ANY (ARRAY['precheck', 'deposit_paid', 'scheduled', 'assigned',
    'waiting_checkin', 'confirmed', 'checked_in', 'in_service', 'hold',
    'completed', 'no_show', 'cancelled', 'rescheduled',
    'ready', 'held', 'draft', 'expired']::text[]));

-- Non-states are never stored again: deposit_paid is a money fact -> held;
-- waiting_checkin is derived (now() vs starts_at) -> scheduled on write, and
-- the derived value is exposed by the bookings view; hold canonicalizes to
-- held. This runs before the CHECK, so no writer can land a non-state.
CREATE OR REPLACE FUNCTION public.m4_commitment_status_normalize()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'deposit_paid' THEN NEW.status := 'held';
  ELSIF NEW.status = 'waiting_checkin' THEN NEW.status := 'scheduled';
  ELSIF NEW.status = 'hold' THEN NEW.status := 'held';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS m4_commitment_status_normalize_trg ON public.crm_appointments;
CREATE TRIGGER m4_commitment_status_normalize_trg
  BEFORE INSERT OR UPDATE OF status ON public.crm_appointments
  FOR EACH ROW EXECUTE FUNCTION public.m4_commitment_status_normalize();

-- assigned_groomer_id is kept (employee portal reads it) but the relation
-- row is the record: every column change maintains commitment_relations.
CREATE OR REPLACE FUNCTION public.m4_commitment_relation_sync()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.assigned_groomer_id IS NOT DISTINCT FROM NEW.assigned_groomer_id THEN
    RETURN NEW;
  END IF;
  IF NEW.assigned_groomer_id IS NOT NULL THEN
    UPDATE public.commitment_relations SET ended_at = now()
      WHERE tenant_id = NEW.tenant_id AND commitment_id = NEW.id
        AND relation = 'assigned_groomer' AND ended_at IS NULL
        AND staff_id IS DISTINCT FROM NEW.assigned_groomer_id;
    INSERT INTO public.commitment_relations (tenant_id, commitment_id, relation, staff_id)
      VALUES (NEW.tenant_id, NEW.id, 'assigned_groomer', NEW.assigned_groomer_id)
      ON CONFLICT (tenant_id, commitment_id)
        WHERE relation = 'assigned_groomer' AND ended_at IS NULL
      DO NOTHING;
  ELSE
    UPDATE public.commitment_relations SET ended_at = now()
      WHERE tenant_id = NEW.tenant_id AND commitment_id = NEW.id
        AND relation = 'assigned_groomer' AND ended_at IS NULL;
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS m4_commitment_relation_sync_trg ON public.crm_appointments;
CREATE TRIGGER m4_commitment_relation_sync_trg
  AFTER INSERT OR UPDATE OF assigned_groomer_id ON public.crm_appointments
  FOR EACH ROW EXECUTE FUNCTION public.m4_commitment_relation_sync();

-- ---------------------------------------------------------------------------
-- 3. Archive the bookings table (rename, never drop, never delete) and
--    freeze it: post-M4 legacy-field writes go to the sidecar, not here.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'bookings' AND relkind = 'r'
             AND relnamespace = 'public'::regnamespace)
     AND NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'bookings_archive_m4'
                     AND relnamespace = 'public'::regnamespace) THEN
    ALTER TABLE public.bookings RENAME TO bookings_archive_m4;
  END IF;
END
$$;
COMMENT ON TABLE public.bookings_archive_m4 IS
  'M4 archive of the pre-M4 bookings table (renamed, never dropped). Frozen pre-M4 snapshot; post-M4 legacy-field writes land in commitment_booking_fields.';

-- ---------------------------------------------------------------------------
-- 4. Sidecar for legacy-only booking fields (post-M4 writes). The commitment
--    row holds status/time/customer/money totals; this holds everything the
--    legacy bookings shape carried that the CRM schema does not.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.commitment_booking_fields (
  commitment_id uuid NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants (id) ON DELETE CASCADE,
  legacy_id text NOT NULL UNIQUE,
  owner_name text,
  dog_name text,
  breed text,
  service text,
  size text,
  date_text text,
  time_text text,
  notes text,
  phone text,
  email text,
  service_price text,
  deposit_amount text,
  balance_due text,
  stripe_checkout_session_id text,
  stripe_payment_intent_id text,
  payment_status text,
  address text,
  groomer_id text,
  booking_type text,
  consultation_reason text,
  customer_id text,
  dog_id text,
  grooming_request_id text,
  items_json text,
  subtotal_cents integer,
  tax_cents integer,
  total_cents integer,
  paid_cents integer,
  pay_mode text,
  weight_lbs text,
  breed_id text,
  birth_date text,
  questionnaire_json text,
  abandoned_at timestamptz,
  promo_code text,
  promo_discount_cents integer,
  points_redeemed integer,
  points_discount_cents integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT commitment_booking_fields_tenant_commitment_fk
    FOREIGN KEY (tenant_id, commitment_id) REFERENCES public.crm_appointments (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS commitment_booking_fields_tenant_id_idx
  ON public.commitment_booking_fields USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS commitment_booking_fields_commitment_id_idx
  ON public.commitment_booking_fields USING btree (commitment_id);
ALTER TABLE public.commitment_booking_fields ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 5. Backfill commitments for archive bookings with no CRM row (migration
--    backfill only — never a test insert). Live 2026-10-25: exactly the two
--    orphans (one ABANDONED, one PAYMENT_PENDING); the generic predicates
--    below cover them without hardcoding ids. Customer resolution: the
--    tenant's CRM customer by email, created from the archive row when
--    missing. assigned_groomer_id only when the archive groomerId is a real
--    crm_staff row in that tenant (the orphan's groomerId is an app staff
--    id, not a CRM staff row, so it stays in the archive + view fallback).
-- ---------------------------------------------------------------------------
INSERT INTO public.crm_customers
  (tenant_id, first_name, last_name, email, phone, source_customer_id, lifecycle_stage)
SELECT
  COALESCE(a.tenant_id, 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid),
  NULLIF(split_part(btrim(a."ownerName"), ' ', 1), ''),
  NULLIF(btrim(substr(btrim(a."ownerName"),
    CASE WHEN position(' ' IN btrim(a."ownerName")) > 0
      THEN position(' ' IN btrim(a."ownerName")) + 1 ELSE length(btrim(a."ownerName")) + 1 END)), ''),
  lower(a.email),
  NULLIF(a.phone, ''),
  NULLIF(a."customerId", ''),
  'new_customer'
FROM public.bookings_archive_m4 a
WHERE a.email IS NOT NULL AND btrim(a.email) <> ''
  AND NOT EXISTS (SELECT 1 FROM public.crm_appointments c WHERE c.source_appointment_id = a.id)
  AND NOT EXISTS (
    SELECT 1 FROM public.crm_customers cc
    WHERE cc.tenant_id = COALESCE(a.tenant_id, 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid)
      AND lower(cc.email) = lower(a.email)
  );

INSERT INTO public.crm_appointments
  (tenant_id, customer_id, source_appointment_id, appointment_number, starts_at,
   status, deposit_amount, subtotal, tax_total, total, amount_paid,
   outstanding_amount, currency, source_channel, booking_outcome, customer_notes,
   assigned_groomer_id, created_at, updated_at)
SELECT
  COALESCE(a.tenant_id, 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid),
  cc.id,
  a.id,
  'APT-' || upper(left(a.id, 8)),
  public.m4_parse_starts_at(a.date, a.time),
  public.m4_booking_status_to_commitment(a.status),
  COALESCE(public.m4_parse_money(a."depositAmount"), 0),
  COALESCE(CASE WHEN a."subtotalCents" IS NULL THEN NULL ELSE a."subtotalCents" / 100.0 END, 0),
  COALESCE(CASE WHEN a."taxCents" IS NULL THEN NULL ELSE a."taxCents" / 100.0 END, 0),
  COALESCE(CASE WHEN a."totalCents" IS NULL THEN NULL ELSE a."totalCents" / 100.0 END,
           public.m4_parse_money(a."servicePrice"), 0),
  COALESCE(a."paidCents" / 100.0, 0),
  GREATEST(COALESCE(CASE WHEN a."totalCents" IS NULL THEN NULL ELSE a."totalCents" / 100.0 END,
                    public.m4_parse_money(a."servicePrice"), 0)
           - COALESCE(a."paidCents" / 100.0, 0), 0),
  'USD',
  CASE WHEN a."bookingType" = 'CONSULTATION' THEN 'website_consultation' ELSE 'website_booking_wizard' END,
  CASE public.m4_booking_status_to_commitment(a.status)
    WHEN 'cancelled' THEN 'cancelled'
    WHEN 'expired' THEN 'lost'
    WHEN 'no_show' THEN 'no_response'
    ELSE 'booked' END,
  a.notes,
  CASE WHEN a."groomerId" ~ '^[0-9a-fA-F-]{36}$'
        AND EXISTS (SELECT 1 FROM public.crm_staff cs
                    WHERE cs.id = a."groomerId"::uuid
                      AND cs.tenant_id = COALESCE(a.tenant_id, 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid))
       THEN a."groomerId"::uuid ELSE NULL END,
  COALESCE(a."createdAt", now()),
  COALESCE(a."updatedAt", now())
FROM public.bookings_archive_m4 a
JOIN public.crm_customers cc
  ON cc.tenant_id = COALESCE(a.tenant_id, 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid)
 AND lower(cc.email) = lower(a.email)
WHERE a.email IS NOT NULL AND btrim(a.email) <> ''
  AND NOT EXISTS (SELECT 1 FROM public.crm_appointments c WHERE c.source_appointment_id = a.id)
  AND NOT EXISTS (
    SELECT 1 FROM public.crm_appointments c2
    WHERE c2.tenant_id = COALESCE(a.tenant_id, 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid)
      AND c2.appointment_number = 'APT-' || upper(left(a.id, 8))
  );

-- Relation backfill: every assigned commitment gets its relation row
-- (covers pre-M4 assignments and the orphan backfill above, whose inserts
-- already fired the sync trigger — NOT EXISTS keeps this idempotent).
INSERT INTO public.commitment_relations (tenant_id, commitment_id, relation, staff_id)
SELECT a.tenant_id, a.id, 'assigned_groomer', a.assigned_groomer_id
FROM public.crm_appointments a
WHERE a.assigned_groomer_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.commitment_relations r
    WHERE r.tenant_id = a.tenant_id AND r.commitment_id = a.id
      AND r.relation = 'assigned_groomer' AND r.ended_at IS NULL
  );

-- ---------------------------------------------------------------------------
-- 6. bookings as a VIEW over the commitment (the legacy lens). Field
--    precedence: sidecar (post-M4 writes) -> archive (pre-M4 snapshot) ->
--    CRM-derived (customer / pet / service / starts_at). groomerId keeps
    the legacy writer value first (sidecar, then archive): the app staff
    table the bookings list joins on does not contain CRM staff ids, so
    the relation/column value is only a fallback for CRM-only rows.
    Status is the
--    forward map of the commitment status, so every legacy filter
--    (PENDING_PAYMENT sweep, resume, CONFIRMED applier) keeps working;
--    commitment_status carries the precise state for new surfaces.
--    waiting_checkin is derived here, never stored.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.bookings AS
SELECT
  COALESCE(a.id, s.legacy_id, c.id::text) AS id,
  COALESCE(s.owner_name, a."ownerName",
           NULLIF(btrim(COALESCE(cust.first_name, '') || ' ' || COALESCE(cust.last_name, '')), '')) AS "ownerName",
  COALESCE(s.dog_name, a."dogName", pet.pet_name) AS "dogName",
  COALESCE(s.breed, a.breed, pet.pet_breed) AS breed,
  COALESCE(s.service, a.service, svc.service_names) AS service,
  COALESCE(s.size, a.size) AS size,
  COALESCE(s.date_text, a.date,
           to_char(c.starts_at AT TIME ZONE 'America/Chicago', 'YYYY-MM-DD')) AS date,
  COALESCE(s.time_text, a.time,
           to_char(c.starts_at AT TIME ZONE 'America/Chicago', 'FMHH:MI AM')) AS time,
  COALESCE(s.notes, a.notes, c.customer_notes) AS notes,
  COALESCE(s.phone, a.phone, cust.phone, cust.mobile_phone) AS phone,
  COALESCE(s.email, a.email, cust.email) AS email,
  public.m4_commitment_status_to_booking(c.status) AS status,
  COALESCE(a."createdAt", s.created_at, c.created_at) AS "createdAt",
  GREATEST(COALESCE(s.updated_at, 'epoch'::timestamptz),
           COALESCE(a."updatedAt", 'epoch'::timestamptz),
           COALESCE(c.updated_at, 'epoch'::timestamptz)) AS "updatedAt",
  COALESCE(s.service_price, a."servicePrice",
           CASE WHEN c.total IS NULL THEN NULL ELSE '$' || to_char(c.total, 'FM999999990.00') END) AS "servicePrice",
  COALESCE(s.deposit_amount, a."depositAmount",
           CASE WHEN c.deposit_amount IS NULL THEN NULL ELSE '$' || to_char(c.deposit_amount, 'FM999999990.00') END) AS "depositAmount",
  COALESCE(s.balance_due, a."balanceDue",
           CASE WHEN c.outstanding_amount IS NULL THEN NULL ELSE '$' || to_char(c.outstanding_amount, 'FM999999990.00') END) AS "balanceDue",
  COALESCE(s.stripe_checkout_session_id, a."stripeCheckoutSessionId") AS "stripeCheckoutSessionId",
  COALESCE(s.stripe_payment_intent_id, a."stripePaymentIntentId") AS "stripePaymentIntentId",
  COALESCE(s.payment_status, a."paymentStatus",
           CASE WHEN c.total IS NOT NULL AND c.total > 0 AND c.amount_paid >= c.total THEN 'PAID_IN_FULL'
                WHEN c.amount_paid > 0 THEN 'DEPOSIT_PAID'
                ELSE 'UNPAID' END) AS "paymentStatus",
  COALESCE(s.address, a.address) AS address,
  COALESCE(s.groomer_id, a."groomerId", rel.staff_id::text, c.assigned_groomer_id::text) AS "groomerId",
  COALESCE(s.booking_type, a."bookingType") AS "bookingType",
  COALESCE(s.consultation_reason, a."consultationReason") AS "consultationReason",
  COALESCE(s.customer_id, a."customerId", cust.source_customer_id, cust.id::text) AS "customerId",
  COALESCE(s.dog_id, a."dogId", pet.pet_source_id, pet.pet_id::text) AS "dogId",
  COALESCE(s.grooming_request_id, a."groomingRequestId") AS "groomingRequestId",
  c.tenant_id AS tenant_id,
  COALESCE(a.search_vector,
           to_tsvector('english', COALESCE(s.owner_name, a."ownerName", '')
             || ' ' || COALESCE(s.dog_name, a."dogName", '')
             || ' ' || COALESCE(s.service, a.service, ''))) AS search_vector,
  COALESCE(s.items_json, a."itemsJson") AS "itemsJson",
  COALESCE(s.subtotal_cents, a."subtotalCents",
           CASE WHEN c.subtotal IS NULL THEN NULL ELSE round(c.subtotal * 100)::int END) AS "subtotalCents",
  COALESCE(s.tax_cents, a."taxCents",
           CASE WHEN c.tax_total IS NULL THEN NULL ELSE round(c.tax_total * 100)::int END) AS "taxCents",
  COALESCE(s.total_cents, a."totalCents",
           CASE WHEN c.total IS NULL THEN NULL ELSE round(c.total * 100)::int END) AS "totalCents",
  COALESCE(s.paid_cents, a."paidCents",
           CASE WHEN c.amount_paid IS NULL THEN NULL ELSE round(c.amount_paid * 100)::int END) AS "paidCents",
  COALESCE(s.pay_mode, a."payMode") AS "payMode",
  COALESCE(s.weight_lbs, a."weightLbs") AS "weightLbs",
  COALESCE(s.breed_id, a."breedId") AS "breedId",
  COALESCE(s.birth_date, a."birthDate") AS "birthDate",
  COALESCE(s.questionnaire_json, a."questionnaireJson") AS "questionnaireJson",
  COALESCE(s.abandoned_at, a."abandonedAt") AS "abandonedAt",
  COALESCE(s.promo_code, a."promoCode") AS "promoCode",
  COALESCE(s.promo_discount_cents, a."promoDiscountCents") AS "promoDiscountCents",
  COALESCE(s.points_redeemed, a."pointsRedeemed") AS "pointsRedeemed",
  COALESCE(s.points_discount_cents, a."pointsDiscountCents") AS "pointsDiscountCents",
  c.id AS commitment_id,
  c.status AS commitment_status,
  c.starts_at AS starts_at,
  (c.status IN ('scheduled', 'confirmed', 'held')
     AND c.starts_at IS NOT NULL AND c.starts_at <= now()
     AND c.checked_in_at IS NULL) AS waiting_checkin
FROM public.crm_appointments c
LEFT JOIN public.bookings_archive_m4 a ON a.id = c.source_appointment_id
LEFT JOIN public.commitment_booking_fields s ON s.commitment_id = c.id
LEFT JOIN public.crm_customers cust ON cust.id = c.customer_id AND cust.tenant_id = c.tenant_id
LEFT JOIN LATERAL (
  SELECT p.name AS pet_name, p.breed AS pet_breed, p.source_pet_id AS pet_source_id, p.id AS pet_id
  FROM public.crm_appointment_pets ap
  JOIN public.crm_pets p ON p.id = ap.pet_id AND p.tenant_id = c.tenant_id
  WHERE ap.appointment_id = c.id AND ap.tenant_id = c.tenant_id
  ORDER BY ap.sequence_no NULLS LAST, ap.created_at
  LIMIT 1
) pet ON true
LEFT JOIN LATERAL (
  SELECT string_agg(sv.name, ', ' ORDER BY asv.created_at) AS service_names
  FROM public.crm_appointment_services asv
  JOIN public.crm_services sv ON sv.id = asv.service_id AND sv.tenant_id = c.tenant_id
  WHERE asv.appointment_id = c.id AND asv.tenant_id = c.tenant_id
) svc ON true
LEFT JOIN LATERAL (
  SELECT r.staff_id FROM public.commitment_relations r
  WHERE r.commitment_id = c.id AND r.tenant_id = c.tenant_id
    AND r.relation = 'assigned_groomer' AND r.ended_at IS NULL
  LIMIT 1
) rel ON true;

-- ---------------------------------------------------------------------------
-- 7. INSTEAD OF triggers: every bookings write lands on the commitment.
--    INSERT creates the CRM customer (by email, else a name-only row),
--    the commitment row and the sidecar row. UPDATE routes commitment
--    fields to crm_appointments (status only when the legacy string
--    actually changed, so held/scheduled never drift through the
--    many-to-one forward map) and legacy fields to the sidecar (created
--    from the view row on first post-M4 update, so the archive stays
--    frozen). DELETE soft-cancels; nothing is ever deleted.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.m4_bookings_insert()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_tenant uuid;
  v_customer uuid;
  v_crm uuid;
  v_status text;
  v_starts timestamptz;
  v_legacy text;
  v_groomer uuid;
  v_email text;
  v_first text;
  v_last text;
  v_name text;
BEGIN
  v_legacy := COALESCE(NULLIF(NEW.id, ''), gen_random_uuid()::text);
  v_tenant := COALESCE(NEW.tenant_id, 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid);
  v_email := NULLIF(btrim(COALESCE(NEW.email, '')), '');
  v_name := btrim(COALESCE(NEW."ownerName", ''));
  v_first := NULLIF(split_part(v_name, ' ', 1), '');
  v_last := NULLIF(btrim(substr(v_name, CASE WHEN position(' ' IN v_name) > 0 THEN position(' ' IN v_name) + 1 ELSE length(v_name) + 1 END)), '');
  IF v_email IS NOT NULL THEN
    SELECT id INTO v_customer FROM public.crm_customers
    WHERE tenant_id = v_tenant AND lower(email) = lower(v_email) LIMIT 1;
  END IF;
  IF v_customer IS NULL THEN
    INSERT INTO public.crm_customers (tenant_id, first_name, last_name, email, phone, source_customer_id, lifecycle_stage)
    VALUES (v_tenant, COALESCE(v_first, 'Guest'), v_last,
            CASE WHEN v_email IS NULL THEN NULL ELSE lower(v_email) END,
            NULLIF(btrim(COALESCE(NEW.phone, '')), ''),
            NULLIF(COALESCE(NEW."customerId", ''), ''), 'new_customer')
    RETURNING id INTO v_customer;
  END IF;
  v_status := public.m4_booking_status_to_commitment(NEW.status);
  v_starts := public.m4_parse_starts_at(NEW.date, NEW.time);
  v_groomer := NULL;
  IF NEW."groomerId" ~ '^[0-9a-fA-F-]{36}$' THEN
    SELECT id INTO v_groomer FROM public.crm_staff
    WHERE id = NEW."groomerId"::uuid AND tenant_id = v_tenant;
  END IF;
  INSERT INTO public.crm_appointments
    (tenant_id, customer_id, source_appointment_id, appointment_number, starts_at,
     status, deposit_amount, subtotal, tax_total, total, amount_paid, outstanding_amount,
     currency, source_channel, booking_outcome, customer_notes, assigned_groomer_id,
     created_at, updated_at)
  VALUES (
    v_tenant, v_customer, v_legacy, 'APT-' || upper(left(v_legacy, 8)), v_starts,
    v_status,
    COALESCE(public.m4_parse_money(NEW."depositAmount"), 0),
    COALESCE(CASE WHEN NEW."subtotalCents" IS NULL THEN NULL ELSE NEW."subtotalCents" / 100.0 END, 0),
    COALESCE(CASE WHEN NEW."taxCents" IS NULL THEN NULL ELSE NEW."taxCents" / 100.0 END, 0),
    COALESCE(CASE WHEN NEW."totalCents" IS NULL THEN NULL ELSE NEW."totalCents" / 100.0 END,
             public.m4_parse_money(NEW."servicePrice"), 0),
    COALESCE(NEW."paidCents" / 100.0, 0),
    GREATEST(COALESCE(CASE WHEN NEW."totalCents" IS NULL THEN NULL ELSE NEW."totalCents" / 100.0 END,
                      public.m4_parse_money(NEW."servicePrice"), 0)
             - COALESCE(NEW."paidCents" / 100.0, 0), 0),
    'USD',
    CASE WHEN NEW."bookingType" = 'CONSULTATION' THEN 'website_consultation' ELSE 'website_booking_wizard' END,
    CASE v_status WHEN 'cancelled' THEN 'cancelled' WHEN 'expired' THEN 'lost' WHEN 'no_show' THEN 'no_response' ELSE 'booked' END,
    NULLIF(btrim(COALESCE(NEW.notes, '')), ''),
    v_groomer,
    COALESCE(NEW."createdAt", now()), now())
  RETURNING id INTO v_crm;
  INSERT INTO public.commitment_booking_fields
    (commitment_id, tenant_id, legacy_id, owner_name, dog_name, breed, service, size,
     date_text, time_text, notes, phone, email, service_price, deposit_amount, balance_due,
     stripe_checkout_session_id, stripe_payment_intent_id, payment_status, address,
     groomer_id, booking_type, consultation_reason, customer_id, dog_id, grooming_request_id,
     items_json, subtotal_cents, tax_cents, total_cents, paid_cents, pay_mode,
     weight_lbs, breed_id, birth_date, questionnaire_json, abandoned_at,
     promo_code, promo_discount_cents, points_redeemed, points_discount_cents,
     created_at, updated_at)
  VALUES (
    v_crm, v_tenant, v_legacy, NEW."ownerName", NEW."dogName", NEW.breed, NEW.service, NEW.size,
    NEW.date, NEW.time, NEW.notes, NEW.phone, NEW.email, NEW."servicePrice", NEW."depositAmount", NEW."balanceDue",
    NEW."stripeCheckoutSessionId", NEW."stripePaymentIntentId", NEW."paymentStatus", NEW.address,
    NEW."groomerId", NEW."bookingType", NEW."consultationReason", NEW."customerId", NEW."dogId", NEW."groomingRequestId",
    NEW."itemsJson", NEW."subtotalCents", NEW."taxCents", NEW."totalCents", NEW."paidCents", NEW."payMode",
    NEW."weightLbs", NEW."breedId", NEW."birthDate", NEW."questionnaireJson", NEW."abandonedAt",
    NEW."promoCode", NEW."promoDiscountCents", NEW."pointsRedeemed", NEW."pointsDiscountCents",
    COALESCE(NEW."createdAt", now()), now());
  NEW.id := v_legacy;
  NEW.tenant_id := v_tenant;
  NEW."createdAt" := COALESCE(NEW."createdAt", now());
  NEW."updatedAt" := now();
  NEW.commitment_id := v_crm;
  NEW.commitment_status := v_status;
  NEW.starts_at := v_starts;
  NEW.waiting_checkin := (v_status IN ('scheduled', 'confirmed', 'held')
    AND v_starts IS NOT NULL AND v_starts <= now());
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.m4_bookings_update()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_crm uuid;
  v_old record;
  v_new_status text;
  v_starts timestamptz;
  v_groomer uuid;
  v_groomer_changed boolean := false;
  v_total numeric;
  v_paid numeric;
  v_outstanding numeric;
BEGIN
  SELECT c.id INTO v_crm FROM public.crm_appointments c
  LEFT JOIN public.commitment_booking_fields s ON s.commitment_id = c.id
  WHERE s.legacy_id = OLD.id OR c.source_appointment_id = OLD.id OR c.id::text = OLD.id
  ORDER BY CASE WHEN s.legacy_id = OLD.id THEN 0 WHEN c.source_appointment_id = OLD.id THEN 1 ELSE 2 END
  LIMIT 1;
  IF v_crm IS NULL THEN
    RAISE EXCEPTION 'M4: no commitment found for booking %', OLD.id;
  END IF;
  SELECT * INTO v_old FROM public.crm_appointments WHERE id = v_crm;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    v_new_status := public.m4_booking_status_to_commitment(NEW.status);
  ELSE
    v_new_status := v_old.status;
  END IF;
  IF NEW.date IS DISTINCT FROM OLD.date OR NEW.time IS DISTINCT FROM OLD.time THEN
    v_starts := public.m4_parse_starts_at(NEW.date, NEW.time);
  ELSE
    v_starts := v_old.starts_at;
  END IF;
  v_groomer := v_old.assigned_groomer_id;
  IF NEW."groomerId" IS DISTINCT FROM OLD."groomerId"
     AND NEW."groomerId" ~ '^[0-9a-fA-F-]{36}$' THEN
    SELECT id INTO v_groomer FROM public.crm_staff
    WHERE id = NEW."groomerId"::uuid AND tenant_id = v_old.tenant_id;
    IF v_groomer IS NOT NULL THEN v_groomer_changed := true; ELSE v_groomer := v_old.assigned_groomer_id; END IF;
  END IF;
  v_total := v_old.total;
  IF NEW."totalCents" IS DISTINCT FROM OLD."totalCents" AND NEW."totalCents" IS NOT NULL THEN
    v_total := NEW."totalCents" / 100.0;
  ELSIF NEW."servicePrice" IS DISTINCT FROM OLD."servicePrice" THEN
    v_total := public.m4_parse_money(NEW."servicePrice");
  END IF;
  v_paid := v_old.amount_paid;
  IF NEW."paidCents" IS DISTINCT FROM OLD."paidCents" AND NEW."paidCents" IS NOT NULL THEN
    v_paid := NEW."paidCents" / 100.0;
  END IF;
  v_outstanding := v_old.outstanding_amount;
  IF v_total IS NOT NULL AND v_paid IS NOT NULL
     AND (NEW."totalCents" IS DISTINCT FROM OLD."totalCents"
          OR NEW."paidCents" IS DISTINCT FROM OLD."paidCents"
          OR NEW."servicePrice" IS DISTINCT FROM OLD."servicePrice") THEN
    v_outstanding := GREATEST(v_total - v_paid, 0);
  END IF;
  UPDATE public.crm_appointments SET
    status = v_new_status,
    starts_at = v_starts,
    assigned_groomer_id = v_groomer,
    deposit_amount = CASE WHEN NEW."depositAmount" IS DISTINCT FROM OLD."depositAmount"
      THEN public.m4_parse_money(NEW."depositAmount") ELSE v_old.deposit_amount END,
    subtotal = CASE WHEN NEW."subtotalCents" IS DISTINCT FROM OLD."subtotalCents" AND NEW."subtotalCents" IS NOT NULL
      THEN NEW."subtotalCents" / 100.0 ELSE v_old.subtotal END,
    tax_total = CASE WHEN NEW."taxCents" IS DISTINCT FROM OLD."taxCents" AND NEW."taxCents" IS NOT NULL
      THEN NEW."taxCents" / 100.0 ELSE v_old.tax_total END,
    total = v_total,
    amount_paid = v_paid,
    outstanding_amount = v_outstanding,
    customer_notes = CASE WHEN NEW.notes IS DISTINCT FROM OLD.notes THEN NEW.notes ELSE v_old.customer_notes END,
    updated_at = now()
  WHERE id = v_crm;
  IF EXISTS (SELECT 1 FROM public.commitment_booking_fields WHERE commitment_id = v_crm) THEN
    UPDATE public.commitment_booking_fields SET
      owner_name = NEW."ownerName", dog_name = NEW."dogName", breed = NEW.breed,
      service = NEW.service, size = NEW.size, date_text = NEW.date, time_text = NEW.time,
      notes = NEW.notes, phone = NEW.phone, email = NEW.email,
      service_price = NEW."servicePrice", deposit_amount = NEW."depositAmount", balance_due = NEW."balanceDue",
      stripe_checkout_session_id = NEW."stripeCheckoutSessionId",
      stripe_payment_intent_id = NEW."stripePaymentIntentId", payment_status = NEW."paymentStatus",
      address = NEW.address, groomer_id = NEW."groomerId", booking_type = NEW."bookingType",
      consultation_reason = NEW."consultationReason", customer_id = NEW."customerId",
      dog_id = NEW."dogId", grooming_request_id = NEW."groomingRequestId",
      items_json = NEW."itemsJson", subtotal_cents = NEW."subtotalCents", tax_cents = NEW."taxCents",
      total_cents = NEW."totalCents", paid_cents = NEW."paidCents", pay_mode = NEW."payMode",
      weight_lbs = NEW."weightLbs", breed_id = NEW."breedId", birth_date = NEW."birthDate",
      questionnaire_json = NEW."questionnaireJson", abandoned_at = NEW."abandonedAt",
      promo_code = NEW."promoCode", promo_discount_cents = NEW."promoDiscountCents",
      points_redeemed = NEW."pointsRedeemed", points_discount_cents = NEW."pointsDiscountCents",
      updated_at = now()
    WHERE commitment_id = v_crm;
  ELSE
    INSERT INTO public.commitment_booking_fields
      (commitment_id, tenant_id, legacy_id, owner_name, dog_name, breed, service, size,
       date_text, time_text, notes, phone, email, service_price, deposit_amount, balance_due,
       stripe_checkout_session_id, stripe_payment_intent_id, payment_status, address,
       groomer_id, booking_type, consultation_reason, customer_id, dog_id, grooming_request_id,
       items_json, subtotal_cents, tax_cents, total_cents, paid_cents, pay_mode,
       weight_lbs, breed_id, birth_date, questionnaire_json, abandoned_at,
       promo_code, promo_discount_cents, points_redeemed, points_discount_cents, updated_at)
    VALUES (
      v_crm, v_old.tenant_id, OLD.id, NEW."ownerName", NEW."dogName", NEW.breed, NEW.service, NEW.size,
      NEW.date, NEW.time, NEW.notes, NEW.phone, NEW.email, NEW."servicePrice", NEW."depositAmount", NEW."balanceDue",
      NEW."stripeCheckoutSessionId", NEW."stripePaymentIntentId", NEW."paymentStatus", NEW.address,
      NEW."groomerId", NEW."bookingType", NEW."consultationReason", NEW."customerId", NEW."dogId", NEW."groomingRequestId",
      NEW."itemsJson", NEW."subtotalCents", NEW."taxCents", NEW."totalCents", NEW."paidCents", NEW."payMode",
      NEW."weightLbs", NEW."breedId", NEW."birthDate", NEW."questionnaireJson", NEW."abandonedAt",
      NEW."promoCode", NEW."promoDiscountCents", NEW."pointsRedeemed", NEW."pointsDiscountCents", now());
  END IF;
  NEW."updatedAt" := now();
  NEW.commitment_id := v_crm;
  NEW.commitment_status := v_new_status;
  NEW.starts_at := v_starts;
  NEW.waiting_checkin := (v_new_status IN ('scheduled', 'confirmed', 'held')
    AND v_starts IS NOT NULL AND v_starts <= now()
    AND (SELECT checked_in_at FROM public.crm_appointments WHERE id = v_crm) IS NULL);
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION public.m4_bookings_delete()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_crm uuid;
BEGIN
  SELECT c.id INTO v_crm FROM public.crm_appointments c
  LEFT JOIN public.commitment_booking_fields s ON s.commitment_id = c.id
  WHERE s.legacy_id = OLD.id OR c.source_appointment_id = OLD.id OR c.id::text = OLD.id
  LIMIT 1;
  IF v_crm IS NOT NULL THEN
    UPDATE public.crm_appointments SET status = 'cancelled', updated_at = now()
    WHERE id = v_crm AND status NOT IN ('cancelled', 'completed');
  END IF;
  RETURN OLD;
END
$$;

DROP TRIGGER IF EXISTS m4_bookings_insert_trg ON public.bookings;
DROP TRIGGER IF EXISTS m4_bookings_update_trg ON public.bookings;
DROP TRIGGER IF EXISTS m4_bookings_delete_trg ON public.bookings;
CREATE TRIGGER m4_bookings_insert_trg INSTEAD OF INSERT ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.m4_bookings_insert();
CREATE TRIGGER m4_bookings_update_trg INSTEAD OF UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.m4_bookings_update();
CREATE TRIGGER m4_bookings_delete_trg INSTEAD OF DELETE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.m4_bookings_delete();

-- PostgREST exposure: the app reads/writes bookings through the service_role
-- key (lib/repo.ts). anon/authenticated keep no DML (as before, when RLS
-- blocked their reads); SELECT is granted to service_role only so the
-- effective exposure does not widen past the old RLS posture.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bookings TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.commitment_relations TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.commitment_booking_fields TO service_role;


-- ---------------------------------------------------------------------------
-- 8. M4 reconciliation (applied after the backfill): the archive (bookings)
--    was the only writer for the customer-facing lifecycle — customer
--    cancel never called syncCrmAppointment, and the sweep's abandon
--    flipped bookings without a CRM write — so several CRM copies kept a
--    stale pre-terminal status while the booking itself had already
--    terminated. Terminal states are sticky: a cancelled / abandoned /
--    completed booking must never read back as booked. Where the archive
--    terminal disagrees with the CRM copy, the archive wins, with a
--    status-history row (the timeline shows the correction). Non-terminal
--    divergences are left alone: CRM-side staff work stays authoritative
--    there. Backfill rows (crm.created_at copied from the archive) get
--    the reverse map applied exactly.
-- ---------------------------------------------------------------------------
INSERT INTO public.crm_appointment_status_history (tenant_id, appointment_id, from_status, to_status, reason)
SELECT c.tenant_id, c.id, c.status, public.m4_booking_status_to_commitment(a.status),
  'M4 reconciliation: archive terminal state wins over lossy sync copy'
FROM public.crm_appointments c
JOIN public.bookings_archive_m4 a ON a.id = c.source_appointment_id
WHERE a.status IN ('CANCELLED', 'CANCELED', 'ABANDONED', 'Completed')
  AND public.m4_commitment_status_to_booking(c.status) <> a.status
  AND NOT EXISTS (
    SELECT 1 FROM public.crm_appointment_status_history h2
    WHERE h2.appointment_id = c.id
      AND h2.reason = 'M4 reconciliation: archive terminal state wins over lossy sync copy'
      AND h2.to_status = public.m4_booking_status_to_commitment(a.status)
  );
UPDATE public.crm_appointments c SET status = public.m4_booking_status_to_commitment(a.status),
  updated_at = now()
FROM public.bookings_archive_m4 a
WHERE c.source_appointment_id = a.id
  AND a.status IN ('CANCELLED', 'CANCELED', 'ABANDONED', 'Completed')
  AND public.m4_commitment_status_to_booking(c.status) <> a.status;
INSERT INTO public.crm_appointment_status_history (tenant_id, appointment_id, from_status, to_status, reason)
SELECT c.tenant_id, c.id, c.status, public.m4_booking_status_to_commitment(a.status),
  'M4 reconciliation: backfill reverse-map correction'
FROM public.crm_appointments c
JOIN public.bookings_archive_m4 a ON a.id = c.source_appointment_id
WHERE c.created_at = a."createdAt"
  AND c.status <> public.m4_booking_status_to_commitment(a.status)
  AND NOT EXISTS (
    SELECT 1 FROM public.crm_appointment_status_history h2
    WHERE h2.appointment_id = c.id
      AND h2.reason = 'M4 reconciliation: backfill reverse-map correction'
  );
UPDATE public.crm_appointments c SET status = public.m4_booking_status_to_commitment(a.status),
  updated_at = now()
FROM public.bookings_archive_m4 a
WHERE c.source_appointment_id = a.id
  AND c.created_at = a."createdAt"
  AND c.status <> public.m4_booking_status_to_commitment(a.status);

NOTIFY pgrst, 'reload schema';
