-- 20261078 — Event rails, installation I-1 (foundation slice).
--
-- Spec: portals.md Layer 1 — §1.1 Event Envelope, §1.2 Event Registry
-- (60 events), §1.3 Event Bus Transport; Layer 9 §9.4 Retry Policy
-- (event delivery: 5 retries, exponential backoff 1s/10s/1min/10min/1hr,
-- then dead-letter). Framework: ai-operator-framework.md §2 + §8 I-1.
--
-- WHAT THIS MIGRATION DOES
--   1. Adds public.commerce_event_consumptions — the subscriber-side
--      record: one row per (event, consumer), written by the drain for
--      every delivery outcome. UNIQUE(event_id, consumer) is what makes
--      consumer re-delivery idempotent: at-least-once arrival updates
--      the same row, it never duplicates it.
--   2. Adds a drain index on the existing commerce_outbox_events
--      (correct shape since its creation; 0 rows before this slice).
--   3. Installs public.outbox_emit() + triggers — the PRODUCERS for the
--      first five registry events, at their real write points:
--        dogs INSERT                          → m1.pet.created          (M1)
--        commerce_orders INSERT               → m2.order.placed         (M2)
--        commerce_payments → 'succeeded'      → m3.payment.captured     (M3)
--        crm_appointments INSERT              → m1.appointment.created  (M1)
--        crm_appointments → completed/cancelled → m1.appointment.completed / .cancelled (M1)
--
-- WHY TRIGGERS ARE THE PRODUCER MECHANISM
--   The Blueprint's Layer 4 flow spec makes event emission a synchronous
--   step of the domain write — the event must exist if and only if the
--   domain write commits. The app's writers do not share one client:
--   the Stripe webhook and the shop/pets routes write through PostgREST
--   (one HTTP request per statement — no client transaction exists to
--   ride), while CRM/enterprise code writes through pg transactions.
--   A trigger on the domain table is the only mechanism that puts the
--   outbox row in the SAME TRANSACTION as the domain write for every
--   writer, present and future. Application-level emit helpers
--   (src/lib/events/envelope.ts emitEvent) exist for pg-transaction
--   producers added by later slices; these five producers are triggers
--   so the invariant holds unconditionally.
--
--   Emission must never break the producer: the insert runs inside an
--   EXCEPTION guard that raises a WARNING and lets the domain write
--   proceed. Every field is derived from the row itself, so the guard
--   is a last-resort net for pathological rows, not an expected path.
--
-- ENVELOPE → OUTBOX MAPPING (the table predates the envelope; the
-- envelope rides whole in payload):
--   id            → commerce_outbox_events.id (generated first, reused)
--   type          → event_type
--   subject_type  → aggregate_type
--   subject_id    → payload.subject_id (verbatim — orders and dogs use
--                   TEXT ids) and aggregate_id (uuid cast when the id is
--                   a uuid; a deterministic md5-derived uuid otherwise,
--                   so the join key is stable across replays)
--   tenant_id     → tenant_id (dogs carry NULL tenant_id on every live
--                   row: resolved row → customer's tenant → master)
--   everything else (§1.1 fields incl. correlation_id = the event's own
--   id at the root of a chain, causation_id NULL, actor_role 'system' —
--   a database emission has no human actor; crm_appointments.created_by
--   is carried as actor_id when present) → payload.

-- ---------------------------------------------------------------------------
-- 1. Consumption record
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.commerce_event_consumptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  event_id    uuid NOT NULL REFERENCES public.commerce_outbox_events(id) ON DELETE CASCADE,
  consumer    text NOT NULL,
  status      text NOT NULL DEFAULT 'consumed'
              CHECK (status IN ('consumed', 'failed')),
  attempts    integer NOT NULL DEFAULT 1,
  last_error  text,
  detail      jsonb NOT NULL DEFAULT '{}'::jsonb,
  consumed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, consumer)
);

CREATE INDEX IF NOT EXISTS commerce_event_consumptions_event_idx
  ON public.commerce_event_consumptions (event_id);
