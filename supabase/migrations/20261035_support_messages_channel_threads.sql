-- 20261035_support_messages_channel_threads.sql
-- Support Desk enterprise schema, build-order STEP 3 — spec §3
-- (THE CONVERSATION): crm_messages extensions + support_channel_threads.
--
-- COMPATIBILITY (hard rule): the support desk is LIVE and reads/writes
-- crm_messages today. Every delta here is additive-first:
--   * the channel CHECK only GAINS values ('web_form', 'api' — the §10
--     support channels the desk's ingest paths need); every value the
--     desk writes today stays valid.
--   * every new column is nullable or carries a default; the existing
--     `body`, `status`, `from_address`, `to_address` columns are NOT
--     renamed or retyped (body_text/body_html are the §3 canonical
--     fields going forward; legacy `body` remains for the desk).
--   * the external_message_id unique is PARTIAL (NULLs exempt), so the
--     9 existing rows and every desk write that lacks a channel-side id
--     are unaffected.
-- [v2] original_language / translated_body are spec-deferred — not here.

-- ── §3 channel vocabulary: admit the support source channels ──────
ALTER TABLE public.crm_messages
  DROP CONSTRAINT crm_messages_channel_check;
ALTER TABLE public.crm_messages
  ADD CONSTRAINT crm_messages_channel_check
  CHECK (channel IN ('email','sms','phone','chat','whatsapp','push',
                     'in_app','other','web_form','api'));

-- ── §3 message fields ──────────────────────────────────────────────
ALTER TABLE public.crm_messages
  ADD COLUMN IF NOT EXISTS external_message_id text,
  ADD COLUMN IF NOT EXISTS rfc822_message_id text,
  ADD COLUMN IF NOT EXISTS in_reply_to text,
  ADD COLUMN IF NOT EXISTS email_references text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS raw_source_ref text,
  ADD COLUMN IF NOT EXISTS cc_addresses text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS bcc_addresses text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS body_text text,
  ADD COLUMN IF NOT EXISTS body_html text,
  ADD COLUMN IF NOT EXISTS quoted_content_stripped boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS authored_by_staff_id uuid,
  ADD COLUMN IF NOT EXISTS is_auto_reply boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_system_generated boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS delivery_status text,
  ADD COLUMN IF NOT EXISTS bounce_reason text;

-- §3 delivery_status — closed vocabulary from the spec.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_messages_delivery_status_check') THEN
    ALTER TABLE public.crm_messages
      ADD CONSTRAINT crm_messages_delivery_status_check
      CHECK (delivery_status IS NULL OR delivery_status IN
             ('queued','sent','delivered','bounced','failed'));
  END IF;
END
$$;

-- §3 author: composite FK mirroring the created_by pattern on this table.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_messages_tenant_id_authored_by_staff_id_fkey') THEN
    ALTER TABLE public.crm_messages
      ADD CONSTRAINT crm_messages_tenant_id_authored_by_staff_id_fkey
      FOREIGN KEY (tenant_id, authored_by_staff_id)
      REFERENCES public.crm_staff(tenant_id, id) ON DELETE SET NULL;
  END IF;
END
$$;

-- §19: unique (tenant, channel, external_message_id) — idempotent
-- ingest. Partial: rows without a channel-side id never collide.
CREATE UNIQUE INDEX IF NOT EXISTS crm_messages_tenant_channel_external_msg_uidx
  ON public.crm_messages (tenant_id, channel, external_message_id)
  WHERE external_message_id IS NOT NULL;

-- Threading lookup support (in_reply_to chains resolve per tenant).
CREATE INDEX IF NOT EXISTS crm_messages_tenant_rfc822_idx
  ON public.crm_messages (tenant_id, rfc822_message_id)
  WHERE rfc822_message_id IS NOT NULL;

-- ── §3 support_channel_threads — channel thread key → conversation ─
CREATE TABLE IF NOT EXISTS public.support_channel_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email','web_form','in_app','api','chat','phone')),
  thread_key text NOT NULL,
  conversation_id uuid NOT NULL,
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT support_channel_threads_tenant_channel_key_uniq
    UNIQUE (tenant_id, channel, thread_key),
  CONSTRAINT support_channel_threads_tenant_conversation_fkey
    FOREIGN KEY (tenant_id, conversation_id)
    REFERENCES public.crm_conversations(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS support_channel_threads_conversation_idx
  ON public.support_channel_threads (tenant_id, conversation_id);
