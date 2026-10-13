-- stripe_pending_charges — a card payment started at the register (or from
-- the header Process Payment modal) that completes asynchronously:
-- keyed entry, charge-to-card-on-file, or a Stripe Checkout payment link.
--
-- The row is created BEFORE any Stripe object exists. It snapshots everything
-- needed to finish the underlying business write once Stripe confirms the
-- money, so the webhook / confirm path finalizes through the SAME code as a
-- counter-paid sale (completePosSale for kind='pos_sale'; the same
-- commerce_payments insert finance take_payment makes for 'manual_payment').
-- No parallel money logic.
--
-- Finalization claims the row atomically (status awaiting_payment ->
-- completing), so the client confirm call and the Stripe webhook can race
-- safely: exactly one of them completes the charge.

CREATE TABLE IF NOT EXISTS public.stripe_pending_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('pos_sale', 'manual_payment')),
  status text NOT NULL DEFAULT 'awaiting_payment'
    CHECK (status IN ('awaiting_payment', 'completing', 'completed', 'failed', 'expired', 'cancelled')),
  -- The CARD amount only (prior tenders on a POS sale live in payload).
  amount numeric NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'USD',
  -- CRM customer id (crm_customers.id) when the payment belongs to a customer.
  customer_id uuid,
  -- pos_sale: { sale: {...PosSaleInput fields...}, priorPayments: [...] }
  -- manual_payment: { reference: text|null }
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  stripe_checkout_session_id text,
  stripe_payment_intent_id text,
  -- Set on completion: commerce_sales.id (pos_sale) / commerce_payments.id (manual_payment).
  sale_id uuid,
  payment_id uuid,
  error text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours')
);

CREATE INDEX IF NOT EXISTS idx_stripe_pending_charges_tenant_status
  ON public.stripe_pending_charges (tenant_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_stripe_pending_charges_session
  ON public.stripe_pending_charges (stripe_checkout_session_id)
  WHERE stripe_checkout_session_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_stripe_pending_charges_pi
  ON public.stripe_pending_charges (stripe_payment_intent_id)
  WHERE stripe_payment_intent_id IS NOT NULL;
