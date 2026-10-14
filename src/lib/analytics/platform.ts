// ---------------------------------------------------------------------------
// analytics/platform.ts — Admin tree §I ANALYTICS completion: the platform /
// seller / customer metric computations + the seller KPI machinery (the A4
// follow-on the Connect build named: "the tier is an ADMIN-ASSIGNED RECORD
// until the A4 KPI machinery computes one" — src/lib/sellers/payout-delay.ts).
//
// FIRSTHAND CENSUS (2026-10-14, foreground information_schema / pg_constraint
// / pg_class + live counts + firsthand code reads):
//
//   §I leaves (admin-portal-tree.md, quoted): I1 Platform Metrics {GMV,
//   Orders, Returns, Refunds, Revenue} · I2 Seller Analytics {Seller KPIs,
//   Category performance, Listing quality, Search performance} · I3
//   Customer Analytics {Cohorts, Lifetime value, Churn, Search behavior} ·
//   I4 NL→SQL Explorer {Query builder, Saved queries, Scheduled exports,
//   Data governance}. Data graph contracts: I1 writes `kpi_definitions`,
//   `metric_facts` (read by Seller + Customer + Employee, "each sees scoped
//   metrics") · I2 writes `seller_metrics` (Seller sees own) · I3 writes
//   `customer_metrics` (Customer sees own) · A4 Performance writes
//   `kpi_snapshots` (Seller sees own KPIs).
//
//   THE DESIGNED STORES AS THEY ACTUALLY EXIST: the graph's platform-shaped
//   names were built seller-prefixed — public.seller_kpi_definitions,
//   seller_kpi_snapshots, seller_metric_definitions, seller_metric_facts,
//   seller_insights (ALL 0 rows, PK-only constraints, ZERO code references
//   anywhere on this lineage beyond comments naming their emptiness).
//   seller_kpi_snapshots.value/snapshot_date + seller_metric_facts.value/
//   dimension/measured_at are the A4/I2 record shapes. There is NO platform
//   (seller-less) facts store: seller_metric_facts.seller_id is NOT NULL,
//   so platform metrics are COMPUTED AT READ (the pattern the existing
//   /api/admin/reports route already runs for revenue) and never written
//   into a seller-keyed store under a fake seller.
//
//   WHAT /admin/analytics COMPUTED BEFORE THIS BITE: the Master Tree B.9
//   salon base only (AnalyticsView → /api/admin/analytics/actions, gate
//   reports/write — bookings funnel, no-show, rebook, revenue, groomer,
//   acquisition, liabilities). §I's four sections had NO admin surface.
//
//   SOURCE POPULATIONS (live, master tenant): commerce_orders 12 (ALL
//   payment_status 'unpaid'; total_amount is TEXT carrying "$34.00"-shaped
//   values — parsed by stripping non-numerics, never cast raw) ·
//   commerce_payments 34 (succeeded 25 @ 1541.09 · refunded 1 @ 25.00 ·
//   pending 7 @ 175.00 · cancelled 1 @ 58.07) · commerce_refunds 2
//   (completed @ 72.11) · customer_return_requests 0 ·
//   erp_return_authorizations 1 · sellers 1 · seller_listings 0 ·
//   seller_disputes 0 · seller_violations 0 · seller_refunds 0 · reviews 17
//   (product-keyed) · crm_customers 23 · crm_appointments 22 (14 distinct
//   customers) · analytics_events 88 (GA-shaped event names; ZERO search
//   events) · seller_capabilities 0 (pro_tier is the tier record the payout
//   -delay derivation reads — this module never writes it: no delivered
//   text makes a computed KPI assign a tier, so tiers stay admin-assigned
//   records exactly as the Connect build left them).
//
//   SELLER ATTRIBUTION — THE BOUNDARY THAT GOVERNS I2: commerce_orders and
//   commerce_order_items carry NO seller_id (§C's named finding). The
//   designed attribution bridge DOES exist — public.seller_orders
//   (seller_id, order_id, total, is_late) with seller_order_lines /
//   seller_order_events — but it holds 0 rows and has NO writer anywhere
//   (the same unpopulated-bridge family as §C's erp_orders mirror), and
//   no seller shipment store exists (pg_class: no seller_shipments in any
//   schema; seller_shipping_labels / seller_wfs_inbound_shipments are
//   label/inbound stores, also 0 rows). The tree-named rate KPIs
//   (return_rate, inr_rate, late_shipment_rate) therefore have no
//   attributable denominator TODAY and are DEFINED (configuration,
//   formula recorded) but NEVER COMPUTED — a 0/0 written as 0 would be a
//   fabricated rate; they become computable the day the seller_orders
//   bridge is populated. Count facts whose populations are real
//   (listings, disputes, violations, seller refunds, attributable
//   negative reviews) ARE computed and recorded; a count of 0 over a
//   real population is a true fact, stated as such.
// ---------------------------------------------------------------------------

