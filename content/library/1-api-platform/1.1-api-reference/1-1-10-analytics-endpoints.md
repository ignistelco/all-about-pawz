---
number: "1.1.10"
title: "Analytics Endpoints"
slug: "analytics-endpoints"
audience: "developer"
template: "C"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "1-api-platform/1.1-api-reference/1-1-10-analytics-endpoints.md"
---

# Analytics Endpoints

Analytics on this platform comes from two different engines, and they answer different questions. The financial statements are computed from the accounting ledger at query time by four Postgres RPCs — always current, tenant-scoped, no caching in between. Everything else (funnels, no-show rates, revenue breakdowns, accounts-receivable aging, liability snapshots) runs through `POST /api/admin/analytics/actions`, a single dispatcher route that executes real SQL aggregations and audit-logs every invocation. The ledger is populated (`acct_chart_of_accounts`: 28 rows, `acct_journal_entries`: 18 rows live). The seller KPI and metric tables exist in the schema but hold zero rows and have no writer in the repository — marked below.

Access through the developer API is issued by the Company and is limited to manufacturer and supplier accounts, for importing, under the Developer Agreement (§2.7.1). The routes below state their own module permissions as implemented; nothing in this document grants broader access.

## Financial statement RPCs

All four live in `supabase/rpcs/` and read `acct_journal_entries` / `acct_journal_lines` joined to `acct_chart_of_accounts`. They only see **posted** entries (`je.status = 'posted'`); unposted and voided entries never appear in a statement. Every one takes `p_tenant_id` first — there is no cross-tenant statement.

### `rpc_get_profit_and_loss(p_tenant_id uuid, p_start_date date, p_end_date date)`

`supabase/rpcs/01_profit_and_loss.sql`. Income statement for a tenant over a date range. One row per account plus a final row with `account_code = 'TOTAL'` carrying the rolled-up totals. The SQL groups by `account_type` and computes the net from each account's normal balance: revenue accounts (`normal_balance = 'credit'`) net as `SUM(credit) − SUM(debit)`; expense accounts net as `SUM(debit) − SUM(credit)`; anything else nets to zero. Returns `account_code, account_name, account_type, debit, credit, net_amount` (all `numeric`), ordered by account type then code.

```
GET /rest/v1/rpc/rpc_get_profit_and_loss?p_tenant_id=b2a3b20c-9816-5518-92db-f9395c063acd&p_start_date=2026-01-01&p_end_date=2026-10-14
```

All three arguments are required. `STABLE` — safe to call in a read transaction, no side effects.

### `rpc_get_balance_sheet(p_tenant_id uuid, p_as_of_date date)`

`supabase/rpcs/02_balance_sheet.sql`. Assets, Liabilities, Equity as of a single date. Returns `section, account_code, account_name, account_type, debit, credit, balance`. The `section` column is what the interface groups by; do not re-derive sections from `account_type` client-side — the function owns that mapping.

### `rpc_get_trial_balance(p_tenant_id uuid, p_end_date date)`

`supabase/rpcs/03_trial_balance.sql`. Per-account debit and credit totals as of a date plus the balancing check: `total_debit, total_credit, balance` per row. If `SUM(total_debit) ≠ SUM(total_credit)` across the result, the ledger is out of balance — treat that as a data-integrity alarm, not a rounding issue. Money here is `numeric`, never float.

### `rpc_get_general_ledger(p_tenant_id uuid, p_start_date date, p_end_date date)`

`supabase/rpcs/04_general_ledger.sql`. Line-level detail with a per-account running balance. Returns `entry_no, entry_date, posting_date, source, memo, reference, line_no, account_code, account_name, account_type, line_description, debit, credit, running_balance`. This is the audit-grade view: when a profit-and-loss number looks wrong, drill into it here. The date range is inclusive on `entry_date`.

### Posting into the ledger

Statements read posted entries; these RPCs create them. Signatures from `supabase/schema.sql`:

- `acct_post_journal(p_tenant_id, p_book_id, p_period_id, p_entry_date, p_currency, p_lines jsonb, p_source default 'manual', p_source_id, p_reference, p_memo, p_idempotency_key)` → returns the new journal entry UUID. `p_lines` is a JSONB array of `{account_id, debit, credit, description}` shapes; `p_idempotency_key` makes replays safe — pass a stable key, not a random one, or the deduplication cannot help.
- `acct_reverse_journal(p_journal_id, p_reversal_date, p_memo)` → returns the reversal entry UUID. Corrections are reversals, never edits — the statements only aggregate `status = 'posted'`, and a reversal keeps the audit trail intact.
- `acct_validate_journal_entry(p_journal_id)` → void; raises on an unbalanced or invalid entry. Validate before posting.
- `post_journal(p_tenant_id, p_entry_date, p_lines jsonb, p_memo, p_reference, p_source default 'manual', p_source_id, p_currency default 'USD')` → the simpler posting entry point.

## The analytics actions dispatcher