CREATE INDEX IF NOT EXISTS commerce_event_consumptions_tenant_type_idx
  ON public.commerce_event_consumptions (tenant_id, consumer, created_at);

ALTER TABLE public.commerce_event_consumptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS commerce_event_consumptions_select ON public.commerce_event_consumptions;
CREATE POLICY commerce_event_consumptions_select ON public.commerce_event_consumptions
  FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS commerce_event_consumptions_insert ON public.commerce_event_consumptions;
CREATE POLICY commerce_event_consumptions_insert ON public.commerce_event_consumptions
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS commerce_event_consumptions_update ON public.commerce_event_consumptions;
CREATE POLICY commerce_event_consumptions_update ON public.commerce_event_consumptions
  FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS commerce_event_consumptions_delete ON public.commerce_event_consumptions;
CREATE POLICY commerce_event_consumptions_delete ON public.commerce_event_consumptions
  FOR DELETE USING (platform_is_tenant_member(tenant_id));

-- ---------------------------------------------------------------------------
-- 2. Drain index on the outbox
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS commerce_outbox_events_drain_idx
  ON public.commerce_outbox_events (status, available_at, created_at);

-- ---------------------------------------------------------------------------
-- 3. The producer: outbox_emit()
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.outbox_emit() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type         text;
  v_produced_by  text;
  v_subject_type text;
  v_subject_id   text;
  v_tenant       uuid;
  v_actor        uuid;
  v_data         jsonb;
  v_event_id     uuid := gen_random_uuid();
  v_aggregate    uuid;
