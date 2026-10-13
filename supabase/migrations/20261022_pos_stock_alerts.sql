-- ============================================================================
-- 20261022_pos_stock_alerts.sql
--
-- Zero-stock sale flags (Sunny's ruling, 2026-10-13): the register WARNS
-- when a cart line exceeds proper stock but NEVER blocks the sale. When a
-- completed sale sells more than the stock on hand at the sale warehouse,
-- one row lands here per oversold line — the durable record the admin's
-- daily reporting reads (dashboard widgets alert + itemized list):
-- what was sold, how much short, which sale, when.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.pos_stock_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  sale_id uuid NOT NULL,
  sale_line_id uuid,
  sku_id uuid,
  warehouse_id uuid,
  product_name text NOT NULL,
  sku_code text,
  quantity_sold numeric NOT NULL,
  quantity_available numeric NOT NULL,
  quantity_short numeric NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT pos_stock_alerts_short_positive CHECK (quantity_short > 0)
);

CREATE INDEX IF NOT EXISTS idx_pos_stock_alerts_tenant_created
  ON public.pos_stock_alerts (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_stock_alerts_sale
  ON public.pos_stock_alerts (sale_id);

ALTER TABLE public.pos_stock_alerts ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.pos_stock_alerts IS
  'Oversold POS lines: a completed sale sold more than proper stock at the sale warehouse. Register warns, never blocks (Sunny 2026-10-13); this table is the daily-report record.';
