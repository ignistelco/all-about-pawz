-- order_cases — customer-issue cases attached to an order AND a customer.
--
-- Sunny's orders chain: "I mark a case if a customer has an issue and attach
-- it to that order and that customer profile." No cases/tickets table existed
-- anywhere in the schema (commerce_disputes is Stripe disputes;
-- acct_ar_collections_cases is AR collections), so this is the one home for
-- order issues. order_id / customer_id are TEXT because commerce_orders.id
-- and customers.id are text (mixed uuid/slug values). Visible from the order
-- detail (GET /api/admin/orders/[id]/cases) and the customer profile
-- (GET /api/admin/crm/customers/[id]/cases); both surfaces PATCH the same row
-- via /api/admin/orders/cases/[caseId].

CREATE TABLE IF NOT EXISTS public.order_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  order_id text NOT NULL,
  customer_id text,
  customer_email text,
  subject text NOT NULL,
  reason text,
  note text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  resolution_note text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  closed_by text
);

CREATE INDEX IF NOT EXISTS idx_order_cases_tenant_order
  ON public.order_cases (tenant_id, order_id);
CREATE INDEX IF NOT EXISTS idx_order_cases_tenant_customer
  ON public.order_cases (tenant_id, customer_id);