BEGIN
  IF TG_TABLE_NAME = 'dogs' AND TG_OP = 'INSERT' THEN
    v_type := 'm1.pet.created'; v_produced_by := 'M1'; v_subject_type := 'pet';
    v_subject_id := NEW.id;
    v_tenant := NEW.tenant_id;
    IF v_tenant IS NULL AND NEW."customerId" IS NOT NULL THEN
      SELECT c.tenant_id INTO v_tenant FROM public.customers c WHERE c.id = NEW."customerId";
    END IF;
    v_data := jsonb_build_object(
      'customer_id', NEW."customerId",
      'name', NEW.name,
      'breed_id', NEW."breedId"
    );

  ELSIF TG_TABLE_NAME = 'commerce_orders' AND TG_OP = 'INSERT' THEN
    v_type := 'm2.order.placed'; v_produced_by := 'M2'; v_subject_type := 'order';
    v_subject_id := NEW.id;
    v_tenant := NEW.tenant_id;
    v_data := jsonb_build_object(
      'customer_id', NEW.customer_id,
      'status', NEW.status,
      'payment_status', NEW.payment_status,
      'total_amount', NEW.total_amount
    );

  ELSIF TG_TABLE_NAME = 'commerce_payments' THEN
    -- Captured = the row lands in 'succeeded', by insert (POS / direct)
    -- or by transition (the webhook's promote-pending path). A row that
    -- was already 'succeeded' does not re-emit.
    IF NEW.status IS DISTINCT FROM 'succeeded' THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM 'succeeded' THEN RETURN NEW; END IF;
    v_type := 'm3.payment.captured'; v_produced_by := 'M3'; v_subject_type := 'payment';
    v_subject_id := NEW.id::text;
    v_tenant := NEW.tenant_id;
    v_data := jsonb_build_object(
      'customer_id', NEW.customer_id,
      'amount', NEW.amount,
      'currency', NEW.currency,
      'processor_transaction_id', NEW.processor_transaction_id,
      'external_reference', NEW.external_reference
    );

  ELSIF TG_TABLE_NAME = 'crm_appointments' AND TG_OP = 'INSERT' THEN
    v_type := 'm1.appointment.created'; v_produced_by := 'M1'; v_subject_type := 'appointment';
    v_subject_id := NEW.id::text;
    v_tenant := NEW.tenant_id;
    v_actor := NEW.created_by;
    v_data := jsonb_build_object(
      'customer_id', NEW.customer_id,
      'status', NEW.status,
      'starts_at', NEW.starts_at,
      'source_channel', NEW.source_channel
    );

  ELSIF TG_TABLE_NAME = 'crm_appointments' AND TG_OP = 'UPDATE' THEN
    IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
      v_type := 'm1.appointment.completed';
    ELSIF NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled' THEN
      v_type := 'm1.appointment.cancelled';
    ELSE
      RETURN NEW;
    END IF;
    v_produced_by := 'M1'; v_subject_type := 'appointment';
    v_subject_id := NEW.id::text;
    v_tenant := NEW.tenant_id;
    v_data := jsonb_build_object(
      'customer_id', NEW.customer_id,
      'status', NEW.status,
      'from_status', OLD.status,
      'starts_at', NEW.starts_at,
      'cancellation_reason', NEW.cancellation_reason
    );

  ELSE
    RETURN NEW;
  END IF;

  -- Master tenant: the platform's operating tenant and the fallback the
  -- app itself uses (TENANT_ID() in src/lib/crm/enterprise.ts).
  v_tenant := COALESCE(v_tenant, 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid);

  BEGIN
    v_aggregate := v_subject_id::uuid;
  EXCEPTION WHEN others THEN
    v_aggregate := (
      substr(md5(v_subject_type || ':' || v_subject_id), 1, 8) || '-' ||
      substr(md5(v_subject_type || ':' || v_subject_id), 9, 4) || '-' ||
      substr(md5(v_subject_type || ':' || v_subject_id), 13, 4) || '-' ||
      substr(md5(v_subject_type || ':' || v_subject_id), 17, 4) || '-' ||
      substr(md5(v_subject_type || ':' || v_subject_id), 21, 12)
    )::uuid;
  END;

  BEGIN
    INSERT INTO public.commerce_outbox_events
      (id, tenant_id, aggregate_type, aggregate_id, event_type, payload)
    VALUES (
      v_event_id, v_tenant, v_subject_type, v_aggregate, v_type,
      jsonb_build_object(
        'id', v_event_id,
        'type', v_type,
        'version', 1,
        'produced_by', v_produced_by,
        'produced_at', now(),
        'tenant_id', v_tenant,
        'actor_id', v_actor,
        'actor_role', 'system',
        'subject_type', v_subject_type,
        'subject_id', v_subject_id,
        'correlation_id', v_event_id,
        'causation_id', NULL,
        'schema_url', '/events/' || v_type || '.v1.json',
        'data', v_data
      )
    );
  EXCEPTION WHEN others THEN
    RAISE WARNING 'outbox_emit: % on % failed: %', v_type, TG_TABLE_NAME, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_outbox_pet_created ON public.dogs;
CREATE TRIGGER trg_outbox_pet_created
  AFTER INSERT ON public.dogs
  FOR EACH ROW EXECUTE FUNCTION public.outbox_emit();

DROP TRIGGER IF EXISTS trg_outbox_order_placed ON public.commerce_orders;
CREATE TRIGGER trg_outbox_order_placed
  AFTER INSERT ON public.commerce_orders
  FOR EACH ROW EXECUTE FUNCTION public.outbox_emit();

DROP TRIGGER IF EXISTS trg_outbox_payment_captured ON public.commerce_payments;
CREATE TRIGGER trg_outbox_payment_captured
  AFTER INSERT OR UPDATE OF status ON public.commerce_payments
  FOR EACH ROW EXECUTE FUNCTION public.outbox_emit();

DROP TRIGGER IF EXISTS trg_outbox_appointment_created ON public.crm_appointments;
CREATE TRIGGER trg_outbox_appointment_created
  AFTER INSERT ON public.crm_appointments
  FOR EACH ROW EXECUTE FUNCTION public.outbox_emit();

DROP TRIGGER IF EXISTS trg_outbox_appointment_lifecycle ON public.crm_appointments;
CREATE TRIGGER trg_outbox_appointment_lifecycle
  AFTER UPDATE OF status ON public.crm_appointments
  FOR EACH ROW EXECUTE FUNCTION public.outbox_emit();