type PgClientLike = {
  query: (
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: Record<string, unknown>[] }>;
};

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "0"));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const int = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseInt(String(v ?? "0"), 10);
  return Number.isFinite(n) ? n : 0;
};

// Order totals are TEXT with currency formatting ("$34.00"). The parse is
// the same strip-non-numerics reading the §I census verified against all
// 12 live rows (sum 814.27, matching a hand parse).
export const ORDER_TOTAL_SQL = `NULLIF(regexp_replace(coalesce(total_amount, ''), '[^0-9.]', '', 'g'), '')::numeric`;

// ── Definitions (CONFIGURATION — seeded from Sunny's text, labeled) ──────
// KPI names are the original feature tree's seller performance pages
// (/seller/performance: return-rate · inr-rate · negative-feedback ·
// late-shipment) + the catalog quality leaf (kpi_snapshots
// (listing_quality)). Targets/thresholds: NO delivered text names a
// number for any of them, so both stay NULL — never invented.
export const KPI_DEFINITIONS: { key: string; name: string; unit: string }[] = [
  { key: "listing_quality", name: "Listing quality", unit: "score" },
  { key: "return_rate", name: "Return rate", unit: "%" },
  { key: "inr_rate", name: "Item-not-received rate", unit: "%" },
  { key: "negative_feedback", name: "Negative feedback", unit: "count" },
  { key: "late_shipment_rate", name: "Late shipment rate", unit: "%" },
];

// Metric definitions carry the PLAIN READING of each metric as its
// formula text — recorded on the row, shown on the face. Rates whose
// sources cannot be attributed say so in their formula and are never
// computed (see the header's attribution boundary).
export const METRIC_DEFINITIONS: { key: string; name: string; formula: string; unit: string; computable: boolean }[] = [
  { key: "listings_count", name: "Listings", formula: "Count of the seller's rows in seller_listings.", unit: "count", computable: true },
  { key: "listings_approved_count", name: "Approved listings", formula: "Count of the seller's listings with status 'approved'.", unit: "count", computable: true },
  { key: "listings_suppressed_count", name: "Suppressed listings", formula: "Count of the seller's listings carrying a suppression_reason.", unit: "count", computable: true },
  { key: "disputes_count", name: "Disputes", formula: "Count of the seller's rows in seller_disputes.", unit: "count", computable: true },
  { key: "violations_count", name: "Policy violations", formula: "Count of the seller's rows in seller_violations.", unit: "count", computable: true },
  { key: "refunds_issued_count", name: "Refunds issued", formula: "Count of the seller's seller_refunds with status 'completed'.", unit: "count", computable: true },
  { key: "refunds_issued_amount", name: "Refunds issued (amount)", formula: "Sum of amount over the seller's seller_refunds with status 'completed'.", unit: "USD", computable: true },
  { key: "negative_feedback_count", name: "Negative feedback", formula: "Count of reviews with rating 1–2 on products the seller lists (reviews joined through seller_listings.product_id).", unit: "count", computable: true },
  { key: "return_rate", name: "Return rate", formula: "Seller-attributed return requests ÷ seller-attributed orders. NOT COMPUTED: the designed attribution store (seller_orders) holds 0 rows and has no writer, and the commerce spine carries no seller attribution — no honest denominator exists.", unit: "%", computable: false },
  { key: "inr_rate", name: "Item-not-received rate", formula: "Item-not-received disputes ÷ seller-attributed orders. NOT COMPUTED: the designed attribution store (seller_orders) holds 0 rows and has no writer.", unit: "%", computable: false },
  { key: "late_shipment_rate", name: "Late shipment rate", formula: "Seller orders marked late (seller_orders.is_late) ÷ seller orders. NOT COMPUTED: seller_orders holds 0 rows and has no writer.", unit: "%", computable: false },
];

