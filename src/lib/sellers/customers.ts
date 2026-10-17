// ---------------------------------------------------------------------------
// sellers/customers.ts — the seller's OWN customer book: read model +
// private layer for /api/seller/customers*.
//
// A seller's customers are the seller's relationships. The platform CRM
// (admin) serves the platform's own direct business; it is not, and
// never was, a seller's view of their buyers. This module is that view:
//
// READ MODEL — an aggregate over public.seller_orders, the per-seller
// order bridge the attribution writer (lib/sellers/attribution.ts)
// stamps from shop checkout, express checkout, the Stripe webhook and
// admin manual orders. Every attributed seller order already lands
// there with customer_id / customer_name / customer_email / totals, so
// a seller's customer list is a GROUP BY over their own bridge rows:
//
//   customer key = COALESCE(customer_id::text, lower(customer_email))
//
// A customer with a platform account groups by account id; a guest
// groups by email. Rows with neither are not identifiable customers
// and are excluded. Totals on seller_orders are dollars (the writer
// stores cents/100), matching the surfaces that display them.
//
// PRIVATE LAYER — public.seller_customer_notes (migration 20261142):
// one row per (tenant, seller, customer_key) with the seller's own
// notes + tags, and public.seller_customer_messages, the log of what
// the seller sent that customer. Both are scoped by tenant + seller in
// every statement: two sellers who sold to the same buyer each see
// only their own orders, notes and messages. Client-supplied seller
// ids are never trusted — every caller passes the sellerContext ids.
// ---------------------------------------------------------------------------

/** Minimal query surface (same shape as attribution's SellerQueryFn). */
export type CustomerQueryFn = (
  sql: string,
  params: unknown[],
) => Promise<Record<string, unknown>[]>;

