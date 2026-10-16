-- 20261081 — Event producers, second slice: booking / order / seller
-- lifecycle events on the I-1 outbox (20261078).
--
-- WHAT THIS MIGRATION DOES
--   20261078 installed the outbox, the drain, and producers for the first
--   six §1.2 registry events — but the outbox sat at 0 rows because the
--   lifecycles that produce the NEXT events had no producers at all:
--   an appointment could be confirmed and an order could ship with
--   nothing on the rail. This migration installs a second producer
--   function, public.outbox_emit_lifecycle(), covering:
--
--     crm_appointments (UPDATE OF status)
--       → 'confirmed'                       m1.appointment.confirmed
--       → any other genuine status change   m8.status.updated
--         (completed / cancelled transitions are NOT re-emitted here —
--          20261078's producer already owns m1.appointment.completed /
--          m1.appointment.cancelled for those transitions)
--     commerce_orders (UPDATE OF status)
--       → 'acknowledged'                    m2.order.acknowledged
--       → 'shipped'                         m2.order.shipped
--       → 'delivered'                       m2.order.delivered
--       → 'cancelled' / 'canceled'          m2.order.cancelled
--     seller_listings (INSERT)
--       → every new listing                 m2.listing.created
--     sellers (UPDATE OF status)
--       → 'approved'                        m10.onboarding.completed
--       → 'rejected'                        m10.onboarding.rejected
--       → 'suspended'                       m10.seller.suspended
--
--   Status literals are the codebase's own: the order write paths set
--   status 'acknowledged' / 'shipped' / 'delivered' (seller + admin
--   order actions), appointment confirmation sets 'confirmed', and the
--   seller read paths gate on sellers.status = 'approved'. (Live status
--   distribution was DB-BLOCKED at authoring time — the database episode
--   of 2026-10-15/16 — so the mapping follows the code's literals; the
--   trigger only fires on the named transitions, so an unexpected
--   vocabulary degrades to silence, never to a wrong event.)
--
--   PRODUCER FORM: triggers, for the same reason as 20261078 — these
--   lifecycles are written by MANY paths (app routes on the pg client,
--   PostgREST writers, the Stripe webhook), and a trigger fires for all
--   of them inside the writer's own transaction. The 20261078 producer
--   function is NOT modified; this slice is a separate function so the
--   I-1 install stays byte-identical.
--
--   Envelope construction, aggregate derivation (uuid cast, else the
--   deterministic md5 uuid), master-tenant fallback, and the
--   warn-never-fail guard are the I-1 pattern verbatim: an outbox
--   failure must never break the domain write.
--
-- Idempotent: CREATE OR REPLACE + DROP TRIGGER IF EXISTS throughout.

-- ---------------------------------------------------------------------------
-- 1. The lifecycle producer
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.outbox_emit_lifecycle() RETURNS trigger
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
  v_data         jsonb;
  v_event_id     uuid := gen_random_uuid();
  v_aggregate    uuid;