/** Idempotent seed of the definition configuration for one tenant.
 *  The stores carry PK-only constraints (no unique on (tenant, key)), so
 *  idempotency is check-then-insert per key. Returns what was seeded. */
export async function ensureAnalyticsDefinitions(
  client: PgClientLike,
  tenantId: string,
): Promise<{ kpiSeeded: string[]; metricSeeded: string[] }> {
  const kpiSeeded: string[] = [];
  const metricSeeded: string[] = [];
  const { rows: existingKpi } = await client.query(
    `SELECT key FROM public.seller_kpi_definitions WHERE tenant_id = $1::uuid`,
    [tenantId],
  );
  const haveKpi = new Set(existingKpi.map((r) => String(r.key)));
  for (const d of KPI_DEFINITIONS) {
    if (haveKpi.has(d.key)) continue;
    await client.query(
      `INSERT INTO public.seller_kpi_definitions (tenant_id, key, name, unit) VALUES ($1::uuid, $2, $3, $4)`,
      [tenantId, d.key, d.name, d.unit],
    );
    kpiSeeded.push(d.key);
  }
  const { rows: existingMetric } = await client.query(
    `SELECT key FROM public.seller_metric_definitions WHERE tenant_id = $1::uuid`,
    [tenantId],
  );
  const haveMetric = new Set(existingMetric.map((r) => String(r.key)));
  for (const d of METRIC_DEFINITIONS) {
    if (haveMetric.has(d.key)) continue;
    await client.query(
      `INSERT INTO public.seller_metric_definitions (tenant_id, key, name, formula, unit) VALUES ($1::uuid, $2, $3, $4, $5)`,
      [tenantId, d.key, d.name, d.formula, d.unit],
    );
    metricSeeded.push(d.key);
  }
  return { kpiSeeded, metricSeeded };
}