export interface SellerCustomerSummary {
  customer_key: string;
  customer_id: string | null;
  name: string | null;
  email: string | null;
  order_count: number;
  lifetime_spend: number;
  avg_order_value: number;
  first_order_at: string | null;
  last_order_at: string | null;
  last_status: string | null;
  tags: string[];
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidKey(key: string): boolean {
  return UUID_RE.test(key);
}

/**
 * SQL fragment (with its params appended to `params`) that restricts
 * seller_orders rows — aliased `so` — to one customer group of the
 * seller. A uuid key matches the account-id group; any other key is an
 * email group (guest checkouts: customer_id IS NULL, grouped by lower
 * email, exactly as the aggregate groups them).
 */
export function customerKeyPredicate(
  key: string,
  params: unknown[],
): string {
  if (isUuidKey(key)) {
    params.push(key);
    return `so.customer_id::text = $${params.length}`;
  }
  params.push(key.toLowerCase());
  return `so.customer_id IS NULL AND lower(so.customer_email) = $${params.length}`;
}

const SORTS: Record<string, string> = {
  spend: "lifetime_spend DESC, last_order_at DESC",
  recency: "last_order_at DESC",
  orders: "order_count DESC, lifetime_spend DESC",
  name: "name ASC NULLS LAST, last_order_at DESC",
};

export function customerSort(sort: string | null | undefined): string {
  return SORTS[String(sort || "spend")] || SORTS.spend;
}

/** The grouped customer aggregate for one seller (one page + total). */
export async function listSellerCustomers(
  q: CustomerQueryFn,
  tenant: string,
  sellerId: string,
  opts: { search?: string; sort?: string; limit: number; offset: number },
): Promise<{ customers: SellerCustomerSummary[]; total: number }> {
  const search = (opts.search || "").trim();
  const like = `%${search}%`;
  const orderBy = customerSort(opts.sort);
  const rows = await q(
    `WITH grouped AS (
       SELECT COALESCE(so.customer_id::text, lower(so.customer_email)) AS customer_key,
              MAX(so.customer_id::text) AS customer_id,
              (array_agg(so.customer_name ORDER BY so.created_at DESC)
                 FILTER (WHERE so.customer_name IS NOT NULL))[1] AS name,
              (array_agg(so.customer_email ORDER BY so.created_at DESC)
                 FILTER (WHERE so.customer_email IS NOT NULL))[1] AS email,
              COUNT(*)::int AS order_count,
              COALESCE(SUM(so.total), 0)::float8 AS lifetime_spend,
              COALESCE(AVG(so.total), 0)::float8 AS avg_order_value,
              MIN(so.created_at) AS first_order_at,
              MAX(so.created_at) AS last_order_at,
              (array_agg(so.status ORDER BY so.created_at DESC))[1] AS last_status
         FROM public.seller_orders so
        WHERE so.tenant_id = $1 AND so.seller_id = $2::uuid
          AND (so.customer_id IS NOT NULL OR NULLIF(so.customer_email, '') IS NOT NULL)
        GROUP BY COALESCE(so.customer_id::text, lower(so.customer_email))
     )
     SELECT g.*, COUNT(*) OVER ()::int AS total_groups
       FROM grouped g
      WHERE ($3 = '' OR g.name ILIKE $4 OR g.email ILIKE $4)
      ORDER BY ${orderBy}
      LIMIT $5 OFFSET $6`,
    [tenant, sellerId, search, like, opts.limit, opts.offset],
  );
  let total = rows.length > 0 ? Number(rows[0].total_groups || 0) : 0;
  if (rows.length === 0 && opts.offset > 0) {
    // paged past the end — the window count rode on the page rows, so
    // count the groups directly to keep the pager honest.
    const counted = await q(
      `SELECT COUNT(*)::int AS n FROM (
         SELECT 1 FROM public.seller_orders so
          WHERE so.tenant_id = $1 AND so.seller_id = $2::uuid
            AND (so.customer_id IS NOT NULL OR NULLIF(so.customer_email, '') IS NOT NULL)
            AND ($3 = '' OR so.customer_name ILIKE $4 OR so.customer_email ILIKE $4)
          GROUP BY COALESCE(so.customer_id::text, lower(so.customer_email))
       ) groups`,
      [tenant, sellerId, search, like],
    );
    total = Number(counted[0]?.n || 0);
  }
  const customers = rows.map((r) => toSummary(r));
  await attachTags(q, tenant, sellerId, customers);
  return { customers, total };
}

/** One customer group of the seller, or null when they never ordered. */
export async function getSellerCustomer(
  q: CustomerQueryFn,
  tenant: string,
  sellerId: string,
  key: string,
): Promise<SellerCustomerSummary | null> {
  const params: unknown[] = [tenant, sellerId];
  const pred = customerKeyPredicate(key, params);
  const rows = await q(
    `SELECT COALESCE(so.customer_id::text, lower(so.customer_email)) AS customer_key,
            MAX(so.customer_id::text) AS customer_id,
            (array_agg(so.customer_name ORDER BY so.created_at DESC)
               FILTER (WHERE so.customer_name IS NOT NULL))[1] AS name,
            (array_agg(so.customer_email ORDER BY so.created_at DESC)
               FILTER (WHERE so.customer_email IS NOT NULL))[1] AS email,
            COUNT(*)::int AS order_count,
            COALESCE(SUM(so.total), 0)::float8 AS lifetime_spend,
            COALESCE(AVG(so.total), 0)::float8 AS avg_order_value,
            MIN(so.created_at) AS first_order_at,
            MAX(so.created_at) AS last_order_at,
            (array_agg(so.status ORDER BY so.created_at DESC))[1] AS last_status
       FROM public.seller_orders so
      WHERE so.tenant_id = $1 AND so.seller_id = $2::uuid AND ${pred}
      GROUP BY COALESCE(so.customer_id::text, lower(so.customer_email))`,
    params,
  );
  if (!rows[0]) return null;
  const summary = toSummary(rows[0]);
  await attachTags(q, tenant, sellerId, [summary]);
  return summary;
}

function toSummary(r: Record<string, unknown>): SellerCustomerSummary {
  return {
    customer_key: String(r.customer_key),
    customer_id: r.customer_id ? String(r.customer_id) : null,
    name: r.name ? String(r.name) : null,
    email: r.email ? String(r.email) : null,
    order_count: Number(r.order_count || 0),
    lifetime_spend: Number(r.lifetime_spend || 0),
    avg_order_value: Number(r.avg_order_value || 0),
    first_order_at: r.first_order_at ? String(r.first_order_at) : null,
    last_order_at: r.last_order_at ? String(r.last_order_at) : null,
    last_status: r.last_status ? String(r.last_status) : null,
    tags: [],
  };
}

/**
 * Tags ride on the private notes store. Failure-isolated on purpose:
 * if the notes table is somehow absent (pre-migration environment),
 * the customer book still reads — tags just come back empty, the same
 * way the orders list treats its optional legs.
 */
async function attachTags(
  q: CustomerQueryFn,
  tenant: string,
  sellerId: string,
  customers: SellerCustomerSummary[],
): Promise<void> {
  if (customers.length === 0) return;
  try {
    const keys = customers.map((c) => c.customer_key);
    const rows = await q(
      `SELECT customer_key, tags FROM public.seller_customer_notes
        WHERE tenant_id = $1 AND seller_id = $2::uuid AND customer_key = ANY($3::text[])`,
      [tenant, sellerId, keys],
    );
    const byKey = new Map<string, string[]>();
    for (const r of rows) {
      byKey.set(String(r.customer_key), normalizeTags(r.tags));
    }
    for (const c of customers) c.tags = byKey.get(c.customer_key) || [];
  } catch {
    // tags are an enhancement leg — never break the list over them
  }
}

/** Tags are a jsonb array of short strings; anything else reads as []. */
export function normalizeTags(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const t of v) {
    if (typeof t !== "string") continue;
    const s = t.trim().slice(0, 40);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= 12) break;
  }
  return out;
}
