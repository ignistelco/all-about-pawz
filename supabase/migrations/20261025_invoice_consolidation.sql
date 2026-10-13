-- ============================================================================
-- 20261025_invoice_consolidation.sql
--
-- INVOICE TABLE CONSOLIDATION (Sunny's ruling, 2026-10-13 ~16:12 CDT):
-- public.invoices is the wrongly-created duplicate invoice store. The
-- enterprise AR table public.acct_ar_invoices becomes the SINGLE invoice
-- record. This migration (a) adds the few columns the invoice UI genuinely
-- needs to acct_ar_invoices, (b) moves all 9 live invoice rows + their 2
-- line items over, (c) recreates the ar_aging view on the enterprise
-- table, and (d) repoints the four SQL functions that referenced the
-- duplicate table. public.invoices itself is dropped in a separate final
-- step (20261026_drop_legacy_invoices.sql) after the code repoint proves
-- out — this file changes no code-facing behavior on its own.
--
-- Schema mapping (verified against the live schema before writing):
--   invoices.id            -> acct_ar_invoices.id (uuid PKs preserved
--                             verbatim; the 7 non-uuid slug ids cannot
--                             exist in a uuid column and receive fresh
--                             uuids — nothing anywhere references them;
--                             invoice_number preserves human identity)
--   invoices."customerId"  -> acct_ar_invoices.source_customer_id (the
--                             original shop/CRM id, preserved verbatim)
--                             AND customer_id = the tenant's
--                             acct_customers row whose
--                             external_customer_id = that id (two
--                             missing acct_customers rows are created in
--                             stage B for shop customers 5b51248b… and
--                             6936ec37…, which held invoices but had no
--                             AR customer record)
--   invoices.number        -> invoice_number
--   invoices."createdAt"   -> created_at (preserved) + invoice_date
--                             (= createdAt::date)
--   invoices."dueDate"     -> due_date (= COALESCE("dueDate",
--                             createdAt::date) — reproduces the aging
--                             ledger exactly)
--   invoices.subtotal/total (TEXT) -> subtotal/total (numeric, lossless)
--   tax_total              -> total - subtotal (0 for all 9 rows)
--   invoices."depositPaid" -> deposit_paid (NEW column — the enterprise
--                             table had no deposit counter; balance is
--                             total - amount_paid - amount_credited
--                             - deposit_paid, counters disjoint)
--   invoices.amount_paid   -> amount_paid; amount_credited = 0
--   invoices.status        -> acct_document_status enum:
--                             OPEN/UNPAID/SENT/VIEWED/OVERDUE -> posted
--                             PAID -> paid; PARTIAL -> partially_paid
--                             VOID -> void; CANCELLED -> cancelled
--                             DRAFT -> draft   (enum has NO 'sent')
--   invoices."sentAt"      -> sent_at;  invoices."paidAt" -> paid_at
--                             (NEW column — enterprise table lacked it)
--   invoices."bookingId"   -> booking_id (NEW column, TEXT — the
--                             storefront `bookings` registry uses text
--                             ids; CRM-appointment linkage keeps using
--                             the existing appointment_id FK column)
--   invoices."stripeInvoiceId" -> external_id (+ source_system='stripe')
--   invoice_items rows     -> acct_ar_invoice_lines (revenue account =
--                             tenant CoA 4100 Service Revenue)
-- ============================================================================

-- ── Stage A: additive columns on the enterprise table ──────────────────
ALTER TABLE public.acct_ar_invoices
  ADD COLUMN IF NOT EXISTS paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS deposit_paid numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS source_customer_id text,
  ADD COLUMN IF NOT EXISTS booking_id text;

-- ── Stage B: acct_customers rows for the two shop customers that hold ──
-- invoices but have no AR customer record (master tenant). Idempotent.
-- NOTE (found during application): the composite FK
-- (tenant_id, ar_account_id) -> acct_chart_of_accounts(tenant_id, id)
-- means the AR account must be the TENANT'S OWN 1200 row
-- (2dae2e76-…, master) — the two pre-existing acct_customers rows
-- reference the template tenant's 1200 row (41a53564-…) and predate /
-- bypass that FK; new rows use the tenant-correct account.
INSERT INTO public.acct_customers
  (tenant_id, customer_number, external_customer_id, legal_name, email,
   currency, payment_terms_days, ar_account_id, tax_exempt, metadata)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd', 'CUST-5B51248B',
       '5b51248b-46ce-4793-9398-a1b00cfc74fa', 'Email Pipeline',
       'test-pipeline@aapawz.com', 'USD', 30,
       '2dae2e76-609a-473d-a091-44bfef28487a', false,
       '{"source":"invoice_consolidation_20261025"}'::jsonb
WHERE NOT EXISTS (
  SELECT 1 FROM public.acct_customers
   WHERE tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'
     AND external_customer_id = '5b51248b-46ce-4793-9398-a1b00cfc74fa');

INSERT INTO public.acct_customers
  (tenant_id, customer_number, external_customer_id, legal_name, email,
   currency, payment_terms_days, ar_account_id, tax_exempt, metadata)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd', 'CUST-6936EC37',
       '6936ec37-befe-4a06-aeac-d683419a53ce', 'TEST GREGGORY',
       'allaboutpawz901@gmail.com', 'USD', 30,
       '2dae2e76-609a-473d-a091-44bfef28487a', false,
       '{"source":"invoice_consolidation_20261025"}'::jsonb
WHERE NOT EXISTS (
  SELECT 1 FROM public.acct_customers
   WHERE tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'
     AND external_customer_id = '6936ec37-befe-4a06-aeac-d683419a53ce');

-- ── Stage C: the 9 invoice rows ────────────────────────────────────────
-- Old slug id -> new uuid (as assigned at application, 2026-10-13;
-- invoice_number is the stable human identity):
--   murfyhm0-w8f2cm (INV-MURFYHM0) -> 03015b66-f1d0-4d34-87e9-292408fbc7b0
--   murh0855-gxj22u (INV-MURH0855) -> 520be8b7-145f-4457-b431-80ac6e06a359
--   murhp18y-kf0bhq (INV-MURHP18Y) -> 092a9acc-fd32-4922-b0f8-adb7ca14e976
--   murhr34o-smgctr (INV-MURHR34O) -> d8572145-f14a-4801-8c4d-f744f79530d3
--   murhucb9-r6sh1q (INV-MURHUCB9) -> 195162a1-cf9a-4020-b216-da4bd5ddc0f8
--   murhyj6q-k9i522 (INV-MURHYJ6Q) -> ac2d52a8-541d-4f66-b965-325904b2b053
--   murhz56m-ies4dd (INV-MURHZ56M) -> 7e4665d3-a254-40ce-9491-c25e10b769e8
-- The two uuid ids (INV-0001 9e45524f…, INV-0002 834e2a21…) are preserved
-- verbatim.
INSERT INTO public.acct_ar_invoices
  (id, tenant_id, entity_id, customer_id, source_customer_id,
   invoice_number, invoice_date, due_date, currency,
   subtotal, tax_total, discount_total, total,
   amount_paid, amount_credited, deposit_paid,
   status, notes, external_id, source_system,
   sent_at, paid_at, booking_id, created_at, updated_at)
SELECT
  CASE WHEN i.id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       THEN i.id::uuid ELSE gen_random_uuid() END,
  i.tenant_id,
  (SELECT e.id FROM public.acct_entities e WHERE e.tenant_id = i.tenant_id LIMIT 1),
  ac.id,
  i."customerId",
  i.number,
  i."createdAt"::date,
  COALESCE(i."dueDate", i."createdAt"::date),
  COALESCE(NULLIF(i.currency, ''), 'USD'),
  i.subtotal::numeric,
  i.total::numeric - i.subtotal::numeric,
  0,
  i.total::numeric,
  COALESCE(i.amount_paid, 0),
  0,
  COALESCE(NULLIF(i."depositPaid", '')::numeric, 0),
  CASE upper(i.status)
    WHEN 'PAID' THEN 'paid'::public.acct_document_status
    WHEN 'PARTIAL' THEN 'partially_paid'::public.acct_document_status
    WHEN 'PARTIALLY_PAID' THEN 'partially_paid'::public.acct_document_status
    WHEN 'VOID' THEN 'void'::public.acct_document_status
    WHEN 'VOIDED' THEN 'void'::public.acct_document_status
    WHEN 'CANCELLED' THEN 'cancelled'::public.acct_document_status
    WHEN 'CANCELED' THEN 'cancelled'::public.acct_document_status
    WHEN 'DRAFT' THEN 'draft'::public.acct_document_status
    ELSE 'posted'::public.acct_document_status
  END,
  i.notes,
  i."stripeInvoiceId",
  CASE WHEN i."stripeInvoiceId" IS NOT NULL THEN 'stripe' END,
  i."sentAt",
  i."paidAt",
  i."bookingId",
  i."createdAt",
  i."updatedAt"
FROM public.invoices i
-- AR customer resolution: exact external-id match first; otherwise the
-- tenant's AR customer sharing the source customer's email (Alice Smith
-- holds THREE CRM records — c4e1dd0d…, c2bd5914…, fb5b700f… — sharing
-- alice.smith.workflow@example.com; all three map to her ONE AR customer,
-- whose external id is fb5b700f…. Each invoice keeps its own source id in
-- source_customer_id, so per-record identity is never lost.)
JOIN LATERAL (
  SELECT ac.id
    FROM public.acct_customers ac
   WHERE ac.tenant_id = i.tenant_id
     AND (ac.external_customer_id = i."customerId"
          OR (ac.email IS NOT NULL AND lower(ac.email) = lower(COALESCE(
                (SELECT c.email FROM public.crm_customers c
                  WHERE c.id::text = i."customerId" AND c.tenant_id = i.tenant_id),
                (SELECT s.email FROM public.customers s
                  WHERE s.id = i."customerId" AND s.tenant_id = i.tenant_id)))))
   ORDER BY (ac.external_customer_id = i."customerId") DESC
   LIMIT 1
) ac ON true
WHERE NOT EXISTS (
  SELECT 1 FROM public.acct_ar_invoices a
   WHERE a.tenant_id = i.tenant_id AND a.invoice_number = i.number);

-- ── Stage C2: the 2 line items (both belong to uuid-id invoices) ──────
INSERT INTO public.acct_ar_invoice_lines
  (invoice_id, line_no, description, quantity, unit_price,
   discount_amount, line_subtotal, tax_amount, revenue_account_id)
SELECT ii."invoiceId"::uuid, 1, ii.description, ii.quantity,
       ii."unitPrice"::numeric, 0, ii."totalPrice"::numeric, 0,
       'f13e14ce-dfcd-4dc6-8d70-89756b3c432d'
FROM public.invoice_items ii
WHERE ii."invoiceId" ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
  AND EXISTS (SELECT 1 FROM public.acct_ar_invoices a WHERE a.id = ii."invoiceId"::uuid)
  AND NOT EXISTS (SELECT 1 FROM public.acct_ar_invoice_lines l
                   WHERE l.invoice_id = ii."invoiceId"::uuid AND l.line_no = 1);

-- ── Stage D: ar_aging view — same output columns, enterprise source ────
-- Legacy semantics preserved: open invoices only, balance bucketed by
-- whole days since the invoice date (the legacy view bucketed by
-- createdAt; migrated rows carry invoice_date = createdAt::date).
DROP VIEW public.ar_aging;
CREATE VIEW public.ar_aging AS
 SELECT i.id AS invoice_id,
    i.source_customer_id AS customer_id,
    c."firstName" AS customer_first_name,
    c."lastName" AS customer_last_name,
    (i.total - i.amount_paid - i.amount_credited - i.deposit_paid) AS balance,
    CASE
      WHEN (CURRENT_DATE - i.invoice_date) <= 30
        THEN (i.total - i.amount_paid - i.amount_credited - i.deposit_paid)
      ELSE (0)::numeric
    END AS current_bucket,
    CASE
      WHEN ((CURRENT_DATE - i.invoice_date) > 30 AND (CURRENT_DATE - i.invoice_date) <= 60)
        THEN (i.total - i.amount_paid - i.amount_credited - i.deposit_paid)
      ELSE (0)::numeric
    END AS bucket_31_60,
    CASE
      WHEN ((CURRENT_DATE - i.invoice_date) > 60 AND (CURRENT_DATE - i.invoice_date) <= 90)
        THEN (i.total - i.amount_paid - i.amount_credited - i.deposit_paid)
      ELSE (0)::numeric
    END AS bucket_61_90,
    CASE
      WHEN (CURRENT_DATE - i.invoice_date) > 90
        THEN (i.total - i.amount_paid - i.amount_credited - i.deposit_paid)
      ELSE (0)::numeric
    END AS bucket_over_90
   FROM public.acct_ar_invoices i
   LEFT JOIN public.customers c ON c.id = i.source_customer_id
  WHERE i.status IN ('posted', 'partially_paid')
    AND (i.total - i.amount_paid - i.amount_credited - i.deposit_paid) > 0;

-- ── Stage E1: take_payment — invoice reads/writes repointed ────────────
-- Only the invoice SELECT/UPDATE change (plus the balance formula gains
-- the credited/deposit counters). The payment_transactions writes and the
-- legacy post_journal GL spine are untouched (pre-existing, out of scope
-- for the consolidation).
CREATE OR REPLACE FUNCTION public.take_payment(p_tenant_id uuid, p_payment_date date, p_customer_id text, p_amount numeric, p_method text, p_deposit_account_id uuid, p_invoice_ids text[] DEFAULT NULL::text[], p_currency text DEFAULT 'USD'::text, p_reference text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_ar_account_id uuid DEFAULT NULL::uuid, p_stripe_txn_id text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'lms', 'public', 'pg_catalog'
AS $function$
declare
  v_pt_id        text;
  v_pt_linked    text;
  v_ar_acct      uuid := p_ar_account_id;
  v_remaining    numeric(18,4) := p_amount;
  v_inv          record;
  v_apply_amount numeric(18,4);
  v_je_id        uuid;
  v_new_paid     numeric(18,4);
  v_inv_id       text;
begin
  if p_amount <= 0 then
    raise exception 'Payment amount must be positive';
  end if;
  if v_ar_acct is null then
    select id into v_ar_acct from chart_of_accounts
    where tenant_id = p_tenant_id and code = '1100' limit 1;
  end if;
  if v_ar_acct is null then
    raise exception 'No Accounts Receivable account found. Provide p_ar_account_id or seed standard chart of accounts.';
  end if;
  insert into payment_transactions (
    tenant_id, customer_id, invoice_id,
    provider, provider_transaction_id, transaction_type, status,
    amount, currency, processed_at, metadata
  ) values (
    p_tenant_id, p_customer_id, null,
    case when p_method = 'stripe' then 'stripe' else 'manual' end,
    coalesce(p_stripe_txn_id, p_reference), 'payment', 'SUCCESS',
    p_amount, p_currency, now(),
    jsonb_build_object('method', p_method, 'reference', p_reference, 'notes', p_notes, 'deposit_account_id', p_deposit_account_id, 'ar_account_id', v_ar_acct)
  )
  returning id into v_pt_id;
  update payment_transactions
     set deposit_account_id = p_deposit_account_id,
         ar_account_id = v_ar_acct
   where id = v_pt_id;
  if p_invoice_ids is not null then
    foreach v_inv_id in array p_invoice_ids loop
      select id::text as id, total, amount_paid, amount_credited, deposit_paid into v_inv
        from acct_ar_invoices
       where v_inv_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
         and id = v_inv_id::uuid and tenant_id = p_tenant_id;
      if not found then continue; end if;
      v_apply_amount := least(v_remaining, (v_inv.total - coalesce(v_inv.amount_paid, 0) - coalesce(v_inv.amount_credited, 0) - coalesce(v_inv.deposit_paid, 0)));
      if v_apply_amount <= 0 then continue; end if;
      v_new_paid := coalesce(v_inv.amount_paid, 0) + v_apply_amount;
      update acct_ar_invoices
         set amount_paid = v_new_paid,
             status = case when v_new_paid + coalesce(amount_credited, 0) + coalesce(deposit_paid, 0) >= total then 'paid'::acct_document_status else 'partially_paid'::acct_document_status end,
             paid_at = case when v_new_paid + coalesce(amount_credited, 0) + coalesce(deposit_paid, 0) >= total then now() else paid_at end,
             updated_at = now()
       where id = v_inv_id::uuid;
      insert into payment_transactions (tenant_id, customer_id, invoice_id, provider, transaction_type, status, amount, currency, processed_at, metadata)
      values (p_tenant_id, p_customer_id, v_inv_id,
              case when p_method = 'stripe' then 'stripe' else 'manual' end,
              'invoice_payment', 'SUCCESS',
              v_apply_amount, p_currency, now(),
              jsonb_build_object('method', p_method, 'reference', p_reference, 'parent_payment_id', v_pt_id))
      returning id into v_pt_linked;
      v_remaining := v_remaining - v_apply_amount;
      exit when v_remaining <= 0;
    end loop;
  end if;
  perform post_journal(
    p_tenant_id  := p_tenant_id,
    p_entry_date := p_payment_date,
    p_memo       := 'Payment received ' || coalesce(p_reference, '(no ref)'),
    p_reference  := p_reference,
    p_source     := 'payment',
    p_source_id  := v_pt_id,
    p_currency   := p_currency,
    p_lines      := jsonb_build_array(
      jsonb_build_object('account_id', p_deposit_account_id, 'debit', p_amount, 'credit', 0,
                         'description', 'Deposit', 'customer_id', p_customer_id),
      jsonb_build_object('account_id', v_ar_acct, 'debit', 0, 'credit', (p_amount - v_remaining),
                         'description', 'Applied to AR', 'customer_id', p_customer_id),
      case when v_remaining > 0 then
        jsonb_build_object('account_id', v_ar_acct, 'debit', 0, 'credit', v_remaining,
                           'description', 'Customer credit / on-account', 'customer_id', p_customer_id)
      else null end
    )
  );
  return v_pt_id::uuid;
end;
$function$;

-- ── Stage E2: generate_customer_statement — invoices subquery repointed ─
-- Customer match: the statement caller passes a source-space customer id;
-- match on source_customer_id, or via the acct customer's external id.
CREATE OR REPLACE FUNCTION public.generate_customer_statement(p_tenant_id uuid, p_customer_id text, p_period_start date, p_period_end date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'lms', 'public', 'pg_catalog'
AS $function$
declare
  v_id           uuid;
  v_opening      numeric(18,4) := 0;
  v_closing      numeric(18,4) := 0;
  v_payload      jsonb;
  v_ar_acct      uuid;
begin
  -- find AR account
  select id into v_ar_acct from chart_of_accounts
   where tenant_id = p_tenant_id and code = '1100' limit 1;

  -- opening balance = sum of AR ledger lines for this customer before period_start
  select coalesce(sum(l.debit - l.credit), 0)
    into v_opening
    from journal_lines l
   where l.tenant_id = p_tenant_id
     and l.customer_id = p_customer_id
     and l.account_id = v_ar_acct
     and exists (select 1 from journal_entries e where e.id = l.journal_id and e.entry_date < p_period_start);

  -- closing balance = same but including the period
  select coalesce(sum(l.debit - l.credit), 0)
    into v_closing
    from journal_lines l
   where l.tenant_id = p_tenant_id
     and l.customer_id = p_customer_id
     and l.account_id = v_ar_acct
     and exists (select 1 from journal_entries e where e.id = l.journal_id and e.entry_date <= p_period_end);

  -- build payload: list of invoices + payments in period
  select jsonb_build_object(
    'invoices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id::text, 'number', i.invoice_number, 'status', i.status::text,
        'total', i.total, 'amount_paid', coalesce(i.amount_paid,0),
        'issue_date', i.invoice_date
      ))
      from acct_ar_invoices i
      where i.tenant_id = p_tenant_id
        and (i.source_customer_id = p_customer_id
             or i.customer_id in (select ac.id from acct_customers ac
                                   where ac.tenant_id = p_tenant_id
                                     and ac.external_customer_id = p_customer_id))
        and i.invoice_date between p_period_start and p_period_end
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'amount', p.amount, 'date', (p.created_at)::date,
        'method', p.metadata->>'method'
      ))
      from payment_transactions p
      where p.tenant_id = p_tenant_id
        and p.customer_id = p_customer_id
        and p.created_at::date between p_period_start and p_period_end
    ), '[]'::jsonb)
  ) into v_payload;

  insert into customer_statements (tenant_id, customer_id, statement_type, period_start, period_end,
                                    opening_balance, closing_balance, payload)
  values (p_tenant_id, p_customer_id, 'ar_aging', p_period_start, p_period_end,
          v_opening, v_closing, v_payload)
  returning id into v_id;

  return v_id;