// ── The KPI writer ────────────────────────────────────────────────────────
// Computes the computable metric facts + the listing_quality KPI snapshot
// for every seller in the tenant, from real rows, at run time.
// IDEMPOTENCY: a same-day rerun REPLACES that day's facts (delete by
// tenant+seller+metric_key+measured day, then insert) and that date's
// snapshots — a second run leaves the fact/snapshot counts unchanged.
export async function computeSellerMetrics(
  client: PgClientLike,
  tenantId: string,
): Promise<{
  sellersComputed: number;
  factsWritten: number;
  snapshotsWritten: number;
  perSeller: Record<string, Record<string, number>>;
}> {
  const { rows: sellers } = await client.query(
    `SELECT id::text AS id FROM public.sellers WHERE tenant_id = $1::uuid ORDER BY created_at`,
    [tenantId],
  );
  let factsWritten = 0;
  let snapshotsWritten = 0;
  const perSeller: Record<string, Record<string, number>> = {};

  for (const s of sellers) {
    const sellerId = String(s.id);
    const { rows } = await client.query(
      `SELECT
         (SELECT count(*)::int FROM public.seller_listings WHERE tenant_id = $1::uuid AND seller_id = $2::uuid) AS listings_count,
         (SELECT count(*)::int FROM public.seller_listings WHERE tenant_id = $1::uuid AND seller_id = $2::uuid AND status = 'approved') AS listings_approved_count,
         (SELECT count(*)::int FROM public.seller_listings WHERE tenant_id = $1::uuid AND seller_id = $2::uuid AND suppression_reason IS NOT NULL) AS listings_suppressed_count,
         (SELECT count(*)::int FROM public.seller_disputes WHERE tenant_id = $1::uuid AND seller_id = $2::uuid) AS disputes_count,
         (SELECT count(*)::int FROM public.seller_violations WHERE tenant_id = $1::uuid AND seller_id = $2::uuid) AS violations_count,
         (SELECT count(*)::int FROM public.seller_refunds WHERE tenant_id = $1::uuid AND seller_id = $2::uuid AND status = 'completed') AS refunds_issued_count,
         (SELECT coalesce(sum(amount), 0)::numeric FROM public.seller_refunds WHERE tenant_id = $1::uuid AND seller_id = $2::uuid AND status = 'completed') AS refunds_issued_amount,
         (SELECT count(*)::int FROM public.reviews r JOIN public.seller_listings l
             ON l.product_id = r.product_id AND l.tenant_id = r.tenant_id
            WHERE l.tenant_id = $1::uuid AND l.seller_id = $2::uuid AND r.rating <= 2) AS negative_feedback_count,
         (SELECT avg(health_score)::numeric FROM public.seller_listings
            WHERE tenant_id = $1::uuid AND seller_id = $2::uuid AND health_score IS NOT NULL) AS listing_quality_avg,
         (SELECT count(*)::int FROM public.seller_listings
            WHERE tenant_id = $1::uuid AND seller_id = $2::uuid AND health_score IS NOT NULL) AS listing_quality_n`,
      [tenantId, sellerId],
    );
    const r = rows[0] ?? {};
    const values: Record<string, number> = {};
    for (const d of METRIC_DEFINITIONS) {
      if (!d.computable) continue;
      values[d.key] = num(r[d.key]);
    }
    perSeller[sellerId] = values;

    for (const [key, value] of Object.entries(values)) {
      // K2 manual-override facts (dimension.source = 'manual_override',
      // written by src/lib/admin/manual-overrides.ts) are GOVERNED records:
      // a recompute never deletes them. The computed fact lands underneath
      // and the I2 reader serves the manual fact preferentially.
      await client.query(
        `DELETE FROM public.seller_metric_facts
          WHERE tenant_id = $1::uuid AND seller_id = $2::uuid AND metric_key = $3
            AND measured_at::date = CURRENT_DATE
            AND coalesce(dimension->>'source', '') <> 'manual_override'`,
        [tenantId, sellerId, key],
      );
      await client.query(
        `INSERT INTO public.seller_metric_facts (tenant_id, seller_id, metric_key, value, dimension)
         VALUES ($1::uuid, $2::uuid, $3, $4, '{}'::jsonb)`,
        [tenantId, sellerId, key, value],
      );
      factsWritten += 1;
    }

    // listing_quality KPI snapshot — written ONLY when a recorded
    // health_score population exists (the snapshot is the mean of the
    // listings' recorded health scores, the store's own quality field).
    // No recorded scores → no snapshot: absent, never a fabricated 0.
    if (int(r.listing_quality_n) > 0) {
      await client.query(
        `DELETE FROM public.seller_kpi_snapshots
          WHERE tenant_id = $1::uuid AND seller_id = $2::uuid AND kpi_key = 'listing_quality'
            AND snapshot_date = CURRENT_DATE`,
        [tenantId, sellerId],
      );
      await client.query(
        `INSERT INTO public.seller_kpi_snapshots (tenant_id, seller_id, kpi_key, value, snapshot_date)
         VALUES ($1::uuid, $2::uuid, 'listing_quality', $3, CURRENT_DATE)`,
        [tenantId, sellerId, num(r.listing_quality_avg)],
      );
      snapshotsWritten += 1;
      perSeller[sellerId].listing_quality = num(r.listing_quality_avg);
    }
  }
  return { sellersComputed: sellers.length, factsWritten, snapshotsWritten, perSeller };
}

