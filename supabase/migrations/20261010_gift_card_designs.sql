-- Owner-managed gift card designs (admin → Gift Cards → Designs).
CREATE TABLE IF NOT EXISTS public.commerce_gift_card_designs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  image_url text NOT NULL,
  published boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS commerce_gift_card_designs_tenant_idx
  ON public.commerce_gift_card_designs (tenant_id, published, sort_order);
ALTER TABLE public.commerce_gift_card_designs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commerce_gift_cards
  ADD COLUMN IF NOT EXISTS design_id uuid REFERENCES public.commerce_gift_card_designs(id) ON DELETE SET NULL;
ALTER TABLE public.commerce_gift_cards ADD COLUMN IF NOT EXISTS purchaser_email text;
CREATE INDEX IF NOT EXISTS commerce_gift_cards_recipient_email_idx ON public.commerce_gift_cards (tenant_id, lower(recipient_email));
CREATE INDEX IF NOT EXISTS commerce_gift_cards_purchaser_email_idx ON public.commerce_gift_cards (tenant_id, lower(purchaser_email));
