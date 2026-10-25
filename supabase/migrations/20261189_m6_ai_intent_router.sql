-- ===========================================================================
-- M6 — The AI intent router (DOCX §7.7 / §5.3 / §2.6 / §7.0)
--
-- Additive only: no table dropped, no row deleted, no code path removed.
--   1. ai_purposes — the purpose registry. Purposes are ROWS (purpose
--      code, allowed capabilities, allowed objects, audit posture), not
--      free text. An intent without a registered purpose is refused.
--   2. platform_tools — the six Pawzsly chat-loop tools as ROWS, one row
--      per tool the loop really calls (PAWZSLY_TOOLS in
--      src/lib/pawzly/tools.ts): tool name, the platform capability it
--      exercises, the objects it touches, the purpose codes it serves,
--      and the lens it renders through ('actor' — every tool renders
--      through the invoking actor's lens: public catalog/breed data for
--      anyone, self-scoped pets/orders only for their owner, guest-safe
--      text for guests). propose_booking / create_booking are NOT rows:
--      they are names in PAWZSLY_TOOL_NAMES with no model-offered tool
--      definition and no dispatcher case — registering them would
--      invent a tool, which §7.0 forbids. When a booking tool lands,
--      its row lands with it.
--   3. ai_intent_events — the §2.6 event log: actor (with lens),
--      capability, object, from→to state, purpose, result, and denial
--      reason when refused. APPEND-ONLY: a trigger rejects UPDATE and
--      DELETE outright, so a denial can never be rewritten away.
--   4. The scoped actor token needs NO table: it is a stateless
--      HMAC-SHA256 token (src/lib/ai/actor-token.ts) minted for one
--      actor + one grant + one purpose + one capability set, expiring
--      15 minutes after mint. Replay outside that scope is refused by
--      verification, not by a lookup — there is no token table to
--      become a second permission store (§7.0: no new permission table).
--
-- Capability mapping for the six tools (governor keys in tools.ts
-- TOOL_CAPABILITY stay untouched; these are the PLATFORM capabilities
-- the router checks, from M3's roles.ts / platform_capabilities):
--   search_products → offering.discover (public catalog read)
--   add_to_bag    → offering.discover (server validates the pick and
--                     returns a client action; the bag write itself
--                     happens in the browser through the existing cart
--                     path, never as an AI execution)
--   list_my_pets  → pet.inspect (self)
--   create_pet    → pet.draft (self; guests never write — the governor
--                     declines write capabilities for guests, so a guest
--                     create_pet is a denied event, never a save)
--   lookup_orders → order.inspect (self)
--   get_breed_info → insight.discover (public breed knowledge)
-- Public-read allowance (router code, not a row): offering.discover
-- and insight.discover are tenant-scoped reads of PUBLIC data — the
-- shop any visitor browses — so any site actor holds them. Private
-- self-scoped data (pets, orders) is never in that allowance, and no
-- write capability is.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. ai_purposes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_purposes (
  tenant_id uuid,
  purpose_code text PRIMARY KEY,
  display_name text NOT NULL,
  allowed_capabilities text[] NOT NULL DEFAULT '{}',
  allowed_objects text[] NOT NULL DEFAULT '{}',
  audit_posture text NOT NULL DEFAULT 'always'
    CHECK (audit_posture IN ('always', 'sampled')),
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_purposes_tenant_id_idx
  ON public.ai_purposes USING btree (tenant_id);
ALTER TABLE public.ai_purposes ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 2. platform_tools
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_tools (
  tenant_id uuid,
  tool_name text PRIMARY KEY,
  display_name text NOT NULL,
  capability_code text NOT NULL REFERENCES public.platform_capabilities (capability_code),
  object_codes text[] NOT NULL DEFAULT '{}',
  purpose_codes text[] NOT NULL DEFAULT '{}',
  lens_mode text NOT NULL DEFAULT 'actor' CHECK (lens_mode = 'actor'),
  enabled boolean NOT NULL DEFAULT true,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_tools_tenant_id_idx
  ON public.platform_tools USING btree (tenant_id);
ALTER TABLE public.platform_tools ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 3. ai_intent_events (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_intent_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid,
  actor_auth_user_id uuid,
  actor_lens text NOT NULL,
  grant_id uuid,
  agent_id text NOT NULL DEFAULT 'pawzsly',
  agent_version text,
  capability_code text NOT NULL,
  object_type text NOT NULL,
  object_id text,
  from_state text,
  to_state text,
  purpose_code text NOT NULL,
  tool_name text,
  result text NOT NULL CHECK (result IN
    ('allowed', 'denied', 'executed', 'failed', 'guest_deferred')),
  denial_code text,
  denial_reason text,
  token_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_intent_events_tenant_id_idx
  ON public.ai_intent_events USING btree (tenant_id);
CREATE INDEX IF NOT EXISTS ai_intent_events_actor_idx
  ON public.ai_intent_events USING btree (actor_auth_user_id);
CREATE INDEX IF NOT EXISTS ai_intent_events_purpose_idx
  ON public.ai_intent_events USING btree (purpose_code);
CREATE INDEX IF NOT EXISTS ai_intent_events_created_idx
  ON public.ai_intent_events USING btree (created_at DESC);
ALTER TABLE public.ai_intent_events ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.ai_intent_events_no_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ai_intent_events is append-only: % is not permitted', TG_OP;
END;
$$;
DROP TRIGGER IF EXISTS ai_intent_events_append_only ON public.ai_intent_events;
CREATE TRIGGER ai_intent_events_append_only
  BEFORE UPDATE OR DELETE ON public.ai_intent_events
  FOR EACH ROW EXECUTE FUNCTION public.ai_intent_events_no_mutation();

-- ---------------------------------------------------------------------------
-- 4. Seeds — purposes (idempotent: re-running writes nothing new)
-- ---------------------------------------------------------------------------
INSERT INTO public.ai_purposes
  (tenant_id, purpose_code, display_name, allowed_capabilities, allowed_objects, audit_posture, description)
VALUES
  (NULL, 'shopping.browse', 'Browse the shop', ARRAY['offering.discover'], ARRAY['offering'], 'always',
   'Pawzsly product search: the shopper asks for products and the loop searches the public catalog.'),
  (NULL, 'shopping.add_to_bag', 'Add a searched product to the bag', ARRAY['offering.discover'], ARRAY['offering'], 'always',
   'Pawzsly add_to_bag: validate a searched pick against the live catalog and return the panel action. The bag write itself is the browser cart path, not an AI execution.'),
  (NULL, 'pets.view_own', 'View the actor''s own pets', ARRAY['pet.inspect'], ARRAY['pet'], 'always',
   'Pawzsly list_my_pets: the signed-in actor''s pets on file, or guest-safe text for guests.'),
  (NULL, 'pets.create_own', 'Save a pet for the actor', ARRAY['pet.draft'], ARRAY['pet'], 'always',
   'Pawzsly create_pet: save a pet on the signed-in actor''s account. Guests never write: the governor declines write capabilities for guests, so a guest create_pet is refused, never saved.'),
  (NULL, 'orders.view_own', 'View the actor''s own orders', ARRAY['order.inspect'], ARRAY['order'], 'always',
   'Pawzsly lookup_orders: the signed-in actor''s recent orders, or guest-safe text for guests.'),
  (NULL, 'care.breed_info', 'Breed facts', ARRAY['insight.discover'], ARRAY['insight'], 'always',
   'Pawzsly get_breed_info: public breed-profile facts, never invented.'),
  (NULL, 'booking.propose', 'Propose a booking', ARRAY['commitment.draft'], ARRAY['commitment'], 'always',
   'AI-proposed booking (Book Mode proposal leg). The chat loop does not offer this tool yet; the purpose exists so a future booking tool registers against it.'),
  (NULL, 'booking.confirm', 'Confirm a booking', ARRAY['commitment.transition'], ARRAY['commitment'], 'always',
   'AI-confirmed booking (Book Mode confirm leg, DOCX §5.3 autonomy ladder: confirm, never silent money movement).'),
  (NULL, 'commitment.owner.cancel_on_request', 'Owner cancels on request', ARRAY['commitment.transition'], ARRAY['commitment'], 'always',
   'DOCX §5.3 example purpose: the booker asks to cancel their own booking. Purpose policy is what keeps "AI may refund" from becoming "AI may close a complaint it caused".'),
  (NULL, 'governance.publish_platform', 'Publish platform governance', ARRAY['governance.publish'], ARRAY['governance'], 'always',
   'Platform-admin governance publishing. Seeded so the router has a platform-scoped purpose whose capability ordinary actors do not hold (the unheld-capability refusal class).')
ON CONFLICT (purpose_code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 5. Seeds — the six tools (idempotent)
-- ---------------------------------------------------------------------------
INSERT INTO public.platform_tools
  (tenant_id, tool_name, display_name, capability_code, object_codes, purpose_codes, lens_mode, enabled, description)
VALUES
  (NULL, 'search_products', 'Search products', 'offering.discover', ARRAY['offering'], ARRAY['shopping.browse'], 'actor', true,
   'Search the store''s real catalog (Algolia, enterprise fallback). Public data; same cards, ceiling and stock behavior as before the router.'),
  (NULL, 'add_to_bag', 'Add to bag', 'offering.discover', ARRAY['offering'], ARRAY['shopping.add_to_bag'], 'actor', true,
   'Validate a searched pick against the live catalog; return the panel Add to Bag action.'),
  (NULL, 'list_my_pets', 'List my pets', 'pet.inspect', ARRAY['pet'], ARRAY['pets.view_own'], 'actor', true,
   'The signed-in actor''s pets on file; guest-safe text for guests.'),
  (NULL, 'create_pet', 'Create pet', 'pet.draft', ARRAY['pet'], ARRAY['pets.create_own'], 'actor', true,
   'Save a pet on the signed-in actor''s account via the POST /api/customer/pets write path; guests keep details in-conversation.'),
  (NULL, 'lookup_orders', 'Look up orders', 'order.inspect', ARRAY['order'], ARRAY['orders.view_own'], 'actor', true,
   'The signed-in actor''s recent orders; guest-safe text for guests.'),
  (NULL, 'get_breed_info', 'Breed info', 'insight.discover', ARRAY['insight'], ARRAY['care.breed_info'], 'actor', true,
   'Factual breed information from the breed profile library; honest unavailability when no profile exists.')
ON CONFLICT (tool_name) DO NOTHING;