// ── I1 · Platform Metrics (computed at read, derivations labeled) ────────
export async function platformMetrics(client: PgClientLike, tenantId: string) {
  const { rows } = await client.query(
    `SELECT
       (SELECT coalesce(sum(${ORDER_TOTAL_SQL}), 0)::numeric FROM public.commerce_orders
          WHERE tenant_id = $1::uuid AND status <> 'cancelled') AS gmv_all,
       (SELECT coalesce(sum(${ORDER_TOTAL_SQL}), 0)::numeric FROM public.commerce_orders
          WHERE tenant_id = $1::uuid AND status <> 'cancelled' AND created_at >= now() - interval '30 days') AS gmv_30d,
       (SELECT count(*)::int FROM public.commerce_orders WHERE tenant_id = $1::uuid) AS orders_all,
       (SELECT count(*)::int FROM public.commerce_orders WHERE tenant_id = $1::uuid AND created_at >= now() - interval '30 days') AS orders_30d,
       (SELECT coalesce(sum(amount), 0)::numeric FROM public.commerce_payments
          WHERE tenant_id = $1::uuid AND status IN ('succeeded', 'captured')) AS revenue_all,
       (SELECT count(*)::int FROM public.commerce_payments
          WHERE tenant_id = $1::uuid AND status IN ('succeeded', 'captured')) AS revenue_count,
       (SELECT coalesce(sum(amount), 0)::numeric FROM public.commerce_payments
          WHERE tenant_id = $1::uuid AND status IN ('succeeded', 'captured') AND created_at >= now() - interval '30 days') AS revenue_30d,
       (SELECT coalesce(sum(amount), 0)::numeric FROM public.commerce_payments
          WHERE tenant_id = $1::uuid AND status = 'refunded') AS refunds_payments_amount,
       (SELECT count(*)::int FROM public.commerce_payments
          WHERE tenant_id = $1::uuid AND status = 'refunded') AS refunds_payments_count,
       (SELECT coalesce(sum(amount), 0)::numeric FROM public.commerce_refunds
          WHERE tenant_id = $1::uuid AND status = 'completed') AS refunds_records_amount,
       (SELECT count(*)::int FROM public.commerce_refunds
          WHERE tenant_id = $1::uuid AND status = 'completed') AS refunds_records_count,
       (SELECT count(*)::int FROM public.commerce_refunds WHERE tenant_id = $1::uuid) AS refunds_records_all,
       (SELECT count(*)::int FROM public.customer_return_requests WHERE tenant_id = $1::uuid) AS returns_customer,
       (SELECT count(*)::int FROM public.customer_return_requests WHERE tenant_id IS NULL) AS returns_customer_untenanted,
       (SELECT count(*)::int FROM public.erp_return_authorizations WHERE tenant_id = $1::uuid) AS returns_rma,
       (SELECT count(*)::int FROM public.seller_return_requests WHERE tenant_id = $1::uuid) AS returns_seller`,
    [tenantId],
  );
  const t = rows[0] ?? {};
  const { rows: byStatus } = await client.query(
    `SELECT status, count(*)::int AS n FROM public.commerce_orders WHERE tenant_id = $1::uuid GROUP BY 1 ORDER BY 1`,
    [tenantId],
  );
  return {
    gmv: {
      allTime: num(t.gmv_all),
      last30d: num(t.gmv_30d),
      derivation: "Sum of commerce_orders totals (text totals parsed) over non-cancelled orders. All 12 live orders are payment_status 'unpaid' — this is order value placed, not cash collected.",
    },
    orders: {
      allTime: int(t.orders_all),
      last30d: int(t.orders_30d),
      byStatus: byStatus.map((r) => ({ status: String(r.status), count: int(r.n) })),
      derivation: "Count of commerce_orders rows for the tenant.",
    },
    returns: {
      total: int(t.returns_customer) + int(t.returns_rma) + int(t.returns_seller),
      customerRequests: int(t.returns_customer),
      customerRequestsUntenanted: int(t.returns_customer_untenanted),
      rmaAuthorizations: int(t.returns_rma),
      sellerRequests: int(t.returns_seller),
      derivation: "Recorded return records across the three designed stores (customer_return_requests + erp_return_authorizations + seller_return_requests), each named; untenanted customer filings (tenant_id NULL, as the store allows) are counted separately, never folded in silently.",
    },
    refunds: {
      recordsCompletedAmount: num(t.refunds_records_amount),
      recordsCompletedCount: int(t.refunds_records_count),
      recordsAllCount: int(t.refunds_records_all),
      paymentsRefundedAmount: num(t.refunds_payments_amount),
      paymentsRefundedCount: int(t.refunds_payments_count),
      derivation: "Two recording legs, shown separately and never summed: commerce_refunds records (the refund register) and commerce_payments rows in 'refunded' status (the payment spine's own mark).",
    },
    revenue: {
      allTime: num(t.revenue_all),
      last30d: num(t.revenue_30d),
      paymentCount: int(t.revenue_count),
      derivation: "Sum of commerce_payments in 'succeeded'/'captured' status — the same reading /api/admin/reports has always run.",
    },
  };
}