BEGIN
  IF TG_TABLE_NAME = 'crm_appointments' AND TG_OP = 'UPDATE' THEN
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
    IF NEW.status = 'confirmed' AND OLD.status IS DISTINCT FROM 'confirmed' THEN
      v_type := 'm1.appointment.confirmed';
    ELSIF NEW.status IN ('completed', 'cancelled') THEN
      -- Owned by the 20261078 producer (m1.appointment.completed /
      -- m1.appointment.cancelled) — do not double-emit here.
      RETURN NEW;
    ELSE
      v_type := 'm8.status.updated';
    END IF;
    v_produced_by := CASE WHEN v_type = 'm8.status.updated' THEN 'M8' ELSE 'M1' END;
    v_subject_type := 'appointment';
    v_subject_id := NEW.id::text;
    v_tenant := NEW.tenant_id;
    v_data := jsonb_build_object(
      'customer_id', NEW.customer_id,
      'status', NEW.status,
      'from_status', OLD.status,
      'starts_at', NEW.starts_at
    );

  ELSIF TG_TABLE_NAME = 'commerce_orders' AND TG_OP = 'UPDATE' THEN
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
    IF NEW.status = 'acknowledged' THEN
      v_type := 'm2.order.acknowledged';
    ELSIF NEW.status = 'shipped' THEN
      v_type := 'm2.order.shipped';
    ELSIF NEW.status = 'delivered' THEN
      v_type := 'm2.order.delivered';
    ELSIF NEW.status IN ('cancelled', 'canceled') THEN
      v_type := 'm2.order.cancelled';
    ELSE
      RETURN NEW;
    END IF;
    v_produced_by := 'M2'; v_subject_type := 'order';
    v_subject_id := NEW.id;
    v_tenant := NEW.tenant_id;
    v_data := jsonb_build_object(
      'customer_id', NEW.customer_id,
      'status', NEW.status,
      'from_status', OLD.status,
      'payment_status', NEW.payment_status,
      'total_amount', NEW.total_amount
    );

  ELSIF TG_TABLE_NAME = 'seller_listings' AND TG_OP = 'INSERT' THEN
    v_type := 'm2.listing.created'; v_produced_by := 'M2';
    v_subject_type := 'seller_listing';
    v_subject_id := NEW.id::text;
    v_tenant := NEW.tenant_id;
    v_data := jsonb_build_object(
      'seller_id', NEW.seller_id,
      'catalog_item_id', NEW.product_id,
      'status', NEW.status,
      'title', NEW.title
    );

  ELSIF TG_TABLE_NAME = 'sellers' AND TG_OP = 'UPDATE' THEN
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
    IF NEW.status = 'approved' THEN
      v_type := 'm10.onboarding.completed';
    ELSIF NEW.status = 'rejected' THEN
      v_type := 'm10.onboarding.rejected';
    ELSIF NEW.status = 'suspended' THEN
      v_type := 'm10.seller.suspended';
    ELSE
      RETURN NEW;
    END IF;
    v_produced_by := 'M10'; v_subject_type := 'seller';
    v_subject_id := NEW.id::text;
    v_tenant := NEW.tenant_id;
    v_data := jsonb_build_object(
      'status', NEW.status,
      'from_status', OLD.status
    );

  ELSE
    RETURN NEW;
  END IF;

  -- Master tenant fallback — the I-1 pattern (TENANT_ID() in
  -- src/lib/crm/enterprise.ts).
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
        'actor_id', NULL,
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
    RAISE WARNING 'outbox_emit_lifecycle: % on % failed: %', v_type, TG_TABLE_NAME, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Triggers
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_outbox_appointment_status ON public.crm_appointments;
CREATE TRIGGER trg_outbox_appointment_status
  AFTER UPDATE OF status ON public.crm_appointments
  FOR EACH ROW EXECUTE FUNCTION public.outbox_emit_lifecycle();

DROP TRIGGER IF EXISTS trg_outbox_order_lifecycle ON public.commerce_orders;
CREATE TRIGGER trg_outbox_order_lifecycle
  AFTER UPDATE OF status ON public.commerce_orders
  FOR EACH ROW EXECUTE FUNCTION public.outbox_emit_lifecycle();

DROP TRIGGER IF EXISTS trg_outbox_listing_created ON public.seller_listings;
CREATE TRIGGER trg_outbox_listing_created
  AFTER INSERT ON public.seller_listings
  FOR EACH ROW EXECUTE FUNCTION public.outbox_emit_lifecycle();

DROP TRIGGER IF EXISTS trg_outbox_seller_lifecycle ON public.sellers;
CREATE TRIGGER trg_outbox_seller_lifecycle
  AFTER UPDATE OF status ON public.sellers
  FOR EACH ROW EXECUTE FUNCTION public.outbox_emit_lifecycle();
