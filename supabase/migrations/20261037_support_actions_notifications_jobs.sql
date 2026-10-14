-- 20261037_support_actions_notifications_jobs.sql
-- Support Desk enterprise schema, build-order STEP 4 (part 2) —
-- spec §9 ACTIONS, §12 NOTIFICATIONS, §13 BACKGROUND JOBS.
-- Same conventions as steps 1-2/4a: §0 columns (id, tenant_id,
-- created_at, updated_at, row_version), tenant-denormalized ticket
-- links via composite FK to support_tickets(tenant_id, id), closed
-- vocabularies as CHECKs, open vocabularies left free text.
--
-- §9 note: action_type carries an open vocabulary in the spec
-- (refund | credit | account_change | listing_takedown | …) — no
-- CHECK, so future action types never need a migration. Per-role
-- amount thresholds are policy data enforced by the app layer
-- ('support.actions_approve'); the schema stores the amount.

-- ── §9 support_actions ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.support_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  ticket_id uuid NOT NULL,
  action_type text NOT NULL,
  target_ref text,
  amount numeric(12,2),
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested','approved','executed','failed','rejected')),
  requested_by uuid,
  approved_by uuid,
  executed_at timestamptz,
  idempotency_key text,
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_actions_ticket_fkey
    FOREIGN KEY (tenant_id, ticket_id)
    REFERENCES public.support_tickets(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT support_actions_requested_by_fkey
    FOREIGN KEY (requested_by) REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  CONSTRAINT support_actions_approved_by_fkey
    FOREIGN KEY (approved_by) REFERENCES public.crm_staff(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS support_actions_idempotency_uidx
  ON public.support_actions (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS support_actions_ticket_idx
  ON public.support_actions (tenant_id, ticket_id);
CREATE INDEX IF NOT EXISTS support_actions_status_idx
  ON public.support_actions (tenant_id, status);

-- ── §12 support_notifications — single notification path ──────────
-- (mentions, assignments, SLA warnings, escalations). kind is the
-- event vocabulary of the producing features — left free text like
-- §9's action_type; channel is the spec's closed set.
CREATE TABLE IF NOT EXISTS public.support_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  recipient_staff_id uuid,
  kind text NOT NULL,
  channel text NOT NULL DEFAULT 'in_app'
    CHECK (channel IN ('in_app','email','push')),
  ticket_id uuid,
  ref text,
  read_at timestamptz,
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_notifications_ticket_fkey
    FOREIGN KEY (tenant_id, ticket_id)
    REFERENCES public.support_tickets(tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT support_notifications_recipient_fkey
    FOREIGN KEY (recipient_staff_id) REFERENCES public.crm_staff(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS support_notifications_recipient_idx
  ON public.support_notifications (tenant_id, recipient_staff_id, read_at);
CREATE INDEX IF NOT EXISTS support_notifications_ticket_idx
  ON public.support_notifications (tenant_id, ticket_id);

-- ── §13 support_jobs — background job queue ────────────────────────
-- tenant_id is NULLABLE: platform-level sweeps (retention, SLA sweep
-- across tenants) are first-class rows; per-tenant jobs carry their
-- tenant. Backoff = attempts + next_attempt_at; dead_letter is the
-- terminal failure state (failed-ingest quarantine reads from here —
-- inbound mail is never silently dropped).
CREATE TABLE IF NOT EXISTS public.support_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid,
  type text NOT NULL
    CHECK (type IN ('sla_sweep','auto_close','email_ingest_retry',
                    'csat_dispatch','retention','virus_scan','webhook_delivery')),
  payload jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','running','succeeded','failed','dead_letter')),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  next_attempt_at timestamptz,
  last_error text,
  started_at timestamptz,
  finished_at timestamptz,
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_jobs_sweep_idx
  ON public.support_jobs (status, next_attempt_at);
CREATE INDEX IF NOT EXISTS support_jobs_tenant_type_idx
  ON public.support_jobs (tenant_id, type);