// ── I3 · Customer Analytics (computed at read, derivations labeled) ──────
export async function customerAnalytics(client: PgClientLike, tenantId: string) {
  const { rows: cohorts } = await client.query(
    `SELECT to_char(date_trunc('month', c.created_at), 'YYYY-MM') AS cohort,
            count(*)::int AS customers,
            count(*) FILTER (WHERE a.customer_id IS NOT NULL)::int AS with_appointments,
            count(*) FILTER (WHERE o.customer_id IS NOT NULL)::int AS with_orders
       FROM public.crm_customers c
       LEFT JOIN (SELECT DISTINCT customer_id FROM public.crm_appointments WHERE tenant_id = $1::uuid) a
         ON a.customer_id = c.id
       LEFT JOIN (SELECT DISTINCT customer_id::uuid AS customer_id FROM public.commerce_orders
                   WHERE tenant_id = $1::uuid AND customer_id ~ '^[0-9a-fA-F-]{36}$') o
         ON o.customer_id = c.id
      WHERE c.tenant_id = $1::uuid
      GROUP BY 1 ORDER BY 1`,
    [tenantId],
  );
  const { rows: ltvRows } = await client.query(
    `SELECT count(*)::int AS customers,
            coalesce(sum(lifetime_value), 0)::numeric AS recorded_ltv_sum,
            coalesce(avg(lifetime_value), 0)::numeric AS recorded_ltv_avg,
            count(*) FILTER (WHERE coalesce(lifetime_value, 0) > 0)::int AS recorded_ltv_positive
       FROM public.crm_customers WHERE tenant_id = $1::uuid`,
    [tenantId],
  );
  // Computed LTV leg: spend on orders whose customer_id links to a CRM
  // customer (3 of 12 live orders carry such a link — stated on the face).
  const { rows: computed } = await client.query(
    `SELECT c.id::text AS customer_id,
            trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')) AS name,
            count(o.id)::int AS orders,
            coalesce(sum(${ORDER_TOTAL_SQL.replaceAll("total_amount", "o.total_amount")}), 0)::numeric AS spend
       FROM public.crm_customers c
       JOIN public.commerce_orders o
         ON o.tenant_id = $1::uuid AND o.customer_id ~ '^[0-9a-fA-F-]{36}$' AND o.customer_id::uuid = c.id
      WHERE c.tenant_id = $1::uuid
      GROUP BY 1, 2 ORDER BY spend DESC LIMIT 25`,
    [tenantId],
  );
  const { rows: linkRows } = await client.query(
    `SELECT count(*)::int AS orders_total,
            count(*) FILTER (WHERE customer_id ~ '^[0-9a-fA-F-]{36}$'
              AND customer_id::uuid IN (SELECT id FROM public.crm_customers WHERE tenant_id = $1::uuid))::int AS orders_linked
       FROM public.commerce_orders WHERE tenant_id = $1::uuid`,
    [tenantId],
  );
  // Churn — the plain reading of the name, derivation labeled on the
  // face: a customer counts as churned when they HAVE recorded activity
  // (an appointment or a linked order) but none in the last 90 days.
  // last_activity_at / lifetime_value on crm_customers are recorded by
  // the CRM metrics machinery but hold no values in substance today
  // (last_activity_at is NULL on all 23; recorded LTV sums to 0.00), so
  // activity is derived from the underlying records, never from the
  // empty recorded fields.
  const { rows: churnRows } = await client.query(
    `WITH activity AS (
       SELECT c.id,
              GREATEST(
                (SELECT max(a.starts_at) FROM public.crm_appointments a
                  WHERE a.tenant_id = $1::uuid AND a.customer_id = c.id),
                (SELECT max(o.created_at) FROM public.commerce_orders o
                  WHERE o.tenant_id = $1::uuid AND o.customer_id ~ '^[0-9a-fA-F-]{36}$'
                    AND o.customer_id::uuid = c.id)
              ) AS last_activity
         FROM public.crm_customers c WHERE c.tenant_id = $1::uuid
     )
     SELECT count(*)::int AS customers,
            count(*) FILTER (WHERE last_activity IS NOT NULL)::int AS ever_active,
            count(*) FILTER (WHERE last_activity IS NULL)::int AS never_active,
            count(*) FILTER (WHERE last_activity < now() - interval '90 days')::int AS churned_90d,
            count(*) FILTER (WHERE last_activity >= now() - interval '90 days')::int AS active_90d
       FROM activity`,
    [tenantId],
  );
  const ltv = ltvRows[0] ?? {};
  const churn = churnRows[0] ?? {};
  const link = linkRows[0] ?? {};
  return {
    cohorts: cohorts.map((r) => ({
      cohort: String(r.cohort),
      customers: int(r.customers),
      withAppointments: int(r.with_appointments),
      withOrders: int(r.with_orders),
    })),
    cohortDerivation: "Cohort = the calendar month of the customer's crm_customers.created_at. Activity flags ride real records: crm_appointments.customer_id and commerce_orders whose customer_id links to the CRM record.",
    lifetimeValue: {
      recordedSum: num(ltv.recorded_ltv_sum),
      recordedAvg: num(ltv.recorded_ltv_avg),
      recordedPositiveCustomers: int(ltv.recorded_ltv_positive),
      customers: int(ltv.customers),
      computedFromLinkedOrders: computed.map((r) => ({
        customerId: String(r.customer_id),
        name: String(r.name || ""),
        orders: int(r.orders),
        spend: num(r.spend),
      })),
      ordersLinked: int(link.orders_linked),
      ordersTotal: int(link.orders_total),
      derivation: "Two legs, never blended: RECORDED lifetime_value on crm_customers (maintained by the CRM customer-metrics machinery — today it sums to 0.00 across all 23 customers, i.e. recorded but unpopulated in substance) and COMPUTED spend over commerce_orders whose customer_id links to a CRM customer (only a minority of orders carry the link — the counts are stated).",
    },
    churn: {
      customers: int(churn.customers),
      everActive: int(churn.ever_active),
      neverActive: int(churn.never_active),
      activeLast90d: int(churn.active_90d),
      churned90d: int(churn.churned_90d),
      derivation: "Last activity = the later of the customer's most recent crm_appointments.starts_at and most recent linked commerce_orders.created_at. Churned = has activity, but none in the last 90 days. Customers with no recorded activity at all are counted separately as never-active, never silently folded into churn.",
    },
    searchBehavior: {
      recorded: false,
      derivation: "Not recorded anywhere in the platform's data: analytics_events (88 rows) carries booking / commerce event names and zero search events, and no search-query store exists in any schema. Shop search runs on Algolia (external); its query analytics are not in this database. The leaf is served as this stated absence — never as invented numbers.",
    },
  };
}