end;
$function$;

-- ── Stage E3: convert_sales_order_to_invoice — mints enterprise AR ─────
-- The returned id is now the acct_ar_invoices uuid (as text) and lands in
-- sales_orders.converted_invoice_id (text) exactly as before. The AR
-- customer is resolved by external id (= the sales order's customer id)
-- or created; revenue account = the customer's default, else CoA 4000.
CREATE OR REPLACE FUNCTION public.convert_sales_order_to_invoice(p_tenant_id uuid, p_so_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'lms', 'public', 'pg_catalog'
AS $function$
declare
  v_so        sales_orders%rowtype;
  v_inv_id    uuid;
  v_inv_number text;
  v_item      sales_order_items%rowtype;
  v_entity    uuid;
  v_acct_cust uuid;
  v_ar_acct   uuid;
  v_rev_acct  uuid;
  v_line_no   int := 0;
begin
  select * into v_so from sales_orders where id = p_so_id and tenant_id = p_tenant_id;
  if not found then raise exception 'Sales order not found'; end if;
  if v_so.converted_invoice_id is not null then
    return v_so.converted_invoice_id;
  end if;

  select id into v_entity from acct_entities where tenant_id = p_tenant_id limit 1;
  if v_entity is null then
    raise exception 'No accounting entity found for tenant. Seed acct_entities first.';
  end if;

  -- AR account for a newly created AR customer (enterprise CoA 1200)
  select id into v_ar_acct from acct_chart_of_accounts
   where tenant_id = p_tenant_id and code = '1200' limit 1;
  if v_ar_acct is null then
    raise exception 'No Accounts Receivable account found. Seed enterprise chart of accounts.';
  end if;

  -- resolve (or create) the AR customer for the sales order's customer
  select id into v_acct_cust from acct_customers
   where tenant_id = p_tenant_id and external_customer_id = v_so.customer_id::text limit 1;
  if v_acct_cust is null then
    insert into acct_customers (tenant_id, customer_number, external_customer_id,
                                legal_name, currency, ar_account_id)
    values (p_tenant_id,
            'CUST-' || upper(substr(v_so.customer_id::text, 1, 8)),
            v_so.customer_id::text, 'Customer', coalesce(v_so.currency, 'USD'), v_ar_acct)
    returning id into v_acct_cust;
  end if;

  select coalesce(
           (select default_revenue_account_id from acct_customers where id = v_acct_cust),
           (select id from acct_chart_of_accounts where tenant_id = p_tenant_id and code = '4000' limit 1))
    into v_rev_acct;

  -- generate invoice number
  select 'INV-' || to_char(now(), 'YYYY') || '-' || lpad((count(*) + 1)::text, 4, '0')
    into v_inv_number
    from acct_ar_invoices where tenant_id = p_tenant_id;

  insert into acct_ar_invoices (
    tenant_id, entity_id, customer_id, source_customer_id,
    invoice_number, invoice_date, due_date, currency,
    subtotal, tax_total, discount_total, total, amount_paid, status
  ) values (
    p_tenant_id, v_entity, v_acct_cust, v_so.customer_id::text,
    v_inv_number, current_date, current_date + 30, coalesce(v_so.currency, 'USD'),
    v_so.subtotal::numeric, (v_so.total::numeric - v_so.subtotal::numeric), 0,
    v_so.total::numeric, 0, 'posted'
  )
  returning id into v_inv_id;

  -- copy items into enterprise invoice lines
  for v_item in select * from sales_order_items where sales_order_id = p_so_id loop
    v_line_no := v_line_no + 1;
    insert into acct_ar_invoice_lines (invoice_id, line_no, description, quantity, unit_price, discount_amount, line_subtotal, tax_amount, revenue_account_id)
    values (v_inv_id, v_line_no, v_item.description, v_item.quantity::numeric, v_item.unit_price,
            0, (v_item.quantity * v_item.unit_price), 0, v_rev_acct);
  end loop;

  -- mark SO as converted
  update sales_orders
     set converted_invoice_id = v_inv_id::text, status = 'closed', updated_at = now()
   where id = p_so_id;

  return v_inv_id::text;
end;
$function$;

-- ── Stage E4: global_search — invoices branch repointed ────────────────
-- acct_ar_invoices has no search_vector column; the branch builds its
-- tsvector inline from invoice_number/status/total/external_id with the
-- same rank/headline shape. All other branches are byte-identical.
CREATE OR REPLACE FUNCTION public.global_search(search_query text, result_limit integer DEFAULT 50, requested_tenant_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(entity_type text, entity_id text, title text, snippet text, rank real, data jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'lms', 'public', 'pg_catalog'
AS $function$
DECLARE
  q tsquery;
  effective_tenant_id uuid;
BEGIN
  IF search_query IS NULL OR trim(search_query) = '' THEN
    RETURN;
  END IF;

  q := websearch_to_tsquery('english'::regconfig, search_query);

  IF requested_tenant_id IS NOT NULL THEN
    effective_tenant_id := requested_tenant_id;
  ELSIF (SELECT auth.uid()) IS NOT NULL THEN
    SELECT tm.tenant_id INTO effective_tenant_id
    FROM public.tenant_memberships tm
    WHERE tm.user_id = (SELECT auth.uid()) AND tm.active = true
    LIMIT 1;
  END IF;

  RETURN QUERY
  WITH results(entity_type, entity_id, title, snippet, rank, data) AS (
    SELECT 'customers'::text, c.id, concat_ws(' ', c."firstName", c."lastName"),
           ts_headline('english'::regconfig, concat_ws(' ', c."firstName", c."lastName", c.email), q),
           ts_rank(c.search_vector, q),
           jsonb_build_object('id', c.id, 'email', c.email, 'firstName', c."firstName", 'lastName', c."lastName")
    FROM public.customers c
    WHERE c.search_vector @@ q
      AND (effective_tenant_id IS NULL OR c.tenant_id IS NULL OR c.tenant_id = effective_tenant_id)

    UNION ALL
    SELECT 'dogs'::text, d.id, d.name,
           ts_headline('english'::regconfig, concat_ws(' ', d.name, d.breed, d."breedName", d.notes), q),
           ts_rank(d.search_vector, q),
           jsonb_build_object('id', d.id, 'name', d.name, 'breed', d.breed, 'customerId', d."customerId")
    FROM public.dogs d
    WHERE d.search_vector @@ q
      AND (effective_tenant_id IS NULL OR d.tenant_id IS NULL OR d.tenant_id = effective_tenant_id)

    UNION ALL
    SELECT 'staff'::text, s.id, s.name,
           ts_headline('english'::regconfig, concat_ws(' ', s.name, s.role, s.bio), q),
           ts_rank(s.search_vector, q),
           jsonb_build_object('id', s.id, 'name', s.name, 'role', s.role, 'email', s.email)
    FROM public.staff s
    WHERE s.search_vector @@ q
      AND (effective_tenant_id IS NULL OR s.tenant_id IS NULL OR s.tenant_id = effective_tenant_id)

    UNION ALL
    SELECT 'services'::text, s.id, s.title,
           ts_headline('english'::regconfig, concat_ws(' ', s.title, s.description, s.icon), q),
           ts_rank(s.search_vector, q),
           jsonb_build_object('id', s.id, 'title', s.title, 'description', s.description)
    FROM public.services s
    WHERE s.search_vector @@ q
      AND (effective_tenant_id IS NULL OR s.tenant_id IS NULL OR s.tenant_id = effective_tenant_id)

    UNION ALL
    SELECT 'bookings'::text, b.id, concat_ws(' - ', b."ownerName", b."dogName", b.service),
           ts_headline('english'::regconfig, concat_ws(' ', b."ownerName", b."dogName", b.breed, b.service, b.notes, b.email, b.phone), q),
           ts_rank(b.search_vector, q),
           jsonb_build_object('id', b.id, 'ownerName', b."ownerName", 'dogName', b."dogName", 'status', b.status)
    FROM public.bookings b
    WHERE b.search_vector @@ q
      AND (effective_tenant_id IS NULL OR b.tenant_id IS NULL OR b.tenant_id = effective_tenant_id)

    UNION ALL
    SELECT 'orders'::text, o.id, concat_ws(' - ', o.id, o.status),
           ts_headline('english'::regconfig, concat_ws(' ', o.id, o.status, o.email, o.notes, o."shippingAddress", o.tracking_number), q),
           ts_rank(o.search_vector, q),
           jsonb_build_object('id', o.id, 'customerId', o."customerId", 'status', o.status)
    FROM public.orders o
    WHERE o.search_vector @@ q
      AND (effective_tenant_id IS NULL OR o.tenant_id IS NULL OR o.tenant_id = effective_tenant_id)

    UNION ALL
    SELECT 'order_items'::text, oi.id, oi.name,
           ts_headline('english'::regconfig, concat_ws(' ', oi.name, oi."unitPrice"), q),
           ts_rank(oi.search_vector, q),
           jsonb_build_object('id', oi.id, 'orderId', oi."orderId", 'productId', oi."productId", 'name', oi.name)
    FROM public.order_items oi
    WHERE oi.search_vector @@ q
      AND (effective_tenant_id IS NULL OR oi.tenant_id IS NULL OR oi.tenant_id = effective_tenant_id)

    UNION ALL
    SELECT 'inventory_items'::text, i.id, concat_ws(' - ', i.sku, i.name),
           ts_headline('english'::regconfig, concat_ws(' ', i.sku, i.name, i.description, i.category, i.brand, i.supplier, i.location), q),
           ts_rank(i.search_vector, q),
           jsonb_build_object('id', i.id, 'sku', i.sku, 'name', i.name, 'category', i.category)
    FROM public.inventory_items i
    WHERE i.search_vector @@ q
      AND (effective_tenant_id IS NULL OR i.tenant_id IS NULL OR i.tenant_id = effective_tenant_id)

    UNION ALL
    SELECT 'payments'::text, p.id, concat_ws(' - ', p.type, p.status, p.amount),
           ts_headline('english'::regconfig, concat_ws(' ', p.type, p.status, p.amount, p."stripePaymentIntentId"), q),
           ts_rank(p.search_vector, q),
           jsonb_build_object('id', p.id, 'bookingId', p."bookingId", 'customerId', p."customerId", 'status', p.status, 'amount', p.amount)
    FROM public.payments p
    WHERE p.search_vector @@ q
      AND (effective_tenant_id IS NULL OR p.tenant_id IS NULL OR p.tenant_id = effective_tenant_id)

    UNION ALL
    SELECT 'invoices'::text, i.id::text, concat_ws(' - ', i.invoice_number, i.status::text, i.total::text),
           ts_headline('english'::regconfig, concat_ws(' ', i.invoice_number, i.status::text, i.total::text, i.external_id), q),
           ts_rank(to_tsvector('english'::regconfig, concat_ws(' ', i.invoice_number, i.status::text, i.total::text, i.external_id)), q),
           jsonb_build_object('id', i.id::text, 'customerId', coalesce(i.source_customer_id, (select ac.external_customer_id from public.acct_customers ac where ac.id = i.customer_id)), 'number', i.invoice_number, 'status', i.status::text, 'total', i.total::text)
    FROM public.acct_ar_invoices i
    WHERE to_tsvector('english'::regconfig, concat_ws(' ', i.invoice_number, i.status::text, i.total::text, i.external_id)) @@ q
      AND (effective_tenant_id IS NULL OR i.tenant_id = effective_tenant_id)
  )
  SELECT r.entity_type, r.entity_id, r.title, r.snippet, r.rank, r.data
  FROM results r
  ORDER BY r.rank DESC
  LIMIT result_limit;
END;
$function$;