`POST /api/admin/analytics/actions` (`src/app/api/admin/analytics/actions/route.ts`) is one route with a switch statement — not a REST resource per report. Body: `{ "action": "<name>", ...payload }` (the route also accepts the payload spread at top level, deleting `action` from it). The gate is `requireModuleApi("reports", "write")` — reading a report requires *write* on the reports module, because every invocation is audit-logged via `auditAction()` ("who asked for the no-show report on what date range"). Tenant comes from `resolveTenantId(req)`.

Action names have aliases: a leading palette prefix like `analytics_view_` is stripped (`analytics_view_bookings_funnel` → `view_bookings_funnel` → `bookings_funnel` → `funnel` all resolve), and the palette alias `rpt-revenue` maps to `daily_revenue`. The file's own header comment claims only three actions are supported — it is outdated. The switch actually implements:

| Action family | What it aggregates |
|---|---|
| `bookings_funnel` | `crm_funnel_events` by `event_type` over a date range (CHECK-constrained to `website_visit \| account_created \| intake_started \| intake_completed \| …`) |
| `no_show_rate` | No-show rate over a date range |
| `rebook_rate` | Repeat-booking rate within 30 days |
| `daily_revenue` | Daily revenue summary |
| `service_revenue` | Revenue by service |
| `product_sales` | Product sales report |
| `multi_location_revenue` | Revenue across locations |
| `groomer_performance` | Per-groomer performance |
| `commission` / `commissions` | Commission calculations |
| `customer_acquisition` | Acquisition cohorts |
| `ar_aging` | Accounts-receivable aging buckets |
| `gift_card_liability`, `store_credit_liability`, `deposit_liability` | Outstanding liability snapshots |
| `full_client_database` | Full client export |
| `customer_metrics` | Customer aggregates |
| `appointment_report` | Appointment detail |

These are SELECT-only aggregations against the live database — no placeholder results and no log-only fallbacks, per the route's own header. Malformed JSON bodies get 400 `"Invalid request body: …"`; an unknown action falls through the switch (check the route for the current default behavior before relying on it). Pass date ranges in the payload; the handlers build them into the SQL directly.

## Customer statements

`src/app/api/admin/accounting/statements/route.ts` is a different surface from the financial-statement RPCs: it generates **customer-facing** statements from accounts-receivable data.

- `GET /api/admin/accounting/statements` — lists `acct_customer_statements`, gated on `("accounting", "read")`, with the standard admin list params (search over `statement_number`/`status`, limit/offset/filters/order) via `adminList`.
- `POST /api/admin/accounting/statements` — generates a statement for a period from live invoices and payments. Body: `{ customer_id, period_start, period_end }` (all required; 400 if any is missing, 400 if `period_end < period_start`). Gated on `("accounting", "write")`. The customer match is source-space aware: it matches `source_customer_id` directly or resolves through `acct_customers.external_customer_id`. Charges are `SUM(total)` from `acct_ar_invoices` in the period excluding `status = 'void'`; payments are netted from the payments tables. The generated statement is persisted to `acct_customer_statements`.

## Read surfaces

**`commerce_sales_dashboard`** (view, 9 columns verified in the live OpenAPI schema description): `tenant_id, sale_date, transaction_count, subtotal, discounts, tax, gross_sales, refunds, net_sales` — daily grain, read-only. `GET /rest/v1/commerce_sales_dashboard?tenant_id=eq.<uuid>&sale_date=gte.2026-10-01&order=sale_date.desc`.

**`analytics_events`** (8 columns): `id, created_at, event_name, event_data (jsonb), page_path, session_id, value (numeric), currency`. A firehose, not a dashboard — query by `event_name` and time range, aggregate client-side or in a warehouse. No retention guarantee is documented; downsample to aggregates for anything older than 90 days.

## Seller analytics — schema present, unpopulated

The seller analytics tables exist with verified shapes — `seller_kpi_snapshots` (`seller_id, kpi_key, value, snapshot_date`; definitions in `seller_kpi_definitions`), `seller_metric_facts` (`seller_id, metric_key, value, dimension, measured_at`), `seller_insights` (`insight_type, title, body, severity, status, data`), `seller_statements` (`period_start, period_end, gross, fees, net, statement_url, status`), `marketplace_revenue` (`stream_type, source_type, gross_amount, rate_bps, amount, status`, period dates, `journal_entry_id`), `seller_report_definitions` / `seller_report_runs` (`status, result_url, error_message, started_at, finished_at`). As of 2026-10-14, `seller_kpi_snapshots`, `seller_metric_facts`, and `seller_report_runs` all returned **zero rows**, and no writer for the KPI and metric tables was found anywhere in `src/` or `supabase/` — no scheduled job, no route, no function. Treat them as provisioned schema awaiting the KPI refresh job, not as a live feed. The financial-statement RPCs and the actions dispatcher are where real numbers live today.

## Rules

1. Financial statements are computed from posted ledger entries at query time — always current as of the requested dates. There is no cache to invalidate and none to trust.
2. KPI snapshots, when they exist, are point-in-time — never interpolate between `snapshot_date`s as if they were continuous.
3. Corrections to the ledger are reversals via `acct_reverse_journal`, never edits. A statement that changes for a closed period means someone posted into it, and the general ledger shows who.
4. Every analytics-actions invocation is audit-logged with the actor and IP address — these are not anonymous reads.