// ── I4 · Explorer governance ──────────────────────────────────────────────
// The governed reporting set the query builder offers. Credential and
// secret stores are excluded ENTIRELY (named in the governance panel):
// tenant_stripe_accounts, franchise_email_settings. The explorer itself
// runs under a read-only transaction with a statement timeout and a row
// cap (enforced in the route), and every run is audit-logged.
export const BUILDER_TABLES = [
  "commerce_orders",
  "commerce_order_items",
  "commerce_payments",
  "commerce_refunds",
  "customer_return_requests",
  "erp_return_authorizations",
  "seller_listings",
  "sellers",
  "seller_disputes",
  "seller_refunds",
  "seller_violations",
  "seller_kpi_snapshots",
  "seller_metric_facts",
  "crm_customers",
  "crm_appointments",
  "acct_ar_invoices",
  "acct_journal_entries",
  "reviews",
  "analytics_events",
] as const;

export const EXPLORER_ROW_CAP = 500;
export const EXPLORER_TIMEOUT_MS = 5000;

const FORBIDDEN = /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|execute|call|do|merge|replace|vacuum|analyze|reindex|comment|lock|set|reset|begin|commit|rollback|savepoint|prepare|listen|notify|unlisten|discard|load|import|security|definer)\b/i;

/** Conservative single-statement SELECT gate for the explorer. Returns
 *  the cleaned SQL or an error string. The database ALSO enforces
 *  read-only (the route runs inside SET TRANSACTION READ ONLY), so this
 *  is the first of two walls, never the only one. */
export function validateExplorerSql(raw: string): { sql?: string; error?: string } {
  let sql = (raw ?? "").trim();
  if (!sql) return { error: "SQL is required" };
  if (sql.length > 8000) return { error: "SQL exceeds the 8000-character explorer limit" };
  if (sql.endsWith(";")) sql = sql.slice(0, -1).trim();
  if (sql.includes(";")) return { error: "One statement at a time — remove the semicolon" };
  if (!/^(select|with)\b/i.test(sql)) return { error: "Explorer queries must be SELECT (or WITH … SELECT) statements" };
  const m = sql.match(FORBIDDEN);
  if (m) return { error: `Explorer queries are read-only — '${m[0]}' is not permitted` };
  if (/\bpg_sleep\b/i.test(sql)) return { error: "pg_sleep is not permitted in the explorer" };
  return { sql };
}
